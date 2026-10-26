import { indexGraph } from "./stationView.js";
import { deriveRouteStatus } from "./model/validate.js";

/* 駅構内の経路探索（指示書9.1・9.2）。駅と駅の間の探索（route.js）とは分ける（指示書9.4）。

   設備ノードを頂点、通行できる区間を辺とする。次の区間は通らない：
     - 段差がある区間（not_step_free）。ただし「ゆっくり歩行」はエスカレーターを使える
     - プロフィールが使えない特殊設備（ベビーカーで階段昇降機など）
     - 当日止まる設備（blockedNodeIds）
   全員に同じ「利用可」を当てない（指示書1.3）。 */

/* 経路の終点にできる種別。検証器（model/validate.js の ROUTE_END_KINDS）と同じにする */
const END_KINDS = new Set(["exit", "entrance", "street"]);

/* プロフィールごとに、使える区間の条件 */
const PROFILE_RULES = {
  // 車椅子：階段昇降機・車いす対応エスカレーターは駅係員の対応つきで使える（conditional）
  wheel: (s) => s.stepFreeStatus !== "not_step_free",
  // ベビーカー：階段昇降機・車いす対応エスカレーターは使えない場合がある
  baby: (s) => s.stepFreeStatus !== "not_step_free" && !["stair_lift", "wheelchair_escalator"].includes(s.mode),
  // ゆっくり歩行：エスカレーターは使える。階段は避ける
  slow: (s) => s.mode !== "stairs" && (s.stepFreeStatus !== "not_step_free" || s.mode === "escalator"),
};

/**
 * 起点から、たどれる出口までの経路をすべて返す（出口ごとに区間数の最も少ないもの）。
 * @param {object} g 駅構内グラフ
 * @param {string} fromNodeId ホームか改札のノード
 * @param {{profile?: "wheel"|"baby"|"slow", blockedNodeIds?: Iterable<string>, reverse?: boolean}} [opts]
 *   reverse：向きを逆にして、出口から起点（ホームなど）へ入る経路を探す（findEntranceRoutes）
 * @returns {{exitNodeId: string, segmentIds: string[], routeStatus: string, conditions: string[]}[]}
 */
export function findExitRoutes(g, fromNodeId, { profile = "wheel", blockedNodeIds = [], reverse = false } = {}) {
  const { node, segment } = indexGraph(g);
  const start = node.get(fromNodeId);
  if (!start) return [];
  const blocked = new Set(blockedNodeIds);
  const usable = PROFILE_RULES[profile] ?? PROFILE_RULES.wheel;

  const adj = new Map();
  for (const s of g.segments) {
    if (s.stationId !== start.stationId || !usable(s)) continue;
    const add = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, s.id]); };
    // 入る向きでは、区間を通る向きを逆にする。一方通行の区間は、実際に通れる向きだけが残る
    if (reverse) { add(s.toNodeId, s.fromNodeId); if (s.bidirectional) add(s.fromNodeId, s.toNodeId); }
    else { add(s.fromNodeId, s.toNodeId); if (s.bidirectional) add(s.toNodeId, s.fromNodeId); }
  }

  // 幅優先で区間数の少ない経路を取る。出口は通り抜けない（地上に出たら終わり）
  const prev = new Map([[fromNodeId, null]]);
  const queue = [fromNodeId];
  while (queue.length) {
    const cur = queue.shift();
    if (cur !== fromNodeId && END_KINDS.has(node.get(cur).kind)) continue;
    for (const [next, segId] of adj.get(cur) ?? []) {
      if (prev.has(next) || blocked.has(next)) continue;
      prev.set(next, { from: cur, segId });
      queue.push(next);
    }
  }

  const out = [];
  for (const [id, p] of prev) {
    if (!p || !END_KINDS.has(node.get(id).kind)) continue;
    const segmentIds = [];
    for (let k = id; prev.get(k); k = prev.get(k).from) segmentIds.unshift(prev.get(k).segId);
    // 入る経路は起点から出口へたどった順なので、出口から起点へ進む順に直す
    if (reverse) segmentIds.reverse();
    const segs = segmentIds.map((sid) => segment.get(sid));
    out.push({
      exitNodeId: id,
      segmentIds,
      routeStatus: deriveRouteStatus(segs),
      // 特殊設備は種別と利用条件を必ず添える
      conditions: segs.filter((s) => s.stepFreeStatus === "conditional").map((s) => s.conditions),
    });
  }
  return out;
}

/**
 * 地上（出口）から、指定したホームへ入る経路をすべて返す。区間は出口から進む順に並ぶ。
 * exitNodeId は出口（経路の起点）のノード。
 */
export const findEntranceRoutes = (g, platformNodeId, opts = {}) =>
  findExitRoutes(g, platformNodeId, { ...opts, reverse: true });
