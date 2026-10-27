import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { S } from "../tokens";
import StationPicker from "../components/StationPicker";
import { stationOptions } from "../lib/stationView";
import { href } from "../lib/hashRoute";
import Shell from "./Shell";
import { linkStyle, h2Style } from "./styles";

/* 事業者名を、利用者になじみのある呼び方にする */
const OPERATOR_LABEL = { 東京都交通局: "都営地下鉄", 東京地下鉄: "東京メトロ" };

/** 事業者ごとの駅数と路線名。「対応している駅」の表示用 */
function coverage(graph) {
  const byOp = new Map();
  for (const s of graph.stations) {
    const e = byOp.get(s.operator) ?? { count: 0, lines: new Set(), pending: false };
    e.count += 1;
    for (const l of s.lineIds) e.lines.add(l);
    // 許諾待ちの出典に依存する駅は、開発用データ
    if (s.sourceIds.some((id) => graph.sources.find((x) => x.id === id)?.reuseStatus === "permission_pending")) e.pending = true;
    byOp.set(s.operator, e);
  }
  return [...byOp].map(([operator, e]) => ({
    operator, label: OPERATOR_LABEL[operator] ?? operator, count: e.count, pending: e.pending,
    lines: [...e.lines].map((id) => graph.lines.find((l) => l.id === id)?.name).filter(Boolean),
  }));
}

export default function HomeScreen({ graph }) {
  const options = useMemo(() => stationOptions(graph), [graph]);
  const open = (id) => { location.hash = href.station(id); };
  const [fromId, setFromId] = useState(null);
  const [toId, setToId] = useState(null);
  const cover = useMemo(() => coverage(graph), [graph]);
  const hasMetro = cover.some((c) => c.operator === "東京地下鉄");
  const ready = fromId && toId && fromId !== toId;

  return (
    <Shell>
      <header style={{ padding: "24px 0 20px" }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.01em" }}>駅のバリアフリー案内</h1>
        <p style={{ margin: "6px 0 0", fontSize: 17, fontWeight: 700, color: S.soft }}>乗る位置から、地上の出口まで。</p>
      </header>

      {/* 地上から地上までの行程 */}
      <section aria-labelledby="go">
        <h2 id="go" style={{ ...h2Style, marginTop: 0 }}>地上から地上まで</h2>
        <StationPicker label="出発駅" stations={options} value={fromId} onChange={setFromId} />
        <div style={{ height: 12 }} />
        <StationPicker label="到着駅" stations={options} value={toId} onChange={setToId} />
        <button type="button" disabled={!ready} onClick={() => { location.hash = href.go(fromId, toId); }} style={{
          marginTop: 12, minHeight: 44, width: "100%", borderRadius: 6, fontSize: 16, fontWeight: 800,
          border: `2px solid ${S.ink}`, background: S.ink, color: S.surface, cursor: ready ? "pointer" : "not-allowed", opacity: ready ? 1 : 0.5,
        }}>
          行程を見る
        </button>
        {fromId && toId && fromId === toId && (
          <p role="alert" style={{ margin: "8px 0 0", fontSize: 14, color: S.alert, fontWeight: 700 }}>出発駅と到着駅が同じです。</p>
        )}
      </section>

      <section aria-labelledby="one" style={{ marginTop: 8 }}>
        <h2 id="one" style={h2Style}>1つの駅を調べる</h2>
        <StationPicker label="駅名" stations={options} value={null} onChange={open} />
      </section>

      {/* 対応範囲と、できないことを最初に示す */}
      <section aria-labelledby="scope" style={{ marginTop: 20, fontSize: 14, lineHeight: 1.7 }}>
        <h2 id="scope" style={h2Style}>対応している駅</h2>
        {cover.map((c) => (
          <p key={c.operator} style={{ margin: 0 }}>
            {c.label} {c.count}駅{c.pending && <b>（開発用・許諾確認中）</b>}
            {c.operator !== "東京都交通局" && <span style={{ color: S.soft }}>　{c.lines.join("・")}</span>}
          </p>
        ))}
        <p style={{ margin: "4px 0 0", color: S.soft }}>
          {hasMetro
            ? "東京メトロは、資料の掲載許諾を確認中です。許諾が下りるまで公開しません。"
            : "東京メトロの駅は、資料の掲載許諾を確認中のため未対応です。"}
          {graph.boardingPositions.length > 0
            ? "号車（乗る位置）は、資料に記載のある駅だけで案内します。"
            : "号車（乗る位置）は、公開データに根拠が無いため全駅で未確認です。"}
        </p>
      </section>

      <nav aria-label="そのほか" style={{ marginTop: 24 }}>
        <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          <li><a href={href.transfer()} style={linkStyle}>乗換を調べる（都営内のみ）<ChevronRight size={18} aria-hidden="true" style={{ marginLeft: "auto" }} /></a></li>
          <li><a href={href.sources()} style={linkStyle}>情報の出典と更新方針<ChevronRight size={18} aria-hidden="true" style={{ marginLeft: "auto" }} /></a></li>
        </ul>
      </nav>
    </Shell>
  );
}
