# Settlers Reborn 開發規範

## 版本邊界

- 目前為 V0.12 勢力、電腦玩家與遭遇戰，先讀[遭遇戰](docs/SKIRMISH.md)、[電腦決策](docs/AI.md)、[對戰量測](docs/AI_BENCHMARK.md)、[軍事驗收](docs/MILITARY.md)、[戰鬥規則](docs/COMBAT.md)、[勢力資料](docs/FACTIONS.md)、[領土與清場](docs/TERRITORY.md)、[玩家視野](docs/VISION.md)、[地圖設計與驗收](docs/MAP_EDITOR.md)、[產業與驗收](docs/INDUSTRY.md)、[存檔系統](docs/SAVE_SYSTEM.md)、[聚落經濟](docs/ECONOMY.md)、[施工規則](docs/CONSTRUCTION.md)、使用者指定的里程碑、[設計規格](GAME_DESIGN.md)、[架構](ARCHITECTURE.md)、[工人實測](docs/WORKERS.md)、[物流驗證](docs/LOGISTICS.md)及[開發路線](ROADMAP.md)。未獲指示時不要自動推進下一版。
- 使用繁體中文介面與文件。使用 TypeScript 嚴格型別、PixiJS、Vite、Vitest 與 Playwright，保留 npm 鎖定檔。
- 維護原創作品。只採用原創或有明確授權的素材，記錄來源與使用條件。勿擷取其他遊戲的圖像、音效、地圖或程式。正式場景不使用 Emoji。

## 設計與實作

- `src/world` 與 `src/simulation` 不得依賴 DOM、PixiJS、畫面幀率或目前鏡頭位置。遊戲狀態是主畫面、小地圖和介面共同的資料來源。禁止偽造產量、單位、庫存或效能數字。
- 以 `src/world/hex.ts` 統一計算 odd-r 偏移座標、軸向距離、六鄰接及陣列索引。所有世界投影和選格都使用 `Projection`。
- 生成結束後，透過該世界唯一的 `WorldChanges` 修改高程、領土、資源、物資、占地和障礙。勿直接寫入 Tile、Map、Set 或建築陣列而讓通知和快取失去同步。
- 以 `MovementPolicy` 判斷通行、邊成本與工作位置，沿用 `src/data/navigation.json`。新成本須維持可採納的六角格估價，並在增刪障礙或降低成本後用 Dijkstra 比對。
- 更改尋路或快取時執行 `npm run bench:paths`，記錄條件和各批次數據。區分總耗時、單次延遲、可達率和快取命中率。請勿將請求數解讀為工人數。
- 使用固定時間步長與明確的系統執行順序。生成和模擬中不得直接使用 `Math.random()`、系統時間或渲染器亂數。將平衡數值及素材對照設在 `src/data`。
- 修改地圖生成規則前先評估同種子重現及存檔相容性。若既有種子的世界內容改變，更新 `generatorVersion`、回歸測試與變更紀錄，說明舊資料處理方式。
- 保持模組單一職責。擴充系統先定義輸入、狀態與失效條件，再接畫面。不把模擬資料綁在 Sprite 上。
- 避免在逐幀熱路徑掃描整張地圖。優先使用空間索引、視野裁切、物件重用及有界快取。重新生成時釋放先前場景的專屬資源，保留共用圖集。
- 工人狀態只在固定 tick 更新，經 WorkerSystem 接收指令。工作格與通行預約彼此分開，禁止把工人寫進靜態路障。中斷任務須解除路線、預約與交會中的雙方移動鎖。效能計時只用於觀察。
- 物流數量以非負安全整數表示。來源預約與收貨容量預留不計入資產。採集、取貨、交付須經 WorldChanges、Shipping、Warehouse 的交易介面。取消或失敗時釋放預約，載貨者保留貨物直到合法交付。不得用時間或任務數直接增加庫存。
- 載貨工人的尋路、動態進格及互讓一律採 carrier。新增物資或任務階段時補上重播、異常、守恆與職業能力測試。V0.4 物流壓測使用 `npm run bench:logistics`，各組原始資料和方法見 docs/LOGISTICS.md。
- 建造和拆除須經 Construction 的固定 tick 指令和 WorldChanges。不可繞過占地、既有入口、移動預約、所有權或全額退料檢查。工地與工廠收發庫存不列為一般倉儲。經由 Gate 接近入口後才鎖定服務格。變更配方與回收時分別驗證實體守恆與收發憑證。
- 配方與職業設定分別維護於 recipes.json 與 economy.json。由 ProductionSystem 核驗到崗與工具，Ledger.convert 以單次工作憑證整批結算。自然再生只增加可採節點。居民持有工具計入守恆。入住、轉職及拆屋須維持 ID、站位、剩餘名額及貨物正確。
- 新開局採生成器 2，測試保留版本 1。修改配置須檢查 `npm run bench:openings`。修改經濟流程須跑 `npm run verify:economy`，需要新量測時用 `npm run bench:economy`。長測與分級量測分開執行，記錄共用裝置負載。不要覆寫歷史版本的原始資料。
- 執行 `npm run bench:construction`、`npm run verify:construction`。重播 V0.7 使用 `npm run verify:construction -- --v07`，V0.8 的施工量測使用 `npm run verify:construction -- --current`，V0.6 重繪對照使用 `npm run verify:construction -- --redraw`。以 `npm run verify:logistics` 驗證 V0.5 的舊配置對照。保留 V0.4 原始 JSON。重播若不一致，查出第一處差異並重跑有改變的情境。純計時差異不影響模擬判定。
- 工人排程或效能變更需以 `npm run bench:workers -- --regression` 分級回歸壓測，記錄裝置、瀏覽器、解析度、種子、負載、取樣區間、更新耗時及幀時間分布。不要與 Playwright 測試並行，兩者共用 test-results。不可從靜態地圖 FPS 推論千人效能。

- 涉及遊戲狀態的欄位須同時檢查 checkpoint、resume、格式與跨系統驗證器。只在 tick 結束後擷取。保留 FIFO 及影響決策的迭代順序，跨系統關聯使用 ID。不可複製回呼、場景或效能統計。
- 讀檔與匯入先驗證校驗值、型別、引用、預約及人口和資產守恆。候選世界驗證通過才可切換。不得重發初始資源，或先刪舊檔才寫新檔。格式演進需在副本逐版遷移並保留測試樣本。
- 變更存檔或決定性狀態時跑 `npm run verify:saves`，至少核對 0、1、100、1000、10000 tick。確認原因後才用 `-- --write` 更新無個資範例與重播記錄。瀏覽器量測用 `npm run bench:saves`，保留原始 JSON。用 `npm run verify:saves -- --samples` 再核對實際取樣時點。換圖或場景釋放有變動時，正式建置後執行 `node scripts/check-save-lifecycle.mjs`。不要提交個人的實際遊戲存檔或瀏覽器資料。

- 快速新局沿用生成器 2。只在驗收圖使用生成器 3。礦脈與魚群獨立於地表資源，扣量須與配方結算同時完成。取消釋放預約，換線保留在途貨物、原料及舊成品。調整分配須保留工具鐵錠底線。
- 保留格式 1 登錄表和 `docs/demo.settlers.json`。格式 2 實測用 `npm run verify:industry -- --long --scale --district` 與 `npm run verify:saves -- --samples --current`。修改產業決策後確認首次差異，重新量測受影響組別。避免把總人口當成同時工作人數。

- 地圖設定與編輯器使用生成器 4。地圖格式 1 與遊戲格式 6 分離。保留遊戲格式 1、2、3、4、5 原始驗證和示範檔。所有地圖編輯經 WorldChanges.editDraft，編輯器只操作獨立草稿。開局前核驗入口、可達性與資源，額外補給須列入獨立來源並驗證守恆。
- 調整生成、存檔或視圖時執行 `npm run verify:maps -- --files` 及切換測試。用 `npm run bench:maps -- --sizes`、`--scale`、`--long` 分開量測，再以 `npm run verify:maps` 核對重播。V0.9 施工記錄使用 `npm run verify:construction -- --maps`。更新範例或原始記錄前先核對差異，勿覆寫歷史版本。

- 領土擴張一律由完工哨站觸發，依初始領土和有效來源聯集，經 WorldChanges.claim 批次寫入。拆除須先檢查連接、預約、工地及回收。清場計畫只預約空間，禁止瞬移、刪除工人或卸除載貨。
- 修改視野時同時檢查主畫面、小地圖、游標、指令、產業資訊與存檔縮圖。正式遊戲使用 VisionSystem 與 PlayerMap，編輯預覽用獨立候選局。格式 4 保留舊局完整視野，讀取時重建視野計數。
- 領土回歸使用 `npm run verify:territory`。新量測和重播程序見 docs/TERRITORY.md。核對相同 tick 的施工對照、實際出生人口、接單與工作峰值、運輸重試及錯誤數。更動壓測前保留原始紀錄。

- 軍事規則維護在 military.json、buildings.json 與既有武器配方。軍令在固定 tick 處理。士兵沿用居民 ID、實際站位、路線及 Traffic 預約。招募須等人、武器都到場，交付、取消、死亡均核對人口及實物。禁用畫面時間或特效結算傷害。
- 指定攻擊、自動索敵及出手前均檢查本方視野與敵我關係。軍事控制權和民用土地分離。雙河邊境的場景預設部隊限紅方，遭遇戰雙方從零軍隊開始，普通開局和舊存檔不加敵軍。軍事資料自格式 5 起納入快照、auditArmy、決定性續跑。地圖編輯草稿不帶進行中的軍令。
- 軍事回歸用 `npm run verify:military`、`npm run verify:military:long`、`npm run verify:military:supply`。分級瀏覽器量測用 `npm run bench:military`。實際長測用 `npm run bench:military:long`，須保留歷史輸出。報告分開列出生、出手、冷卻峰值、工作人口及資產錯誤。
- V0.11 施工分區以 `npm run bench:construction -- --military` 及 `npm run verify:construction -- --military` 量測和核對。四級存檔使用 `npm run bench:saves -- --scale` 與 `npm run verify:saves -- --samples --military`。舊版摘要需先確認軍事欄位為空，才以舊欄位對照。

## 遭遇戰規範

- 生成器 5 用於雙城河谷。依勢力身分建立 WorkerSystem。共用 WorldChanges、Pathfinder 和 Traffic 占格，每席各自管理職業、工作、資產、預約、命令和探索。建築及居民 ID 依 identity.ts 分段。固定 tick 由 Match 協調。修改結算須核對重播順序。
- 電腦只用己方視野、已探勘資訊、己方經濟與公開目標，經正常指令派工。難度不得額外發放物資、人員、能力或視野。決策時間、亂數及計畫要在格式 6 續跑。正式版不得顯示 AI 除錯資料。
- 改動遭遇戰後執行 npm run verify:ai、npm run verify:military:six。重新量測執行 npm run bench:ai、npm run bench:ai -- --cross、npm run bench:ai -- --full 和 npm run bench:ai:long。先保留舊資料，分清加速重播、實時長測與瀏覽器樣本。不可把偏差或中斷的測試移出報告。
- V0.12 分區與存檔量測分別使用 npm run bench:construction -- --military 和 npm run bench:saves -- --scale。以 npm run verify:construction -- --military --factions 和 npm run verify:saves -- --samples --factions 對照新紀錄。只傳 --military 可重播 V0.11 的資料。

## 驗證與交付

1. 全新環境先執行 `npm ci`。Windows 若限制 PowerShell 腳本，可使用 `npm.cmd`。
2. 每批修改執行相關測試。交付前執行 `npm run check`，這會依序跑 Vitest、TypeScript 檢查與建置，以及 Playwright。正式版預覽使用連接埠 4836，世界變更測試另啟本機測試頁，預設使用 4837。缺少瀏覽器時依 README 安裝 Chromium。
3. 修改畫面後檢查實際截圖，至少含桌機和窄螢幕。測試應驗證真實互動或資料不變量，避免只比對靜態字串。
4. 同步修改 README、ROADMAP、GAME_DESIGN、ARCHITECTURE、CHANGELOG 及本規範中受影響的部分。不要將 `dist/`、`node_modules/`、暫存測試輸出或金鑰加入版控。
5. 回報完成範圍、啟動方式、實際測試結果、限制和下一步。未經明確授權不發佈網站或推送遠端。

## Git 與 GitHub 版本管理

- 每次開發新版本前，先執行 `git status --short --branch`，確認目前分支、未提交變更與遠端同步狀態。
- 每完成一項重要功能，檢查暫存區內容並建立一筆範圍明確、訊息清楚的 commit。
- 每個正式版本通過測試，且經使用者驗收後，再建立對應的附註標籤（annotated tag，例如 `v0.1.0`）。若標籤已存在，先檢查指向與內容，不得覆蓋。
- 正式版本經使用者確認後，才將對應的 commit 與版本標籤推送至 GitHub。主要分支為 `main`。
- 不得擅自刪除歷史版本、提交或版本標籤。
- 禁止強制推送，包括 `--force`、`--force-with-lease` 與帶有強制更新前綴的 refspec。
- 提交與推送前檢查敏感資訊。不得上傳密碼、API Key、Token、私鑰或含有憑證的設定檔。
- 不得擅自將私人儲存庫改為公開。遇到同名私人儲存庫時保留原有可見性，先向使用者確認。
