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
  if (!MONTH.test(o.verifiedAt || "")) push(`${at}: verifiedAt が YYYY-MM 形式でない（${o.verifiedAt}）`);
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
    if (!Number.isInteger(l.cars) || l.cars < 1) push(`${at}: cars が正の整数でない（${l.cars}）`);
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

  // 同一駅内の乗換
  transfers.forEach((t, i) => {
    const at = `乗換[${i}]`;
    const s = stations[t.station];
    if (!s) push(`${at}: 未定義の駅を参照（${t.station}）`);
    if (t.fromLine === t.toLine) push(`${at}: fromLine と toLine が同一（${t.fromLine}）`);
    for (const side of ["fromLine", "toLine"]) {
      if (!lines[t[side]]) push(`${at}: 未定義の路線を参照（${side}=${t[side]}）`);
      else if (s && !s.lines.includes(t[side]))
        push(`${at}: ${t.station} に路線 ${t[side]} が登録されていない`);
    }
    if (!isNum(t.minutes) || t.minutes <= 0) push(`${at}: minutes が正の数でない（${t.minutes}）`);
    checkFreshness(t, at, push);
  });

  return { ok: errors.length === 0, errors };
}
