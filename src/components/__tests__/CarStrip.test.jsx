/** @vitest-environment jsdom */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import CarStrip from "../CarStrip";

afterEach(cleanup);

/* 号車データが未整備の駅で、確信度だけを見て断定してしまわないこと。
   フェーズ3が終わるまで全区間の号車が null なので、ここが崩れると
   「null号車に乗ってください」と読み上げる事故になる。 */

const base = {
  cars: 6, recommendedCar: null, doorNo: null, evIndex: null,
  conf: "confirmed", side: "進行方向 右", dir: "新橋方面",
};
const show = (o = {}) => render(<CarStrip {...base} {...o} />).container.textContent;

describe("号車の断定条件", () => {
  it("確認済でも号車データが無ければ断定しない", () => {
    const t = show();
    expect(t).toContain("号車は確定していません");
    expect(t).not.toContain("null");
  });

  it("確認済で号車データがあれば断定する", () => {
    expect(show({ recommendedCar: 5, doorNo: 2 })).toContain("EVに最も近いのは5号車の2番ドア付近");
  });

  it("号車データがあっても確認済でなければ断定しない", () => {
    expect(show({ recommendedCar: 5, conf: "estimated" })).toContain("号車は確定していません");
  });

  it("号車が数値でない値でも断定しない", () => {
    for (const v of ["5", 5.5, undefined, NaN])
      expect(show({ recommendedCar: v })).toContain("号車は確定していません");
  });
});

describe("EV位置の目印", () => {
  it("位置が分かっていれば目印を出す", () => {
    expect(show({ evIndex: 4.5 })).toContain("EV");
  });

  it("位置が不明なら目印を出さない（先頭車両付近と誤認させない）", () => {
    const { container } = render(<CarStrip {...base} evIndex={null} />);
    const marks = [...container.querySelectorAll("div")].filter((d) => d.textContent.trim() === "⬾ EV");
    expect(marks).toHaveLength(0);
  });
});

describe("編成両数が不明なとき", () => {
  it("号車のマス目を描かない", () => {
    const { container } = render(<CarStrip {...base} cars={null} />);
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it("代わりにEV最寄り車両へ乗るよう案内する", () => {
    expect(show({ cars: null })).toContain("EVに最も近い車両");
  });
});

describe("確信度ごとの注記", () => {
  it.each([
    ["estimated", "推定"],
    ["needs_check", "古い可能性"],
    ["unknown", "号車情報がありません"],
  ])("%s では %s と伝える", (conf, text) => {
    expect(show({ conf, recommendedCar: 5 })).toContain(text);
  });
});

describe("読み上げ", () => {
  it("進行方向と行き先を伝える", () => {
    expect(show()).toContain("進行方向 右");
    expect(show()).toContain("新橋方面");
  });
});
