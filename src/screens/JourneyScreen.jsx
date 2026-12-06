import { useMemo, useState } from "react";
import { ChevronRight, ExternalLink } from "lucide-react";
import { S, CONF5_COLOR } from "../tokens";
import network from "../data/network.json";
import { PROFILES } from "../data/profiles";
import { ExitSign, ConfidenceTag } from "../components/Signs";
import RouteList from "../components/RouteList";
import LiveElevators from "../components/LiveElevators";
import ReportForm from "../components/ReportForm";
import { planJourney } from "../lib/journeyPlan";
import { indexGraph, routeSteps, elevatorsOfStation, blockedNodeIds, sourcesOf, fmtDate } from "../lib/stationView";
import { href } from "../lib/hashRoute";
import Shell, { Back } from "./Shell";
import { linkStyle, h2Style } from "./styles";
import NotFound from "./NotFound";

/* 案内できない理由。資料が無いことを、無いとはっきり言う（推測でつなげない） */
const REASON_TEXT = {
  same: "出発駅と到着駅が同じです。別の駅を選んでください。",
  unknown_station: "駅が見つかりませんでした。",
  cross_operator: "東京メトロと都営地下鉄をまたぐ乗換は、駅どうしのつながりのデータが無いため案内できません。",
  no_shared_line: "乗換が必要な区間です。この路線の乗換のデータがまだ無いため案内できません。",
  unreachable: "この区間をつなぐ経路が見つかりませんでした。",
  no_station_order: "駅の並びを確認できないため案内できません。",
  no_platform: "乗るホームか降りるホームの情報が無いため案内できません。",
};

/* 編成が混在する路線の号車。編成で号車が違えば並べ、同じなら1つ */
const formationsDiffer = (it) => new Set((it.carBasis?.formations ?? []).map((f) => f.car)).size > 1;
const carText = (it) => (formationsDiffer(it)
  ? `${it.carBasis.formations.map((f) => `${f.cars}両編成${f.car}号車`).join("／")}付近`
  : `${it.boardCar}号車付近`);
const formationText = (b) => (b.formations.length > 1
  ? `${b.formations.map((f) => f.cars).join("両・")}両編成とも同じ号車`
  : `${b.cars}両編成の場合`);

const directionText = (leg) => (leg.terminalName ? `${leg.terminalName}方面` : `${leg.stationNames[1]}方面`);

/* 警告の文。案内のすぐ近くに出す（指示書7.3） */
function warningText(w) {
  switch (w.type) {
    case "no_entry":
      return "出発駅で、乗るホームへ段差なく入る経路を確認できていません。止まっているエレベーターを避けると、経路が無くなる場合があります。";
    case "transfer_unconfirmed":
      return `${w.station}駅の乗換は、段差なしで乗り換えられるか確認できていません。`;
    case "transfer_route_not_detailed":
      return "乗換駅の構内の順路は、まだ載せていません。駅の案内表示に従ってください。";
    case "step_free_unknown":
      return "順路に、段差なく通れるか資料で確かめられていない区間があります（順路の「推定」の箇所）。";
    case "walk_on_platform":
      return `出発駅のエレベーターは${w.from}号車付近で、${w.to}号車付近まではホームを歩きます（${w.cars ? `${w.cars}両編成の場合。` : ""}距離は資料にありません）。`;
    default:
      return null;
  }
}

function Heading({ children }) {
  return <h2 style={h2Style}>{children}</h2>;
}

export default function JourneyScreen({ graph, fromId, toId, profile, live }) {
  const idx = indexGraph(graph);
  const from = idx.station.get(fromId);
  const to = idx.station.get(toId);
  const [picked, setPicked] = useState(null);
  // 駅数が同じ路線のうち、利用者が選んだもの（出発駅・到着駅の組ごと。選ぶまでは案内のよいほう）
  const [lineSel, setLineSel] = useState(null);
  const lineId = lineSel?.key === `${fromId}|${toId}` ? lineSel.id : null;

  // 出発駅・到着駅のエレベーター。当日の停止は、経路探索に渡して避ける
  const evs = useMemo(
    () => (from && to ? [...elevatorsOfStation(graph, fromId), ...elevatorsOfStation(graph, toId)] : []),
    [graph, from, to, fromId, toId],
  );
  // 停止中のEVは配列のままだと毎回別物になるので、文字列にして比べる
  const blockedKey = live.state === "ready" ? blockedNodeIds(evs, live.evOutages).join("|") : "";
  const journey = useMemo(
    () => (from && to
      ? planJourney(graph, network, fromId, toId, { profile, lineId, blockedNodeIds: blockedKey ? blockedKey.split("|") : [] })
      : null),
    [graph, from, to, fromId, toId, profile, lineId, blockedKey],
  );
  if (!from || !to) return <NotFound />;

  const switchProfile = (p) => { location.hash = href.go(fromId, toId, p); };
  const profileBar = (
    <fieldset style={{ border: 0, margin: "12px 0 0", padding: 0 }}>
      <legend style={{ fontSize: 13, color: S.soft, fontWeight: 700, marginBottom: 4 }}>対象</legend>
      <div style={{ display: "flex", gap: 8 }}>
        {PROFILES.map((p) => (
          <button key={p.id} type="button" aria-pressed={profile === p.id} onClick={() => switchProfile(p.id)} style={{
            flex: 1, minHeight: 44, borderRadius: 6, fontSize: 14, fontWeight: 800, cursor: "pointer",
            border: `2px solid ${S.ink}`, background: profile === p.id ? S.ink : S.surface, color: profile === p.id ? S.surface : S.ink,
          }}>{p.label}</button>
        ))}
      </div>
    </fieldset>
  );

  const lineOptions = journey.lineOptions ?? [];
  const currentLine = journey.ok ? journey.legs.find((l) => l.kind === "ride").lineId : lineId;
  const lineBar = lineOptions.length > 1 && (
    <fieldset style={{ border: 0, margin: "12px 0 0", padding: 0 }}>
      <legend style={{ fontSize: 13, color: S.soft, fontWeight: 700, marginBottom: 4 }}>乗る路線（同じ駅数で行けます）</legend>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {lineOptions.map((id) => {
          const line = idx.line.get(id);
          const on = id === currentLine;
          return (
            <button key={id} type="button" aria-pressed={on} onClick={() => { setLineSel({ key: `${fromId}|${toId}`, id }); setPicked(null); }} style={{
              flex: 1, minHeight: 44, borderRadius: 6, fontSize: 14, fontWeight: 800, cursor: "pointer",
              border: `2px solid ${S.ink}`, background: on ? S.ink : S.surface, color: on ? S.surface : S.ink,
            }}>{line.name}</button>
          );
        })}
      </div>
      <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.6, color: S.soft }}>
        路線によって、乗るホームやエレベーターの位置が違う駅があります。乗る電車の路線を選んでください。
      </p>
    </fieldset>
  );

  const head = (
    <>
      <Back to={href.home()} label="駅をさがす" />
      <h1 style={{ margin: "8px 0 0", fontSize: 22, fontWeight: 800, lineHeight: 1.4 }}>
        {from.name}から{to.name}まで
      </h1>
      <p style={{ margin: "2px 0 0", fontSize: 14, color: S.soft }}>地上から地上まで</p>
      {profileBar}
      {lineBar}
    </>
  );

  if (!journey.ok) {
    return (
      <Shell>
        {head}
        <Heading>案内できません</Heading>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, fontWeight: 700 }}>{REASON_TEXT[journey.reason] ?? REASON_TEXT.unreachable}</p>
        <p style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.7, color: S.soft }}>不確かな案内はしません。次の公式の経路検索をご利用ください。</p>
        <a href="https://www.ecomo-rakuraku.jp/ja" target="_blank" rel="noreferrer" style={{ ...linkStyle, color: "#3E6FB0", marginTop: 4 }}>
          らくらくおでかけネットで調べる <ExternalLink size={14} aria-hidden="true" />
        </a>
      </Shell>
    );
  }

  const { legs, itineraries } = journey;
  const first = legs.find((l) => l.kind === "ride");
  const it = itineraries.find((i) => i.id === picked) ?? itineraries[0] ?? null;
  const exitNode = (i) => idx.node.get(i.arrival.exitNodeId);
  /* 出口の名前だけでは区別できないとき（番号の無い「エレベーター専用口」が複数ある駅）、
     その出口へ向かう直前の改札名を添える */
  const sameName = (name) => itineraries.filter((o) => exitNode(o).name === name).length > 1;
  const viaGate = (o) => {
    const steps = routeSteps(graph, o.arrival);
    return steps.map((st) => st.place).filter((n) => n?.kind === "gate").at(-1)?.name ?? null;
  };

  return (
    <Shell>
      {head}

      <Heading>乗車</Heading>
      <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0, fontSize: 15, lineHeight: 1.7 }}>
        {legs.map((l, i) => (
          <li key={i} style={{ padding: "8px 0" }}>
            {l.kind === "ride" ? (
              <>
                <span style={{ fontWeight: 800 }}>{l.lineName}</span>　{l.boardName}→{l.alightName}
                <div style={{ fontSize: 13, color: S.soft }}>
                  {directionText(l)}・{l.stationNames.length - 1}駅
                  {l.minutes != null && `・約${l.minutes}分`}
                </div>
              </>
            ) : (
              <span style={{ fontWeight: 800 }}>{l.station}駅で乗換{l.toStation !== l.station && `（${l.toStation}駅へ歩く）`}</span>
            )}
          </li>
        ))}
      </ul>

      {!it ? (
        <>
          <Heading>地上までの経路</Heading>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, fontWeight: 700 }}>
            {to.name}駅で、ホームから地上までの連続した経路を確認できていません。
          </p>
          {to.tel && <a href={`tel:${to.tel}`} style={{ ...linkStyle, color: "#3E6FB0" }}>駅に電話で確かめる（{to.tel}）</a>}
        </>
      ) : (
        <>
          <Heading>1　{from.name}駅：地上からホームへ</Heading>
          {it.departure ? (
            <>
              <p style={{ margin: "0 0 8px", fontSize: 14, color: S.soft }}>
                {first && `${directionText(first)}のホーム`}
              </p>
              <RouteList steps={routeSteps(graph, it.departure)} />
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, fontWeight: 700 }}>
              地上から乗るホームまでの連続した経路を確認できていません。
            </p>
          )}

          <Heading>2　乗る号車</Heading>
          {it.boardCar != null && formationsDiffer(it) ? (
            <div style={{ fontSize: 15, lineHeight: 1.7 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {it.carBasis.formations.map((f) => (
                  <span key={f.cars} style={{ display: "inline-block", border: `2px solid ${S.ink}`, borderRadius: 4, padding: "2px 12px", fontSize: 22, fontWeight: 800 }}>
                    {f.cars}両編成なら{f.car}号車付近
                  </span>
                ))}
              </div>
              <p style={{ margin: "8px 0 0" }}>
                {to.name}駅で、このエレベーターから地上へ出られます。電車の両数で号車が変わります。
                何両編成かは、駅の発車案内やホームの乗車位置の表示で確かめてください。1号車は{it.carBasis.carOneEnd}の端です。
              </p>
              {it.sameCar === true && <p style={{ margin: "4px 0 0" }}>{from.name}駅でも同じ号車のエレベーターから入るので、ホームを歩く必要はありません。</p>}
              <div style={{ marginTop: 8 }}><ConfidenceTag level={it.carBasis.confidence} /></div>
            </div>
          ) : it.boardCar != null ? (
            <div style={{ fontSize: 15, lineHeight: 1.7 }}>
              <span style={{ display: "inline-block", border: `2px solid ${S.ink}`, borderRadius: 4, padding: "2px 12px", fontSize: 28, fontWeight: 800 }}>
                {it.boardCar}号車付近
              </span>
              <p style={{ margin: "8px 0 0" }}>
                {to.name}駅で、{it.boardCar}号車付近のエレベーターから地上へ出られます。
                1号車は{it.carBasis.carOneEnd}の端（{formationText(it.carBasis)}）です。
              </p>
              {it.sameCar === true && <p style={{ margin: "4px 0 0" }}>{from.name}駅でも同じ号車のエレベーターから入るので、ホームを歩く必要はありません。</p>}
              <div style={{ marginTop: 8 }}><ConfidenceTag level={it.carBasis.confidence} /></div>
            </div>
          ) : (
            <div style={{ fontSize: 15, lineHeight: 1.7 }}>
              <p style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>号車位置は未確認</p>
              <p style={{ margin: "4px 0 0", color: S.soft }}>
                この出口へ向かうエレベーターの位置を、号車で示す資料がありません。ホームの案内表示で確かめてください。
              </p>
            </div>
          )}
          {it.warnings.filter((w) => w.type === "walk_on_platform").map((w) => (
            <p key={w.type} style={{ margin: "8px 0 0", fontSize: 14, lineHeight: 1.7, fontWeight: 700 }}>{warningText(w)}</p>
          ))}

          <Heading>3　{to.name}駅：ホームから地上へ</Heading>
          <RouteList steps={routeSteps(graph, it.arrival)} />

          <Heading>この行程の確かさ</Heading>
          <ConfidenceTag level={it.confidence} />
          {it.status !== "confirmed" && (
            <p style={{ margin: "8px 0 0", fontSize: 14, fontWeight: 700 }}>全体を確認済みとは言えません。次の点が未確認です。</p>
          )}
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 14, lineHeight: 1.8 }}>
            {it.warnings.filter((w) => w.type !== "no_car" && w.type !== "walk_on_platform").map((w, i) => (
              <li key={w.type + i}>{warningText(w)}</li>
            ))}
            {it.conditions.length > 0 && <li>駅係員の対応が必要な設備を含みます（{[...new Set(it.conditions)].join("、")}）。</li>}
          </ul>

          {itineraries.length > 1 && (
            <>
              <Heading>ほかの出口で降りる</Heading>
              <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {itineraries.slice(0, 8).map((o) => {
                  const x = exitNode(o);
                  return (
                    <li key={o.id}>
                      <button type="button" aria-pressed={o.id === it.id} onClick={() => setPicked(o.id)} style={{
                        ...linkStyle, width: "100%", border: 0, background: o.id === it.id ? S.surface : "transparent",
                        cursor: "pointer", justifyContent: "space-between", textAlign: "left", fontFamily: "inherit",
                      }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          {x.kind === "exit" ? <ExitSign name={x.name} /> : <span>{x.name}</span>}
                          {sameName(x.name) && viaGate(o) && (
                            <span style={{ fontSize: 13, color: S.soft, fontWeight: 600 }}>{viaGate(o)}から</span>
                          )}
                          {o.arrivalConfidence === "estimated" && (
                            <span style={{ fontSize: 12, fontWeight: 800, color: CONF5_COLOR.estimated, border: `1px solid ${CONF5_COLOR.estimated}`, borderRadius: 4, padding: "0 6px" }}>推定</span>
                          )}
                        </span>
                        <span style={{ fontSize: 13, color: S.soft, fontWeight: 600 }}>
                          {o.boardCar != null ? carText(o) : "号車は未確認"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}

      <Heading>今日のエレベーター</Heading>
      {[from, to].map((st) => (
        <div key={st.id} style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: S.soft }}>{st.name}駅</div>
          <LiveElevators live={live} elevators={elevatorsOfStation(graph, st.id)} />
        </div>
      ))}

      {it && (
        <>
          <Heading>案内が違っていたら</Heading>
          <ReportForm target={`journey:${it.id}`} />
        </>
      )}

      <Heading>出典</Heading>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
        {sourcesOf(graph, from, to, ...(it ? [it.departure, it.arrival].filter(Boolean).flatMap((r) => r.segmentIds.map((id) => idx.segment.get(id))) : [])).map((s) => (
          <li key={s.id}>
            {s.publisher}「{s.title}」{s.effectiveDate && `（${fmtDate(s.effectiveDate)}時点）`}
            {s.reuseStatus === "permission_pending" && <b>（開発用・許諾確認中）</b>}
          </li>
        ))}
      </ul>
      <a href={href.sources()} style={{ ...linkStyle, color: "#3E6FB0" }}>出典の詳細と更新方針<ChevronRight size={18} aria-hidden="true" /></a>
    </Shell>
  );
}
