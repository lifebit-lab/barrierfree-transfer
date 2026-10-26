import { S, CONF5_COLOR } from "../tokens";
import { CONFIDENCE_INFO } from "../lib/model/confidence";
import { exitCode, codeNumber } from "../lib/stationView";

/* 駅のサインの作法に合わせた表示部品（DESIGN.md）。 */

/** 出口の札。黄色地に濃い文字（駅の出口サインと同じ） */
export function ExitSign({ name, large = false }) {
  const { code, rest } = exitCode(name);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        minWidth: large ? 56 : 40, height: large ? 44 : 30, padding: "0 8px",
        background: S.exit, color: S.ink, borderRadius: 4,
        fontWeight: 800, fontSize: large ? 24 : 16, letterSpacing: ".02em",
      }}>
        <span className="sr-only">出口 </span>{code}
      </span>
      {rest && <span style={{ fontSize: 13, color: S.soft, fontWeight: 600 }}>{rest}</span>}
    </span>
  );
}

/** 路線色の丸と駅ナンバリング（駅の番号表示と同じ並び） */
export function LineMark({ line }) {
  const num = codeNumber(line.code);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden="true" style={{
        display: "inline-flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        width: 36, height: 36, borderRadius: 999, background: S.surface,
        border: `4px solid ${line.color}`, color: S.ink, lineHeight: 1, fontWeight: 800,
      }}>
        <span style={{ fontSize: 10 }}>{line.letter}</span>
        {num && <span style={{ fontSize: 13 }}>{num}</span>}
      </span>
      <span style={{ fontSize: 13, fontWeight: 700 }}>
        {line.name}{line.code && <span className="sr-only">（{line.code}）</span>}
      </span>
    </span>
  );
}

/**
 * 確度。色は左の帯だけで、状態名を必ず出す。compact でなければ説明文も出す。
 * note は、その案内に固有の不確かさ（「2基のEVを同じ名前の場所でつないだ推定」など）
 */
export function ConfidenceTag({ level, compact = false, note = null }) {
  const info = CONFIDENCE_INFO[level] ?? CONFIDENCE_INFO.unknown;
  return (
    <div style={{
      borderLeft: `4px solid ${CONF5_COLOR[level] ?? CONF5_COLOR.unknown}`,
      paddingLeft: 8, fontSize: 13, lineHeight: 1.6,
    }}>
      <span style={{ fontWeight: 800 }}><span className="sr-only">情報の確かさ：</span>{info.label}</span>
      {!compact && <div style={{ color: S.soft }}>{note ?? info.description}</div>}
    </div>
  );
}
