import facilities from "./facilities.json";

/* 層A：構造データ（駅レイアウト / EV・ES位置 / EV最寄り車両・ドア）
   ── 手動デモ値＋国交省ほこナビDPの実データ🔵。実データは人力＋利用者報告で育てる（設計図 §6）。
   各データに source と verifiedAt を必ず付ける。 */

// ほこナビDP由来の実データ出典を付与（駅直近でEVを確認できた駅のみ🔵）
const fac = (station) => {
  const f = facilities[station];
  return f && f.confidence === "estimated" ? { source: f.source, verifiedAt: f.verifiedAt } : null;
};

// 入力候補の駅（MVPは主要乗換駅から。実データの拡充に合わせて増やす）
export const STATIONS = ["渋谷", "新宿", "池袋", "上野", "東京", "新橋", "品川"];

/* JR山手線ルートの自動生成
   外回り方向の駅順インデックス（全30駅の実際の並び）。収録済み駅のペアを一括生成する。
   これにより内回り/外回りを正確に算出（手書きの方向ミスを防ぐ）。 */
const YAMANOTE_ORDER = { 東京: 0, 品川: 6, 渋谷: 11, 新宿: 14, 池袋: 18, 上野: 26 };
const YAMANOTE_TOTAL = 30;
const YAMANOTE_STATIONS = ["東京", "上野", "池袋", "新宿", "渋谷"]; // 施設データ収録済み

function makeYamanote(from, to) {
  const a = YAMANOTE_ORDER[from], b = YAMANOTE_ORDER[to];
  const soto = ((b - a) % YAMANOTE_TOTAL + YAMANOTE_TOTAL) % YAMANOTE_TOTAL; // 外回りの歩数
  const outer = soto <= YAMANOTE_TOTAL - soto;                              // 短い方が実経路
  const f = facilities[to] || {};
  const conf = f.confidence === "estimated" ? "estimated" : "needs_check";
  return {
    from, to,
    legs: [
      {
        type: "ride", line: "JR山手線", color: "#9ACD32",
        dir: `${to}方面（${outer ? "外回り" : "内回り"}）`,
        cars: 11, recommendedCar: null, doorNo: null, side: "",
        evPlace: conf === "estimated"
          ? `${to}駅周辺でEV・段差なし経路を確認（下記出典）。ホーム上の号車位置は要確認`
          : `${to}駅直近のEV施設データは現データに収録なし・要確認`,
        evIndex: 6, arriveAt: to, confidence: conf,
        route: ["降車後 EVで改札階へ"],
        toGate: 60,
        ...(fac(to) || { source: f.source || ["（出典未設定）"], verifiedAt: f.verifiedAt || "—" }),
      },
    ],
  };
}

const yamanote = {};
for (const from of YAMANOTE_STATIONS)
  for (const to of YAMANOTE_STATIONS)
    if (from !== to) yamanote[`${from}→${to}`] = makeYamanote(from, to);

// 手動定義ルート（多区間・確認済みなど）。自動生成より優先。
const HAND = {
  // フラッグシップ：確認済み🟢の乗換デモ（銀座線→山手線）
  "渋谷→東京": {
    from: "渋谷", to: "東京",
    legs: [
      {
        type: "ride", line: "東京メトロ銀座線", color: "#F39700", dir: "表参道方面",
        cars: 6, recommendedCar: 5, doorNo: 2, side: "進行方向 右",
        evPlace: "降車ホーム 渋谷寄りの中央付近", evIndex: 4.5,
        arriveAt: "新橋", confidence: "confirmed",
        route: ["降車後、右手のEVでコンコースへ", "改札を出て直進", "JR連絡口は左手"],
        source: ["らくらくおでかけネット", "東京メトロ のりかえ出口案内"],
        verifiedAt: "2026-05", toGate: 35,
      },
      {
        type: "ride", line: "JR山手線", color: "#9ACD32", dir: "東京・上野方面",
        cars: 11, recommendedCar: 8, doorNo: null, side: "進行方向 左",
        evPlace: "中央付近（駅直近のEV施設データ未収録・要確認）", evIndex: 7.2,
        arriveAt: "東京", confidence: "needs_check",
        route: ["降車後 左手のEVで改札階へ", "丸の内側改札へ"],
        source: ["国交省 ほこナビDP：東京駅直近のEVは現データに収録なし・要確認"],
        verifiedAt: "2025-10", toGate: 60,
      },
    ],
  },
};

// ルートは "出発→到着" をキーに引く。収録が無いペアは⚪フォールバック（設計図 §4）。
export const JOURNEYS = { ...yamanote, ...HAND };

export function findJourney(from, to) {
  if (from === to) return null;
  return JOURNEYS[`${from}→${to}`] || null;
}

export const PROFILES = [
  { id: "wheel", label: "車椅子",
    note: "乗降は駅員のスロープ対応が確実にできる改札で。→番線まで介助すると伝えれば当日でも可。早めに余裕を持って。" },
  { id: "baby", label: "ベビーカー",
    note: "EVのみ経路を優先表示。混雑時はEV待ちが出るため+5分を見込んでください。" },
  { id: "slow", label: "ゆっくり歩行",
    note: "段差・急ぎを避けた導線で。エスカレーターは時間帯で上下が変わる点に特に注意。" },
];
