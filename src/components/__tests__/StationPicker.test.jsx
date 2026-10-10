/** @vitest-environment jsdom */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, within } from "@testing-library/react";
import StationPicker from "../StationPicker";

afterEach(cleanup);

const STATIONS = [
  { id: "大手町", name: "大手町", kana: "おおてまち" },
  { id: "大島", name: "大島", kana: "おおじま" },
  { id: "大門", name: "大門", kana: "だいもん" },
  { id: "新宿", name: "新宿", kana: "しんじゅく" },
  { id: "新橋", name: "新橋", kana: "しんばし" },
];

const setup = (props = {}) => {
  const onChange = vi.fn();
  const r = render(
    <StationPicker label="出発" stations={STATIONS} value="新宿" onChange={onChange} {...props} />,
  );
  return { ...r, onChange, input: screen.getByRole("combobox") };
};

const type = (input, text) => fireEvent.change(input, { target: { value: text } });
const listbox = () => screen.queryByRole("listbox");
const optionNames = () =>
  listbox() ? within(listbox()).getAllByRole("option").map((o) => o.textContent) : [];

describe("表示", () => {
  it("ラベルと入力が結び付いている", () => {
    const { input } = setup();
    expect(screen.getByLabelText("出発")).toBe(input);
  });

  it("選択中の駅名を表示する", () => {
    expect(setup().input.value).toBe("新宿");
  });

  it("外から値が変わったら表示も変わる", () => {
    const { rerender, input } = setup();
    expect(input.value).toBe("新宿");
    rerender(
      <StationPicker label="出発" stations={STATIONS} value="大手町" onChange={() => {}} />,
    );
    expect(screen.getByRole("combobox").value).toBe("大手町");
  });

  it("最初は候補を出さない", () => {
    setup();
    expect(listbox()).toBeNull();
  });

  it("フォーカスしても駅名を消さない（何を選んでいたか分かるように）", () => {
    const { input } = setup();
    fireEvent.focus(input);
    expect(input.value).toBe("新宿");
  });
});

describe("絞り込み", () => {
  it("読みの入力で候補を絞る", () => {
    const { input } = setup();
    type(input, "おお");
    expect(optionNames().map((t) => t.replace(/[ぁ-ん]/g, ""))).toEqual(["大島", "大手町"]);
  });

  it("読みが違う駅は出さない", () => {
    const { input } = setup();
    type(input, "おお");
    expect(optionNames().join()).not.toContain("大門");
  });

  it("該当が無ければ候補を閉じたままにする", () => {
    const { input } = setup();
    type(input, "ぜったいにない");
    expect(listbox()).toBeNull();
  });

  it("候補に読みも添える", () => {
    const { input } = setup();
    type(input, "しんば");
    expect(optionNames()[0]).toContain("しんばし");
  });
});

describe("キーボード操作", () => {
  it("下キーで候補を開く", () => {
    const { input } = setup();
    fireEvent.focus(input);
    expect(listbox()).toBeNull();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(listbox()).not.toBeNull();
  });

  it("下キーで選択位置が動く", () => {
    const { input } = setup();
    type(input, "おお");
    const first = input.getAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).not.toBe(first);
  });

  it("上キーで端から反対側へ回る", () => {
    const { input } = setup();
    type(input, "おお");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    const opts = within(listbox()).getAllByRole("option");
    expect(opts[opts.length - 1].getAttribute("aria-selected")).toBe("true");
  });

  it("Enterで選択できる", () => {
    const { input, onChange } = setup();
    type(input, "おお");
    fireEvent.keyDown(input, { key: "ArrowDown" }); // 2件目へ
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("大手町");
  });

  it("キーボードだけで最初の候補を選べる", () => {
    const { input, onChange } = setup();
    type(input, "しんば");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("新橋");
  });

  it("Escapeで候補を閉じ、選択を変えない", () => {
    const { input, onChange } = setup();
    type(input, "おお");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(listbox()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Escape後は選択中の駅名に戻る", () => {
    const { input } = setup();
    type(input, "おお");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("新宿");
  });
});

describe("マウス操作", () => {
  it("候補を押して選択できる", () => {
    const { input, onChange } = setup();
    type(input, "おお");
    fireEvent.mouseDown(within(listbox()).getAllByRole("option")[0]);
    expect(onChange).toHaveBeenCalledWith("大島");
  });

  it("選択後は候補を閉じる", () => {
    const { input } = setup();
    type(input, "おお");
    fireEvent.mouseDown(within(listbox()).getAllByRole("option")[0]);
    expect(listbox()).toBeNull();
  });
});

describe("スクリーンリーダー対応", () => {
  it("combobox として開閉状態を伝える", () => {
    const { input } = setup();
    expect(input.getAttribute("aria-expanded")).toBe("false");
    type(input, "おお");
    expect(input.getAttribute("aria-expanded")).toBe("true");
  });

  it("選択中の候補を aria-activedescendant で指す", () => {
    const { input } = setup();
    type(input, "おお");
    const id = input.getAttribute("aria-activedescendant");
    expect(id).toBeTruthy();
    expect(document.getElementById(id).getAttribute("role")).toBe("option");
  });

  it("候補一覧を aria-controls で結び付ける", () => {
    const { input } = setup();
    type(input, "おお");
    expect(input.getAttribute("aria-controls")).toBe(listbox().id);
  });

  it("候補の件数を読み上げる", () => {
    const { container, input } = setup();
    type(input, "おお");
    expect(container.querySelector('[role="status"]').textContent).toContain("2件の候補");
  });

  it("該当が無いことを読み上げる", () => {
    const { container, input } = setup();
    type(input, "ぜったいにない");
    expect(container.querySelector('[role="status"]').textContent).toBe("該当する駅がありません");
  });

  it("上限を超えたら表示件数も伝える", () => {
    const { container, input } = setup({ limit: 1 });
    type(input, "おお");
    expect(container.querySelector('[role="status"]').textContent).toContain("1件を表示");
  });
});
