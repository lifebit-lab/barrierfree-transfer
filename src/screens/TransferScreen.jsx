import React, { useState, useEffect, useMemo } from "react";
import { ChevronLeft, ArrowDownUp, MoveRight, Accessibility, Baby, Footprints, Check, CircleHelp, ExternalLink, WifiOff } from "lucide-react";
import { T } from "../tokens";
import network from "../data/network.json";
import platformEv from "../data/platform-ev.json";
import { PROFILES } from "../data/profiles";
import { stationList } from "../lib/stations";
import { findRoute } from "../lib/route";
import { toCards, arrivalStepFree } from "../lib/journey";
import { outagesForStations, hasDisruption } from "../lib/live";
import RideCard from "../components/RideCard";
import StationPicker from "../components/StationPicker";
import { href } from "../lib/hashRoute";

const PROFILE_ICONS = { wheel: Accessibility, baby: Baby, slow: Footprints };

/* 駅間の乗換経路（都営内のみ）。駅構内案内への作り替えに伴い補助画面にした（指示書4.2・9.4）。 */
export default function TransferScreen() {
  const [profile, setProfile] = useState("wheel");
  const [from, setFrom] = useState("新橋");
  const [to, setTo] = useState("六本木");
  const [aggs, setAggs] = useState({});
  const [live, setLive] = useState({ state: "loading" });
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);

  // オンライン/オフラインの監視（PWA・地下/電波弱を想定）
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);

  /* 層C：層A（即時描画）の上に非同期でライブ情報をパッチする。
     オフライン時は取得しない（層Aは保存済みデータでそのまま動く）。
     失敗しても層Aの表示は維持し、取れなかったことを明示する。 */
  useEffect(() => {
    if (!online) return;
    setLive({ state: "loading" });
    let alive = true;
    fetch("/api/live")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { if (alive) setLive({ state: "ready", ...d }); })
      .catch(() => { if (alive) setLive({ state: "error" }); });
    return () => { alive = false; };
  }, [online]);

  const stationOptions = useMemo(() => stationList(network), []);

  const pNote = PROFILES.find((p) => p.id === profile)?.note;
  // 層A（network.json）の上で経路を解き、画面の部品が受け取る形に変換する
  const route = useMemo(() => findRoute(network, from, to, profile), [from, to, profile]);
  const cards = useMemo(() => toCards(network, route, platformEv.stations), [route]);
  const stepFree = arrivalStepFree(network, route);
  // 出発駅のEVが未確認なら「EVでホームへ」とは言えない
  const originStepFree = network.stations[from]?.stepFree ?? null;
  const swap = () => { setFrom(to); setTo(from); };

  const liveReady = online && live.state === "ready";
  // 経路に関係する駅のEV停止だけを見る
  const routeOutages = useMemo(
    () => (liveReady ? outagesForStations(live.evOutages, cards.map((c) => c.arriveAt).concat(from)) : []),
    [liveReady, live.evOutages, cards, from],
  );
  // 経路に関わる路線の運行情報
  const routeLineIds = useMemo(
    () => new Set(cards.map((c) => c.lineId).filter(Boolean)),
    [cards],
  );
  const routeTrains = liveReady
    ? (live.trains ?? []).filter((t) => routeLineIds.size === 0 || routeLineIds.has(t.lineId))
    : [];
  const disrupted = hasDisruption(routeTrains);

  // 利用者報告の集計を取り、確信度の表示に反映する（オフライン時は層Aのまま）
  useEffect(() => {
    if (!online || cards.length === 0) return;
    const q = cards.map((c) => `target=${encodeURIComponent(c.target)}`).join("&");
    let alive = true;
    fetch(`/api/confidence?${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.aggs) setAggs(d.aggs); })
      .catch(() => {});
    return () => { alive = false; };
  }, [cards, online]);

  return (
    <div style={{ minHeight: "100vh", background: T.bg, fontFamily: T.font, color: T.ink }}>
      <style>{`
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        @media (prefers-reduced-motion: no-preference) {
          .stand-here { animation: ph 1.8s ease-in-out infinite; }
          @keyframes ph { 0%,100%{ box-shadow:0 0 0 0 ${T.confirmed}00 } 50%{ box-shadow:0 0 0 4px ${T.confirmed}22 } }
          .shimmer { background-size:200% 100%; animation: sh 1.2s linear infinite; }
          @keyframes sh { 0%{ background-position:200% 0 } 100%{ background-position:-200% 0 } }
        }
        button:focus-visible, a:focus-visible, select:focus-visible { outline: 3px solid ${T.estimated}; outline-offset: 2px; border-radius: 8px; }
        .sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }
      `}</style>

      <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px 16px 56px" }}>
        {/* ヘッダー */}
        <div style={{ marginBottom: 16 }}>
          <a href={href.home()} style={{
            display: "inline-flex", alignItems: "center", gap: 2, minHeight: 44, borderRadius: 8,
            color: T.estimated, fontWeight: 700, fontSize: 14, textDecoration: "none",
          }}>
            <ChevronLeft size={18} aria-hidden="true" /> 駅のバリアフリー案内
          </a>
          <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: "-.01em" }}>
            乗換を調べる（都営内のみ）
          </h1>
          {/* 収録範囲と、できないことを最初に示す。
              号車案内は編成の向きが公開データに無く断定できないため出していない。 */}
          <div style={{ marginTop: 7, display: "flex", flexWrap: "wrap", gap: 6 }}>
            <span style={{
              fontSize: 11, fontWeight: 700,
              color: T.confirmed, background: T.confirmed + "12",
              border: `1px solid ${T.confirmed}33`, borderRadius: 999, padding: "3px 9px",
            }}>
              収録：都営地下鉄4路線・{Object.keys(network.stations).length}駅
            </span>
            <span style={{
              fontSize: 11, fontWeight: 700,
              color: T.soft, background: T.unknown + "12",
              border: `1px solid ${T.unknown}33`, borderRadius: 999, padding: "3px 9px",
            }}>
              号車案内は未収録
            </span>
          </div>
        </div>

        {/* 入力 */}
        <div style={{
          background: T.card, border: `1px solid ${T.line}`, borderRadius: 16,
          padding: 14, marginBottom: 14,
        }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
            <StationPicker label="出発" stations={stationOptions} value={from} onChange={setFrom} />
            <button onClick={swap} aria-label="出発と到着を入れ替え" style={{
              flexShrink: 0, width: 44, height: 44, borderRadius: 10, cursor: "pointer",
              background: "#FBFCFD", border: `1px solid ${T.line}`, color: T.soft,
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <ArrowDownUp size={18} aria-hidden="true" style={{ transform: "rotate(90deg)" }} />
            </button>
            <StationPicker label="到着" stations={stationOptions} value={to} onChange={setTo} />
          </div>
          {/* プロフィールチップ */}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            {PROFILES.map((p) => {
              const on = profile === p.id; const Icon = PROFILE_ICONS[p.id];
              return (
                <button key={p.id} onClick={() => setProfile(p.id)} aria-pressed={on}
                  aria-label={`対象：${p.label}`} style={{
                  flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                  padding: "9px 4px", cursor: "pointer", minHeight: 44,
                  borderRadius: 12, fontSize: 12, fontWeight: 700,
                  color: on ? T.confirmed : T.soft,
                  background: on ? T.confirmed + "10" : "#FBFCFD",
                  border: `1.5px solid ${on ? T.confirmed : T.line}`,
                }}>
                  <Icon size={18} aria-hidden="true" /> {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ライブ状況バナー（層C）。動的更新を読み上げるライブ領域 */}
        <div role="status" aria-live="polite" style={{ marginBottom: 14 }}>
          {!online ? (
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              background: T.unknown + "12", border: `1px solid ${T.unknown}40`, borderRadius: 12,
              padding: "10px 12px", fontSize: 12.5, fontWeight: 600, color: T.soft,
            }}>
              <WifiOff size={15} />
              オフライン：保存済みデータ（層A）を表示中・運行/EVの最新状況は未取得
            </div>
          ) : live.state === "loading" ? (
            <div className="shimmer" style={{
              height: 40, borderRadius: 12,
              background: `linear-gradient(90deg, ${T.line}55, ${T.line}AA, ${T.line}55)`,
            }} />
          ) : live.state === "error" ? (
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              background: T.check + "0E", border: `1px solid ${T.check}40`, borderRadius: 12,
              padding: "10px 12px", fontSize: 12.5, fontWeight: 600, color: T.check,
            }}>
              <span style={{ width: 7, height: 7, borderRadius: 99, background: T.check }} />
              最新の運行・EV情報を取得できませんでした（当日要確認）
              <a href="https://www.kotsu.metro.tokyo.jp/subway/" target="_blank" rel="noreferrer" style={{
                marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 4,
                color: T.estimated, fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap",
              }}>
                都営交通で確認 <ExternalLink size={13} />
              </a>
            </div>
          ) : (
            <div style={{
              display: "flex", alignItems: "flex-start", gap: 8,
              background: T.card, border: `1px solid ${disrupted ? T.alert + "40" : T.line}`,
              borderRadius: 12, padding: "10px 12px", fontSize: 13, fontWeight: 600,
            }}>
              <span style={{
                width: 7, height: 7, borderRadius: 99, marginTop: 5, flexShrink: 0,
                background: disrupted ? T.alert : T.confirmed,
              }} />
              <div style={{ flex: 1, lineHeight: 1.5 }}>
                {routeTrains.length === 0 ? (
                  "この経路の運行情報は取得できていません"
                ) : disrupted ? (
                  // 乱れている路線だけを出す（平常の路線を並べても判断に使えない）
                  routeTrains.filter((t) => t.text).map((t) => (
                    <div key={t.lineId} style={{ color: T.alert }}>
                      {network.lines[t.lineId]?.name ?? t.lineId}：{t.text}
                    </div>
                  ))
                ) : (
                  <>運行：平常（経路上の{routeTrains.length}路線）</>
                )}
                {routeOutages.length > 0 && (
                  <div style={{ color: T.alert, fontWeight: 700, marginTop: 4 }}>
                    本日エレベーター点検：
                    {[...new Set(routeOutages.map((o) => o.station))].join("、")}
                  </div>
                )}
                {live.partial && (
                  <div style={{ color: T.check, fontWeight: 600, marginTop: 4, fontSize: 12 }}>
                    一部の情報を取得できませんでした（{(live.missing ?? []).join("、")}）
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 行程タイムライン */}
        {route.ok ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: T.soft, fontSize: 12.5, fontWeight: 700, paddingLeft: 2 }}>
              <Footprints size={15} aria-hidden="true" />
              {route.from}駅 入場{originStepFree === true
                ? " → EVでホームへ"
                : " → ホームまでの段差なし経路は未確認"}
              <span style={{ marginLeft: "auto", fontWeight: 800 }}>
                計{route.totalMinutes}分・乗換{route.transferCount}回
              </span>
            </div>
            {cards.map((card, i) => (
              <React.Fragment key={card.target + i}>
                <RideCard leg={card}
                  outages={routeOutages.filter((o) => o.station === card.arriveAt)}
                  profileNote={pNote} routeKey={`${from}→${to}`} aggs={aggs} />
                {card.transferAt && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: T.soft, fontSize: 12.5, fontWeight: 700, paddingLeft: 2 }}>
                    <MoveRight size={15} /> {card.transferAt}駅で乗換
                  </div>
                )}
              </React.Fragment>
            ))}
            <div style={{
              background: stepFree === true ? "#F1F5F4" : T.check + "0E",
              border: `1px solid ${stepFree === true ? T.line : T.check + "40"}`, borderRadius: 14,
              padding: "12px 14px", fontSize: 13, fontWeight: 700, color: T.ink,
              display: "flex", alignItems: "center", gap: 8,
            }}>
              {/* 段差なしを名乗れるのは、経路上すべての乗換と到着駅が確認できたときだけ */}
              {stepFree === true ? (
                <><Check size={16} color={T.confirmed} strokeWidth={3} aria-hidden="true" />
                  {route.to}駅 到着・段差なし経路</>
              ) : (
                <><CircleHelp size={16} color={T.check} strokeWidth={3} aria-hidden="true" />
                  {route.to}駅 到着・{stepFree === false
                    ? "段差なしでの移動は確認できていません"
                    : "段差なし経路は未確認です"}</>
              )}
            </div>
          </div>
        ) : (
          <div style={{
            background: T.card, border: `1px solid ${T.line}`, borderRadius: 16, padding: 18,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: T.soft, fontWeight: 800, fontSize: 14 }}>
              <CircleHelp size={18} aria-hidden="true" /> {
                route.reason === "same" ? "同じ駅が選ばれています"
                  : route.reason === "unknown_station" ? "この駅はまだ収録できていません"
                    : "この区間をつなぐ経路が見つかりませんでした"
              }
            </div>
            <div style={{ fontSize: 13, color: T.ink, marginTop: 9, lineHeight: 1.6 }}>
              {route.reason === "same"
                ? "出発と到着に別の駅を選んでください。"
                : <>収録済みの路線だけでは、この区間をつなぐ経路を確認できませんでした。<b>不確かな案内はしません</b>。下記の公式経路検索をご利用ください。</>}
            </div>
            {route.reason !== "same" && (
              <a href="https://www.ecomo-rakuraku.jp/ja" target="_blank" rel="noreferrer" style={{
                display: "inline-flex", alignItems: "center", gap: 6, marginTop: 12,
                fontSize: 13, fontWeight: 700, color: T.estimated, textDecoration: "none",
                background: T.estimated + "10", border: `1px solid ${T.estimated}33`,
                borderRadius: 999, padding: "8px 14px", minHeight: 44,
              }}>
                らくらくおでかけネットで調べる <ExternalLink size={14} />
              </a>
            )}
          </div>
        )}

        {/* 出典。CC BY はクレジット表示が義務。
            ハードコードせず network.json が持つ帰属情報から出す。 */}
        <footer style={{ marginTop: 24, fontSize: 11, color: T.soft, lineHeight: 1.7 }}>
          <div style={{ fontWeight: 700, marginBottom: 5, color: T.ink }}>出典</div>
          <ul style={{ margin: 0, paddingLeft: 16 }}>
            {network._generated.attribution.map((a) => (
              <li key={a.name} style={{ marginBottom: 3 }}>
                {a.url ? (
                  <a href={a.url} target="_blank" rel="noreferrer"
                    style={{ color: T.estimated, textDecoration: "none" }}>{a.name}</a>
                ) : a.name}
                （{a.license}）— {a.used}
              </li>
            ))}
            {liveReady && (live.attribution ?? []).map((a) => (
              <li key={a} style={{ marginBottom: 3 }}>{a}</li>
            ))}
          </ul>
          <div style={{ marginTop: 9 }}>
            段差なし情報は事業者の公表内容にもとづく推定で、実地確認ではありません。
            確認日は各区間に表示しています。当日の状況は駅の案内や連絡先でご確認ください。
          </div>
        </footer>
      </div>
    </div>
  );
}
