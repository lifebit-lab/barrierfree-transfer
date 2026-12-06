// 公共交通オープンデータセンターから都営地下鉄のデータを取得する。
//
// api-public.odpt.org はアクセストークン不要（PRD D-6）。
// 都営の全19データセットは CC BY 4.0 で、開発者登録なしに利用できる。
// クレジット表示が必須なので、出典をマニフェストに残して画面に出せるようにする。
//
// 実行: node scripts/fetch-odpt-toei.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "data-src/odpt-toei");
const BASE = "https://api-public.odpt.org/api/v4";
const OPERATOR = "odpt.Operator:Toei";
const UA = "barrierfree-transfer/0.1 (+https://barrierfree-transfer.pages.dev)";

// 地下鉄4路線のみ収録する。都電荒川線と日暮里・舎人ライナーは対象外（PRD D-5）
export const SUBWAY_LINES = [
  "odpt.Railway:Toei.Asakusa",
  "odpt.Railway:Toei.Mita",
  "odpt.Railway:Toei.Shinjuku",
  "odpt.Railway:Toei.Oedo",
];

const TARGETS = [
  { name: "railway", type: "odpt:Railway", note: "路線系統情報（駅順を含む）" },
  { name: "station", type: "odpt:Station", note: "駅情報（緯度経度・駅コード）" },
  { name: "trainTimetable", type: "odpt:TrainTimetable", note: "列車時刻表（駅間所要時間の算出元）" },
];

// APIの出力上限。ちょうどこの件数なら切り捨てられている疑いがある
const API_LIMIT = 1000;
const CALENDARS = ["odpt.Calendar:Weekday", "odpt.Calendar:SaturdayHoliday"];

async function getJson(url) {
  const r = await fetch(url, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

/* 上限で切り捨てられた応答を、曜日で分割して取り直す。
   浅草線は分割なしで1000件・曜日分割で1260件だった（260件の欠落）。
   分割後もなお上限に張り付く場合は取りこぼしが残るため、明示的に失敗させる。 */
async function getAll(url, label) {
  const first = await getJson(url);
  if (first.length < API_LIMIT) return first;

  console.log(`    ${label}: ${first.length}件で上限に張り付いたため曜日で分割`);
  const merged = new Map();
  for (const cal of CALENDARS) {
    const part = await getJson(`${url}&odpt:calendar=${encodeURIComponent(cal)}`);
    if (part.length >= API_LIMIT)
      throw new Error(`${label}: ${cal} も上限(${part.length})。さらに細かい分割が必要`);
    for (const x of part) merged.set(x["@id"] ?? x["owl:sameAs"] ?? JSON.stringify(x), x);
  }
  console.log(`    ${label}: 分割取得で ${merged.size}件`);
  return [...merged.values()];
}

mkdirSync(OUT, { recursive: true });
const manifest = {
  fetchedAt: new Date().toISOString(),
  source: BASE,
  license: "CC BY 4.0",
  attribution: "公共交通オープンデータセンター／東京都交通局",
  note: "アクセストークン不要の公開エンドポイントから取得。クレジット表示が必須。",
  files: [],
};

for (const t of TARGETS) {
  // 時刻表は全路線まとめると巨大なので路線ごとに取る
  if (t.name === "trainTimetable") {
    for (const line of SUBWAY_LINES) {
      const code = line.split(".").pop();
      const url = `${BASE}/${t.type}?odpt:operator=${OPERATOR}&odpt:railway=${encodeURIComponent(line)}`;
      const data = await getAll(url, code);
      const file = `${t.name}.${code}.json`;
      writeFileSync(join(OUT, file), JSON.stringify(data), "utf8");
      manifest.files.push({ file, type: t.type, railway: line, count: data.length, url, note: t.note });
      console.log(`  ✓ ${file}  ${data.length}件`);
    }
    continue;
  }
  const url = `${BASE}/${t.type}?odpt:operator=${OPERATOR}`;
  const data = await getAll(url, t.name);
  const file = `${t.name}.json`;
  writeFileSync(join(OUT, file), JSON.stringify(data), "utf8");
  manifest.files.push({ file, type: t.type, count: data.length, url, note: t.note });
  console.log(`  ✓ ${file}  ${data.length}件`);
}

/* 駅の読み（かな）はODPTに無い。ローマ字からは長音が復元できないため
   （都庁前→Tochomae、築地市場→Tsukijishijo）、東京都オープンデータの
   「都営地下鉄駅基本情報」から取る。駅ナンバーで odpt:stationCode と結合できる。 */
const YOMI_CSV = "https://www.opendata.metro.tokyo.lg.jp/kotsu/080_001b.csv";
{
  const r = await fetch(YOMI_CSV, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${YOMI_CSV}`);
  // 自治体CSVはCP932で配信される
  const text = new TextDecoder("shift_jis").decode(await r.arrayBuffer());
  writeFileSync(join(OUT, "stationYomi.csv"), text, "utf8");
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).length;
  manifest.files.push({
    file: "stationYomi.csv", url: YOMI_CSV, count: lines,
    note: "都営地下鉄駅基本情報（駅ナンバー・駅名・よみ）",
    license: "CC BY", attribution: "東京都交通局",
    encoding: "配信はCP932。UTF-8に変換して保存",
  });
  console.log(`  ✓ stationYomi.csv  ${lines}行（CP932→UTF-8変換済み）`);
}

/* バリアフリー設備一覧（東京都交通局・路線別CSV・CC BY）。
   「1ルート確保（エレベーター等）」が国交省基準に基づく公式判定で、段差なし判定の一次情報。
   資源ごとに最終更新日が違う（浅草線は他3路線より1か月古い）ため、
   確認日として路線別に記録する。取得日ではなく公表日を使うのが筋。 */
const BF_LINES = {
  asakusa: "A", mita: "I", shinjyuku: "S", oedo: "E",
};
const BF_CATALOG =
  "https://catalog.data.metro.tokyo.lg.jp/api/3/action/package_search" +
  "?q=%E3%83%90%E3%83%AA%E3%82%A2%E3%83%95%E3%83%AA%E3%83%BC%E6%83%85%E5%A0%B1&fq=organization:t000018";
{
  const cat = await getJson(BF_CATALOG);
  const pkg = cat.result.results.find((p) => p.title.includes("バリアフリー"));
  const lastModified = {};
  for (const r of pkg?.resources ?? []) {
    const m = /subway_barrierfree_(\w+)\.csv$/.exec(r.url ?? "");
    if (m) lastModified[m[1]] = r.last_modified ?? pkg.metadata_modified;
  }
  for (const [slug, lineId] of Object.entries(BF_LINES)) {
    const url = `https://www.opendata.metro.tokyo.lg.jp/kotsu/subway_barrierfree_${slug}.csv`;
    const r = await fetch(url, { headers: { "user-agent": UA } });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    const text = new TextDecoder("shift_jis").decode(await r.arrayBuffer());
    const file = `barrierfree.${lineId}.csv`;
    writeFileSync(join(OUT, file), text, "utf8");
    manifest.files.push({
      file, url, lineId,
      publishedAt: lastModified[slug] ?? null,
      note: "バリアフリー設備一覧（1ルート確保・EV有無・ホーム形式）",
      license: "CC BY", attribution: "東京都交通局",
    });
    console.log(`  ✓ ${file}  公表日 ${(lastModified[slug] ?? "?").slice(0, 10)}`);
  }
}

writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`\n取得完了 → ${OUT}`);
