# データ更新の手順（指示書12.2）

案内データ（`src/data/station-graph.json`）を更新するときの手順。手順4〜6は `npm run validate:data` が機械的に検査する（`npm run build` の前にも必ず走る）。

## 毎月の定例（都営のEV点検CSV）

東京都のEV点検CSVは、その月に点検があるEVしか載らない。毎月取り込むと、出口とEVの対応が少しずつ増える。

```
curl -sfL https://www.opendata.metro.tokyo.lg.jp/kotsu/130001_bureau-of-transportation.csv \
  -o data-src/toei-ev-inspection/$(date +%Y-%m).csv
node scripts/build-station-graph.mjs
npm run validate:data
npm test
```

## 8つの手順

| # | 手順 | やること | 機械での検査 |
|---|---|---|---|
| 1 | 元資料の確認 | 利用条件が変わっていないか確かめる（`docs/data-sources.md` の各URL）。東京メトロの資料は、許諾の回答があるまで使わない | — |
| 2 | 出典と基準日の記録 | 新しい資料なら `docs/data-sources.md` に行を足し、`scripts/build-station-graph.mjs` の `sources` に `checkedAt`（確認日）と `effectiveDate`（資料の基準日）を入れる。2つを混ぜない | 日付の形式（`validate:data`） |
| 3 | 更新 | 生成スクリプトを実行する。手で JSON を書き換えない | — |
| 4 | ID・参照整合の検証 | 重複ID・存在しない参照・出典の欠落 | `validate:data` |
| 5 | 経路の連続性の検証 | 出口経路が端点でつながり出口まで届くか、未確認区間を含む経路を確認済みにしていないか | `validate:data` |
| 6 | 号車・設備・出口の整合確認 | 号車に向きと編成の前提があるか、階段昇降機を段差なしにしていないか、**許諾待ちの出典が本番に混ざっていないか** | `validate:data` |
| 7 | テスト | `npm test`。本番データの性質（号車を作らない、ホーム→出口は推定、など）は `src/lib/__tests__/station-graph-data.test.js` が固定している | `npm test` |
| 8 | 変更履歴 | コミットに、取り込んだ月と、出口経路・駅の数の増減を書く（生成スクリプトの出力をそのまま貼る） | — |

## 利用者の報告を受けたとき

- 報告は KV の `report:*` に残る（種別・任意の説明・日時のみ。氏名や連絡先は受け取らない）
- 誤りの報告が2件以上かつ肯定より多いと、画面の確度は自動で「要確認」に下がる。**上がることは無い**
- 確かめて直すのは人の仕事。現地で確かめたら、独自調査の出典（`independently_collected`）と `verifiedAt` を付けて「現地確認済み」にする。報告の件数だけで確認済みにしない

## してはいけないこと

- 許諾待ちの資料（東京メトロの公式資料・バリアフリー便利帳）からデータを作って `station-graph.json` に入れる
- 根拠の無い号車・出口・経路を手で足す
- 検査を通すためにテストや検証の規則を消す・弱める

## デプロイの前に（必ず）

```
npm run predeploy
```

`npm run build`（データ検証つき）のあと、`scripts/predeploy-check.mjs` が `dist/` を検査する。**許諾待ちの資料（東京メトロの公式資料・バリアフリー便利帳）から作ったデータが1件でも混ざっていれば失敗する。失敗したらデプロイしない。**

`wrangler pages deploy` を直接実行すると、この検査を飛ばしてしまう。必ず `npm run predeploy` が成功した直後に行う。

## 開発用データ（許諾待ち）の扱い

便利帳から書き起こしたデータは、**手元で使うためだけ**のもの。

| ファイル | 内容 | Git |
|---|---|---|
| `data-src/binran/ginza.json` | 便利帳の書き起こし（銀座線19駅） | 入れない |
| `src/data/station-graph.pending.json` | 上から生成した駅構内グラフ | 入れない |
| `scripts/build-metro-graph.mjs` | 上を生成するスクリプト | 入れる（データを含まない） |

- `npm run dev` のときだけ、開発用データが画面に入る（画面の最上部に「開発用データを含みます」と出る）。`npm run build`・`vite preview`・テストでは入らない
- スマートフォンで見たいときは `npm run dev -- --host` で、同じWi-Fiの中から開く。インターネットには出ない
- 開発用データを作り直す：`node scripts/build-metro-graph.mjs`
- **開発用データを含む版を、`barrierfree-transfer.pages.dev` やプレビューURLへデプロイしてはいけない**（誰でも開けるため、公開・再配布にあたる）。許諾の回答が来るまで、メトロの案内は手元の確認だけに使う
