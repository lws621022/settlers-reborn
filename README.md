# Settlers Reborn

繁體中文的 2.5D 即時策略與聚落經營專案。**V0.4 加入實體原木和石材物流。** 預設 20 位工人，伐木工和採石工完成工作後產生地面物資堆，搬運工實際前往取貨並送到城鎮中心。倉庫在卸貨完成時入帳。保留 128 × 128 六鄰格地圖、尋路和自主工人。尚未開放施工、加工及戰鬥。

![V0.4 城鎮庫存與實體物資，種子 240618](docs/logistics.png)

## V0.4 原始碼審查

`0.4.0` 待驗收。上個正式標籤為 `v0.3.0`。使用 `git diff v0.3.0 HEAD` 查看變更。[物流系統與壓測](docs/LOGISTICS.md) 說明資源流向、A–J 異常情境與每組量測限制。

| 審查重點 | 實作入口 | 驗證依據 |
| --- | --- | --- |
| 採集與實體物資 | [採集](src/simulation/logistics/harvest.ts)、[世界寫入](src/world/changes.ts) | [物流單元測試](tests/unit/logistics.test.ts) |
| 預約與交付 | [運輸](src/simulation/logistics/shipping.ts)、[倉儲與帳本](src/simulation/logistics/inventory.ts) | [瀏覽器驗證](tests/e2e/logistics.spec.ts)、[重播](scripts/verify-logistics.ts) |
| 工人、任務、動態占用 | [固定步進](src/simulation/workers/system.ts)、[交會](src/simulation/workers/traffic.ts) | [A–H 情境](tests/unit/workers.test.ts) |
| 畫面、控制、效能 | [圖集](src/view/worker-art.ts)、[工人面板](src/ui/worker-panel.ts) | [瀏覽器測試](tests/e2e/workers.spec.ts)、[壓測](docs/WORKERS.md) |
| 通行能力、坡度與工作位置 | [通行政策](src/navigation/policy.ts) | [通行測試](tests/unit/policy.test.ts) |
| 最短成本、捷徑及快取 | [搜尋](src/navigation/search.ts) 和 [快取](src/navigation/pathfinder.ts) | [Dijkstra 與變更測試](tests/unit/paths.test.ts) |
| 鏡頭靜止時的局部刷新 | [世界寫入](src/world/changes.ts) 和 [場景更新](src/session.ts) | [瀏覽器畫面比對](tests/e2e/updates.spec.ts) |
| 路障編輯與重新尋路 | [操作面板](src/ui/path-tool.ts) | [路線操作測試](tests/e2e/routes.spec.ts) |
| 大量查詢 | [壓測程式](scripts/benchmark.ts) | [實測與複測結果](docs/PATHFINDING.md) |

## 啟動

本次驗證環境為 Windows、Node.js 22.15.0 和 npm 10.9.2。請使用符合 [package.json](package.json) 中 `engines` 規定的 Node.js 版本。在新下載的專案根目錄執行下列指令。

```sh
npm ci
npm run dev
```

已安裝相依套件時直接執行 `npm run dev`。若 PowerShell 限制執行腳本，可改用 `npm.cmd`。開啟終端機顯示的本機網址，預設為 [http://localhost:5173/](http://localhost:5173/)。若連接埠已使用，以終端機為準。請透過 HTTP 開啟，直接雙擊 HTML 會受到模組載入限制。

## 地圖操作

| 目的 | 方法 |
| --- | --- |
| 平移 | 拖曳地圖、WASD、方向鍵或單指拖曳 |
| 縮放 | 滾輪以游標為中心，雙指捏合，或按 ＋ / － |
| 縮放回 100% | 點百分比或按 0 |
| 定位 | 點擊或拖曳小地圖，白框為視野，藍點為城鎮中心 |
| 回到聚落 | 按 Home、空白鍵或底部定位圖示 |
| 格線、邊界 | G、B 或工具列按鈕 |
| 尋路測試 | P 或底部的路線圖示，預設關閉 |
| 倉庫與物流 | L 或點上方物資列。檢查待運、攜帶、庫存和預留容量，調整優先度或取消運輸 |
| 物資與守恆 | 點地面物資堆查看數量及預約。倉庫面板底部可展開帳本核對 |
| 工人管理 | J、上方工人按鈕或點角色。左右箭頭切換，按名字定位 |
| 指派與取消 | 點「指派」再選空地、樹木或石材所在格。可改按「返城」或「取消任務」 |
| 模擬速度 | 上方暫停、1×、2×、4×。暫停時可移動視角，指令在下一個 tick 送出 |
| 工人診斷 | 勾選路線、工作格與預約。展開除錯欄可用 1 至 1,000 人重建世界 |
| 地形資訊、全螢幕、說明 | I、F、? |
| 檢視地形 | 按 I 再移動游標，右下方顯示地形、歸屬、欄列、高度、坡度及 FPS |

地圖種子是 0 至 4294967295 的整數。輸入後按 Enter 或「重新生成」，骰子按鈕會直接生成隨機地圖。也能用 [種子 240618，100 位工人](http://localhost:5173/?seed=240618&workers=100) 啟動。同一生成版本和種子會重現初始地圖。重新生成會重設鏡頭、角色與任務。網址可記錄種子和測試人數，尚無遊戲存檔。

## 驗收一次交付

1. 開啟 [預設城鎮](http://localhost:5173/?seed=240618)，按 L。起始庫存為零。按 4× 可加速觀察。
2. 觀察樹木和石材附近的職業工人，待地面出現物資堆後，搬運工才會前往取貨。取貨時待運量減少，攜帶量增加。卸貨後入庫量增加。
3. 在物流面板調整原木或石材的優先度。取消已取貨的運輸後，貨物仍由該工人持有並等待改派。展開「物資守恆除錯」核對兩種差額均為 0。
4. J 的手動移動和檢查是 V0.3 測試工作。正式採集和運輸由各職業自動執行。

## 試走一條路

1. 在 [預設種子 240618](http://localhost:5173/?seed=240618) 按 P，用「步行」測試。按 G 可輔助選格，座標依序為欄和列。
2. 點城鎮中心下方草地的 (64, 60)，再點 (72, 60)。綠點為起點，紅點為指定終點，金線顯示 8 步、成本 84。移動光點只用於檢查路線投影。
3. 按「重算」可看到快取命中、展開 0 個節點。選「障礙」後點 (68, 60)，路線會繞成 9 步、成本 94。再點同一格移除路障，路徑回到 8 步。
4. 「標示阻擋」在無法站立的格點加上紅色與叉號。切換「載重」可比較通行能力。選「起點」或「終點」可單獨重新指定。
5. 勾選「工作位置」，再指定資源或建築為終點。金線會停在可達的採集格或入口，面板列出實際抵達座標。一般模式下直接指定占地會顯示無法站立。
6. 「清除全部」清除路線及本次路障。關閉面板、重新生成也會移除測試物件。拖曳與雙指縮放不會放置路障。

面板顯示步數、移動成本、單次查詢耗時、實際展開節點和快取狀態。首次使用一種能力可能包含建圖時間。無法站立的端點不查快取，無路可走的結果可以命中快取。世界更新介面供程式和測試使用，畫面僅開放路障編輯。

## 建置與驗證

| 指令 | 工作 |
| --- | --- |
| `npm run build` | 先執行 TypeScript 檢查，再輸出正式版至 `dist/` |
| `npm run preview` | 預覽正式版，預設為 [http://localhost:4173/](http://localhost:4173/) |
| `npm test` | Vitest 涵蓋世界資料、通行、Dijkstra 對照、動態快取、座標、時鐘與鏡頭 |
| `npm run test:e2e` | Playwright 在 4836 埠測試已建置的 `dist/`，另以 4837 埠的獨立測試頁驗證世界變更 |
| `npm run check` | 依序執行單元測試、建置和瀏覽器測試 |
| `npm run bench:paths` | 使用固定種子在 Node.js 量測 100、500、1000 筆不重複及混合查詢，輸出 JSON |
| `npm run bench:workers -- --regression` | 使用 4840 埠重跑 V0.3 純巡遊模式，另存本版回歸資料。請與 check 分開執行 |
| `npm run bench:logistics` | 4841 埠，實際時間約 15 分鐘。分別用 `-- endurance`、`-- scale`、`-- scenarios` 可只跑單一組別 |
| `npm run verify:logistics` | 在 Node 以每組實測 tick 數重播並比對數量和模擬事件 |

瀏覽器測試會使用 Windows 預設安裝路徑的 Edge。其他環境請先執行 `npx playwright install chromium`，Linux CI 可使用 `npx playwright install --with-deps chromium`。測試中的桌機、格線及橫直式截圖位於 `test-results/`。

詳見 [V0.4 物流實測](docs/LOGISTICS.md)、[V0.3 工人實測](docs/WORKERS.md)、[V0.2 純尋路壓測](docs/PATHFINDING.md)、[尋路畫面](docs/route.png) 和 [V0.1 實機截圖](docs/overview.png)。

## 靜態部署

正式版使用相對路徑，程式與素材都由同一個靜態目錄提供，無需 API 伺服器。先執行 `npm ci` 和 `npm run build`。

- **GitHub Pages** 可將 `dist/` 內容作為 Pages 發佈目錄的根，或使用 GitHub Actions 上傳 `dist/` 為 Pages artifact。請保留 `index.html`、`assets/` 及 `art/` 的相對位置。Playwright 測試涵蓋 `/settlers-reborn/` 子路徑。
- **Cloudflare Pages** 可直接上傳 `dist/`，或在專案根目錄使用 `npm run build` 建置，輸出目錄填 `dist`。
- 部署後使用帶尾端斜線的網址，搭配 `?seed=42` 檢查地圖及圖集載入。本專案未綁定任何遠端站台。

## 進一步閱讀

- [開發規範](AGENTS.md) · [路線圖](ROADMAP.md) · [遊戲設計](GAME_DESIGN.md)
- [架構與資料流](ARCHITECTURE.md) · [修改紀錄](CHANGELOG.md) · [圖集與生成紀錄](public/art/README.md)

建築和自然物件使用專案以內建 image_gen 生成的暫用美術。工人動畫、地表與陰影由程式繪製，盾徽、旗幟和控制圖示為專案自製向量圖。未使用原版遊戲素材。
