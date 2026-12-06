import { RECORD_COLLECTIONS, emptyGraph } from "./types.js";

/* 本番ゲート（指示書3.5・13.1）。

   許諾待ち（permission_pending）の出典に依存するレコードを取り除く。
   直接依存していなくても、参照先が消えたレコードは連鎖して落とす。
   出口経路の途中の区間だけが消えて「途切れた経路」が残るのを防ぐため。

   ブラウザで間引くと、許諾待ちのデータが JS に同梱されて配布されてしまう。
   そのため許諾待ちのデータは別ファイルに置き、本番ビルドでは読み込まない。
   この関数はビルド前の検査と、開発時の「許諾確認中」表示に使う。 */

/** 各コレクションの、他のレコードへの参照。[参照元の項目, 参照先のコレクション] */
const REFS = {
  platforms: [["stationId", "stations"], ["lineId", "lines"]],
  nodes: [["stationId", "stations"], ["platformId", "platforms"]],
  segments: [["stationId", "stations"], ["fromNodeId", "nodes"], ["toNodeId", "nodes"]],
  boardingPositions: [["platformId", "platforms"], ["targetNodeId", "nodes"]],
  exitRoutes: [["stationId", "stations"], ["fromNodeId", "nodes"], ["exitNodeId", "nodes"], ["segmentIds", "segments"]],
  equipmentStatuses: [["nodeId", "nodes"], ["segmentId", "segments"]],
};

const refsOf = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** 許諾待ちの出典のID */
export function pendingSourceIds(g) {
  return new Set(g.sources.filter((s) => s.reuseStatus === "permission_pending").map((s) => s.id));
}

/**
 * 本番に入れてはいけないレコードのIDを、コレクションごとに返す。
 * 駅は路線が1本消えただけでは消さない（許諾済みの路線が残れば案内できる）。
 * すべての路線を失ったときだけ消す。
 */
export function pendingRecordIds(g) {
  const pending = pendingSourceIds(g);
  const removed = Object.fromEntries(RECORD_COLLECTIONS.map((k) => [k, new Set()]));
  for (const k of RECORD_COLLECTIONS)
    for (const r of g[k]) if ((r.sourceIds || []).some((id) => pending.has(id))) removed[k].add(r.id);

  // 参照先が消えたら参照元も消す。消えるものが無くなるまで繰り返す
  for (let changed = true; changed;) {
    changed = false;
    const drop = (k, id) => { removed[k].add(id); changed = true; };
    for (const s of g.stations)
      if (!removed.stations.has(s.id) && s.lineIds.length > 0 && s.lineIds.every((id) => removed.lines.has(id)))
        drop("stations", s.id);
    for (const [k, refs] of Object.entries(REFS))
      for (const r of g[k])
        if (!removed[k].has(r.id) && refs.some(([f, t]) => refsOf(r[f]).some((id) => removed[t].has(id))))
          drop(k, r.id);
  }
  return removed;
}

/**
 * 許諾待ちに依存するレコードを除いたグラフと、コレクションごとの除外件数を返す。
 * @param {import("./types").StationGraph} g
 */
export function stripPending(g) {
  const removed = pendingRecordIds(g);
  const pending = pendingSourceIds(g);
  const graph = { ...emptyGraph(), schemaVersion: g.schemaVersion };
  graph.sources = g.sources.filter((s) => !pending.has(s.id));
  for (const k of RECORD_COLLECTIONS) graph[k] = g[k].filter((r) => !removed[k].has(r.id));
  graph.stations = graph.stations.map((s) => ({ ...s, lineIds: s.lineIds.filter((id) => !removed.lines.has(id)) }));
  const excluded = Object.fromEntries(RECORD_COLLECTIONS.map((k) => [k, removed[k].size]));
  return { graph, excluded };
}

/** 本番データと開発用の許諾待ちデータを1つのグラフにまとめる（開発ビルド専用） */
export function mergeGraphs(base, overlay) {
  const out = { ...base, sources: [...base.sources, ...overlay.sources] };
  for (const k of RECORD_COLLECTIONS) out[k] = [...base[k], ...overlay[k]];
  return out;
}
