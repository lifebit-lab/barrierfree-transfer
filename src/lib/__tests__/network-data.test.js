import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { validateNetwork } from "../network-schema";
import { findRoute } from "../route";
import { searchStations, stationList } from "../stations";
import net from "../../data/network.json";

/* 生成された実データ（src/data/network.json）の検証。
   手書きのフィクスチャでは通っても、自動生成した実データでは
   参照の壊れや取りこぼしが起きる。ここで実物を押さえる。 */

const stationNames = Object.keys(net.stations);
const lineIds = Object.keys(net.lines);

describe("構造と参照整合", () => {
  it("スキーマ検証を通る", () => {
    const r = validateNetwork(net);
    expect(r.errors).toEqual([]);
  });
});

describe("収録範囲", () => {
  it("都営地下鉄4路線である", () => {
    expect(lineIds.sort()).toEqual(["A", "E", "I", "S"]);
    for (const l of Object.values(net.lines)) expect(l.operator).toBe("東京都交通局");
  });

  it("物理的な駅数は99（公表の106駅は路線別の合計）", () => {
    // 浅草線20＋三田線27＋新宿線21＋大江戸線38 = 106（乗換駅を各路線で計上）
    // 乗換駅7つを1駅として数えると99になる
    expect(stationNames).toHaveLength(99);
    const pairs = Object.values(net.stations).reduce((n, s) => n + s.lines.length, 0);
    expect(pairs).toBe(106);
  });

  it("路線ごとの区間数が駅順と整合する（n駅ならn-1区間）", () => {
    const want = { A: 19, I: 26, S: 20, E: 38 };
    for (const [lid, n] of Object.entries(want))
      expect(net.edges.filter((e) => e.lineId === lid)).toHaveLength(n);
  });

  it("地下鉄以外（都電荒川線・日暮里舎人ライナー）を含まない", () => {
    const names = JSON.stringify(net);
    expect(names).not.toContain("Arakawa");
    expect(names).not.toContain("NipporiToneri");
  });
});

describe("駅の読み", () => {
  it("全駅に読みが入っている（検索に必要）", () => {
    const missing = Object.values(net.stations).filter((s) => !s.kana);
    expect(missing.map((s) => s.name)).toEqual([]);
  });

  it("読みがひらがなである", () => {
    for (const s of Object.values(net.stations))
      expect(s.kana).toMatch(/^[ぁ-ゟー・ー]+$/);
  });

  it("長音を含む読みが正しい（ローマ字からは復元できなかった箇所）", () => {
    // 都庁前は Tochomae と表記されるため、ローマ字変換では「とちょまえ」になってしまう
    expect(net.stations["都庁前"].kana).toBe("とちょうまえ");
    expect(net.stations["築地市場"].kana).toBe("つきじしじょう");
  });

  it("読みで駅を引ける", () => {
    const list = stationList(net);
    expect(searchStations(list, "とちょう").matches.map((s) => s.name)).toContain("都庁前");
    expect(searchStations(list, "しんば").matches.map((s) => s.name)).toContain("新橋");
  });
});

describe("段差なし判定", () => {
  const vals = Object.values(net.stations);

  it("全駅に判定・確信度・出典・確認日が入っている", () => {
    const bad = vals.filter(
      (s) => s.stepFree === undefined || !s.confidence || !s.source?.length || !s.verifiedAt,
    );
    expect(bad.map((s) => s.name)).toEqual([]);
  });

  it("確信度は推定（事業者の公表情報であり実地確認ではない）", () => {
    expect([...new Set(vals.map((s) => s.confidence))]).toEqual(["estimated"]);
  });

  it("確認日は事業者の公表日を使う（取得日ではない）", () => {
    // 浅草線は2023-12、他3路線は2024-01に公表されている
    expect(net.stations["泉岳寺"].verifiedAt).toBe("2023-12");
    expect(net.stations["都庁前"].verifiedAt).toBe("2024-01");
  });

  it("出典に東京都交通局のバリアフリー設備一覧を記録している", () => {
    for (const s of vals) expect(s.source.join()).toContain("バリアフリー設備一覧");
  });

  it("階段昇降機の駅を『段差なし』にしない", () => {
    /* 高輪台・泉岳寺は1ルート確保が「○（※階段昇降機を含む）」で、
       改札〜ホーム階にEVが無い。階段昇降機は駅員操作が必要で、
       ベビーカーや大型電動車椅子では使えない場合があるため true にしてはいけない。 */
    for (const nm of ["高輪台", "泉岳寺"]) {
      expect(net.stations[nm].stepFree, nm).toBe(false);
      expect(net.stations[nm].stepFreeNote, nm).toContain("階段昇降機");
    }
  });

  it("EVのみで通れない駅には理由が書かれている", () => {
    for (const s of vals.filter((x) => x.stepFree === false))
      expect(s.stepFreeNote, s.name).toBeTruthy();
  });

  it("判定できなかった駅が無い", () => {
    expect(vals.filter((s) => s.stepFree === null).map((s) => s.name)).toEqual([]);
  });

  it("乗換駅は関係する路線ぶんの出典を持つ", () => {
    for (const nm of ["大門", "新宿", "神保町"])
      expect(net.stations[nm].source.length).toBeGreaterThanOrEqual(2);
  });

  it("ホーム形式と連絡先も収録している（駅員対応の依頼に使える）", () => {
    expect(vals.filter((s) => !s.platformType)).toEqual([]);
    expect(vals.filter((s) => !s.tel)).toEqual([]);
  });
});

describe("編成両数", () => {
  it("編成が混在する路線は号車を断定しない", () => {
    // 三田線は6両と8両、新宿線は8両と10両が混在する
    expect(net.lines.I.cars).toBeNull();
    expect(net.lines.S.cars).toBeNull();
  });

  it("編成が統一されている路線は両数を持つ", () => {
    expect(net.lines.A.cars).toBe(8);
    expect(net.lines.E.cars).toBe(8);
  });

  it("両数の根拠を記録している", () => {
    for (const l of Object.values(net.lines)) {
      expect(l.source.length).toBeGreaterThan(0);
      expect(l.note).toBeTruthy();
    }
  });
});

describe("駅間所要時間", () => {
  it("全区間に所要時間が入っている", () => {
    expect(net.edges.filter((e) => !(e.minutes > 0))).toEqual([]);
  });

  it("隣駅間として妥当な範囲に収まる", () => {
    for (const e of net.edges) expect(e.minutes).toBeLessThanOrEqual(5);
  });

  it("通過駅のある列車を隣接扱いしていない", () => {
    // 急行の停車駅間を拾うと所要時間が跳ね上がる。3分以下に収まっていれば混入していない
    const med = [...net.edges.map((e) => e.minutes)].sort((a, b) => a - b)[net.edges.length >> 1];
    expect(med).toBeLessThanOrEqual(3);
  });
});

describe("乗換", () => {
  it("都営4路線内の乗換が収録されている", () => {
    const stations = [...new Set(net.transfers.flatMap((t) => [t.fromStation, t.toStation]))].sort();
    expect(stations).toEqual(
      ["三田", "大門", "新宿", "春日", "東日本橋", "森下", "神保町", "蔵前", "馬喰横山"].sort(),
    );
  });

  it("駅名が違う乗換を1本として持つ（東日本橋↔馬喰横山）", () => {
    // 「乗換は同一駅名の中で起きる」という誤った前提で実装していた箇所の退行防止
    const cross = net.transfers.filter((t) => t.fromStation !== t.toStation);
    expect(cross).toHaveLength(1);
    expect([cross[0].fromStation, cross[0].toStation].sort()).toEqual(["東日本橋", "馬喰横山"]);
  });

  it("乗換の路線が両方ともその駅に乗り入れている", () => {
    for (const t of net.transfers) {
      expect(net.stations[t.fromStation].lines).toContain(t.fromLine);
      expect(net.stations[t.toStation].lines).toContain(t.toLine);
    }
  });

  it("双方向の重複が無い", () => {
    const keys = net.transfers.map((t) =>
      [`${t.fromStation}:${t.fromLine}`, `${t.toStation}:${t.toLine}`].sort().join("|"));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("構内データがある乗換は実測して段差なしを判定している", () => {
    /* 国交省の歩行空間ネットワークデータがある駅では、
       車椅子で通れるリンクだけの最短経路を測って判定できる。 */
    for (const nm of ["大門", "新宿"]) {
      const t = net.transfers.find((x) => x.fromStation === nm && x.toStation === nm);
      expect(t, nm).toBeDefined();
      expect(t.stepFree, nm).toBe(true);
      expect(t.confidence, nm).toBe("estimated");
      expect(t.distanceM, nm).toBeGreaterThan(0);
      expect(t.source[0], nm).toContain("歩行空間ネットワークデータ");
    }
  });

  it("段差なし経路の迂回を所要時間に反映している", () => {
    // 新宿は通常197mだが段差なしだと296m（1.5倍）になるため、大門より長くなる
    const daimon = net.transfers.find((t) => t.fromStation === "大門");
    const shinjuku = net.transfers.find((t) => t.fromStation === "新宿");
    expect(shinjuku.distanceM).toBeGreaterThan(daimon.distanceM);
    expect(shinjuku.minutes).toBeGreaterThan(daimon.minutes);
  });

  it("実測できない乗換は未確認のまま安全側の所要時間にする", () => {
    const unmeasured = net.transfers.filter((t) => t.distanceM == null);
    expect(unmeasured.length).toBeGreaterThan(0);
    for (const t of unmeasured) {
      expect(t.stepFree, t.fromStation).toBeNull();
      expect(t.confidence, t.fromStation).toBe("unknown");
      // 実測値は5分と10分だったので、未確認は長い側に倒す
      expect(t.minutes, t.fromStation).toBeGreaterThanOrEqual(10);
      expect(t.source[0], t.fromStation).toContain("未確認");
    }
  });

  it("蔵前は未確認のままである（地上経由の可能性があり一次情報で要確認）", () => {
    /* 二次情報では地下で繋がらず地上を歩くとされるが、
       東京都交通局のサイトはWAFで自動確認できない。
       確認できていないものを確認済に見せないため unknown を維持する。 */
    const t = net.transfers.find((x) => x.fromStation === "蔵前");
    expect(t.confidence).toBe("unknown");
    expect(t.stepFree).toBeNull();
  });
});

describe("経路探索が実データ上で成立する", () => {
  it("グラフが連結している（どの駅ペアでも経路が成立する）", () => {
    /* 全駅ペアを探索すると99×98=9702回になり無駄。
       連結性は (駅,路線) ノードの幅優先探索1回で判定できる。 */
    const nodes = new Set();
    const adj = new Map();
    const link = (a, b) => {
      nodes.add(a); nodes.add(b);
      (adj.get(a) ?? adj.set(a, []).get(a)).push(b);
      (adj.get(b) ?? adj.set(b, []).get(b)).push(a);
    };
    for (const [sid, st] of Object.entries(net.stations))
      for (const lid of st.lines) nodes.add(`${sid}|${lid}`);
    for (const e of net.edges) link(`${e.from}|${e.lineId}`, `${e.to}|${e.lineId}`);
    for (const t of net.transfers)
      link(`${t.fromStation}|${t.fromLine}`, `${t.toStation}|${t.toLine}`);

    const start = [...nodes][0];
    const seen = new Set([start]);
    for (const q = [start]; q.length; ) {
      for (const n of adj.get(q.pop()) ?? [])
        if (!seen.has(n)) { seen.add(n); q.push(n); }
    }
    const unreachable = [...nodes].filter((n) => !seen.has(n));
    expect(unreachable).toEqual([]);
  });

  it("代表的な駅ペアで経路が返る", () => {
    for (const [from, to] of [["新橋", "六本木"], ["西馬込", "光が丘"], ["神保町", "築地市場"]])
      expect(findRoute(net, from, to, "wheel").ok, `${from}→${to}`).toBe(true);
  });

  it("同一路線の端から端まで通る", () => {
    const r = findRoute(net, "西馬込", "押上");
    expect(r.ok).toBe(true);
    expect(r.transferCount).toBe(0);
  });

  it("乗換をまたぐ経路が成立する", () => {
    const r = findRoute(net, "西馬込", "光が丘");
    expect(r.ok).toBe(true);
    expect(r.transferCount).toBeGreaterThan(0);
  });
});

describe("配信サイズ", () => {
  it("gzip後500KB以下（PRD §9）", () => {
    const raw = readFileSync(new URL("../../data/network.json", import.meta.url));
    const gz = gzipSync(raw).length;
    expect(gz).toBeLessThan(500 * 1024);
  });
});

describe("出典の記録", () => {
  it("帰属表示に必要な情報を持つ（CC BYの要件）", () => {
    const attr = net._generated.attribution;
    expect(Array.isArray(attr)).toBe(true);
    for (const a of attr) {
      expect(a.name, JSON.stringify(a)).toBeTruthy();
      expect(a.license, a.name).toBeTruthy();
      expect(a.used, a.name).toBeTruthy(); // 何に使ったかを書く
    }
  });

  it("実際に使った出典が漏れなく載っている", () => {
    /* CC BY はクレジット表示が義務。使っているのに書かないのは違反、
       使っていないのに書くのは誤った帰属。どちらも防ぐ。 */
    const names = net._generated.attribution.map((a) => a.name).join("\n");
    expect(names).toContain("公共交通オープンデータセンター"); // 路線・駅・所要時間
    expect(names).toContain("駅基本情報");                     // 読み
    expect(names).toContain("バリアフリー設備一覧");            // 段差なし判定
    expect(names).toContain("歩行空間ネットワークデータ");       // 乗換の実測
  });

  it("使っていない出典を載せていない", () => {
    const names = net._generated.attribution.map((a) => a.name).join("\n");
    // 収録範囲の変更で使わなくなったもの
    expect(names).not.toContain("らくらくおでかけネット");
    expect(names).not.toContain("東京メトロ");
  });

  it("ライセンス名が実際のものと一致する", () => {
    const byName = Object.fromEntries(net._generated.attribution.map((a) => [a.name, a.license]));
    const odpt = Object.keys(byName).find((k) => k.includes("公共交通オープンデータセンター"));
    expect(byName[odpt]).toBe("CC BY 4.0");
    const mlit = Object.keys(byName).find((k) => k.includes("歩行空間ネットワーク"));
    expect(byName[mlit]).toContain("公共データ利用規約");
  });

  it("いつ時点のダイヤから生成したか分かる", () => {
    expect(net._generated.timetableFetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("全駅に出典がある", () => {
    for (const s of Object.values(net.stations)) expect(s.source.length).toBeGreaterThan(0);
  });
});
