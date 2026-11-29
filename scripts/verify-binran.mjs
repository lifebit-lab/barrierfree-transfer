#!/usr/bin/env node
// 書き起こし（data-src/binran/<路線>.json）の誤字を、PDFの文字データと突き合わせて見つける。
// アイコン（EVかESか）は文字データに無いので、この検査では分からない。拡大画像で目視する。
//
//   文字データを作る: osascript -l JavaScript scripts/binran-tool.js <pdf> text <ページ...> > <文字データ.json>
//   実行: node scripts/verify-binran.mjs data-src/binran/<路線>.json <文字データ.json>
//
// 見つからない項目が出たら、次を確かめる（誤検知が多い）。
//   ・「2a、2b出入口」「A、B、D出入口」のように、便利帳が出入口をまとめて書いている形
//   ・ふりがなが漢字の間に割り込んでいる駅名（「青山一丁め目」など）
import { readFileSync } from "node:fs";

const [, , bookPath, textPath] = process.argv;
if (!bookPath || !textPath) {
  console.error("使い方: node scripts/verify-binran.mjs <書き起こし.json> <文字データ.json>");
  process.exit(2);
}
const pages = JSON.parse(readFileSync(textPath, "utf8"));
const book = JSON.parse(readFileSync(bookPath, "utf8"));
// 空白・全角半角・波ダッシュ・中黒の揺れをそろえる
const norm = (s) => s.normalize("NFKC").replace(/[\s　]+/g, "").replace(/[〜~～]/g, "〜").replace(/[·・]/g, "・");
const text = Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, norm(v)]));

let checked = 0;
let miss = 0;
const need = (st, what, val) => {
  checked++;
  if (!(text[st.pdfPage] ?? "").includes(norm(val))) {
    miss++;
    console.log(`  見つからない ${st.name} [${what}] ${val}`);
  }
};

for (const st of book.stations) {
  if (st.tel) need(st, "電話", st.tel);
  // 駅名は、ふりがなが割り込むので、漢字を1字ずつ含むかで見る
  checked++;
  if (![...st.name].every((c) => (text[st.pdfPage] ?? "").includes(norm(c)))) {
    miss++;
    console.log(`  見つからない ${st.name} [駅名]`);
  }
  const toks = new Set();
  for (const r of st.ev) for (const t of r.to) toks.add(t);
  for (const w of st.walk ?? []) { toks.add(w.a); toks.add(w.b); }
  for (const l of st.stairLift ?? []) { toks.add(l.a); toks.add(l.b); }
  for (const w of st.wces ?? []) { toks.add(w.from); toks.add(w.to); }
  for (const t of toks) {
    const i = t.indexOf(":");
    const [k, v] = [t.slice(0, i), t.slice(i + 1)];
    if (k === "g") need(st, "改札", v.split("@")[0].split(" ").at(-1).replace(/\(エレベーター専用\)/, ""));
    else if (k === "x") need(st, "出入口", `${/^([^()]+)/.exec(v)[1]}出入口`);
    else if (k === "xn") need(st, "出口", v.split("@")[0]);
    else if (k === "v") need(st, "途中階", v);
  }
  for (const r of st.ev) for (const g of r.groups ?? []) {
    if (g.car == null) continue;
    // 編成ごとの号車（{両数: 号車}）は「10両編成8号車」の形で探す
    if (typeof g.car === "object") for (const [cars, n] of Object.entries(g.car)) need(st, "号車", `${cars}両編成${n}号車`);
    else need(st, "号車", `${g.car}号車付近`);
  }
}
console.log(`確認した項目 ${checked}／見つからなかった項目 ${miss}`);
