import { S } from "../tokens";

/* 画面で共通に使う見た目 */

export const linkStyle = {
  display: "flex", alignItems: "center", gap: 10, minHeight: 44, borderRadius: 6,
  color: S.ink, textDecoration: "none", fontWeight: 700, fontSize: 15,
};

export const h2Style = {
  margin: "28px 0 10px", fontSize: 15, fontWeight: 800, color: S.ink,
  paddingBottom: 6, borderBottom: `2px solid ${S.ink}`,
};
