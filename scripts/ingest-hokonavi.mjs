// 国交省「ほこナビDP」歩行空間ネットワークデータ（GeoJSON）から
// 駅周辺のエレベーター（rt_struct=6）を抽出し、層Bの🔵シードに正規化する。
// 入力: data-src/hokonavi/<file>_node.geojson, <file>_link.geojson（.gitignore対象）
// 出力: src/data/facilities.json
//
// 実行: node scripts/ingest-hokonavi.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(root, "data-src/hokonavi");
const OUT = join(root, "src/data/facilities.json");

const LICENSE = "公共データ利用規約(第1.0版)";
const RADIUS_M = 450;        // 駅中心からの抽出半径
const EV_RT_STRUCT = 6;      // 歩行空間NW: 経路構造=エレベーター
const CLUSTER_DIGITS = 4;    // ≈11m でEV基をまとめる

// 駅ごとの取り込み定義（centerは駅のおおよその中心座標）
const DATASETS = [
  { file: "ueno", station: "上野", area: "台東区上野駅周辺",
    title: "歩行空間ネットワークデータ（台東区上野駅周辺）", verifiedAt: "2025-11", center: [35.7141, 139.7774] },
  { file: "tokyo", station: "東京", area: "東京駅周辺",
    title: "歩行空間ネットワークデータ（東京駅周辺）", verifiedAt: "2025-10", center: [35.6812, 139.7671] },
  { file: "shibuya_shinjuku", station: "渋谷", area: "渋谷区・渋谷駅周辺",
    title: "歩行空間ネットワークデータ（渋谷区・渋谷駅、千駄ヶ谷駅周辺／新宿区・新宿駅周辺）", verifiedAt: "2025-10", center: [35.6580, 139.7016] },
  { file: "shibuya_shinjuku", station: "新宿", area: "新宿区・新宿駅周辺",
    title: "歩行空間ネットワークデータ（渋谷区・渋谷駅、千駄ヶ谷駅周辺／新宿区・新宿駅周辺）", verifiedAt: "2025-10", center: [35.6896, 139.7006] },
  { file: "ikebukuro", station: "池袋", area: "豊島区池袋駅周辺",
    title: "歩行空間ネットワークデータ（池袋駅周辺）", verifiedAt: "2025-10", center: [35.7295, 139.7109] },
];

const load = (f) => JSON.parse(readFileSync(join(SRC, f), "utf8")).features;
const distM = (a, b) => {
  const dlat = (a[0] - b[0]) * 111000;
  const dlon = (a[1] - b[1]) * 111000 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dlat, dlon);
};

const facilities = {};
for (const d of DATASETS) {
  const nodes = new Map(load(`${d.file}_node.geojson`).map((f) => [f.properties.node_id, [f.properties.lat, f.properties.lon]]));
  const links = load(`${d.file}_link.geojson`);

  // EVリンクの起点座標 → 駅中心の半径内 → 座標でクラスタ化して基数を概算
  const clusters = new Set();
  const sample = [];
  for (const f of links) {
    if (f.properties.rt_struct !== EV_RT_STRUCT) continue;
    const pt = nodes.get(f.properties.start_id);
    if (!pt || distM(pt, d.center) > RADIUS_M) continue;
    const key = `${pt[0].toFixed(CLUSTER_DIGITS)},${pt[1].toFixed(CLUSTER_DIGITS)}`;
    if (!clusters.has(key)) { clusters.add(key); if (sample.length < 5) sample.push([+pt[0].toFixed(5), +pt[1].toFixed(5)]); }
  }

  // EVが駅直近で見つかれば🔵estimated。0件は「無い」ではなく「駅直近に収録なし」→unknown（false主張しない）
  const found = clusters.size > 0;
  facilities[d.station] = {
    area: d.area,
    evCount: clusters.size,             // 概数（座標クラスタ）
    stepFree: found ? true : null,      // 段差なしEV経路の存在（0件はnull＝不明）
    confidence: found ? "estimated" : "unknown",
    source: [`国土交通省 ほこナビDP ${d.title}`],
    license: LICENSE,
    verifiedAt: d.verifiedAt,
    sample,
  };
}

writeFileSync(OUT, JSON.stringify(facilities, null, 2) + "\n", "utf8");
console.log("wrote", OUT);
for (const [st, v] of Object.entries(facilities)) console.log(`  ${st}: EV約${v.evCount}基 (${v.area}) verifiedAt=${v.verifiedAt}`);
