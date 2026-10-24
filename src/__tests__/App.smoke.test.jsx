/** @vitest-environment jsdom */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
// 駅間の乗換は補助画面に移した（指示書4.2）。中身の期待はそのまま
import App from "../screens/TransferScreen";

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
    expect(container.textContent).toContain("乗換を調べる（都営内のみ）");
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

/* 収録範囲と出典の表示。CC BY はクレジット表示が義務であり、
   「デモ」と称し続けることも実データに対して不正確になる。 */
describe("収録範囲と出典の表示", () => {
  it("デモ用サンプルデータの表示を出さない", () => {
    // 層A・層C・報告ループすべてが実データになったため
    expect(render(<App />).container.textContent).not.toContain("デモ用サンプルデータ");
  });

  it("収録範囲を駅数つきで示す", () => {
    const t = render(<App />).container.textContent;
    expect(t).toContain("収録：都営地下鉄4路線");
    expect(t).toContain("99駅");
  });

  it("号車案内が無いことを明示する", () => {
    // 編成の向きが公開データに無く断定できないため出していない
    expect(render(<App />).container.textContent).toContain("号車案内は未収録");
  });

  it("使った出典をすべて表示する", () => {
    const t = render(<App />).container.textContent;
    for (const s of ["公共交通オープンデータセンター", "駅基本情報",
                     "バリアフリー設備一覧", "歩行空間ネットワークデータ"])
      expect(t, s).toContain(s);
  });

  it("ライセンス名を表示する", () => {
    const t = render(<App />).container.textContent;
    expect(t).toContain("CC BY 4.0");
    expect(t).toContain("公共データ利用規約");
  });

  it("使っていない出典を表示しない", () => {
    const t = render(<App />).container.textContent;
    expect(t).not.toContain("らくらくおでかけネット");
    expect(t).not.toContain("東京メトロ");
  });

  it("推定であることと確認日の所在を断り書きする", () => {
    const t = render(<App />).container.textContent;
    expect(t).toContain("実地確認ではありません");
  });

  it("出典にリンクを張る（出所を辿れるように）", () => {
    const links = [...render(<App />).container.querySelectorAll("footer a[href]")];
    expect(links.length).toBeGreaterThanOrEqual(4);
    for (const a of links) expect(a.getAttribute("rel")).toContain("noreferrer");
  });
});
