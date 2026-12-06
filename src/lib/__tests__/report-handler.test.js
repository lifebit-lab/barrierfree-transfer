import { describe, it, expect } from "vitest";
import { onRequestPost } from "../../../functions/api/report.js";

/* Pages Function を直接呼んで検証する。KVはメモリ上の代替で差し替える。
   failOn で put を失敗させ、レコードと集計のどちらが落ちたかで
   挙動が分かれることを確認する。 */
const makeKV = ({ failOn = null } = {}) => {
  const store = new Map();
  return {
    store,
    async get(key, type) {
      const v = store.get(key);
      if (v === undefined) return null;
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(key, value) {
      if (failOn && key.startsWith(failOn)) throw new Error("KV書き込み失敗");
      store.set(key, value);
    },
  };
};

const post = (body) =>
  new Request("https://example.test/api/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const send = async (body, kvOpts) => {
  const REPORTS = makeKV(kvOpts);
  const res = await onRequestPost({ request: post(body), env: { REPORTS } });
  return { res, json: await res.json(), kv: REPORTS };
};

const keysWithPrefix = (kv, p) => [...kv.store.keys()].filter((k) => k.startsWith(p));

describe("報告の受け付け", () => {
  it("レコードと集計の両方を書く", async () => {
    const { res, json, kv } = await send({ target: "渋谷→東京:銀座線@新橋", verdict: "ok" });
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(keysWithPrefix(kv, "report:")).toHaveLength(1);
    expect(keysWithPrefix(kv, "agg:")).toHaveLength(1);
  });

  it("レコードに対象・判定・時刻を残す", async () => {
    const { kv } = await send({ target: "渋谷", verdict: "ng" });
    const rec = JSON.parse(kv.store.get(keysWithPrefix(kv, "report:")[0]));
    expect(rec.target).toBe("渋谷");
    expect(rec.verdict).toBe("ng");
    expect(rec.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("集計をレスポンスで返す（画面が即座に反映できる）", async () => {
    const { json } = await send({ target: "渋谷", verdict: "ok" });
    expect(json.agg).toMatchObject({ ok: 1, ng: 0 });
  });

  it("2件送ると集計が増える", async () => {
    const REPORTS = makeKV();
    const env = { REPORTS };
    const t = "渋谷→東京:銀座線@新橋";
    await onRequestPost({ request: post({ target: t, verdict: "ok" }), env });
    const second = await onRequestPost({ request: post({ target: t, verdict: "ok" }), env });
    expect((await second.json()).agg.ok).toBe(2);
    expect(keysWithPrefix(REPORTS, "report:")).toHaveLength(2);
    expect(keysWithPrefix(REPORTS, "agg:")).toHaveLength(1);
  });

  it("肯定と否定を別々に数える", async () => {
    const REPORTS = makeKV();
    const env = { REPORTS };
    const t = "渋谷";
    await onRequestPost({ request: post({ target: t, verdict: "ok" }), env });
    await onRequestPost({ request: post({ target: t, verdict: "ng" }), env });
    const r = await onRequestPost({ request: post({ target: t, verdict: "ng" }), env });
    expect((await r.json()).agg).toMatchObject({ ok: 1, ng: 2 });
  });

  it("対象ごとに集計を分ける", async () => {
    const REPORTS = makeKV();
    const env = { REPORTS };
    await onRequestPost({ request: post({ target: "甲", verdict: "ok" }), env });
    await onRequestPost({ request: post({ target: "乙", verdict: "ng" }), env });
    expect(keysWithPrefix(REPORTS, "agg:").sort()).toEqual(["agg:乙", "agg:甲"]);
  });

  it("旧クライアントの transfer キーでも受け付ける", async () => {
    const { res, json } = await send({ transfer: "渋谷", verdict: "ok" });
    expect(res.status).toBe(200);
    expect(json.agg.ok).toBe(1);
  });
});

describe("不正な入力", () => {
  it("JSONでないボディは400", async () => {
    const { res, json } = await send("これはJSONではない");
    expect(res.status).toBe(400);
    expect(json.error).toBe("invalid json");
  });

  it.each([
    ["対象なし", { verdict: "ok" }],
    ["対象が空", { target: "  ", verdict: "ok" }],
    ["判定が不正", { target: "渋谷", verdict: "maybe" }],
    ["判定なし", { target: "渋谷" }],
  ])("%s は400を返し、何も書かない", async (_, body) => {
    const { res, kv } = await send(body);
    expect(res.status).toBe(400);
    expect(kv.store.size).toBe(0);
  });
});

describe("KVが失敗したとき", () => {
  it("レコードの書き込み失敗は500（報告が失われるため）", async () => {
    const { res, json, kv } = await send({ target: "渋谷", verdict: "ok" }, { failOn: "report:" });
    expect(res.status).toBe(500);
    expect(json.error).toBe("storage failed");
    expect(kv.store.size).toBe(0);
  });

  it("集計の書き込み失敗でも報告は成功扱い（レコードは残る）", async () => {
    // 集計はキャッシュなので、落ちてもレコードから作り直せる
    const { res, json, kv } = await send({ target: "渋谷", verdict: "ok" }, { failOn: "agg:" });
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.agg).toBeNull();
    expect(keysWithPrefix(kv, "report:")).toHaveLength(1);
  });
});

describe("長い対象名", () => {
  it("KVのキー上限を超えずに保存できる", async () => {
    const { res, kv } = await send({ target: "東".repeat(500), verdict: "ok" });
    expect(res.status).toBe(200);
    for (const k of kv.store.keys())
      expect(new TextEncoder().encode(k).length).toBeLessThanOrEqual(512);
  });
});

describe("誤情報の報告（7種別）", () => {
  it("種別と説明をレコードに残し、種別ごとに集計する", async () => {
    const { res, json, kv } = await send({ target: "toei:馬込", kind: "wrong_exit", note: "A3が工事中" });
    expect(res.status).toBe(200);
    const rec = JSON.parse(kv.store.get(keysWithPrefix(kv, "report:")[0]));
    expect(rec).toMatchObject({ target: "toei:馬込", verdict: "ng", kind: "wrong_exit", note: "A3が工事中" });
    expect(json.agg).toMatchObject({ ng: 1, kinds: { wrong_exit: 1 } });
  });

  it("知らない種別は400", async () => {
    const { res } = await send({ target: "toei:馬込", kind: "x" });
    expect(res.status).toBe(400);
  });

  it("氏名や連絡先の欄は受け取っても保存しない", async () => {
    const { kv } = await send({ target: "toei:馬込", kind: "other", name: "山田", tel: "090", email: "a@b" });
    const rec = JSON.parse(kv.store.get(keysWithPrefix(kv, "report:")[0]));
    expect(Object.keys(rec).sort()).toEqual(["at", "kind", "note", "target", "verdict"]);
  });
});
