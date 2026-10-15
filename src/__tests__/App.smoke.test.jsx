/** @vitest-environment jsdom */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import App from "../App";

afterEach(cleanup);
beforeEach(() => {
  sessionStorage.clear();
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({}) }));
});

/* 画面全体が組み上がることの確認。部品ごとのテストでは拾えない
   結線の間違い（props の渡し忘れなど）をここで捕まえる。 */

describe("画面の起動", () => {
  it("落ちずに描画できる", () => {
    const { container } = render(<App />);
    expect(container.textContent).toContain("バリアフリー乗換");
  });

  it("出発と到着の入力が両方ある", () => {
    render(<App />);
    expect(screen.getByLabelText("出発")).toBeTruthy();
    expect(screen.getByLabelText("到着")).toBeTruthy();
  });

  it("固定のプルダウンが残っていない", () => {
    const { container } = render(<App />);
    expect(container.querySelector("select")).toBeNull();
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
  });

  it("初期の経路が表示される", () => {
    const { container } = render(<App />);
    expect(container.textContent).toContain("新橋駅 入場");
  });
});

describe("駅の選び直し", () => {
  it("検索して駅を変えると経路が変わる", () => {
    const { container } = render(<App />);
    const to = screen.getByLabelText("到着");
    fireEvent.change(to, { target: { value: "大門" } });
    fireEvent.keyDown(to, { key: "Enter" });
    expect(container.textContent).toContain("大門駅 到着");
  });

  it("読みで候補が絞れる（候補には読みも添える）", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("出発"), { target: { value: "とちょう" } });
    const texts = within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent);
    // ローマ字からは復元できない長音を含む読みで引けること
    expect(texts.join()).toContain("都庁前");
    expect(texts.join()).toContain("とちょうまえ");
  });

  it("入れ替えボタンで出発と到着が入れ替わる", () => {
    render(<App />);
    const from = screen.getByLabelText("出発");
    const to = screen.getByLabelText("到着");
    const before = [from.value, to.value];
    fireEvent.click(screen.getByLabelText("出発と到着を入れ替え"));
    expect([screen.getByLabelText("出発").value, screen.getByLabelText("到着").value])
      .toEqual([before[1], before[0]]);
  });
});
