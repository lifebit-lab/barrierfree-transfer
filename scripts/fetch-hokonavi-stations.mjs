// ほこナビDP から都営大江戸線12駅の構内データを取得して保全する。
// 元データは「公共交通オープンデータチャレンジ2026」の限定公開で
// 2027/3/12 に公開終了するため、取得物と出所をリポジトリに残す。
//
// 実行: node scripts/fetch-hokonavi-stations.mjs
import { mkdirSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "data-src/hokonavi-oedo");
const API = "https://ckan.hokonavi.go.jp/api/3/action";
const UA = "barrierfree-transfer/0.1 (+https://barrierfree-transfer.pages.dev)";

// 大江戸線12駅（IDの付け方が3種類混在しているため列挙する）
const PACKAGES = [
  "mlit_station_oedo_azabu-juban", "mlit_station_oedo_higashi-shinjuku",
  "mlit_station_oedo_roppongi", "mlit_station_oedo_ueno-okachimachi",
  "mlit_station_oedo_yoyogi", "oedo_aoyama-itchome",
  "station_oedo_akanabebashi", "station_oedo_daimon",
  "station_oedo_kokuritsu-kyogijo", "station_oedo_shinjuku",
  "station_oedo_shinjukunishiguchi", "station_oedo_tochomae",
];

const get = async (url) => {
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r;
};

const manifest = { fetchedAt: new Date().toISOString(), source: API, stations: [] };

for (const pkg of PACKAGES) {
  const meta = (await (await get(`${API}/package_show?id=${pkg}`)).json()).result;
  const dir = join(OUT, pkg);
  mkdirSync(dir, { recursive: true });

  const files = [];
  for (const res of meta.resources) {
    const url = res.url ?? "";
    // GeoJSON版のみ保全（CSV/Shapefileは同内容・PDFは確認用）
    if (!/geojson\.zip$/i.test(url)) continue;
    const kind = /stationmap/i.test(url) ? "stationmap" : "nwd";
    const sub = join(dir, kind);
    mkdirSync(sub, { recursive: true });
    if (existsSync(sub) && readdirSync(sub).length) {
      console.log(`  skip ${pkg}/${kind}（既に取得済み）`);
    } else {
      const zip = join(dir, `${kind}.zip`);
      const buf = Buffer.from(await (await get(url)).arrayBuffer());
      writeFileSync(zip, buf);
      execFileSync("unzip", ["-o", "-q", zip, "-d", sub]);
      execFileSync("rm", ["-f", zip]);
      console.log(`  ✓ ${pkg}/${kind}  ${(buf.length / 1024).toFixed(0)}KB`);
    }
    files.push({ kind, url, name: res.name, bytes: res.size ?? null });
  }

  manifest.stations.push({
    package: pkg,
    title: meta.title,
    license: meta.license_title || "（ライセンス欄は空。本文の記載に従う）",
    organization: meta.organization?.title,
    modified: meta.metadata_modified,
    expiresNote: "公共交通オープンデータチャレンジ2026の限定公開（2027-03-12まで）",
    files,
  });
}

writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`\n取得完了: ${manifest.stations.length}駅 → ${OUT}`);
