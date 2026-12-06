import { useEffect } from "react";
import { graph } from "./data/graph";
import { useHashRoute } from "./lib/hashRoute";
import { useLive } from "./lib/useLive";
import HomeScreen from "./screens/HomeScreen";
import StationScreen from "./screens/StationScreen";
import ExitScreen from "./screens/ExitScreen";
import CarScreen from "./screens/CarScreen";
import JourneyScreen from "./screens/JourneyScreen";
import SourcesScreen from "./screens/SourcesScreen";
import TransferScreen from "./screens/TransferScreen";

/* 画面の切り替え。本番データ（station-graph.json）は許諾済みの出典だけでできている
   （npm run build の前に validate:data が検査する）。 */
export default function App() {
  const route = useHashRoute();
  // 停止情報は駅の画面でだけ取る。乗換画面は自分で取る
  const live = useLive(["station", "exit", "go"].includes(route.name));

  /* 画面が変わったら先頭へ戻し、見出しにフォーカスを移す。
     読み上げを使う人に、画面が切り替わったことと今どこにいるかを伝えるため */
  const key = JSON.stringify(route);
  useEffect(() => {
    window.scrollTo?.(0, 0);
    const h1 = document.querySelector("h1");
    if (h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
  }, [key]);

  switch (route.name) {
    case "station": return <StationScreen graph={graph} stationId={route.stationId} live={live} />;
    case "exit": return <ExitScreen graph={graph} stationId={route.stationId} routeId={route.routeId} live={live} />;
    case "go": return <JourneyScreen graph={graph} fromId={route.fromId} toId={route.toId} profile={route.profile} live={live} />;
    case "car": return <CarScreen graph={graph} stationId={route.stationId} platformId={route.platformId} />;
    case "sources": return <SourcesScreen graph={graph} />;
    case "transfer": return <TransferScreen />;
    default: return <HomeScreen graph={graph} />;
  }
}
