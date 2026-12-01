import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateStationGraph } from "../lib/model/validate";
import { mergeGraphs, pendingRecordIds, stripPending } from "../lib/model/gate";
import { planJourney } from "../lib/journeyPlan";
import { routeSteps } from "../lib/stationView";
import prod from "../data/station-graph.json";
import network from "../data/network.json";

/* 東京メトロの開発用データ（便利帳から作った、許諾待ちのもの）の検査。
   データは Git に入れていない（src/data/station-graph.pending.json）ので、無い環境では飛ばす。
   手元で node scripts/build-metro-graph.mjs を実行したあとに、書き起こしの誤りや生成の不具合を見つける。 */

const path = fileURLToPath(new URL("../data/station-graph.pending.json", import.meta.url));
const has = existsSync(path);
const pending = has ? JSON.parse(readFileSync(path, "utf8")) : null;
const merged = has ? mergeGraphs(prod, pending) : null;

describe.runIf(has)("東京メトロの開発用データ", () => {
  it("単独でも、本番データと合わせても、構造の検証を通る", () => {
    expect(validateStationGraph(pending).errors).toEqual([]);
    expect(validateStationGraph(merged).errors).toEqual([]);
  });

  it("すべてが許諾待ちの出典に依存している（本番ゲートで全部外れる）", () => {
    const { graph } = stripPending(merged);
    expect(graph.stations).toHaveLength(prod.stations.length);
    for (const ids of Object.values(pendingRecordIds(graph))) expect(ids.size).toBe(0);
  });

  it("号車には、1号車の向きと編成両数の前提がすべてある", () => {
    for (const b of pending.boardingPositions) {
      expect(b.directionAssumption?.carOneEnd, b.id).toBeTruthy();
      expect(b.formationAssumption?.cars, b.id).toBeGreaterThanOrEqual(b.carNumberFromFront);
    }
  });

  it("乗換駅は、路線と駅ナンバリングが両方そろう（大手町は4路線、銀座・霞ケ関・表参道・飯田橋・永田町・池袋・渋谷は3路線、ほかは2路線）", () => {
    for (const [name, n] of [["大手町", 4], ["銀座", 3], ["霞ケ関", 3], ["表参道", 3], ["飯田橋", 3], ["永田町", 3], ["赤坂見附", 2], ["上野", 2], ["日本橋", 2], ["茅場町", 2], ["国会議事堂前", 2], ["日比谷", 2], ["北千住", 2], ["池袋", 3], ["渋谷", 3], ["青山一丁目", 2], ["九段下", 2], ["三越前", 2], ["市ケ谷", 2], ["溜池山王", 2], ["後楽園", 2], ["四ツ谷", 2], ["千川", 2], ["要町", 2], ["新宿三丁目", 2], ["明治神宮前", 2]]) {
      const s = pending.stations.find((x) => x.name === name);
      expect(s.lineIds.length, name).toBe(n);
      expect(s.codes.length, name).toBe(n);
    }
  });

  it("同じ名前の改札・ホームは、路線ごとに別のノードになる（同じ場所と決めつけない）", () => {
    const gates = pending.nodes.filter((n) => n.stationId === "metro:赤坂見附" && n.name === "赤坂見附方面改札");
    expect(gates).toHaveLength(2);
    expect(new Set(gates.map((n) => n.id)).size).toBe(2);
  });

  it("番号つきの出入口は、駅で1つにまとまる（路線によらず同じ出入口）", () => {
    const exitsA = pending.nodes.filter((n) => n.stationId === "metro:赤坂見附" && n.kind === "exit" && n.name === "10出入口(ベルビー赤坂内)");
    expect(exitsA).toHaveLength(1);
  });

  it("エスカレーターを段差なしの区間にしていない", () => {
    expect(pending.segments.filter((s) => s.mode === "escalator")).toEqual([]);
  });

  it("階段昇降機・車いす対応エスカレーターは条件付き", () => {
    for (const s of pending.segments.filter((x) => ["stair_lift", "wheelchair_escalator"].includes(x.mode))) {
      expect(s.stepFreeStatus, s.id).toBe("conditional");
      expect(s.conditions, s.id).toBeTruthy();
    }
  });

  it("ホームから出る経路は、反対側のホームを通らない", () => {
    const kind = new Map(pending.nodes.map((n) => [n.id, n.kind]));
    const seg = new Map(pending.segments.map((s) => [s.id, s]));
    for (const r of pending.exitRoutes.filter((x) => kind.get(x.fromNodeId) === "platform")) {
      let cur = r.fromNodeId;
      for (const id of r.segmentIds) {
        const s = seg.get(id);
        cur = s.fromNodeId === cur ? s.toNodeId : s.fromNodeId;
        if (cur !== r.exitNodeId) expect(kind.get(cur) === "platform", r.id).toBe(false);
      }
    }
  });
});

describe.runIf(has)("推定でつないだ区間", () => {
  it("推定でつないだ区間は、段差なく通れるか分からない（unknown）とし、資料にある区間は確認済みのまま", () => {
    const walks = pending.segments.filter((s) => s.id.includes(":walk:"));
    for (const s of walks) expect(s.stepFreeStatus, s.id).toBe(s.confidence === "estimated" ? "unknown" : "confirmed");
    expect(walks.some((s) => s.confidence === "estimated")).toBe(true);
    expect(walks.some((s) => s.confidence !== "estimated")).toBe(true);
  });

  it("推定でつないだ区間を通る行程は確認済みと言わず、通らない行程は確認済みのまま（東西線の大手町）", () => {
    const j = planJourney(merged, network, "metro:竹橋", "metro:大手町", { profile: "baby", lineId: "metro:T" });
    const byExit = Object.fromEntries(j.itineraries.map((i) => [merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name, i]));
    expect(byExit["B1a出入口(永楽ビル)"].status).toBe("partially_confirmed");
    expect(byExit["B1a出入口(永楽ビル)"].warnings.map((w) => w.type)).toContain("step_free_unknown");
    expect(byExit["B2c出入口(オアゾビル)"].status).toBe("confirmed");
    expect(byExit["B2c出入口(オアゾビル)"].warnings.map((w) => w.type)).not.toContain("step_free_unknown");
  });

  it("利用者向けの言い回しで書き、文末の句点は画面が足すので付けない", () => {
    const notes = pending.segments.filter((s) => s.confidence === "estimated").map((s) => s.note);
    expect(notes.length).toBeGreaterThan(0);
    for (const n of notes) {
      expect(n, n).toBeTruthy();
      expect(n, n).not.toMatch(/EV|◎|つない/);
      expect(n, n).not.toMatch(/。$/);
    }
  });
});

describe.runIf(has)("行程（東京メトロ・開発用データ）", () => {
  const plan = (from, to, profile = "baby") => planJourney(merged, network, `metro:${from}`, `metro:${to}`, { profile });
  const text = (j, i) => routeSteps(merged, i).map((s) => (s.via ? "[EV]" : s.place.name));

  it("外苑前→渋谷：6号車のEVでそろう（出発も到着も6号車付近）", () => {
    const j = plan("外苑前", "渋谷");
    expect(j.ok).toBe(true);
    const best = j.itineraries[0];
    expect(best.boardCar).toBe(6);
    expect(best.sameCar).toBe(true);
    expect(text(j, best.departure)).toEqual(["4a出入口", "[EV]", "外苑いちょう並木方面改札", "[EV]", "1番線ホーム"]);
    expect(text(j, best.arrival)).toEqual(["ホーム", "[EV]", "明治通り方面改札", "地上(明治通り方面改札)"]);
    expect(best.carBasis).toMatchObject({ carOneEnd: "渋谷方面", cars: 6 });
  });

  it("丸ノ内線の号車は、荻窪方面の端が1号車", () => {
    const j = plan("新宿三丁目", "赤坂見附");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ丸ノ内線");
    for (const it of j.itineraries.filter((x) => x.carBasis)) expect(it.carBasis).toMatchObject({ carOneEnd: "荻窪方面", cars: 6 });
  });

  it("乗換駅の銀座でも、2つの路線のホームを取り違えない", () => {
    // 銀座線の渋谷→銀座：銀座線のホームに降りる（丸ノ内線の3号車付近のEVを使わない）
    const j = plan("渋谷", "銀座");
    const arrivals = j.itineraries.map((i) => i.arrival.fromNodeId);
    expect(arrivals.every((id) => id.includes(":G:"))).toBe(true);
    const k = plan("新宿", "銀座");
    expect(k.itineraries.map((i) => i.arrival.fromNodeId).every((id) => id.includes(":M:"))).toBe(true);
  });

  it("日比谷線：北千住方面の端が1号車・7両編成", () => {
    const j = plan("六本木", "恵比寿");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ日比谷線");
    for (const it of j.itineraries.filter((x) => x.carBasis)) expect(it.carBasis).toMatchObject({ carOneEnd: "北千住方面", cars: 7 });
  });

  it("東西線：西船橋方面の端が1号車・10両編成", () => {
    const j = plan("竹橋", "大手町");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ東西線");
    const withCar = j.itineraries.filter((x) => x.carBasis);
    expect(withCar.length).toBeGreaterThan(0);
    for (const it of withCar) expect(it.carBasis).toMatchObject({ carOneEnd: "西船橋方面", cars: 10 });
  });

  it("東西線と共通する駅どうしは、東西線を使う（日本橋→茅場町）。銀座線とも共通なら駅の数が少ない方（日本橋→銀座は銀座線）", () => {
    expect(plan("日本橋", "茅場町").legs[0].lineName).toBe("東京メトロ東西線");
    expect(plan("日本橋", "銀座").legs[0].lineName).toBe("東京メトロ銀座線");
  });

  it("便利帳に書かれた階段昇降機は、車椅子で使えるが、ベビーカーでは案内しない（飯田橋のA3）", () => {
    const stairLift = (j) => j.itineraries.filter((i) => i.arrival.segmentIds.some((id) => id.includes(":sl:")));
    expect(stairLift(plan("神楽坂", "飯田橋", "wheel")).length).toBeGreaterThan(0);
    expect(stairLift(plan("神楽坂", "飯田橋", "baby"))).toEqual([]);
  });

  it("銀座線と日比谷線が共通する駅どうしは、駅の数が少ない路線を使う（上野→銀座は銀座線、上野→八丁堀は日比谷線）", () => {
    expect(plan("上野", "銀座").legs[0].lineName).toBe("東京メトロ銀座線");
    expect(plan("上野", "築地").legs[0].lineName).toBe("東京メトロ日比谷線");
  });

  it("便利帳に書かれた階段昇降機は、車椅子で使えるが、ベビーカーでは案内しない（八丁堀）", () => {
    const wheel = plan("築地", "八丁堀", "wheel");
    const stairLift = (j) => j.itineraries.filter((i) => i.arrival.segmentIds.some((id) => id.includes(":sl:")));
    expect(wheel.itineraries.length).toBeGreaterThan(0);
    expect(wheel.itineraries[0].conditions.join()).toContain("階段昇降機");
    expect(stairLift(plan("築地", "八丁堀", "baby"))).toEqual([]);
  });

  it("千代田線：代々木上原方面の端が1号車・10両編成", () => {
    const j = plan("乃木坂", "赤坂");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ千代田線");
    const withCar = j.itineraries.filter((x) => x.carBasis);
    expect(withCar.length).toBeGreaterThan(0);
    for (const it of withCar) expect(it.carBasis).toMatchObject({ carOneEnd: "代々木上原方面", cars: 10 });
  });

  it("千代田線の北綾瀬（10両と3両が混在）と代々木上原（便利帳に号車が無い）には、号車を作らない", () => {
    for (const name of ["北綾瀬", "代々木上原"]) {
      const ids = new Set(pending.platforms.filter((p) => p.stationId === `metro:${name}`).map((p) => p.id));
      expect(ids.size, name).toBeGreaterThan(0);
      expect(pending.boardingPositions.filter((b) => ids.has(b.platformId)), name).toEqual([]);
    }
  });

  it("千代田線の表参道は、北青山方面改札(エレベーター口)と北青山方面改札を同じ改札と推定してつなぐ（推定情報と示す）", () => {
    const j = plan("乃木坂", "表参道");
    expect(j.ok).toBe(true);
    const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
    expect(exits).toEqual(["オーク表参道"]);
    expect(j.itineraries[0].confidence).toBe("estimated");
    expect(j.itineraries[0].boardCar).toBe(5);
  });

  it("地下鉄成増は、東上線成増駅方面改札と改札階3出入口付近のEVを推定でつなぐ（有楽町線・副都心線とも、推定情報と示す）", () => {
    for (const lineId of ["metro:Y", "metro:F"]) {
      const j = planJourney(merged, network, "metro:平和台", "metro:地下鉄成増", { profile: "baby", lineId });
      expect(j.ok, lineId).toBe(true);
      const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
      expect(exits, lineId).toEqual(["エレベーター専用口"]);
      expect(j.itineraries[0].confidence, lineId).toBe("estimated");
    }
  });

  it("有楽町線の飯田橋は、飯田橋方面改札と中央改札を推定でつなぐ（推定情報と示す）", () => {
    const j = plan("江戸川橋", "飯田橋");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ有楽町線");
    const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
    expect(exits).toEqual(["エレベーター専用口"]);
    expect(j.itineraries[0].confidence).toBe("estimated");
    expect(j.itineraries[0].boardCar).toBe(2);
  });

  it("有楽町線の有楽町は、エレベーター専用改札とJR有楽町駅方面改札を推定でつなぐ（推定情報と示す）", () => {
    const j = plan("桜田門", "有楽町");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ有楽町線");
    const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
    expect(exits).toEqual(["D7出入口"]);
    expect(j.itineraries[0].confidence).toBe("estimated");
    expect(j.itineraries[0].boardCar).toBe(4);
  });

  it("銀座線の京橋は、エレベーター専用改札を銀座方面改札・明治屋方面改札の両方と推定でつなぐ（推定情報と示す）", () => {
    const j = plan("銀座", "京橋");
    expect(j.ok).toBe(true);
    const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
    expect(exits.sort()).toEqual(["2出入口(相互館110タワー)", "3出入口(東京スクエアガーデン)", "8出入口(京橋エドグラン)"]);
    for (const i of j.itineraries) expect(i.confidence).toBe("estimated");
    expect(j.itineraries[0].boardCar).toBe(3);
  });

  it("銀座線の三越前は、室町三丁目方面改札と三越方面改札を推定でつなぐ（推定情報と示す）", () => {
    const j = plan("神田", "三越前");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ銀座線");
    const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
    expect(exits.sort()).toEqual(["A5出入口", "A7出入口"]);
    for (const i of j.itineraries) expect(i.confidence).toBe("estimated");
    expect(j.itineraries[0].boardCar).toBe(6);
  });

  it("日比谷線の上野は、どちらのホームからも昭和通り南方面改札階のEVへ推定でつなぐ（推定情報と示す）", () => {
    for (const [from, car] of [["仲御徒町", 7], ["入谷", 4]]) {
      const j = plan(from, "上野");
      expect(j.legs[0].lineName, from).toBe("東京メトロ日比谷線");
      const exits = j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name);
      expect(exits.sort(), from).toEqual(["5a出入口", "エレベーター専用口"]);
      for (const i of j.itineraries) expect(i.confidence, from).toBe("estimated");
      expect(j.itineraries[0].boardCar, from).toBe(car);
    }
  });

  it("日比谷線の三ノ輪は、それぞれのホームのEVをそのホーム側の改札と推定でつなぎ、反対側へは渡らない", () => {
    const side = (id) => id.split("@").at(-1);
    const toward = plan("入谷", "三ノ輪");
    expect(toward.itineraries.map((i) => side(i.arrival.exitNodeId))).toEqual(["北千住方面ホーム側"]);
    expect(toward.itineraries[0].confidence).toBe("estimated");
    expect(toward.itineraries[0].boardCar).toBe(7);
    expect(plan("南千住", "三ノ輪").itineraries.map((i) => side(i.arrival.exitNodeId))).toEqual(["中目黒方面ホーム側"]);
    expect(plan("三ノ輪", "入谷").itineraries.map((i) => side(i.departure.exitNodeId))).toEqual(["中目黒方面ホーム側"]);
    expect(plan("三ノ輪", "南千住").itineraries.map((i) => side(i.departure.exitNodeId))).toEqual(["北千住方面ホーム側"]);
    // ホームごとに分けた改札も、画面に出す名前は便利帳の呼び名のまま
    const gates = merged.nodes.filter((n) => n.id.startsWith("metro:三ノ輪:H:g:三ノ輪交差点方面改札@"));
    expect(gates.map((n) => n.name)).toEqual(["三ノ輪交差点方面改札", "三ノ輪交差点方面改札"]);
  });

  it("丸ノ内線の池袋は、中央通路西改札と中央通路東改札を推定でつなぐ（推定情報と示す）", () => {
    const j = plan("新大塚", "池袋");
    expect(j.legs[0].lineName).toBe("東京メトロ丸ノ内線");
    expect(j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name)).toEqual(["34出入口"]);
    expect(j.itineraries[0].confidence).toBe("estimated");
    expect(j.itineraries[0].boardCar).toBe(6);
  });

  it("丸ノ内線の荻窪・新大塚は、どちらの改札へ行けるか書かれていないので、両方の改札と推定でつなぐ（推定情報と示す）", () => {
    for (const [from, to, want] of [["南阿佐ケ谷", "荻窪", ["南口b", "西口"]], ["茗荷谷", "新大塚", ["1出入口", "2出入口"]], ["池袋", "新大塚", ["1出入口", "2出入口"]]]) {
      const j = plan(from, to);
      expect(j.legs[0].lineName, to).toBe("東京メトロ丸ノ内線");
      expect(j.itineraries.map((i) => merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name).sort(), `${from}→${to}`).toEqual(want);
      for (const i of j.itineraries) expect(i.confidence, to).toBe("estimated");
    }
  });

  it("副都心線の渋谷は、「宮益東改札」と「宮益坂東改札」を同じ改札と推定でつなぐ（20a出入口だけ推定情報と示す）", () => {
    const j = planJourney(merged, network, "metro:明治神宮前", "metro:渋谷", { profile: "baby", lineId: "metro:F" });
    const byExit = Object.fromEntries(j.itineraries.map((i) => [merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name, i.confidence]));
    expect(byExit["20a出入口"]).toBe("estimated");
    expect(byExit["21出入口"]).toBe("official_documented");
  });

  it("千代田線の北綾瀬は、南口改札と南改札・北口改札と北改札を同じ改札と推定でつなぐ（推定情報と示す）", () => {
    const byExit = Object.fromEntries(plan("綾瀬", "北綾瀬").itineraries.map((i) => [merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name, i.confidence]));
    expect(byExit).toEqual({ "地上": "official_documented", "エレベーター専用口": "estimated", "1出入口": "estimated" });
  });

  it("丸ノ内線の後楽園は、春日通り方面改札と春日通り方面改札階を推定でつなぐ（6出入口だけ推定情報と示す）", () => {
    const j = planJourney(merged, network, "metro:本郷三丁目", "metro:後楽園", { profile: "baby", lineId: "metro:M" });
    const byExit = Object.fromEntries(j.itineraries.map((i) => [merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name, i.confidence]));
    expect(byExit).toEqual({ "B1出入口(メトロ・エム後楽園)": "official_documented", "6出入口": "estimated" });
  });

  it("有楽町線の市ケ谷は、市谷八幡方面改札と市谷八幡方面改札階を推定でつなぐ（市谷八幡方面側だけ推定情報と示す）", () => {
    const byExit = Object.fromEntries(plan("麹町", "市ケ谷").itineraries.map((i) => [i.arrival.exitNodeId.split("@").at(-1), [i.confidence, i.boardCar]]));
    expect(byExit).toEqual({ "市谷八幡方面改札": ["estimated", 10], "市谷田町方面改札": ["official_documented", 1] });
  });

  it("東西線の大手町は、西改札と西改札(丸の内仲通り)を推定でつなぐ（B1a・B1bだけ推定情報と示す）", () => {
    const j = planJourney(merged, network, "metro:竹橋", "metro:大手町", { profile: "baby", lineId: "metro:T" });
    const byExit = Object.fromEntries(j.itineraries.map((i) => [merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name, i.confidence]));
    expect(byExit).toEqual({
      "B2c出入口(オアゾビル)": "official_documented", "OOTEMORI": "official_documented",
      "B1a出入口(永楽ビル)": "estimated", "B1b出入口(丸の内テラス)": "estimated",
    });
  });

  it("有楽町線：和光市方面の端が1号車・10両編成", () => {
    const j = plan("江戸川橋", "護国寺");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ有楽町線");
    const withCar = j.itineraries.filter((x) => x.carBasis);
    expect(withCar.length).toBeGreaterThan(0);
    for (const it of withCar) expect(it.carBasis).toMatchObject({ carOneEnd: "和光市方面", cars: 10 });
  });

  it("有楽町線の銀座一丁目：幅のある号車（①ホームの7〜8号車付近）は断定せず、②ホームの8号車付近だけを使う", () => {
    const platform = (n) => pending.platforms.find((p) => p.stationId === "metro:銀座一丁目" && p.id.endsWith(`:p${n}`)).id;
    const cars = (n) => pending.boardingPositions.filter((b) => b.platformId === platform(n)).map((b) => b.carNumberFromFront);
    expect(cars(1)).toEqual([]);
    expect(cars(2)).toEqual([8]);
  });

  it("半蔵門線：押上方面の端が1号車・10両編成", () => {
    const j = plan("水天宮前", "清澄白河");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ半蔵門線");
    const withCar = j.itineraries.filter((x) => x.carBasis);
    expect(withCar.length).toBeGreaterThan(0);
    for (const it of withCar) expect(it.carBasis).toMatchObject({ carOneEnd: "押上方面", cars: 10 });
  });

  it("半蔵門線の大手町：地上へは改札間の階段昇降機を通るので、車椅子では案内し、ベビーカーでは案内しない", () => {
    const wheel = plan("三越前", "大手町", "wheel");
    expect(wheel.legs[0].lineName).toBe("東京メトロ半蔵門線");
    expect(wheel.itineraries.length).toBeGreaterThan(0);
    expect(wheel.itineraries.every((i) => i.arrival.segmentIds.some((id) => id.includes(":Z:sl:")))).toBe(true);
    expect(plan("三越前", "大手町", "baby").itineraries).toEqual([]);
  });

  it("南北線（8両と6両が混在）は、編成ごとに号車を作る", () => {
    const at = (station) => {
      const ids = new Set(pending.platforms.filter((p) => p.id.startsWith(`metro:${station}:N:`)).map((p) => p.id));
      return pending.boardingPositions.filter((b) => ids.has(b.platformId))
        .map((b) => `${b.formationAssumption.cars}:${b.carNumberFromFront}`);
    };
    expect(new Set(at("永田町"))).toEqual(new Set(["8:8", "6:6"]));
    expect(new Set(at("目黒"))).toEqual(new Set(["8:5", "6:4"]));
    expect(new Set(at("東大前"))).toEqual(new Set(["8:6", "6:6"]));
    // 「5〜6号車」「1・2号車」と幅がある駅は断定しない
    expect(at("駒込")).toEqual([]);
    expect(at("王子")).toEqual([]);
  });

  it("南北線の行程は、編成ごとの号車を示す", () => {
    const j = plan("溜池山王", "永田町");
    expect(j.legs[0].lineName).toBe("東京メトロ南北線");
    const best = j.itineraries[0];
    expect(best.boardCar).toBe(8);
    expect(best.carBasis).toMatchObject({ carOneEnd: "赤羽岩淵方面", formations: [{ cars: 8, car: 8 }, { cars: 6, car: 6 }] });
  });

  it("南北線でホームを歩くときは、差が大きい編成で知らせる", () => {
    // 白金台は両編成とも1号車、白金高輪は8両5号車・6両4号車
    const best = plan("白金台", "白金高輪").itineraries.find((i) => i.boardCar != null);
    expect(best.sameCar).toBe(false);
    expect(best.warnings).toContainEqual({ type: "walk_on_platform", from: 1, to: 5, cars: 8 });
  });

  it("どの編成でも歩く区間が同じなら、編成を添えない", () => {
    // 本駒込は両編成とも2号車、東大前は両編成とも6号車
    const best = plan("本駒込", "東大前").itineraries.find((i) => i.boardCar != null);
    expect(best.warnings).toContainEqual({ type: "walk_on_platform", from: 2, to: 6 });
  });

  it("副都心線は、1号車が和光市方面の端で、10両・8両それぞれの号車を示す", () => {
    const j = plan("北参道", "明治神宮前");
    expect(j.legs[0].lineName).toBe("東京メトロ副都心線");
    const best = j.itineraries[0];
    expect(best.boardCar).toBe(6);
    expect(best.carBasis).toMatchObject({ carOneEnd: "和光市方面", formations: [{ cars: 10, car: 6 }, { cars: 8, car: 5 }] });
  });

  it("有楽町線と同じホームの和光市〜小竹向原からも、副都心線の行程を案内する", () => {
    const j = plan("平和台", "渋谷");
    expect(j.ok).toBe(true);
    expect(j.legs[0].lineName).toBe("東京メトロ副都心線");
    expect(j.itineraries.find((i) => i.boardCar != null).carBasis.formations).toEqual([{ cars: 10, car: 5 }, { cars: 8, car: 5 }]);
  });

  it("有楽町線は、副都心線の8両編成も止まる和光市〜小竹向原だけ8両の号車を持つ", () => {
    const at = (station) => {
      const ids = new Set(pending.platforms.filter((p) => p.id.startsWith(`metro:${station}:Y:`)).map((p) => p.id));
      return new Set(pending.boardingPositions.filter((b) => ids.has(b.platformId)).map((b) => `${b.formationAssumption.cars}:${b.carNumberFromFront}`));
    };
    expect(at("氷川台")).toEqual(new Set(["10:5", "8:3", "10:7", "8:5"]));
    expect(at("平和台")).toEqual(new Set(["10:4", "8:4"]));
    expect(at("千川")).toEqual(new Set(["10:4"]));
  });

  it("雑司が谷の2出入口へは、車いすなら車いす対応エスカレーターで行ける（ベビーカーでは行かない）", () => {
    const to2 = (profile) => plan("西早稲田", "雑司が谷", profile).itineraries.filter((i) => i.arrival.exitNodeId === "metro:雑司が谷:x:2");
    expect(to2("wheel").length).toBeGreaterThan(0);
    expect(to2("wheel")[0].arrival.segmentIds.some((id) => id.includes(":F:wces:"))).toBe(true);
    expect(to2("baby")).toEqual([]);
  });

  it("雑司が谷の2つの中二階を同じ場所と推定でつなぐ（車いすだけエレベーター口へ行け、推定情報と示す）", () => {
    const exits = (profile) => Object.fromEntries(plan("西早稲田", "雑司が谷", profile).itineraries.map((i) => [merged.nodes.find((n) => n.id === i.arrival.exitNodeId).name, i.confidence]));
    expect(exits("wheel")["エレベーター口"]).toBe("estimated");
    expect(exits("baby")).toEqual({ "1出入口": "official_documented" });
  });

  it("駅数が同じ路線のうち、路線を選ぶ前は確かさの強い案内の路線を出す（永田町→飯田橋は、推定の有楽町線より公式資料の南北線）", () => {
    for (const [a, b] of [["永田町", "飯田橋"], ["飯田橋", "永田町"]]) {
      const j = plan(a, b);
      expect(j.lineOptions, `${a}→${b}`).toEqual(expect.arrayContaining(["metro:N", "metro:Y"]));
      expect(j.legs[0].lineId, `${a}→${b}`).toBe("metro:N");
      expect(j.itineraries[0].confidence, `${a}→${b}`).toBe("official_documented");
      // 有楽町線を選べば、推定の案内（同じ号車でそろう）になる
      expect(planJourney(merged, network, `metro:${a}`, `metro:${b}`, { profile: "baby", lineId: "metro:Y" }).itineraries[0].confidence).toBe("estimated");
    }
  });

  it("駅数が同じ路線が2つあれば、路線を選べる（指定した路線のホーム・号車で案内する）", () => {
    const j = plan("和光市", "池袋");
    expect(j.lineOptions).toEqual(["metro:F", "metro:Y"]);
    const y = planJourney(merged, network, "metro:和光市", "metro:池袋", { profile: "baby", lineId: "metro:Y" });
    expect(y.legs[0].lineName).toBe("東京メトロ有楽町線");
    expect(y.lineOptions).toEqual(["metro:F", "metro:Y"]);
    expect(y.itineraries.find((i) => i.boardCar != null).carBasis.formations).toEqual([{ cars: 10, car: 3 }]);
    const f = planJourney(merged, network, "metro:和光市", "metro:池袋", { profile: "baby", lineId: "metro:F" });
    expect(f.itineraries.find((i) => i.boardCar != null).carBasis.formations).toEqual([{ cars: 10, car: 8 }, { cars: 8, car: 6 }]);
    // 駅数が違う路線（同じ駅数の候補に無い路線）を指定しても使わない
    expect(planJourney(merged, network, "metro:銀座", "metro:日比谷", { lineId: "metro:G" }).lineOptions).toBeNull();
  });

  it("路線を指定しなければ、案内のよい路線を選ぶ（九段下→大手町は、ベビーカーなら東西線）", () => {
    // 半蔵門線の大手町は、階段昇降機を通らないと地上へ出られない
    expect(plan("九段下", "大手町").legs[0].lineName).toBe("東京メトロ東西線");
    expect(plan("九段下", "大手町").itineraries.length).toBeGreaterThan(0);
    const z = planJourney(merged, network, "metro:九段下", "metro:大手町", { profile: "baby", lineId: "metro:Z" });
    expect(z.legs[0].lineName).toBe("東京メトロ半蔵門線");
    expect(z.itineraries).toEqual([]);
  });

  it("路線が違う駅どうしは、乗換のデータが無いので案内しない", () => {
    expect(plan("渋谷", "新宿")).toEqual({ ok: false, reason: "no_shared_line" });
  });

  it("東京メトロと都営をまたぐ行程は案内しない", () => {
    expect(planJourney(merged, network, "toei:新橋", "metro:銀座", {})).toEqual({ ok: false, reason: "cross_operator" });
  });

  it("便利帳に号車が無い出口は、号車を断定しない", () => {
    const j = plan("外苑前", "渋谷");
    const noCar = j.itineraries.find((i) => i.boardCar == null);
    expect(noCar.warnings.map((w) => w.type)).toContain("no_car");
  });
});
