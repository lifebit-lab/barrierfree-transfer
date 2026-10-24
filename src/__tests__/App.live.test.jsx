/** @vitest-environment jsdom */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
// 駅間の乗換は補助画面に移した（指示書4.2）。中身の期待はそのまま
import App from "../screens/TransferScreen";

afterEach(cleanup);

/* 層C（運行情報・EV点検）が取れないことは、層A（経路）の表示を止める理由にならない。
   失敗・部分失敗・オフラインのそれぞれで経路が残ることを押さえる。 */

const ROUTE_MARK = "新橋駅 入場"; // 層Aが出ていることの目印

/** /api/live と /api/confidence を出し分けるfetchの差し替え */
const mockFetch = (liveHandler) => {
  globalThis.fetch = vi.fn((url) => {
    const u = String(url);
    if (u.startsWith("/api/live")) return liveHandler();
    if (u.startsWith("/api/confidence"))
      return Promise.resolve({ ok: true, json: async () => ({ aggs: {}, partial: false }) });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
};
const liveOk = (body) => () => Promise.resolve({ ok: true, json: async () => body });

const baseLive = {
  trains: [], evOutages: [], date: "2026/10/15", partial: false, missing: [],
  fetchedAt: "2026-10-15T13:00:00.000Z",
};
const normal = (lineId) => ({ lineId, text: "現在、１５分以上の遅延はありません。", updatedAt: "2026-10-15T22:31:00+09:00" });

beforeEach(() => {
  sessionStorage.clear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});

describe("運行情報の表示", () => {
  it("平常なら平常と出す", async () => {
    mockFetch(liveOk({ ...baseLive, trains: [normal("A"), normal("E")] }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("運行：平常"));
  });

  it("乱れていれば路線名と文言を出す", async () => {
    mockFetch(liveOk({
      ...baseLive,
      trains: [{ lineId: "A", text: "人身事故の影響で運転を見合わせています", updatedAt: "x" }],
    }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("運転を見合わせています"));
    expect(container.textContent).toContain("都営浅草線");
  });

  it("平常な路線の文言を並べない（判断に使えないため）", async () => {
    mockFetch(liveOk({ ...baseLive, trains: [normal("A"), normal("E")] }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("運行：平常"));
    expect(container.textContent).not.toContain("１５分以上の遅延はありません");
  });

  it("経路に関係ない路線の運行情報は出さない", async () => {
    // 新橋→六本木は浅草線と大江戸線。三田線の乱れは関係ない
    mockFetch(liveOk({
      ...baseLive,
      trains: [normal("A"), normal("E"), { lineId: "I", text: "遅延しています", updatedAt: "x" }],
    }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("運行：平常"));
    expect(container.textContent).not.toContain("都営三田線");
  });
});

describe("EV点検の表示", () => {
  const outage = (station, place) => ({
    station, lineId: "E", evId: `${station}_1`, floors: "B1F～B2F",
    place, date: "2026/10/15", from: "10:00", to: "16:00", stepFreeRoute: true,
  });

  it("経路上の駅のEV点検を名指しする", async () => {
    mockFetch(liveOk({ ...baseLive, trains: [normal("A")], evOutages: [outage("大門", "改札口～ホーム")] }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("本日エレベーター点検"));
    expect(container.textContent).toContain("大門");
  });

  it("経路に無い駅の点検は出さない", async () => {
    mockFetch(liveOk({ ...baseLive, trains: [normal("A")], evOutages: [outage("西馬込", "改札口～ホーム")] }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("運行：平常"));
    expect(container.textContent).not.toContain("本日エレベーター点検");
  });
});

describe("層Cが取れないとき層Aを維持する", () => {
  it("取得が失敗しても経路は表示される", async () => {
    mockFetch(() => Promise.reject(new Error("ネットワーク断")));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("取得できませんでした"));
    expect(container.textContent).toContain(ROUTE_MARK);
  });

  it("HTTPエラーでも経路は表示される", async () => {
    mockFetch(() => Promise.resolve({ ok: false, status: 503, json: async () => ({}) }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("取得できませんでした"));
    expect(container.textContent).toContain(ROUTE_MARK);
  });

  it("部分失敗では取れなかったものを明示する", async () => {
    mockFetch(liveOk({ ...baseLive, trains: [normal("A")], partial: true, missing: ["evOutages"] }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("一部の情報を取得できませんでした"));
    expect(container.textContent).toContain("evOutages");
    expect(container.textContent).toContain(ROUTE_MARK);
  });

  it("運行情報が空なら取得できていないと明示する（平常と誤認させない）", async () => {
    mockFetch(liveOk({ ...baseLive, trains: [] }));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("運行情報は取得できていません"));
    expect(container.textContent).not.toContain("運行：平常");
  });
});

describe("オフライン", () => {
  it("取得せず、保存済みデータで動いていることを示す", async () => {
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    mockFetch(liveOk(baseLive));
    const { container } = render(<App />);
    await waitFor(() => expect(container.textContent).toContain("オフライン"));
    expect(container.textContent).toContain(ROUTE_MARK);
    // オフラインでは層Cを叩かない
    const calls = globalThis.fetch.mock.calls.map((c) => String(c[0]));
    expect(calls.filter((u) => u.startsWith("/api/live"))).toEqual([]);
  });
});
