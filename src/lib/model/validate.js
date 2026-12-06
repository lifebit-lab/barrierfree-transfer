import {
  SCHEMA_VERSION, REUSE_STATUSES, CONFIDENCE_LEVELS, NODE_KINDS, SEGMENT_MODES, STEP_FREE_STATUSES,
  ROUTE_STATUSES, EQUIPMENT_STATUSES, COORDINATE_SYSTEMS, RECORD_COLLECTIONS,
} from "./types.js";

/* 駅構内グラフの検証（指示書6.10・7・9.3）。

   旧 network-schema.js と同じく、構造と参照整合の両方を見て、全エラーを返す。
   ここが素通りすると「根拠のない号車」「途中で途切れた出口経路」が画面に出る。 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_OR_MONTH = /^\d{4}-\d{2}(-\d{2})?$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const LAT = [20, 46];
const LON = [122, 154];

const isStr = (v) => typeof v === "string" && v.length > 0;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isIso = (v) => isStr(v) && !Number.isNaN(Date.parse(v));
const optional = (v, ok) => v == null || ok(v);

const ROUTE_START_KINDS = ["platform", "gate"];
const ROUTE_END_KINDS = ["exit", "entrance", "street"];

/* 移動手段ごとに、取りうる段差の状態を絞る。
   階段は段差なしにならない。階段昇降機と車いす対応エスカレーターは
   駅係員の対応が要るので、EVと同じ「段差なし」にはせず conditional に固定する。
   普通のエスカレーターは車いすで使えないので段差なしにしない。 */
const ALLOWED_STEP_FREE = {
  stairs: ["not_step_free"],
  stair_lift: ["conditional"],
  wheelchair_escalator: ["conditional"],
  escalator: ["not_step_free", "unknown"],
  unknown: ["unknown"],
};

/**
 * 区間の並びから、経路の確認状態を導く。
 * 段差の有無と確度の両方が分かっている区間だけを「確認できた区間」と数える。
 */
export function deriveRouteStatus(segments) {
  if (segments.length === 0) return "unknown";
  const known = segments.filter((s) => s.stepFreeStatus !== "unknown" && s.confidence !== "unknown").length;
  if (known === segments.length) return "confirmed";
  return known > 0 ? "partially_confirmed" : "unknown";
}

/** @param {import("./types").StationGraph} g */
export function validateStationGraph(g) {
  const errors = [];
  const push = (m) => errors.push(m);

  if (!g || typeof g !== "object") return { ok: false, errors: ["グラフがオブジェクトでない"] };
  if (g.schemaVersion !== SCHEMA_VERSION) push(`schemaVersion が ${SCHEMA_VERSION} でない（${g.schemaVersion}）`);
  for (const k of ["sources", ...RECORD_COLLECTIONS]) if (!Array.isArray(g[k])) push(`${k} が配列でない`);
  if (errors.length) return { ok: false, errors };

  // ID はコレクションをまたいで一意にする。参照先の取り違えを防ぐため
  const seen = new Set();
  const index = (k) => {
    const m = new Map();
    g[k].forEach((r, i) => {
      if (!isStr(r?.id)) { push(`${k}[${i}]: id がない`); return; }
      if (seen.has(r.id)) push(`${k}: 重複したID（${r.id}）`);
      seen.add(r.id);
      m.set(r.id, r);
    });
    return m;
  };
  const sources = index("sources");
  const lines = index("lines");
  const stations = index("stations");
  const platforms = index("platforms");
  const nodes = index("nodes");
  const segments = index("segments");
  index("boardingPositions");
  index("exitRoutes");
  index("equipmentStatuses");

  // 出典
  for (const s of sources.values()) {
    const at = `出典 ${s.id}`;
    if (!isStr(s.title)) push(`${at}: title がない`);
    if (!isStr(s.publisher)) push(`${at}: publisher がない`);
    if (!REUSE_STATUSES.includes(s.reuseStatus)) push(`${at}: reuseStatus が不正（${s.reuseStatus}）`);
    if (!DAY.test(s.checkedAt || "")) push(`${at}: checkedAt が YYYY-MM-DD でない（${s.checkedAt}）`);
    if (!optional(s.publishedAt, (v) => DAY_OR_MONTH.test(v))) push(`${at}: publishedAt の形式が不正（${s.publishedAt}）`);
    if (!optional(s.effectiveDate, (v) => DAY_OR_MONTH.test(v))) push(`${at}: effectiveDate の形式が不正（${s.effectiveDate}）`);
    if (!optional(s.url, (v) => /^https?:\/\//.test(v))) push(`${at}: url が http(s) でない`);
    if (!optional(s.license, isStr)) push(`${at}: license が文字列でない`);
  }

  /* すべてのレコードに出典を必須にする。確度は出典の種類と矛盾させない：
     「現地確認済み」は独自調査の出典と確認日が、「公式資料に記載」は事業者の資料が要る */
  const checkCommon = (r, at, { conf = true } = {}) => {
    if (!Array.isArray(r.sourceIds) || r.sourceIds.length === 0) { push(`${at}: sourceIds が空`); return; }
    const srcs = [];
    for (const id of r.sourceIds) {
      const s = sources.get(id);
      if (!s) push(`${at}: 未定義の出典を参照（${id}）`);
      else srcs.push(s);
    }
    if (!conf) return;
    if (!CONFIDENCE_LEVELS.includes(r.confidence)) { push(`${at}: confidence が不正（${r.confidence}）`); return; }
    if (!optional(r.verifiedAt, (v) => DAY.test(v))) push(`${at}: verifiedAt が YYYY-MM-DD でない（${r.verifiedAt}）`);
    if (r.confidence === "independently_verified") {
      if (!srcs.some((s) => s.reuseStatus === "independently_collected"))
        push(`${at}: 現地確認済みなのに独自調査の出典がない`);
      if (!r.verifiedAt) push(`${at}: 現地確認済みなのに verifiedAt がない`);
    }
    if (r.confidence === "official_documented" && !srcs.some((s) => s.reuseStatus !== "independently_collected"))
      push(`${at}: 公式資料に記載としているのに事業者の出典がない`);
  };

  // 路線・駅
  for (const l of lines.values()) {
    const at = `路線 ${l.id}`;
    if (!isStr(l.name)) push(`${at}: name がない`);
    if (!isStr(l.operator)) push(`${at}: operator がない`);
    if (!HEX.test(l.color || "")) push(`${at}: color が6桁HEXでない（${l.color}）`);
    checkCommon(l, at, { conf: false });
  }
  for (const s of stations.values()) {
    const at = `駅 ${s.id}`;
    if (!isStr(s.name)) push(`${at}: name がない`);
    if (!isStr(s.nameKana)) push(`${at}: nameKana がない`);
    if (!isStr(s.operator)) push(`${at}: operator がない`);
    if (!Array.isArray(s.lineIds) || s.lineIds.length === 0) push(`${at}: lineIds が空`);
    else for (const id of s.lineIds) if (!lines.has(id)) push(`${at}: 未定義の路線を参照（${id}）`);
    if (!optional(s.codes, (v) => Array.isArray(v) && v.every(isStr))) push(`${at}: codes が文字列の配列でない`);
    if (!optional(s.tel, isStr)) push(`${at}: tel が文字列でない`);
    if (s.stepFreeStatus != null) {
      if (!STEP_FREE_STATUSES.includes(s.stepFreeStatus)) push(`${at}: stepFreeStatus が不正（${s.stepFreeStatus}）`);
      // 段差なしでない駅は、なぜそうなのかを必ず書かせる
      else if (["conditional", "not_step_free"].includes(s.stepFreeStatus) && !isStr(s.stepFreeNote))
        push(`${at}: stepFreeStatus が ${s.stepFreeStatus} なら stepFreeNote で理由を示す`);
    }
    checkCommon(s, at, { conf: false });
  }

  // ホーム
  for (const p of platforms.values()) {
    const at = `ホーム ${p.id}`;
    const st = stations.get(p.stationId);
    if (!st) push(`${at}: 未定義の駅を参照（${p.stationId}）`);
    if (!lines.has(p.lineId)) push(`${at}: 未定義の路線を参照（${p.lineId}）`);
    else if (st && !st.lineIds?.includes(p.lineId)) push(`${at}: 駅 ${p.stationId} に路線 ${p.lineId} が登録されていない`);
    if (!Array.isArray(p.directions) || p.directions.length === 0 || !p.directions.every(isStr))
      push(`${at}: directions が空、または文字列以外を含む`);
    else if (new Set(p.directions).size !== p.directions.length) push(`${at}: directions が重複している`);
    checkCommon(p, at, { conf: false });
  }

  // 設備ノード。座標は駅ごとに座標系を揃える（模式図と地理座標を混ぜると位置関係が嘘になる）
  const coordSystemByStation = new Map();
  for (const n of nodes.values()) {
    const at = `ノード ${n.id}`;
    if (!stations.has(n.stationId)) push(`${at}: 未定義の駅を参照（${n.stationId}）`);
    if (!NODE_KINDS.includes(n.kind)) push(`${at}: kind が不正（${n.kind}）`);
    if (!isStr(n.name)) push(`${at}: name がない`);
    if (!optional(n.externalId, isStr)) push(`${at}: externalId が文字列でない`);
    if (n.kind === "platform") {
      const p = platforms.get(n.platformId);
      if (!p) push(`${at}: ホームのノードが未定義のホームを参照（${n.platformId}）`);
      else if (p.stationId !== n.stationId) push(`${at}: 別の駅のホームを参照（${n.platformId}）`);
    } else if (n.platformId != null) push(`${at}: platform 以外のノードに platformId がある`);
    if (n.coordinates != null) {
      const c = n.coordinates;
      if (!COORDINATE_SYSTEMS.includes(c.coordinateSystem)) push(`${at}: coordinateSystem が不正（${c.coordinateSystem}）`);
      else if (!isNum(c.x) || !isNum(c.y)) push(`${at}: 座標が数値でない`);
      else {
        if (c.coordinateSystem === "geographic" && (c.y < LAT[0] || c.y > LAT[1] || c.x < LON[0] || c.x > LON[1]))
          push(`${at}: 地理座標が日本の範囲外（x=${c.x}, y=${c.y}）`);
        const prev = coordSystemByStation.get(n.stationId);
        if (prev && prev !== c.coordinateSystem) push(`${at}: 駅 ${n.stationId} の中で座標系が混在している`);
        coordSystemByStation.set(n.stationId, c.coordinateSystem);
      }
    }
    checkCommon(n, at);
  }

  // 区間
  for (const s of segments.values()) {
    const at = `区間 ${s.id}`;
    if (!stations.has(s.stationId)) push(`${at}: 未定義の駅を参照（${s.stationId}）`);
    for (const k of ["fromNodeId", "toNodeId"]) {
      const n = nodes.get(s[k]);
      if (!n) push(`${at}: 未定義のノードを参照（${k}=${s[k]}）`);
      else if (n.stationId !== s.stationId) push(`${at}: 別の駅のノードを参照（${k}=${s[k]}）`);
    }
    if (s.fromNodeId === s.toNodeId) push(`${at}: fromNodeId と toNodeId が同一`);
    if (typeof s.bidirectional !== "boolean") push(`${at}: bidirectional が真偽値でない`);
    if (!SEGMENT_MODES.includes(s.mode)) push(`${at}: mode が不正（${s.mode}）`);
    if (!STEP_FREE_STATUSES.includes(s.stepFreeStatus)) push(`${at}: stepFreeStatus が不正（${s.stepFreeStatus}）`);
    else {
      const allowed = ALLOWED_STEP_FREE[s.mode];
      if (allowed && !allowed.includes(s.stepFreeStatus))
        push(`${at}: ${s.mode} の区間は stepFreeStatus を ${allowed.join("／")} にする（${s.stepFreeStatus}）`);
      // 階段昇降機のノードを通る区間も、EVと同じ扱いにしない
      const touchesLift = [s.fromNodeId, s.toNodeId].some((id) => nodes.get(id)?.kind === "stair_lift");
      if (touchesLift && s.stepFreeStatus === "confirmed") push(`${at}: 階段昇降機を通る区間を段差なし（confirmed）にしている`);
      if (s.stepFreeStatus === "conditional" && !isStr(s.conditions)) push(`${at}: conditional なら conditions で利用条件を示す`);
    }
    if (!optional(s.operatingHours, isStr)) push(`${at}: operatingHours が文字列でない`);
    checkCommon(s, at);
  }

  /* 号車（指示書9.3）。号車番号は、1号車の向き・編成両数・出典が揃うときだけ許す。
     揃わなければ positionHint（「浅草寄り」など）だけを出す */
  for (const b of g.boardingPositions) {
    const at = `乗車位置 ${b.id}`;
    const p = platforms.get(b.platformId);
    if (!p) push(`${at}: 未定義のホームを参照（${b.platformId}）`);
    else if (Array.isArray(p.directions) && !p.directions.includes(b.direction))
      push(`${at}: ホーム ${p.id} に方面「${b.direction}」が無い`);
    const t = nodes.get(b.targetNodeId);
    if (!t) push(`${at}: 未定義のノードを参照（${b.targetNodeId}）`);
    else if (p && t.stationId !== p.stationId) push(`${at}: 別の駅の設備を参照（${b.targetNodeId}）`);
    if (!optional(b.positionHint, isStr)) push(`${at}: positionHint が文字列でない`);
    if (b.carNumberFromFront != null) {
      const cars = b.formationAssumption?.cars;
      if (!isStr(b.directionAssumption?.carOneEnd)) push(`${at}: 号車があるのに1号車の向き（directionAssumption）がない`);
      if (!Number.isInteger(cars) || cars < 1) push(`${at}: 号車があるのに編成両数（formationAssumption）がない`);
      if (!Number.isInteger(b.carNumberFromFront) || b.carNumberFromFront < 1 || (Number.isInteger(cars) && b.carNumberFromFront > cars))
        push(`${at}: 号車が1〜編成両数の整数でない（${b.carNumberFromFront}）`);
    } else if (b.positionHint == null && b.confidence !== "unknown") {
      push(`${at}: 号車も位置の目安も無いなら confidence は unknown にする`);
    }
    checkCommon(b, at);
  }

  // 出口経路：区間が端点でつながり、途中に未確認があれば全体を確認済みにしない
  for (const r of g.exitRoutes) {
    const at = `出口経路 ${r.id}`;
    if (!stations.has(r.stationId)) push(`${at}: 未定義の駅を参照（${r.stationId}）`);
    const from = nodes.get(r.fromNodeId);
    const to = nodes.get(r.exitNodeId);
    if (!from) push(`${at}: 未定義のノードを参照（fromNodeId=${r.fromNodeId}）`);
    else if (!ROUTE_START_KINDS.includes(from.kind)) push(`${at}: 起点が ホーム／改札 でない（${from.kind}）`);
    if (!to) push(`${at}: 未定義のノードを参照（exitNodeId=${r.exitNodeId}）`);
    else if (!ROUTE_END_KINDS.includes(to.kind)) push(`${at}: 終点が 出口／入口／地上 でない（${to.kind}）`);
    if (!ROUTE_STATUSES.includes(r.routeStatus)) push(`${at}: routeStatus が不正（${r.routeStatus}）`);
    if (!Array.isArray(r.segmentIds) || r.segmentIds.length === 0) { push(`${at}: segmentIds が空`); checkCommon(r, at); continue; }

    const segs = [];
    let cur = r.fromNodeId;
    let broken = false;
    for (const id of r.segmentIds) {
      const s = segments.get(id);
      if (!s) { push(`${at}: 未定義の区間を参照（${id}）`); broken = true; continue; }
      segs.push(s);
      if (s.stationId !== r.stationId) push(`${at}: 別の駅の区間を参照（${id}）`);
      if (broken) continue;
      if (s.fromNodeId === cur) cur = s.toNodeId;
      else if (s.bidirectional && s.toNodeId === cur) cur = s.fromNodeId;
      else { push(`${at}: 区間 ${id} が前の区間とつながっていない`); broken = true; }
    }
    if (!broken && cur !== r.exitNodeId) push(`${at}: 区間の終点が出口ノードに届いていない（${cur}）`);
    if (segs.length === r.segmentIds.length && ROUTE_STATUSES.includes(r.routeStatus)) {
      const derived = deriveRouteStatus(segs);
      if (ROUTE_STATUSES.indexOf(r.routeStatus) < ROUTE_STATUSES.indexOf(derived))
        push(`${at}: 区間から導ける状態（${derived}）より強い routeStatus（${r.routeStatus}）になっている`);
    }
    checkCommon(r, at);
  }

  // 設備の状態：停止情報が無いことを「稼働中」と見なさない（指示書6.8）
  for (const e of g.equipmentStatuses) {
    const at = `設備状態 ${e.id}`;
    if ((e.nodeId == null) === (e.segmentId == null)) push(`${at}: nodeId と segmentId のどちらか一方だけを指定する`);
    if (e.nodeId != null && !nodes.has(e.nodeId)) push(`${at}: 未定義のノードを参照（${e.nodeId}）`);
    if (e.segmentId != null && !segments.has(e.segmentId)) push(`${at}: 未定義の区間を参照（${e.segmentId}）`);
    if (!EQUIPMENT_STATUSES.includes(e.status)) push(`${at}: status が不正（${e.status}）`);
    if (e.status === "operational" && !isIso(e.observedAt)) push(`${at}: 稼働中とするには observedAt（稼働を確かめた日時）が要る`);
    if (!isIso(e.fetchedAt)) push(`${at}: fetchedAt が日時でない（${e.fetchedAt}）`);
    for (const k of ["startsAt", "endsAt", "observedAt"])
      if (!optional(e[k], isIso)) push(`${at}: ${k} が日時でない（${e[k]}）`);
    if (isIso(e.startsAt) && isIso(e.endsAt) && Date.parse(e.startsAt) > Date.parse(e.endsAt))
      push(`${at}: startsAt が endsAt より後`);
    checkCommon(e, at, { conf: false });
  }

  return { ok: errors.length === 0, errors };
}
