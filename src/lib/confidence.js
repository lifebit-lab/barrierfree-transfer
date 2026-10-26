import { CONF } from "../tokens.js";
import { normalizeAgg } from "./reports.js";

/* 利用者の報告を表示用の確信度に反映する。

   報告は下げる方向にしか動かさない。「合ってた」が集まっても上げないのは、
   利用者の体感が号車位置やEV位置の検証にはならないため。
   上げるのは実地確認（計画 Step 3-6）だけの役目にしてある。 */

// 強い順。CONF の全段階を漏れなく並べる（漏れはテストで検出する）
export const CONFIDENCE_ORDER = ["confirmed", "estimated", "needs_check", "unknown"];

/* 否定報告がこの件数以上かつ肯定より多いとき一段下げる。
   誤って下げた損失（号車番号の代わりに「EV最寄り車両へ」と案内する）よりも
   誤って維持した損失（車椅子利用者が階段の前で詰む）の方が大きいため、
   感度は高めに取る。1件では誤操作の可能性があるので独立した2人分を要求する。 */
export const DOWNGRADE_MIN_NG = 2;

export function shouldDowngrade(agg) {
  const { ok, ng } = normalizeAgg(agg);
  return ng >= DOWNGRADE_MIN_NG && ng > ok;
}

/** 一段弱い確信度を返す。最下段ではそのまま */
export function downgrade(confidence) {
  const last = CONFIDENCE_ORDER[CONFIDENCE_ORDER.length - 1];
  const i = CONFIDENCE_ORDER.indexOf(confidence);
  if (i < 0) return last; // 未知の値は最も弱い側に倒す
  return CONFIDENCE_ORDER[Math.min(i + 1, CONFIDENCE_ORDER.length - 1)];
}

/**
 * 報告を踏まえた表示用の確信度を返す。
 * 画面はこの結果だけを見ればよく、元の値と報告件数を気にしなくて済む。
 */
export function effectiveConfidence(confidence, agg) {
  const { ok, ng } = normalizeAgg(agg);
  // 不正な確信度で画面が壊れないよう、最も弱い側に倒してから判定する
  const base = CONF[confidence] ? confidence : CONFIDENCE_ORDER[CONFIDENCE_ORDER.length - 1];
  if (!shouldDowngrade(agg)) return { confidence: base, downgraded: false, from: confidence, ok, ng };
  const next = downgrade(base);
  return { confidence: next, downgraded: next !== base, from: confidence, ok, ng };
}
