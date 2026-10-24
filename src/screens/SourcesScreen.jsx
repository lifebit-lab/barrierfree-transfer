import { S } from "../tokens";
import { fmtDate } from "../lib/stationView";
import { href } from "../lib/hashRoute";
import Shell, { Back } from "./Shell";
import { h2Style } from "./styles";

/* 情報詳細（指示書8.6）。出典・基準日・確認日・ライセンスと、更新の方針。
   内部の利用条件の管理情報（reuseStatus など）は出さない。 */
export default function SourcesScreen({ graph }) {
  return (
    <Shell>
      <Back to={href.home()} label="駅をさがす" />
      <h1 style={{ margin: "8px 0 0", fontSize: 22, fontWeight: 800 }}>情報の出典と更新方針</h1>

      <h2 style={h2Style}>出典</h2>
      <ul className="rows" style={{ listStyle: "none", margin: 0, padding: 0, fontSize: 14, lineHeight: 1.7 }}>
        {graph.sources.map((s) => (
          <li key={s.id} style={{ padding: "10px 0" }}>
            <div style={{ fontWeight: 800 }}>
              {s.url ? <a href={s.url} target="_blank" rel="noreferrer" style={{ color: "#3E6FB0" }}>{s.title}</a> : s.title}
            </div>
            <div style={{ color: S.soft }}>
              {s.publisher}{s.license && `（${s.license}）`}
              {s.effectiveDate && `・${fmtDate(s.effectiveDate)}時点`}
              ・{fmtDate(s.checkedAt)}確認
            </div>
          </li>
        ))}
        <li style={{ padding: "10px 0" }}>
          <div style={{ fontWeight: 800 }}>当日のエレベーター点検・運行情報</div>
          <div style={{ color: S.soft }}>東京都交通局（CC BY）／公共交通オープンデータセンター（CC BY 4.0）・開いたときに取得</div>
        </li>
      </ul>

      <h2 style={h2Style}>この案内の見方</h2>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.8 }}>
        <li>「公式資料に記載」は、事業者の公表資料にあることを示します。現在も利用できるとは限りません。</li>
        <li>「推定情報」は、資料どうしを組み合わせて推定したものです。現地の案内で確かめてください。</li>
        <li>情報が無いものは「未確認」「情報未登録」と表示し、番号や位置を推測で出しません。</li>
        <li>点検予定に無い故障などの停止は、この案内では分かりません。</li>
      </ul>

      <h2 style={h2Style}>更新の方針</h2>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.8 }}>
        エレベーターと出口の対応は、東京都が毎月公開する点検予定のデータから作っています。
        その月に点検のあるエレベーターしか載らないため、毎月取り込んで少しずつ増やしています。
        位置情報や移動の履歴は保存しません。
      </p>
    </Shell>
  );
}
