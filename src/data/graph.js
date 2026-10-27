import base from "./station-graph.json";
import pending from "pending-graph";
import { mergeGraphs } from "../lib/model/gate.js";

/* 画面が使う駅構内グラフ。
   pending-graph は、開発サーバーでは許諾待ちの資料から作った開発用データ、それ以外では空のグラフ
   （vite.config.js）。本番の配布物に許諾待ちのデータは入らない。 */
export const hasPending = pending.sources.length > 0;
export const graph = hasPending ? mergeGraphs(base, pending) : base;
