// 東京メトロの駅構内グラフ（src/data/station-graph.pending.json）を生成する。
// 開発用。バリアフリー便利帳（許諾待ち）の書き起こしから作るため、本番には入れない。
//
//   入力: data-src/binran/*.json（便利帳を目視で書き起こしたもの。路線ごとに1ファイル。Git対象外）
//   出力: src/data/station-graph.pending.json（Git対象外・開発ビルドだけが読む）
//
// ・EVでつながる区間と、「同一階」の注記による歩ける区間だけを段差なしの区間にする
// ・エスカレーターは段差なしの区間にしない（車いす対応エスカレーターと階段昇降機は「条件付き」）
// ・名前が違う改札どうしは、同じ改札と書かれていない限りつなげない（gap として報告する）。書き起こしで
//   推定でつないだもの（walk の basis: "inferred"）は、確度を推定・段差なしを unknown にする
//   書き起こしの書き方は docs/binran-check.md の「書き起こしの書き方（開発用）」
// ・号車は、便利帳の「N号車付近」と編成図（1号車の向き・両数）がそろうものだけ作る
// ・駅は名前で1つにまとめる（乗換駅は路線が増える）。改札・ホーム・EV・名前つきの出口は路線ごとに別のノード
//   （同じ名前でも同じ場所とは限らないため）。番号つきの出入口は駅で共有する（路線によらず同じ出入口）
//
// 実行: node scripts/build-metro-graph.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHEMA_VERSION, emptyGraph } from "../src/lib/model/types.js";
import { validateStationGraph } from "../src/lib/model/validate.js";
import { weakerConfidence } from "../src/lib/model/confidence.js";
import { findExitRoutes } from "../src/lib/stationRoute.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(root, "data-src/binran");
const OUT = join(root, "src/data/station-graph.pending.json");

const files = readdirSync(SRC_DIR).filter((f) => f.endsWith(".json")).sort();
if (files.length === 0) throw new Error(`書き起こしが無い（${SRC_DIR}）`);
const books = files.map((f) => ({ file: f, ...JSON.parse(readFileSync(join(SRC_DIR, f), "utf8")) }));

const SRC = "tokyometro-binran";
const OPERATOR = "東京地下鉄";
const DOCUMENTED = "official_documented";
const sourceIds = [SRC];
const CONDITION_LIFT = "駅係員の対応が必要（階段昇降機）";
const CONDITION_WCES = "駅係員の対応が必要（車いす対応エスカレーター）";
const pad = (n) => String(n).padStart(2, "0");

const g = emptyGraph();
g.schemaVersion = SCHEMA_VERSION;
const b0 = books[0].source;
g.sources.push({
  id: SRC, title: b0.title, publisher: b0.publisher, url: b0.url,
  publishedAt: b0.publishedAt, effectiveDate: b0.effectiveDate,
  checkedAt: b0.readAt, reuseStatus: "permission_pending", license: null,
});

const stations = new Map(); // 駅名 → 駅の記録
const nodes = new Map(); // ノードID → ノード（番号つきの出入口は路線をまたいで共有する）
const segs = [];
const gaps = [];
const routeGrades = new Map(); // 駅名 → [{ line, route }]

for (const book of books) {
  const lc = book.line.code;
  const lineId = `metro:${lc}`;
  g.lines.push({ id: lineId, name: book.line.name, operator: OPERATOR, color: book.line.color, sourceIds });

  for (const s of book.stations) {
    const sid = `metro:${s.name}`;
    const code = `${lc}${pad(s.no)}`;

    // ── 駅（乗換駅は路線と駅ナンバリングを足す）
    let st = stations.get(s.name);
    if (!st) {
      st = { id: sid, name: s.name, nameKana: s.kana, operator: OPERATOR, lineIds: [], codes: [], tel: s.tel, sourceIds };
      stations.set(s.name, st);
      g.stations.push(st);
      routeGrades.set(s.name, []);
    } else if (st.tel !== s.tel) {
      gaps.push(`${s.name}: 路線によって電話番号が違う（${st.tel}／${s.tel}）。先のものを使う`);
    }
    st.lineIds.push(lineId);
    st.codes.push(code);
    routeGrades.get(s.name).push({ line: book.line.name, route: s.route });

    // ── ホーム
    const platformIds = new Map(); // 番線 → { platformId, nodeId, dirs }
    for (const p of s.platforms) {
      const platformId = `${sid}:${lc}:p${p.n}`;
      const nodeId = `${sid}:${lc}:n${p.n}`;
      g.platforms.push({
        id: platformId, stationId: sid, lineId, directions: p.dirs,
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
        if (!p) throw new Error(`${s.name}（${book.line.name}）: 未定義の番線 ${tok}`);
        return p.nodeId;
      }
      const make = (id, k, name) => {
        if (!nodes.has(id)) nodes.set(id, { id, stationId: sid, kind: k, name, level: null, confidence: DOCUMENTED, sourceIds });
        return id;
      };
      if (kind === "g") return make(`${sid}:${lc}:g:${rest}`, "gate", rest.split("@")[0]);
      if (kind === "v") return make(`${sid}:${lc}:v:${rest}`, "other", rest);
      if (kind === "xs") return make(`${sid}:${lc}:xs:${rest}`, "street", rest);
      if (kind === "xn") return make(`${sid}:${lc}:xn:${rest}`, "exit", rest.split("@")[0]);
      if (kind === "x") {
        const m = /^([^()]+)(\(.+\))?$/.exec(rest);
        if (!m) throw new Error(`${s.name}: 出入口の書式が不正 ${tok}`);
        return make(`${sid}:x:${rest}`, "exit", `${m[1]}出入口${m[2] ?? ""}`); // 路線をまたいで共有
      }
      throw new Error(`${s.name}: 不明なトークン ${tok}`);
    };
    const addSeg = (seg) => segs.push({
      stationId: sid, bidirectional: true, operatingHours: null, confidence: DOCUMENTED, sourceIds, ...seg,
    });
    // 編成が混在する路線（cars が配列）は、編成ごとに乗車位置を作る。号車は数字（どの編成も同じ）か {両数: 号車}。
    // 駅に cars があれば路線の cars より優先する（有楽町線の副都心線と共通の駅など）
    const cars = s.cars ?? book.line.cars;
    const formations = Array.isArray(cars) ? cars : [cars];
    const pushPosition = (target, p, car) => {
      const { platformId, dirs } = platformIds.get(p);
      for (const cars of formations) {
        const n = typeof car === "object" ? car[cars] : car;
        if (n == null) throw new Error(`${s.name}: ${cars}両編成の号車がない`);
        const suffix = formations.length > 1 ? `:f${cars}` : "";
        dirs.forEach((direction, k) => g.boardingPositions.push({
          id: `${target}:bp:${p}:${k}${suffix}`, platformId, direction, targetNodeId: target,
          carNumberFromFront: n, positionHint: `${n}号車付近`,
          directionAssumption: { carOneEnd: book.line.carOneEnd }, formationAssumption: { cars },
          confidence: DOCUMENTED, sourceIds,
        }));
      }
    };

    // ── エレベーター（1行＝1基。複数の乗り場ごとに号車が違う行は、乗り場ごとに別のEVとして扱う）
    s.ev.forEach((row, ri) => {
      const groups = row.groups ?? [{ p: [], car: null }];
      groups.forEach((grp, gi) => {
        const evId = `${sid}:${lc}:ev:${ri}${groups.length > 1 ? `-${gi}` : ""}`;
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

    // ── 「同一階」「スロープ」の注記で歩いて行ける区間。ホームと改札の組が書かれていれば公式資料に記載、
    //    改札名の方面から対応を推定したものは推定情報。推定のつながりは段差なしと確認できていないので unknown
    (s.walk ?? []).forEach((w, i) => addSeg({
      id: `${sid}:${lc}:walk:${i}`, fromNodeId: place(w.a), toNodeId: place(w.b), mode: w.mode ?? "walk",
      stepFreeStatus: w.basis === "explicit" ? "confirmed" : "unknown",
      confidence: w.basis === "explicit" ? DOCUMENTED : "estimated", note: w.label,
    }));

    // ── 車いす対応エスカレーター・階段昇降機：駅係員の対応が必要なので「条件付き」
    (s.wces ?? []).forEach((w, i) => addSeg({
      id: `${sid}:${lc}:wces:${i}`, fromNodeId: place(w.from), toNodeId: place(w.to), bidirectional: false,
      mode: "wheelchair_escalator", stepFreeStatus: "conditional", conditions: CONDITION_WCES, note: w.label,
    }));
    (s.stairLift ?? []).forEach((l, i) => {
      const id = `${sid}:${lc}:sl:${i}`;
      nodes.set(id, { id, stationId: sid, kind: "stair_lift", name: "階段昇降機", level: null, confidence: DOCUMENTED, sourceIds });
      for (const [k, end] of [l.a, l.b].entries()) addSeg({
        id: `${id}:${k}`, fromNodeId: id, toNodeId: place(end), mode: "stair_lift", stepFreeStatus: "conditional",
        conditions: CONDITION_LIFT, note: l.label,
      });
      if (l.car != null) pushPosition(id, Number(l.a.slice(2)), l.car);
    });

    if (s.gap) gaps.push(`${s.name}（${book.line.name}）: ${s.gap}`);
  }
}

// ── 駅単位の段差なし。◎ は「原則エレベーターで段差を解消」、○ は車いす対応エスカレーター・階段昇降機を含む。
//    乗換駅は、路線ごとの評価のうち弱い方
for (const st of g.stations) {
  const grades = routeGrades.get(st.name);
  const weak = grades.some((x) => x.route !== "◎");
  st.stepFreeStatus = weak ? "conditional" : "confirmed";
  const per = grades.map((x) => `${x.line}：バリアフリールート${x.route}`).join("／");
  st.stepFreeNote = weak
    ? `${per}。○は、エレベーター、車いす対応エスカレーター、階段昇降機で段差を解消できる経路で、車いすの場合は駅係員の対応が必要`
    : `${per}。◎は、駅の出入口からホームまで、原則としてエレベーター（スロープを含む）で段差を解消できる経路`;
}

g.nodes.push(...nodes.values());
g.segments.push(...segs);

// ── 出口経路（EVと「同一階」だけでたどれるもの）。改札から出る経路はホームを、ホームから出る経路は
//    反対側のホームを通らない（線路を越えない）。乗換駅は、どの路線のホームも反対側として塞ぐ
const nodesOf = new Map();
for (const n of g.nodes) nodesOf.set(n.stationId, [...(nodesOf.get(n.stationId) ?? []), n]);
const segById = new Map(g.segments.map((x) => [x.id, x]));
const nodeById = new Map(g.nodes.map((x) => [x.id, x]));
for (const [sid, ns] of nodesOf) {
  const platforms = ns.filter((n) => n.kind === "platform").map((n) => n.id);
  for (const start of ns.filter((n) => n.kind === "platform" || n.kind === "gate")) {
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
console.log(`路線 ${g.lines.map((l) => l.name).join("・")}`);
console.log(`駅 ${g.stations.length}（乗換駅 ${g.stations.filter((s) => s.lineIds.length > 1).length}）・ホーム ${g.platforms.length}・ノード ${g.nodes.length}・区間 ${g.segments.length}`);
console.log(`号車 ${g.boardingPositions.length}件・出口経路 ${g.exitRoutes.length}本（ホーム発 ${fromPlatform.length}・改札発 ${g.exitRoutes.length - fromPlatform.length}）`);
// 路線ごとに、ホームから地上まで通る駅
for (const book of books) {
  const lineId = `metro:${book.line.code}`;
  const reach = new Set(fromPlatform.filter((r) => nodeById.get(r.fromNodeId).id.includes(`:${book.line.code}:`)).map((r) => r.stationId));
  const miss = book.stations.filter((s) => !reach.has(`metro:${s.name}`)).map((s) => s.name);
  console.log(`${book.line.name}：ホームから地上まで通る駅 ${book.stations.length - miss.length}/${book.stations.length}${miss.length ? `（通らない：${miss.join("・")}）` : ""}`);
  void lineId;
}
for (const x of gaps) console.log(`  gap ${x}`);
