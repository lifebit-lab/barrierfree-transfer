#!/usr/bin/env node
/* デプロイ前の検査。dist/ に、許諾待ちの資料（東京メトロの公式資料・バリアフリー便利帳）から作った
   データが入っていないことを確かめる。入っていれば失敗させる（デプロイしてはいけない）。

   本番ビルドは開発用データを空のグラフに差し替える（vite.config.js）が、
   設定の変更や取り違えで混ざってもここで止まるよう、配布物そのものを見る。

   実行: node scripts/predeploy-check.mjs        … dist/ を検査
         npm run predeploy                       … ビルドしてから検査 */

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = process.argv[2] ?? join(root, "dist");

/* 配布物に出てはいけない文字列。データにしか現れない形で見る。
   「permission_pending」という語そのものは、画面のコードが「開発用・許諾確認中」と出す判定に使うので、
   配布物に出てよい（検査しない）。「東京メトロ」も、トップの「未対応です」という説明に使う。
   データの値は、JSON では引用符つきで入る（"tokyometro-binran" のように）ので、引用符を含めて見る。 */
const FORBIDDEN = [
  ["便利帳の出典ID", /["'`]tokyometro-binran["'`]/],
  ["メトロの駅ID", /["'`]metro:[^"'`]+["'`]/],
  ["許諾待ちの状態がデータの値として入っている", /reuseStatus["'`]?\s*:\s*["'`]permission_pending["'`]/],
  ["便利帳のURL", /tokyometro\.jp\/safety\/barrierfree/],
];

// 書き起こしに固有の語（出典IDが消されていても見つかるように）
const BOOK_SPECIFIC = ["外苑いちょう並木方面改札", "ヒカリエ方面改札", "スクランブルスクエア方面改札", "神宮球場方面改札"];

if (!existsSync(DIST)) {
  console.error(`NG ${DIST} が無い。先に npm run build を実行してください`);
  process.exit(1);
}

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|json|html|css|webmanifest|map|txt|svg)$/.test(name)) files.push(p);
  }
})(DIST);

const hits = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const [label, re] of [...FORBIDDEN, ...BOOK_SPECIFIC.map((w) => ["書き起こしに固有の語", new RegExp(w)])]) {
    const m = re.exec(text);
    if (m) hits.push(`${relative(root, f)}: ${label}（${m[0].slice(0, 40)}）`);
  }
}

if (hits.length) {
  console.error(`NG 配布物に許諾待ちの資料由来のデータが含まれています（${hits.length}件）。デプロイしないでください`);
  for (const h of hits.slice(0, 20)) console.error(`  - ${h}`);
  process.exit(1);
}
console.log(`OK 配布物（${files.length}ファイル）に許諾待ちの資料由来のデータは含まれていません`);
