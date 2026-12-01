# データモデル（駅構内案内）

作成日: 2026-10-24
実装: `src/lib/model/`（型 `types.js`・検証 `validate.js`・本番ゲート `gate.js`・確度 `confidence.js`）

駅の中を「設備ノード」と、それを結ぶ「区間」のグラフとして持つ。号車案内と出口案内は、このグラフの上の「ホームのどこに乗るか」と「どの区間をたどるか」として表す。

JavaScript のため型は JSDoc で書き、守らせたい規則は実行時の検証器で検査する。データは JSON で配るため、静的型よりも実行時の検証のほうが保証として強い。

---

## 1. ファイル

| ファイル | 中身 | 本番ビルド |
|---|---|---|
| `src/data/station-graph.json` | 許諾済み（`permission_confirmed`）と独自調査（`independently_collected`）の出典だけに依存するデータ | 入れる |
| `src/data/station-graph.pending.json` | 許諾待ち（`permission_pending`）の出典に依存するデータ | **入れない**（開発ビルドだけが読む） |

`station-graph.json` は `node scripts/build-station-graph.mjs` で生成する（都営の作り方は下の「9. 都営データの作り方」）。

ブラウザで間引くと、許諾待ちのデータが JS に同梱されて配布されてしまう。そのため**ファイルを分け、本番ビルドでは許諾待ちのファイルを読み込まない**。読み込み部分は Phase 4 で作る。

`npm run validate:data`（`npm run build` の前にも必ず実行される）が次を検査する。

1. 本番データの構造・参照・経路の連続性（下の「検証規則」）
2. **本番データに許諾待ちの出典も、それに依存するレコードも1件も無いこと**（1件でもあれば失敗）
3. 本番データと許諾待ちデータを合わせても、構造と参照が壊れていないこと

## 2. 全体像

```
SourceRecord ←─ sourceIds ── すべてのレコード

Line ── Station ── Platform（方面ごとの乗り場）
                     │
                  StationNode（platform／elevator／gate／exit／stair_lift …）
                     │  fromNodeId・toNodeId
                  AccessibleSegment（移動手段と段差の状態）
                     │  segmentIds（順につながる）
                  ExitRoute（ホームまたは改札 → 出口）

BoardingPosition：Platform の「この方面のこの号車（または位置の目安）」→ 設備ノード
EquipmentStatus：設備ノードまたは区間の、停止・点検の状態
```

## 3. 型

すべてのレコードは `id`（コレクションをまたいで一意）と `sourceIds`（1件以上）を持つ。

| 型 | 主な項目 | 要点 |
|---|---|---|
| SourceRecord | `title` `publisher` `url` `publishedAt` `effectiveDate` `checkedAt` `reuseStatus` | 基準日（`effectiveDate`）と確認日（`checkedAt`）を分けて持つ |
| Line | `name` `operator` `color` | |
| Station | `name` `nameKana` `operator` `lineIds` `stepFreeStatus` `stepFreeNote` | 同じ名前の駅は `operator` と路線で区別する。`stepFreeStatus` は駅単位の段差なし（都営の「1ルート確保」）で、経路の詳細が未登録でも出せる |
| Platform | `stationId` `lineId` `directions` `track` `layout` | 方面（例「浅草方面」）ごとの乗り場。`layout` はホーム形式 |
| StationNode | `stationId` `kind` `name` `platformId` `level` `coordinates` `confidence` | `kind`：street／entrance／elevator／gate／platform／exit／stair_lift／ramp／other |
| AccessibleSegment | `fromNodeId` `toNodeId` `bidirectional` `mode` `stepFreeStatus` `operatingHours` `conditions` `confidence` `verifiedAt` | `mode`（移動手段）と `stepFreeStatus`（段差）を分けて持つ |
| BoardingPosition | `platformId` `direction` `targetNodeId` `carNumberFromFront` `positionHint` `directionAssumption` `formationAssumption` `confidence` | 号車は前提がそろうときだけ。そろわなければ `positionHint` |
| ExitRoute | `fromNodeId` `exitNodeId` `segmentIds` `routeStatus` `confidence` | `routeStatus`：confirmed／partially_confirmed／unknown |
| EquipmentStatus | `nodeId` または `segmentId`、`status` `startsAt` `endsAt` `observedAt` `fetchedAt` | 停止情報が無いことを「稼働中」としない |

### 「エレベーターがある」と「段差なく移動できる」の区別

`StationNode` の `kind: "elevator"` は**設備があること**だけを表す。**段差なく移動できるかどうか**は、そのノードを通る `AccessibleSegment` の `stepFreeStatus` で表す。

| stepFreeStatus | 意味 |
|---|---|
| `confirmed` | 段差なく移動できることが資料または現地で確認できている |
| `conditional` | 条件付き（階段昇降機・車いす対応エスカレーター。駅係員の対応が必要など）。`conditions` に条件を書く |
| `not_step_free` | 段差がある（階段・普通のエスカレーター） |
| `unknown` | 分からない |

### 「公式資料に記載」と「今も使える」の区別

確度（`confidence`）は**情報の根拠**を表す。今使えるかどうかは `EquipmentStatus` で別に持つ。「公式資料に記載」でも、画面には基準日と停止情報を必ず並べて出す。

## 4. 確度（5段階）

| 値 | 画面表示 | 根拠に必要なもの |
|---|---|---|
| `independently_verified` | 現地確認済み | 独自調査（`independently_collected`）の出典と `verifiedAt` |
| `official_documented` | 公式資料に記載 | 事業者の資料（`permission_confirmed` または `permission_pending`）の出典 |
| `estimated` | 推定情報 | |
| `needs_verification` | 要確認 | |
| `unknown` | 情報未登録 | |

画面は色だけで伝えず、`CONFIDENCE_INFO` の状態名と説明文を必ず出す。

### 旧4段階からの読み替え（`toConfidence`）

| 旧 | 新 |
|---|---|
| `confirmed` | `independently_verified` |
| `estimated` | `estimated` |
| `needs_check` | `needs_verification` |
| `unknown` | `unknown` |

旧データからは公式資料由来かどうかを見分けられないため、**読み替えで `official_documented` に上げることはしない**。都営のバリアフリー設備一覧に由来する情報は、Phase 4 で新データを作るときに出典を付けて `official_documented` にする。

旧画面（駅間経路検索）は Phase 5 で置き換えるまで旧4段階（`src/tokens.js` の `CONF`）のまま動く。KV に保存済みの報告も旧4段階のまま読める。

## 5. 号車（指示書9.3）

`carNumberFromFront`（号車）は、次の3つがすべてそろうときだけ持たせる。

1. `directionAssumption.carOneEnd`：1号車がどちらの端か（例「渋谷方面」）
2. `formationAssumption.cars`：編成両数。号車は 1〜両数 の整数
3. 出典

そろわないときは `carNumberFromFront: null` とし、分かる範囲で `positionHint`（例「浅草寄り」）を入れる。どちらも無ければ `confidence: "unknown"`（画面では「号車位置は未確認」）。

**号車の根拠になる資料**：便利帳（`tokyometro-binran`、許諾待ち）に「ホーム（○号車付近）」と「各路線の列車編成のご案内」がある。

**編成が2種類ある路線**（南北線 8/6両・副都心線 10/8両）は、便利帳の各駅の欄に「8両編成5号車／6両編成4号車付近」のように編成ごとの号車がある。そこで乗車位置（`BoardingPosition`）を**編成ごとに1件ずつ**作り、`formationAssumption.cars` にその編成の両数を入れる（IDの末尾に `:f<両数>`）。3条件は編成ごとに満たす。どの編成でも同じ号車（「6・8両編成1号車付近」）なら、号車は同じで両数だけが違う乗車位置になり、画面では1つにまとめて出す。編成ごとの号車が書かれていない駅は号車を持たせない。三田線は便利帳の各駅の記載を未確認なので、号車を持たせない（`docs/binran-check.md`）。

## 6. 検証規則（`validateStationGraph`）

| 区分 | 規則 |
|---|---|
| ID | 必須。コレクションをまたいで重複しない |
| 参照 | 駅・路線・ホーム・ノード・区間・出典の参照先が存在する。区間・経路・乗車位置は同じ駅の中で閉じる |
| 出典 | すべてのレコードに1件以上。確度と出典の種類が矛盾しない（上の表） |
| 日付 | `checkedAt`・`verifiedAt` は YYYY-MM-DD。`publishedAt`・`effectiveDate` は YYYY-MM-DD か YYYY-MM。停止期間は開始 ≦ 終了 |
| 座標 | 根拠がなければ持たせない。1つの駅の中で `schematic` と `geographic` を混ぜない。地理座標は日本の範囲内 |
| ホーム | 駅に登録された路線のホームである。方面は1つ以上で重複しない |
| 区間 | 階段は `not_step_free`。階段昇降機・車いす対応エスカレーターは `conditional`（`conditions` 必須）。普通のエスカレーターは段差なしにしない。階段昇降機のノードに接する区間を `confirmed` にしない |
| 号車 | 上の「号車」の3条件。方面はホームの `directions` にある。設備は同じ駅 |
| 出口経路 | 起点はホームか改札、終点は出口・入口・地上。区間が端点で順につながる（双方向の区間だけ逆向きにたどれる）。終点が出口に届く。`routeStatus` は区間から導ける状態（`deriveRouteStatus`）より強くしない |
| 設備状態 | 対象はノードか区間のどちらか一方。`operational` には稼働を確かめた日時 `observedAt` が要る |

`deriveRouteStatus`：段差の状態と確度の両方が分かっている区間を「確認できた区間」と数え、全部なら `confirmed`、一部なら `partially_confirmed`、無ければ `unknown`。

## 7. 本番ゲート（`stripPending`）

1. `reuseStatus: "permission_pending"` の出典に依存するレコードを外す
2. 参照先が消えたレコードを**連鎖して**外す（ノード → 区間 → 出口経路、ホーム → 乗車位置 など）。経路の途中だけが消えて途切れた案内が残るのを防ぐ
3. 駅は、路線が**すべて**消えたときだけ外す。一部の路線だけが許諾待ちなら、その路線を `lineIds` から外して駅は残す
4. 許諾待ちの出典そのものを外す

戻り値の `excluded` に、コレクションごとの除外件数が入る。開発ビルドで「開発用・許諾確認中」と表示するレコードは `pendingRecordIds` で判定する。

## 8. テスト

| ファイル | 内容 |
|---|---|
| `src/lib/__tests__/station-graph-schema.test.js` | 架空の駅のフィクスチャを1か所ずつ壊し、上の規則で検出できることを確かめる |
| `src/lib/__tests__/station-graph-gate.test.js` | 許諾待ちの直接依存・連鎖・駅の扱い・除外件数、除外後のデータが検証を通ること |
| `src/lib/__tests__/model-confidence.test.js` | 確度の表示文、旧4段階からの読み替え |

フィクスチャ（`src/lib/__tests__/fixtures/station-graph.sample.json`）は架空の「検証駅」で、実在の事業者のデータは含まない。

## 9. 都営データの作り方（`scripts/build-station-graph.mjs`）

入力はすべて CC BY のオープンデータ。

| 入力 | 使い道 |
|---|---|
| `src/data/network.json`（ODPT・駅基本情報・バリアフリー設備一覧から生成済み） | 駅・路線・ホーム・駅単位の段差なし。方面は隣の駅から作る（例「馬込方面」。環状部でも一意に決まる） |
| `data-src/toei-ev-inspection/YYYY-MM.csv`（東京都のEV点検・工事日程） | EVの「設置場所」（例「A3地上出入口～改札口」）から、出口・改札・ホーム・EVのノードと区間を作る |

**EV点検CSVは全EVの台帳ではない**（その月に点検があるEVだけが載る）。毎月 `data-src/toei-ev-inspection/YYYY-MM.csv` として保存して生成をやり直すと、全月の記載が合わさって出口とEVの対応が増えていく。同じEVが複数の月にあれば新しい月を使う。

```
curl -sfL https://www.opendata.metro.tokyo.lg.jp/kotsu/130001_bureau-of-transportation.csv \
  -o data-src/toei-ev-inspection/$(date +%Y-%m).csv
node scripts/build-station-graph.mjs
npm run validate:data
```

| 作るもの | 確度 | 理由 |
|---|---|---|
| 改札 → 出口 | 公式資料に記載 | 1基のEVの「設置場所」に両端が書かれている |
| ホーム → 出口 | **推定情報** | 複数のEVを「改札口」など同じ名前の場所でつないでいる。同じ場所かどうかは資料に無い |
| ホーム → 出口を作る駅 | — | **1路線・島式の駅だけ**。相対式ではEVがどちらのホームに着くか分からない |
| 号車 | 作らない | オープンデータに根拠が無い |
| 点検予定 | 同梱しない | 古くなる。当日分は `/api/live` から取る |

出入口は駅で共有し、改札・ホーム・通路は路線ごとに分ける（大門の浅草線と大江戸線の「改札口」は別の場所）。2路線以上の駅では、名前に路線名を付けて区別する（例「改札口（大江戸線）」）。分類できない書式は無理に解釈せず other（通路など）にする。
