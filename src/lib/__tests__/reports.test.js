import { describe, it, expect } from "vitest";
import {
  parseReport, applyVerdict, emptyAgg, truncateBytes,
  reportKey, aggKey, MAX_TARGET_BYTES,
} from "../reports";

const bytes = (s) => new TextEncoder().encode(s).length;
const KV_KEY_LIMIT = 512; // Cloudflare KV のキー上限

describe("バイト長での切り詰め", () => {
  it("上限内の文字列はそのまま返す", () => {
    expect(truncateBytes("渋谷→東京:JR山手線@東京")).toBe("渋谷→東京:JR山手線@東京");
  });

  it("日本語が上限を超えたらバイト数で切る", () => {
    const long = "東".repeat(300); // 900バイト
    const out = truncateBytes(long);
    expect(bytes(out)).toBeLessThanOrEqual(MAX_TARGET_BYTES);
    expect(out.length).toBeLessThan(long.length);
  });

  it("切った末尾に壊れた文字を残さない", () => {
    // 3バイト文字なので400バイト目は文字の途中に落ちる
    expect(truncateBytes("東".repeat(300))).not.toMatch(/�/);
  });
});

describe("KVキーの長さ", () => {
  it("最長の対象でもレコードキーが512バイトを超えない", () => {
    const { target } = parseReport({ target: "東".repeat(500), verdict: "ok" });
    const k = reportKey(target, Date.now(), crypto.randomUUID());
    expect(bytes(k)).toBeLessThanOrEqual(KV_KEY_LIMIT);
  });

  it("最長の対象でも集計キーが512バイトを超えない", () => {
    const { target } = parseReport({ target: "東".repeat(500), verdict: "ok" });
    expect(bytes(aggKey(target))).toBeLessThanOrEqual(KV_KEY_LIMIT);
  });
});

describe("受信ボディの検証", () => {
  it("正常な報告を受け付ける", () => {
    expect(parseReport({ target: "渋谷→東京:銀座線@新橋", verdict: "ok" }))
      .toEqual({ valid: true, target: "渋谷→東京:銀座線@新橋", verdict: "ok" });
  });

  it("旧クライアントの transfer キーも受け付ける", () => {
    // PWAのキャッシュが残っている利用者からの報告を落とさないため
    const r = parseReport({ transfer: "渋谷→東京:銀座線@新橋", verdict: "ng" });
    expect(r.valid).toBe(true);
    expect(r.target).toBe("渋谷→東京:銀座線@新橋");
  });

  it("target と transfer の両方があれば target を使う", () => {
    expect(parseReport({ target: "新", transfer: "旧", verdict: "ok" }).target).toBe("新");
  });

  it("前後の空白を落とす", () => {
    expect(parseReport({ target: "  渋谷  ", verdict: "ok" }).target).toBe("渋谷");
  });

  it.each([
    ["空文字", { target: "", verdict: "ok" }],
    ["空白のみ", { target: "   ", verdict: "ok" }],
  ])("%s の対象は弾く", (_, body) => {
    expect(parseReport(body).valid).toBe(false);
  });

  it.each([
    ["数値", { target: 123, verdict: "ok" }],
    ["未指定", { verdict: "ok" }],
    ["null", { target: null, verdict: "ok" }],
  ])("対象が%sなら弾く", (_, body) => {
    expect(parseReport(body).valid).toBe(false);
  });

  it.each(["maybe", "", null, undefined, 1, "OK"])("verdict が %s なら弾く", (verdict) => {
    expect(parseReport({ target: "渋谷", verdict }).valid).toBe(false);
  });

  it("ボディ自体が無くても落ちない", () => {
    expect(parseReport(undefined).valid).toBe(false);
    expect(parseReport(null).valid).toBe(false);
  });
});

describe("集計への反映", () => {
  it("空の集計は0から始まる", () => {
    expect(emptyAgg()).toEqual({ ok: 0, ng: 0, updatedAt: null });
  });

  it("肯定報告を数える", () => {
    expect(applyVerdict(null, "ok", "2026-10-08T00:00:00.000Z"))
      .toEqual({ ok: 1, ng: 0, updatedAt: "2026-10-08T00:00:00.000Z" });
  });

  it("否定報告を数える", () => {
    expect(applyVerdict({ ok: 3, ng: 1 }, "ng", "t").ng).toBe(2);
  });

  it("もう一方の件数は変えない", () => {
    expect(applyVerdict({ ok: 3, ng: 1 }, "ng", "t").ok).toBe(3);
  });

  it("引数の集計を変更しない", () => {
    const before = { ok: 1, ng: 0, updatedAt: "old" };
    applyVerdict(before, "ok", "new");
    expect(before).toEqual({ ok: 1, ng: 0, updatedAt: "old" });
  });

  it("確認時刻を更新する", () => {
    expect(applyVerdict({ ok: 1, ng: 0, updatedAt: "old" }, "ok", "new").updatedAt).toBe("new");
  });

  it.each([
    ["文字列", "3"],
    ["負数", -1],
    ["小数", 1.5],
    ["未定義", undefined],
  ])("壊れた件数（%s）は0に倒して数え直す", (_, broken) => {
    expect(applyVerdict({ ok: broken, ng: 0 }, "ok", "t").ok).toBe(1);
  });

  it("不正な verdict では例外を投げる", () => {
    expect(() => applyVerdict(null, "maybe", "t")).toThrow();
  });
});
