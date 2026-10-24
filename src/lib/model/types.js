/* 駅構内案内のデータモデル（指示書6章）。

   JS のため型は JSDoc で表し、守らせたい規則は validate.js で実行時に検査する。
   データは JSON で配るので、静的型より実行時検証のほうが保証として強い。
   詳しい説明は docs/data-model.md。 */

export const SCHEMA_VERSION = 1;

/** 再利用の可否。permission_pending に依存するレコードは本番に入れない */
export const REUSE_STATUSES = ["permission_confirmed", "permission_pending", "independently_collected"];

/** 確度（指示書7.1）。強い順 */
export const CONFIDENCE_LEVELS = [
  "independently_verified", "official_documented", "estimated", "needs_verification", "unknown",
];

export const NODE_KINDS = ["street", "entrance", "elevator", "gate", "platform", "exit", "stair_lift", "ramp", "other"];

/** 区間の移動手段。段差の有無は stepFreeStatus で別に持つ */
export const SEGMENT_MODES = [
  "walk", "elevator", "escalator", "wheelchair_escalator", "stair_lift", "ramp", "stairs", "unknown",
];

export const STEP_FREE_STATUSES = ["confirmed", "not_step_free", "conditional", "unknown"];
export const ROUTE_STATUSES = ["confirmed", "partially_confirmed", "unknown"];
export const EQUIPMENT_STATUSES = ["operational", "out_of_service", "scheduled_maintenance", "unknown"];
export const COORDINATE_SYSTEMS = ["schematic", "geographic"];

/* 型（指示書6.1〜6.9）。日付は基準日（publishedAt／effectiveDate）と
   確認日（checkedAt／verifiedAt）を別項目で持つ。

   @typedef {"permission_confirmed"|"permission_pending"|"independently_collected"} ReuseStatus
   @typedef {"independently_verified"|"official_documented"|"estimated"|"needs_verification"|"unknown"} Confidence

   @typedef {object} SourceRecord
   @property {string} id
   @property {string} title
   @property {string} publisher
   @property {string|null} url
   @property {string|null} publishedAt   YYYY-MM-DD か YYYY-MM
   @property {string|null} effectiveDate 資料の基準日。YYYY-MM-DD か YYYY-MM
   @property {string} checkedAt          利用条件と内容を確認した日。YYYY-MM-DD
   @property {ReuseStatus} reuseStatus
   @property {string|null} [license] ライセンス名（CC BY など）。画面の出典表示に使う

   @typedef {object} Line
   @property {string} id
   @property {string} name
   @property {string} operator
   @property {string} color  #RRGGBB
   @property {string[]} sourceIds

   @typedef {object} Station
   @property {string} id
   @property {string} name
   @property {string} nameKana
   @property {string} operator
   @property {string[]} lineIds
   @property {string[]} [codes]  駅ナンバリング（例「A-02」）
   @property {string|null} [tel] 駅の電話番号。経路が未登録のときの問い合わせ先
   @property {"confirmed"|"not_step_free"|"conditional"|"unknown"} [stepFreeStatus]
     駅単位で地上からホームまで段差なく行けるか（都営の「1ルート確保」）。経路の詳細が未登録でも出せる
   @property {string|null} [stepFreeNote] conditional・not_step_free のとき必須。理由
   @property {string[]} sourceIds

   @typedef {object} Platform
   @property {string} id
   @property {string} stationId
   @property {string} lineId
   @property {string[]} directions  このホームから出る列車の方面（例「浅草方面」）
   @property {string|null} [track]   番線
   @property {string|null} [layout]  ホーム形式（島式・相対式など）
   @property {string[]} sourceIds

   @typedef {object} Coordinates
   @property {"schematic"|"geographic"} coordinateSystem
   @property {number} x  geographic では経度
   @property {number} y  geographic では緯度

   @typedef {object} StationNode
   @property {string} id
   @property {string} stationId
   @property {"street"|"entrance"|"elevator"|"gate"|"platform"|"exit"|"stair_lift"|"ramp"|"other"} kind
   @property {string} name           出口なら出口番号を含める（例「B3出入口」）
   @property {string|null} [platformId] kind が platform のときだけ必須
   @property {string|null} [level]   階（例「B2」）
   @property {string|null} [externalId] 事業者のデータでの設備ID（停止情報との突き合わせに使う）
   @property {Coordinates|null} [coordinates] 根拠がなければ持たせない
   @property {Confidence} confidence
   @property {string[]} sourceIds

   @typedef {object} AccessibleSegment
   @property {string} id
   @property {string} stationId
   @property {string} fromNodeId
   @property {string} toNodeId
   @property {boolean} bidirectional
   @property {"walk"|"elevator"|"escalator"|"wheelchair_escalator"|"stair_lift"|"ramp"|"stairs"|"unknown"} mode
   @property {"confirmed"|"not_step_free"|"conditional"|"unknown"} stepFreeStatus
   @property {string|null} [operatingHours] 例「6:30〜23:00」
   @property {string|null} [conditions]     conditional のとき必須。利用条件（例「駅係員の対応が必要」）
   @property {Confidence} confidence
   @property {string|null} [verifiedAt]     YYYY-MM-DD
   @property {string[]} sourceIds

   @typedef {object} BoardingPosition
   @property {string} id
   @property {string} platformId
   @property {string} direction        platform.directions のどれか
   @property {string} targetNodeId     最寄りにしたい設備（EVなど）
   @property {number|null} carNumberFromFront 号車。下の2つの前提と根拠が揃うときだけ
   @property {string|null} positionHint 号車を出せないときの位置の目安（例「浅草寄り」）
   @property {{carOneEnd: string}|null} directionAssumption 1号車がどちらの端か
   @property {{cars: number}|null} formationAssumption 編成両数
   @property {Confidence} confidence
   @property {string[]} sourceIds

   @typedef {object} ExitRoute
   @property {string} id
   @property {string} stationId
   @property {string} fromNodeId   platform か gate
   @property {string} exitNodeId   exit／entrance／street
   @property {string[]} segmentIds fromNodeId から exitNodeId まで順につながる
   @property {"confirmed"|"partially_confirmed"|"unknown"} routeStatus
   @property {Confidence} confidence
   @property {string[]} sourceIds

   @typedef {object} EquipmentStatus
   @property {string} id
   @property {string|null} [nodeId]    nodeId と segmentId のどちらか一方
   @property {string|null} [segmentId]
   @property {"operational"|"out_of_service"|"scheduled_maintenance"|"unknown"} status
   @property {string|null} [startsAt]  ISO 8601
   @property {string|null} [endsAt]
   @property {string|null} [observedAt] operational のとき必須。停止情報が無いことは稼働の根拠にならない
   @property {string} fetchedAt
   @property {string[]} sourceIds

   @typedef {object} StationGraph
   @property {number} schemaVersion
   @property {SourceRecord[]} sources
   @property {Line[]} lines
   @property {Station[]} stations
   @property {Platform[]} platforms
   @property {StationNode[]} nodes
   @property {AccessibleSegment[]} segments
   @property {BoardingPosition[]} boardingPositions
   @property {ExitRoute[]} exitRoutes
   @property {EquipmentStatus[]} equipmentStatuses
*/

/** sources 以外のコレクション。sourceIds を持ち、本番ゲートの対象になる */
export const RECORD_COLLECTIONS = [
  "lines", "stations", "platforms", "nodes", "segments", "boardingPositions", "exitRoutes", "equipmentStatuses",
];

/** 空のグラフ。情報が無くても画面とデータ構造が壊れないよう、各コレクションは必ず配列で持つ */
export const emptyGraph = () => ({
  schemaVersion: SCHEMA_VERSION, sources: [],
  ...Object.fromEntries(RECORD_COLLECTIONS.map((k) => [k, []])),
});
