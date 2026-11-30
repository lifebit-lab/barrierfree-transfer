/* 駅構内グラフを、画面が表示する形に組み直す。
   画面は描くだけにして、何を出して何を出さないかの判断はここに集める（テストできるように）。 */

const cache = new WeakMap();

/** グラフの索引。同じグラフには1度だけ作る */
export function indexGraph(g) {
  if (cache.has(g)) return cache.get(g);
  const byId = (k) => new Map(g[k].map((r) => [r.id, r]));
  const group = (k, key) => {
    const m = new Map();
    for (const r of g[k]) {
      if (!m.has(r[key])) m.set(r[key], []);
      m.get(r[key]).push(r);
    }
    return m;
  };
  const idx = {
    station: byId("stations"), line: byId("lines"), node: byId("nodes"), segment: byId("segments"),
    source: new Map(g.sources.map((s) => [s.id, s])),
    platformsByStation: group("platforms", "stationId"),
    routesByStation: group("exitRoutes", "stationId"),
    nodesByStation: group("nodes", "stationId"),
  };
  cache.set(g, idx);
  return idx;
}

/** 駅検索の候補（StationPicker が受け取る形）。同じ名前の駅を見分けられるよう、路線名を添える */
export const stationOptions = (g) => {
  const { line } = indexGraph(g);
  return g.stations.map((s) => ({
    id: s.id, name: s.name, kana: s.nameKana, lines: s.lineIds,
    detail: s.lineIds.map((id) => line.get(id)?.name).filter(Boolean).join("・"),
  }));
};

/** 駅ナンバリング（都営は「A-02」、メトロは「G01」）の路線記号の部分。数字の前の英字だけを見る */
export const codeLetter = (code) => /^([A-Za-z]+)-?\d/.exec(code ?? "")?.[1] ?? null;

/** 駅ナンバリングの数字の部分 */
export const codeNumber = (code) => /(\d+)$/.exec(code ?? "")?.[1] ?? null;

/** 路線ごとの表示用情報。駅ナンバリングは路線記号（A-02 の A、G01 の G）で路線に対応させる */
export function stationLines(g, station) {
  const { line } = indexGraph(g);
  return station.lineIds.map((id) => {
    const l = line.get(id);
    const letter = id.split(":").pop();
    const code = (station.codes ?? []).find((c) => codeLetter(c) === letter) ?? null;
    return { id, name: l.name, color: l.color, letter, code };
  });
}

/**
 * 経路をたどって、場所とその間の移動手段の並びにする。
 * エレベーターのノードは「場所」ではなく、場所と場所の間の移動として出す。
 * @returns {{place?: object, via?: object}[]}
 */
export function routeSteps(g, route) {
  const { node, segment } = indexGraph(g);
  const path = [route.fromNodeId];
  // 推定でつないだ区間（資料に書かれていないつながり）は、着いた場所に根拠（区間の note）を添える
  const guesses = [null];
  let cur = route.fromNodeId;
  for (const id of route.segmentIds) {
    const s = segment.get(id);
    cur = s.fromNodeId === cur ? s.toNodeId : s.fromNodeId;
    path.push(cur);
    guesses.push(s.confidence === "estimated" ? s.note ?? "" : null);
  }
  return path.map((id, i) => {
    const n = node.get(id);
    if (n.kind === "elevator") return { via: n };
    return guesses[i] == null ? { place: n } : { place: n, guess: guesses[i] };
  });
}

/**
 * 駅の出口ごとに、たどれる経路をまとめる。
 * ホームからの経路を先に、改札からの経路を後に並べる（乗ってきた人が先に知りたいのはホームから）。
 */
export function exitsOfStation(g, stationId) {
  const { node, routesByStation } = indexGraph(g);
  const byExit = new Map();
  for (const r of routesByStation.get(stationId) ?? []) {
    if (!byExit.has(r.exitNodeId)) byExit.set(r.exitNodeId, { exit: node.get(r.exitNodeId), routes: [] });
    byExit.get(r.exitNodeId).routes.push({ route: r, from: node.get(r.fromNodeId) });
  }
  const rank = (x) => (x.from.kind === "platform" ? 0 : 1);
  return [...byExit.values()]
    .map((e) => ({ ...e, routes: e.routes.sort((a, b) => rank(a) - rank(b)) }))
    .sort((a, b) => a.exit.name.localeCompare(b.exit.name, "ja", { numeric: true }));
}

/**
 * ノードがどの路線のものか。乗換駅では、同じ名前の改札やホームが路線ごとに別にあるので、見分けに使う。
 * ホームは記録の路線、それ以外は、ノードIDの「:路線記号:」（例 metro:赤坂見附:M:g:…）から。
 * 番号つきの出入口は路線で共有するので null。
 */
export function lineOfNode(g, node) {
  const idx = indexGraph(g);
  if (node.platformId) {
    const p = g.platforms.find((x) => x.id === node.platformId);
    return p ? idx.line.get(p.lineId) ?? null : null;
  }
  const st = idx.station.get(node.stationId);
  for (const id of st?.lineIds ?? []) {
    if (node.id.includes(`:${id.split(":").pop()}:`)) return idx.line.get(id);
  }
  return null;
}

/** 駅のエレベーター */
export const elevatorsOfStation = (g, stationId) =>
  (indexGraph(g).nodesByStation.get(stationId) ?? []).filter((n) => n.kind === "elevator");

/**
 * 当日の停止情報（/api/live の evOutages）のうち、指定したエレベーターに当たるもの。
 * 事業者のEV IDで突き合わせる。IDが無いEVは突き合わせられないので、何も返さない
 * （返さないことは「止まっていない」を意味しない。画面はそう断る）。
 */
export function outagesFor(elevators, evOutages) {
  const ids = new Set(elevators.map((n) => n.externalId).filter(Boolean));
  return (evOutages ?? []).filter((o) => o.evId && ids.has(o.evId));
}

/**
 * 当日の停止（/api/live の evOutages）に当たるエレベーターのノードID。経路探索に渡して避ける。
 * 事業者のEV IDが無いEVは結べないので含まれない（含まれないことは「止まっていない」を意味しない）。
 */
export function blockedNodeIds(elevators, evOutages) {
  const stopped = new Set(outagesFor(elevators, evOutages).map((o) => o.evId));
  return elevators.filter((n) => stopped.has(n.externalId)).map((n) => n.id);
}

/**
 * 停止情報の取得元があるか。EV IDを持つEVが1基も無い駅（東京メトロなど）は、
 * 停止が無いのではなく、取得元が無い。画面はそれを「停止なし」と区別して伝える。
 */
export const hasOutageSource = (elevators) => elevators.some((n) => n.externalId);

/** 経路の出典（重複を除いて、台帳の情報つきで） */
export function sourcesOf(g, ...records) {
  const { source } = indexGraph(g);
  const ids = [...new Set(records.flatMap((r) => r?.sourceIds ?? []))];
  return ids.map((id) => source.get(id)).filter(Boolean);
}

/** 「2024-01-21」→「2024年1月21日」、「2026-10」→「2026年10月」 */
export function fmtDate(v) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(v ?? "");
  if (!m) return null;
  return `${m[1]}年${Number(m[2])}月${m[3] ? `${Number(m[3])}日` : ""}`;
}

/** ISO日時 →「10:12」（日本時間） */
export function fmtTime(iso) {
  const t = Date.parse(iso ?? "");
  if (Number.isNaN(t)) return null;
  const d = new Date(t + 9 * 3600 * 1000);
  return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** 出口名から札に載せる番号を取り出す。「A3出入口」→ A3、「出入口(大島口)」→ 大島口 */
export function exitCode(name) {
  const m = /^(.*?)出入口(?:\((.+)\))?$/.exec(name ?? "");
  if (!m) return { code: name, rest: null };
  const code = m[1].replace(/番$/, "") || m[2] || "出口";
  return { code, rest: m[1] ? m[2] ?? null : null };
}
