import { ChevronRight } from "lucide-react";
import { S } from "../tokens";
import { ExitSign, ConfidenceTag } from "../components/Signs";
import Pictogram from "../components/Pictogram";
import LiveElevators from "../components/LiveElevators";
import ReportForm from "../components/ReportForm";
import { indexGraph, routeSteps, outagesFor, sourcesOf, fmtDate } from "../lib/stationView";
import { findExitRoutes } from "../lib/stationRoute";
import { displayConfidence } from "../lib/model/confidence";
import { useReportAggs } from "../lib/useReportAggs";
import { href } from "../lib/hashRoute";
import Shell, { Back } from "./Shell";
import { linkStyle, h2Style } from "./styles";
import NotFound from "./NotFound";

/* その経路に固有の不確かさ。確度の一般的な説明より具体的に、案内のすぐ近くに出す（指示書7.3） */
const ROUTE_NOTE = {
  estimated: "複数のエレベーターを、資料で同じ名前の場所（「改札口」など）としてつないだ推定です。同じ場所かどうかは資料に書かれていないため、現地の案内で確かめてください。",
};

/* 移動の前後の場所の階から、進む向きに「B2F→B1F」と出す。どちらかの階が不明なら出さない */
function floorsOf(steps, i) {
  const a = steps[i - 1]?.place?.level;
  const b = steps[i + 1]?.place?.level;
  return a && b ? `（${a}→${b}）` : "";
}

export default function ExitScreen({ graph, stationId, routeId, live }) {
  const idx = indexGraph(graph);
  const station = idx.station.get(stationId);
  const route = (idx.routesByStation.get(stationId) ?? []).find((r) => r.id === routeId);
  // フックは早期 return より前に呼ぶ
  const aggs = useReportAggs(route ? [route.id] : []);
  if (!station || !route) return <NotFound />;

  const exit = idx.node.get(route.exitNodeId);
  const steps = routeSteps(graph, route);
  const evs = steps.filter((s) => s.via).map((s) => s.via);
  const stopped = live.state === "ready" ? outagesFor(evs, live.evOutages) : [];
  const stoppedIds = new Set(stopped.map((o) => o.evId));
  /* 止まるEVを避けて、同じ起点から出られる出口を探す。
     登録済みの経路と同じ区間なら、その経路の画面へつなぐ。探索で見つけただけの経路は推定として出す */
  const alternatives = stopped.length === 0 ? [] : findExitRoutes(graph, route.fromNodeId, {
    blockedNodeIds: evs.filter((n) => stoppedIds.has(n.externalId)).map((n) => n.id),
  }).map((alt) => ({
    exit: idx.node.get(alt.exitNodeId),
    stored: (idx.routesByStation.get(stationId) ?? []).find((r) =>
      r.fromNodeId === route.fromNodeId && r.segmentIds.join() === alt.segmentIds.join()),
  }));
  const shown = displayConfidence(route.confidence, aggs[route.id]);

  return (
    <Shell>
      <Back to={href.station(stationId)} label={station.name} />
      <h1 style={{ margin: "8px 0 0", fontSize: 22, fontWeight: 800, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <ExitSign name={exit.name} large />
        <span>までの経路</span>
      </h1>
      <p style={{ margin: "6px 0 12px", fontSize: 14, color: S.soft }}>
        {station.name}駅・{idx.node.get(route.fromNodeId).kind === "platform" ? "ホーム" : idx.node.get(route.fromNodeId).name}から
      </p>

      <ConfidenceTag level={shown.level}
        note={shown.downgraded ? "この案内には、現地と違うという報告が複数あります。確かめて直すまで要確認とします。" : ROUTE_NOTE[route.confidence] ?? null} />
      {route.routeStatus !== "confirmed" && (
        <p style={{ margin: "8px 0 0", fontSize: 14, fontWeight: 700 }}>
          {route.routeStatus === "partially_confirmed" ? "経路の一部が未確認です。全体を通れるとは限りません。" : "この経路は確認できていません。"}
        </p>
      )}

      {stopped.length > 0 && (
        <div role="alert" style={{ marginTop: 12, padding: "10px 12px", border: `2px solid ${S.alert}`, borderRadius: 4, fontSize: 14, lineHeight: 1.7 }}>
          <b style={{ color: S.alert }}>この経路のエレベーターが本日、点検で止まります。</b>
          {alternatives.length > 0 ? (
            <div>止まらないエレベーターで出られる出口：{alternatives.map(({ exit: e, stored }) => (
              stored
                ? <a key={e.id} href={href.exit(stationId, stored.id)} style={{ color: "#3E6FB0", fontWeight: 700, marginRight: 8 }}>{e.name}</a>
                : <span key={e.id} style={{ marginRight: 8 }}>{e.name}（推定）</span>
            ))}</div>
          ) : (
            <div>ほかに段差なく出られる経路は確認できていません。駅係員に確かめてください。</div>
          )}
        </div>
      )}

      <h2 style={h2Style}>順路</h2>
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          const n = s.place ?? s.via;
          const down = s.via && stoppedIds.has(s.via.externalId);
          return (
            <li key={n.id + i} style={{ display: "grid", gridTemplateColumns: "28px 1fr", gap: 12 }}>
              {/* 足元の誘導表示のように、場所を点、移動を線で表す */}
              <div aria-hidden="true" style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                {s.place
                  ? <span style={{ width: 16, height: 16, marginTop: 4, borderRadius: 999, background: S.ink }} />
                  : <span style={{ width: 4, flex: 1, minHeight: 48, background: down ? S.alert : S.ink }} />}
                {s.place && !last && <span style={{ width: 4, flex: 1, background: S.ink }} />}
              </div>
              <div style={{ padding: s.place ? "0 0 6px" : "6px 0", display: "flex", alignItems: "center", gap: 8, fontSize: s.place ? 17 : 14 }}>
                <Pictogram kind={n.kind} size={s.place ? 22 : 18} />
                {s.place ? (
                  n.kind === "exit" ? <span style={{ fontWeight: 800 }}>{n.name}（地上）</span>
                    : <span style={{ fontWeight: 800 }}>{n.name}{n.level && <span style={{ fontWeight: 600, color: S.soft, fontSize: 13 }}>　{n.level}</span>}</span>
                ) : (
                  <span style={{ color: down ? S.alert : S.ink, fontWeight: down ? 800 : 600 }}>
                    エレベーターで移動{floorsOf(steps, i)}{down && "　本日点検で停止"}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {/* 地上からホームへ入るとき（指示書13.2・18）。全区間が双方向に通れるときだけ、逆にたどれると言う */}
      <p style={{ margin: "12px 0 0", fontSize: 14, lineHeight: 1.7 }}>
        {route.segmentIds.every((id) => idx.segment.get(id).bidirectional)
          ? `駅に入るときは、${exit.name}からこの順路を逆にたどってください。`
          : "この順路は逆向きに通れるか確認できていません。駅に入るときの経路は未確認です。"}
      </p>

      <h2 style={h2Style}>今日のエレベーター</h2>
      <LiveElevators live={live} elevators={evs} />

      <h2 style={h2Style}>案内が違っていたら</h2>
      <ReportForm target={route.id}
        kinds={["wrong_elevator", "wrong_exit", "equipment_stopped", "route_blocked", "outdated", "other"]} />

      <h2 style={h2Style}>出典</h2>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
        {sourcesOf(graph, route).map((s) => (
          <li key={s.id}>{s.publisher}「{s.title}」{s.effectiveDate && `（${fmtDate(s.effectiveDate)}時点）`}</li>
        ))}
      </ul>
      <a href={href.sources()} style={{ ...linkStyle, color: "#3E6FB0" }}>出典の詳細と更新方針<ChevronRight size={18} aria-hidden="true" /></a>
    </Shell>
  );
}
