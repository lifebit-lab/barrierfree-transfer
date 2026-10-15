import { describe, it, expect } from "vitest";
import { toCards, arrivalStepFree, cardTarget, platformEvKey, transferWarning } from "../journey";
import { findRoute } from "../route";
import net from "./fixtures/network.sample.json";

const route = (from, to, p = "wheel") => findRoute(net, from, to, p);
const cards = (from, to, ev) => toCards(net, route(from, to), ev);

describe("乗車区間のカード化", () => {
  it("乗車の回数だけカードを作る", () => {
    expect(cards("渋谷", "新橋")).toHaveLength(1);
    expect(cards("渋谷", "六本木")).toHaveLength(2);
  });

  it("路線の名前・色・編成両数を引く", () => {
    const [c] = cards("渋谷", "新橋");
    expect(c.line).toBe("東京メトロ銀座線");
    expect(c.color).toBe("#F39700");
    expect(c.cars).toBe(6);
  });

  it("乗車区間の駅と所要時間を持つ", () => {
    const [c] = cards("渋谷", "新橋");
    expect(c.boardAt).toBe("渋谷");
    expect(c.arriveAt).toBe("新橋");
    expect(c.minutes).toBe(10);
    expect(c.stations).toEqual(["渋谷", "表参道", "青山一丁目", "赤坂見附", "新橋"]);
  });

  it("乗換は直前のカードに畳み込む", () => {
    const [first, second] = cards("渋谷", "六本木");
    expect(first.transferAt).toBe("青山一丁目");
    expect(second.transferAt).toBeNull();
  });

  it("経路が無ければ空を返す", () => {
    expect(toCards(net, findRoute(net, "渋谷", "渋谷"))).toEqual([]);
    expect(toCards(net, null)).toEqual([]);
    expect(toCards(null, route("渋谷", "新橋"))).toEqual([]);
  });
});

describe("鮮度の出どころ", () => {
  it("乗換がある区間は乗換の鮮度を使う", () => {
    // 青山一丁目の乗換は confirmed（国交省の構内データがある駅）
    const [first] = cards("渋谷", "六本木");
    expect(first.confidence).toBe("confirmed");
    expect(first.source[0]).toContain("国土交通省");
  });

  it("最終区間は到着駅の鮮度を使う", () => {
    const [c] = cards("渋谷", "新橋");
    expect(c.verifiedAt).toBe(net.stations["新橋"].verifiedAt);
    expect(c.source).toEqual(net.stations["新橋"].source);
  });

  it("段差なしの状態を持ち回る", () => {
    expect(cards("渋谷", "新橋")[0].stepFree).toBe(true);
  });
});

describe("号車は根拠のある駅だけ", () => {
  it("号車データが無ければ断定しない", () => {
    const [c] = cards("渋谷", "新橋");
    expect(c.recommendedCar).toBeNull();
    expect(c.doorNo).toBeNull();
    expect(c.evIndex).toBeNull();
  });

  it("号車データがあれば号車とドアを渡す", () => {
    const ev = {
      [platformEvKey("新橋", "G")]: {
        recommendedCar: 5, doorNo: 2, evPositionRatio: 0.75,
        confidence: "estimated", side: "進行方向 右",
      },
    };
    const [c] = cards("渋谷", "新橋", ev);
    expect(c.recommendedCar).toBe(5);
    expect(c.doorNo).toBe(2);
    expect(c.side).toBe("進行方向 右");
  });

  it("EV位置は編成両数の尺度に直す", () => {
    const ev = { [platformEvKey("新橋", "G")]: { evPositionRatio: 0.5, confidence: "estimated" } };
    // 6両編成の半分 = 3
    expect(cards("渋谷", "新橋", ev)[0].evIndex).toBe(3);
  });

  it("号車データの確信度が乗換の確信度より優先される", () => {
    const ev = { [platformEvKey("青山一丁目", "G")]: { recommendedCar: 2, confidence: "estimated" } };
    // 乗換は confirmed だが、号車の根拠は estimated なので低い方を使う
    expect(cards("渋谷", "六本木", ev)[0].confidence).toBe("estimated");
  });
});

describe("EV位置の説明文", () => {
  it("段差なしが確認済なら、その旨とEV位置が未収録であることを書く", () => {
    const t = cards("渋谷", "新橋")[0].evPlace;
    expect(t).toContain("EVのみで移動できる経路が確認されています");
    expect(t).toContain("未収録");
  });

  it("段差なしが確認できていなければ駅係員への確認を促す", () => {
    const n = structuredClone(net);
    n.stations["新橋"].stepFree = false;
    const c = toCards(n, findRoute(n, "渋谷", "新橋"))[0];
    expect(c.evPlace).toContain("駅係員");
  });

  it("不明なら不明と書く", () => {
    const n = structuredClone(net);
    n.stations["新橋"].stepFree = null;
    const c = toCards(n, findRoute(n, "渋谷", "新橋"))[0];
    expect(c.evPlace).toContain("未収録・要確認");
  });
});

describe("報告の対象キー", () => {
  it("出発・到着・路線・降車駅から作る", () => {
    expect(cards("渋谷", "新橋")[0].target)
      .toBe(cardTarget("渋谷", "新橋", "東京メトロ銀座線", "新橋"));
  });

  it("区間ごとに別のキーになる", () => {
    const [a, b] = cards("渋谷", "六本木");
    expect(a.target).not.toBe(b.target);
  });
});

describe("到着まで段差なしか", () => {
  it("乗換も到着駅も確認済なら true", () => {
    expect(arrivalStepFree(net, route("渋谷", "六本木"))).toBe(true);
  });

  it("段差ありの乗換が混じれば false", () => {
    const n = structuredClone(net);
    n.transfers.find((t) => t.fromStation === "青山一丁目").stepFree = false;
    expect(arrivalStepFree(n, findRoute(n, "渋谷", "六本木"))).toBe(false);
  });

  it("乗換の段差が不明なら true と言い切らない", () => {
    const n = structuredClone(net);
    n.transfers.find((t) => t.fromStation === "青山一丁目").stepFree = null;
    expect(arrivalStepFree(n, findRoute(n, "渋谷", "六本木"))).not.toBe(true);
  });

  it("到着駅が不明なら null", () => {
    const n = structuredClone(net);
    n.stations["新橋"].stepFree = null;
    expect(arrivalStepFree(n, findRoute(n, "渋谷", "新橋"))).toBeNull();
  });

  it("経路が無ければ null", () => {
    expect(arrivalStepFree(net, findRoute(net, "渋谷", "渋谷"))).toBeNull();
  });
});

describe("乗換の段差なし警告", () => {
  const card = (o) => ({ transferAt: "青山一丁目", stepFree: true, confidence: "confirmed", ...o });

  it("乗換が無ければ警告しない", () => {
    expect(transferWarning(card({ transferAt: null }))).toBeNull();
  });

  it("段差なしが確認済なら警告しない", () => {
    expect(transferWarning(card())).toBeNull();
  });

  it("推定でも段差なしなら警告しない（過剰に警告しない）", () => {
    expect(transferWarning(card({ confidence: "estimated" }))).toBeNull();
  });

  it("段差があると分かっている場合は重い警告にする", () => {
    const w = transferWarning(card({ stepFree: false }));
    expect(w.severe).toBe(true);
    expect(w.title).toContain("できません");
  });

  it("確認できていない場合は「できない」と言わない", () => {
    // 「未確認」と「段差あり」を混同すると、通れる乗換を諦めさせてしまう
    const w = transferWarning(card({ stepFree: null }));
    expect(w.severe).toBe(false);
    expect(w.title).toContain("確認できていません");
    expect(w.title).not.toContain("できません。");
  });

  it("段差なしでも情報が古ければ注意を促す", () => {
    expect(transferWarning(card({ confidence: "needs_check" })).title).toContain("古い可能性");
  });

  it("確信度が情報なしでも注意を促す", () => {
    expect(transferWarning(card({ confidence: "unknown" }))).not.toBeNull();
  });

  it("入力が無くても落ちない", () => {
    expect(transferWarning(null)).toBeNull();
    expect(transferWarning(undefined)).toBeNull();
  });
});
