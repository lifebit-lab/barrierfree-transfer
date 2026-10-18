import { describe, it, expect } from "vitest";
import ev from "../../data/platform-ev.json";
import net from "../../data/network.json";
import { toCards, platformEvKey } from "../journey";
import { findRoute } from "../route";

const entries = Object.entries(ev.stations);

/* 大江戸線12駅のEV位置。号車番号は出さない（1号車がどちら側かが
   公開データに無く、主軸の向きは幾何計算では決まらないため）。 */

describe("収録範囲", () => {
  it("大江戸線12駅を収録している", () => {
    expect(entries).toHaveLength(12);
    for (const [key, v] of entries) {
      expect(key).toBe(platformEvKey(v.station, "E"));
      expect(v.lineId).toBe("E");
    }
  });

  it("収録した駅が network.json に実在する", () => {
    for (const [, v] of entries) {
      expect(net.stations[v.station], v.station).toBeDefined();
      expect(net.stations[v.station].lines, v.station).toContain("E");
    }
  });
});

describe("号車を断定しない", () => {
  it("号車・ドア番号を持たない", () => {
    for (const [, v] of entries) {
      expect(v.recommendedCar, v.station).toBeNull();
      expect(v.doorNo, v.station).toBeNull();
    }
  });

  it("断定できない理由を記録している", () => {
    expect(ev._generated.caveat).toContain("1号車がどちら側か");
  });

  it("カードに号車が入らない（CarStripが断定しない）", () => {
    const r = findRoute(net, "新橋", "六本木", "wheel");
    for (const c of toCards(net, r, ev.stations)) expect(c.recommendedCar).toBeNull();
  });
});

describe("位置の算出", () => {
  it("ホーム長が8両編成（約132m）と整合する", () => {
    for (const [, v] of entries) {
      expect(v.platformLengthM, v.station).toBeGreaterThanOrEqual(110);
      expect(v.platformLengthM, v.station).toBeLessThanOrEqual(170);
    }
  });

  it("駅内のEV位置のばらつきが小さい（代表値にできる）", () => {
    for (const [, v] of entries) expect(v.spread, v.station).toBeLessThan(0.15);
  });

  it("ホーム内にあるEVだけ帯の目印に使う", () => {
    for (const [, v] of entries) {
      if (v.zone === "outside") expect(v.evPositionRatio, v.station).toBeNull();
      else {
        expect(v.evPositionRatio, v.station).toBeGreaterThanOrEqual(0);
        expect(v.evPositionRatio, v.station).toBeLessThanOrEqual(1);
      }
    }
  });

  it("中央からの距離はホーム長の半分を超えない（ホーム内の駅）", () => {
    for (const [, v] of entries) {
      if (v.zone === "outside") continue;
      expect(v.centerOffsetM, v.station).toBeLessThanOrEqual(v.platformLengthM / 2 + 1);
    }
  });

  it("大半の駅でEVはホーム中央付近にある", () => {
    const center = entries.filter(([, v]) => v.zone === "center");
    expect(center.length).toBeGreaterThanOrEqual(8);
  });

  it("ホーム外のEVはその旨を明示する", () => {
    const outside = entries.filter(([, v]) => v.zone === "outside");
    for (const [, v] of outside) {
      expect(v.text, v.station).toContain("ホームの外");
      expect(v.text, v.station).toContain("歩く必要");
    }
  });
});

describe("出典と鮮度", () => {
  it("全駅に出典と確認日がある", () => {
    for (const [, v] of entries) {
      expect(v.source.length, v.station).toBeGreaterThan(0);
      expect(v.source[0], v.station).toContain("国土交通省");
      expect(v.verifiedAt, v.station).toMatch(/^\d{4}-\d{2}$/);
      expect(v.confidence, v.station).toBe("estimated");
    }
  });

  it("公開終了の期限を記録している", () => {
    expect(ev._generated.attribution.expires).toContain("2027-03-12");
  });
});

describe("カードへの反映", () => {
  const cardFor = (from, to, station) =>
    toCards(net, findRoute(net, from, to, "wheel"), ev.stations)
      .find((c) => c.arriveAt === station);

  it("収録駅ではEV位置の説明が入る", () => {
    const c = cardFor("新橋", "六本木", "六本木");
    expect(c.evPlace).toContain("ホームの外");
    expect(c.evZone).toBe("outside");
  });

  it("中央付近の駅では中央からの距離を示す", () => {
    const c = cardFor("新橋", "赤羽橋", "赤羽橋");
    expect(c.evZone).toBe("center");
    expect(c.evPlace).toContain("ほぼ中央");
    expect(c.evCenterOffsetM).toBeGreaterThanOrEqual(0);
  });

  it("EV位置が未収録の駅では未収録と示す", () => {
    // 新橋は浅草線のみで構内データが無い
    const c = cardFor("西馬込", "新橋", "新橋");
    expect(c.evZone).toBeNull();
    expect(c.evPlace).toContain("未収録");
  });

  it("段差なしが確認できていない駅では駅係員への確認を促す", () => {
    // 泉岳寺は改札〜ホーム階が階段昇降機で stepFree: false
    const c = cardFor("西馬込", "泉岳寺", "泉岳寺");
    expect(c.evPlace).toContain("駅係員");
  });

  it("段差なしが未確認の駅ではEV位置が分かっても強く名乗らない", () => {
    // 確信度は弱い方を採る
    const weak = structuredClone(net);
    weak.stations["六本木"].confidence = "unknown";
    weak.stations["六本木"].stepFree = null;
    const c = toCards(weak, findRoute(weak, "新橋", "六本木", "wheel"), ev.stations)
      .find((x) => x.arriveAt === "六本木");
    expect(c.confidence).toBe("unknown");
  });
});
