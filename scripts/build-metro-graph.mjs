// 東京メトロ銀座線の駅構内グラフ（src/data/station-graph.pending.json）を生成する。
// 開発用。バリアフリー便利帳（許諾待ち）の書き起こしから作るため、本番には入れない。
//
//   入力: data-src/binran/ginza.json（便利帳を目視で書き起こしたもの。Git対象外）
//   出力: src/data/station-graph.pending.json（Git対象外・開発ビルドだけが読む）
//
// ・EVでつながる区間と、「同一階」の注記による歩ける区間だけを段差なしの区間にする
// ・エスカレーターは段差なしの区間にしない（車いす対応エスカレーターと階段昇降機は「条件付き」）
// ・名前が違う改札どうしは、同じ改札と書かれていない限りつなげない（gap として報告する）
// ・号車は、便利帳の「N号車付近」と編成図（1号車の向き・両数）がそろうものだけ作る
//
// 実行: node scripts/build-metro-graph.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHEMA_VERSION, emptyGraph } from "../src/lib/model/types.js";
import { validateStationGraph } from "../src/lib/model/validate.js";
import { weakerConfidence } from "../src/lib/model/confidence.js";
import { findExitRoutes } from "../src/lib/stationRoute.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_FILE = join(root, "data-src/binran/ginza.json");
const OUT = join(root, "src/data/station-graph.pending.json");

const book = JSON.parse(readFileSync(SRC_FILE, "utf8"));
const SRC = "tokyometro-binran";
const OPERATOR = "東京地下鉄";
const LINE_ID = `metro:${book.line.code}`;
const CONDITION_LIFT = "駅係員の対応が必要（階段昇降機）";
const CONDITION_WCES = "駅係員の対応が必要（車いす対応エスカレーター）";

const g = emptyGraph();
g.schemaVersion = SCHEMA_VERSION;
g.sources.push({
  id: SRC, title: `${book.source.title}（銀座線）`, publisher: book.source.publisher, url: book.source.url,
  publishedAt: book.source.publishedAt, effectiveDate: book.source.effectiveDate,
  checkedAt: book.source.readAt, reuseStatus: "permission_pending", license: null,
});
g.lines.push({ id: LINE_ID, name: book.line.name, operator: OPERATOR, color: book.line.color, sourceIds: [SRC] });

const DOCUMENTED = "official_documented";
const sourceIds = [SRC];
const pad = (n) => String(n).padStart(2, "0");

for (const s of book.stations) {
  const sid = `metro:${s.name}`;
  const nodes = new Map();
  const segs = [];

  // ── 駅・ホーム
  g.stations.push({
    id: sid, name: s.name, nameKana: s.kana, operator: OPERATOR, lineIds: [LINE_ID],
    codes: [`${book.line.code}${pad(s.no)}`], tel: s.tel,
    // ◎ は「原則エレベーターで段差を解消」、○ は車いす対応エスカレーター・階段昇降機を含む（駅係員の対応が必要）
    stepFreeStatus: s.route === "◎" ? "confirmed" : "conditional",
    stepFreeNote: s.route === "◎"
      ? "バリアフリールート◎：駅の出入口からホームまで、原則としてエレベーター（スロープを含む）で段差を解消できる"
      : "バリアフリールート○：エレベーター、車いす対応エスカレーター、階段昇降機で段差を解消できる。車いすの場合は駅係員の対応が必要",
    sourceIds,
  });
  const platformIds = new Map(); // 番線 → { platformId, nodeId, dirs }
  for (const p of s.platforms) {
    const platformId = `${sid}:${book.line.code}:p${p.n}`;
    const nodeId = `${sid}:p${p.n}`;
    g.platforms.push({
      id: platformId, stationId: sid, lineId: LINE_ID, directions: p.dirs,
      track: p.n === 0 ? null : `${p.n}番線`, layout: null, sourceIds,
    });
    nodes.set(nodeId, {
      id: nodeId, stationId: sid, kind: "platform", name: p.n === 0 ? "ホーム" : `${p.n}番線ホーム`,
      platformId, level: null, confidence: DOCUMENTED, sourceIds,
    });
    platformIds.set(p.n, { platformId, nodeId, dirs: p.dirs });
  }

  // ── 場所（トークン）をノードにする
  const place = (tok) => {
    const i = tok.indexOf(":");
    const [kind, rest] = [tok.slice(0, i), tok.slice(i + 1)];
    if (kind === "p") {
      const p = platformIds.get(Number(rest));
      if (!p) throw new Error(`${s.name}: 未定義の番線 ${tok}`);
      return p.nodeId;
    }
    const make = (id, k, name) => {
      if (!nodes.has(id)) nodes.set(id, { id, stationId: sid, kind: k, name, level: null, confidence: DOCUMENTED, sourceIds });
      return id;
    };
    if (kind === "g") return make(`${sid}:g:${rest}`, "gate", rest);
    if (kind === "v") return make(`${sid}:v:${rest}`, "other", rest);
    if (kind === "xs") return make(`${sid}:xs:${rest}`, "street", rest);
    if (kind === "xn") return make(`${sid}:xn:${rest}`, "exit", rest.split("@")[0]);
    if (kind === "x") {
      const m = /^([^()]+)(\(.+\))?$/.exec(rest);
      if (!m) throw new Error(`${s.name}: 出入口の書式が不正 ${tok}`);
      return make(`${sid}:x:${rest}`, "exit", `${m[1]}出入口${m[2] ?? ""}`);
    }
    throw new Error(`${s.name}: 不明なトークン ${tok}`);
  };
  const addSeg = (seg) => segs.push({
    stationId: sid, bidirectional: true, operatingHours: null, confidence: DOCUMENTED, sourceIds, ...seg,
  });
  const pushPosition = (target, p, car) => {
    const { platformId, dirs } = platformIds.get(p);
    dirs.forEach((direction, k) => g.boardingPositions.push({
      id: `${target}:bp:${p}:${k}`, platformId, direction, targetNodeId: target,
      carNumberFromFront: car, positionHint: `${car}号車付近`,
      directionAssumption: { carOneEnd: book.line.carOneEnd }, formationAssumption: { cars: book.line.cars },
      confidence: DOCUMENTED, sourceIds,
    }));
  };

  // ── エレベーター（1行＝1基。複数の乗り場ごとに号車が違う行は、乗り場ごとに別のEVとして扱う）
  s.ev.forEach((row, ri) => {
    const groups = row.groups ?? [{ p: [], car: null }];
    groups.forEach((grp, gi) => {
      const evId = `${sid}:ev:${ri}${groups.length > 1 ? `-${gi}` : ""}`;
      nodes.set(evId, {
        id: evId, stationId: sid, kind: "elevator", name: `エレベーター（${row.label}）`, externalId: null,
        level: null, confidence: DOCUMENTED, sourceIds,
      });
      const ends = [...grp.p.map((n) => `p:${n}`), ...row.to].map(place);
      ends.forEach((to, k) => addSeg({
        id: `${evId}:${k}`, fromNodeId: evId, toNodeId: to, mode: "elevator", stepFreeStatus: "confirmed",
        operatingHours: row.hours ?? null,
      }));
      if (grp.car != null) for (const p of grp.p) pushPosition(evId, p, grp.car);
    });
  });

  // ── 「同一階」の注記で歩いて行ける区間。ホームと改札の組が書かれていれば公式資料に記載、
  //    改札名の方面から対応を推定したものは推定情報
  (s.walk ?? []).forEach((w, i) => addSeg({
    id: `${sid}:walk:${i}`, fromNodeId: place(w.a), toNodeId: place(w.b), mode: "walk", stepFreeStatus: "confirmed",
    confidence: w.basis === "explicit" ? DOCUMENTED : "estimated", note: w.label,
  }));

  // ── 車いす対応エスカレーター・階段昇降機：駅係員の対応が必要なので「条件付き」
  (s.wces ?? []).forEach((w, i) => addSeg({
    id: `${sid}:wces:${i}`, fromNodeId: place(w.from), toNodeId: place(w.to), bidirectional: false,
    mode: "wheelchair_escalator", stepFreeStatus: "conditional", conditions: CONDITION_WCES, note: w.label,
  }));
  (s.stairLift ?? []).forEach((l, i) => {
    const id = `${sid}:sl:${i}`;
    nodes.set(id, { id, stationId: sid, kind: "stair_lift", name: "階段昇降機", level: null, confidence: DOCUMENTED, sourceIds });
    for (const [k, end] of [l.a, l.b].entries()) addSeg({
      id: `${id}:${k}`, fromNodeId: id, toNodeId: place(end), mode: "stair_lift", stepFreeStatus: "conditional",
      conditions: CONDITION_LIFT, note: l.label,
    });
    if (l.car != null) pushPosition(id, Number(l.a.slice(2)), l.car);
  });

  g.nodes.push(...nodes.values());
  g.segments.push(...segs);
}

// ── 出口経路（EVと「同一階」だけでたどれるもの）。改札から出る経路はホームを通り抜けさせない
const byStation = (k) => {
  const m = new Map();
  for (const r of g[k]) m.set(r.stationId, [...(m.get(r.stationId) ?? []), r]);
  return m;
};
const nodesOf = byStation("nodes");
const segById = new Map(g.segments.map((x) => [x.id, x]));
const nodeById = new Map(g.nodes.map((x) => [x.id, x]));
for (const [sid, ns] of nodesOf) {
  const platforms = ns.filter((n) => n.kind === "platform").map((n) => n.id);
  for (const start of ns.filter((n) => n.kind === "platform" || n.kind === "gate")) {
    // 改札から出る経路はホームを、ホームから出る経路は反対側のホームを通らない（線路を越えない）
    const routes = findExitRoutes(g, start.id, {
      profile: "baby", blockedNodeIds: platforms.filter((id) => id !== start.id),
    });
    for (const r of routes) {
      const used = r.segmentIds.map((id) => segById.get(id));
      g.exitRoutes.push({
        id: `${start.id}>${r.exitNodeId}`, stationId: sid, fromNodeId: start.id, exitNodeId: r.exitNodeId,
        segmentIds: r.segmentIds, routeStatus: r.routeStatus,
        confidence: used.map((u) => u.confidence).reduce(weakerConfidence), sourceIds,
      });
    }
  }
}

const v = validateStationGraph(g);
if (!v.ok) { console.error(v.errors.slice(0, 30).join("\n")); throw new Error(`検証エラー ${v.errors.length}件`); }
writeFileSync(OUT, JSON.stringify(g, null, 1) + "\n");

// ── 報告
const fromPlatform = g.exitRoutes.filter((r) => nodeById.get(r.fromNodeId).kind === "platform");
const stationsWith = (rs) => new Set(rs.map((r) => r.stationId.slice("metro:".length)));
const withPlatformRoute = stationsWith(fromPlatform);
console.log(`駅 ${g.stations.length}・ホーム ${g.platforms.length}・ノード ${g.nodes.length}・区間 ${g.segments.length}`);
console.log(`号車 ${g.boardingPositions.length}件・出口経路 ${g.exitRoutes.length}本（ホーム発 ${fromPlatform.length}・改札発 ${g.exitRoutes.length - fromPlatform.length}）`);
console.log(`ホームから地上まで通る駅 ${withPlatformRoute.size}/${g.stations.length}`);
const missing = book.stations.filter((s) => !withPlatformRoute.has(s.name));
if (missing.length) console.log(`通らない駅：${missing.map((s) => s.name).join("・")}`);
for (const s of book.stations.filter((x) => x.gap)) console.log(`  gap ${s.name}: ${s.gap}`);
