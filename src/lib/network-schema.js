import { CONF } from "../tokens";

/* 層A（network.json）の構造検証。
   286駅をGTFSから自動生成するため、存在しない駅を指すエッジなどの参照の壊れが
   静かに経路探索を壊す。構造と参照整合の両方を見る。 */

const LEVELS = Object.keys(CONF);
const MONTH = /^\d{4}-\d{2}$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;

// 緯度経度の取り違え（139を緯度に入れる類）を検出するための日本の範囲
const LAT = [20, 46];
const LON = [122, 154];

const isStr = (v) => typeof v === "string" && v.length > 0;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/* 鮮度の3点セット。駅・乗換の双方に必須（PRD §6） */
function checkFreshness(o, at, push) {
  if (!LEVELS.includes(o.confidence)) push(`${at}: confidence が不正（${o.confidence}）`);
  if (!Array.isArray(o.source) || o.source.length === 0 || !o.source.every(isStr))
    push(`${at}: source が空、または文字列以外を含む`);
  /* 確信度が「情報なし」なら確認日は無くてよい（確認していないので日付が無い）。
     それ以外を名乗るなら、いつ確認したかを必ず示させる。
     未確認の情報に日付を捏造させないための非対称な規則。 */
  if (o.confidence === "unknown") {
    if (o.verifiedAt != null && !MONTH.test(o.verifiedAt))
      push(`${at}: verifiedAt は null か YYYY-MM（${o.verifiedAt}）`);
  } else if (!MONTH.test(o.verifiedAt || "")) {
    push(`${at}: verifiedAt が YYYY-MM 形式でない（${o.verifiedAt}）`);
  }
  if (!(o.stepFree === true || o.stepFree === false || o.stepFree === null))
    push(`${at}: stepFree は true/false/null のいずれか（${o.stepFree}）`);
}

export function validateNetwork(net) {
  const errors = [];
  const push = (m) => errors.push(m);

  if (!net || typeof net !== "object") return { ok: false, errors: ["ネットワークがオブジェクトでない"] };
  for (const k of ["stations", "lines", "edges", "transfers"]) {
    if (net[k] == null) push(`${k} がない`);
  }
  if (errors.length) return { ok: false, errors };

  const { stations, lines, edges, transfers } = net;
  if (!Array.isArray(edges)) push("edges が配列でない");
  if (!Array.isArray(transfers)) push("transfers が配列でない");
  if (errors.length) return { ok: false, errors };

  // 路線
  for (const [id, l] of Object.entries(lines)) {
    const at = `路線 ${id}`;
    if (!isStr(l.name)) push(`${at}: name がない`);
    if (!HEX.test(l.color || "")) push(`${at}: color が6桁HEXでない（${l.color}）`);
    if (!isStr(l.operator)) push(`${at}: operator がない`);
    /* cars は null を許す。三田線（6両と8両）や新宿線（8両と10両）のように
       編成が混在する路線では号車位置を断定できないため、両数を持たせない。
       CarStrip は cars が無いと号車マスを描かない。 */
    if (!(l.cars === null || (Number.isInteger(l.cars) && l.cars >= 1)))
      push(`${at}: cars は正の整数か null（${l.cars}）`);
  }

  // 駅
  for (const [id, s] of Object.entries(stations)) {
    const at = `駅 ${id}`;
    if (!isStr(s.name)) push(`${at}: name がない`);
    if (!isStr(s.kana)) push(`${at}: kana がない`);
    if (!isNum(s.lat) || s.lat < LAT[0] || s.lat > LAT[1]) push(`${at}: lat が日本の範囲外（${s.lat}）`);
    if (!isNum(s.lon) || s.lon < LON[0] || s.lon > LON[1]) push(`${at}: lon が日本の範囲外（${s.lon}）`);
    if (!Array.isArray(s.lines) || s.lines.length === 0) push(`${at}: lines が空`);
    else for (const lid of s.lines) if (!lines[lid]) push(`${at}: 未定義の路線を参照（${lid}）`);
    checkFreshness(s, at, push);

    // 任意項目。入っているなら形式を守らせる
    if (s.stepFreeNote != null && !isStr(s.stepFreeNote)) push(`${at}: stepFreeNote が文字列でない`);
    if (s.platformType != null && !isStr(s.platformType)) push(`${at}: platformType が文字列でない`);
    if (s.tel != null && !isStr(s.tel)) push(`${at}: tel が文字列でない`);
    if (s.codes != null && !(Array.isArray(s.codes) && s.codes.every(isStr)))
      push(`${at}: codes が文字列の配列でない`);
    // EVのみで通れない駅は、なぜ通れないのかを必ず書かせる
    if (s.stepFree === false && !isStr(s.stepFreeNote))
      push(`${at}: stepFree が false なら stepFreeNote で理由を示す`);
  }

  // 区間（参照整合がここの要点）
  edges.forEach((e, i) => {
    const at = `区間[${i}]`;
    if (!stations[e.from]) push(`${at}: 未定義の駅を参照（from=${e.from}）`);
    if (!stations[e.to]) push(`${at}: 未定義の駅を参照（to=${e.to}）`);
    if (e.from === e.to) push(`${at}: from と to が同一（${e.from}）`);
    if (!lines[e.lineId]) push(`${at}: 未定義の路線を参照（${e.lineId}）`);
    else {
      // その路線が両端の駅に乗り入れていなければ、駅と区間のどちらかが誤り
      for (const side of ["from", "to"]) {
        const s = stations[e[side]];
        if (s && !s.lines.includes(e.lineId))
          push(`${at}: ${e[side]} に路線 ${e.lineId} が登録されていない`);
      }
    }
    if (!isNum(e.minutes) || e.minutes <= 0) push(`${at}: minutes が正の数でない（${e.minutes}）`);
  });

  /* 乗換。同一駅内が大半だが、駅名が違う乗換もある
     （都営の 東日本橋〈浅草線〉↔ 馬喰横山〈新宿線〉）。
     そのため乗換は駅ではなく「(駅,路線)の組どうし」を結ぶものとして持つ。 */
  transfers.forEach((t, i) => {
    const at = `乗換[${i}]`;
    for (const [sKey, lKey] of [["fromStation", "fromLine"], ["toStation", "toLine"]]) {
      const st = stations[t[sKey]];
      if (!st) { push(`${at}: 未定義の駅を参照（${sKey}=${t[sKey]}）`); continue; }
      if (!lines[t[lKey]]) push(`${at}: 未定義の路線を参照（${lKey}=${t[lKey]}）`);
      else if (!st.lines.includes(t[lKey]))
        push(`${at}: ${t[sKey]} に路線 ${t[lKey]} が登録されていない`);
    }
    if (t.fromStation === t.toStation && t.fromLine === t.toLine)
      push(`${at}: 出発側と到着側が完全に同一（${t.fromStation}/${t.fromLine}）`);
    if (!isNum(t.minutes) || t.minutes <= 0) push(`${at}: minutes が正の数でない（${t.minutes}）`);
    if (t.distanceM != null && !(isNum(t.distanceM) && t.distanceM > 0))
      push(`${at}: distanceM が正の数でない（${t.distanceM}）`);
    // 距離を実測した乗換は、段差なしかどうかも判定できているはず
    if (t.distanceM != null && t.stepFree === null)
      push(`${at}: 距離を実測しているのに stepFree が未判定`);
    checkFreshness(t, at, push);
  });

  return { ok: errors.length === 0, errors };
}
