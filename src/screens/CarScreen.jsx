import { ChevronRight } from "lucide-react";
import { S } from "../tokens";
import { ExitSign, ConfidenceTag } from "../components/Signs";
import ReportForm from "../components/ReportForm";
import { indexGraph, exitsOfStation } from "../lib/stationView";
import { href } from "../lib/hashRoute";
import Shell, { Back } from "./Shell";
import { linkStyle, h2Style } from "./styles";
import NotFound from "./NotFound";

/* 号車案内。号車は、1号車の向き・編成両数・出典がそろうときだけ出す（指示書9.3）。
   そろわなければ位置の目安だけを出し、それも無ければ「未確認」と言う。番号を作らない。 */
export default function CarScreen({ graph, stationId, platformId }) {
  const idx = indexGraph(graph);
  const station = idx.station.get(stationId);
  const platform = (idx.platformsByStation.get(stationId) ?? []).find((p) => p.id === platformId);
  if (!station || !platform) return <NotFound />;

  const line = idx.line.get(platform.lineId);
  const positions = graph.boardingPositions.filter((b) => b.platformId === platformId);
  const fromHere = exitsOfStation(graph, stationId)
    .flatMap((e) => e.routes.filter((r) => r.from.platformId === platformId).map((r) => ({ ...r, exit: e.exit })));

  return (
    <Shell>
      <Back to={href.station(stationId)} label={station.name} />
      <h1 style={{ margin: "8px 0 0", fontSize: 22, fontWeight: 800 }}>{station.name}　{line.name}のホーム</h1>
      {platform.layout && <p style={{ margin: "4px 0 0", fontSize: 13, color: S.soft }}>{platform.layout}ホーム</p>}

      {platform.directions.map((dir) => {
        const ps = positions.filter((b) => b.direction === dir);
        return (
          <section key={dir} aria-label={dir}>
            <h2 style={h2Style}>{dir}に乗る</h2>
            {ps.length === 0 ? (
              <div style={{ fontSize: 14, lineHeight: 1.7 }}>
                <p style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>号車位置は未確認</p>
                <p style={{ margin: "4px 0 0", color: S.soft }}>
                  エレベーターに近い号車を示す、利用できる公開データがありません。ホームの案内表示で確かめてください。
                </p>
              </div>
            ) : ps.map((b) => (
              <div key={b.id} style={{ fontSize: 15, lineHeight: 1.7 }}>
                <p style={{ margin: 0, fontWeight: 800 }}>
                  {b.carNumberFromFront != null
                    ? `${b.carNumberFromFront}号車付近（${b.directionAssumption.carOneEnd}側が1号車・${b.formationAssumption.cars}両編成の場合）`
                    : b.positionHint ?? "号車位置は未確認"}
                </p>
                <p style={{ margin: 0, color: S.soft }}>{idx.node.get(b.targetNodeId).name}に近い位置</p>
                <ConfidenceTag level={b.confidence} />
              </div>
            ))}
          </section>
        );
      })}

      <h2 style={h2Style}>ホームの案内と違っていたら</h2>
      <ReportForm target={platformId} kinds={["wrong_car", "wrong_elevator", "other"]} />

      <h2 style={h2Style}>このホームから出口へ</h2>
      {fromHere.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.7 }}>出口までの連続した経路を確認できていません。</p>
      ) : (
        <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {fromHere.map(({ route, exit }) => (
            <li key={route.id}>
              <a href={href.exit(stationId, route.id)} style={{ ...linkStyle, justifyContent: "space-between" }}>
                <ExitSign name={exit.name} />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <ConfidenceTag level={route.confidence} compact />
                  <ChevronRight size={18} aria-hidden="true" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
