/** @vitest-environment jsdom */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../App";
import StationScreen from "../screens/StationScreen";
import ExitScreen from "../screens/ExitScreen";
import CarScreen from "../screens/CarScreen";
import HomeScreen from "../screens/HomeScreen";
import graph from "../data/station-graph.json";
import sample from "../lib/__tests__/fixtures/station-graph.sample.json";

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

/* Phase 6：誤情報の報告・停止時の代替経路・報告による確度の格下げ */

describe("誤情報の報告（指示書12.1）", () => {
  it("種別を選んで送ると、対象・種別だけを送り、受付を伝える", async () => {
    render(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={ready} />);
    fireEvent.click(screen.getByRole("button", { name: "案内の誤りを報告する" }));
    fireEvent.click(screen.getByLabelText("出口の情報が違う"));
    fireEvent.click(screen.getByRole("button", { name: "送信する" }));
    await waitFor(() => expect(document.body.textContent).toContain("報告を受け付けました"));
    const [url, init] = globalThis.fetch.mock.calls.find(([u]) => u === "/api/report");
    expect(url).toBe("/api/report");
    expect(JSON.parse(init.body)).toEqual({ target: platformRoute.id, kind: "wrong_exit", note: null });
  });

  it("種別を選ぶまで送れない", () => {
    render(<CarScreen graph={graph} stationId="toei:馬込" platformId="toei:馬込:A:platform" />);
    fireEvent.click(screen.getByRole("button", { name: "案内の誤りを報告する" }));
    expect(screen.getByRole("button", { name: "送信する" }).disabled).toBe(true);
  });

  it("氏名・連絡先の入力欄を出さない", () => {
    const { container } = render(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />);
    fireEvent.click(screen.getByRole("button", { name: "案内の誤りを報告する" }));
    const form = container.querySelector("form");
    expect(form.querySelectorAll('input[type="text"],input[type="email"],input[type="tel"]')).toHaveLength(0);
    expect(form.textContent).toContain("名前や連絡先は書かないでください");
  });

  it("号車案内では号車の種別を選べる", () => {
    render(<CarScreen graph={graph} stationId="toei:馬込" platformId="toei:馬込:A:platform" />);
    fireEvent.click(screen.getByRole("button", { name: "案内の誤りを報告する" }));
    expect(screen.getByLabelText("号車位置が違う")).toBeTruthy();
  });

  it("送れなければ、送れなかったと伝える", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error("offline")));
    render(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />);
    fireEvent.click(screen.getByRole("button", { name: "案内の誤りを報告する" }));
    fireEvent.click(screen.getByLabelText("その他"));
    fireEvent.click(screen.getByRole("button", { name: "送信する" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("送れませんでした"));
  });
});

describe("停止時の代替経路（架空の検証駅）", () => {
  const g = structuredClone(sample);
  g.nodes.find((n) => n.id === "A-ev2").externalId = "EV-2";
  const stop = { ...ready, evOutages: [{ evId: "EV-2", from: "10:00", to: "16:00" }] };

  it("止まるEVを避けて出られる出口を示す", () => {
    render(<ExitScreen graph={g} stationId="A" routeId="A-r1" live={stop} />);
    const alert = screen.getByRole("alert").textContent;
    expect(alert).toContain("止まらないエレベーターで出られる出口");
    expect(alert).toContain("3出入口");
    expect(alert).not.toContain("1出入口");
  });

  it("登録済みでない経路は推定と断る", () => {
    render(<ExitScreen graph={g} stationId="A" routeId="A-r1" live={stop} />);
    expect(screen.getByRole("alert").textContent).toContain("（推定）");
  });
});

describe("報告による確度の格下げ", () => {
  it("誤りの報告が基準を超えた経路は「要確認」と出し、理由を添える", async () => {
    globalThis.fetch = vi.fn((u) => Promise.resolve({
      ok: true,
      json: async () => (String(u).startsWith("/api/confidence") ? { aggs: { [gateRoute.id]: { ok: 0, ng: 2 } } } : {}),
    }));
    render(<ExitScreen graph={graph} stationId="toei:馬込" routeId={gateRoute.id} live={ready} />);
    await waitFor(() => expect(document.body.textContent).toContain("要確認"));
    expect(document.body.textContent).toContain("現地と違うという報告が複数あります");
  });

  it("報告が取れなくても案内はそのまま出す", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error("x")));
    const t = text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={gateRoute.id} live={ready} />);
    expect(t).toContain("公式資料に記載");
  });
});

describe("地上からホームへ（指示書13.2）", () => {
  it("全区間が双方向なら、入るときは逆にたどれると言う", () => {
    expect(text(<ExitScreen graph={graph} stationId="toei:馬込" routeId={platformRoute.id} live={ready} />))
      .toContain("駅に入るときは、A3出入口からこの順路を逆にたどってください");
  });

  it("一方通行の区間があれば、入るときの経路は未確認と言う", () => {
    const g = structuredClone(graph);
    g.segments.find((s) => s.id === platformRoute.segmentIds[0]).bidirectional = false;
    expect(text(<ExitScreen graph={g} stationId="toei:馬込" routeId={platformRoute.id} live={ready} />))
      .toContain("駅に入るときの経路は未確認です");
  });
});

describe("停止情報の取得元が無い駅（東京メトロなど）", () => {
  it("停止が無いとは言わず、取得できないと言う", () => {
    const g = structuredClone(sample);
    const t = text(<StationScreen graph={g} stationId="A" live={ready} />);
    expect(t).toContain("このアプリでは取得できません");
    expect(t).not.toContain("本日の点検予定は見つかりませんでした");
  });

  it.each([["offline"], ["error"], ["loading"]])("通信の状態（%s）にかかわらず、都営の公式サイトへは案内しない", (state) => {
    const t = text(<StationScreen graph={structuredClone(sample)} stationId="A" live={{ state }} />);
    expect(t).toContain("このアプリでは取得できません");
    expect(t).not.toContain("都営地下鉄の公式サイト");
  });

  it("取得元がある駅（都営）は、これまでどおり点検予定の有無を言う", () => {
    expect(text(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />)).toContain("本日の点検予定は見つかりませんでした");
  });
});

describe("乗換駅の駅詳細（路線ごとに別の改札・ホーム）", () => {
  // 銀座線と丸ノ内線に挟まれた乗換駅。同じ名前の改札が路線ごとにある
  const transferGraph = () => {
    const g = structuredClone(sample);
    g.lines.push({ id: "L2", name: "東京メトロ別線", operator: "検証鉄道", color: "#445566", sourceIds: ["src-open"] });
    g.stations.find((s) => s.id === "A").lineIds = ["L1", "L2"];
    g.stations.find((s) => s.id === "A").codes = ["L101", "L201"];
    return g;
  };

  it("路線が複数の駅では、ホームの出口経路に路線名とホーム名を添える", () => {
    const t = text(<StationScreen graph={transferGraph()} stationId="A" live={ready} />);
    expect(t).toContain("検証線 ホームから");
  });

  it("路線が1つの駅（都営）では、これまでどおり「ホームから」", () => {
    const t = text(<StationScreen graph={graph} stationId="toei:馬込" live={ready} />);
    expect(t).toContain("ホームから");
    expect(t).not.toMatch(/浅草線 ホーム/);
  });
});
