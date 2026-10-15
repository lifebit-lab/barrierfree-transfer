import { describe, it, expect } from "vitest";
import { findRoute, riskOf, PROFILE_WEIGHTS } from "../route";
import sample from "./fixtures/network.sample.json";
import tradeoff from "./fixtures/network.tradeoff.json";

/* 期待値はコストの実数ではなく「どの経路を選んだか」に置く。
   重みの調整でテストが壊れるのを避けつつ、設計意図（車椅子は段差不明を避ける）は固定する。 */

const derive = (net, mutate) => {
  const n = structuredClone(net);
  mutate(n);
  return n;
};
const transfersOf = (r) => r.legs.filter((l) => l.kind === "transfer").map((l) => l.station);
const linesOf = (r) => r.legs.filter((l) => l.kind === "ride").map((l) => l.lineId);
const warnTypes = (r) => r.warnings.map((w) => w.type);

describe("正常系（主フィクスチャ）", () => {
  it("乗換なしの直通経路を返す", () => {
    const r = findRoute(sample, "渋谷", "新橋");
    expect(r.ok).toBe(true);
    expect(r.transferCount).toBe(0);
    expect(r.totalMinutes).toBe(10);
    expect(linesOf(r)).toEqual(["G"]);
  });

  it("連続する同一路線を1区間にまとめる", () => {
    const r = findRoute(sample, "渋谷", "銀座");
    expect(r.legs).toHaveLength(1);
    expect(r.legs[0].stations).toEqual(["渋谷", "表参道", "青山一丁目", "赤坂見附", "新橋", "銀座"]);
    expect(r.legs[0].boardAt).toBe("渋谷");
    expect(r.legs[0].alightAt).toBe("銀座");
  });

  it("遠回りを選ばない（銀座は銀座線直通を使う）", () => {
    const r = findRoute(sample, "渋谷", "銀座");
    expect(r.transferCount).toBe(0);
    expect(r.totalMinutes).toBe(12);
  });

  it("1回乗換の経路を返す", () => {
    const r = findRoute(sample, "渋谷", "六本木");
    expect(transfersOf(r)).toEqual(["青山一丁目"]);
    expect(linesOf(r)).toEqual(["G", "E"]);
    expect(r.totalMinutes).toBe(11);
  });

  it("2回乗換の経路を返す", () => {
    const r = findRoute(sample, "国会議事堂前", "六本木");
    expect(transfersOf(r)).toEqual(["赤坂見附", "青山一丁目"]);
    expect(r.transferCount).toBe(2);
  });

  it("逆方向も同じ所要時間で通る", () => {
    const a = findRoute(sample, "渋谷", "六本木");
    const b = findRoute(sample, "六本木", "渋谷");
    expect(b.ok).toBe(true);
    expect(b.totalMinutes).toBe(a.totalMinutes);
    expect(b.transferCount).toBe(a.transferCount);
  });

  it("乗車区間の駅列が実在の区間で繋がっている", () => {
    const r = findRoute(sample, "国会議事堂前", "六本木");
    const has = (a, b, line) =>
      sample.edges.some(
        (e) => e.lineId === line && ((e.from === a && e.to === b) || (e.from === b && e.to === a)),
      );
    for (const leg of r.legs.filter((l) => l.kind === "ride"))
      for (let i = 0; i < leg.stations.length - 1; i++)
        expect(has(leg.stations[i], leg.stations[i + 1], leg.lineId)).toBe(true);
  });
});

describe("入口の検証", () => {
  it("同一駅は same を返す", () => {
    expect(findRoute(sample, "渋谷", "渋谷")).toEqual({ ok: false, reason: "same" });
  });

  it("未知の出発駅は unknown_station を返す", () => {
    expect(findRoute(sample, "無い駅", "渋谷").reason).toBe("unknown_station");
  });

  it("未知の到着駅は unknown_station を返す", () => {
    expect(findRoute(sample, "渋谷", "無い駅").reason).toBe("unknown_station");
  });
});

describe("非連結", () => {
  it("乗換が無く辿り着けない場合は unreachable を返す", () => {
    const cut = derive(tradeoff, (n) => { n.transfers = []; });
    expect(findRoute(cut, "出発", "到着").reason).toBe("unreachable");
  });

  it("同一路線だけで繋がっていれば乗換が無くても通る", () => {
    const cut = derive(sample, (n) => { n.transfers = []; });
    expect(findRoute(cut, "渋谷", "新橋").ok).toBe(true);
  });
});

describe("プロフィール別の重み", () => {
  it("車椅子は段差不明の乗換を避けて遠回りする", () => {
    const r = findRoute(tradeoff, "出発", "到着", "wheel");
    expect(transfersOf(r)).toEqual(["遠方乗換"]);
    expect(r.totalMinutes).toBe(25);
    expect(warnTypes(r)).toEqual([]);
  });

  it.each(["baby", "slow"])("%s は時間を優先して近回りを選ぶ", (profile) => {
    const r = findRoute(tradeoff, "出発", "到着", profile);
    expect(transfersOf(r)).toEqual(["近接乗換"]);
    expect(r.totalMinutes).toBe(7);
    expect(warnTypes(r)).toContain("transfer_step_free_unknown");
  });

  it("車椅子とゆっくり歩行で選ぶ経路が異なる", () => {
    const w = findRoute(tradeoff, "出発", "到着", "wheel");
    const s = findRoute(tradeoff, "出発", "到着", "slow");
    expect(transfersOf(w)).not.toEqual(transfersOf(s));
  });

  it("未知のプロフィールは車椅子にフォールバックする", () => {
    const r = findRoute(tradeoff, "出発", "到着", "存在しない");
    expect(r.profile).toBe("wheel");
    expect(transfersOf(r)).toEqual(transfersOf(findRoute(tradeoff, "出発", "到着", "wheel")));
  });

  it("同じ経路でも車椅子ほどコストが高くなる", () => {
    const [w, b, s] = ["wheel", "baby", "slow"].map((p) => findRoute(sample, "渋谷", "六本木", p));
    expect(transfersOf(w)).toEqual(transfersOf(s)); // 同一経路であることを確認してから比べる
    expect(w.cost).toBeGreaterThan(b.cost);
    expect(b.cost).toBeGreaterThan(s.cost);
    expect(w.totalMinutes).toBe(s.totalMinutes); // 実時間は重みに影響されない
  });

  it("3つのプロフィールすべてに重みが定義されている", () => {
    expect(Object.keys(PROFILE_WEIGHTS).sort()).toEqual(["baby", "slow", "wheel"]);
  });
});

describe("段差リスクの扱い", () => {
  const stairsOnly = derive(tradeoff, (n) => {
    n.transfers = n.transfers.filter((t) => t.fromStation === "近接乗換");
    n.transfers[0].stepFree = false;
    n.transfers[0].confidence = "confirmed";
  });

  it("段差ありの乗換しかなければ経路を返す（禁止しない）", () => {
    // PRD §10：経路は出し、明示して駅員対応の手順を案内する方針
    const r = findRoute(stairsOnly, "出発", "到着", "wheel");
    expect(r.ok).toBe(true);
    expect(r.totalMinutes).toBe(7);
  });

  it("段差ありの乗換には警告が付く", () => {
    const r = findRoute(stairsOnly, "出発", "到着", "wheel");
    expect(warnTypes(r)).toContain("transfer_has_stairs");
  });

  it("段差不明の乗換には警告が付く", () => {
    const r = findRoute(tradeoff, "出発", "到着", "slow");
    expect(warnTypes(r)).toContain("transfer_step_free_unknown");
  });

  it("段差なしでも確信度が低い乗換には警告が付く", () => {
    const weak = derive(tradeoff, (n) => {
      const t = n.transfers.find((x) => x.fromStation === "近接乗換");
      t.stepFree = true;
      t.confidence = "needs_check";
    });
    const r = findRoute(weak, "出発", "到着", "slow");
    expect(transfersOf(r)).toEqual(["近接乗換"]);
    expect(warnTypes(r)).toContain("transfer_low_confidence");
  });

  it("すべて確認済なら警告は出ない", () => {
    expect(findRoute(sample, "渋谷", "六本木", "wheel").warnings).toEqual([]);
  });

  it("警告には出典と確認日が載っている（画面で根拠を示せる）", () => {
    const r = findRoute(tradeoff, "出発", "到着", "slow");
    const w = r.warnings.find((x) => x.type === "transfer_step_free_unknown");
    expect(w.source.length).toBeGreaterThan(0);
    expect(w.verifiedAt).toMatch(/^\d{4}-\d{2}$/);
  });
});

describe("駅自体の段差警告", () => {
  it.each([["渋谷", "出発駅"], ["六本木", "到着駅"]])("%s（%s）が段差なしでなければ警告が付く", (station) => {
    const net = derive(sample, (n) => {
      n.stations[station].stepFree = null;
      n.stations[station].confidence = "unknown";
    });
    const r = findRoute(net, "渋谷", "六本木", "wheel");
    const w = r.warnings.find((x) => x.type === "station_step_free");
    expect(w).toBeDefined();
    expect(w.station).toBe(station);
  });
});

describe("リスク算定", () => {
  it("段差ありは最大リスク", () => {
    expect(riskOf({ stepFree: false, confidence: "confirmed" })).toBe(1);
  });

  it("段差の有無が不明なら高リスク", () => {
    expect(riskOf({ stepFree: null, confidence: "confirmed" })).toBe(0.8);
  });

  it("段差なしかつ確認済ならリスク0", () => {
    expect(riskOf({ stepFree: true, confidence: "confirmed" })).toBe(0);
  });

  it("確信度が下がるほどリスクが上がる", () => {
    const r = (c) => riskOf({ stepFree: true, confidence: c });
    expect(r("confirmed")).toBeLessThan(r("estimated"));
    expect(r("estimated")).toBeLessThan(r("needs_check"));
    expect(r("needs_check")).toBeLessThan(r("unknown"));
  });

  it("未知の確信度は高リスク側に倒す", () => {
    expect(riskOf({ stepFree: true, confidence: "でたらめ" })).toBe(0.8);
  });
});

describe("駅名が違う乗換", () => {
  /* 都営の 東日本橋〈浅草線〉↔ 馬喰横山〈新宿線〉のように、
     通路で繋がっているが駅名が異なる乗換がある。
     「乗換は同一駅名の中で起きる」と仮定すると経路が切れる。 */
  const crossNamed = () => {
    const n = structuredClone(sample);
    // 新橋〈銀座線〉と 国会議事堂前〈丸ノ内線〉を別名の乗換として繋ぐ
    n.transfers = [{
      fromStation: "新橋", fromLine: "G", toStation: "国会議事堂前", toLine: "M",
      minutes: 7, stepFree: true, confidence: "confirmed",
      source: ["検証用"], verifiedAt: "2026-10",
    }];
    return n;
  };

  it("駅名が違っても経路が繋がる", () => {
    const r = findRoute(crossNamed(), "渋谷", "赤坂見附");
    expect(r.ok).toBe(true);
  });

  it("降車する駅と乗車する駅を区別して返す", () => {
    const r = findRoute(crossNamed(), "渋谷", "国会議事堂前");
    const t = r.legs.find((l) => l.kind === "transfer");
    expect(t.station).toBe("新橋");        // ここで降りる
    expect(t.toStation).toBe("国会議事堂前"); // ここから乗る
  });

  it("逆向きでも降車駅と乗車駅が入れ替わる", () => {
    const r = findRoute(crossNamed(), "国会議事堂前", "渋谷");
    const t = r.legs.find((l) => l.kind === "transfer");
    expect(t.station).toBe("国会議事堂前");
    expect(t.toStation).toBe("新橋");
  });

  it("同一駅名の乗換では降車駅と乗車駅が一致する", () => {
    const r = findRoute(sample, "渋谷", "六本木");
    const t = r.legs.find((l) => l.kind === "transfer");
    expect(t.station).toBe(t.toStation);
  });
});
