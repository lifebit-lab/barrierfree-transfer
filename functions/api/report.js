// 利用者の確認報告を受け取りKVに保存する（設計図§6：確認を資産化する成長ループ）
// POST /api/report  body: { target: string, verdict: "ok" | "ng" }
//   旧クライアント互換のため transfer キーでも受ける
import { parseReport, applyVerdict, reportKey, aggKey } from "../../src/lib/reports.js";

export async function onRequestPost({ request, env }) {
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    });

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  const parsed = parseReport(body);
  if (!parsed.valid) return json({ error: parsed.error }, 400);
  const { target, verdict } = parsed;

  const at = new Date().toISOString();

  // レコードは真実。ここが失敗すると報告自体を失うのでエラーを返す
  try {
    await env.REPORTS.put(
      reportKey(target, Date.now(), crypto.randomUUID()),
      JSON.stringify({ target, verdict, at }),
    );
  } catch {
    return json({ error: "storage failed" }, 500);
  }

  // 集計はキャッシュ。失敗してもレコードから作り直せるため報告は成功として扱う
  let agg = null;
  try {
    agg = applyVerdict(await env.REPORTS.get(aggKey(target), "json"), verdict, at);
    await env.REPORTS.put(aggKey(target), JSON.stringify(agg));
  } catch {
    agg = null;
  }

  return json({ ok: true, agg });
}
