import { describe, it, expect } from "vitest";
import { planJourney } from "../journeyPlan";
import { validateStationGraph } from "../model/validate";
import { emptyGraph } from "../model/types";
import { routeSteps } from "../stationView";
import prodGraph from "../../data/station-graph.json";
import network from "../../data/network.json";

/* 地上から地上までの行程。架空の「検証線」（甲－乙－丙の3駅）で、判定の分かれ目を1つずつ押さえる。

     甲（終点）  乙（相対式2ホーム）  丙（終点）
     T01         T02                  T03

   乙には号車の違うEVが2基ある（1号車付近→出口X1、3号車付近→出口X2）。
   甲には3号車付近のEVで出る経路（出口X1）と、EVを使わず歩く経路（出口X2・号車不明）がある。 */

const SRC = ["s"];
function mini() {
  const g = emptyGraph();
  g.sources.push({ id: "s", title: "検証", publisher: "検証", url: null, publishedAt: null, effectiveDate: null, checkedAt: "2026-10-27", reuseStatus: "permission_confirmed" });
  g.lines.push({ id: "metro:T", name: "検証線", operator: "検証鉄道", color: "#112233", sourceIds: SRC });
  const node = (stationId, id, kind, name, extra = {}) =>
    g.nodes.push({ id, stationId, kind, name, confidence: "official_documented", sourceIds: SRC, ...extra });
  const seg = (stationId, id, a, b, extra = {}) =>
    g.segments.push({ id, stationId, fromNodeId: a, toNodeId: b, bidirectional: true, mode: "elevator", stepFreeStatus: "confirmed", confidence: "official_documented", sourceIds: SRC, ...extra });
  const station = (name, no, plats) => {
    const id = `metro:${name}`;
    g.stations.push({ id, name, nameKana: name, operator: "検証鉄道", lineIds: ["metro:T"], codes: [`T0${no}`], sourceIds: SRC });
    for (const [n, dirs] of plats) {
      g.platforms.push({ id: `${name}:p${n}`, stationId: id, lineId: "metro:T", directions: dirs, sourceIds: SRC });
      node(id, `${name}:n${n}`, "platform", `${n}番線ホーム`, { platformId: `${name}:p${n}` });
    }
    return id;
  };
  // エレベーター。号車を渡すと、stops のうちホームについて乗車位置を作る
  const ev = (stationId, key, stops, car = null) => {
    node(stationId, key, "elevator", `EV ${key}`);
    stops.forEach((s, i) => seg(stationId, `${key}:${i}`, key, s));
    if (car == null) return;
    for (const stop of stops.filter((x) => x.includes(":n"))) {
      const platformId = stop.replace(":n", ":p");
      const p = g.platforms.find((x) => x.id === platformId);
      p.directions.forEach((direction, k) => g.boardingPositions.push({
        id: `${key}:bp:${stop}:${k}`, platformId, direction, targetNodeId: key, carNumberFromFront: car, positionHint: null,
        directionAssumption: { carOneEnd: "甲方面" }, formationAssumption: { cars: 4 }, confidence: "official_documented", sourceIds: SRC,
      }));
    }
  };
  const gate = (st, id) => node(st, id, "gate", id);
  const exit = (st, id) => node(st, id, "exit", `${id}出入口`);

  const 甲 = station("甲", 1, [[0, ["丙方面"]]]);
  gate(甲, "甲g1"); gate(甲, "甲g2"); exit(甲, "甲x1"); exit(甲, "甲x2");
  ev(甲, "甲ev1", ["甲:n0", "甲g1"], 3);
  ev(甲, "甲ev2", ["甲g1", "甲x1"]);
  seg(甲, "甲walk", "甲:n0", "甲g2", { mode: "walk" });
  ev(甲, "甲ev3", ["甲g2", "甲x2"]);

  const 乙 = station("乙", 2, [[1, ["甲方面"]], [2, ["丙方面"]]]);
  gate(乙, "乙g1"); gate(乙, "乙g2"); exit(乙, "乙x1"); exit(乙, "乙x2");
  ev(乙, "乙ev1", ["乙:n1", "乙:n2", "乙g1"], 1);
  ev(乙, "乙ev2", ["乙:n1", "乙:n2", "乙g2"], 3);
  ev(乙, "乙ev3", ["乙g1", "乙x1"]);
  ev(乙, "乙ev4", ["乙g2", "乙x2"]);
  // 1番線ホームにだけ着くEV（2号車付近）。2番線ホームからは、線路を越えないと使えない
  gate(乙, "乙g3"); exit(乙, "乙x3");
  ev(乙, "乙ev5", ["乙:n1", "乙g3"], 2);
  ev(乙, "乙ev6", ["乙g3", "乙x3"]);

  const 丙 = station("丙", 3, [[0, ["甲方面"]]]);
  gate(丙, "丙g"); exit(丙, "丙x");
  ev(丙, "丙ev1", ["丙:n0", "丙g"], 2);
  ev(丙, "丙ev2", ["丙g", "丙x"]);
  return g;
}

const g = mini();
const plan = (from, to, opts) => planJourney(g, network, `metro:${from}`, `metro:${to}`, opts);
const exits = (j) => j.itineraries.map((i) => i.arrival.exitNodeId);
const byExit = (j, x) => j.itineraries.find((i) => i.arrival.exitNodeId === x);
const names = (graph, route) => routeSteps(graph, route).map((s) => (s.via ? "[EV]" : s.place.name));

describe("検証用データ", () => {
  it("構造の検証を通る（テストの前提）", () => {
    expect(validateStationGraph(g).errors).toEqual([]);
  });
});

describe("同じ路線の駅どうし", () => {
  it("駅ナンバリングの並びで乗車区間を作り、向きと終点を決める", () => {
    const j = plan("丙", "甲");
    expect(j.legs).toHaveLength(1);
    expect(j.legs[0]).toMatchObject({ kind: "ride", boardName: "丙", alightName: "甲", stationNames: ["丙", "乙", "甲"], terminalName: "甲" });
  });

  it("駅間の所要時間は持たない（資料に無い）", () => {
    expect(plan("乙", "甲").legs[0].minutes).toBeNull();
  });

  it("逆向きでも終点が逆になる", () => {
    expect(plan("甲", "丙").legs[0]).toMatchObject({ stationNames: ["甲", "乙", "丙"], terminalName: "丙" });
  });
});

describe("号車をそろえる", () => {
  it("乗る号車と同じ号車のエレベーターから入る経路を選ぶ", () => {
    const j = plan("乙", "甲");
    const best = j.itineraries[0];
    expect(best.boardCar).toBe(3);
    expect(best.sameCar).toBe(true);
    // 3号車付近のEV（乙ev2）→ 乙g2 → 乙x2 から入る
    expect(best.departure.exitNodeId).toBe("乙x2");
    expect(names(g, best.departure)).toEqual(["乙x2出入口", "[EV]", "乙g2", "[EV]", "1番線ホーム"]);
  });

  it("同じ号車が無ければ最も近い号車の設備を選び、ホームを歩くことを知らせる", () => {
    const j = plan("甲", "乙");
    const it1 = byExit(j, "乙x1"); // 到着駅で1号車付近のEVから出る
    expect(it1.boardCar).toBe(1);
    expect(it1.sameCar).toBe(false);
    expect(it1.warnings).toContainEqual({ type: "walk_on_platform", from: 3, to: 1 });
  });

  it("号車が分からない出口（EVを使わず歩く経路）では、号車を断定しない", () => {
    const j = plan("乙", "甲");
    const walk = byExit(j, "甲x2");
    expect(walk.boardCar).toBeNull();
    expect(walk.sameCar).toBeNull();
    expect(walk.warnings.map((w) => w.type)).toContain("no_car");
  });

  it("同じ号車で入れる行程を先に並べる", () => {
    const j = plan("乙", "甲");
    expect(j.itineraries[0].sameCar).toBe(true);
    expect(j.itineraries.at(-1).sameCar).not.toBe(true);
  });
});

describe("同じ出口の行程は1つにまとめる", () => {
  /* 終点の駅（ホームが複数ある）で降りると、どちらのホームも降りる候補になり、
     同じ出口へ向かう行程が重複する。1つにまとめ、よい方（号車が分かる・区間が少ない・確度が強い）を残す。 */
  it("同じ出口へ向かう行程を重複させない", () => {
    for (const [from, to] of [["乙", "甲"], ["甲", "乙"], ["丙", "乙"], ["乙", "丙"]]) {
      const ids = plan(from, to).itineraries.map((i) => i.arrival.exitNodeId);
      expect(ids, `${from}→${to}`).toEqual([...new Set(ids)]);
    }
  });

  it("まとめるとき、号車が分かる方を残す", () => {
    // 甲は終点で、降りるホームが方面に合わず全ホームが候補。出口X1へは、号車が分かる経路がある
    const j = plan("乙", "甲");
    expect(byExit(j, "甲x1").boardCar).toBe(3);
  });

  it("まとめるとき、号車が分かる方を残す（号車が分からない方を残さない）", () => {
    // 乙の出口X1へ、1番線ホームは号車が分かるEV（乙ev1・1号車付近）で、2番線ホームは号車を載せていない歩く経路で行ける。
    // 降りる側の方面が合わない終点では両方が候補になる。号車が分かる方を残す
    const h = mini();
    h.platforms = h.platforms.map((p) => (p.id.startsWith("乙") ? { ...p, directions: ["丙方面"] } : p));
    h.boardingPositions = h.boardingPositions.filter((b) => !(b.targetNodeId === "乙ev1" && b.platformId === "乙:p2"));
    h.segments = h.segments.filter((x) => x.id !== "乙ev1:1"); // 2番線ホームとEVを結ぶ区間を外し、別の歩く経路に置き換える
    h.segments.push({
      id: "乙walk", stationId: "metro:乙", fromNodeId: "乙:n2", toNodeId: "乙g1", bidirectional: true, mode: "walk",
      stepFreeStatus: "confirmed", confidence: "official_documented", sourceIds: ["s"],
    });
    const j = planJourney(h, network, "metro:甲", "metro:乙");
    const x1 = j.itineraries.filter((i) => i.arrival.exitNodeId === "乙x1");
    expect(x1).toHaveLength(1);
    expect(x1[0].boardCar).toBe(1);
  });

  it("号車が分かる行程を、分からない行程より先に並べる", () => {
    const j = plan("乙", "甲");
    const cars = j.itineraries.map((i) => i.boardCar != null);
    expect(cars).toEqual([...cars].sort((a, b) => b - a));
    expect(cars.some((c) => c) && cars.some((c) => !c)).toBe(true);
  });

  it("両方のホームから同じ出口へ行けるとき、どちらかを残す（同じ出口が2回出ない）", () => {
    // 乙の2つのホームは、どちらもEVで出口へ行ける。降りる側の方面が合わない終点では両方が候補になる
    const h = mini();
    h.platforms = h.platforms.map((p) => (p.id.startsWith("乙") ? { ...p, directions: ["丙方面"] } : p));
    const ids = planJourney(h, network, "metro:甲", "metro:乙").itineraries.map((i) => i.arrival.exitNodeId);
    expect(ids).toEqual([...new Set(ids)]);
  });
});

describe("号車の根拠（なぜその号車か）", () => {
  it("1号車の向き・編成両数・確度を添える", () => {
    const best = plan("乙", "甲").itineraries[0];
    expect(best.carBasis).toEqual({
      carOneEnd: "甲方面", cars: 4, formations: [{ cars: 4, car: best.boardCar }], confidence: "official_documented", sourceIds: ["s"],
    });
  });

  it("号車が分からない出口には根拠も無い", () => {
    expect(byExit(plan("乙", "甲"), "甲x2").carBasis).toBeNull();
  });

  it("出発側の号車の位置（設備のノード）も返す", () => {
    const best = plan("乙", "甲").itineraries[0];
    expect(best.departureEv).toBe("乙ev2");
    expect(best.arrivalEv).toBe("甲ev1");
  });
});

describe("ホームの選び方", () => {
  it("進む向きに合うホームから乗る", () => {
    expect(plan("乙", "甲").itineraries[0].departure.platformNodeId).toBe("乙:n1");
    expect(plan("乙", "丙").itineraries[0].departure.platformNodeId).toBe("乙:n2");
  });

  it("終点で折り返すホームは、方面が合わなくても使う", () => {
    // 甲のホームは「丙方面」。甲に着く列車の向き（甲方面）とは書き方が合わない
    const j = plan("乙", "甲");
    expect(j.alightPlatformMatched).toBe(false);
    expect(j.itineraries.length).toBeGreaterThan(0);
  });

  it("降りる駅で進む向きのホームに合う場合は、そのホームの号車だけを見る", () => {
    const j = plan("甲", "乙");
    expect(j.alightPlatformMatched).toBe(true);
    expect(j.itineraries.map((i) => i.boardCar).sort()).toEqual([1, 3]);
  });

  it("降りるホームにしか着かない設備だけを使う（反対側のホームを通り抜けない）", () => {
    // 甲→乙 は2番線ホームに着く。1番線ホームだけに着く乙ev5 は使えない
    expect(exits(plan("甲", "乙"))).not.toContain("乙x3");
    // 丙→乙 は1番線ホームに着く。乙ev5（2号車付近）から出られる
    const j = plan("丙", "乙");
    expect(byExit(j, "乙x3").boardCar).toBe(2);
  });

  it("出口へ行く道が無いとき、反対側のホームを通って出口へ行く経路を作らない", () => {
    // 乙の1番線ホームと2番線ホームは、EV（乙ev1・乙ev2）が両方に着く。出口行きのEV（乙ev3・乙ev4）を止めると、
    // 2番線ホームから出る道は、1番線ホームへ回って乙ev5 を使うものしか残らない。線路を越える経路は作らない
    const stop = { blockedNodeIds: ["乙ev3", "乙ev4"] };
    expect(plan("乙", "丙", stop).itineraries.every((i) => i.departure === null)).toBe(true); // 入る側
    expect(plan("甲", "乙", stop).itineraries).toEqual([]); // 降りる側（2番線ホームに着く）
  });

  it("入るときも、乗るホームにしか着かない設備だけを使う", () => {
    // 乙→甲 は1番線ホームから乗る。ほかのEVが止まっていても、2号車付近の乙ev5 から入れる
    const open = plan("乙", "甲", { blockedNodeIds: ["乙ev1", "乙ev2"] });
    expect(open.itineraries[0].departure.exitNodeId).toBe("乙x3");
    // 乙→丙 は2番線ホームから乗る。1番線ホームだけに着く乙ev5 は使えず、入る経路が無くなる
    const shut = plan("乙", "丙", { blockedNodeIds: ["乙ev1", "乙ev2"] });
    expect(shut.itineraries.every((i) => i.departure === null)).toBe(true);
  });
});

describe("停止中の設備（指示書10）", () => {
  it("止まっているEVから入る経路を選ばない", () => {
    const j = plan("乙", "甲", { blockedNodeIds: ["乙ev2"] });
    const best = j.itineraries.find((i) => i.boardCar === 3);
    // 3号車付近のEVが止まったので、最も近い号車（2号車付近の乙ev5）に切り替わる
    expect(best.departure.exitNodeId).toBe("乙x3");
    expect(best.sameCar).toBe(false);
    expect(best.warnings).toContainEqual({ type: "walk_on_platform", from: 2, to: 3 });
  });

  it("入れる経路が無くなったら、無いと言う（代替できるとは言わない）", () => {
    const j = plan("乙", "甲", { blockedNodeIds: ["乙ev1", "乙ev2", "乙ev5"] });
    for (const it of j.itineraries) {
      expect(it.departure).toBeNull();
      expect(it.warnings.map((w) => w.type)).toContain("no_entry");
      expect(it.status).toBe("partially_confirmed");
    }
  });

  it("降りる駅で出られる経路が無くなれば、行程は空になる", () => {
    expect(plan("乙", "甲", { blockedNodeIds: ["甲ev1", "甲ev3"] }).itineraries).toEqual([]);
  });
});

describe("確度と状態（指示書7）", () => {
  it("全区間が公式資料に記載なら、確認済みで公式資料に記載", () => {
    const best = plan("乙", "甲").itineraries[0];
    expect(best.status).toBe("confirmed");
    expect(best.confidence).toBe("official_documented");
  });

  it("推定の区間を含む行程は、推定情報まで下がる", () => {
    const h = mini();
    h.segments.find((s) => s.id === "甲walk").confidence = "estimated";
    const j = planJourney(h, network, "metro:乙", "metro:甲");
    expect(byExit(j, "甲x2").confidence).toBe("estimated");
    expect(byExit(j, "甲x1").confidence).toBe("official_documented");
  });

  it("出発駅だけが推定なら、行程全体は推定情報、到着駅のホームから出口までは公式資料に記載", () => {
    const h = mini();
    for (const s of h.segments) if (s.stationId === "metro:乙") s.confidence = "estimated";
    const j = planJourney(h, network, "metro:乙", "metro:甲");
    expect(byExit(j, "甲x1").confidence).toBe("estimated");
    expect(byExit(j, "甲x1").arrivalConfidence).toBe("official_documented");
  });

  it("段差なく通れるか分からない区間を含む行程は、確認済みと言わず、その旨の警告を付ける", () => {
    const h = mini();
    h.segments.find((s) => s.id === "甲walk").stepFreeStatus = "unknown";
    const j = planJourney(h, network, "metro:乙", "metro:甲");
    expect(byExit(j, "甲x2").status).toBe("partially_confirmed");
    expect(byExit(j, "甲x2").warnings.map((w) => w.type)).toContain("step_free_unknown");
    expect(byExit(j, "甲x1").status).toBe("confirmed");
    expect(byExit(j, "甲x1").warnings.map((w) => w.type)).not.toContain("step_free_unknown");
  });

  it("特殊設備を通るなら利用条件を添える（車椅子のみ）", () => {
    const h = mini();
    const s = h.segments.find((x) => x.id === "甲ev2:1");
    Object.assign(s, { mode: "wheelchair_escalator", stepFreeStatus: "conditional", conditions: "駅係員の対応が必要", bidirectional: true });
    const wheel = planJourney(h, network, "metro:乙", "metro:甲", { profile: "wheel" });
    expect(byExit(wheel, "甲x1").conditions).toEqual(["駅係員の対応が必要"]);
    const baby = planJourney(h, network, "metro:乙", "metro:甲", { profile: "baby" });
    expect(byExit(baby, "甲x1")).toBeUndefined();
  });
});

describe("案内できないとき（理由を返す。推測でつなげない）", () => {
  it("存在しない駅", () => {
    expect(planJourney(g, network, "metro:無", "metro:甲")).toEqual({ ok: false, reason: "unknown_station" });
  });

  it("同じ駅", () => {
    expect(plan("甲", "甲")).toEqual({ ok: false, reason: "same" });
  });

  it("事業者をまたぐ（駅どうしのつながりのデータが無い）", () => {
    const h = mini();
    h.stations.push({ id: "toei:丁", name: "丁", nameKana: "丁", operator: "都", lineIds: ["metro:T"], codes: ["T09"], sourceIds: SRC });
    expect(planJourney(h, network, "toei:丁", "metro:甲")).toEqual({ ok: false, reason: "cross_operator" });
  });

  it("同じ事業者でも路線が違えば乗換が要る（データが無いので案内しない）", () => {
    const h = mini();
    h.lines.push({ id: "metro:U", name: "別線", operator: "検証鉄道", color: "#445566", sourceIds: SRC });
    h.stations.push({ id: "metro:戊", name: "戊", nameKana: "戊", operator: "検証鉄道", lineIds: ["metro:U"], codes: ["U01"], sourceIds: SRC });
    expect(planJourney(h, network, "metro:甲", "metro:戊")).toEqual({ ok: false, reason: "no_shared_line" });
  });

  it("駅ナンバリングが無ければ、並びが分からないので案内しない", () => {
    const h = mini();
    delete h.stations.find((s) => s.name === "乙").codes;
    expect(planJourney(h, network, "metro:甲", "metro:乙")).toEqual({ ok: false, reason: "no_station_order" });
  });

  it("進む向きに合うホームが無い駅は案内しない", () => {
    const h = mini();
    h.platforms = h.platforms.filter((p) => !p.id.startsWith("乙"));
    h.nodes = h.nodes.filter((n) => n.kind !== "platform" || !n.id.startsWith("乙"));
    expect(planJourney(h, network, "metro:乙", "metro:甲")).toEqual({ ok: false, reason: "no_platform" });
  });
});

describe("都営どうし（本番データ・乗換あり）", () => {
  const toei = (a, b, opts) => planJourney(prodGraph, network, `toei:${a}`, `toei:${b}`, opts);

  it("同じ路線なら乗車1回。号車の根拠は無いので号車は出さない", () => {
    const j = toei("馬込", "浅草橋");
    expect(j.ok).toBe(true);
    expect(j.legs.map((l) => l.kind)).toEqual(["ride"]);
    expect(j.legs[0].minutes).toBeGreaterThan(0);
    for (const it of j.itineraries) {
      expect(it.boardCar).toBeNull();
      expect(it.warnings.map((w) => w.type)).toContain("no_car");
    }
  });

  it("出発駅の入り方と、到着駅の出口がつながる（地上→ホーム、ホーム→地上）", () => {
    const [it] = toei("馬込", "浅草橋").itineraries;
    expect(names(prodGraph, it.departure).at(0)).toMatch(/出入口$/);
    expect(names(prodGraph, it.departure).at(-1)).toBe("ホーム");
    expect(names(prodGraph, it.arrival).at(0)).toBe("ホーム");
    expect(names(prodGraph, it.arrival).at(-1)).toMatch(/出入口$/);
  });

  it("乗換があれば乗換を挟み、全体を確認済みとは言わない", () => {
    const j = toei("馬込", "本郷三丁目");
    expect(j.legs.map((l) => l.kind)).toEqual(["ride", "transfer", "ride"]);
    expect(j.legs[1].station).toBe("大門");
    for (const it of j.itineraries) {
      expect(it.status).toBe("partially_confirmed");
      expect(it.warnings.map((w) => w.type)).toContain("transfer_route_not_detailed");
    }
  });

  it("乗換の段差なしが未確認なら、そう警告する", () => {
    const j = toei("馬込", "本郷三丁目");
    const unconfirmed = j.legs.find((l) => l.kind === "transfer").stepFree !== true;
    const types = j.itineraries[0].warnings.map((w) => w.type);
    expect(types.includes("transfer_unconfirmed")).toBe(unconfirmed);
  });

  it("経路の無い駅（出口までの経路が未登録）でも落ちず、行程は空になる", () => {
    const j = toei("馬込", "西高島平");
    expect(j.ok).toBe(true);
    expect(j.itineraries).toEqual([]);
  });
});

describe("2つの路線が共通する駅どうし（銀座線と日比谷線の銀座・上野など）", () => {
  /* 甲と丙は、検証線（甲－乙－丙）と、甲と丙を直接結ぶ別線（U）の両方に乗り入れる。
     先に登録された路線ではなく、途中の駅が少ない路線を選ぶ。 */
  const twoLines = () => {
    const h = mini();
    h.lines.push({ id: "metro:U", name: "直通線", operator: "検証鉄道", color: "#778899", sourceIds: ["s"] });
    for (const [name, code] of [["甲", "U01"], ["丙", "U02"]]) {
      const st = h.stations.find((x) => x.name === name);
      st.lineIds.push("metro:U"); st.codes.push(code);
      h.platforms.push({ id: `${name}:U:p0`, stationId: `metro:${name}`, lineId: "metro:U", directions: ["甲方面", "丙方面"], sourceIds: ["s"] });
      h.nodes.push({ id: `${name}:U:n0`, stationId: `metro:${name}`, kind: "platform", name: "Uホーム", platformId: `${name}:U:p0`, confidence: "official_documented", sourceIds: ["s"] });
    }
    return h;
  };

  it("途中の駅が少ない路線を選ぶ", () => {
    const j = planJourney(twoLines(), network, "metro:甲", "metro:丙");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineId).toBe("metro:U");
    expect(j.legs[0].stationNames).toEqual(["甲", "丙"]);
  });

  it("逆向きでも同じ路線を選ぶ", () => {
    expect(planJourney(twoLines(), network, "metro:丙", "metro:甲").legs[0].lineId).toBe("metro:U");
  });

  it("共通する路線が1つなら、その路線（これまでどおり）", () => {
    expect(plan("甲", "乙").legs[0].lineId).toBe("metro:T");
  });
});
