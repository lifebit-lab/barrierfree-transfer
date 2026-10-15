/* 経路探索。
   ノードは「駅」ではなく (駅, 路線) の組。駅を通るコストは
   どの路線で着きどの路線で出るかで変わるため、駅ノードでは乗換を表現できない。

   コスト = 乗車時間 + 乗換時間×係数 + 乗換ペナルティ + 段差リスク
   表示する所要時間（totalMinutes）はペナルティを含まない実時間。 */

/* プロフィール別の重み。
   車椅子は乗換ごとに駅員のスロープ対応待ちが発生するため乗換を強く嫌う。
   stairPenalty は段差ありと判明している乗換（PRD §10 に従い禁止はせず最後の手段にする）。 */
export const PROFILE_WEIGHTS = {
  wheel: { transferPenalty: 15, transferTime: 1.5, riskPenalty: 40, stairPenalty: 240 },
  baby: { transferPenalty: 8, transferTime: 1.3, riskPenalty: 20, stairPenalty: 90 },
  slow: { transferPenalty: 5, transferTime: 1.2, riskPenalty: 10, stairPenalty: 30 },
};

/* 段差なしで通れない確率の見積り（0=確実に通れる, 1=通れない） */
const RISK_BY_CONFIDENCE = { confirmed: 0, estimated: 0.2, needs_check: 0.5, unknown: 0.8 };

export function riskOf(o) {
  if (o.stepFree === false) return 1;
  if (o.stepFree === null) return 0.8;
  return RISK_BY_CONFIDENCE[o.confidence] ?? 0.8;
}

const SEP = "\u0000"; // 駅名・路線IDに現れない区切り
const key = (station, line) => `${station}${SEP}${line}`;
const parse = (k) => {
  const i = k.indexOf(SEP);
  return { station: k.slice(0, i), lineId: k.slice(i + 1) };
};

const transferCost = (t, w) =>
  t.minutes * w.transferTime +
  w.transferPenalty +
  (t.stepFree === false ? w.stairPenalty : w.riskPenalty * riskOf(t));

/* 隣接リストとノード一覧は (ネットワーク, プロフィール) ごとに同じものになる。
   毎回組み直すと駅数に比例して無駄が出るため記憶する。
   ネットワークは差し替えられるので WeakMap で持ち、古いものは回収させる。 */
const graphCache = new WeakMap();

function graphFor(net, profile) {
  let byProfile = graphCache.get(net);
  if (!byProfile) graphCache.set(net, (byProfile = new Map()));
  let g = byProfile.get(profile);
  if (!g) {
    const nodes = [];
    for (const [sid, s] of Object.entries(net.stations))
      for (const lid of s.lines) nodes.push(key(sid, lid));
    byProfile.set(profile, (g = { adj: buildAdjacency(net, PROFILE_WEIGHTS[profile]), nodes }));
  }
  return g;
}

function buildAdjacency(net, w) {
  const adj = new Map();
  const add = (a, b, cost, meta) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a).push({ to: b, cost, ...meta });
  };
  for (const e of net.edges) {
    const ride = { kind: "ride", lineId: e.lineId, minutes: e.minutes };
    add(key(e.from, e.lineId), key(e.to, e.lineId), e.minutes, ride);
    add(key(e.to, e.lineId), key(e.from, e.lineId), e.minutes, ride);
  }
  for (const t of net.transfers) {
    const cost = transferCost(t, w);
    // 駅名が違う乗換もあるため、駅ではなく (駅,路線) の組どうしを結ぶ
    const a = key(t.fromStation, t.fromLine);
    const b = key(t.toStation, t.toLine);
    add(a, b, cost, { kind: "transfer", transfer: t });
    add(b, a, cost, { kind: "transfer", transfer: t });
  }
  return adj;
}

/* ダイクストラ。ノード数は286駅で概ね600程度のため、
   未確定集合の線形走査で十分（実測で1ms未満）。ヒープは入れない。 */
function dijkstra(nodes, adj, sources, targets) {
  const dist = new Map(nodes.map((n) => [n, Infinity]));
  const prev = new Map();
  const done = new Set();
  for (const s of sources) if (dist.has(s)) dist.set(s, 0);

  for (;;) {
    let u = null;
    let best = Infinity;
    for (const n of nodes) {
      if (done.has(n)) continue;
      const d = dist.get(n);
      if (d < best) { best = d; u = n; }
    }
    if (u === null) break; // 残りは到達不能
    done.add(u);
    if (targets.has(u)) break;
    for (const e of adj.get(u) ?? []) {
      if (done.has(e.to)) continue;
      const nd = best + e.cost;
      if (nd < dist.get(e.to)) {
        dist.set(e.to, nd);
        prev.set(e.to, { from: u, edge: e });
      }
    }
  }
  return { dist, prev };
}

/* 連続する同一路線の乗車をひとつの区間にまとめる（UIは乗車1回につき1枚のカード） */
function toLegs(path) {
  const legs = [];
  for (const { edge, from, to } of path) {
    if (edge.kind === "transfer") {
      const t = edge.transfer;
      // 経路の向きに合わせて降車側・乗車側を決める
      const forward = from.station === t.fromStation && from.lineId === t.fromLine;
      legs.push({
        kind: "transfer",
        station: forward ? t.fromStation : t.toStation,       // 降車する駅
        toStation: forward ? t.toStation : t.fromStation,     // 乗車する駅（違えば徒歩移動）
        fromLine: forward ? t.fromLine : t.toLine,
        toLine: forward ? t.toLine : t.fromLine,
        minutes: t.minutes, stepFree: t.stepFree, confidence: t.confidence,
        source: t.source, verifiedAt: t.verifiedAt,
      });
      continue;
    }
    const last = legs[legs.length - 1];
    if (last?.kind === "ride" && last.lineId === edge.lineId) {
      last.stations.push(to.station);
      last.minutes += edge.minutes;
      last.alightAt = to.station;
    } else {
      legs.push({
        kind: "ride", lineId: edge.lineId, stations: [from.station, to.station],
        boardAt: from.station, alightAt: to.station, minutes: edge.minutes,
      });
    }
  }
  return legs;
}

function collectWarnings(net, legs, from, to) {
  const w = [];
  for (const id of [from, to]) {
    const s = net.stations[id];
    if (s.stepFree !== true)
      w.push({ type: "station_step_free", station: id, stepFree: s.stepFree, confidence: s.confidence });
  }
  for (const l of legs) {
    if (l.kind !== "transfer") continue;
    if (l.stepFree === false) w.push({ type: "transfer_has_stairs", ...l });
    else if (l.stepFree === null) w.push({ type: "transfer_step_free_unknown", ...l });
    else if (l.confidence === "needs_check" || l.confidence === "unknown")
      w.push({ type: "transfer_low_confidence", ...l });
  }
  return w;
}

/**
 * 段差なしを優先した経路を1本返す。
 * @returns {{ok:true, ...}|{ok:false, reason:"same"|"unknown_station"|"unreachable"}}
 */
export function findRoute(net, from, to, profileId = "wheel") {
  if (from === to) return { ok: false, reason: "same" };
  if (!net.stations[from] || !net.stations[to]) return { ok: false, reason: "unknown_station" };

  // 未知のプロフィールは車椅子にフォールバックし、実際に使った側を結果に返す
  const profile = PROFILE_WEIGHTS[profileId] ? profileId : "wheel";
  const { adj, nodes } = graphFor(net, profile);

  const sources = net.stations[from].lines.map((l) => key(from, l));
  const targets = new Set(net.stations[to].lines.map((l) => key(to, l)));

  const { dist, prev } = dijkstra(nodes, adj, sources, targets);

  let goal = null;
  let cost = Infinity;
  for (const t of targets) {
    const d = dist.get(t);
    if (d !== undefined && d < cost) { cost = d; goal = t; }
  }
  if (goal === null || cost === Infinity) return { ok: false, reason: "unreachable" };

  // 経路を復元
  const path = [];
  for (let n = goal; prev.has(n); ) {
    const { from: p, edge } = prev.get(n);
    path.unshift({ edge, from: parse(p), to: parse(n) });
    n = p;
  }

  const legs = toLegs(path);
  const totalMinutes = legs.reduce((s, l) => s + l.minutes, 0);
  return {
    ok: true, from, to, profile,
    totalMinutes, cost,
    transferCount: legs.filter((l) => l.kind === "transfer").length,
    legs,
    warnings: collectWarnings(net, legs, from, to),
  };
}
