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

// ルートは "出発→到着" をキーに引く。収録が無いペアは⚪フォールバック（設計図 §4）。
export const JOURNEYS = {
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

  "新宿→上野": {
    from: "新宿", to: "上野",
    legs: [
      {
        type: "ride", line: "JR山手線", color: "#9ACD32", dir: "池袋・上野方面（外回り）",
        cars: 11, recommendedCar: 8, doorNo: null, side: "進行方向 右",
        evPlace: "上野駅周辺でEV・段差なし経路を確認（下記出典）。ホーム上の号車位置は要確認", evIndex: 6.8,
        arriveAt: "上野", confidence: "estimated",
        route: ["降車後 右手のEVで改札階へ", "公園口またはしのばず口へ"],
        toGate: 55,
        ...(fac("上野") || { source: ["（出典未設定）"], verifiedAt: "—" }),
      },
    ],
  },

  "渋谷→新宿": {
    from: "渋谷", to: "新宿",
    legs: [
      {
        type: "ride", line: "JR山手線", color: "#9ACD32", dir: "新宿・池袋方面（内回り）",
        cars: 11, recommendedCar: null, doorNo: null, side: "進行方向 左",
        evPlace: "新宿駅周辺でEV・段差なし経路を確認（下記出典）。ホーム上の号車位置は要確認", evIndex: 6,
        arriveAt: "新宿", confidence: "estimated",
        route: ["降車後 EVで改札階へ", "南口・甲州街道方面はEV経由で"],
        toGate: 70,
        ...(fac("新宿") || { source: ["（出典未設定）"], verifiedAt: "—" }),
      },
    ],
  },

  "新宿→池袋": {
    from: "新宿", to: "池袋",
    legs: [
      {
        type: "ride", line: "JR山手線", color: "#9ACD32", dir: "池袋・田端方面（内回り）",
        cars: 11, recommendedCar: null, doorNo: null, side: "進行方向 左",
        evPlace: "池袋駅周辺でEV・段差なし経路を確認（下記出典）。ホーム上の号車位置は要確認", evIndex: 6,
        arriveAt: "池袋", confidence: "estimated",
        route: ["降車後 EVで改札階へ", "東口・西口とも段差なし経路あり"],
        toGate: 60,
        ...(fac("池袋") || { source: ["（出典未設定）"], verifiedAt: "—" }),
      },
    ],
  },

  "上野→渋谷": {
    from: "上野", to: "渋谷",
    legs: [
      {
        type: "ride", line: "JR山手線", color: "#9ACD32", dir: "池袋・新宿方面（外回り）",
        cars: 11, recommendedCar: null, doorNo: null, side: "進行方向 右",
        evPlace: "渋谷駅周辺でEV・段差なし経路を確認（下記出典）。ホーム上の号車位置は要確認", evIndex: 6,
        arriveAt: "渋谷", confidence: "estimated",
        route: ["降車後 EVで改札階へ", "ハチ公口・新南口方面はEV経由で"],
        toGate: 65,
        ...(fac("渋谷") || { source: ["（出典未設定）"], verifiedAt: "—" }),
      },
    ],
  },
};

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
