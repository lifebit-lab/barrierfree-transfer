/** @vitest-environment jsdom */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import JourneyScreen from "../screens/JourneyScreen";
import { mergeGraphs } from "../lib/model/gate";
import prod from "../data/station-graph.json";

/* 行程画面の、駅数が同じ路線の切り替え。東京メトロの開発用データ（Git に入れていない）が無い環境では飛ばす */
// jsdom の環境では URL が jsdom のものになり、ファイルのパスを正しく求められないので、フォルダから組み立てる
const path = join(import.meta.dirname, "../data/station-graph.pending.json");
const has = existsSync(path);
const graph = has ? mergeGraphs(prod, JSON.parse(readFileSync(path, "utf8"))) : null;
const live = { state: "ready", evOutages: [], fetchedAt: "2026-10-25T01:00:00Z" };

afterEach(cleanup);

describe.runIf(has)("行程画面：乗る路線の切り替え", () => {
  it("駅数が同じ路線があれば切り替えを出し、選んだ路線で案内する", () => {
    render(<JourneyScreen graph={graph} fromId="metro:和光市" toId="metro:池袋" profile="baby" live={live} />);
    const f = screen.getByRole("button", { name: "東京メトロ副都心線" });
    const y = screen.getByRole("button", { name: "東京メトロ有楽町線" });
    expect(f.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByText("8両編成なら6号車付近").length).toBeGreaterThan(0);
    fireEvent.click(y);
    expect(y.getAttribute("aria-pressed")).toBe("true");
    expect(f.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("8両編成なら6号車付近")).toBeNull();
  });

  it("推定でつないだ区間には根拠を出し、ほかの出口の一覧では推定の出口に印を付ける（東西線の大手町）", () => {
    render(<JourneyScreen graph={graph} fromId="metro:竹橋" toId="metro:大手町" profile="baby" live={live} />);
    const exitButton = (name) => screen.getAllByRole("button").find((b) => b.textContent.includes(name));
    expect(exitButton("永楽ビル").textContent).toContain("推定");
    expect(exitButton("オアゾビル").textContent).not.toContain("推定");
    // 最初の案内（中央改札・B2c）は公式資料どおりなので、根拠は出ない
    expect(screen.queryByText(/西改札\(丸の内仲通り\)」が書き分けられていて/)).toBeNull();
    expect(screen.queryByText(/段差なく通れるか資料で確かめられていない区間/)).toBeNull();
    fireEvent.click(exitButton("永楽ビル"));
    expect(screen.getByText(/西改札\(丸の内仲通り\)」が書き分けられていて/).textContent).toContain("現地で確かめてください");
    // 確かさの欄の「次の点が未確認です」の下に、何が未確認かを出す
    expect(screen.getByText(/段差なく通れるか資料で確かめられていない区間/)).toBeTruthy();
  });

  it("ほかの出口の「推定」の印は、到着駅の出口までの確かさで決める（出発駅だけが推定なら付けない）", () => {
    // 新大塚は推定でつないだ駅。後楽園のB1出入口へは公式資料どおり、6出入口へは推定でつないだ道
    render(<JourneyScreen graph={graph} fromId="metro:新大塚" toId="metro:後楽園" profile="baby" live={live} />);
    const buttons = screen.getAllByRole("button").filter((b) => /出入口|号車/.test(b.textContent) && b.getAttribute("aria-pressed") !== null);
    const marked = buttons.filter((b) => b.textContent.includes("推定")).map((b) => b.textContent);
    expect(marked.some((t) => t.includes("6"))).toBe(true);
    expect(marked.some((t) => t.includes("メトロ・エム後楽園"))).toBe(false);
  });

  it("路線が1つなら切り替えを出さない", () => {
    render(<JourneyScreen graph={graph} fromId="metro:北参道" toId="metro:明治神宮前" profile="baby" live={live} />);
    expect(screen.queryByText("乗る路線（同じ駅数で行けます）")).toBeNull();
  });
});
