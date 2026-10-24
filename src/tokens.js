/* デザイントークン ───────────────────────────── */
export const T = {
  bg: "#F5F7F9", card: "#FFFFFF", ink: "#16243B", soft: "#5A6B82",
  line: "#E4E9EF", confirmed: "#0E8C7F", estimated: "#3E6FB0",
  check: "#C77A14", unknown: "#8A94A3", alert: "#C0392B",
  font: '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",system-ui,sans-serif',
  mono: '"SF Mono","Roboto Mono",ui-monospace,monospace',
};

/* 確信度モデル（すべての出力に付与する） */
export const CONF = {
  confirmed:   { c: T.confirmed, dot: "🟢", label: "確認済" },
  estimated:   { c: T.estimated, dot: "🔵", label: "推定" },
  needs_check: { c: T.check,     dot: "🟡", label: "要確認" },
  unknown:     { c: T.unknown,   dot: "⚪", label: "情報なし" },
};

/* 駅構内案内の画面（DESIGN.md）。駅のサインの作法に合わせる */
export const S = {
  bg: "#F3F4F1", surface: "#FFFFFF", rule: "#DADDD6",
  ink: "#16243B", soft: "#55606F",
  exit: "#FFCE00", // 出口の札。出口以外に使わない
  alert: "#C0392B",
  font: T.font,
};

/* 確度5段階の帯の色。色は帯にだけ使い、状態名と説明文を必ず並べる */
export const CONF5_COLOR = {
  independently_verified: "#0E8C7F",
  official_documented: "#3E6FB0",
  estimated: "#8A6A1E",
  needs_verification: "#C0392B",
  unknown: "#7C8696",
};
