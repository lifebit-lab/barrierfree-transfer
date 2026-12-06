// 対象ごとの報告集計を返す（設計図§6：確認を確信度に反映する）
// GET /api/confidence?target=A&target=B  … target は複数指定可
//
// 返すのは生の件数（事実）のみ。確信度を下げる判定は表示側の責務として
// src/lib/reports.js の共有ロジックで行う。
import { parseTargets, aggKey, MAX_TARGETS } from "../../src/lib/reports.js";

export async function onRequestGet({ request, env }) {
  const json = (data, status = 200, extra = {}) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json; charset=utf-8", ...extra },
    });

  const parsed = parseTargets(new URL(request.url).searchParams);
  if (!parsed.valid) return json({ error: parsed.error, max: MAX_TARGETS }, 400);

  // 一部の取得が失敗してもバッジの調整が落ちるだけなので、全体を失敗させない
  const aggs = {};
  let partial = false;
  await Promise.all(
    parsed.targets.map(async (t) => {
      try {
        const v = await env.REPORTS.get(aggKey(t), "json");
        if (v) aggs[t] = v;
      } catch {
        partial = true;
      }
    }),
  );

  // 報告直後の表示は POST /api/report の戻り値で更新されるため、短いキャッシュで足りる
  return json({ aggs, partial, fetchedAt: new Date().toISOString() }, 200, {
    "cache-control": "public, max-age=60",
  });
}
