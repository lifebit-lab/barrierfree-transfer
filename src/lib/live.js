/* 層C（当日だけ変わる情報）の正規化ロジック。
   取得はサーバ側（functions/api/live.js）、判定はここ。純粋関数なのでテストできる。

   扱うもの:
     運行情報  … ODPT 都営 odpt:TrainInformation（CC BY 4.0）
     EV点検    … 東京都「都営地下鉄各駅エレベーター点検・工事日程データ」（CC BY） */

/** 路線コード（CSVの「路線コード」列）→ network.json の路線ID */
const LINE_BY_CODE = { A: "A", I: "I", S: "S", E: "E" };
/** ODPTの路線ID → network.json の路線ID */
const LINE_BY_ODPT = {
  "odpt.Railway:Toei.Asakusa": "A",
  "odpt.Railway:Toei.Mita": "I",
  "odpt.Railway:Toei.Shinjuku": "S",
  "odpt.Railway:Toei.Oedo": "E",
};

/* 点検日は日本の日付で書かれている。サーバはUTCで動くため、
   そのまま getDate() すると日本時間の朝9時までが前日扱いになる。 */
export function jstDateKey(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${jst.getUTCFullYear()}/${p(jst.getUTCMonth() + 1)}/${p(jst.getUTCDate())}`;
}

/** CSVの1行を分解する（設置場所に読点が入るため引用符に対応） */
export function splitCsvLine(line) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** EV点検CSVを正規化する。壊れた行は捨てて、取れた分だけ返す */
export function parseEvInspections(csvText) {
  const lines = String(csvText ?? "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = splitCsvLine(lines[0].replace(/^﻿/, "")).map((h) => h.trim());
  const idx = (name) => head.indexOf(name);
  const [cLineCode, cStation, cEvId, cFloors, cPlace, cDate, cFrom, cTo, cRoute] = [
    "路線コード", "駅名_日本語", "エレベータID", "停止階", "設置場所",
    "点検日", "点検開始時間", "点検終了時間", "バリアフリー1ルート用",
  ].map(idx);
  if (cStation < 0 || cDate < 0) return []; // 列構成が変わったら黙って誤らない

  const out = [];
  for (const line of lines.slice(1)) {
    const r = splitCsvLine(line);
    const station = (r[cStation] ?? "").trim();
    const date = (r[cDate] ?? "").trim();
    if (!station || !date) continue;
    out.push({
      station,
      lineId: LINE_BY_CODE[(r[cLineCode] ?? "").trim()] ?? null,
      evId: (r[cEvId] ?? "").trim() || null,
      floors: (r[cFloors] ?? "").trim() || null,
      // 全角空白で桁合わせされている行がある
      place: (r[cPlace] ?? "").replace(/[\s　]+/g, " ").trim() || null,
      date,
      from: (r[cFrom] ?? "").trim() || null,
      to: (r[cTo] ?? "").trim() || null,
      // 段差なし経路に含まれるEVかどうか。止まると経路そのものが断たれる
      stepFreeRoute: (r[cRoute] ?? "").trim().toUpperCase() === "TRUE",
    });
  }
  return out;
}

/** 指定日に点検で止まるEVを返す */
export const evOutagesOn = (records, dateKey) =>
  (records ?? []).filter((r) => r.date === dateKey);

/** ODPTの運行情報を正規化する */
export function parseTrainInformation(json) {
  if (!Array.isArray(json)) return [];
  const out = [];
  for (const t of json) {
    const lineId = LINE_BY_ODPT[t?.["odpt:railway"]];
    if (!lineId) continue; // 地下鉄4路線以外（都電・日暮里舎人）は対象外
    const text = t["odpt:trainInformationText"];
    out.push({
      lineId,
      text: (typeof text === "object" ? text?.ja : text) ?? null,
      status: t["odpt:trainInformationStatus"]
        ? (typeof t["odpt:trainInformationStatus"] === "object"
            ? t["odpt:trainInformationStatus"].ja
            : t["odpt:trainInformationStatus"])
        : null,
      updatedAt: t["dc:date"] ?? null,
    });
  }
  return out;
}

/**
 * 経路に関わる駅のEV停止だけを取り出す。
 * 画面は経路上の駅しか気にしないため、ここで絞ってから渡す。
 */
export function outagesForStations(outages, stationNames) {
  const want = new Set(stationNames ?? []);
  return (outages ?? []).filter((o) => want.has(o.station));
}

/** 運行情報に平常でないものが含まれるか（バナーの出し分けに使う） */
export const hasDisruption = (trains) =>
  (trains ?? []).some((t) => t.text && !/平常|１５分以上の遅延はありません|15分以上の遅延はありません/.test(t.text));

/* EV停止が段差なし経路にどう影響するかを区分する。
   「地上〜改札」と「改札〜ホーム」の両方が止まると、地上からホームまで
   EVで通せない。片方だけなら別経路が残っている可能性がある。
   断定を避けつつ、重さの違いを画面に出せるようにする。 */
export function classifyOutages(outages) {
  const sf = (outages ?? []).filter((o) => o.stepFreeRoute);
  if (!sf.length) return (outages ?? []).length ? "other" : "none";
  const platform = sf.some((o) => /ホーム/.test(o.place ?? ""));
  const gate = sf.some((o) => /地上|出入口/.test(o.place ?? ""));
  if (platform && gate) return "route-broken";
  return "segment";
}

/** 停止時間帯をまとめて1つの文言にする（同じ時間帯が並ぶため） */
export function outageHours(outages) {
  const spans = [...new Set((outages ?? []).filter((o) => o.from && o.to).map((o) => `${o.from}〜${o.to}`))];
  return spans.length ? spans.join("、") : null;
}
