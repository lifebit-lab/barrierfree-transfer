import { describe, it, expect } from "vitest";
import {
  jstDateKey, splitCsvLine, parseEvInspections, evOutagesOn,
  parseTrainInformation, outagesForStations, hasDisruption,
} from "../live";

describe("日本時間の日付", () => {
  /* 点検日は日本の日付。サーバはUTCで動くため、素朴に getDate() すると
     日本時間の朝9時までが前日扱いになり、当日の点検を見落とす。 */
  it("UTCの15:00で日本の翌日になる", () => {
    expect(jstDateKey(new Date("2026-10-14T15:00:00Z"))).toBe("2026/10/15");
  });

  it("UTCの14:59では日本でまだ同日", () => {
    expect(jstDateKey(new Date("2026-10-14T14:59:59Z"))).toBe("2026/10/14");
  });

  it("日本時間の深夜0時台を前日と取り違えない", () => {
    expect(jstDateKey(new Date("2026-10-15T00:30:00Z"))).toBe("2026/10/15");
  });

  it("月末をまたぐ", () => {
    expect(jstDateKey(new Date("2026-10-31T15:00:00Z"))).toBe("2026/11/01");
  });

  it("CSVと同じ桁揃えで返す", () => {
    expect(jstDateKey(new Date("2026-01-02T03:00:00Z"))).toBe("2026/01/02");
  });
});

describe("CSVの行分解", () => {
  it("単純な行を分ける", () => {
    expect(splitCsvLine("a,b,c")).toEqual(["a", "b", "c"]);
  });

  it("引用符の中のカンマを分けない", () => {
    expect(splitCsvLine('a,"b,c",d')).toEqual(["a", "b,c", "d"]);
  });

  it("二重の引用符を1つに戻す", () => {
    expect(splitCsvLine('a,"b""c",d')).toEqual(["a", 'b"c', "d"]);
  });

  it("空の項目を保つ", () => {
    expect(splitCsvLine("a,,c")).toEqual(["a", "", "c"]);
  });
});

const HEAD = "路線ID,路線コード,路線名_日本語,路線名_英語,駅ID,駅コード,駅の並び," +
  "駅名_日本語,駅名_英語,エレベータID,停止階,設置場所,緯度,経度,重量制限," +
  "点検時間帯,点検日,点検開始時間,点検終了時間,バリアフリー1ルート用";
const row = (o = {}) => [
  o.lineOdpt ?? "Toei.Asakusa", o.code ?? "A", "浅草線", "Asakusa Line",
  "Toei.Asakusa.Magome", "A-02", "2", o.station ?? "馬込", "Magome",
  o.evId ?? "A-02_01", o.floors ?? "1F～B1F", o.place ?? "A3地上出入口～改札口",
  "", "", "750", "daytime", o.date ?? "2026/10/02", "10:00", "16:00",
  o.route ?? "TRUE",
].join(",");

describe("EV点検CSVの正規化", () => {
  it("1行を読み取る", () => {
    const [r] = parseEvInspections(`${HEAD}\n${row()}`);
    expect(r).toMatchObject({
      station: "馬込", lineId: "A", evId: "A-02_01",
      floors: "1F～B1F", place: "A3地上出入口～改札口",
      date: "2026/10/02", from: "10:00", to: "16:00", stepFreeRoute: true,
    });
  });

  it("段差なし経路に含まれるかを判定する", () => {
    expect(parseEvInspections(`${HEAD}\n${row({ route: "FALSE" })}`)[0].stepFreeRoute).toBe(false);
    expect(parseEvInspections(`${HEAD}\n${row({ route: "true" })}`)[0].stepFreeRoute).toBe(true);
  });

  it("全角空白で桁合わせされた設置場所を詰める", () => {
    const [r] = parseEvInspections(`${HEAD}\n${row({ place: "A0地上出入口～改札口　　　　" })}`);
    expect(r.place).toBe("A0地上出入口～改札口");
  });

  it("BOM付きでも読める", () => {
    expect(parseEvInspections(`﻿${HEAD}\n${row()}`)).toHaveLength(1);
  });

  it("駅名か点検日が欠けた行は捨てる", () => {
    const bad = parseEvInspections(`${HEAD}\n${row({ station: "" })}\n${row({ date: "" })}\n${row()}`);
    expect(bad).toHaveLength(1);
  });

  it("列構成が変わったら黙って誤らず空で返す", () => {
    // 列名が変わったのに位置で読み続けると、別の値を日付として扱ってしまう
    expect(parseEvInspections("まったく違う,ヘッダ\n1,2")).toEqual([]);
  });

  it.each([["空文字", ""], ["null", null], ["undefined", undefined]])(
    "入力が%sでも落ちない", (_, v) => {
      expect(parseEvInspections(v)).toEqual([]);
    },
  );

  it("地下鉄以外の路線コードは路線IDを付けない", () => {
    expect(parseEvInspections(`${HEAD}\n${row({ code: "SA" })}`)[0].lineId).toBeNull();
  });
});

describe("当日の抽出", () => {
  const recs = parseEvInspections(
    `${HEAD}\n${row({ date: "2026/10/02" })}\n${row({ date: "2026/10/15", station: "上野御徒町" })}`,
  );

  it("指定日のものだけ返す", () => {
    expect(evOutagesOn(recs, "2026/10/15").map((r) => r.station)).toEqual(["上野御徒町"]);
  });

  it("該当が無ければ空", () => {
    expect(evOutagesOn(recs, "2026/10/20")).toEqual([]);
  });

  it("入力が無くても落ちない", () => {
    expect(evOutagesOn(null, "2026/10/15")).toEqual([]);
  });
});

describe("運行情報の正規化", () => {
  const info = (o) => ({
    "odpt:railway": o.rw, "dc:date": "2026-10-15T19:23:00+09:00",
    "odpt:trainInformationText": o.text,
  });

  it("地下鉄4路線を路線IDに対応づける", () => {
    const out = parseTrainInformation([
      info({ rw: "odpt.Railway:Toei.Asakusa", text: { ja: "平常運転" } }),
      info({ rw: "odpt.Railway:Toei.Oedo", text: { ja: "遅延" } }),
    ]);
    expect(out.map((t) => t.lineId)).toEqual(["A", "E"]);
    expect(out[0].text).toBe("平常運転");
  });

  it("都電・日暮里舎人ライナーは除く", () => {
    const out = parseTrainInformation([
      info({ rw: "odpt.Railway:Toei.Arakawa", text: { ja: "平常運転" } }),
      info({ rw: "odpt.Railway:Toei.NipporiToneri", text: { ja: "平常運転" } }),
    ]);
    expect(out).toEqual([]);
  });

  it("文言が文字列で来ても読む", () => {
    const out = parseTrainInformation([info({ rw: "odpt.Railway:Toei.Mita", text: "平常運転" })]);
    expect(out[0].text).toBe("平常運転");
  });

  it("更新時刻を持つ", () => {
    const out = parseTrainInformation([info({ rw: "odpt.Railway:Toei.Mita", text: "x" })]);
    expect(out[0].updatedAt).toBe("2026-10-15T19:23:00+09:00");
  });

  it.each([["配列でない", {}], ["null", null], ["undefined", undefined]])(
    "入力が%sでも落ちない", (_, v) => {
      expect(parseTrainInformation(v)).toEqual([]);
    },
  );
});

describe("経路上の駅で絞る", () => {
  const outages = [{ station: "大門" }, { station: "新宿" }, { station: "馬込" }];

  it("指定した駅のものだけ返す", () => {
    expect(outagesForStations(outages, ["大門", "馬込"]).map((o) => o.station))
      .toEqual(["大門", "馬込"]);
  });

  it("駅を指定しなければ空", () => {
    expect(outagesForStations(outages, [])).toEqual([]);
  });
});

describe("運行の乱れ判定", () => {
  it("平常なら乱れていない", () => {
    expect(hasDisruption([{ text: "平常運転" }])).toBe(false);
    expect(hasDisruption([{ text: "現在、１５分以上の遅延はありません。" }])).toBe(false);
  });

  it("遅延や運転見合わせは乱れとみなす", () => {
    expect(hasDisruption([{ text: "人身事故の影響で運転を見合わせています" }])).toBe(true);
  });

  it("文言が無い路線は判定に含めない", () => {
    expect(hasDisruption([{ text: null }])).toBe(false);
  });

  it("入力が無くても落ちない", () => {
    expect(hasDisruption(null)).toBe(false);
  });
});
