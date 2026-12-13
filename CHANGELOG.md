# 版本修改紀錄

## V0.5.0 · 2026-12-13 · 工地與建築，待驗收

- 分開容量及入口使用權，加入候位、雙入口、木板，以及工地、工廠輸入與輸出庫存。
- 新增六種可建建築、放置原因、施工各階段圖像、建築工動作、建造面板與基本鋸木。恢復遊戲時才執行暫停期間排入的指令。
- 建材整批投入、拆除退料與配方加工分開核帳。未使用全退，已投入建材按種類回收一半並向下取整。無處退料時拒絕拆除。
- 保留地圖生成器版本 1、舊版測試與原始量測。更新舊測試的職業名額與庫存欄位，另以舊名額對照物流。新增 [建造驗證與效能報告](docs/CONSTRUCTION.md)。
- 修正鋸木輪班誤將最後一筆施工記為取消的問題。通過 74 項單元測試、19 項瀏覽器測試、型別檢查、正式建置及 14 組重播。
- 套件與鎖定檔為 0.5.0。未建立正式標籤。

## V0.4.0 · 2026-12-12 · 實體資源物流，已實機驗收

2026-12-13 建立並推送附註標籤 `v0.4.0`，指向 `8c476c8`。

- 新增 [物流模組](src/simulation/logistics) 與 [資源定義](src/data/logistics.json)。依職業調度伐木、採石和搬運，實體物資在採集完成後依次經過地面、工人與城鎮中心。
- WorldChanges 支援原子產出、可合併的唯一物資堆、來源預約與實際取貨。WorkerRoutes 共用有界請求預算，空手與載重依各自能力移動，包含互讓與重新規劃。
- 以運輸編號識別任務，支援優先度、等待加權、收貨容量、入口排隊、取貨與交付防重、失敗保貨、倉庫移除與替代倉庫。
- 上方物資列與 L 面板顯示物資、職業、運輸及帳本。J 可查看攜帶量。新增工具、載物與地面堆的原創圖像。
- 新增 [物流單元測試](tests/unit/logistics.test.ts)、[瀏覽器測試](tests/e2e/logistics.spec.ts)、`bench:logistics` 與 `verify:logistics`。四種規模、三種額外場景與 10 分鐘實測見 [物流報告](docs/LOGISTICS.md)。
- `npm run check` 通過 57 項單元測試、TypeScript 檢查、正式建置及 16 項 Playwright 測試。8 組物流壓測均無守恆錯誤，依紀錄的 tick 數重播，模擬結果一致。
- 套件與鎖定檔同步為 0.4.0。當版未開發施工。

## V0.3.0 · 2026-12-12 · 自主工人，已實機驗收

附註標籤 `v0.3.0` 指向 `848f340`，已推送到 GitHub。

- 新增 `src/simulation/workers/`，提供每世界獨立的工人、八狀態 FSM、任務與工作位置預約、移動互讓、重試及取消。參數在 `src/data/workers.json`。
- 新增 `src/view/worker-art.ts`、`workers.ts` 和工人管理面板。六向行走、待命、俯身檢查，下達測試任務與速度控制。保留既有地形生成、建築及尋路工具。地形除錯資訊改為按 I 顯示。
- 新增 [固定情境測試](tests/unit/workers.test.ts)、[工人介面與動畫測試](tests/e2e/workers.spec.ts)、[瀏覽器負載量測](scripts/bench-workers.mjs) 和 [工人驗證報告](docs/WORKERS.md)。依首輪排隊數據調整初始出發時間與尋路筆數。
- 版本檔同步為 0.3.0。該版只做測試工作，不會採集或交付物資。

## V0.2.0 · 2026-12-12 · 已實機驗收

附註標籤 `v0.2.0` 指向 `438ba02`，已推送到 GitHub。

### 通行、路線和局部更新

- 新增步行與載重設定、六方向 A*、多目標工作格、建築入口、二元最小堆、局部失效 LRU 和可取消的 FIFO 查詢佇列。
- 新增世界變更通知、占地索引、地面物資和測試路障。鏡頭靜止時也會更新場景與小地圖，保留未受影響的地表紋理。
- 按 P 開啟尋路測試。支援路線光點、起終點、障礙、阻擋提示、工作位置、步數、成本、耗時、展開節點與快取狀態。
- 修正小地圖重繪時邊緣像素累積、清除物件後圖像差異，以及拆除最後一座城鎮中心後的呈現問題。
- 生成器維持版本 1。比對種子 0、1、42、240618、4294967295 的舊版資料，地形、領土、資源、原有建築欄位相同。保留原有圖集。
- 通過 22 項 Vitest 與 10 項 Playwright，包含 720 次 Dijkstra 成本核對。[壓測報告](docs/PATHFINDING.md)列出兩組 100、500、1000 筆查詢結果。本版沒有自主工人、經濟、施工或戰鬥。

### 驗收範圍與限制

- 使用同一種子和請求序列複測 6 個批次。3,200 次查詢的各批次可達筆數、命中數及展開節點數與原始紀錄相符。耗時隨執行環境變動。
- 遊戲介面可用路障測試動態變更。其餘世界寫入由獨立測試頁操作，包含最後一座城鎮中心的拆除與重建。
- 查詢仍同步執行，佇列只控制處理筆數。未測量實際工人競爭工作格、碰撞或避讓。

### 檔案索引

| 領域 | 新增 | 修改 |
| --- | --- | --- |
| 通行與世界 | `src/data/navigation.json`、`src/world/{changes,terrain}.ts`、`src/navigation/{policy,heap,search,pathfinder}.ts` | `src/world/{generate,hex,model}.ts` |
| 場景與呈現 | `src/session.ts`、`src/view/route.ts`、`public/art/{barrier,crate}.svg` | `src/main.ts`、`src/view/{art,objects,projection,scene,territory}.ts`、`src/view/ground/{chunks,paint,raster}.ts` |
| 介面 | `src/ui/path-tool.ts`、`src/ui/paths.css` | `index.html`、`src/ui/{controls,hud,icons,minimap}.ts` |
| 測試與工具 | `tests/unit/fixture.ts`、`tests/unit/{paths,policy}.test.ts`、`tests/e2e/{routes,updates}.spec.ts`、`tests/e2e/world-harness.ts`、`scripts/benchmark.ts` | `package.json`、`package-lock.json`、`tsconfig.json` |
| 文件 | `docs/route.png`、`docs/PATHFINDING.md`、`docs/paths-benchmark.json` | `README.md`、`AGENTS.md`、`ARCHITECTURE.md`、`GAME_DESIGN.md`、`ROADMAP.md`、`CHANGELOG.md` |

## V0.1.0 · 2026-12-12

首個可操作版本，範圍為地圖引擎。生成器版本為 1。

### 新增

- 建立 TypeScript、PixiJS、Vite、Vitest 和 Playwright 專案，拆分世界、模擬、呈現、操作和 JSON 設定。
- 實作 128 × 128 的六鄰接固定種子地圖、六種連續地形、海岸深度、高度、坡度和資源節點。
- 新增初始連通領地、城鎮中心測試物件、原創圖集、盾徽、旗幟、草地與海岸程序材質。
- 支援拖曳、鍵盤、滾輪、雙指縮放、全螢幕、小地圖定位、格線和領土開關、游標高亮、繁體中文說明與地形除錯資訊。
- 新增固定步長時鐘、後續系統介面、視野裁切、地表快取、Sprite 重用和相對路徑建置。

### 驗證與修正

- 瀏覽器驗收時修正領土旗幟過近、FPS 初始取樣時機及沙箱測試埠衝突。檢查桌機、直式與橫式截圖。
- TypeScript 與正式建置通過。Vitest 10 項、Playwright 6 項通過，含相同種子小地圖像素比較與靜態網站子路徑測試。

### 尚未提供

通行、尋路、工人、建造、經濟、戰鬥、電腦玩家、地圖編輯、存讀檔與多人連線均保留在後續規劃。尚未執行大量工人壓力測試或遠端部署。
