// 都営地下鉄の駅構内グラフ（src/data/station-graph.json）を生成する。本番に入れるデータ。
//
// 入力はすべて CC BY のオープンデータ：
//   src/data/network.json                 駅・路線・駅間（ODPT）、段差なし判定（バリアフリー設備一覧）
//   data-src/toei-ev-inspection/*.csv     東京都のEV点検・工事日程（月ごとに保存して蓄積する）
//
// EV点検CSVは全EVの台帳ではなく、その月に点検があるEVしか載らない。
// 月ごとに data-src/toei-ev-inspection/YYYY-MM.csv として保存し、全月を合わせて使う。
// 同じEVが複数の月にあれば新しい月の記載を使う。
//
// 号車（BoardingPosition）は作らない。オープンデータに根拠が無いため（docs/binran-check.md）。
// 点検予定（EquipmentStatus）も同梱しない。同梱すると古くなるため、当日分は /api/live から取る。
//
// 実行: node scripts/build-station-graph.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHEMA_VERSION, emptyGraph } from "../src/lib/model/types.js";
import { validateStationGraph } from "../src/lib/model/validate.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const EV_DIR = join(root, "data-src/toei-ev-inspection");
const OUT = join(root, "src/data/station-graph.json");
const net = JSON.parse(readFileSync(join(root, "src/data/network.json"), "utf8"));

const OPERATOR = "東京都交通局";
const LINE_NAMES = { A: "浅草線", I: "三田線", S: "新宿線", E: "大江戸線" };
// バリアフリー設備一覧の路線ごとの基準日（docs/data-sources.md）
const BF_DATES = { A: "2023-12-13", I: "2024-01-21", S: "2024-01-21", E: "2024-01-21" };

/* CSVの1行を分解する。設置場所に「5,6番連絡通路」のようなカンマが入るため引用符に対応させる */
function splitCsv(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
// 全角英数・半角カナ・全角空白の揺れをそろえる
const norm = (s) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").trim();

// ── 出典
const evMonths = readdirSync(EV_DIR).filter((f) => /^\d{4}-\d{2}\.csv$/.test(f)).sort();
if (evMonths.length === 0) throw new Error(`EV点検CSVが無い（${EV_DIR}）`);
const latestMonth = evMonths.at(-1).slice(0, 7);
const g = emptyGraph();
g.schemaVersion = SCHEMA_VERSION;
g.sources.push(
  { id: "odpt-toei", title: "都営地下鉄 路線系統情報・駅情報", publisher: "公共交通オープンデータセンター／東京都交通局",
    url: "https://ckan.odpt.org/dataset?organization=toei", publishedAt: null, effectiveDate: null,
    checkedAt: "2026-10-24", reuseStatus: "permission_confirmed", license: "CC BY 4.0" },
  { id: "tokyo-toei-stations", title: "都営地下鉄駅基本情報", publisher: OPERATOR,
    url: "https://catalog.data.metro.tokyo.lg.jp/dataset/t000018d0000000053", publishedAt: null, effectiveDate: "2015-10-01",
    checkedAt: "2026-10-24", reuseStatus: "permission_confirmed", license: "CC BY" },
  ...Object.entries(BF_DATES).map(([l, d]) => ({
    id: `tokyo-toei-barrierfree-${l}`, title: `地下鉄関連情報 バリアフリー設備一覧（${LINE_NAMES[l]}）`, publisher: OPERATOR,
    url: "https://catalog.data.metro.tokyo.lg.jp/dataset?q=バリアフリー情報", publishedAt: d, effectiveDate: d,
    checkedAt: "2026-10-24", reuseStatus: "permission_confirmed", license: "CC BY" })),
  { id: "tokyo-toei-ev-inspection", title: `都営地下鉄各駅エレベーター点検・工事日程データ（${evMonths.map((f) => f.slice(0, 7)).join("・")}分）`,
    publisher: OPERATOR, url: "https://www.opendata.metro.tokyo.lg.jp/kotsu/130001_bureau-of-transportation.csv",
    publishedAt: latestMonth, effectiveDate: latestMonth, checkedAt: "2026-10-24", reuseStatus: "permission_confirmed", license: "CC BY" },
);
const EV_SRC = ["tokyo-toei-ev-inspection"];

// ── 路線・駅・ホーム
const lineId = (l) => `toei:${l}`;
const stationId = (name) => `toei:${name}`;
for (const [l, line] of Object.entries(net.lines))
  g.lines.push({ id: lineId(l), name: line.name, operator: OPERATOR, color: line.color, sourceIds: ["odpt-toei"] });

/* 駅単位の段差なし（1ルート確保）。階段昇降機で代替する駅（高輪台・泉岳寺）は conditional */
const stationStepFree = (s) => {
  if (s.stepFree === true) return "confirmed";
  if (s.stepFree === false && /階段昇降機/.test(s.stepFreeNote || "")) return "conditional";
  if (s.stepFree === false) return "not_step_free";
  return "unknown";
};
const bfSources = (s) => s.lines.map((l) => `tokyo-toei-barrierfree-${l}`);

// 隣の駅から方面を作る。環状部でも「次はどちらへ向かうか」が一意に決まるため
const neighbors = new Map();
for (const e of net.edges) for (const [a, b] of [[e.from, e.to], [e.to, e.from]]) {
  const k = `${a}|${e.lineId}`;
  if (!neighbors.has(k)) neighbors.set(k, []);
  if (!neighbors.get(k).includes(b)) neighbors.get(k).push(b);
}
const platformId = (name, l) => `toei:${name}:${l}:platform`;
for (const [name, s] of Object.entries(net.stations)) {
  g.stations.push({
    id: stationId(name), name, nameKana: s.kana, operator: OPERATOR, lineIds: s.lines.map(lineId),
    codes: s.codes, tel: s.tel ?? null,
    stepFreeStatus: stationStepFree(s), stepFreeNote: s.stepFreeNote ?? null,
    sourceIds: ["odpt-toei", "tokyo-toei-stations", ...bfSources(s)],
  });
  for (const l of s.lines) {
    g.platforms.push({
      id: platformId(name, l), stationId: stationId(name), lineId: lineId(l),
      directions: neighbors.get(`${name}|${l}`).map((n) => `${n}方面`),
      layout: s.lines.length === 1 ? s.platformType ?? null : null,
      sourceIds: ["odpt-toei", ...bfSources(s)],
    });
  }
}

// ── EV点検CSV（全月をまとめ、同じEVは新しい月を使う）
const codeToStation = new Map();
for (const [name, s] of Object.entries(net.stations)) for (const c of s.codes) codeToStation.set(c, name);
const evs = new Map();
for (const f of evMonths) {
  const rows = readFileSync(join(EV_DIR, f), "utf8").replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim()).map(splitCsv);
  const head = rows[0];
  const col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error(`${f}: 列「${n}」が無い`); return i; };
  const c = { code: col("駅コード"), ev: col("エレベータID"), floors: col("停止階"), place: col("設置場所"), route: col("バリアフリー1ルート用") };
  for (const r of rows.slice(1)) {
    evs.set(r[c.ev], { code: r[c.code], evId: r[c.ev], floors: norm(r[c.floors]), place: norm(r[c.place]), oneRoute: r[c.route] === "TRUE" });
  }
}

/* 設置場所の端点を分類する。
   出入口は駅で共有し、改札・ホーム・通路は路線ごとに分ける
   （大門の浅草線と大江戸線の「改札口」は別の場所）。
   分類できない書式は無理に解釈せず other にする。
   2路線以上の駅では、どの路線の「改札口」か分かるよう名前に路線名を付ける。 */
function place(stationName, l, text) {
  // 「A3地上出入口」「6番地上出入口(シビックセンター)」「地上出入口(大島口)」
  const exit = /^(.*?)地上出入口(\(.+\))?$/.exec(text);
  if (exit) return { key: `${stationName}::exit:${exit[1] || exit[2]}`, kind: "exit", name: `${exit[1]}出入口${exit[2] ?? ""}` };
  const key = `${stationName}:${l}:${text}`;
  const name = net.stations[stationName].lines.length > 1 ? `${text}（${LINE_NAMES[l]}）` : text;
  if (/ホーム/.test(text)) return { key, kind: "platform", name };
  if (/改札/.test(text)) return { key, kind: "gate", name };
  return { key, kind: "other", name };
}

const nodes = new Map();
const addNode = (stationName, l, p, level) => {
  const id = `toei:${p.key}`;
  if (!nodes.has(id)) {
    nodes.set(id, {
      id, stationId: stationId(stationName), kind: p.kind, name: p.name,
      ...(p.kind === "platform" ? { platformId: platformId(stationName, l) } : {}),
      level, confidence: "official_documented", sourceIds: EV_SRC,
    });
  }
  return id;
};

const skipped = [];
for (const ev of [...evs.values()].sort((a, b) => a.evId.localeCompare(b.evId))) {
  const stationName = codeToStation.get(ev.code);
  if (!stationName) { skipped.push(`${ev.evId}: 駅コード ${ev.code} が network.json に無い`); continue; }
  const l = ev.code.split("-")[0];
  const texts = ev.place.split("~").filter(Boolean); // NFKC で「～」は「~」になる
  if (texts.length < 2) { skipped.push(`${ev.evId}: 設置場所を分解できない（${ev.place}）`); continue; }
  const floors = ev.floors.split("~");
  const levels = floors.length === texts.length ? floors : texts.map(() => null);
  const evNode = `toei:${stationName}:${l}:ev:${ev.evId}`;
  nodes.set(evNode, {
    id: evNode, stationId: stationId(stationName), kind: "elevator", name: `エレベーター（${texts.join("〜")}）`,
    externalId: ev.evId,
    level: ev.floors, confidence: "official_documented", sourceIds: EV_SRC,
  });
  // エレベーターの各停止階で乗り降りする区間。EV自体は段差なしなので confirmed
  texts.forEach((t, i) => {
    const to = addNode(stationName, l, place(stationName, l, t), levels[i]);
    g.segments.push({
      id: `${evNode}:${i}`, stationId: stationId(stationName), fromNodeId: evNode, toNodeId: to,
      bidirectional: true, mode: "elevator", stepFreeStatus: "confirmed",
      confidence: "official_documented", sourceIds: EV_SRC,
    });
  });
}
g.nodes.push(...nodes.values());

// ── 出口経路
const segsByNode = new Map();
for (const s of g.segments) for (const n of [s.fromNodeId, s.toNodeId]) {
  if (!segsByNode.has(n)) segsByNode.set(n, []);
  segsByNode.get(n).push(s);
}
const nodeById = new Map(g.nodes.map((n) => [n.id, n]));

/* 起点から各出口への最短の区間列（幅優先）。出口を通り抜けて先へは進まない */
function routesFrom(start) {
  const prev = new Map([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift();
    if (cur !== start && nodeById.get(cur).kind === "exit") continue;
    for (const s of segsByNode.get(cur) ?? []) {
      const next = s.fromNodeId === cur ? s.toNodeId : s.fromNodeId;
      if (prev.has(next)) continue;
      prev.set(next, { node: cur, seg: s.id });
      queue.push(next);
    }
  }
  const out = [];
  for (const [n, p] of prev) {
    if (!p || nodeById.get(n).kind !== "exit") continue;
    const segIds = [];
    for (let k = n; prev.get(k); k = prev.get(k).node) segIds.unshift(prev.get(k).seg);
    out.push({ exit: n, segIds });
  }
  return out;
}

/* 改札→出口：1基のEVの設置場所に両端が書かれていれば「公式資料に記載」。
   ホーム→出口：複数のEVを「改札口」などの同じ名前でつないだもので、同じ場所かは推定。
   ホームが1つに決まる駅（1路線・島式）だけで作る。相対式ではEVがどちらのホームに
   着くか分からないため作らない。 */
const singleIsland = new Set(Object.entries(net.stations)
  .filter(([, s]) => s.lines.length === 1 && s.platformType === "島式").map(([n]) => n));
for (const n of g.nodes) {
  if (n.kind === "gate") {
    for (const r of routesFrom(n.id)) {
      if (r.segIds.length !== 2) continue; // 同じEVの乗り降りだけで出口に着くもの
      g.exitRoutes.push({
        id: `${n.id}>${r.exit}`, stationId: n.stationId, fromNodeId: n.id, exitNodeId: r.exit, segmentIds: r.segIds,
        routeStatus: "confirmed", confidence: "official_documented", sourceIds: EV_SRC,
      });
    }
  }
  if (n.kind === "platform" && n.name === "ホーム" && singleIsland.has(n.stationId.slice("toei:".length))) {
    for (const r of routesFrom(n.id)) {
      g.exitRoutes.push({
        id: `${n.id}>${r.exit}`, stationId: n.stationId, fromNodeId: n.id, exitNodeId: r.exit, segmentIds: r.segIds,
        routeStatus: "confirmed", confidence: "estimated", sourceIds: EV_SRC,
      });
    }
  }
}

const v = validateStationGraph(g);
if (!v.ok) { console.error(v.errors.slice(0, 30).join("\n")); throw new Error(`検証エラー ${v.errors.length}件`); }
writeFileSync(OUT, JSON.stringify(g, null, 1) + "\n");

const fromPlatform = g.exitRoutes.filter((r) => nodeById.get(r.fromNodeId).kind === "platform");
console.log(`EV点検CSV: ${evMonths.join(", ")}（EV ${evs.size}基）`);
console.log(`駅 ${g.stations.length}・ホーム ${g.platforms.length}・ノード ${g.nodes.length}・区間 ${g.segments.length}`);
console.log(`出口経路 ${g.exitRoutes.length}（改札→出口 ${g.exitRoutes.length - fromPlatform.length}・ホーム→出口 ${fromPlatform.length}）`);
console.log(`出口経路のある駅 ${new Set(g.exitRoutes.map((r) => r.stationId)).size}・ホームからの経路のある駅 ${new Set(fromPlatform.map((r) => r.stationId)).size}`);
if (skipped.length) console.log(`取り込めなかったEV ${skipped.length}基:\n  ${skipped.join("\n  ")}`);
