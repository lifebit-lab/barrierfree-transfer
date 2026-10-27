import { useId, useMemo, useRef, useState } from "react";
import { T } from "../tokens";
import { searchStations } from "../lib/stations";

/* 駅の絞り込み入力（ARIA 1.2 の combobox パターン）。
   利用者に移動の制約がある前提なので、キーボードだけで完結すること、
   候補の件数と選択位置が読み上げられることを満たす。 */

const inputStyle = (open) => ({
  width: "100%", fontSize: 16, fontWeight: 800, color: T.ink,
  padding: "9px 10px", borderRadius: open ? "10px 10px 0 0" : 10,
  border: `1px solid ${T.line}`, background: T.card,
  appearance: "none", minHeight: 44,
});

const listStyle = {
  position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20,
  margin: 0, padding: 0, listStyle: "none", maxHeight: 264, overflowY: "auto",
  background: T.card, border: `1px solid ${T.line}`, borderTop: "none",
  borderRadius: "0 0 10px 10px", boxShadow: "0 8px 20px rgba(20,36,59,.10)",
};

const optionStyle = (active) => ({
  padding: "10px 12px", cursor: "pointer", minHeight: 44,
  fontSize: 15, fontWeight: 700,
  color: active ? T.confirmed : T.ink,
  background: active ? T.confirmed + "12" : "transparent",
});

export default function StationPicker({ label, stations, value, onChange, limit = 8 }) {
  const uid = useId();
  const listId = `${uid}-list`;
  const optionId = (i) => `${uid}-opt-${i}`;

  // query が null のときは確定値を表示する。外から value が変わっても追随する
  const [query, setQuery] = useState(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);

  const selected = useMemo(
    () => (stations ?? []).find((s) => s.id === value) ?? null,
    [stations, value],
  );
  const display = query ?? selected?.name ?? "";
  const { matches, total } = useMemo(
    () => (query === null ? { matches: [], total: 0 } : searchStations(stations, query, limit)),
    [stations, query, limit],
  );

  const close = () => { setOpen(false); setQuery(null); setActive(0); };

  const pick = (s) => {
    if (!s) return;
    onChange?.(s.id);
    close();
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setOpen(true); setActive(0); return; } // 閉じていれば開くだけ
      if (matches.length === 0) return;
      const d = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + d + matches.length) % matches.length);
      return;
    }
    if (e.key === "Enter") {
      if (open && matches[active]) { e.preventDefault(); pick(matches[active]); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); close(); inputRef.current?.blur(); }
  };

  return (
    <div style={{ flex: 1, position: "relative" }}>
      <label htmlFor={uid} style={{ fontSize: 11, color: T.soft, fontWeight: 700, marginBottom: 4, display: "block" }}>
        {label}
      </label>
      <input
        id={uid}
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? optionId(active) : undefined}
        autoComplete="off"
        placeholder="駅名か読みで検索"
        value={display}
        style={inputStyle(open && matches.length > 0)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        // 選択中の駅名は消さず全選択にする。空にすると何を選んでいたか分からなくなる
        onFocus={(e) => { setQuery(selected?.name ?? ""); e.target.select(); }}
        onBlur={close}
        onKeyDown={onKeyDown}
      />

      {open && matches.length > 0 && (
        <ul id={listId} role="listbox" aria-label={`${label}の候補`} style={listStyle}>
          {matches.map((s, i) => (
            <li
              key={s.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              style={optionStyle(i === active)}
              onMouseEnter={() => setActive(i)}
              // blur より先に拾わないと候補が消えてしまう
              onMouseDown={(e) => { e.preventDefault(); pick(s); }}
            >
              {s.name}
              {s.kana && (
                <span style={{ fontSize: 11, color: T.soft, fontWeight: 600, marginLeft: 8 }}>
                  {s.kana}
                </span>
              )}
              {/* 同じ名前の駅（都営の新橋とメトロの新橋など）を見分けるための路線名 */}
              {s.detail && (
                <span style={{ display: "block", fontSize: 12, color: T.soft, fontWeight: 600 }}>
                  {s.detail}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* 候補の件数を読み上げる（見えている情報と同じものを音でも伝える） */}
      <div role="status" aria-live="polite" className="sr-only">
        {!open
          ? ""
          : total === 0
            ? "該当する駅がありません"
            : `${total}件の候補${total > matches.length ? `のうち${matches.length}件を表示` : ""}`}
      </div>
    </div>
  );
}
