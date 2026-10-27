import { ChevronLeft } from "lucide-react";
import { S } from "../tokens";
import { linkStyle } from "./styles";
import { hasPending } from "../data/graph";

/* 各画面の外枠。戻り先・見出し・共通のスタイル（フォーカス表示・読み上げ専用テキスト）。 */

export function Back({ to, label }) {
  return (
    <a href={to} style={{ ...linkStyle, color: S.soft, fontSize: 14, gap: 2, display: "inline-flex" }}>
      <ChevronLeft size={18} aria-hidden="true" /> {label}
    </a>
  );
}

export default function Shell({ children }) {
  return (
    <div style={{ minHeight: "100vh", background: S.bg, fontFamily: S.font, color: S.ink }}>
      <style>{`
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        a:focus-visible, button:focus-visible, input:focus-visible { outline: 3px solid #3E6FB0; outline-offset: 2px; }
        /* 画面切り替え時に読み上げのため見出しへフォーカスを移す。操作対象ではないので枠は出さない */
        h1[tabindex="-1"]:focus { outline: none; }
        .sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }
        .rows > li + li { border-top: 1px solid ${S.rule}; }
      `}</style>
      {/* 許諾待ちの資料から作った開発用データを読み込んでいる間だけ出る。本番の配布物では出ない */}
      {hasPending && (
        <div role="note" style={{ background: S.ink, color: S.surface, fontSize: 13, fontWeight: 700, padding: "8px 16px", lineHeight: 1.6 }}>
          開発用データを含みます（東京メトロの資料は掲載許諾の確認中）。公開・共有しないでください。
        </div>
      )}
      <main style={{ maxWidth: 520, margin: "0 auto", padding: "12px 16px 56px" }}>{children}</main>
    </div>
  );
}
