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
    expect(container.textContent).toContain("渋谷駅 入場");
  });
});

describe("駅の選び直し", () => {
  it("検索して駅を変えると経路が変わる", () => {
    const { container } = render(<App />);
    const to = screen.getByLabelText("到着");
    fireEvent.change(to, { target: { value: "銀座" } });
    fireEvent.keyDown(to, { key: "Enter" });
    expect(container.textContent).toContain("銀座駅 到着");
  });

  it("読みで候補が絞れる（候補には読みも添える）", () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("出発"), { target: { value: "あ" } });
    const texts = within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent);
    expect(texts.join()).toContain("青山一丁目");
    expect(texts.join()).toContain("赤坂見附");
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
