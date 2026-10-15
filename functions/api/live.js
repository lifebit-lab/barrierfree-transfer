// 層C（当日だけ変わる情報）を集約して返す。
// GET /api/live
//
// どちらの取得先もアクセストークン不要（PRD D-6）。
//   運行情報 … ODPT 都営（CC BY 4.0）
//   EV点検   … 東京都「都営地下鉄各駅エレベーター点検・工事日程データ」（CC BY・月次更新）
//
// 片方が落ちても partial で返す。層C が取れないことは、層A（経路）の表示を
// 止める理由にならない。
import {
  parseEvInspections, evOutagesOn, parseTrainInformation, jstDateKey,
} from "../../src/lib/live.js";

const TRAIN_INFO_URL =
  "https://api-public.odpt.org/api/v4/odpt:TrainInformation?odpt:operator=odpt.Operator:Toei";
const EV_CSV_URL =
  "https://www.opendata.metro.tokyo.lg.jp/kotsu/130001_bureau-of-transportation.csv";
const UA = "barrierfree-transfer/0.1 (+https://barrierfree-transfer.pages.dev)";

const CACHE_SECONDS = 300; // 運行情報の更新間隔に対して十分細かい
const UPSTREAM_TIMEOUT_MS = 6000;

async function fetchWithTimeout(url, init = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ac.signal, headers: { "user-agent": UA } });
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestGet({ request }) {
  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).origin + "/api/live", { method: "GET" });
  const hit = await cache.match(cacheKey).catch(() => null);
  if (hit) return hit;

  const today = jstDateKey();
  let trains = [];
  let evOutages = [];
  const failed = [];

  const [infoRes, csvRes] = await Promise.allSettled([
    fetchWithTimeout(TRAIN_INFO_URL),
    fetchWithTimeout(EV_CSV_URL),
  ]);

  if (infoRes.status === "fulfilled" && infoRes.value.ok) {
    try {
      trains = parseTrainInformation(await infoRes.value.json());
    } catch { failed.push("trains"); }
  } else failed.push("trains");

  if (csvRes.status === "fulfilled" && csvRes.value.ok) {
    try {
      evOutages = evOutagesOn(parseEvInspections(await csvRes.value.text()), today);
    } catch { failed.push("evOutages"); }
  } else failed.push("evOutages");

  const body = {
    trains, evOutages,
    date: today,
    partial: failed.length > 0,
    missing: failed,
    fetchedAt: new Date().toISOString(),
    attribution: [
      "運行情報：公共交通オープンデータセンター／東京都交通局（CC BY 4.0）",
      "エレベーター点検：東京都交通局（CC BY）",
    ],
  };

  const res = new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      // 全部失敗したときに空の結果を長く掴まないよう、キャッシュは短めに切り替える
      "cache-control": `public, max-age=${failed.length === 2 ? 30 : CACHE_SECONDS}`,
    },
  });
  await cache.put(cacheKey, res.clone()).catch(() => {});
  return res;
}
