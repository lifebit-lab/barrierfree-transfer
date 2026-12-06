/** @vitest-environment jsdom */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, screen, act } from "@testing-library/react";
import RideCard from "../RideCard";

afterEach(cleanup);
beforeEach(() => sessionStorage.clear());

const leg = {
  type: "ride", line: "東京メトロ銀座線", color: "#F39700", dir: "表参道方面",
  cars: 6, recommendedCar: 5, doorNo: 2, side: "進行方向 右",
  evPlace: "降車ホーム 渋谷寄りの中央付近", evIndex: 4.5,
  arriveAt: "新橋", confidence: "confirmed",
  route: ["降車後、右手のEVでコンコースへ"],
  source: ["らくらくおでかけネット"], verifiedAt: "2026-05", toGate: 35,
};

const ROUTE_KEY = "渋谷→東京";
const target = `${ROUTE_KEY}:${leg.line}@${leg.arriveAt}`;
const withReports = (ok, ng) => ({ [target]: { ok, ng, updatedAt: "t" } });

const renderCard = (overrides = {}, aggs) =>
  render(<RideCard leg={{ ...leg, ...overrides }} routeKey={ROUTE_KEY} aggs={aggs} />);

const show = (overrides, aggs) => renderCard(overrides, aggs).container.textContent;

/* 最重要の退行防止：根拠が無いときに号車番号を出さないこと。
   車椅子利用者が「5号車に乗れ」を信じて動く前提なので、
   確信度が落ちたら号車の断定をやめる必要がある。 */
describe("号車の断定", () => {
  it("確認済で報告が無ければ号車を断定する", () => {
    const t = show();
    expect(t).toContain("EVに最も近いのは5号車");
    expect(t).toContain("確認済");
  });

  it("否定報告2件で号車の断定をやめる", () => {
    const t = show({}, withReports(0, 2));
    expect(t).toContain("号車は確定していません");
    expect(t).not.toContain("EVに最も近いのは5号車");
  });

  it("否定報告2件でバッジが推定に下がる", () => {
    expect(show({}, withReports(0, 2))).toContain("推定");
  });

  it("否定1件では断定を維持する", () => {
    expect(show({}, withReports(0, 1))).toContain("EVに最も近いのは5号車");
  });

  it("肯定が多数なら少数の否定で断定を維持する", () => {
    expect(show({}, withReports(50, 3))).toContain("EVに最も近いのは5号車");
  });

  it("他の対象への報告には影響されない", () => {
    const t = show({}, { "別の区間:別路線@別駅": { ok: 0, ng: 9 } });
    expect(t).toContain("EVに最も近いのは5号車");
  });

  it.each(["estimated", "needs_check", "unknown"])(
    "確認済でない（%s）なら元から号車を断定しない",
    (confidence) => {
      expect(show({ confidence })).toContain("号車は確定していません");
    },
  );
});

describe("下げた理由の提示", () => {
  it("件数つきで理由を示す", () => {
    expect(show({}, withReports(0, 3))).toContain("「違った」の報告が3件");
  });

  it("下がっていないときは理由を出さない", () => {
    expect(show()).not.toContain("確信度を下げています");
  });

  it("最下段では下げようがないので理由を出さない", () => {
    expect(show({ confidence: "unknown" }, withReports(0, 5)))
      .not.toContain("確信度を下げています");
  });
});

describe("堅牢性", () => {
  it("集計が渡されなくても描画できる", () => {
    expect(show(undefined, undefined)).toContain("東京メトロ銀座線");
  });

  it("不正な確信度でも描画が壊れない", () => {
    expect(show({ confidence: "でたらめ" })).toContain("情報なし");
  });
});

/* 二重送信対策。否定2件で確信度が下がる設計なので、
   1人の重複が閾値に達すると誤って案内を落とすことになる。 */
describe("報告の二重送信対策", () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true, json: async () => ({}) }));
  });

  const okButton = () => screen.queryByRole("button", { name: /合ってた/ });
  const openDetails = (container) =>
    fireEvent.click(container.querySelector('[aria-expanded="false"]'));

  const openReport = (overrides) => {
    const { container } = renderCard(overrides);
    openDetails(container);
    return container;
  };

  it("報告を送ると謝意を表示しボタンを隠す", () => {
    openReport();
    fireEvent.click(okButton());
    expect(okButton()).toBeNull();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("送信ボディに対象と判定を含む", () => {
    openReport();
    fireEvent.click(screen.getByRole("button", { name: /違った/ }));
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toBe("/api/report");
    expect(JSON.parse(init.body)).toEqual({ target, verdict: "ng" });
  });

  it("同一フレームで連打しても1件しか送らない", () => {
    // fireEvent は毎回再描画を流すため、1つの act 内で直接 click して
    // 再描画前に複数回ハンドラが走る状況を作る
    openReport();
    const btn = okButton();
    act(() => { btn.click(); btn.click(); btn.click(); });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("詳細を閉じて開き直しても再報告できない", () => {
    const container = openReport();
    fireEvent.click(okButton());
    fireEvent.click(container.querySelector('[aria-expanded="true"]')); // 閉じる＝unmount
    openDetails(container);
    expect(okButton()).toBeNull();
    expect(container.textContent).toContain("ありがとうございます");
  });

  it("カードを作り直しても報告済みを覚えている", () => {
    openReport();
    fireEvent.click(okButton());
    cleanup();
    const container = openReport();
    expect(container.textContent).toContain("ありがとうございます");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("別の対象は報告できる", () => {
    openReport();
    fireEvent.click(okButton());
    cleanup();
    openReport({ arriveAt: "銀座" });
    expect(okButton()).not.toBeNull();
  });

  it("通信が失敗しても謝意を表示する（体験を止めない）", () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error("オフライン")));
    openReport();
    fireEvent.click(okButton());
    expect(screen.queryByText(/ありがとうございます/)).not.toBeNull();
  });

  it("記憶できない環境でも連打は防げる", () => {
    // プライベートモード等で sessionStorage が使えない場合
    const spy = vi.spyOn(sessionStorage, "setItem").mockImplementation(() => {
      throw new Error("使用不可");
    });
    try {
      openReport();
      const btn = okButton();
      act(() => { btn.click(); btn.click(); });
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

/* 段差なしが確認できていない乗換で、諦めさせずに駅員対応へ繋ぐこと。
   「未確認」を「段差あり」と読める文面にすると、通れる乗換を避けさせてしまう。 */
describe("乗換の段差なし警告", () => {
  const alerts = (container) =>
    [...container.querySelectorAll('[role="alert"]')].map((e) => e.textContent).join("\n");

  it("段差が不明な乗換で警告と手順を出す", () => {
    const { container } = renderCard({ transferAt: "青山一丁目", stepFree: null });
    const t = alerts(container);
    expect(t).toContain("確認できていません");
    expect(t).toContain("青山一丁目駅で乗換、段差のない経路を案内してほしい");
    expect(t).toContain("スロープ対応");
    expect(t).toContain("+10分");
  });

  it("段差があると分かっている乗換では「できません」と伝える", () => {
    const { container } = renderCard({ transferAt: "青山一丁目", stepFree: false });
    expect(alerts(container)).toContain("段差なしでの移動ができません");
  });

  it("情報が古い乗換でも注意を促す", () => {
    const { container } = renderCard({
      transferAt: "青山一丁目", stepFree: true, confidence: "needs_check",
    });
    expect(alerts(container)).toContain("古い可能性");
  });

  it("確認済の乗換では警告を出さない", () => {
    const { container } = renderCard({ transferAt: "青山一丁目", stepFree: true });
    expect(alerts(container)).not.toContain("乗換");
  });

  it("最終区間（乗換なし）では警告を出さない", () => {
    const { container } = renderCard({ transferAt: null, stepFree: null });
    expect(alerts(container)).toBe("");
  });

  it("警告は role=alert で読み上げられる", () => {
    const { container } = renderCard({ transferAt: "青山一丁目", stepFree: null });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
});

/* 本日のEV点検。旧実装は「1つ隣のEVへ迂回（+3分）」と出していたが、
   隣にEVがある根拠もなく+3分の根拠もない作り話だった。
   公開データにある設置場所・時間帯だけを示すこと。 */
describe("本日のエレベーター点検", () => {
  const ev = (place, o = {}) => ({
    station: "新橋", lineId: "A", evId: `ev-${place}`, floors: o.floors ?? "B1F～B2F",
    place, date: "2026/10/15", from: "10:00", to: "16:00",
    stepFreeRoute: o.stepFreeRoute ?? true,
  });
  const withOutages = (outages, legOverrides = {}) =>
    render(
      <RideCard leg={{ ...leg, arriveAt: "新橋", tel: "03-0000-0000", ...legOverrides }}
        routeKey={ROUTE_KEY} outages={outages} />,
    ).container;

  it("点検が無ければ何も出さない", () => {
    expect(withOutages([]).textContent).not.toContain("点検");
  });

  it("地上〜改札と改札〜ホームの両方が止まれば強く警告する", () => {
    const t = withOutages([ev("A1地上出入口～改札口"), ev("改札口～ホーム")]).textContent;
    expect(t).toContain("地上〜ホームのエレベーターが点検で停止");
    expect(t).toContain("段差なしでの乗降が難しくなります");
  });

  it("片方だけなら別経路の確認を促す", () => {
    const t = withOutages([ev("改札口～ホーム")]).textContent;
    expect(t).toContain("エレベーターが点検で停止");
    expect(t).not.toContain("地上〜ホームのエレベーターが点検で停止");
    expect(t).toContain("他のエレベーターが使えるか");
  });

  it("設置場所・階層・時間帯を公開データのまま示す", () => {
    const t = withOutages([ev("改札口～ホーム", { floors: "B1F～B2F" })]).textContent;
    expect(t).toContain("改札口～ホーム");
    expect(t).toContain("B1F～B2F");
    expect(t).toContain("10:00〜16:00");
    expect(t).toContain("段差なし経路のEV");
  });

  it("出典を示す", () => {
    expect(withOutages([ev("改札口～ホーム")]).textContent)
      .toContain("東京都交通局 エレベーター点検・工事日程データ");
  });

  it("駅の連絡先があれば事前相談を案内する", () => {
    expect(withOutages([ev("改札口～ホーム")]).textContent).toContain("03-0000-0000");
  });

  it("連絡先が無ければ電話の案内を出さない", () => {
    const t = withOutages([ev("改札口～ホーム")], { tel: null }).textContent;
    expect(t).not.toContain("事前に駅へ相談できます");
  });

  it("根拠のない迂回案内を出さない", () => {
    const t = withOutages([ev("改札口～ホーム")]).textContent;
    expect(t).not.toContain("1つ隣のEV");
    expect(t).not.toContain("+3分");
  });

  it("role=alert で読み上げられる", () => {
    const c = withOutages([ev("改札口～ホーム")]);
    expect([...c.querySelectorAll('[role="alert"]')].some((e) => e.textContent.includes("点検")))
      .toBe(true);
  });
});
