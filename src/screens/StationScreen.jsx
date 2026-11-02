import { ChevronRight } from "lucide-react";
import { S } from "../tokens";
import { ExitSign, LineMark, ConfidenceTag } from "../components/Signs";
import Pictogram from "../components/Pictogram";
import LiveElevators from "../components/LiveElevators";
import ReportForm from "../components/ReportForm";
import { displayConfidence } from "../lib/model/confidence";
import { useReportAggs } from "../lib/useReportAggs";
import { indexGraph, stationLines, exitsOfStation, elevatorsOfStation, lineOfNode, sourcesOf, fmtDate } from "../lib/stationView";
import { href } from "../lib/hashRoute";
import Shell, { Back } from "./Shell";
import { linkStyle, h2Style } from "./styles";
import NotFound from "./NotFound";

/* 駅単位の段差なし（都営の「1ルート確保」）の文言 */
const STEP_FREE_TEXT = {
  confirmed: "地上からホームまで、エレベーターで移動できる経路があります。",
  conditional: "地上からホームまでの経路に、駅係員の対応が必要な設備（階段昇降機など）を含みます。",
  not_step_free: "地上からホームまで、段差なく移動できる経路は公表されていません。",
  unknown: "段差なく移動できるかは情報未登録です。",
};

/* 路線名は「東京メトロ」を略して短くする（乗換駅で、改札やホームの横に添える） */
const shortLine = (l) => l?.name.replace(/^東京メトロ/, "") ?? "";

export default function StationScreen({ graph, stationId, live }) {
  const idx = indexGraph(graph);
  const station = idx.station.get(stationId);
  // フックは早期 return より前に呼ぶ
  const aggs = useReportAggs((idx.routesByStation.get(stationId) ?? []).map((r) => r.id));
  if (!station) return <NotFound />;

  const lines = stationLines(graph, station);
  const exits = exitsOfStation(graph, stationId);
  const platforms = idx.platformsByStation.get(stationId) ?? [];
  const elevators = elevatorsOfStation(graph, stationId);
  const bf = sourcesOf(graph, station).filter((s) => s.id.startsWith("tokyo-toei-barrierfree"));
  const bfDate = fmtDate(bf.map((s) => s.effectiveDate).sort()[0]);
  const status = station.stepFreeStatus ?? "unknown";
  // 乗換駅では、同じ名前の改札やホームが路線ごとに別にあるので、路線名を添えて見分ける
  const multi = lines.length > 1;
  const fromLabel = (from) => {
    const line = multi ? lineOfNode(graph, from) : null;
    if (from.kind === "platform") return multi ? `${shortLine(line)} ${from.name}` : "ホーム";
    return multi && line ? `${from.name}（${shortLine(line)}）` : from.name;
  };

  return (
    <Shell>
      <Back to={href.home()} label="駅をさがす" />
      <header style={{ marginTop: 4 }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>
          {station.name}<span style={{ fontSize: 14, color: S.soft, fontWeight: 600, marginLeft: 10 }}>{station.nameKana}</span>
        </h1>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", marginTop: 10 }}>
          {lines.map((l) => <LineMark key={l.id} line={l} />)}
        </div>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: S.soft }}>{station.operator}</p>
      </header>

      <section aria-labelledby="sf">
        <h2 id="sf" style={h2Style}>段差なしで地上からホームへ</h2>
        <p style={{ margin: "0 0 8px", fontSize: 15, lineHeight: 1.7, fontWeight: 700 }}>{STEP_FREE_TEXT[status]}</p>
        {station.stepFreeNote && <p style={{ margin: "0 0 8px", fontSize: 13, lineHeight: 1.7 }}>{station.stepFreeNote}</p>}
        <ConfidenceTag level={status === "unknown" ? "unknown" : "official_documented"}
          note={bfDate ? `東京都交通局のバリアフリー設備一覧（${bfDate}時点）に記載。現在も利用できるとは限りません。` : null} />
      </section>

      <section aria-labelledby="exits">
        <h2 id="exits" style={h2Style}>出口へ</h2>
        {exits.length === 0 ? (
          <div style={{ fontSize: 14, lineHeight: 1.7 }}>
            <p style={{ margin: 0, fontWeight: 700 }}>出口までの連続した経路を確認できていません。</p>
            <p style={{ margin: "4px 0 0", color: S.soft }}>
              どの出口にエレベーターがあるかの資料が、この駅についてはまだ揃っていません。
            </p>
          </div>
        ) : (
          <>
            <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {exits.map(({ exit, routes }) => (
                <li key={exit.id} style={{ padding: "10px 0" }}>
                  <ExitSign name={exit.name} />
                  {multi && lineOfNode(graph, exit) && (
                    <span style={{ marginLeft: 8, fontSize: 13, color: S.soft, fontWeight: 600 }}>（{shortLine(lineOfNode(graph, exit))}）</span>
                  )}
                  <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
                    {routes.map(({ route, from }) => (
                      <li key={route.id}>
                        {/* 乗換駅は路線名で名前が長くなるので、確度は行の下に回す（狭い画面で折り返さないように） */}
                        <a href={href.exit(stationId, route.id)} style={{ ...linkStyle, justifyContent: "space-between", ...(multi ? { flexWrap: "wrap", padding: "6px 0" } : {}) }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                            <Pictogram kind={from.kind} size={20} />
                            {fromLabel(from)}から
                          </span>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, ...(multi ? { marginLeft: 28 } : {}) }}>
                            <ConfidenceTag level={displayConfidence(route.confidence, aggs[route.id]).level} compact />
                            <ChevronRight size={18} aria-hidden="true" />
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <p style={{ margin: "8px 0 0", fontSize: 13, color: S.soft }}>ここに無い出口は、エレベーターの経路が情報未登録です。</p>
          </>
        )}
        {station.tel && (
          <a href={`tel:${station.tel}`} style={{ ...linkStyle, marginTop: 8, color: "#3E6FB0", borderRadius: 6 }}>
            駅に電話で確かめる（{station.tel}）
          </a>
        )}
      </section>

      <section aria-labelledby="cars">
        <h2 id="cars" style={h2Style}>乗る位置（号車）</h2>
        <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {platforms.map((p) => (
            <li key={p.id}>
              <a href={href.car(stationId, p.id)} style={linkStyle}>
                {idx.line.get(p.lineId).name}　{p.directions.join("・")}
                {!graph.boardingPositions.some((b) => b.platformId === p.id) && (
                  <span style={{ marginLeft: "auto", fontSize: 13, color: S.soft, fontWeight: 600 }}>号車位置は未確認</span>
                )}
                <ChevronRight size={18} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="today">
        <h2 id="today" style={h2Style}>今日のエレベーター</h2>
        <LiveElevators live={live} elevators={elevators} />
      </section>

      <section aria-labelledby="report">
        <h2 id="report" style={h2Style}>案内が違っていたら</h2>
        <ReportForm target={stationId} kinds={["wrong_exit", "wrong_elevator", "equipment_stopped", "outdated", "other"]} />
      </section>

      <section aria-labelledby="src">
        <h2 id="src" style={h2Style}>出典</h2>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
          {sourcesOf(graph, station, ...exits.flatMap((e) => e.routes.map((r) => r.route))).map((s) => (
            <li key={s.id}>{s.publisher}「{s.title}」{s.effectiveDate && `（${fmtDate(s.effectiveDate)}時点）`}</li>
          ))}
        </ul>
        <a href={href.sources()} style={{ ...linkStyle, color: "#3E6FB0" }}>出典の詳細と更新方針<ChevronRight size={18} aria-hidden="true" /></a>
      </section>
    </Shell>
  );
}
