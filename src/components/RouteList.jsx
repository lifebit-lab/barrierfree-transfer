import { S, CONF5_COLOR } from "../tokens";
import Pictogram from "./Pictogram";

/* 移動の前後の場所の階から、進む向きに「B2F→B1F」と出す。どちらかの階が不明なら出さない */
function floorsOf(steps, i) {
  const a = steps[i - 1]?.place?.level;
  const b = steps[i + 1]?.place?.level;
  return a && b ? `（${a}→${b}）` : "";
}

/**
 * 順路。足元の誘導表示のように、場所を点、移動を線で表す（DESIGN.md）。
 * steps は stationView.routeSteps の戻り値。stoppedIds は本日止まるエレベーターの事業者ID。
 */
export default function RouteList({ steps, stoppedIds = new Set() }) {
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const n = s.place ?? s.via;
        const down = s.via && stoppedIds.has(s.via.externalId);
        return (
          <li key={n.id + i} style={{ display: "grid", gridTemplateColumns: "28px 1fr", gap: 12 }}>
            <div aria-hidden="true" style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              {s.place
                ? <span style={{ width: 16, height: 16, marginTop: 4, borderRadius: 999, background: S.ink }} />
                : <span style={{ width: 4, flex: 1, minHeight: 48, background: down ? S.alert : S.ink }} />}
              {s.place && !last && <span style={{ width: 4, flex: 1, background: S.ink }} />}
            </div>
            <div style={{ padding: s.place ? "0 0 6px" : "6px 0", display: "flex", alignItems: "center", gap: 8, fontSize: s.place ? 17 : 14, flexWrap: "wrap" }}>
              <Pictogram kind={n.kind} size={s.place ? 22 : 18} />
              {s.place ? (
                n.kind === "exit" ? <span style={{ fontWeight: 800 }}>{n.name}（地上）</span>
                  : <span style={{ fontWeight: 800 }}>{n.name}{n.level && <span style={{ fontWeight: 600, color: S.soft, fontSize: 13 }}>　{n.level}</span>}</span>
              ) : (
                <span style={{ color: down ? S.alert : S.ink, fontWeight: down ? 800 : 600 }}>
                  エレベーターで移動{floorsOf(steps, i)}{down && "　本日点検で停止"}
                </span>
              )}
              {s.guess != null && (
                <span style={{ flexBasis: "100%", borderLeft: `4px solid ${CONF5_COLOR.estimated}`, paddingLeft: 8, fontSize: 13, lineHeight: 1.6, color: S.soft }}>
                  <span style={{ fontWeight: 800, color: S.ink }}>推定</span>　{s.guess ? `${s.guess}。` : "資料に書かれていないつながりです。"}現地で確かめてください。
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
