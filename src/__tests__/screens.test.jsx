/** @vitest-environment jsdom */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../App";
import StationScreen from "../screens/StationScreen";
import ExitScreen from "../screens/ExitScreen";
import CarScreen from "../screens/CarScreen";
import HomeScreen from "../screens/HomeScreen";
import graph from "../data/station-graph.json";

afterEach(() => { cleanup(); location.hash = ""; });
beforeEach(() => {
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({ evOutages: [], missing: [] }) }));
});

/* 駅構内案内の画面。指示書5.4（情報不足時の文言）・7.3（表示ルール）・10（停止情報）を固定する。 */

const ready = { state: "ready", evOutages: [], missing: [], fetchedAt: "2026-10-25T01:00:00Z" };
const platformRoute = graph.exitRoutes.find((r) => r.stationId === "toei:馬込" && r.fromNodeId.endsWith(":ホーム"));
const gateRoute = graph.exitRoutes.find((r) => r.stationId === "toei:馬込" && r.fromNodeId.includes("改札"));
const noRoute = graph.stations.find((s) => !graph.exitRoutes.some((r) => r.stationId === s.id));
const text = (el) => render(el).container.textContent;

describe("トップ", () => {
  it("アプリ名と説明、対応範囲を出す", () => {
    const t = text(<HomeScreen graph={graph} />);
    expect(t).toContain("駅のバリアフリー案内");
    expect(t).toContain("乗る位置から、地上の出口まで。");
    expect(t).toContain(`都営地下鉄 ${graph.stations.length}駅`);
    expect(t).toContain("東京メトロの駅は、資料の掲載許諾を確認中");
  });

  it("駅名を選ぶと駅の画面へ移る", async () => {
    render(<App />);
    const input = screen.getByLabelText("駅名");
    fireEvent.change(input, { target: { value: "まごめ" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(document.querySelector("h1").textContent).toContain("馬込"));
  });
});

describe("駅詳細", () => {
  it("駅ナンバリングと路線を出す", () => {
    const t = text(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />);
    expect(t).toContain("浅草線");
    expect(t).toContain("A-02");
  });

  it("出口を出口の札で並べ、経路の確度を状態名で出す", () => {
    const { container } = render(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />);
    expect(container.textContent).toContain("A3");
    expect(container.textContent).toContain("推定情報");
    expect(container.textContent).toContain("公式資料に記載");
    expect(container.querySelector(`a[href="#/s/${encodeURIComponent("toei:馬込")}/exit/${encodeURIComponent(platformRoute.id)}"]`)).toBeTruthy();
  });

  it("経路の無い駅では「確認できていません」と出し、出口を作らない", () => {
    const t = text(<StationScreen graph={graph} stationId={noRoute.id} live={ready} />);
    expect(t).toContain("出口までの連続した経路を確認できていません");
    expect(t).not.toMatch(/出口 [A-Z]?\d/);
  });

  it("号車は根拠が無いので「号車位置は未確認」と出す", () => {
    expect(text(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />)).toContain("号車位置は未確認");
  });

  it("階段昇降機の駅を段差なしと言わない", () => {
    const t = text(<StationScreen graph={graph} stationId="toei:泉岳寺" live={ready} />);
    expect(t).toContain("駅係員の対応が必要な設備");
    expect(t).not.toContain("エレベーターで移動できる経路があります");
  });

  it("存在しない駅は推測せず「見つかりませんでした」", () => {
    expect(text(<StationScreen graph={graph} stationId="toei:存在しない駅" live={ready} />)).toContain("見つかりませんでした");
  });
});

describe("停止情報（指示書10）", () => {
  const ev = graph.nodes.find((n) => n.stationId === "toei:馬込" && n.kind === "elevator");
  const outage = { station: "馬込", evId: ev.externalId, from: "10:00", to: "16:00", place: "x" };

  it("取れなければ「確認できません」と出し、停止なしと見なさない", () => {
    const t = text(<StationScreen graph={graph} stationId="toei:馬込" live={{ state: "error" }} />);
    expect(t).toContain("最新の停止情報は確認できません");
    expect(t).not.toContain("見つかりませんでした（");
  });

  it("オフラインでは保存済みの情報だと断る", () => {
    expect(text(<StationScreen graph={graph} stationId="toei:馬込" live={{ state: "offline" }} />))
      .toContain("最新の停止情報は未確認です");
  });

  it("停止が無くても「稼働中」とは言わず、点検予定に無い停止は分からないと断る", () => {
    const t = text(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />);
    expect(t).not.toContain("稼働中");
    expect(t).toContain("点検予定に無い故障などの停止は含まれません");
  });

  it("経路上のEVが止まる日は、経路の画面で警告し時間帯を出す", () => {
    // 前提：止めるEVがこの経路を通っていること
    expect(platformRoute.segmentIds.map((id) => graph.segments.find((s) => s.id === id).fromNodeId)).toContain(ev.id);
    render(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={{ ...ready, evOutages: [outage] }} />);
    expect(screen.getByRole("alert").textContent).toContain("本日、点検で止まります");
    expect(document.body.textContent).toContain("10:00〜16:00");
  });

  it("止まらない別の経路が無ければ、代替できるとは言わない", () => {
    render(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={{ ...ready, evOutages: [outage] }} />);
    expect(screen.getByRole("alert").textContent).toContain("ほかに段差なく出られる経路は確認できていません");
  });
});

describe("出口案内", () => {
  it("ホームから地上までを順に出す", () => {
    const t = text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={ready} />);
    expect(t.indexOf("ホーム")).toBeLessThan(t.indexOf("改札口"));
    expect(t.indexOf("改札口")).toBeLessThan(t.indexOf("A3出入口（地上）"));
    expect(t).toContain("エレベーターで移動");
  });

  it("エレベーターの階は進む向きに出す（ホームから上がるなら下の階が先）", () => {
    const t = text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={ready} />);
    expect(t).toContain("B2F→B1F");
    expect(t).toContain("B1F→1F");
  });

  it("推定の経路は、なぜ推定なのかを案内のすぐ近くに出す", () => {
    const t = text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={ready} />);
    expect(t).toContain("推定情報");
    expect(t).toContain("同じ場所かどうかは資料に書かれていない");
  });

  it("公式資料に記載の経路は、今も使えるとは限らないと断る", () => {
    const t = text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={gateRoute.id} live={ready} />);
    expect(t).toContain("公式資料に記載");
    expect(t).toContain("現在も利用できるとは限りません");
  });

  it("出典と基準の月を出す", () => {
    expect(text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={gateRoute.id} live={ready} />))
      .toMatch(/エレベーター点検・工事日程データ.*\d{4}年\d+月時点/);
  });

  it("存在しない経路は「見つかりませんでした」", () => {
    expect(text(<ExitScreen graph={graph} stationId="toei:馬込" routeId="x" live={ready} />)).toContain("見つかりませんでした");
  });
});

describe("号車案内（指示書9.3）", () => {
  it("方面ごとに「号車位置は未確認」と出し、号車番号を作らない", () => {
    const t = text(<CarScreen graph={graph} stationId="toei:馬込" platformId="toei:馬込:A:platform" />);
    expect(t).toContain("西馬込方面に乗る");
    expect(t).toContain("中延方面に乗る");
    expect(t).toContain("号車位置は未確認");
    expect(t).not.toMatch(/\d+号車/);
  });

  it("号車があっても、向きと編成の前提を一緒に出す", () => {
    const g = structuredClone(graph);
    const ev = g.nodes.find((n) => n.stationId === "toei:馬込" && n.kind === "elevator");
    g.boardingPositions.push({
      id: "b1", platformId: "toei:馬込:A:platform", direction: "中延方面", targetNodeId: ev.id,
      carNumberFromFront: 3, positionHint: null, directionAssumption: { carOneEnd: "西馬込方面" },
      formationAssumption: { cars: 8 }, confidence: "official_documented", sourceIds: ["tokyo-toei-ev-inspection"],
    });
    const t = text(<CarScreen graph={g} stationId="toei:馬込" platformId="toei:馬込:A:platform" />);
    expect(t).toContain("3号車付近（西馬込方面側が1号車・8両編成の場合）");
  });
});

describe("画面の切り替え", () => {
  it("URLで駅の画面を直接開ける（共有・戻る操作のため）", async () => {
    location.hash = `#/s/${encodeURIComponent("toei:馬込")}`;
    render(<App />);
    expect(document.querySelector("h1").textContent).toContain("馬込");
  });

  it("画面が変わると見出しにフォーカスが移る", async () => {
    location.hash = `#/s/${encodeURIComponent("toei:馬込")}`;
    render(<App />);
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
  });

  it("乗換の画面は補助として残る", () => {
    location.hash = "#/transfer";
    render(<App />);
    expect(document.querySelector("h1").textContent).toContain("乗換を調べる（都営内のみ）");
  });
});
