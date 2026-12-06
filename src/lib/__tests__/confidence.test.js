import { describe, it, expect } from "vitest";
import {
  CONFIDENCE_ORDER, DOWNGRADE_MIN_NG,
  shouldDowngrade, downgrade, effectiveConfidence,
} from "../confidence";
import { CONF } from "../../tokens";

describe("確信度の梯子", () => {
  it("CONF の全段階を漏れなく並べている", () => {
    // 段階を増やしたのに順序へ入れ忘れると、ここで落ちる
    expect([...CONFIDENCE_ORDER].sort()).toEqual(Object.keys(CONF).sort());
  });

  it("強い順に並んでいる", () => {
    expect(CONFIDENCE_ORDER).toEqual(["confirmed", "estimated", "needs_check", "unknown"]);
  });

  it.each([
    ["confirmed", "estimated"],
    ["estimated", "needs_check"],
    ["needs_check", "unknown"],
  ])("%s は %s に下がる", (from, to) => {
    expect(downgrade(from)).toBe(to);
  });

  it("最下段はそれ以上下がらない", () => {
    expect(downgrade("unknown")).toBe("unknown");
  });

  it("未知の値は最も弱い側に倒す", () => {
    expect(downgrade("でたらめ")).toBe("unknown");
  });
});

describe("下げる判定", () => {
  const agg = (ok, ng) => ({ ok, ng, updatedAt: "t" });

  it("報告が無ければ下げない", () => {
    expect(shouldDowngrade(undefined)).toBe(false);
    expect(shouldDowngrade(agg(0, 0))).toBe(false);
  });

  it("否定1件では下げない（誤操作の可能性があるため）", () => {
    expect(shouldDowngrade(agg(0, 1))).toBe(false);
  });

  it("否定2件で下げる", () => {
    expect(shouldDowngrade(agg(0, 2))).toBe(true);
  });

  it("肯定と同数では下げない", () => {
    expect(shouldDowngrade(agg(2, 2))).toBe(false);
  });

  it("肯定より多ければ下げる", () => {
    expect(shouldDowngrade(agg(2, 3))).toBe(true);
  });

  it("肯定が多数なら少数の否定で下げない", () => {
    expect(shouldDowngrade(agg(50, 3))).toBe(false);
  });

  it("閾値が2件である", () => {
    expect(DOWNGRADE_MIN_NG).toBe(2);
  });

  it("壊れた件数でも落ちない", () => {
    expect(shouldDowngrade({ ok: "x", ng: null })).toBe(false);
    expect(shouldDowngrade({ ng: 5 })).toBe(true);
  });
});

describe("表示用の確信度", () => {
  const agg = (ok, ng) => ({ ok, ng, updatedAt: "t" });

  it("報告が無ければ元のまま", () => {
    const r = effectiveConfidence("confirmed", undefined);
    expect(r).toMatchObject({ confidence: "confirmed", downgraded: false, ok: 0, ng: 0 });
  });

  it("閾値を超えたら一段だけ下げる", () => {
    const r = effectiveConfidence("confirmed", agg(0, 2));
    expect(r.confidence).toBe("estimated");
    expect(r.downgraded).toBe(true);
    expect(r.from).toBe("confirmed");
  });

  it("否定が多くても二段は下げない", () => {
    expect(effectiveConfidence("confirmed", agg(0, 100)).confidence).toBe("estimated");
  });

  it("肯定がどれだけ集まっても上げない", () => {
    // 利用者の体感は号車位置の検証にならないため、上げるのは実地確認だけの役目
    expect(effectiveConfidence("estimated", agg(100, 0)).confidence).toBe("estimated");
    expect(effectiveConfidence("needs_check", agg(100, 0)).confidence).toBe("needs_check");
  });

  it("最下段では下げようとしても変わらない", () => {
    const r = effectiveConfidence("unknown", agg(0, 5));
    expect(r.confidence).toBe("unknown");
    expect(r.downgraded).toBe(false);
  });

  it("不正な確信度は最も弱い側に倒す（画面を壊さない）", () => {
    expect(effectiveConfidence("でたらめ", undefined).confidence).toBe("unknown");
  });

  it("件数を返す（画面で理由を示せる）", () => {
    expect(effectiveConfidence("confirmed", agg(1, 4))).toMatchObject({ ok: 1, ng: 4 });
  });

  it("返す確信度は必ず CONF に存在する", () => {
    for (const c of [...CONFIDENCE_ORDER, "でたらめ", undefined])
      for (const a of [undefined, agg(0, 0), agg(0, 9), agg(9, 9)])
        expect(CONF).toHaveProperty(effectiveConfidence(c, a).confidence);
  });
});
