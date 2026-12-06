import { indexGraph, stationLines, codeNumber } from "./stationView.js";
import { findExitRoutes, findEntranceRoutes } from "./stationRoute.js";
import { weakerConfidence } from "./model/confidence.js";
import { findRoute } from "./route.js";

/* 出発駅の地上から、到着駅の地上までの行程（指示書：号車案内と出口案内の一体化）。

     出発駅 地上 → 改札 → ホーム ── 乗車（号車）── 到着駅 ホーム → 改札 → 地上

   駅の中は stationRoute.js（駅構内グラフ）、駅と駅の間は次のとおり。
     都営どうし     … route.js の findRoute（乗換も扱う）
     同じ路線の駅   … 駅ナンバリングの並び（東京メトロ銀座線など。所要時間は持たない）
     それ以外       … 案内できない（理由を返す）。乗換のデータが無いものを推測でつなげない

   号車は、到着駅のホームでエレベーターに近い号車に乗れば、降りてすぐエレベーターへ行ける、という考え。
   出発駅では、その号車の位置にあるエレベーターから入る経路を選ぶ（歩く距離が減る）。 */

/** 駅の、その路線での駅ナンバリング（数字）。無ければ NaN */
function lineNumber(g, station, lineId) {
  const l = stationLines(g, station).find((x) => x.id === lineId);
  return Number(codeNumber(l?.code) ?? NaN);
}

/** 経路の確度：使った区間のうち最も弱いもの */
const routeConfidence = (segs) => segs.map((s) => s.confidence).reduce(weakerConfidence);

/**
 * 乗車区間（駅の並び）を作る。
 * @returns {{ok:true, legs: object[]}|{ok:false, reason: string}}
 */
function rideLegs(g, net, from, to, profile, pick = null) {
  const idx = indexGraph(g);
  const isToei = (s) => s.id.startsWith("toei:");
  const lineOf = (id) => idx.line.get(id);

  // 都営どうし：既存の経路探索（乗換・所要時間つき）
  if (isToei(from) && isToei(to)) {
    const r = findRoute(net, from.name, to.name, profile);
    if (!r.ok) return { ok: false, reason: r.reason };
    const legs = r.legs.map((l) => {
      if (l.kind === "transfer") {
        return {
          kind: "transfer", station: l.station, toStation: l.toStation, minutes: l.minutes,
          fromLineId: `toei:${l.fromLine}`, toLineId: `toei:${l.toLine}`,
          // 乗換駅の構内移動は、確認できているものだけ段差なしと言う
          stepFree: l.stepFree, confidence: l.confidence, verifiedAt: l.verifiedAt, source: l.source,
        };
      }
      const line = lineOf(`toei:${l.lineId}`);
      return {
        kind: "ride", lineId: line.id, lineName: line.name, color: line.color,
        boardName: l.boardAt, alightName: l.alightAt, stationNames: l.stations, minutes: l.minutes,
      };
    });
    return { ok: true, legs };
  }

  // 事業者をまたぐ乗換は、駅どうしのつながりのデータが無いので案内できない
  const operator = (st) => st.id.split(":")[0];
  if (operator(from) !== operator(to)) return { ok: false, reason: "cross_operator" };

  // 同じ路線の駅どうし：駅ナンバリングの並び
  const shared = from.lineIds.filter((id) => to.lineIds.includes(id));
  if (shared.length) {
    /* 2つ以上の路線が共通するとき（銀座線と日比谷線の銀座・上野など）は、駅ナンバリングの差が小さい
       （途中の駅が少ない）路線を選ぶ。並びが分からない路線は選ばない。差が同じ路線は利用者が選べるように
       lineOptions で返し、指定（pick）があればその路線、無ければ先に登録された路線 */
    const gap = (id) => Math.abs(lineNumber(g, from, id) - lineNumber(g, to, id));
    const ordered = shared.filter((id) => !Number.isNaN(gap(id))).sort((x, y) => gap(x) - gap(y));
    if (!ordered.length) return { ok: false, reason: "no_station_order" };
    const tied = ordered.filter((id) => gap(id) === gap(ordered[0]));
    const lineId = tied.includes(pick) ? pick : tied[0];
    const a = lineNumber(g, from, lineId);
    const b = lineNumber(g, to, lineId);
    const on = g.stations
      .filter((s) => s.lineIds.includes(lineId) && !Number.isNaN(lineNumber(g, s, lineId)))
      .sort((x, y) => lineNumber(g, x, lineId) - lineNumber(g, y, lineId));
    const between = on.filter((s) => {
      const n = lineNumber(g, s, lineId);
      return n >= Math.min(a, b) && n <= Math.max(a, b);
    });
    if (b < a) between.reverse();
    const line = lineOf(lineId);
    return {
      ok: true,
      legs: [{
        kind: "ride", lineId, lineName: line.name, color: line.color,
        boardName: from.name, alightName: to.name, stationNames: between.map((s) => s.name),
        // 駅間の所要時間は資料に無いので持たない
        minutes: null,
        // 進む向きの終点（ホームの方面の書き方が終点の駅名のとき用）
        terminalName: (b < a ? on[0] : on.at(-1)).name,
      }],
      lineOptions: tied.length > 1 ? tied : null,
    };
  }

  // 同じ事業者でも、路線が違えば乗換が要る。メトロの乗換のデータはまだ無い
  return { ok: false, reason: "no_shared_line" };
}

/**
 * 進む向きに合うホームの方面。書き方は事業者で違う：都営は隣の駅（「馬込方面」）、メトロは終点（「渋谷方面」）。
 * 乗る側は次の駅と終点、降りる側は終点だけ（降りた先の駅名は、この行程からは分からない）。
 */
function directionLabels(leg, side) {
  const next = side === "board" ? leg.stationNames[1] : null;
  return [next && `${next}方面`, leg.terminalName && `${leg.terminalName}方面`].filter(Boolean);
}

/**
 * その駅・路線のホームのうち、進む向きに合うもの。
 * 合うものが無ければ（終点で折り返すホームなど）その路線のホームすべて。
 */
function platformsFor(g, stationId, lineId, labels) {
  const all = (indexGraph(g).platformsByStation.get(stationId) ?? []).filter((p) => p.lineId === lineId);
  const hit = all.filter((p) => p.directions.some((d) => labels.includes(d)));
  return { platforms: hit.length ? hit : all, matched: hit.length > 0 };
}

/** ホームの乗車位置：エレベーター（または階段昇降機）のノード → 乗車位置の配列（編成ごとに1つ。号車と、その根拠） */
function positionsOf(g, platformIds) {
  const m = new Map();
  for (const b of g.boardingPositions) {
    if (!platformIds.has(b.platformId)) continue;
    const list = m.get(b.targetNodeId) ?? [];
    if (!list.some((x) => x.formationAssumption?.cars === b.formationAssumption?.cars)) list.push(b);
    m.set(b.targetNodeId, list);
  }
  return m;
}

/** 経路の号車：先頭の編成の号車と、編成ごとの号車（[{cars, car}]） */
const carsOf = (list) => ({
  position: list[0] ?? null, car: list[0]?.carNumberFromFront ?? null,
  byFormation: list.map((b) => ({ cars: b.formationAssumption.cars, car: b.carNumberFromFront })),
});

/**
 * 出発駅と到着駅の号車の差。同じ両数の編成どうしで比べ、差が最も大きい編成を返す
 * （同じ両数の編成が無ければ、先頭の編成どうし）。どちらかの号車が分からなければ null。
 * cars は、編成によって号車が違うときだけ、その編成の両数（どの編成でも同じなら null）。
 */
function carGap(dep, arr) {
  if (arr.car == null || dep?.car == null) return null;
  const pairs = arr.byFormation.map((a) => [dep.byFormation.find((d) => d.cars === a.cars), a]).filter(([d]) => d);
  if (!pairs.length) pairs.push([dep.byFormation[0], arr.byFormation[0]]);
  const diff = ([d, a]) => Math.abs(d.car - a.car);
  const worst = pairs.reduce((x, y) => (diff(y) > diff(x) ? y : x));
  const same = pairs.every(([d, a]) => d.car === worst[0].car && a.car === worst[1].car);
  return { gap: diff(worst), from: worst[0].car, to: worst[1].car, cars: same ? null : worst[1].cars };
}

/**
 * 経路の、ホームに接する最初（または最後）の設備と、その乗車位置。設備を使わず歩く経路や、
 * 乗車位置が資料に無い設備では、乗車位置は null（号車を断定しない）。
 */
function equipmentAtPlatform(g, route, positions, platformSide) {
  const { segment } = indexGraph(g);
  const ids = route.segmentIds;
  const seg = segment.get(platformSide === "first" ? ids[0] : ids.at(-1));
  if (!seg) return { ev: null, ...carsOf([]) };
  // 設備ノード（区間の両端のうち、ホームでも改札でも出口でもない側）
  const ev = [seg.fromNodeId, seg.toNodeId].find((n) => positions.has(n)) ?? null;
  return { ev, ...carsOf(ev ? positions.get(ev) : []) };
}

/* よい行程が先に来る順：同じ号車でそろう → 号車が分かる → 区間が少ない */
const length = (i) => (i.departure?.segmentIds.length ?? 99) + i.arrival.segmentIds.length;
const better = (a, b) =>
  (b.sameCar === true) - (a.sameCar === true) ||
  (b.boardCar != null) - (a.boardCar != null) ||
  length(a) - length(b);

/** 確度の強い方が先（負なら a が強い） */
const stronger = (a, b) => (a === b ? 0 : weakerConfidence(a, b) === a ? 1 : -1);

/** 2つの行程案のどちらがよいか（負なら a）：案内できる → 地上へ出られる出口がある → 先頭の行程の確度が強い → 先頭の行程がよい */
function comparePlans(a, b) {
  const has = (p) => p.ok && p.itineraries.length > 0;
  const d = (b.ok - a.ok) || (has(b) - has(a));
  if (d || !has(a)) return d;
  const [x, y] = [a.itineraries[0], b.itineraries[0]];
  return stronger(x.confidence, y.confidence) || better(x, y);
}

/**
 * 地上から地上までの行程を組み立てる。
 * 到着駅の出口ごとに1つの行程を作り、出発駅は、その号車に近い設備から入る経路を選ぶ。
 *
 * @param {object} g 駅構内グラフ（本番データ、開発時は開発用データを合わせたもの）
 * @param {object} net 駅間の経路探索用ネットワーク（network.json）
 * @param {string} fromId 出発駅のID
 * @param {string} toId 到着駅のID
 * @param {{profile?: string, blockedNodeIds?: Iterable<string>}} [opts]
 */
export function planJourney(g, net, fromId, toId, { profile = "wheel", blockedNodeIds = [], lineId = null } = {}) {
  const idx = indexGraph(g);
  const from = idx.station.get(fromId);
  const to = idx.station.get(toId);
  if (!from || !to) return { ok: false, reason: "unknown_station" };
  if (fromId === toId) return { ok: false, reason: "same" };

  const ride = rideLegs(g, net, from, to, profile, lineId);
  if (!ride.ok) return ride;
  /* 駅数が同じ路線が2つ以上あり、路線の指定が無ければ、路線ごとに組んで案内のよいほうを返す */
  const { lineOptions = null } = ride;
  if (lineOptions && !lineOptions.includes(lineId)) {
    return lineOptions
      .map((id) => planJourney(g, net, fromId, toId, { profile, blockedNodeIds, lineId: id }))
      .reduce((best, p) => (comparePlans(p, best) < 0 ? p : best));
  }
  const { legs } = ride;
  const rides = legs.filter((l) => l.kind === "ride");
  const first = rides[0];
  const last = rides.at(-1);
  const base = { profile };

  // 出発駅：乗るホーム
  const board = platformsFor(g, fromId, first.lineId, directionLabels(first, "board"));
  if (!board.platforms.length) return { ok: false, reason: "no_platform", ...(lineOptions && { lineOptions }) };
  const boardPositions = positionsOf(g, new Set(board.platforms.map((p) => p.id)));

  // 到着駅：降りるホーム
  const alight = platformsFor(g, toId, last.lineId, directionLabels(last, "alight"));
  if (!alight.platforms.length) return { ok: false, reason: "no_platform", ...(lineOptions && { lineOptions }) };
  const alightPositions = positionsOf(g, new Set(alight.platforms.map((p) => p.id)));
  const platformNodes = (stationId) => (idx.nodesByStation.get(stationId) ?? []).filter((n) => n.kind === "platform");
  const nodeOfPlatform = (p) => platformNodes(p.stationId).find((n) => n.platformId === p.id);
  // 探索の起点にしたホーム以外のホームは通らない（線路を越える経路を作らない）
  const without = (start) => ({ ...base, blockedNodeIds: [...blockedNodeIds, ...platformNodes(start.stationId).filter((n) => n.id !== start.id).map((n) => n.id)] });

  // 到着駅：ホーム → 地上（出口ごと）
  const arrivals = alight.platforms.flatMap((p) => {
    const start = nodeOfPlatform(p);
    return start ? findExitRoutes(g, start.id, without(start)).map((r) => ({ ...r, fromNodeId: start.id })) : [];
  }).map((r) => {
    return { ...r, ...equipmentAtPlatform(g, r, alightPositions, "first") };
  });

  // 出発駅：地上 → ホーム（出口ごと）
  const departures = board.platforms.flatMap((p) => {
    const goal = nodeOfPlatform(p);
    return goal ? findEntranceRoutes(g, goal.id, without(goal)).map((r) => ({ ...r, fromNodeId: r.exitNodeId, platformNodeId: goal.id })) : [];
  }).map((r) => {
    return { ...r, ...equipmentAtPlatform(g, r, boardPositions, "last") };
  });

  const segOf = (r) => r.segmentIds.map((id) => idx.segment.get(id));
  const rank = { independently_verified: 0, official_documented: 1, estimated: 2, needs_verification: 3, unknown: 4 };

  /* 到着駅の出口ごとに、出発駅の入り方を選ぶ。
     号車が分かっているなら同じ号車の設備を優先し、無ければ近い号車、号車が分からなければ区間の少ない経路。 */
  const itineraries = arrivals.map((arr) => {
    const score = (dep) => [carGap(dep, arr)?.gap ?? Infinity, dep.segmentIds.length, rank[routeConfidence(segOf(dep))] ?? 9];
    const dep = [...departures].sort((a, b) => {
      const [x, y] = [score(a), score(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    })[0] ?? null;
    const gap = carGap(dep, arr);
    const sameCar = gap ? gap.gap === 0 : null;
    const warnings = [];
    if (!dep) warnings.push({ type: "no_entry" });
    if (arr.car == null) warnings.push({ type: "no_car" });
    if (sameCar === false) warnings.push({
      type: "walk_on_platform", from: gap.from, to: gap.to, ...(gap.cars && { cars: gap.cars }),
    });
    // 乗換：段差なしで乗り換えられるか未確認のもの、と、乗換駅の構内の順路を載せていないこと（乗換があれば常に）
    for (const l of legs) if (l.kind === "transfer" && l.stepFree !== true) warnings.push({ type: "transfer_unconfirmed", station: l.station });
    if (legs.length > 1) warnings.push({ type: "transfer_route_not_detailed" });
    const parts = [dep, arr].filter(Boolean);
    // 段差なく通れるか資料で確かめられていない区間（推定でつないだ区間など）
    if (parts.flatMap(segOf).some((s) => s.stepFreeStatus === "unknown")) warnings.push({ type: "step_free_unknown" });
    return {
      id: `${dep?.fromNodeId ?? "none"}|${arr.exitNodeId}`,
      departure: dep, arrival: arr,
      boardCar: arr.car, sameCar,
      // 乗る号車の根拠：1号車の向きと編成両数の前提、確度、出典（号車が分からなければ null）
      carBasis: arr.position ? {
        carOneEnd: arr.position.directionAssumption.carOneEnd, cars: arr.position.formationAssumption.cars,
        formations: arr.byFormation,
        confidence: arr.position.confidence, sourceIds: arr.position.sourceIds,
      } : null,
      departureEv: dep?.ev ?? null, arrivalEv: arr.ev,
      conditions: parts.flatMap((r) => r.conditions),
      confidence: parts.flatMap(segOf).map((s) => s.confidence).reduce(weakerConfidence),
      // 到着駅のホームから出口までの確度（出口ごとの違いを示すとき用）
      arrivalConfidence: routeConfidence(segOf(arr)),
      // 出発側が無い、または乗換の構内移動が未確認なら、全体を確認済みと言わない
      status: !dep || legs.length > 1 ? "partially_confirmed"
        : [dep, arr].every((r) => r.routeStatus === "confirmed") ? "confirmed" : "partially_confirmed",
      warnings,
    };
  });

  itineraries.sort(better);

  /* 同じ出口へ向かう行程は1つにまとめる。降りるホームが2つ以上の候補になる駅（終点など）では、
     どちらのホームからも同じ出口へ行けるので、重複して並ぶ。並べ替えたあとの先頭（最もよいもの）を残す */
  const seen = new Set();
  const unique = itineraries.filter((i) => {
    if (seen.has(i.arrival.exitNodeId)) return false;
    seen.add(i.arrival.exitNodeId);
    return true;
  });

  return {
    ok: true, from, to, profile, legs, itineraries: unique, lineOptions,
    boardPlatformMatched: board.matched, alightPlatformMatched: alight.matched,
  };
}
