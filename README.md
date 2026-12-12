# Settlers Reborn

繁體中文的 2.5D 即時策略與聚落經營專案。**V0.1 是可以操作的地圖引擎**。可探索地形、檢查六鄰格點、切換地圖種子並查看初始領地與城鎮中心。工人、建造、物流和戰鬥尚未開放。

![V0.1 實機截圖，預設種子 240618](docs/overview.png)

## 啟動

使用 Node.js 22.12 以上的 22.x 版本或相容版本。本次驗證環境為 Windows、Node.js 22.15.0 和 npm 10.9.2。

```powershell
Set-Location -LiteralPath 'E:\codex\The Settlers'
npm.cmd run dev
```

目前工作區已安裝依賴。全新下載時，請先在專案目錄執行 `npm ci`。其他平台直接使用 `npm run dev`。開啟終端機顯示的本機網址，預設為 [http://localhost:5173/](http://localhost:5173/)。若連接埠已使用，以終端機為準。請透過 HTTP 開啟，直接雙擊 HTML 會受到模組載入限制。

## 地圖操作

| 目的 | 方法 |
| --- | --- |
| 平移 | 拖曳地圖、WASD、方向鍵或單指拖曳 |
| 縮放 | 滾輪以游標為中心，雙指捏合，或按 ＋ / － |
| 縮放回 100% | 點百分比或按 0 |
| 定位 | 點擊或拖曳小地圖，白框為視野，藍點為城鎮中心 |
| 回到聚落 | 按 Home、空白鍵或底部定位圖示 |
| 格線、邊界 | G、B 或工具列按鈕 |
| 地形資訊、全螢幕、說明 | I、F、? |
| 檢視地形 | 游標移到地面，右下方顯示地形、歸屬、欄列、高度、坡度及 FPS |

地圖種子是 0 至 4294967295 的整數。輸入後按 Enter 或「重新生成」，骰子按鈕會直接生成隨機地圖。也能用 [指定種子 42](http://localhost:5173/?seed=42) 啟動。同一生成版本和種子會重現初始地圖。重新生成會重設鏡頭，網址僅記錄種子，尚無遊戲存檔。

## 建置與驗證

| 指令 | 工作 |
| --- | --- |
| `npm run build` | 先執行 TypeScript 檢查，再輸出正式版至 `dist/` |
| `npm run preview` | 預覽正式版，預設為 [http://localhost:4173/](http://localhost:4173/) |
| `npm test` | Vitest 資料、模擬時鐘、座標、投影與鏡頭測試 |
| `npm run test:e2e` | Playwright 自動啟動 4836 埠的預覽服務，測試已建置的 `dist/` |
| `npm run check` | 依序執行單元測試、建置和瀏覽器測試 |

瀏覽器測試會使用 Windows 預設安裝路徑的 Edge。其他環境請先執行 `npx playwright install chromium`，Linux CI 可使用 `npx playwright install --with-deps chromium`。測試中的桌機、格線及橫直式截圖位於 `test-results/`。

## 靜態部署

正式版使用相對路徑，程式與素材都由同一個靜態目錄提供，無需 API 伺服器。先執行 `npm ci` 和 `npm run build`。

- **GitHub Pages** 可將 `dist/` 內容作為 Pages 發佈目錄的根，或使用 GitHub Actions 上傳 `dist/` 為 Pages artifact。請保留 `index.html`、`assets/` 及 `art/` 的相對位置。Playwright 測試涵蓋 `/settlers-reborn/` 子路徑。
- **Cloudflare Pages** 可直接上傳 `dist/`，或在專案根目錄使用 `npm run build` 建置，輸出目錄填 `dist`。
- 部署後使用帶尾端斜線的網址，搭配 `?seed=42` 檢查地圖及圖集載入。本專案未綁定任何遠端站台。

## 進一步閱讀

- [開發規範](AGENTS.md) · [路線圖](ROADMAP.md) · [遊戲設計](GAME_DESIGN.md)
- [架構與資料流](ARCHITECTURE.md) · [修改紀錄](CHANGELOG.md) · [圖集與生成紀錄](public/art/README.md)

遊戲圖集為本專案使用內建 image_gen 生成的暫用美術，地表與陰影由程式繪製，盾徽、旗幟和控制圖示為專案自製向量圖。未使用原版遊戲素材。
