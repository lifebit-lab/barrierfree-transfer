#!/usr/bin/env node
/* 駅構内データの検証と本番ゲートの検査（指示書12.2の手順4〜6・13.1）。

   src/data/station-graph.json         本番に入れるデータ（許諾済み・独自調査のみ）
   src/data/station-graph.pending.json 許諾待ちのデータ（開発ビルドだけが読む）

   本番データに許諾待ちの出典が1つでも混ざっていたら失敗させる。
   ビルドの前に必ず通す（package.json の build）。 */

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateStationGraph } from "../src/lib/model/validate.js";
import { pendingRecordIds, pendingSourceIds, mergeGraphs } from "../src/lib/model/gate.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// 引数で差し替えられる（検査そのものを試すため）
const PROD = process.argv[2] ?? join(root, "src/data/station-graph.json");
const PENDING = process.argv[3] ?? join(root, "src/data/station-graph.pending.json");

const load = (p) => JSON.parse(readFileSync(p, "utf8"));
let failed = false;
const fail = (title, errors) => {
  failed = true;
  console.error(`NG ${title}（${errors.length}件）`);
  for (const e of errors.slice(0, 50)) console.error(`  - ${e}`);
  if (errors.length > 50) console.error(`  …ほか${errors.length - 50}件`);
};

if (!existsSync(PROD)) {
  console.log(`本番データ未作成（${PROD}）。検査対象なし`);
  process.exit(0);
}

const prod = load(PROD);
const r = validateStationGraph(prod);
if (r.ok) console.log("OK 本番データの構造・参照・経路の連続性");
else fail("本番データの検証", r.errors);

// 本番ゲート：許諾待ちの出典も、それに依存するレコードも1件も無いこと
const pendingSrc = [...pendingSourceIds(prod)];
const pendingRec = Object.entries(pendingRecordIds(prod)).flatMap(([k, ids]) => [...ids].map((id) => `${k}: ${id}`));
if (pendingSrc.length || pendingRec.length)
  fail("本番データに許諾待ちが混入", [...pendingSrc.map((id) => `出典: ${id}`), ...pendingRec]);
else console.log("OK 本番データに許諾待ちの出典・依存レコードなし");

if (existsSync(PENDING)) {
  const pending = load(PENDING);
  const m = validateStationGraph(mergeGraphs(prod, pending));
  if (m.ok) console.log("OK 開発用データ（本番＋許諾待ち）の構造・参照");
  else fail("開発用データの検証", m.errors);
}

const count = (g) => ["stations", "nodes", "segments", "exitRoutes", "boardingPositions"].map((k) => `${k}=${g[k].length}`).join(" ");
console.log(`本番: ${count(prod)}`);
process.exit(failed ? 1 : 0);
