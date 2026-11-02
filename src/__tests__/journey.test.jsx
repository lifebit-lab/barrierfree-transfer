/** @vitest-environment jsdom */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import App from "../App";
import JourneyScreen from "../screens/JourneyScreen";
import HomeScreen from "../screens/HomeScreen";
import { emptyGraph } from "../lib/model/types";
import prodGraph from "../data/station-graph.json";

afterEach(() => { cleanup(); location.hash = ""; });
beforeEach(() => {
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({ evOutages: [], missing: [] }) }));
});

/* 地上から地上までの行程の画面。指示書5.4・7.3・10 に沿って、
   号車・乗換・停止の「分からない」を、分からないと言うことを固定する。 */

/* 架空の「検証線」（甲－乙－丙）。journeyPlan.test.js と同じ形で、画面に必要な分だけ作る。
   乙には号車の違うEVが2基ある（1号車付近→出口X1、3号車付近→出口X2）。
   甲（終点）は3号車付近のEVで出口X1へ出られる。 */
function mini() {
  const g = emptyGraph();
  const S = ["s"];
  g.sources.push({ id: "s", title: "検証用資料", publisher: "検証局", url: null, publishedAt: null, effectiveDate: "2026-06-01", checkedAt: "2026-10-27", reuseStatus: "permission_confirmed" });
  g.lines.push({ id: "metro:T", name: "検証線", operator: "検証鉄道", color: "#112233", sourceIds: S });
  const node = (st, id, kind, name, x = {}) => g.nodes.push({ id, stationId: st, kind, name, confidence: "official_documented", sourceIds: S, ...x });
  const seg = (st, id, a, b, x = {}) => g.segments.push({ id, stationId: st, fromNodeId: a, toNodeId: b, bidirectional: true, mode: "elevator", stepFreeStatus: "confirmed", confidence: "official_documented", sourceIds: S, ...x });
  const station = (name, no, plats) => {
    const id = `metro:${name}`;
    g.stations.push({ id, name, nameKana: name, operator: "検証鉄道", lineIds: ["metro:T"], codes: [`T0${no}`], sourceIds: S });
    for (const [n, dirs] of plats) {
      g.platforms.push({ id: `${name}:p${n}`, stationId: id, lineId: "metro:T", directions: dirs, sourceIds: S });
      node(id, `${name}:n${n}`, "platform", `${n}番線ホーム`, { platformId: `${name}:p${n}` });
    }
    return id;
  };
  const ev = (st, key, stops, car = null, extId = null) => {
    node(st, key, "elevator", `EV ${key}`, { externalId: extId });
    stops.forEach((s, i) => seg(st, `${key}:${i}`, key, s));
    if (car == null) return;
    for (const stop of stops.filter((x) => x.includes(":n"))) {
      const platformId = stop.replace(":n", ":p");
      g.platforms.find((x) => x.id === platformId).directions.forEach((direction, k) => g.boardingPositions.push({
        id: `${key}:bp:${stop}:${k}`, platformId, direction, targetNodeId: key, carNumberFromFront: car, positionHint: null,
        directionAssumption: { carOneEnd: "甲方面" }, formationAssumption: { cars: 4 }, confidence: "official_documented", sourceIds: S,
      }));
    }
  };
  const gate = (st, id) => node(st, id, "gate", id);
  const exit = (st, id) => node(st, id, "exit", `${id}出入口`);

  const 甲 = station("甲", 1, [[0, ["丙方面"]]]);
  gate(甲, "甲g1"); exit(甲, "甲x1");
  ev(甲, "甲ev1", ["甲:n0", "甲g1"], 3);
  ev(甲, "甲ev2", ["甲g1", "甲x1"]);
  const 乙 = station("乙", 2, [[1, ["甲方面"]], [2, ["丙方面"]]]);
  gate(乙, "乙g1"); gate(乙, "乙g2"); exit(乙, "乙x1"); exit(乙, "乙x2");
  ev(乙, "乙ev1", ["乙:n1", "乙:n2", "乙g1"], 1, "T-1");
  ev(乙, "乙ev2", ["乙:n1", "乙:n2", "乙g2"], 3, "T-2");
  ev(乙, "乙ev3", ["乙g1", "乙x1"], null, "T-3");
  ev(乙, "乙ev4", ["乙g2", "乙x2"], null, "T-4");
  return g;
}

const ready = { state: "ready", evOutages: [], missing: [], fetchedAt: "2026-10-27T01:00:00Z" };
const g = mini();
const view = (from, to, { graph = g, profile = "wheel", live = ready } = {}) =>
  render(<JourneyScreen graph={graph} fromId={from} toId={to} profile={profile} live={live} />);
const body = () => document.body.textContent;

describe("行程の見出しと流れ", () => {
  it("出発駅と到着駅、地上から地上までであることを出す", () => {
    view("metro:乙", "metro:甲");
    expect(document.querySelector("h1").textContent).toBe("乙から甲まで");
    expect(body()).toContain("地上から地上まで");
  });

  it("地上→ホーム、乗る号車、ホーム→地上を、この順に出す", () => {
    view("metro:乙", "metro:甲");
    const t = body();
    const order = ["乙駅：地上からホームへ", "乗る号車", "甲駅：ホームから地上へ"].map((s) => t.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("乗車区間に路線・方面・駅数を出し、所要時間は資料に無ければ出さない", () => {
    view("metro:乙", "metro:甲");
    expect(body()).toContain("検証線");
    expect(body()).toContain("甲方面・1駅");
    expect(body()).not.toMatch(/約\d+分/);
  });
});

describe("乗る号車（指示書9.3）", () => {
  it("号車と、その理由（降りる駅のEV・1号車の向き・編成両数）を出す", () => {
    view("metro:乙", "metro:甲");
    expect(body()).toContain("3号車付近");
    expect(body()).toContain("甲駅で、3号車付近のエレベーターから地上へ出られます");
    expect(body()).toContain("1号車は甲方面の端（4両編成の場合）");
  });

  it("出発駅でも同じ号車のエレベーターから入るなら、歩かなくてよいと言う", () => {
    view("metro:乙", "metro:甲");
    expect(body()).toContain("ホームを歩く必要はありません");
  });

  it("号車の確度を状態名で出す（色だけで伝えない）", () => {
    view("metro:乙", "metro:甲");
    expect(body()).toContain("公式資料に記載");
  });

  it("号車の根拠が無ければ「号車位置は未確認」と言い、番号を作らない", () => {
    view("toei:馬込", "toei:浅草橋", { graph: prodGraph });
    expect(body()).toContain("号車位置は未確認");
    expect(body()).not.toMatch(/\d号車付近/);
  });

  it("出発駅のEVの号車が違えば、ホームを歩くことを知らせる", () => {
    // 3号車付近のEV（乙ev2）が止まる日。1号車付近のEVから入るので、2号車分歩く
    const stopped = { ...ready, evOutages: [{ evId: "T-2", from: "10:00", to: "16:00" }] };
    view("metro:乙", "metro:甲", { live: stopped });
    expect(body()).toContain("出発駅のエレベーターは1号車付近で、3号車付近まではホームを歩きます");
  });
});

describe("停止中のエレベーター（指示書10）", () => {
  it("止まるEVを避けた経路に切り替える（出発駅の入り方が変わる）", () => {
    const before = view("metro:乙", "metro:甲");
    const a = before.container.textContent;
    cleanup();
    const stopped = { ...ready, evOutages: [{ evId: "T-2", from: "10:00", to: "16:00" }] };
    const after = view("metro:乙", "metro:甲", { live: stopped });
    expect(after.container.textContent).not.toBe(a);
  });

  it("入る経路が無くなったら、無いと言う（代替できるとは言わない）", () => {
    const stopped = { ...ready, evOutages: [{ evId: "T-1" }, { evId: "T-2" }] };
    view("metro:乙", "metro:甲", { live: stopped });
    expect(body()).toContain("地上から乗るホームまでの連続した経路を確認できていません");
  });

  it("停止情報の取得元が無い駅では、取得できないと言う", () => {
    view("metro:甲", "metro:乙");
    expect(body()).toContain("このアプリでは取得できません");
  });

  it("取得に失敗したときは、停止が無いとは言わない", () => {
    view("toei:馬込", "toei:浅草橋", { graph: prodGraph, live: { state: "error" } });
    expect(body()).toContain("最新の停止情報は確認できません");
    expect(body()).not.toContain("本日の点検予定は見つかりませんでした");
  });
});

describe("乗換（都営・本番データ）", () => {
  it("乗換駅を示し、全体を確認済みとは言わない", () => {
    view("toei:馬込", "toei:本郷三丁目", { graph: prodGraph });
    expect(body()).toContain("大門駅で乗換");
    expect(body()).toContain("全体を確認済みとは言えません");
    expect(body()).toContain("乗換駅の構内の順路は、まだ載せていません");
  });

  it("所要時間は、資料のある都営では出す", () => {
    view("toei:馬込", "toei:浅草橋", { graph: prodGraph });
    expect(body()).toMatch(/約\d+分/);
  });
});

describe("案内できないとき", () => {
  it.each([
    ["metro:甲", "metro:甲", "出発駅と到着駅が同じです"],
    ["toei:馬込", "metro:甲", "駅どうしのつながりのデータが無いため案内できません"],
  ])("%s → %s は理由を言う", (from, to, msg) => {
    const graph = mini();
    graph.stations.push({ id: "toei:馬込", name: "馬込", nameKana: "まごめ", operator: "都", lineIds: ["metro:T"], codes: ["T9"], sourceIds: ["s"] });
    view(from, to, { graph });
    expect(body()).toContain(msg);
    expect(body()).toContain("不確かな案内はしません");
  });

  it("存在しない駅は「見つかりませんでした」", () => {
    view("metro:無", "metro:甲");
    expect(body()).toContain("見つかりませんでした");
  });

  it("到着駅で地上までの経路が無ければ、無いと言い、駅に電話で確かめられる", () => {
    const noExit = structuredClone(prodGraph);
    noExit.exitRoutes = noExit.exitRoutes.filter((r) => r.stationId !== "toei:浅草橋");
    noExit.segments = noExit.segments.filter((s) => s.stationId !== "toei:浅草橋");
    view("toei:馬込", "toei:浅草橋", { graph: noExit });
    expect(body()).toContain("ホームから地上までの連続した経路を確認できていません");
  });
});

describe("対象（車椅子・ベビーカー・ゆっくり歩行）", () => {
  it("3つの対象を切り替えられ、今の対象を押下状態で示す", () => {
    view("metro:乙", "metro:甲", { profile: "baby" });
    expect(screen.getByRole("button", { name: "ベビーカー" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "車椅子" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("切り替えると、URL（共有できる）に対象が入る", () => {
    view("metro:乙", "metro:甲");
    fireEvent.click(screen.getByRole("button", { name: "ベビーカー" }));
    expect(location.hash).toBe(`#/go/${encodeURIComponent("metro:乙")}/${encodeURIComponent("metro:甲")}?p=baby`);
  });
});

describe("ほかの出口", () => {
  it("出口が複数あれば、号車つきで選べる", () => {
    view("metro:甲", "metro:乙");
    const buttons = screen.getAllByRole("button", { pressed: true }).concat(screen.getAllByRole("button", { pressed: false }));
    const exitButtons = buttons.filter((b) => /号車/.test(b.textContent));
    expect(exitButtons.length).toBeGreaterThanOrEqual(2);
  });

  it("選ぶと、その出口の行程に切り替わる", () => {
    view("metro:甲", "metro:乙");
    const other = screen.getAllByRole("button", { pressed: false }).find((b) => /号車/.test(b.textContent));
    const before = body();
    fireEvent.click(other);
    expect(body()).not.toBe(before);
  });
});

describe("誤情報の報告・出典", () => {
  it("報告の種別を7つとも選べる", () => {
    view("metro:乙", "metro:甲");
    fireEvent.click(screen.getByRole("button", { name: "案内の誤りを報告する" }));
    for (const k of ["号車位置が違う", "エレベーターの位置が違う", "出口の情報が違う", "設備が止まっている", "経路が通れない", "情報が古い", "その他"])
      expect(screen.getByLabelText(k)).toBeTruthy();
  });

  it("出典と基準の月を出す", () => {
    view("metro:乙", "metro:甲");
    expect(body()).toContain("検証局「検証用資料」（2026年6月1日時点）");
  });

  it("許諾待ちの出典には「開発用・許諾確認中」と出す", () => {
    const graph = mini();
    graph.sources[0].reuseStatus = "permission_pending";
    view("metro:乙", "metro:甲", { graph });
    expect(body()).toContain("（開発用・許諾確認中）");
  });

  it("許諾済みの出典には出さない", () => {
    view("metro:乙", "metro:甲");
    expect(body()).not.toContain("開発用・許諾確認中");
  });
});

describe("トップ：出発駅と到着駅", () => {
  const home = (graph = prodGraph) => render(<HomeScreen graph={graph} />);
  const pick = (label, value) => {
    const input = screen.getByLabelText(label);
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: "Enter" });
  };

  it("2駅を選ぶまで「行程を見る」を押せない", () => {
    home();
    expect(screen.getByRole("button", { name: "行程を見る" }).disabled).toBe(true);
    pick("出発駅", "まごめ");
    expect(screen.getByRole("button", { name: "行程を見る" }).disabled).toBe(true);
    pick("到着駅", "あさくさばし");
    expect(screen.getByRole("button", { name: "行程を見る" }).disabled).toBe(false);
  });

  it("同じ駅を選ぶと、同じだと言って押せない", () => {
    home();
    pick("出発駅", "まごめ");
    pick("到着駅", "まごめ");
    expect(screen.getByRole("alert").textContent).toContain("同じです");
    expect(screen.getByRole("button", { name: "行程を見る" }).disabled).toBe(true);
  });

  it("押すと、URL（共有できる）が行程の画面になる", () => {
    home();
    pick("出発駅", "まごめ");
    pick("到着駅", "あさくさばし");
    fireEvent.click(screen.getByRole("button", { name: "行程を見る" }));
    expect(location.hash).toBe(`#/go/${encodeURIComponent("toei:馬込")}/${encodeURIComponent("toei:浅草橋")}`);
  });

  it("候補に路線名が出る（同じ名前の駅を見分けられる）", () => {
    home();
    fireEvent.change(screen.getByLabelText("出発駅"), { target: { value: "だいもん" } });
    expect(screen.getByRole("listbox").textContent).toContain("都営浅草線・都営大江戸線");
  });

  it("1つの駅だけを調べる入力も残っている", () => {
    home();
    expect(screen.getByLabelText("駅名")).toBeTruthy();
  });
});

describe("画面の切り替え（URL）", () => {
  it("URLで行程を直接開ける", () => {
    location.hash = `#/go/${encodeURIComponent("toei:馬込")}/${encodeURIComponent("toei:浅草橋")}`;
    render(<App />);
    expect(document.querySelector("h1").textContent).toBe("馬込から浅草橋まで");
  });

  it("対象つきのURLで、その対象が選ばれている", async () => {
    location.hash = `#/go/${encodeURIComponent("toei:馬込")}/${encodeURIComponent("toei:浅草橋")}?p=slow`;
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "ゆっくり歩行" }).getAttribute("aria-pressed")).toBe("true"));
  });
});

describe("ほかの出口：名前だけでは区別できない出口", () => {
  /* 乙の改札に、番号の無い「エレベーター専用口」が2つある（別の改札から出る）。
     選ぶとき、名前が同じに見えるので、どの改札から出る出口かを添える。 */
  const twoSpecial = () => {
    const h = mini();
    h.nodes.push(
      { id: "甲xs1", stationId: "metro:甲", kind: "exit", name: "エレベーター専用口", confidence: "official_documented", sourceIds: ["s"] },
      { id: "甲xs2", stationId: "metro:甲", kind: "exit", name: "エレベーター専用口", confidence: "official_documented", sourceIds: ["s"] },
      { id: "甲g2", stationId: "metro:甲", kind: "gate", name: "別の改札", confidence: "official_documented", sourceIds: ["s"] },
    );
    const seg = (id, a, b) => h.segments.push({ id, stationId: "metro:甲", fromNodeId: a, toNodeId: b, bidirectional: true, mode: "elevator", stepFreeStatus: "confirmed", confidence: "official_documented", sourceIds: ["s"] });
    h.nodes.push({ id: "甲evS1", stationId: "metro:甲", kind: "elevator", name: "EV S1", externalId: null, confidence: "official_documented", sourceIds: ["s"] });
    h.nodes.push({ id: "甲evS2", stationId: "metro:甲", kind: "elevator", name: "EV S2", externalId: null, confidence: "official_documented", sourceIds: ["s"] });
    seg("甲evS1:0", "甲evS1", "甲g1"); seg("甲evS1:1", "甲evS1", "甲xs1");
    seg("甲evS2:0", "甲evS2", "甲:n0"); seg("甲evS2:1", "甲evS2", "甲g2"); seg("甲evS2:2", "甲evS2", "甲xs2");
    return h;
  };

  it("同じ名前の出口には、どの改札から出るかを添える", () => {
    view("metro:乙", "metro:甲", { graph: twoSpecial() });
    const labels = screen.getAllByRole("button", { pressed: true }).concat(screen.getAllByRole("button", { pressed: false }))
      .map((b) => b.textContent).filter((t) => t.includes("エレベーター専用口"));
    expect(labels).toHaveLength(2);
    expect(new Set(labels).size).toBe(2);
    expect(labels.some((t) => t.includes("甲g1"))).toBe(true);
  });

  it("名前だけで区別できる出口には添えない（くどくしない）", () => {
    // 甲→乙 の出口は「乙x1出入口」「乙x2出入口」と名前が違う（出口が複数ある行程）。改札名（○○から）は添えない
    view("metro:甲", "metro:乙");
    const buttons = screen.getAllByRole("button", { pressed: true }).concat(screen.getAllByRole("button", { pressed: false }));
    // 出口の札は、読み上げ用の「出口 」＋番号の形（例「出口 乙x2」）
    const exitButtons = buttons.filter((b) => /^出口 /.test(b.textContent));
    expect(exitButtons.length).toBeGreaterThanOrEqual(2);
    for (const b of exitButtons) expect(b.textContent).not.toMatch(/から/);
  });
});
