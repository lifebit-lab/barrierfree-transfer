import { describe, it, expect } from "vitest";
import { validateStationGraph } from "../model/validate";
import { pendingRecordIds, pendingSourceIds } from "../model/gate";
import graph from "../../data/station-graph.json";
import network from "../../data/network.json";

/* 本番の駅構内グラフ（scripts/build-station-graph.mjs の生成物）。
   生成をやり直しても、根拠の無い案内が混ざらないことを固定する。 */

const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
const segById = new Map(graph.segments.map((s) => [s.id, s]));

describe("本番データ", () => {
  it("検証を通る", () => {
    expect(validateStationGraph(graph).errors).toEqual([]);
  });

  it("許諾待ちの出典も、それに依存するレコードも無い", () => {
    expect(pendingSourceIds(graph).size).toBe(0);
    for (const ids of Object.values(pendingRecordIds(graph))) expect(ids.size).toBe(0);
  });

  it("都営の全駅を持つ（経路が未登録の駅も「情報未登録」と出せるように）", () => {
    expect(graph.stations).toHaveLength(Object.keys(network.stations).length);
  });

  it("使っていない出典を持たない", () => {
    const used = new Set(["lines", "stations", "platforms", "nodes", "segments", "exitRoutes"]
      .flatMap((k) => graph[k].flatMap((r) => r.sourceIds)));
    for (const s of graph.sources) expect(used, s.id).toContain(s.id);
  });
});

describe("号車", () => {
  it("作らない（オープンデータに根拠が無い）", () => {
    expect(graph.boardingPositions).toEqual([]);
  });
});

describe("設備の状態", () => {
  it("同梱しない（古くなるため当日分は /api/live から取る）", () => {
    expect(graph.equipmentStatuses).toEqual([]);
  });
});

describe("駅単位の段差なし", () => {
  it("階段昇降機で代替する駅を段差なしにしない", () => {
    for (const name of ["泉岳寺", "高輪台"]) {
      const s = graph.stations.find((x) => x.name === name);
      expect(s.stepFreeStatus).toBe("conditional");
      expect(s.stepFreeNote).toContain("階段昇降機");
    }
  });
});

describe("出口経路", () => {
  const fromKind = (r) => nodeById.get(r.fromNodeId).kind;

  it("ある", () => {
    expect(graph.exitRoutes.length).toBeGreaterThan(0);
  });

  it("エレベーターの乗り降りだけでできている", () => {
    for (const r of graph.exitRoutes)
      for (const id of r.segmentIds) expect(segById.get(id).mode).toBe("elevator");
  });

  it("改札→出口は1基のEVで完結し「公式資料に記載」", () => {
    for (const r of graph.exitRoutes.filter((x) => fromKind(x) === "gate")) {
      expect(r.segmentIds).toHaveLength(2);
      expect(new Set(r.segmentIds.map((id) => segById.get(id).fromNodeId)).size).toBe(1);
      expect(r.confidence).toBe("official_documented");
    }
  });

  it("ホーム→出口は「推定情報」（複数のEVを同じ名前の場所でつないだもの）", () => {
    const fromPlatform = graph.exitRoutes.filter((x) => fromKind(x) === "platform");
    expect(fromPlatform.length).toBeGreaterThan(0);
    for (const r of fromPlatform) expect(r.confidence).toBe("estimated");
  });

  it("ホーム→出口は、ホームが1つに決まる駅（1路線・島式）だけ", () => {
    for (const r of graph.exitRoutes.filter((x) => fromKind(x) === "platform")) {
      const s = network.stations[r.stationId.slice("toei:".length)];
      expect(s.lines).toHaveLength(1);
      expect(s.platformType).toBe("島式");
    }
  });

  it("2路線以上の駅では、改札の名前で路線を区別できる", () => {
    const kasuga = graph.nodes.filter((n) => n.stationId === "toei:春日" && n.kind === "gate").map((n) => n.name);
    expect(new Set(kasuga).size).toBe(kasuga.length);
    expect(kasuga.every((n) => /（(三田線|大江戸線)）$/.test(n))).toBe(true);
  });
});

describe("ホームの方面", () => {
  it("隣の駅から作り、終点のホームは1方面", () => {
    const p = graph.platforms.find((x) => x.id === "toei:西馬込:A:platform");
    expect(p.directions).toEqual(["馬込方面"]);
  });
});
