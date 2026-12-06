import { S } from "../tokens";
import { outagesFor, hasOutageSource, fmtTime } from "../lib/stationView";

const OFFICIAL = "https://www.kotsu.metro.tokyo.jp/subway/";

/**
 * 当日のエレベーターの点検・停止。
 * 停止情報が見つからないことを「稼働中」と言わない（指示書6.8・10）。
 */
export default function LiveElevators({ live, elevators }) {
  const box = { fontSize: 14, lineHeight: 1.7 };
  let body;
  if (!hasOutageSource(elevators)) {
    // 取得元が無い駅（東京メトロなど）。通信の状態にかかわらず、停止が無いのではなく、このアプリでは分からない
    body = (
      <p style={{ margin: 0 }}>
        <b>この駅のエレベーターの停止情報は、このアプリでは取得できません。</b>
        事業者の公式サイトで確かめてください。
      </p>
    );
  } else if (live.state === "offline") {
    body = <p style={{ margin: 0 }}>オフラインです。保存済みの設備情報を表示しています。<b>最新の停止情報は未確認です。</b></p>;
  } else if (live.state === "loading" || live.state === "idle") {
    body = <p style={{ margin: 0, color: S.soft }}>停止情報を取得しています…</p>;
  } else if (live.state === "error") {
    body = (
      <p style={{ margin: 0 }}>
        <b>最新の停止情報は確認できません。</b>
        <a href={OFFICIAL} target="_blank" rel="noreferrer" style={{ color: "#3E6FB0", fontWeight: 700 }}>都営地下鉄の公式サイト</a>
        で確かめてください。
      </p>
    );
  } else {
    const hits = outagesFor(elevators, live.evOutages);
    const at = fmtTime(live.fetchedAt);
    body = hits.length > 0 ? (
      <ul style={{ margin: 0, paddingLeft: 18, color: S.alert, fontWeight: 700 }}>
        {hits.map((o, i) => (
          <li key={o.evId + i}>
            エレベーター（{elevators.find((n) => n.externalId === o.evId)?.name.replace(/^エレベーター（|）$/g, "") ?? o.place}）が
            {o.from && o.to ? `${o.from}〜${o.to}` : "本日"} 点検で止まります
          </li>
        ))}
      </ul>
    ) : (
      <p style={{ margin: 0 }}>
        本日の点検予定は見つかりませんでした{at && `（${at}取得）`}。
        <span style={{ color: S.soft }}>点検予定に無い故障などの停止は含まれません。</span>
      </p>
    );
  }
  return <div role="status" aria-live="polite" style={box}>{body}</div>;
}
