import { describe, it, expect } from "vitest";
import { T, CONF } from "../tokens";

/* 確信度モデルは二層構成（全域は経路、根拠のある駅だけ号車）の土台。
   ここが崩れると「推定を確認済として出す」事故に直結するため最初に固定する。 */
describe("確信度モデル", () => {
  const LEVELS = ["confirmed", "estimated", "needs_check", "unknown"];

  it("4段階がすべて定義されている", () => {
    expect(Object.keys(CONF).sort()).toEqual([...LEVELS].sort());
  });

  it.each(LEVELS)("%s は色・記号・ラベルを持つ", (level) => {
    const k = CONF[level];
    expect(k.c).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(k.dot).toBeTruthy();
    expect(k.label).toBeTruthy();
  });

  it("4段階の色がすべて異なる（見分けがつく）", () => {
    const colors = LEVELS.map((l) => CONF[l].c);
    expect(new Set(colors).size).toBe(LEVELS.length);
  });
});

describe("デザイントークン", () => {
  it("確信度の色がトークンと一致している", () => {
    expect(CONF.confirmed.c).toBe(T.confirmed);
    expect(CONF.estimated.c).toBe(T.estimated);
    expect(CONF.needs_check.c).toBe(T.check);
    expect(CONF.unknown.c).toBe(T.unknown);
  });
});
