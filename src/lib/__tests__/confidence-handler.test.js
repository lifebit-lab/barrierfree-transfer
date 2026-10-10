import { describe, it, expect } from "vitest";
import { onRequestGet } from "../../../functions/api/confidence.js";
import { parseTargets, aggFor, emptyAgg, MAX_TARGETS } from "../reports";

const makeKV = ({ failOn = null, seed = {} } = {}) => {
  const store = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    store,
    async get(key, type) {
      if (failOn && key.includes(failOn)) throw new Error("KV読み取り失敗");
      const v = store.get(key);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
  };
};

const get = async (targets, kvOpts) => {
  const q = targets.map((t) => `target=${encodeURIComponent(t)}`).join("&");
  const REPORTS = makeKV(kvOpts);
  const res = await onRequestGet({
    request: new Request(`https://example.test/api/confidence?${q}`),
    env: { REPORTS },
  });
  return { res, json: await res.json() };
};

describe("集計の取得", () => {
  it("報告がある対象の集計を返す", async () => {
    const { res, json } = await get(["渋谷→東京:銀座線@新橋"], {
      seed: { "agg:渋谷→東京:銀座線@新橋": { ok: 3, ng: 1, updatedAt: "2026-10-09T00:00:00.000Z" } },
    });
    expect(res.status).toBe(200);
    expect(json.aggs["渋谷→東京:銀座線@新橋"]).toEqual({
      ok: 3, ng: 1, updatedAt: "2026-10-09T00:00:00.000Z",
    });
    expect(json.partial).toBe(false);
  });

  it("複数の対象をまとめて返す（1経路につき1リクエスト）", async () => {
    const { json } = await get(["甲", "乙", "丙"], {
      seed: { "agg:甲": { ok: 1, ng: 0 }, "agg:乙": { ok: 0, ng: 2 }, "agg:丙": { ok: 5, ng: 5 } },
    });
    expect(Object.keys(json.aggs).sort()).toEqual(["丙", "乙", "甲"]);
  });

  it("報告が無い対象は含めない", async () => {
    const { json } = await get(["甲", "報告なし"], { seed: { "agg:甲": { ok: 1, ng: 0 } } });
    expect(json.aggs).toHaveProperty("甲");
    expect(json.aggs).not.toHaveProperty("報告なし");
  });

  it("重複した対象はまとめて問い合わせる", async () => {
    const { json } = await get(["甲", "甲", "甲"], { seed: { "agg:甲": { ok: 1, ng: 0 } } });
    expect(Object.keys(json.aggs)).toEqual(["甲"]);
  });

  it("取得時刻を返す", async () => {
    const { json } = await get(["甲"]);
    expect(json.fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it("短いキャッシュを許可する", async () => {
    const { res } = await get(["甲"]);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("長い対象名でも扱える", async () => {
    const { res } = await get(["東".repeat(500)]);
    expect(res.status).toBe(200);
  });
});

describe("不正な要求", () => {
  it("target が無ければ400", async () => {
    const res = await onRequestGet({
      request: new Request("https://example.test/api/confidence"),
      env: { REPORTS: makeKV() },
    });
    expect(res.status).toBe(400);
  });

  it("空の target だけなら400", async () => {
    const { res } = await get(["   "]);
    expect(res.status).toBe(400);
  });

  it("上限を超える件数は400で上限を知らせる", async () => {
    const many = Array.from({ length: MAX_TARGETS + 1 }, (_, i) => `対象${i}`);
    const { res, json } = await get(many);
    expect(res.status).toBe(400);
    expect(json.max).toBe(MAX_TARGETS);
  });

  it("上限ちょうどは受け付ける", async () => {
    const many = Array.from({ length: MAX_TARGETS }, (_, i) => `対象${i}`);
    const { res } = await get(many);
    expect(res.status).toBe(200);
  });
});

describe("KVが失敗したとき", () => {
  it("取得できなくても200を返し partial で知らせる", async () => {
    // バッジの調整が落ちるだけなので、画面全体を失敗させない
    const { res, json } = await get(["甲"], { failOn: "agg:" });
    expect(res.status).toBe(200);
    expect(json.partial).toBe(true);
    expect(json.aggs).toEqual({});
  });
});

describe("対象パラメータの正規化", () => {
  const params = (...vals) => new URLSearchParams(vals.map((v) => ["target", v]));

  it("前後の空白を落とす", () => {
    expect(parseTargets(params("  甲  ")).targets).toEqual(["甲"]);
  });

  it("空の値を除く", () => {
    expect(parseTargets(params("甲", "", "  ")).targets).toEqual(["甲"]);
  });

  it("重複を除く", () => {
    expect(parseTargets(params("甲", "甲", "乙")).targets).toEqual(["甲", "乙"]);
  });

  it("バイト長で切り詰める", () => {
    const t = parseTargets(params("東".repeat(500))).targets[0];
    expect(new TextEncoder().encode(t).length).toBeLessThanOrEqual(400);
  });

  it("指定が無ければ不正とする", () => {
    expect(parseTargets(new URLSearchParams()).valid).toBe(false);
  });
});

describe("集計の取り出し", () => {
  it("存在する対象の集計を返す", () => {
    expect(aggFor({ 甲: { ok: 2, ng: 1, updatedAt: "t" } }, "甲")).toEqual({
      ok: 2, ng: 1, updatedAt: "t",
    });
  });

  it("報告が無い対象は0件として返す", () => {
    expect(aggFor({}, "無い")).toEqual(emptyAgg());
  });

  it("集計そのものが無くても落ちない", () => {
    expect(aggFor(undefined, "無い")).toEqual(emptyAgg());
    expect(aggFor(null, "無い")).toEqual(emptyAgg());
  });

  it("欠けた項目は0で補う", () => {
    expect(aggFor({ 甲: { ng: 3 } }, "甲")).toEqual({ ok: 0, ng: 3, updatedAt: null });
  });
});
