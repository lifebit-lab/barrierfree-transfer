import { describe, it, expect } from "vitest";
import { findExitRoutes, findEntranceRoutes } from "../stationRoute";
import sample from "./fixtures/station-graph.sample.json";
import graph from "../../data/station-graph.json";

/* 駅構内の経路探索（指示書13.2）。架空の「検証駅」で、判定の分かれ目を1つずつ押さえる。 */

const byExit = (routes) => Object.fromEntries(routes.map((r) => [r.exitNodeId, r]));
const withSeg = (id, patch) => {
  const g = structuredClone(sample);
  Object.assign(g.segments.find((s) => s.id === id), patch);
  return g;
};

describe("ホームから地上へ", () => {
  const r = byExit(findExitRoutes(sample, "A-plat"));

  it("全区間が確認済みなら確認済みの経路", () => {
    expect(r["A-exit1"]).toMatchObject({ segmentIds: ["A-s1", "A-s2", "A-s3", "A-s4"], routeStatus: "confirmed" });
  });

  it("一部が未確認なら部分確認（全体を確認済みにしない）", () => {
    expect(r["A-exit2"].routeStatus).toBe("partially_confirmed");
  });

  it("特殊設備（階段昇降機）を通るなら利用条件を添える", () => {
    expect(r["A-exit2"].conditions).toEqual(["駅係員の対応が必要"]);
    expect(r["A-exit1"].conditions).toEqual([]);
  });
});

describe("改札から地上へ", () => {
  it("改札を起点にできる", () => {
    expect(byExit(findExitRoutes(sample, "A-gate"))["A-exit1"].segmentIds).toEqual(["A-s3", "A-s4"]);
  });
});

describe("段差", () => {
  it("階段を含む区間は段差なし経路として出さない", () => {
    const g = withSeg("A-s4", { mode: "stairs", stepFreeStatus: "not_step_free" });
    expect(byExit(findExitRoutes(g, "A-plat"))["A-exit1"]).toBeUndefined();
  });
});

describe("プロフィールで使える設備が違う（指示書1.3）", () => {
  it("ベビーカーは階段昇降機の経路を出さない", () => {
    const r = byExit(findExitRoutes(sample, "A-plat", { profile: "baby" }));
    expect(r["A-exit2"]).toBeUndefined();
    expect(r["A-exit1"]).toBeDefined();
  });

  it("ゆっくり歩行はエスカレーターを使えるが、車椅子は使えない", () => {
    const g = withSeg("A-s4", { mode: "escalator", stepFreeStatus: "not_step_free" });
    expect(byExit(findExitRoutes(g, "A-plat", { profile: "slow" }))["A-exit1"]).toBeDefined();
    expect(byExit(findExitRoutes(g, "A-plat", { profile: "wheel" }))["A-exit1"]).toBeUndefined();
  });

  it("ゆっくり歩行でも階段は使わない", () => {
    const g = withSeg("A-s4", { mode: "stairs", stepFreeStatus: "not_step_free" });
    expect(byExit(findExitRoutes(g, "A-plat", { profile: "slow" }))["A-exit1"]).toBeUndefined();
  });
});

describe("停止中の設備（指示書10）", () => {
  it("止まっているEVを通る経路は出さない", () => {
    const r = byExit(findExitRoutes(sample, "A-plat", { blockedNodeIds: ["A-ev2"] }));
    expect(r["A-exit1"]).toBeUndefined();
  });

  it("止まっていない経路は残す（代替経路）", () => {
    const r = byExit(findExitRoutes(sample, "A-plat", { blockedNodeIds: ["A-ev2"] }));
    expect(r["A-exit3"]).toBeDefined();
  });
});

describe("つながらないとき", () => {
  it("一方通行の区間を逆向きに通らない", () => {
    const g = withSeg("A-s2", { fromNodeId: "A-gate", toNodeId: "A-ev1", bidirectional: false });
    expect(findExitRoutes(g, "A-plat")).toEqual([]);
  });

  it("存在しない起点では空", () => {
    expect(findExitRoutes(sample, "X")).toEqual([]);
  });

  it("出口を通り抜けて先へ進まない", () => {
    const g = structuredClone(sample);
    g.segments.push({ ...g.segments.find((s) => s.id === "A-s4"), id: "A-s9", fromNodeId: "A-exit1", toNodeId: "A-exit3" });
    expect(byExit(findExitRoutes(g, "A-plat"))["A-exit3"].segmentIds).not.toContain("A-s9");
  });
});

describe("本番データ", () => {
  it("登録済みのホーム→出口の経路を、探索でも同じ区間で見つけられる", () => {
    for (const r of graph.exitRoutes.filter((x) => x.fromNodeId.endsWith(":ホーム"))) {
      const found = byExit(findExitRoutes(graph, r.fromNodeId))[r.exitNodeId];
      expect(found?.segmentIds, r.id).toEqual(r.segmentIds);
    }
  });
});

describe("終点の種別（検証器と同じく exit・entrance・street）", () => {
  it.each(["street", "entrance"])("%s のノードも出口として経路の終点になる", (kind) => {
    const g = structuredClone(sample);
    g.nodes.find((n) => n.id === "A-exit1").kind = kind;
    expect(byExit(findExitRoutes(g, "A-plat"))["A-exit1"]?.segmentIds).toEqual(["A-s1", "A-s2", "A-s3", "A-s4"]);
  });

  it("地上（street）を通り抜けて先へ進まない", () => {
    const g = structuredClone(sample);
    g.nodes.find((n) => n.id === "A-exit1").kind = "street";
    g.segments.push({ ...g.segments.find((s) => s.id === "A-s4"), id: "A-s9", fromNodeId: "A-exit1", toNodeId: "A-exit3" });
    expect(byExit(findExitRoutes(g, "A-plat"))["A-exit3"].segmentIds).not.toContain("A-s9");
  });
});

describe("地上からホームへ入る経路（findEntranceRoutes）", () => {
  it("出口からホームまで、進む順に区間を並べる", () => {
    const r = byExit(findEntranceRoutes(sample, "A-plat"));
    expect(r["A-exit1"].segmentIds).toEqual(["A-s4", "A-s3", "A-s2", "A-s1"]);
  });

  it("経路の起点は出口のノード（routeSteps でそのまま順路にできる）", () => {
    const [r] = findEntranceRoutes(sample, "A-plat");
    expect(r.exitNodeId).toBeTruthy();
    expect(r.exitNodeId.startsWith("A-exit")).toBe(true);
  });

  it("一方通行の区間は、出る向きにだけ通れる", () => {
    // 改札→出口の向きだけの区間（車いす対応エスカレーターなど）
    const g = withSeg("A-s4", { fromNodeId: "A-exit1", toNodeId: "A-ev2", bidirectional: false });
    expect(byExit(findEntranceRoutes(g, "A-plat"))["A-exit1"]).toBeDefined();
    const h = withSeg("A-s4", { fromNodeId: "A-ev2", toNodeId: "A-exit1", bidirectional: false });
    expect(byExit(findEntranceRoutes(h, "A-plat"))["A-exit1"]).toBeUndefined();
    expect(byExit(findExitRoutes(h, "A-plat"))["A-exit1"]).toBeDefined();
  });

  it("止まっているEVを通る経路は出さない", () => {
    const r = byExit(findEntranceRoutes(sample, "A-plat", { blockedNodeIds: ["A-ev2"] }));
    expect(r["A-exit1"]).toBeUndefined();
    expect(r["A-exit3"]).toBeDefined();
  });

  it("プロフィールが使えない設備は通らない", () => {
    const r = byExit(findEntranceRoutes(sample, "A-plat", { profile: "baby" }));
    expect(r["A-exit2"]).toBeUndefined();
  });
});
