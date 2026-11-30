import { describe, it, expect } from "vitest";
import {
  routeSteps, exitsOfStation, outagesFor, stationLines, sourcesOf, fmtDate, fmtTime, exitCode, elevatorsOfStation,
  blockedNodeIds, hasOutageSource, stationOptions, lineOfNode,
} from "../stationView";
import sample from "./fixtures/station-graph.sample.json";
import graph from "../../data/station-graph.json";
import { emptyGraph } from "../model/types";

const route = (g, id) => g.exitRoutes.find((r) => r.id === id);

describe("routeSteps", () => {
  it("エレベーターは場所ではなく、場所の間の移動として並べる", () => {
    const steps = routeSteps(sample, route(sample, "A-r1"));
    expect(steps.map((s) => (s.place ? `場所:${s.place.id}` : `移動:${s.via.id}`))).toEqual([
      "場所:A-plat", "移動:A-ev1", "場所:A-gate", "移動:A-ev2", "場所:A-exit1",
    ]);
  });

  it("双方向の区間を逆向きにたどっても順番が崩れない", () => {
    const g = structuredClone(sample);
    Object.assign(g.segments.find((s) => s.id === "A-s2"), { fromNodeId: "A-gate", toNodeId: "A-ev1" });
    expect(routeSteps(g, route(g, "A-r1")).at(-1).place.id).toBe("A-exit1");
  });

  it("推定の区間を通って着いた場所にだけ、根拠（区間の note）を添える", () => {
    const g = structuredClone(sample);
    Object.assign(g.segments.find((s) => s.id === "A-s2"), { confidence: "estimated", note: "同じ改札と推定" });
    const steps = routeSteps(g, route(g, "A-r1"));
    expect(steps.filter((s) => "guess" in s).map((s) => [s.place.id, s.guess])).toEqual([["A-gate", "同じ改札と推定"]]);
    expect(routeSteps(sample, route(sample, "A-r1")).some((s) => "guess" in s)).toBe(false);
  });
});

describe("exitsOfStation", () => {
  it("出口ごとにまとめ、ホームからの経路を先に並べる", () => {
    const g = structuredClone(sample);
    g.exitRoutes.push({ ...route(g, "A-r1"), id: "A-r1g", fromNodeId: "A-gate", segmentIds: ["A-s3", "A-s4"] });
    const e = exitsOfStation(g, "A").find((x) => x.exit.id === "A-exit1");
    expect(e.routes.map((r) => r.from.kind)).toEqual(["platform", "gate"]);
  });

  it("経路の無い駅では空", () => {
    expect(exitsOfStation(sample, "存在しない駅")).toEqual([]);
  });
});

describe("outagesFor", () => {
  const evs = [{ externalId: "E-1" }, { externalId: null }];

  it("事業者のEV IDが一致する停止だけを返す", () => {
    expect(outagesFor(evs, [{ evId: "E-1" }, { evId: "E-2" }, { evId: null }])).toEqual([{ evId: "E-1" }]);
  });

  it("停止情報が無ければ空（空は稼働を意味しない。判断は画面側で断る）", () => {
    expect(outagesFor(evs, undefined)).toEqual([]);
  });
});

describe("本番データでの組み立て", () => {
  it("2路線の駅で路線ごとの駅ナンバリングを対応させる", () => {
    const daimon = graph.stations.find((s) => s.name === "大門");
    const codes = stationLines(graph, daimon).map((l) => `${l.letter}:${l.code}`);
    expect(codes.sort()).toEqual(["A:A-09", "E:E-20"]);
  });

  it("EVには事業者のEV IDがあり、停止情報と突き合わせられる", () => {
    const evs = elevatorsOfStation(graph, "toei:馬込");
    expect(evs.length).toBeGreaterThan(0);
    for (const n of evs) expect(n.externalId).toMatch(/^A-02_\d+$/);
  });

  it("出典を重複なく返す", () => {
    const r = graph.exitRoutes[0];
    expect(sourcesOf(graph, r, r).map((s) => s.id)).toEqual(["tokyo-toei-ev-inspection"]);
  });
});

describe("表示用の整形", () => {
  it.each([
    ["A3出入口", "A3", null],
    ["6番出入口(シビックセンター)", "6", "シビックセンター"],
    ["A1出入口(マインズタワー口)", "A1", "マインズタワー口"],
    ["出入口(大島口)", "大島口", null],
    ["河田口出入口", "河田口", null],
  ])("出口名 %s → 札 %s", (name, code, rest) => {
    expect(exitCode(name)).toEqual({ code, rest });
  });

  it("日付", () => {
    expect(fmtDate("2024-01-21")).toBe("2024年1月21日");
    expect(fmtDate("2026-10")).toBe("2026年10月");
    expect(fmtDate(null)).toBeNull();
  });

  it("時刻は日本時間", () => {
    expect(fmtTime("2026-10-25T01:05:00Z")).toBe("10:05");
    expect(fmtTime("壊れた値")).toBeNull();
  });
});

describe("駅ナンバリングの書式（都営は A-02、メトロは G01）", () => {
  const mini = () => ({
    ...emptyGraph(),
    lines: [
      { id: "metro:G", name: "銀座線", operator: "東京地下鉄", color: "#F39700", sourceIds: ["s"] },
      { id: "toei:A", name: "浅草線", operator: "東京都交通局", color: "#E85298", sourceIds: ["s"] },
    ],
    stations: [
      { id: "metro:渋谷", name: "渋谷", nameKana: "しぶや", operator: "東京地下鉄", lineIds: ["metro:G"], codes: ["G01"], sourceIds: ["s"] },
      { id: "toei:馬込", name: "馬込", nameKana: "まごめ", operator: "東京都交通局", lineIds: ["toei:A"], codes: ["A-02"], sourceIds: ["s"] },
    ],
  });

  it("メトロの G01 を路線に対応させる", () => {
    const g = mini();
    expect(stationLines(g, g.stations[0])).toMatchObject([{ letter: "G", code: "G01" }]);
  });

  it("都営の A-02 も引き続き対応させる", () => {
    const g = mini();
    expect(stationLines(g, g.stations[1])).toMatchObject([{ letter: "A", code: "A-02" }]);
  });

  it("別の路線の記号の駅ナンバリングを拾わない", () => {
    const g = mini();
    g.stations[0].codes = ["GA01", "H01"];
    expect(stationLines(g, g.stations[0])[0].code).toBeNull();
  });
});

describe("blockedNodeIds（当日の停止をノードに結ぶ）", () => {
  const evs = [
    { id: "n1", externalId: "E-1" }, { id: "n2", externalId: "E-2" }, { id: "n3", externalId: null },
  ];

  it("停止するEVのノードIDを返す", () => {
    expect(blockedNodeIds(evs, [{ evId: "E-2" }, { evId: "E-9" }])).toEqual(["n2"]);
  });

  it("事業者のEV IDが無いEVは結べない（空。停止なしという意味ではない）", () => {
    expect(blockedNodeIds([evs[2]], [{ evId: null }, { evId: "E-1" }])).toEqual([]);
  });

  it("停止情報が無ければ空", () => {
    expect(blockedNodeIds(evs, undefined)).toEqual([]);
  });
});

describe("hasOutageSource（停止情報の取得元があるか）", () => {
  it("事業者のEV IDを持つEVが1基でもあれば、取得元がある", () => {
    expect(hasOutageSource([{ externalId: null }, { externalId: "E-1" }])).toBe(true);
  });

  it("どのEVにもEV IDが無い（東京メトロなど）なら、取得元が無い", () => {
    expect(hasOutageSource([{ externalId: null }])).toBe(false);
    expect(hasOutageSource([])).toBe(false);
  });
});

describe("stationOptions の説明（同じ名前の駅を見分ける）", () => {
  it("駅の路線名を添える", () => {
    const opt = stationOptions(graph).find((o) => o.id === "toei:大門");
    expect(opt.detail).toBe("都営浅草線・都営大江戸線");
  });
});

describe("lineOfNode（乗換駅で、ノードがどの路線のものか）", () => {
  const g = () => {
    const x = emptyGraph();
    x.lines.push(
      { id: "metro:G", name: "銀座線", operator: "東京地下鉄", color: "#F39700", sourceIds: ["s"] },
      { id: "metro:M", name: "丸ノ内線", operator: "東京地下鉄", color: "#F62E36", sourceIds: ["s"] },
    );
    x.stations.push({ id: "metro:赤坂見附", name: "赤坂見附", nameKana: "あかさかみつけ", operator: "東京地下鉄", lineIds: ["metro:G", "metro:M"], codes: ["G05", "M13"], sourceIds: ["s"] });
    x.platforms.push({ id: "metro:赤坂見附:M:p4", stationId: "metro:赤坂見附", lineId: "metro:M", directions: ["池袋方面"], sourceIds: ["s"] });
    const node = (id, kind, extra = {}) => x.nodes.push({ id, stationId: "metro:赤坂見附", kind, name: id, confidence: "official_documented", sourceIds: ["s"], ...extra });
    node("metro:赤坂見附:M:n4", "platform", { platformId: "metro:赤坂見附:M:p4" });
    node("metro:赤坂見附:G:g:赤坂見附方面改札", "gate");
    node("metro:赤坂見附:M:g:赤坂見附方面改札", "gate");
    node("metro:赤坂見附:x:A", "exit");
    return x;
  };

  it("ホームは、ホームの記録の路線を返す", () => {
    const x = g();
    expect(lineOfNode(x, x.nodes[0]).name).toBe("丸ノ内線");
  });

  it("改札は、ノードIDの路線記号から返す（同じ名前の改札でも別の路線）", () => {
    const x = g();
    expect(lineOfNode(x, x.nodes[1]).name).toBe("銀座線");
    expect(lineOfNode(x, x.nodes[2]).name).toBe("丸ノ内線");
  });

  it("番号つきの出入口は、路線で共有するので null", () => {
    const x = g();
    expect(lineOfNode(x, x.nodes[3])).toBeNull();
  });

  it("都営の駅（路線が1つ）でも壊れない", () => {
    const n = graph.nodes.find((x) => x.kind === "gate" && x.stationId === "toei:馬込");
    expect(lineOfNode(graph, n)?.name).toBe("都営浅草線");
  });
});
