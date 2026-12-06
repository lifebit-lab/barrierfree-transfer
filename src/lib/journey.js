import { CONFIDENCE_ORDER } from "./confidence";

/* 経路探索の出力を画面の部品が受け取る形に変換する。

   RideCard は「乗車1回＋降車駅のEV情報」を1枚で見せる作りなので、
   乗車区間に、その直後の乗換（最終区間なら到着駅）の情報を畳み込む。

   号車・ドア・EV位置は platform-ev.json（計画フェーズ3）がある駅だけに入る。
   無い駅では null のまま渡し、断定させない。 */

/** 確信度は弱い方を採る。EV位置が分かっても段差なしが未確認なら強く名乗れない */
function weaker(a, b) {
  const i = CONFIDENCE_ORDER.indexOf(a), j = CONFIDENCE_ORDER.indexOf(b);
  if (i < 0) return b ?? "unknown";
  if (j < 0) return a;
  return i >= j ? a : b;
}

/** EV位置の説明文。データが無いことを濁さずに書く */
function evPlaceText(ev, station, name) {
  if (ev?.text) return ev.text;
  if (station?.stepFree === true)
    return `${name}駅はEVのみで移動できる経路が確認されています。ホーム上のEV位置は未収録・要確認`;
  if (station?.stepFree === false)
    return `${name}駅はEVのみでの移動が確認できていません。駅係員にご確認ください`;
  return `${name}駅のEV情報は未収録・要確認`;
}

export const platformEvKey = (station, lineId) => `${station}:${lineId}`;

/** 報告の対象キー。App と RideCard で同じ値を使うため、ここで一元的に作る */
export const cardTarget = (from, to, lineName, arriveAt) => `${from}→${to}:${lineName}@${arriveAt}`;

/**
 * 経路探索の結果を RideCard 用のカード配列にする。
 * @param net 層A（network.json）
 * @param route findRoute の戻り値
 * @param platformEv 号車推定（未整備なら空でよい）
 */
export function toCards(net, route, platformEv = {}) {
  if (!route?.ok || !net) return [];

  const cards = [];
  const { legs } = route;
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg.kind !== "ride") continue;

    const line = net.lines?.[leg.lineId] ?? {};
    const lineName = line.name ?? leg.lineId;
    const cars = Number.isInteger(line.cars) ? line.cars : null;
    const station = net.stations?.[leg.alightAt] ?? {};

    // 降車駅で次に起きること。乗換なら乗換の鮮度、到着なら駅の鮮度を使う
    const next = legs[i + 1];
    const after = next?.kind === "transfer" ? next : null;
    const basis = after ?? station;

    const ev = platformEv[platformEvKey(leg.alightAt, leg.lineId)] ?? null;
    const ratio = ev?.evPositionRatio;

    cards.push({
      kind: "ride",
      lineId: leg.lineId,
      line: lineName,
      color: line.color ?? "#8A94A3",
      cars,
      dir: `${leg.alightAt}方面`,
      stations: leg.stations,
      boardAt: leg.boardAt,
      arriveAt: leg.alightAt,
      minutes: leg.minutes,

      // 号車は根拠のある駅だけ。無ければ null のまま断定させない
      recommendedCar: ev?.recommendedCar ?? null,
      doorNo: ev?.doorNo ?? null,
      evIndex: typeof ratio === "number" && cars ? ratio * cars : null,
      side: ev?.side ?? "",

      evPlace: evPlaceText(ev, station, leg.alightAt),
      evZone: ev?.zone ?? null,
      evCenterOffsetM: ev?.centerOffsetM ?? null,
      platformLengthM: ev?.platformLengthM ?? null,
      // EV位置と段差なし情報の両方を踏まえ、弱い方で名乗る
      confidence: ev ? weaker(ev.confidence, basis.confidence) : (basis.confidence ?? "unknown"),
      source: basis.source?.length ? basis.source : ["（出典未設定）"],
      verifiedAt: basis.verifiedAt ?? "—",
      stepFree: basis.stepFree ?? null,
      // 駅員対応を事前に相談できるよう、降車駅の連絡先を持ち回る
      tel: station.tel ?? null,

      transferAt: after ? after.station : null,
      // 駅名が違う乗換では、乗車する駅まで徒歩移動が必要
      transferTo: after && after.toStation !== after.station ? after.toStation : null,
      target: cardTarget(route.from, route.to, lineName, leg.alightAt),
    });
  }
  return cards;
}

/** 到着駅まで段差なしで通せたか（最後の根拠で判断する） */
export function arrivalStepFree(net, route) {
  if (!route?.ok) return null;
  const s = net?.stations?.[route.to];
  const anyUnsafe = route.legs.some((l) => l.kind === "transfer" && l.stepFree !== true);
  if (s?.stepFree === true && !anyUnsafe) return true;
  if (s?.stepFree === false || anyUnsafe) return false;
  return null;
}

/* 乗換の段差なしが確認できていないときの警告。
   PRD §10 の方針どおり経路は出し、駅員対応の依頼手順を添える。
   「確認できていない」と「段差がある」を言い分けることが肝心。 */
export function transferWarning(card) {
  if (!card?.transferAt) return null;
  if (card.stepFree === false)
    return { severe: true, title: "この乗換は段差なしでの移動ができません" };
  if (card.stepFree === null)
    return { severe: false, title: "この乗換が段差なしで通れるか確認できていません" };
  if (card.confidence === "needs_check" || card.confidence === "unknown")
    return { severe: false, title: "この乗換の段差なし情報は古い可能性があります" };
  return null;
}
