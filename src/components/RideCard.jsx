import { useRef, useState } from "react";
import { Check, X, ChevronDown, CircleAlert } from "lucide-react";
import { T, CONF } from "../tokens";
import { effectiveConfidence } from "../lib/confidence";
import { transferWarning } from "../lib/journey";
import { classifyOutages, outageHours } from "../lib/live";
import Badge from "./Badge";
import CarStrip from "./CarStrip";

const rbtn = (c) => ({
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4,
  cursor: "pointer", fontSize: 12, fontWeight: 700, color: c, background: "transparent",
  border: `1px solid ${c}55`, borderRadius: 999, padding: "4px 14px",
  // 運動機能に制約のある利用者が主な対象なので44pxを下回らせない
  minHeight: 44,
});

/* 報告済みの対象をセッション内で覚える。
   ReportRow は詳細の開閉で unmount されるため、コンポーネント状態だけでは
   閉じて開き直すたびに同じ対象へ送れてしまう。否定2件で確信度が下がる設計なので、
   1人の重複が閾値に達しないようにする。 */
const STORE_KEY = "bf-reported";

const readReported = () => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(STORE_KEY) || "[]"));
  } catch {
    return new Set(); // 非対応・プライベートモードでは記憶しない
  }
};

const markReported = (target) => {
  try {
    const s = readReported();
    s.add(target);
    sessionStorage.setItem(STORE_KEY, JSON.stringify([...s]));
  } catch {
    // 記憶できない環境でも、同一マウント中の連打は下の ref で防げる
  }
};

/* 利用者の確認報告（層Aの confidence/verifiedAt を育てる入口） */
function ReportRow({ target }) {
  const [sent, setSent] = useState(() => readReported().has(target));
  // ref は再描画を待たないため、同一フレーム内の連打も確実に弾ける
  const sending = useRef(false);

  const send = (verdict) => {
    if (sending.current || sent) return;
    sending.current = true;
    markReported(target);
    setSent(true); // 楽観的に謝意表示（オフライン/失敗でも体験は止めない）
    fetch("/api/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, verdict }),
    }).catch(() => {});
  };

  if (sent) return (
    <div style={{ fontSize: 12, color: T.confirmed, fontWeight: 600, marginTop: 10 }}>
      ありがとうございます。確信度の更新に使われます。
    </div>
  );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
      <span style={{ fontSize: 12, color: T.soft }}>この案内は合っていましたか？</span>
      <button onClick={() => send("ok")} style={rbtn(T.confirmed)}>
        <Check size={13} strokeWidth={3} aria-hidden="true" />合ってた
      </button>
      <button onClick={() => send("ng")} style={rbtn(T.soft)}>
        <X size={13} strokeWidth={3} aria-hidden="true" />違った
      </button>
    </div>
  );
}

export default function RideCard({ leg, outages, profileNote, routeKey, aggs }) {
  const [open, setOpen] = useState(false);
  const target = leg.target ?? `${routeKey}:${leg.line}@${leg.arriveAt}`;
  // 利用者の報告を反映した確信度。画面はこちらだけを見る
  const eff = effectiveConfidence(leg.confidence, aggs?.[target]);
  const k = CONF[eff.confidence];
  const outageKind = classifyOutages(outages);
  const warn = transferWarning(leg);
  return (
    <div style={{
      background: T.card, border: `1px solid ${T.line}`, borderRadius: 16,
      padding: 16, boxShadow: "0 1px 2px rgba(20,36,59,.04)",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 2 }}>
        <span style={{
          width: 10, height: 10, borderRadius: 3, background: leg.color, flexShrink: 0,
        }} />
        <span style={{ fontWeight: 800, fontSize: 15, color: T.ink }}>{leg.line}</span>
        <span style={{ marginLeft: "auto" }}><Badge conf={eff.confidence} /></span>
      </div>
      <div style={{ fontSize: 12.5, color: T.soft, marginLeft: 20 }}>
        {leg.arriveAt} で下車{leg.minutes ? `（約${leg.minutes}分）` : ""}
      </div>

      {/* 確信度を下げた事実と理由を、詳細を開かなくても分かる位置に出す */}
      {eff.downgraded && (
        <div style={{
          marginTop: 9, fontSize: 12, fontWeight: 600, color: T.check,
          background: T.check + "10", border: `1px solid ${T.check}33`,
          borderRadius: 8, padding: "7px 9px", lineHeight: 1.5,
        }}>
          利用者から「違った」の報告が{eff.ng}件あり、確信度を下げています。
        </div>
      )}

      <CarStrip {...leg} conf={eff.confidence} />

      {/* 到着駅のEV情報 */}
      <div style={{
        display: "flex", gap: 8, alignItems: "flex-start", marginTop: 12,
        fontSize: 13.5, color: T.ink, lineHeight: 1.5,
      }}>
        <span style={{
          fontSize: 11, fontWeight: 800, color: k.c, background: k.c + "14",
          borderRadius: 6, padding: "2px 6px", marginTop: 1, flexShrink: 0,
        }}>EV</span>
        <span>{leg.evPlace}{leg.toGate ? `。降車後の歩行 約${leg.toGate}m` : ""}。</span>
      </div>

      {/* 段差なしが確認できていない乗換の警告（層Aの構造的な話） */}
      {warn && (() => {
        const c = warn.severe ? T.alert : T.check;
        return (
          <div role="alert" style={{
            marginTop: 12, background: c + "0E", border: `1px solid ${c}40`,
            borderRadius: 10, padding: "10px 12px",
          }}>
            <div style={{ display: "flex", gap: 7, alignItems: "center", color: c, fontWeight: 800, fontSize: 13 }}>
              <CircleAlert size={15} aria-hidden="true" />{warn.title}
            </div>
            <ol style={{ margin: "7px 0 0", paddingLeft: 18, fontSize: 12.5, color: T.ink, lineHeight: 1.65 }}>
              <li>改札で「{leg.transferAt}駅で乗換、段差のない経路を案内してほしい」と伝える</li>
              <li>車椅子は番線までの介助・スロープ対応を依頼できる（当日の申し出でも可）</li>
              <li>駅員対応の待ち時間が出るため、乗換に+10分を見込む</li>
            </ol>
          </div>
        );
      })()}

      {/* 層C：本日のEV点検。設置場所と時間帯は東京都交通局の公開データそのもの */}
      {outageKind !== "none" && (() => {
        const broken = outageKind === "route-broken";
        const c = broken ? T.alert : T.check;
        const hours = outageHours(outages);
        return (
          <div role="alert" style={{
            marginTop: 12, background: c + "0E", border: `1px solid ${c}40`,
            borderRadius: 10, padding: "10px 12px",
          }}>
            <div style={{ display: "flex", gap: 7, alignItems: "center", color: c, fontWeight: 800, fontSize: 13 }}>
              <CircleAlert size={15} aria-hidden="true" />
              {broken
                ? `本日 ${leg.arriveAt}駅は地上〜ホームのエレベーターが点検で停止します`
                : `本日 ${leg.arriveAt}駅のエレベーターが点検で停止します`}
            </div>
            <ul style={{ margin: "7px 0 0", paddingLeft: 18, fontSize: 12.5, color: T.ink, lineHeight: 1.65 }}>
              {outages.map((o, i) => (
                <li key={o.evId ?? i}>
                  {o.place}
                  {o.floors ? `（${o.floors}）` : ""}
                  {o.from && o.to ? ` ${o.from}〜${o.to}` : ""}
                  {o.stepFreeRoute ? "・段差なし経路のEV" : ""}
                </li>
              ))}
            </ul>
            <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12.5, color: T.ink, lineHeight: 1.65 }}>
              {broken && <li>この時間帯は段差なしでの乗降が難しくなります。時間をずらすか経路の変更を検討してください</li>}
              {!broken && <li>他のエレベーターが使えるか駅係員にご確認ください</li>}
              {leg.tel && <li>事前に駅へ相談できます：{leg.tel}</li>}
              <li>改札で「{leg.arriveAt}でエレベーター介助」と申し出る（スロープ対応）</li>
            </ol>
            {hours && (
              <div style={{ fontSize: 11.5, color: T.soft, marginTop: 7 }}>
                点検時間帯 {hours}・出典：東京都交通局 エレベーター点検・工事日程データ
              </div>
            )}
          </div>
        );
      })()}

      {/* プロフィール別の注記 */}
      {profileNote && (
        <div style={{
          marginTop: 12, fontSize: 12.5, color: T.ink, background: "#F1F5F4",
          border: `1px solid ${T.line}`, borderRadius: 10, padding: "9px 11px", lineHeight: 1.55,
        }}>
          {profileNote}
        </div>
      )}

      {/* 鮮度＋詳細開示 */}
      <button onClick={() => setOpen(!open)} aria-expanded={open}
        aria-label={`出典と降車後の導線を${open ? "閉じる" : "開く"}（${leg.verifiedAt}確認・出典${leg.source?.length ?? 0}件）`} style={{
        marginTop: 12, display: "flex", alignItems: "center", gap: 6, width: "100%",
        background: "transparent", border: "none", cursor: "pointer",
        fontSize: 11.5, color: T.soft, padding: "4px 0", minHeight: 44,
      }}>
        <span aria-hidden="true">{leg.verifiedAt} 確認 ・ 出典 {leg.source?.length ?? 0}件</span>
        <ChevronDown size={14} aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }} />
      </button>
      {open && (
        <div style={{ marginTop: 9, paddingTop: 10, borderTop: `1px solid ${T.line}` }}>
          {leg.route?.length > 0 && (
            <>
              <div style={{ fontSize: 12, color: T.soft, fontWeight: 700, marginBottom: 5 }}>降車後の導線</div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: T.ink, lineHeight: 1.7 }}>
                {leg.route.map((r, i) => <li key={i}>{r}</li>)}
              </ol>
            </>
          )}
          <div style={{ fontSize: 11.5, color: T.soft, marginTop: 9 }}>
            出典：{leg.source?.join(" / ") ?? "（出典未設定）"}
          </div>
          <ReportRow target={target} />
        </div>
      )}
    </div>
  );
}
