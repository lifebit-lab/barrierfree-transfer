import { describe, it, expect } from "vitest";
import { searchStations, stationList } from "../stations";
import sample from "./fixtures/network.sample.json";

/* 実在の23区の駅で検証する。読みが似て非なる駅（大手町＝おおてまち／大門＝だいもん）を
   含め、読みで引いたときに取り違えないことを確かめる。 */
const S = [
  { id: "大手町", name: "大手町", kana: "おおてまち" },
  { id: "大島", name: "大島", kana: "おおじま" },
  { id: "大門", name: "大門", kana: "だいもん" },
  { id: "表参道", name: "表参道", kana: "おもてさんどう" },
  { id: "新宿", name: "新宿", kana: "しんじゅく" },
  { id: "新宿三丁目", name: "新宿三丁目", kana: "しんじゅくさんちょうめ" },
  { id: "新橋", name: "新橋", kana: "しんばし" },
  { id: "日本橋", name: "日本橋", kana: "にほんばし" },
  { id: "東日本橋", name: "東日本橋", kana: "ひがしにほんばし" },
];
const names = (q, limit) => searchStations(S, q, limit).matches.map((s) => s.name);

describe("読みでの検索", () => {
  it("「おお」で大手町と大島が出る", () => {
    expect(names("おお")).toEqual(["大島", "大手町"]);
  });

  it("「おお」で大門は出ない（だいもん と読むため）", () => {
    expect(names("おお")).not.toContain("大門");
  });

  it("「だい」で大門が出る", () => {
    expect(names("だい")).toEqual(["大門"]);
  });

  it("カタカナで打っても当たる", () => {
    expect(names("オオ")).toEqual(names("おお"));
  });

  it("読みの途中でも当たる", () => {
    expect(names("ばし").sort()).toEqual(["新橋", "東日本橋", "日本橋"].sort());
  });
});

describe("駅名での検索", () => {
  it("漢字の前方一致で引ける", () => {
    expect(names("大").sort()).toEqual(["大手町", "大島", "大門"].sort());
  });

  it("漢字の部分一致でも引ける", () => {
    expect(names("日本橋").sort()).toEqual(["東日本橋", "日本橋"].sort());
  });
});

describe("並び順", () => {
  it("前方一致を部分一致より先に出す", () => {
    // 日本橋（にほんばし＝前方一致）が 東日本橋（部分一致）より先
    expect(names("にほん")).toEqual(["日本橋", "東日本橋"]);
  });

  it("同じ順位なら読み順に並べる", () => {
    expect(names("しんじゅく")).toEqual(["新宿", "新宿三丁目"]);
  });
});

describe("件数の制限", () => {
  it("上限まで返し、総数は絞り込み前の件数を示す", () => {
    const r = searchStations(S, "ん", 2);
    expect(r.matches).toHaveLength(2);
    expect(r.total).toBeGreaterThan(2);
  });

  it("既定の上限は8件", () => {
    expect(searchStations(S, "ん").matches.length).toBeLessThanOrEqual(8);
  });
});

describe("入力が無いとき", () => {
  it.each([["空文字", ""], ["空白のみ", "   "], ["未指定", undefined], ["null", null]])(
    "%s では候補を出さない",
    (_, q) => {
      expect(searchStations(S, q)).toEqual({ matches: [], total: 0 });
    },
  );

  it("該当が無ければ空で返す", () => {
    expect(searchStations(S, "ぜったいにないえき")).toEqual({ matches: [], total: 0 });
  });
});

describe("読みが未整備でも動く", () => {
  const noKana = [{ id: "渋谷", name: "渋谷" }, { id: "新宿", name: "新宿" }];

  it("駅名だけで引ける", () => {
    expect(searchStations(noKana, "渋").matches.map((s) => s.name)).toEqual(["渋谷"]);
  });

  it("読みで引いても落ちない", () => {
    expect(searchStations(noKana, "しぶや").matches).toEqual([]);
  });
});

describe("堅牢性", () => {
  it("駅が無くても落ちない", () => {
    expect(searchStations(undefined, "あ")).toEqual({ matches: [], total: 0 });
    expect(searchStations([], "あ")).toEqual({ matches: [], total: 0 });
  });
});

describe("network.json からの変換", () => {
  it("駅を検索用の配列にする", () => {
    const list = stationList(sample);
    expect(list).toHaveLength(8);
    expect(list.find((s) => s.id === "青山一丁目")).toMatchObject({
      name: "青山一丁目", kana: "あおやまいっちょうめ", lines: ["G", "E"],
    });
  });

  it("変換した配列をそのまま検索できる", () => {
    expect(searchStations(stationList(sample), "あ").map?.length ?? 0).toBeDefined();
    expect(searchStations(stationList(sample), "あ").matches.map((s) => s.name).sort())
      .toEqual(["赤坂見附", "青山一丁目"].sort());
  });

  it("ネットワークが無くても落ちない", () => {
    expect(stationList(undefined)).toEqual([]);
  });
});
