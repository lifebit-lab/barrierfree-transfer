import { describe, it, expect } from "vitest";
import { CONFIDENCE_INFO, LEGACY_CONFIDENCE, toConfidence, weakerConfidence, displayConfidence } from "../model/confidence";
import { CONFIDENCE_LEVELS } from "../model/types";
import { CONF } from "../../tokens";

/* 確度5段階（指示書7.1）と、旧4段階からの読み替え。 */

describe("表示", () => {
  it("全段階に状態名と説明文がある（色だけで伝えない）", () => {
    expect(Object.keys(CONFIDENCE_INFO)).toEqual(CONFIDENCE_LEVELS);
    for (const v of Object.values(CONFIDENCE_INFO)) {
      expect(v.label.length).toBeGreaterThan(0);
      expect(v.description.length).toBeGreaterThan(0);
    }
  });

  it("「公式資料に記載」は今も使えるとは限らないと断る", () => {
    expect(CONFIDENCE_INFO.official_documented.description).toContain("現在も利用できるとは限りません");
  });
});

describe("旧4段階からの読み替え", () => {
  it("旧段階を漏れなく読み替える", () => {
    expect(Object.keys(LEGACY_CONFIDENCE).sort()).toEqual(Object.keys(CONF).sort());
  });

  it.each([
    ["confirmed", "independently_verified"],
    ["estimated", "estimated"],
    ["needs_check", "needs_verification"],
    ["unknown", "unknown"],
  ])("%s → %s", (old, want) => {
    expect(toConfidence(old)).toBe(want);
  });

  it("読み替えで「公式資料に記載」に上げない（旧データでは見分けられない）", () => {
    expect(Object.values(LEGACY_CONFIDENCE)).not.toContain("official_documented");
  });

  it("新しい値はそのまま返す", () => {
    for (const v of CONFIDENCE_LEVELS) expect(toConfidence(v)).toBe(v);
  });

  it.each([undefined, null, "", "verified"])("不明な値（%s）は情報未登録に倒す", (v) => {
    expect(toConfidence(v)).toBe("unknown");
  });
});

describe("weakerConfidence", () => {
  it("弱い方を返す", () => {
    expect(weakerConfidence("official_documented", "estimated")).toBe("estimated");
    expect(weakerConfidence("unknown", "independently_verified")).toBe("unknown");
  });

  it("旧値が混ざっても新しい値で返す", () => {
    expect(weakerConfidence("confirmed", "official_documented")).toBe("official_documented");
  });
});

describe("displayConfidence（報告の反映）", () => {
  const ng2 = { ok: 0, ng: 2 };

  it("誤りの報告が基準を超えたら「要確認」に下げる", () => {
    expect(displayConfidence("official_documented", ng2)).toEqual({ level: "needs_verification", downgraded: true });
  });

  it("報告が基準未満なら変えない", () => {
    expect(displayConfidence("official_documented", { ok: 0, ng: 1 })).toEqual({ level: "official_documented", downgraded: false });
    expect(displayConfidence("official_documented", { ok: 3, ng: 2 }).downgraded).toBe(false);
  });

  it("肯定の報告がいくつあっても上げない", () => {
    expect(displayConfidence("estimated", { ok: 100, ng: 0 }).level).toBe("estimated");
  });

  it("もともと弱い確度はそのまま（下げた扱いにしない）", () => {
    expect(displayConfidence("unknown", ng2)).toEqual({ level: "unknown", downgraded: false });
  });
});
