import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/* 許諾待ちの資料から作った開発用データ（Git対象外）は、開発サーバー（npm run dev）のときだけ読み込む。
   本番ビルド・プレビュー・テストでは空のグラフに差し替え、配布物に入らないようにする。
   さらに、デプロイ前に scripts/predeploy-check.mjs が dist/ を検査する。 */
const dataPath = (f) => fileURLToPath(new URL(`./src/data/${f}`, import.meta.url))
const pendingGraph = (command, mode) =>
  command === 'serve' && mode === 'development' && existsSync(dataPath('station-graph.pending.json'))
    ? dataPath('station-graph.pending.json')
    : dataPath('station-graph.empty.json')

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => ({
  resolve: { alias: { 'pending-graph': pendingGraph(command, mode) } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: '駅のバリアフリー案内',
        short_name: '駅BF案内',
        description: '乗る位置から、地上の出口まで。駅のエレベーターと出口をひと続きで案内します',
        lang: 'ja',
        theme_color: '#0E8C7F',
        background_color: '#F3F4F1',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
}))
