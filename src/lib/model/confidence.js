import { CONFIDENCE_LEVELS } from "./types.js";
import { shouldDowngrade } from "../confidence.js";

/* 確度5段階の表示（指示書7.1・7.3）。
   色だけで伝えないよう、画面は必ず label と description を出す。
   「公式資料に記載」は「今も使える」を意味しないため、説明文でそう断る。 */
export const CONFIDENCE_INFO = {
  independently_verified: { label: "現地確認済み", description: "開発者が現地で確認しました。確認日以降に変わっている可能性があります。" },
  official_documented:    { label: "公式資料に記載", description: "事業者の公表資料に記載があります。現在も利用できるとは限りません。" },
  estimated:              { label: "推定情報", description: "資料から推定した情報です。現地で確かめてください。" },
  needs_verification:     { label: "要確認", description: "古い、または誤りの報告がある情報です。" },
  unknown:                { label: "情報未登録", description: "この情報はまだ登録されていません。" },
};

/* 旧4段階からの読み替え。旧 confirmed は「現地で確かめた」意味で使っていたので
   independently_verified に対応させる。公式資料由来の値は旧モデルでは estimated に
   入っていたが、それを見分ける手がかりは旧データに無いので、読み替えでは上げない。 */
export const LEGACY_CONFIDENCE = {
  confirmed: "independently_verified",
  estimated: "estimated",
  needs_check: "needs_verification",
  unknown: "unknown",
};

/** 旧値・新値のどちらでも受け、新しい値を返す。不明な値は最も弱い側に倒す */
export function toConfidence(v) {
  if (CONFIDENCE_LEVELS.includes(v)) return v;
  return LEGACY_CONFIDENCE[v] ?? "unknown";
}

/** 2つの確度のうち弱い方。経路全体の確度は最も弱い区間で決まる */
export function weakerConfidence(a, b) {
  const i = Math.max(CONFIDENCE_LEVELS.indexOf(toConfidence(a)), CONFIDENCE_LEVELS.indexOf(toConfidence(b)));
  return CONFIDENCE_LEVELS[i];
}

/**
 * 利用者の報告を踏まえた表示用の確度。
 * 誤りの報告が基準を超えたら「要確認」に下げる。報告で上げることは無い（指示書12.1）。
 * 管理者が確かめてデータを直すまで、複数の報告があっても「確認済み」にはしない。
 */
export function displayConfidence(level, agg) {
  const base = toConfidence(level);
  if (!shouldDowngrade(agg)) return { level: base, downgraded: false };
  const weaker = weakerConfidence(base, "needs_verification");
  return { level: weaker, downgraded: weaker !== base };
}
