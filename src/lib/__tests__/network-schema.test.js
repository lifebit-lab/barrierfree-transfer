import { describe, it, expect } from "vitest";
import { validateNetwork } from "../network-schema";
import sample from "./fixtures/network.sample.json";
import tradeoff from "./fixtures/network.tradeoff.json";

/* 壊れたデータを「検出できること」までテストする。
   286駅をGTFSから自動生成するため、検証が素通りする状態が最も危険。 */

// 変異させた複製で検証し、期待する語を含むエラーが出るか見る
const expectError = (mutate, needle) => {
  const net = structuredClone(sample);
  mutate(net);
  const r = validateNetwork(net);
  expect(r.ok).toBe(false);
  expect(r.errors.join("\n")).toContain(needle);
};

describe("フィクスチャ", () => {
  it("スキーマ検証を通る", () => {
    const r = validateNetwork(sample);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("二択フィクスチャもスキーマ検証を通る", () => {
    // 不正なフィクスチャで経路探索の結論を誤らないように、こちらも検証にかける
    const r = validateNetwork(tradeoff);
    expect(r.errors).toEqual([]);
  });

  it("想定した規模である（変更を意図的にする）", () => {
    expect(Object.keys(sample.lines)).toHaveLength(3);
    expect(Object.keys(sample.stations)).toHaveLength(8);
    expect(sample.edges).toHaveLength(8);
    expect(sample.transfers).toHaveLength(3);
  });
});

describe("参照整合の検出", () => {
  it("存在しない駅を指す区間を検出する", () => {
    expectError((n) => { n.edges[0].from = "存在しない駅"; }, "未定義の駅を参照");
  });

  it("存在しない路線を指す区間を検出する", () => {
    expectError((n) => { n.edges[0].lineId = "X"; }, "未定義の路線を参照");
  });

  it("駅に登録されていない路線の区間を検出する", () => {
    // 渋谷は銀座線のみ。丸ノ内線の区間を生やせば駅と区間のどちらかが誤り
    expectError((n) => { n.edges[0].lineId = "M"; }, "路線 M が登録されていない");
  });

  it("存在しない路線を指す駅を検出する", () => {
    expectError((n) => { n.stations["渋谷"].lines = ["X"]; }, "未定義の路線を参照");
  });

  it.each(["fromStation", "toStation"])("存在しない駅の乗換を検出する（%s）", (side) => {
    expectError((n) => { n.transfers[0][side] = "存在しない駅"; }, "未定義の駅を参照");
  });

  it("駅に乗り入れていない路線間の乗換を検出する", () => {
    // 青山一丁目は銀座線と大江戸線。丸ノ内線への乗換は成立しない
    expectError((n) => { n.transfers[0].toLine = "M"; }, "路線 M が登録されていない");
  });

  it("出発側と到着側が完全に同一の乗換を検出する", () => {
    expectError((n) => { n.transfers[0].toLine = "G"; }, "出発側と到着側が完全に同一");
  });

  it("駅名が違う乗換を正当なものとして受け付ける", () => {
    // 都営の 東日本橋〈浅草線〉↔ 馬喰横山〈新宿線〉のような乗換を弾かないこと
    const n = structuredClone(sample);
    n.transfers.push({
      fromStation: "新橋", fromLine: "G", toStation: "国会議事堂前", toLine: "M",
      minutes: 7, stepFree: true, confidence: "estimated",
      source: ["検証用"], verifiedAt: "2026-10",
    });
    expect(validateNetwork(n).errors).toEqual([]);
  });

  it("同一駅を結ぶ区間を検出する", () => {
    expectError((n) => { n.edges[0].to = n.edges[0].from; }, "from と to が同一");
  });
});

describe("鮮度・確信度の検出", () => {
  it("不正な確信度を検出する", () => {
    expectError((n) => { n.stations["渋谷"].confidence = "maybe"; }, "confidence が不正");
  });

  it("出典が空の駅を検出する", () => {
    expectError((n) => { n.stations["渋谷"].source = []; }, "source が空");
  });

  it("確認日の形式違いを検出する", () => {
    expectError((n) => { n.stations["渋谷"].verifiedAt = "2026/10"; }, "verifiedAt が YYYY-MM 形式でない");
  });

  it("stepFree の不正値を検出する", () => {
    expectError((n) => { n.stations["渋谷"].stepFree = "yes"; }, "stepFree は true/false/null");
  });

  it("乗換にも鮮度を要求する", () => {
    expectError((n) => { delete n.transfers[0].verifiedAt; }, "乗換[0]: verifiedAt");
  });
});

describe("値の妥当性の検出", () => {
  it("緯度経度の取り違えを検出する", () => {
    const s = sample.stations["渋谷"];
    expectError((n) => {
      n.stations["渋谷"].lat = s.lon;
      n.stations["渋谷"].lon = s.lat;
    }, "lat が日本の範囲外");
  });

  it("所要時間が0以下の区間を検出する", () => {
    expectError((n) => { n.edges[0].minutes = 0; }, "minutes が正の数でない");
  });

  it.each([0, -1, 1.5, "8"])("編成両数が不正（%s）な路線を検出する", (cars) => {
    expectError((n) => { n.lines.G.cars = cars; }, "cars は正の整数か null");
  });

  it("編成が混在する路線は両数を null にできる", () => {
    // 三田線は6両と8両、新宿線は8両と10両が混在し、号車位置を断定できない
    const n = structuredClone(sample);
    n.lines.G.cars = null;
    expect(validateNetwork(n).errors).toEqual([]);
  });

  it("路線色の形式違いを検出する", () => {
    expectError((n) => { n.lines.G.color = "orange"; }, "color が6桁HEXでない");
  });
});

describe("構造の欠落", () => {
  it.each(["stations", "lines", "edges", "transfers"])("%s の欠落を検出する", (key) => {
    expectError((n) => { delete n[key]; }, `${key} がない`);
  });

  it("オブジェクトでない入力を弾く", () => {
    expect(validateNetwork(null).ok).toBe(false);
    expect(validateNetwork("x").ok).toBe(false);
  });
});

describe("確認日の規則", () => {
  it("確信度が情報なしなら確認日は省略できる", () => {
    const n = structuredClone(sample);
    n.stations["渋谷"].confidence = "unknown";
    n.stations["渋谷"].stepFree = null;
    n.stations["渋谷"].verifiedAt = null;
    expect(validateNetwork(n).errors).toEqual([]);
  });

  it("情報なしでも形式が違う確認日は弾く", () => {
    expectError((n) => {
      n.stations["渋谷"].confidence = "unknown";
      n.stations["渋谷"].verifiedAt = "きのう";
    }, "verifiedAt は null か YYYY-MM");
  });

  it.each(["confirmed", "estimated", "needs_check"])(
    "%s を名乗るなら確認日を必須にする",
    (confidence) => {
      // 確認していない情報を確認済に見せないための非対称な規則
      expectError((n) => {
        n.stations["渋谷"].confidence = confidence;
        n.stations["渋谷"].verifiedAt = null;
      }, "verifiedAt が YYYY-MM 形式でない");
    },
  );
});
