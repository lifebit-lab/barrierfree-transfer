// 国交省の歩行空間ネットワークデータと構内地図データから、
// 都営大江戸線12駅のエレベーターがホームのどのあたりにあるかを算出する。
//
// 号車番号は出せない。1号車がどちら側かは公開データに無く、
// 幾何計算からも決まらないため（PCAの軸向きは任意）。
// 代わりに「ホーム中央からどれだけ離れているか」を出す。これは端の取り違えが起きない。
//
// 実行: node scripts/build-platform-ev.mjs
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "data-src/hokonavi-oedo");
const OUT = join(root, "src/data/platform-ev.json");

const LINE_ID = "E"; // 収録対象は都営大江戸線のみ
const CARS = 8;      // 大江戸線は全列車8両

/* 軌道ポリゴンの判定条件。ホーム階で「細長く・幅が狭く・歩行ノードを含まない」もの。
   3駅で検証し軌道長126〜148mと8両編成（8×16.5m＝132m）に整合した。 */
const TRACK_MIN_LENGTH_M = 100;
const TRACK_MAX_WIDTH_M = 5;

const ll2m = (la, lo, rla, rlo) => [
  (lo - rlo) * 111000 * Math.cos((rla * Math.PI) / 180),
  (la - rla) * 111000,
];

/** 多角形の主軸（長辺方向）と範囲を求める */
function axisOf(ring) {
  const [rla, rlo] = ring[0];
  const pts = ring.map(([a, o]) => ll2m(a, o, rla, rlo));
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n;
  const cy = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) {
    const dx = x - cx, dy = y - cy;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(th), uy = Math.sin(th);
  const pr = pts.map(([x, y]) => (x - cx) * ux + (y - cy) * uy);
  const pp = pts.map(([x, y]) => -(x - cx) * uy + (y - cy) * ux);
  const lo = Math.min(...pr), hi = Math.max(...pr);
  return { cx, cy, ux, uy, lo, hi, rla, rlo, L: hi - lo, W: Math.max(...pp) - Math.min(...pp) };
}

const projectRatio = (g, la, lo) => {
  const [x, y] = ll2m(la, lo, g.rla, g.rlo);
  return ((x - g.cx) * g.ux + (y - g.cy) * g.uy - g.lo) / (g.hi - g.lo);
};

/** レイキャスティングで点が多角形の内側か判定する */
function inside([la, lo], ring) {
  let c = false;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [la1, lo1] = ring[i], [la2, lo2] = ring[(i + 1) % n];
    if ((lo1 > lo) !== (lo2 > lo)) {
      const t = (lo - lo1) / (lo2 - lo1);
      if (la < la1 + t * (la2 - la1)) c = !c;
    }
  }
  return c;
}

const floorTag = (fl) => (fl < 0 ? `B${Math.abs(Number.isInteger(fl) ? fl : fl)}`.replace("-", "") : `${fl}`);

/** 構内図のファイル名が2通り混在する（名前_種別_階 と 名前_階_種別） */
function readSpaces(dir, fl) {
  const t = floorTag(fl);
  const base = join(dir, "stationmap");
  if (!existsSync(base)) return [];
  for (const f of readdirSync(base)) {
    if (f === `${f.split("_")[0]}_Space_${t}.geojson` || f.endsWith(`_Space_${t}.geojson`)
      || f.endsWith(`_${t}_Space.geojson`)) {
      return JSON.parse(readFileSync(join(base, f), "utf8")).features;
    }
  }
  return [];
}

function readNwd(dir) {
  for (const sub of ["nwd", "."]) {
    const p = join(dir, sub);
    try {
      const nodes = {}, links = [];
      for (const f of JSON.parse(readFileSync(join(p, "node.geojson"), "utf8")).features)
        nodes[f.properties.node_id] = f.properties;
      for (const f of JSON.parse(readFileSync(join(p, "link.geojson"), "utf8")).features)
        links.push(f.properties);
      return { nodes, links };
    } catch { /* 次の候補 */ }
  }
  return null;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};

/* 位置の言い換え。端の取り違えが起きないよう中央からの距離で表す。 */
function describe(ratio, trackLength) {
  const offset = Math.round(Math.abs(ratio - 0.5) * trackLength);
  if (ratio < 0 || ratio > 1) {
    const over = Math.round((ratio < 0 ? -ratio : ratio - 1) * trackLength);
    return {
      zone: "outside",
      text: `エレベーターはホームの外、端から約${over}m離れた位置にあります。ホーム端まで歩く必要があります`,
    };
  }
  if (Math.abs(ratio - 0.5) <= 0.15)
    return { zone: "center", text: `エレベーターはホームのほぼ中央（中央から約${offset}m）にあります` };
  if (Math.abs(ratio - 0.5) <= 0.3)
    return { zone: "mid", text: `エレベーターはホーム中央から約${offset}m離れた位置にあります` };
  return { zone: "end", text: `エレベーターはホームの端寄り（中央から約${offset}m）にあります` };
}

const manifest = JSON.parse(readFileSync(join(SRC, "manifest.json"), "utf8"));
const verifiedAt = manifest.fetchedAt.slice(0, 7);
const titleOf = (pkg) => manifest.stations.find((s) => s.package === pkg)?.title ?? pkg;
const stationName = (pkg) =>
  /（都営地下鉄大江戸線\s*(.+?)駅）/.exec(titleOf(pkg))?.[1] ?? null;

const out = {};
const skipped = [];

for (const pkg of readdirSync(SRC)) {
  const dir = join(SRC, pkg);
  const nwd = readNwd(dir);
  const name = stationName(pkg);
  if (!nwd || !name) continue;

  // エレベーターのノードを階ごとに集める（route_type=4 が昇降路。2024年7月仕様）
  const evByFloor = new Map();
  for (const p of nwd.links) {
    if (p.route_type !== 4) continue;
    for (const side of ["start_id", "end_id"]) {
      const n = nwd.nodes[p[side]];
      if (!n) continue;
      const key = n.floor;
      (evByFloor.get(key) ?? evByFloor.set(key, new Map()).get(key))
        .set(`${n.lat.toFixed(7)},${n.lon.toFixed(7)}`, [n.lat, n.lon]);
    }
  }

  const floors = [...new Set(Object.values(nwd.nodes).map((n) => n.floor))].sort((a, b) => a - b);
  const found = [];
  for (const fl of floors) {
    const walk = Object.values(nwd.nodes).filter((n) => n.floor === fl).map((n) => [n.lat, n.lon]);
    if (walk.length < 5 || !evByFloor.has(fl)) continue;

    // ホーム階の軌道を探す
    let track = null;
    for (const f of readSpaces(dir, fl)) {
      if (f.geometry?.type !== "Polygon") continue;
      const ring = f.geometry.coordinates[0].map((c) => [c[1], c[0]]);
      if (ring.length < 4) continue;
      const g = axisOf(ring);
      if (g.L < TRACK_MIN_LENGTH_M || g.W > TRACK_MAX_WIDTH_M) continue;
      if (walk.some((p) => inside(p, ring))) continue; // 歩けるなら軌道ではない
      if (!track || g.L > track.L) track = g;
    }
    if (!track) continue;

    const ratios = [...evByFloor.get(fl).values()].map(([la, lo]) => projectRatio(track, la, lo));
    found.push({ floor: fl, trackLength: track.L, ratios });
  }

  if (!found.length) { skipped.push({ station: name, reason: "ホーム階の軌道を特定できなかった" }); continue; }

  // 複数のホーム階がある駅（六本木は地下5階と地下7階）でも位置はほぼ同じだったため代表値にまとめる
  const allRatios = found.flatMap((f) => f.ratios);
  const ratio = median(allRatios);
  const trackLength = median(found.map((f) => f.trackLength));
  const spread = Math.max(...allRatios) - Math.min(...allRatios);
  const d = describe(ratio, trackLength);

  out[`${name}:${LINE_ID}`] = {
    station: name,
    lineId: LINE_ID,
    // 範囲内のときだけ帯の目印に使う。範囲外で描くと誤った位置を示すことになる
    evPositionRatio: ratio >= 0 && ratio <= 1 ? Math.round(ratio * 1000) / 1000 : null,
    zone: d.zone,
    text: d.text,
    centerOffsetM: Math.round(Math.abs(ratio - 0.5) * trackLength),
    platformLengthM: Math.round(trackLength),
    evCount: allRatios.length,
    spread: Math.round(spread * 1000) / 1000,
    floors: found.map((f) => f.floor),
    cars: CARS,
    // 号車は出さない。1号車がどちら側かが公開データに無い
    recommendedCar: null,
    doorNo: null,
    confidence: "estimated",
    verifiedAt,
    source: [
      `国土交通省 歩行空間ネットワークデータ・構内地図データ（都営大江戸線 ${name}駅）。` +
      `ホーム階の軌道（約${Math.round(trackLength)}m）にエレベーター${allRatios.length}箇所を射影して算出`,
    ],
  };
}

writeFileSync(OUT, JSON.stringify({
  _note: "scripts/build-platform-ev.mjs が生成。手で編集しないこと。",
  _generated: {
    at: new Date().toISOString(),
    dataFetchedAt: manifest.fetchedAt,
    coverage: "都営大江戸線12駅（国交省の構内データがある駅のみ）",
    caveat: "号車番号は出せない。1号車がどちら側かが公開データに無く、幾何計算でも決まらないため。",
    attribution: {
      name: "国土交通省 歩行空間ネットワークデータ・構内地図データ（都営大江戸線 各駅）",
      license: "公共データ利用規約（第1.0版）",
      expires: "2027-03-12（公共交通オープンデータチャレンジ2026の限定公開）",
    },
  },
  stations: out,
}, null, 2) + "\n", "utf8");

console.log(`生成: ${OUT}`);
console.log(`  収録 ${Object.keys(out).length}駅`);
for (const v of Object.values(out))
  console.log(`    ${v.station.padEnd(6)} ${String(v.zone).padEnd(7)} 中央から${String(v.centerOffsetM).padStart(3)}m  ホーム${v.platformLengthM}m  EV${v.evCount}箇所`);
if (skipped.length) {
  console.log("  収録できなかった駅:");
  for (const s of skipped) console.log(`    ${s.station}: ${s.reason}`);
}
