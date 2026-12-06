/* 駅の絞り込み検索。286駅から選ぶため、固定リストではなく入力で絞る。

   駅名と読みの両方で引けるようにする。「おおてまち」でも「大手」でも当たらないと、
   漢字が出てこないときや読みしか分からないときに詰む。 */

/** カタカナをひらがなに寄せる（どちらで打っても当たるように） */
const toHiragana = (s) =>
  s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

const norm = (s) => toHiragana(String(s ?? "").trim().toLowerCase());

/** network.json の駅を検索しやすい配列にする */
export const stationList = (net) =>
  Object.entries(net?.stations ?? {}).map(([id, s]) => ({
    id, name: s.name, kana: s.kana, lines: s.lines,
  }));

/**
 * 前方一致を部分一致より上に出す。読みは任意（未整備の駅でも名前で引ける）。
 * @returns {{matches: Array, total: number}} total は絞り込み前の該当件数
 */
export function searchStations(stations, query, limit = 8) {
  const q = norm(query);
  if (!q) return { matches: [], total: 0 };

  const hits = [];
  for (const s of stations ?? []) {
    const name = norm(s.name);
    const kana = norm(s.kana);
    let rank = -1;
    if (name.startsWith(q) || (kana && kana.startsWith(q))) rank = 0;
    else if (name.includes(q) || (kana && kana.includes(q))) rank = 1;
    if (rank >= 0) hits.push({ station: s, rank });
  }

  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      String(a.station.kana ?? a.station.name).localeCompare(
        String(b.station.kana ?? b.station.name), "ja",
      ),
  );
  return { matches: hits.slice(0, limit).map((h) => h.station), total: hits.length };
}
