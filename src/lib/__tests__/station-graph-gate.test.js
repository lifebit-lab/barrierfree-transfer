import { describe, it, expect } from "vitest";
import { stripPending, pendingRecordIds, mergeGraphs } from "../model/gate";
import { validateStationGraph } from "../model/validate";
import { emptyGraph } from "../model/types";
import sample from "./fixtures/station-graph.sample.json";

/* 本番ゲート（指示書3.5・13.1）。許諾待ちの出典に依存するものが
   本番に1件も残らないこと、残ったデータが壊れていないことを固定する。 */

const ids = (g, k) => g[k].map((r) => r.id);

describe("stripPending", () => {
  const { graph, excluded } = stripPending(sample);

  it("許諾待ちの出典そのものを外す", () => {
    expect(ids(graph, "sources")).toEqual(["src-open", "src-field"]);
  });

  it("許諾待ちの出典に直接依存するレコードを外す", () => {
    expect(ids(graph, "lines")).not.toContain("L2");
    expect(ids(graph, "nodes")).not.toContain("A-ev3");
  });

  it("参照先が消えたレコードを連鎖して外す（途切れた経路を残さない）", () => {
    expect(ids(graph, "segments")).not.toContain("A-s7");
    expect(ids(graph, "segments")).not.toContain("A-s8");
    expect(ids(graph, "exitRoutes")).not.toContain("A-r3");
  });

  it("路線をすべて失った駅と、その駅の設備・経路を外す", () => {
    expect(ids(graph, "stations")).toEqual(["A"]);
    for (const k of ["platforms", "nodes", "segments", "exitRoutes"])
      expect(ids(graph, k).some((id) => id.startsWith("B-"))).toBe(false);
  });

  it("許諾済みのデータは残す", () => {
    expect(ids(graph, "exitRoutes")).toEqual(["A-r1", "A-r2"]);
    expect(ids(graph, "boardingPositions")).toEqual(["A-b1", "A-b2"]);
    expect(ids(graph, "equipmentStatuses")).toEqual(["A-e1"]);
  });

  it("除外件数を数える", () => {
    expect(excluded).toEqual({
      lines: 1, stations: 1, platforms: 1, nodes: 3, segments: 3,
      boardingPositions: 0, exitRoutes: 2, equipmentStatuses: 0,
    });
  });

  it("除外後のグラフも検証を通る", () => {
    expect(validateStationGraph(graph).errors).toEqual([]);
  });

  it("除外後のグラフには許諾待ちに依存するレコードが1件も無い", () => {
    const left = pendingRecordIds(graph);
    for (const set of Object.values(left)) expect(set.size).toBe(0);
    expect(JSON.stringify(graph)).not.toContain("src-pending");
  });

  it("元のグラフを書き換えない", () => {
    expect(ids(sample, "stations")).toEqual(["A", "B"]);
  });
});

describe("駅の路線の一部だけが許諾待ちのとき", () => {
  it("駅は残し、許諾待ちの路線だけ外す", () => {
    const g = structuredClone(sample);
    g.stations[0].lineIds = ["L1", "L2"];
    const { graph } = stripPending(g);
    expect(graph.stations.find((s) => s.id === "A").lineIds).toEqual(["L1"]);
    expect(validateStationGraph(graph).errors).toEqual([]);
  });
});

describe("許諾待ちが無いとき", () => {
  it("何も外さない", () => {
    const g = structuredClone(sample);
    for (const s of g.sources) if (s.reuseStatus === "permission_pending") s.reuseStatus = "permission_confirmed";
    const { graph, excluded } = stripPending(g);
    expect(Object.values(excluded).every((n) => n === 0)).toBe(true);
    expect(graph.nodes).toHaveLength(g.nodes.length);
  });

  it("空のグラフでも壊れない", () => {
    expect(stripPending(emptyGraph()).graph).toEqual(emptyGraph());
  });
});

describe("mergeGraphs", () => {
  it("本番データと開発用データをつなげる", () => {
    const { graph: base } = stripPending(sample);
    const merged = mergeGraphs(base, emptyGraph());
    expect(merged.nodes).toHaveLength(base.nodes.length);
  });

  it("同じIDが両方にあれば検証で見つかる", () => {
    const merged = mergeGraphs(sample, { ...emptyGraph(), nodes: [sample.nodes[0]] });
    expect(validateStationGraph(merged).errors.join()).toContain("重複したID");
  });
});
