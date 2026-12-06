import { useId, useState } from "react";
import { S } from "../tokens";
import { REPORT_KINDS, MAX_NOTE_LENGTH } from "../lib/reports";

/**
 * 誤情報の報告（指示書12.1）。氏名・連絡先・位置情報は求めない。
 * kinds で、その画面で意味のある種別だけに絞る。
 */
export default function ReportForm({ target, kinds = Object.keys(REPORT_KINDS) }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(null);
  const [note, setNote] = useState("");
  const [state, setState] = useState("idle"); // idle | sending | sent | error

  const submit = (e) => {
    e.preventDefault();
    if (!kind) return;
    setState("sending");
    fetch("/api/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, kind, note: note.trim() || null }),
    })
      .then((r) => setState(r.ok ? "sent" : "error"))
      .catch(() => setState("error"));
  };

  const button = {
    minHeight: 44, padding: "0 16px", borderRadius: 6, fontSize: 15, fontWeight: 700,
    border: `1.5px solid ${S.ink}`, background: S.surface, color: S.ink, cursor: "pointer",
  };

  if (state === "sent") {
    return (
      <p role="status" style={{ fontSize: 14, lineHeight: 1.7, margin: 0 }}>
        報告を受け付けました。ありがとうございます。確認して直すまで、この案内の確かさを上げることはありません。
      </p>
    );
  }

  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={`${uid}-form`} onClick={() => setOpen(!open)} style={button}>
        案内の誤りを報告する
      </button>
      {open && (
        <form id={`${uid}-form`} onSubmit={submit} style={{ marginTop: 12, fontSize: 15 }}>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend style={{ fontWeight: 800, marginBottom: 4 }}>どこが違いましたか</legend>
            {kinds.map((k) => (
              <label key={k} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44 }}>
                <input type="radio" name={`${uid}-kind`} value={k} checked={kind === k} onChange={() => setKind(k)}
                  style={{ width: 22, height: 22, minHeight: 22 }} />
                {REPORT_KINDS[k]}
              </label>
            ))}
          </fieldset>
          <label htmlFor={`${uid}-note`} style={{ display: "block", fontWeight: 800, margin: "12px 0 4px" }}>
            くわしく（任意）
          </label>
          <textarea id={`${uid}-note`} value={note} maxLength={MAX_NOTE_LENGTH} rows={3}
            onChange={(e) => setNote(e.target.value)}
            style={{ width: "100%", minHeight: 88, fontSize: 16, padding: 10, borderRadius: 6, border: `1px solid ${S.rule}`, fontFamily: "inherit" }} />
          <p style={{ margin: "4px 0 12px", fontSize: 13, color: S.soft }}>名前や連絡先は書かないでください。</p>
          <button type="submit" disabled={!kind || state === "sending"} style={{ ...button, background: S.ink, color: S.surface, opacity: kind ? 1 : 0.5 }}>
            {state === "sending" ? "送信中…" : "送信する"}
          </button>
          {state === "error" && (
            <p role="alert" style={{ color: S.alert, fontSize: 14, fontWeight: 700 }}>送れませんでした。電波の良い場所でもう一度お試しください。</p>
          )}
        </form>
      )}
    </div>
  );
}
