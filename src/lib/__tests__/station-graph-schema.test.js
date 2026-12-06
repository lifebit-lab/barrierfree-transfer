import { describe, it, expect } from "vitest";
import { validateStationGraph, deriveRouteStatus } from "../model/validate";
import { emptyGraph } from "../model/types";
import sample from "./fixtures/station-graph.sample.json";

/* 壊れたデータを「検出できること」までテストする（指示書13.1）。
   検証が素通りすると、根拠のない号車や途切れた出口経路が画面に出る。 */

const byId = (g, k, id) => g[k].find((r) => r.id === id);

const expectError = (mutate, needle) => {
  const g = structuredClone(sample);
  mutate(g);
  const r = validateStationGraph(g);
  expect(r.ok).toBe(false);
  expect(r.errors.join("\n")).toContain(needle);
};

describe("フィクスチャ", () => {
  it("検証を通る", () => {
    expect(validateStationGraph(sample).errors).toEqual([]);
  });

  it("空のグラフも検証を通る（情報が無くても構造は壊れない）", () => {
    expect(validateStationGraph(emptyGraph()).errors).toEqual([]);
  });

  it("グラフでない値を弾く", () => {
    expect(validateStationGraph(null).ok).toBe(false);
    expect(validateStationGraph({ schemaVersion: 1 }).errors.join()).toContain("sources が配列でない");
  });

  it("schemaVersion の食い違いを検出する", () => {
    expectError((g) => { g.schemaVersion = 2; }, "schemaVersion");
  });
});

describe("ID と参照", () => {
  it("必須IDの欠落を検出する", () => {
    expectError((g) => { delete g.nodes[0].id; }, "id がない");
  });

  it("コレクションをまたいだ重複IDを検出する", () => {
    expectError((g) => { g.nodes[0].id = "A-s1"; }, "重複したID（A-s1）");
  });

  it.each([
    ["stations", "A", (r) => { r.lineIds = ["X"]; }, "未定義の路線を参照"],
    ["platforms", "A-P1", (r) => { r.stationId = "X"; }, "未定義の駅を参照"],
    ["nodes", "A-gate", (r) => { r.stationId = "X"; }, "未定義の駅を参照"],
    ["segments", "A-s1", (r) => { r.toNodeId = "X"; }, "未定義のノードを参照"],
    ["boardingPositions", "A-b1", (r) => { r.targetNodeId = "X"; }, "未定義のノードを参照"],
    ["exitRoutes", "A-r1", (r) => { r.segmentIds[1] = "X"; }, "未定義の区間を参照"],
    ["equipmentStatuses", "A-e1", (r) => { r.nodeId = "X"; }, "未定義のノードを参照"],
  ])("存在しない参照を検出する（%s）", (k, id, mutate, needle) => {
    expectError((g) => mutate(byId(g, k, id)), needle);
  });

  it("存在しない出典を検出する", () => {
    expectError((g) => { byId(g, "nodes", "A-gate").sourceIds = ["X"]; }, "未定義の出典を参照");
  });

  it("出典の無いレコードを検出する", () => {
    expectError((g) => { byId(g, "segments", "A-s1").sourceIds = []; }, "sourceIds が空");
  });

  it("駅に無い路線のホームを検出する", () => {
    expectError((g) => { byId(g, "platforms", "A-P1").lineId = "L2"; }, "路線 L2 が登録されていない");
  });

  it("別の駅のノードを結ぶ区間を検出する", () => {
    expectError((g) => { byId(g, "segments", "A-s1").toNodeId = "B-exit"; }, "別の駅のノードを参照");
  });

  it("駅の段差なしの状態の不正値を検出する", () => {
    expectError((g) => { byId(g, "stations", "A").stepFreeStatus = "yes"; }, "stepFreeStatus が不正");
  });

  it("段差なしでない駅に理由が無いことを検出する", () => {
    expectError((g) => { byId(g, "stations", "A").stepFreeStatus = "conditional"; }, "stepFreeNote で理由を示す");
  });

  it("ホームのノードに platformId が無いことを検出する", () => {
    expectError((g) => { byId(g, "nodes", "A-plat").platformId = null; }, "未定義のホームを参照");
  });
});

describe("号車（指示書9.3）", () => {
  it("1号車の向きが無い号車を検出する", () => {
    expectError((g) => { byId(g, "boardingPositions", "A-b1").directionAssumption = null; }, "1号車の向き");
  });

  it("編成両数が無い号車を検出する", () => {
    expectError((g) => { byId(g, "boardingPositions", "A-b1").formationAssumption = null; }, "編成両数");
  });

  it.each([0, 7, 2.5, "3"])("編成に収まらない号車を検出する（%s）", (v) => {
    expectError((g) => { byId(g, "boardingPositions", "A-b1").carNumberFromFront = v; }, "号車が1〜編成両数の整数でない");
  });

  it("ホームに無い方面を検出する", () => {
    expectError((g) => { byId(g, "boardingPositions", "A-b1").direction = "西方面"; }, "方面「西方面」が無い");
  });

  it("別の駅の設備を指す乗車位置を検出する", () => {
    expectError((g) => { byId(g, "boardingPositions", "A-b1").targetNodeId = "B-exit"; }, "別の駅の設備を参照");
  });

  it("号車も位置の目安も無いのに確度を名乗るものを検出する", () => {
    expectError((g) => { byId(g, "boardingPositions", "A-b2").positionHint = null; }, "confidence は unknown にする");
  });

  it("号車も目安も無く確度が unknown なら受け付ける（未登録の表現）", () => {
    const g = structuredClone(sample);
    Object.assign(byId(g, "boardingPositions", "A-b2"), { positionHint: null, confidence: "unknown" });
    expect(validateStationGraph(g).errors).toEqual([]);
  });
});

describe("出口経路の連続性", () => {
  it("途中で途切れた経路を検出する", () => {
    expectError((g) => { byId(g, "exitRoutes", "A-r1").segmentIds = ["A-s1", "A-s3", "A-s4"]; }, "つながっていない");
  });

  it("出口まで届かない経路を検出する", () => {
    expectError((g) => { byId(g, "exitRoutes", "A-r1").segmentIds = ["A-s1", "A-s2"]; }, "出口ノードに届いていない");
  });

  it("一方通行の区間を逆向きにたどる経路を検出する", () => {
    expectError((g) => {
      const s = byId(g, "segments", "A-s2");
      Object.assign(s, { fromNodeId: "A-gate", toNodeId: "A-ev1", bidirectional: false });
    }, "つながっていない");
  });

  it("双方向の区間は逆向きにたどれる", () => {
    const g = structuredClone(sample);
    const s = byId(g, "segments", "A-s2");
    Object.assign(s, { fromNodeId: "A-gate", toNodeId: "A-ev1" });
    expect(validateStationGraph(g).errors).toEqual([]);
  });

  it("未確認の区間を含む経路を確認済みにさせない", () => {
    expectError((g) => { byId(g, "exitRoutes", "A-r2").routeStatus = "confirmed"; }, "より強い routeStatus");
  });

  it("起点がホーム・改札でない経路を検出する", () => {
    expectError((g) => { byId(g, "exitRoutes", "A-r1").fromNodeId = "A-ev1"; }, "起点が ホーム／改札 でない");
  });

  it("終点が出口でない経路を検出する", () => {
    expectError((g) => { byId(g, "exitRoutes", "A-r1").exitNodeId = "A-gate"; }, "終点が 出口／入口／地上 でない");
  });
});

describe("区間の段差の扱い", () => {
  it("階段を段差なしにさせない", () => {
    expectError((g) => { byId(g, "segments", "A-s3").mode = "stairs"; }, "stairs の区間は stepFreeStatus を not_step_free");
  });

  it("階段昇降機をEVと同じ段差なしにさせない", () => {
    expectError((g) => { byId(g, "segments", "A-s6").stepFreeStatus = "confirmed"; }, "stair_lift の区間");
  });

  it("階段昇降機のノードに接する区間を段差なしにさせない", () => {
    expectError((g) => {
      Object.assign(byId(g, "segments", "A-s5"), { stepFreeStatus: "confirmed", confidence: "official_documented" });
    }, "階段昇降機を通る区間");
  });

  it("条件付きの区間に利用条件が無いことを検出する", () => {
    expectError((g) => { byId(g, "segments", "A-s6").conditions = null; }, "conditions で利用条件");
  });

  it("普通のエスカレーターを段差なしにさせない", () => {
    expectError((g) => { byId(g, "segments", "A-s2").mode = "escalator"; }, "escalator の区間");
  });
});

describe("確度と出典の整合（指示書7）", () => {
  it("独自調査の出典が無い「現地確認済み」を検出する", () => {
    expectError((g) => { byId(g, "boardingPositions", "A-b1").sourceIds = ["src-open"]; }, "独自調査の出典がない");
  });

  it("確認日の無い「現地確認済み」を検出する", () => {
    expectError((g) => { delete byId(g, "boardingPositions", "A-b1").verifiedAt; }, "verifiedAt がない");
  });

  it("事業者の資料が無い「公式資料に記載」を検出する", () => {
    expectError((g) => { byId(g, "nodes", "A-gate").sourceIds = ["src-field"]; }, "事業者の出典がない");
  });

  it("旧4段階の値を新データで使わせない", () => {
    expectError((g) => { byId(g, "nodes", "A-gate").confidence = "confirmed"; }, "confidence が不正");
  });
});

describe("日付", () => {
  it("確認日の形式を検査する", () => {
    expectError((g) => { g.sources[0].checkedAt = "2026/10/24"; }, "checkedAt が YYYY-MM-DD でない");
  });

  it("基準日の形式を検査する", () => {
    expectError((g) => { g.sources[0].effectiveDate = "令和8年"; }, "effectiveDate の形式が不正");
  });

  it("開始が終了より後の停止期間を検出する", () => {
    expectError((g) => { byId(g, "equipmentStatuses", "A-e1").endsAt = "2026-10-27T00:00:00+09:00"; }, "startsAt が endsAt より後");
  });
});

describe("設備の状態（指示書6.8）", () => {
  it("稼働を確かめていない「稼働中」を検出する", () => {
    expectError((g) => { byId(g, "equipmentStatuses", "A-e1").status = "operational"; }, "observedAt");
  });

  it("対象が設備ノードと区間の両方、またはどちらも無いものを検出する", () => {
    expectError((g) => { byId(g, "equipmentStatuses", "A-e1").segmentId = "A-s4"; }, "どちらか一方だけ");
    expectError((g) => { byId(g, "equipmentStatuses", "A-e1").nodeId = null; }, "どちらか一方だけ");
  });
});

describe("座標", () => {
  const withCoords = (g, id, c) => { byId(g, "nodes", id).coordinates = c; };

  it("駅の中で模式図と地理座標を混ぜさせない", () => {
    expectError((g) => {
      withCoords(g, "A-gate", { coordinateSystem: "schematic", x: 10, y: 20 });
      withCoords(g, "A-exit1", { coordinateSystem: "geographic", x: 139.7, y: 35.6 });
    }, "座標系が混在");
  });

  it("緯度経度の取り違えを検出する", () => {
    expectError((g) => withCoords(g, "A-exit1", { coordinateSystem: "geographic", x: 35.6, y: 139.7 }), "日本の範囲外");
  });

  it("座標を持たないノードを受け付ける（根拠が無ければ持たせない）", () => {
    expect(byId(sample, "nodes", "A-gate").coordinates).toBeUndefined();
    expect(validateStationGraph(sample).ok).toBe(true);
  });
});

describe("deriveRouteStatus", () => {
  const seg = (stepFreeStatus, confidence = "official_documented") => ({ stepFreeStatus, confidence });

  it.each([
    [[], "unknown"],
    [[seg("confirmed"), seg("conditional")], "confirmed"],
    [[seg("confirmed"), seg("unknown")], "partially_confirmed"],
    [[seg("confirmed"), seg("confirmed", "unknown")], "partially_confirmed"],
    [[seg("unknown"), seg("unknown")], "unknown"],
  ])("%j → %s", (segs, want) => {
    expect(deriveRouteStatus(segs)).toBe(want);
  });
});
