// 都営地下鉄のODPTデータから層A（src/data/network.json）を生成する。
//
// 生成物だけをコミットし、取得元の生データ（16MB）は残さない。
// 駅間走行時間は実測で全路線ばらつき中央値1分・最大2分と安定しており、
// ダイヤ改正はバリアフリー対応（EV位置・号車・段差なし経路）を変えないため、
// 再取得は保守項目ではなく任意の精度更新として扱う。
//
// 実行: node scripts/build-network.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "data-src/odpt-toei");
const OUT = join(root, "src/data/network.json");

/* 路線の属性。ODPTに色も編成両数も無いため東京都交通局の公表値を使う。
   編成が混在する路線は cars: null とし、号車を断定させない
   （CarStrip は cars が無いと号車マスを描かない）。 */
const LINES = {
  "Toei.Asakusa": {
    id: "A", name: "都営浅草線", color: "#E85298", cars: 8,
    note: "直通運転があり列車種別が多い（各駅停車以外は通過駅あり）",
  },
  "Toei.Mita": {
    id: "I", name: "都営三田線", color: "#0079C2", cars: null,
    note: "6両と8両が混在するため号車位置を断定できない",
  },
  "Toei.Shinjuku": {
    id: "S", name: "都営新宿線", color: "#6CBB5A", cars: null,
    note: "8両と10両が混在するため号車位置を断定できない",
  },
  "Toei.Oedo": {
    id: "E", name: "都営大江戸線", color: "#B6007A", cars: 8,
    note: "全列車8両で統一",
  },
};
const LINE_SOURCE = ["東京都交通局 公表の路線カラー・編成両数"];

const read = (f) => JSON.parse(readFileSync(join(SRC, f), "utf8"));

/* CSVの1行を分解する。連絡先や備考に読点やカンマが入るため引用符に対応させる */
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
const bare = (s) => String(s ?? "").split(":").pop();
const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
};
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};

// ── 読み（東京都オープンデータ）を駅ナンバーで引けるようにする
const yomiByCode = new Map();
{
  const rows = readFileSync(join(SRC, "stationYomi.csv"), "utf8").split(/\r?\n/).map((l) => l.split(","));
  const head = rows.findIndex((r) => r.includes("駅ナンバー"));
  const col = (n) => rows[head].indexOf(n);
  const [cCode, cYomi] = [col("駅ナンバー"), col("よみ")];
  for (const r of rows.slice(head + 1)) {
    if (r[cCode] && r[cYomi]) yomiByCode.set(r[cCode].trim(), r[cYomi].trim());
  }
}

/* ── 段差なし判定（東京都交通局 バリアフリー設備一覧）
   「1ルート確保（エレベーター等）」が国交省基準の公式判定。
   ただし ○ の中に「※階段昇降機を含む」が混ざる（浅草線の高輪台・泉岳寺）。
   階段昇降機は駅員操作が必要で、ベビーカーや大型電動車椅子では使えない場合があり、
   「EVのみで移動できる」とは別物なので true にしない。 */
const BF_SOURCE_TITLE = "東京都交通局 地下鉄関連情報 バリアフリー設備一覧";
const srcManifest0 = JSON.parse(readFileSync(join(SRC, "manifest.json"), "utf8"));
const bfPublishedAt = {};
for (const f of srcManifest0.files) {
  if (f.lineId && f.publishedAt) bfPublishedAt[f.lineId] = f.publishedAt.slice(0, 7);
}

const barrierFree = new Map(); // 駅コード → 判定
for (const lineId of ["A", "I", "S", "E"]) {
  const text = readFileSync(join(SRC, `barrierfree.${lineId}.csv`), "utf8");
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => splitCsv(l));
  const head = rows[0];
  const col = (n) => head.findIndex((h) => h.replace(/\s/g, "").includes(n));
  const [cName, cEvGate, cEvPlat, cRoute, cPlat, cTel] = [
    col("駅名"), col("エレベーター（地上"), col("エレベーター（改札"),
    col("1ルート確保"), col("ホーム形式"), col("連絡先"),
  ];
  for (const r of rows.slice(1)) {
    const m = /（([A-Z]-\d+)）(.+)/.exec((r[cName] ?? "").trim());
    if (!m) continue;
    const route = (r[cRoute] ?? "").trim();
    const evPlat = (r[cEvPlat] ?? "").trim();
    const evGate = (r[cEvGate] ?? "").trim();
    const hasLift = route.includes("階段昇降機");
    /* 地上からホームまでEVだけで行けるかを見る。
       現データでは地上〜改札のEVは全106駅にあるが、
       片方でも欠ければ段差なしは成立しないため両方を条件にする。 */
    const evOnly = Boolean(evGate) && Boolean(evPlat) && !hasLift;
    const notes = [];
    if (!evGate) notes.push("地上〜改札階にエレベーターの記載がない");
    if (!evPlat) notes.push("改札〜ホーム階にエレベーターの記載がない");
    if (hasLift) notes.push("改札〜ホーム階は階段昇降機で代替（駅員の操作が必要。ベビーカーや大型電動車椅子では利用できない場合がある）");
    if (route && route !== "○") notes.push(`1ルート確保の記載：${route}`);
    barrierFree.set(m[1], {
      stepFree: evOnly,
      note: notes.length ? notes.join("／") : null,
      platformType: (r[cPlat] ?? "").trim() || null,
      tel: (r[cTel] ?? "").trim() || null,
      verifiedAt: bfPublishedAt[lineId] ?? null,
      source: `${BF_SOURCE_TITLE}（${lineId}・${bfPublishedAt[lineId] ?? "公表日不明"}公表）`,
    });
  }
}

const railways = read("railway.json").filter((r) => LINES[bare(r["owl:sameAs"])]);
const stationsRaw = read("station.json");

// ── 駅
const stations = {};
for (const s of stationsRaw) {
  const rw = bare(s["odpt:railway"]);
  if (!LINES[rw]) continue;
  const name = s["dc:title"];
  const code = s["odpt:stationCode"];
  const cur = (stations[name] ??= {
    name,
    kana: yomiByCode.get(code) ?? null,
    lines: [],
    codes: [],
    lat: s["geo:lat"],
    lon: s["geo:long"],
    stepFree: null,
    confidence: "unknown",
    source: ["東京都交通局 ODPT 駅情報"],
    verifiedAt: null,
  });
  const lid = LINES[rw].id;
  if (!cur.lines.includes(lid)) cur.lines.push(lid);
  if (code && !cur.codes.includes(code)) cur.codes.push(code);
  if (cur.kana == null) cur.kana = yomiByCode.get(code) ?? null;

  /* 段差なし判定を当てる。乗換駅は複数路線ぶんの行があるため、
     EVのみで完結しない路線が1つでもあれば、その事実を残して false 側に寄せる
     （「どこかの路線は大丈夫」で安全側の情報を上書きしない）。 */
  const bf = barrierFree.get(code);
  if (bf) {
    const first = cur.stepFree === null && cur.confidence === "unknown";
    if (first || bf.stepFree === false) {
      cur.stepFree = first ? bf.stepFree : false;
      cur.confidence = "estimated"; // 事業者の公表情報。実地確認ではない
      cur.verifiedAt = bf.verifiedAt;
      cur.source = [bf.source];
      if (bf.note) cur.stepFreeNote = bf.note;
    }
    if (!cur.source.includes(bf.source)) cur.source.push(bf.source);
    cur.platformType ??= bf.platformType;
    cur.tel ??= bf.tel;
  }
}

// ── 路線
const lines = {};
for (const r of railways) {
  const def = LINES[bare(r["owl:sameAs"])];
  lines[def.id] = {
    name: def.name, color: def.color, operator: "東京都交通局", cars: def.cars,
    note: def.note, source: LINE_SOURCE,
    ascending: bare(r["odpt:ascendingRailDirection"]),
    descending: bare(r["odpt:descendingRailDirection"]),
  };
}

// ── 区間（駅順の隣接ペア）＋ 走行時間の代表値
const idToName = new Map();
for (const s of stationsRaw) idToName.set(bare(s["owl:sameAs"]), s["dc:title"]);

const edges = [];
const timeStats = [];
for (const r of railways) {
  const rw = bare(r["owl:sameAs"]);
  const lid = LINES[rw].id;
  const order = r["odpt:stationOrder"].map((o) => bare(o["odpt:station"]));

  // 隣接集合（通過駅のある列車を誤って隣接扱いしないため）
  const adjacent = new Set();
  for (let i = 0; i < order.length - 1; i++) {
    adjacent.add(`${order[i]}\u0000${order[i + 1]}`);
    adjacent.add(`${order[i + 1]}\u0000${order[i]}`);
  }

  const runs = new Map();
  for (const t of read(`trainTimetable.${rw.split(".").pop()}.json`)) {
    const objs = t["odpt:trainTimetableObject"] ?? [];
    for (let i = 0; i < objs.length - 1; i++) {
      const a = objs[i], b = objs[i + 1];
      const sa = bare(a["odpt:departureStation"] ?? a["odpt:arrivalStation"]);
      const sb = bare(b["odpt:arrivalStation"] ?? b["odpt:departureStation"]);
      const ta = a["odpt:departureTime"] ?? a["odpt:arrivalTime"];
      const tb = b["odpt:arrivalTime"] ?? b["odpt:departureTime"];
      if (!sa || !sb || !ta || !tb) continue;
      const key = `${sa}\u0000${sb}`;
      if (!adjacent.has(key)) continue;
      let d = toMin(tb) - toMin(ta);
      if (d < 0) d += 24 * 60; // 日付跨ぎ
      if (d <= 0 || d > 15) continue;
      (runs.get(key) ?? runs.set(key, []).get(key)).push(d);
    }
  }

  for (let i = 0; i < order.length - 1; i++) {
    const [a, b] = [order[i], order[i + 1]];
    const samples = runs.get(`${a}\u0000${b}`) ?? runs.get(`${b}\u0000${a}`) ?? [];
    if (!samples.length) {
      console.warn(`  ⚠ 走行時間の標本なし: ${lid} ${idToName.get(a)}→${idToName.get(b)}`);
      continue;
    }
    const m = median(samples);
    timeStats.push({ spread: Math.max(...samples) - Math.min(...samples), n: samples.length });
    edges.push({
      from: idToName.get(a), to: idToName.get(b), lineId: lid,
      minutes: Math.max(1, Math.round(m)),
    });
  }
}

/* ── 乗換の段差なし経路を構内データから実測する。
   国交省の歩行空間ネットワークデータ（都営大江戸線12駅）がある駅では、
   車椅子で通れるリンクだけを使った最短経路を測れる。
   属性の対応はデータから推定した（lev_diff 1=段差なし/5=段差あり、
   route_type 4=EV・1=通路・7=スロープは可、5・6は階段/エスカレーターとみられるため除外）。 */
const HOKONAVI_MANIFEST = JSON.parse(
  readFileSync(join(root, "data-src/hokonavi-oedo/manifest.json"), "utf8"));
const HOKONAVI_VERIFIED_AT = HOKONAVI_MANIFEST.fetchedAt.slice(0, 7);
const HOKONAVI = join(root, "data-src/hokonavi-oedo");
const WHEEL_TYPES = new Set([1, 4, 7]);
const passable = (p) => WHEEL_TYPES.has(p.route_type) && p.lev_diff === 1;

// 徒歩速度。移動に制約がある利用者を想定して遅めに取る
const WALK_M_PER_MIN = 40;
const ELEVATOR_WAIT_MIN = 2;
// 実測できない乗換は安全側に倒す（実測値は5分と10分だった）
const TRANSFER_FALLBACK_MIN = 10;

const geoDist = (a, b) => {
  const dlat = (a[0] - b[0]) * 111000;
  const dlon = (a[1] - b[1]) * 111000 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dlat, dlon);
};

function readNwd(pkg) {
  for (const sub of ["nwd", "."]) {
    const base = join(HOKONAVI, pkg, sub);
    try {
      const nodes = {}, links = [];
      for (const [file, sink] of [["node.geojson", "n"], ["link.geojson", "l"]]) {
        const fs = JSON.parse(readFileSync(join(base, file), "utf8")).features;
        if (sink === "n") for (const f of fs) nodes[f.properties.node_id] = f.properties;
        else for (const f of fs) links.push(f.properties);
      }
      return { nodes, links };
    } catch { /* 次の候補を試す */ }
  }
  return null;
}

function shortestPassable({ nodes, links }, from, to) {
  const adj = new Map();
  for (const p of links) {
    if (!passable(p)) continue;
    const [x, y] = [p.start_id, p.end_id];
    if (!nodes[x] || !nodes[y]) continue;
    const d = typeof p.distance === "number" && p.distance > 0
      ? p.distance
      : geoDist([nodes[x].lat, nodes[x].lon], [nodes[y].lat, nodes[y].lon]);
    (adj.get(x) ?? adj.set(x, []).get(x)).push([y, d]);
    (adj.get(y) ?? adj.set(y, []).get(y)).push([x, d]);
  }
  const dist = new Map([[from, 0]]);
  const done = new Set();
  for (;;) {
    let u = null, best = Infinity;
    for (const [k, v] of dist) if (!done.has(k) && v < best) { best = v; u = k; }
    if (u === null) return null;
    if (u === to) return best;
    done.add(u);
    for (const [v, w] of adj.get(u) ?? []) {
      if (best + w < (dist.get(v) ?? Infinity)) dist.set(v, best + w);
    }
  }
}

const nearestNode = ({ nodes }, c) => {
  let best = null, bd = Infinity;
  for (const [id, n] of Object.entries(nodes)) {
    const d = geoDist(c, [n.lat, n.lon]);
    if (d < bd) { bd = d; best = id; }
  }
  return bd <= 60 ? best : null; // 代表点から離れすぎていれば構内データの対象外
};

// 構内データがある駅と、その駅に乗り入れる路線の代表点
const NWD_PACKAGES = {
  大門: "station_oedo_daimon",
  新宿: "station_oedo_shinjuku",
  新宿西口: "station_oedo_shinjukunishiguchi",
  都庁前: "station_oedo_tochomae",
  六本木: "mlit_station_oedo_roppongi",
  麻布十番: "mlit_station_oedo_azabu-juban",
  東新宿: "mlit_station_oedo_higashi-shinjuku",
  上野御徒町: "mlit_station_oedo_ueno-okachimachi",
  代々木: "mlit_station_oedo_yoyogi",
  青山一丁目: "oedo_aoyama-itchome",
  赤羽橋: "station_oedo_akanabebashi",
  国立競技場: "station_oedo_kokuritsu-kyogijo",
};
const stationCoord = new Map(); // "駅名|路線ID" → [lat, lon]
for (const s of stationsRaw) {
  const rw = bare(s["odpt:railway"]);
  if (LINES[rw]) stationCoord.set(`${s["dc:title"]}|${LINES[rw].id}`, [s["geo:lat"], s["geo:long"]]);
}

/** 乗換の段差なし距離を測る。構内データが無い・経路が見つからない場合は null */
function measureTransfer(stationName, lineA, lineB) {
  const pkg = NWD_PACKAGES[stationName];
  if (!pkg) return null;
  const nwd = readNwd(pkg);
  if (!nwd) return null;
  const ca = stationCoord.get(`${stationName}|${lineA}`);
  const cb = stationCoord.get(`${stationName}|${lineB}`);
  if (!ca || !cb) return null;
  const a = nearestNode(nwd, ca), b = nearestNode(nwd, cb);
  if (!a || !b || a === b) return null;
  const m = shortestPassable(nwd, a, b);
  return m == null ? null : Math.round(m);
}

/* ── 同一駅内の乗換。ODPTの connectingStation から都営4路線内のものを拾う。
   乗換時間は公開データに無いため既定値を置き、🟡要確認として扱う。
   大江戸線12駅は構内データがあるので、計画フェーズ3で実測値に置き換えられる。 */
const transfers = [];
const seenTransfer = new Set();
for (const s of stationsRaw) {
  const rw = bare(s["odpt:railway"]);
  if (!LINES[rw]) continue;
  const crs = s["odpt:connectingRailway"] ?? [];
  const css = s["odpt:connectingStation"] ?? [];
  for (let i = 0; i < crs.length; i++) {
    const other = bare(crs[i]);
    if (!LINES[other] || other === rw) continue;
    // 接続先の駅名は connectingStation から取る。
    // 都営の 東日本橋〈浅草線〉↔ 馬喰横山〈新宿線〉のように駅名が違う乗換がある
    const toName = idToName.get(bare(css[i])) ?? s["dc:title"];
    const here = { st: s["dc:title"], line: LINES[rw].id };
    const there = { st: toName, line: LINES[other].id };
    // 双方向の重複を避けるため、駅名＋路線で正規化した鍵で見る
    const [p1, p2] = [here, there].sort((x, y) =>
      `${x.st}\u0000${x.line}`.localeCompare(`${y.st}\u0000${y.line}`, "ja"));
    const key = `${p1.st}\u0000${p1.line}\u0000${p2.st}\u0000${p2.line}`;
    if (seenTransfer.has(key)) continue;
    seenTransfer.add(key);
    // 駅名が同じ乗換だけ実測できる（構内データは1駅単位のため）
    const measured = p1.st === p2.st ? measureTransfer(p1.st, p1.line, p2.line) : null;
    transfers.push({
      fromStation: p1.st, fromLine: p1.line,
      toStation: p2.st, toLine: p2.line,
      minutes: measured == null
        ? TRANSFER_FALLBACK_MIN
        : Math.max(1, Math.ceil(measured / WALK_M_PER_MIN) + ELEVATOR_WAIT_MIN),
      distanceM: measured,
      stepFree: measured == null ? null : true,
      confidence: measured == null ? "unknown" : "estimated",
      verifiedAt: measured == null ? null : HOKONAVI_VERIFIED_AT,
      source: measured == null
        ? [`乗換経路が未収録。所要${TRANSFER_FALLBACK_MIN}分は安全側に倒した既定値で、段差なしかも未確認`]
        : [`国土交通省 歩行空間ネットワークデータ（都営大江戸線 ${p1.st}駅）。` +
           `車椅子で通れるリンクのみの最短経路 約${measured}m を 徒歩${WALK_M_PER_MIN}m/分＋EV待ち${ELEVATOR_WAIT_MIN}分 で換算`],
    });
  }
}

const srcManifest = srcManifest0;
const net = {
  _note: "scripts/build-network.mjs が生成。手で編集しないこと。",
  _generated: {
    at: new Date().toISOString(),
    timetableFetchedAt: srcManifest.fetchedAt,
    /* 実際に使った全ての出典。CC BY はクレジット表示が義務なので、
       使っているのに書かない／使っていないのに書くのはどちらも誤り。
       画面に出すのはこの配列（ハードコードするとデータとズレる）。 */
    attribution: [
      { name: "公共交通オープンデータセンター／東京都交通局", license: "CC BY 4.0",
        used: "路線・駅・駅間所要時間", url: "https://www.odpt.org/" },
      { name: "東京都交通局 都営地下鉄駅基本情報", license: "CC BY",
        used: "駅の読み", url: "https://catalog.data.metro.tokyo.lg.jp/dataset/t000018d0000000053" },
      { name: "東京都交通局 地下鉄関連情報 バリアフリー設備一覧", license: "CC BY",
        used: "段差なし判定・ホーム形式・駅の連絡先",
        url: "https://catalog.data.metro.tokyo.lg.jp/dataset/t000018d0000000059" },
      { name: "国土交通省 歩行空間ネットワークデータ（都営大江戸線 各駅）",
        license: "公共データ利用規約（第1.0版）",
        used: "乗換の段差なし経路の実測", url: "https://ckan.hokonavi.go.jp/" },
    ],
    coverage: "都営地下鉄4路線（浅草線・三田線・新宿線・大江戸線）",
  },
  lines, stations, edges, transfers,
};
writeFileSync(OUT, JSON.stringify(net, null, 2) + "\n", "utf8");

console.log(`\n生成: ${OUT}`);
console.log(`  路線 ${Object.keys(lines).length} / 駅 ${Object.keys(stations).length} / 区間 ${edges.length} / 乗換 ${transfers.length}`);
console.log(`  走行時間のばらつき: 中央値 ${median(timeStats.map((t) => t.spread))}分 / 最大 ${Math.max(...timeStats.map((t) => t.spread))}分`);
const noKana = Object.values(stations).filter((s) => !s.kana);
if (noKana.length) console.warn(`  ⚠ 読みが無い駅 ${noKana.length}件: ${noKana.map((s) => s.name).join("、")}`);
