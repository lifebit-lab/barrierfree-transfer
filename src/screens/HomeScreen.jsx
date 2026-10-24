import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { S } from "../tokens";
import StationPicker from "../components/StationPicker";
import { stationOptions } from "../lib/stationView";
import { href } from "../lib/hashRoute";
import Shell from "./Shell";
import { linkStyle, h2Style } from "./styles";

export default function HomeScreen({ graph }) {
  const options = useMemo(() => stationOptions(graph), [graph]);
  const open = (id) => { location.hash = href.station(id); };

  return (
    <Shell>
      <header style={{ padding: "24px 0 20px" }}>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-.01em" }}>駅のバリアフリー案内</h1>
        <p style={{ margin: "6px 0 0", fontSize: 17, fontWeight: 700, color: S.soft }}>乗る位置から、地上の出口まで。</p>
      </header>

      <StationPicker label="駅名" stations={options} value={null} onChange={open} />

      {/* 対応範囲と、できないことを最初に示す */}
      <section aria-labelledby="scope" style={{ marginTop: 20, fontSize: 14, lineHeight: 1.7 }}>
        <h2 id="scope" style={h2Style}>対応している駅</h2>
        <p style={{ margin: 0 }}>都営地下鉄 {graph.stations.length}駅</p>
        <p style={{ margin: "4px 0 0", color: S.soft }}>
          {"東京メトロの駅は、資料の掲載許諾を確認中のため未対応です。"}
          {"号車（乗る位置）は、公開データに根拠が無いため全駅で未確認です。"}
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
