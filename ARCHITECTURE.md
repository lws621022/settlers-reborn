# 程式架構

## V0.11 軍隊與既有系統的接點

1. MapSession 為有現代物流與領土系統的新局配置 [MilitarySystem](src/simulation/military/system.ts)。普通地圖使用 peace，試煉從 [trial.ts](src/simulation/military/trial.ts) 建立獨立候選世界。歷史量測採原場景，軍事壓測另載入實際訓練的快照。
2. 每個 WorkerSystem.tick 先更新探索、經濟及失效工作。軍事 before 消化 FIFO 指令、刷新訓練需求、決定索敵與去向。居民和士兵都經相同的工作排程、路線佇列與 Traffic。預設每 tick 共用 20 筆尋路預算，單位移動不使靜態路徑失效。
3. 實際進格後，after 刷新雙方視野，按 ID 收集命中，批次結算死亡，再更新爭奪與倒數。紅方重算視野，玩家視野隨領地系統刷新。耗時計量不影響決策。軍籍與居民共用 ID，戰損留在 fallen，存活人口不用重新編號。
4. [Recruitment](src/simulation/military/recruitment.ts) 將兵營作為物流輸入、輸出兩個埠。優先武器有保留空間，取消撤回超額收貨預約，改派在途武器，庫內餘量可由輸出埠回運。建築拆除沿用施工退料檢查。初始人口至少 80 時採分流排程，重讀時以初始人數判斷。
5. [Factions](src/simulation/military/factions.ts) 計算敵我關係與分勢力統計。軍事控制圖從有效據點推導，和民用土地來源分開。角色狀態、軍令、兵營、兩方記憶等保存在格式 5，還原時 [auditArmy](src/save/military.ts) 核對跨系統引用。詳見[存檔](docs/SAVE_SYSTEM.md)。
6. [MilitaryPanel](src/ui/military-panel.ts) 把鍵盤、觸控和框選轉成指令。ArmyLayer 使用原角色深度層並重用圖集與 Sprite。迷霧由 384 像素區塊和可重用紋理組成。軍令、占領和視野規則不依賴畫面更新。

## V0.10 模擬與顯示

- [TerritorySystem](src/simulation/territory/system.ts) 接在 WorkerSystem，從開局所有權建立初始集合，另存完工哨站到達半徑、格號及下次推進 tick。施工、拆除與探索指令在固定步長內處理。領地以來源聯集求差，經 WorldChanges.claim 批次通知採集、產業索引及畫面。靜態地形和尋路成本不隨所有權改變。
- Clearance 的占地和門格預約與 Traffic 的實際進格分離。先派一般移動工作，擁擠時由外圍空位向內逐格接力。每次落地前由 Construction 再驗證。取消計畫在下一 tick 釋放預約，不清除貨物。
- Exploration 以 JobManager、WorkerRoutes 及既有移動互讓處理指定目標與自動探索。完成移動後才結算觀察時間。地質調查和礦種發現仍屬 Industry。依據個別玩家建立的 VisionSystem 每 tick 追蹤來源，只有換格、半徑或來源改變才增減六角視野計數。
- [PlayerMap 與 FogOfWar](src/view/fog.ts) 將可見格、離開時的靜態快照與未探索替代格投影到同一畫面世界，隱藏中的地面物資不進入該世界。Session 將變動送至場景、游標及小地圖。PixiJS 遮罩只覆蓋鏡頭及緩衝範圍。選址及派工另從模擬端核對即時視野。
- 遊戲格式 4 重建引用計數並核對來源、初始集合、當前領土及探索工作。地圖交換格式仍為 1。編輯器預覽以副本開局取得遮罩，用完釋放。三礦選項是生成後的確定性草稿編輯，不變更歷史生成器與地圖。
- [領土驗證與數據](docs/TERRITORY.md)及[視野邊界](docs/VISION.md)記錄測試、資料生命週期與限制。

## V0.9 地圖工作流程

- `world/atlas.ts` 以延伸資料描述 12 種地貌，對應舊引擎的 6 種基底。舊世界不帶 atlas，歷史生成器與固定種子保持隔離。`regions.ts` 依 32 列分帶建立高度與地貌。`drainage.ts` 的優先佇列由海岸向內建立不成環的下游鏈，再逆序匯流。排水跨越分帶，起始高地不作河道。
- `ui/atlas-panel.ts` 暫停原局並用 Worker 建立候選草稿，序號防止晚到的載入覆蓋新畫面。`DraftView` 持有獨立鏡頭、投影、場景、小地圖和標記。關閉時取消生成、解除訂閱並銷毀場景，保留共用圖集。編輯時不建立工人、存檔或物流。
- `MapEditor` 以格點索引保存最近 64 筆筆劃的前後差異。`WorldChanges.editDraft` 禁止寫入正式聚落，一次發送受影響格點與鄰圈通知。生成器 4 僅在 A* 展開時建立該格六條有向邊成本，每種通行能力獨立快取。修改時失效受影響格點和鄰格的出邊，並沿用 Pathfinder 的距離下界淘汰可能出現更佳路徑的結果。地形依現有分塊預算繪製，小地圖更新局部 32 像素區塊。全圖檢查在筆劃結束、驗證與開局時執行。
- `world/map-file.ts` 負責地圖格式 1，`validate-map.ts` 以 carrier 檢查連通與城鎮周邊。`simulation/expedition.ts` 檢查配置後複製世界，建立唯一的正式 WorldChanges、城鎮與各系統。初始庫存進 initial，後續自由補給另進 atlas.grants，Ledger 合計預期資產，照常執行各項核驗。資源位置及上限由 atlas.sites 初始化，餘量、發現與預約存於 Industry。
- 格式 3 依邊長快取四個狀態驗證器，限制座標、索引、總格數和地貌，驗證後才恢復系統。格式 1、2 使用原尺寸與原登錄表逐版遷移。地圖檔沒有進行中任務，不能當成遊戲存檔匯入。詳見[存檔](docs/SAVE_SYSTEM.md)與[地圖編輯](docs/MAP_EDITOR.md)。

## 模組邊界

本版使用 TypeScript 的資料模型、獨立系統與呈現層。世界不持有 Sprite、Canvas 或 DOM 參照，Vitest 可在 Node 中直接生成地圖。

| 路徑 | 責任 |
| --- | --- |
| `src/save/` | 完整快照、嚴格結構、版本遷移、校驗、候選恢復、IndexedDB 交易、計時 |
| `src/ui/save-menu.ts`、`src/main.ts` | 選單、快捷鍵、縮圖、視角及 MapSession 切換 |
| `src/core/random.ts`、`clock.ts` | 無狀態座標雜湊、連續雜訊與固定步長時鐘 |
| `src/data/*.json` | 地圖參數、資源初值及可替換素材的來源與裁切資料 |
| `src/world/hex.ts` | odd-r 與軸向座標、距離、鄰接、邊界與索引 |
| `src/world/model.ts`、`generate.ts` | 世界、格點、資源、建築資料及初始化流程 |
| `src/world/terrain.ts`、`changes.ts` | 共用地形與坡度判定、占地索引、世界寫入與變更通知 |
| `src/navigation/` | 可配置的通行政策、六方向成本、二元堆、A*、LRU 與請求佇列 |
| `src/simulation/systems.ts` | 固定步長派送與建築、工人、經濟、軍事系統介面 |
| `src/simulation/workers/` | Worker 與出生配置、JobManager、WorkerRoutes、Traffic 及固定 tick 狀態機 |
| `src/simulation/construction/` | 放置預查、指令、工地狀態、職業與工作量及原子退料 |
| `src/simulation/economy/` | 開局資源調查、人口與交接、林業及農田、通用配方工廠 |
| `src/ui/construction-panel.ts`、`src/view/construction-art.ts` | 建造選單、預覽、建築檢視與施工圖集 |
| `src/simulation/logistics/` | 產物交易、派送、倉庫收貨憑證、職業配置與實體帳本 |
| `src/ui/logistics-panel.ts` | 倉庫、職業與地面物資讀取，調整優先度和送出取消要求 |
| `src/view/worker-art.ts`、`workers.ts` | 職業圖集、雙姿勢內插、深度、角色池、選取及預約圖層 |
| `src/ui/worker-panel.ts` | 工人選擇、指令、統計、測試人數與模擬速度 |
| `src/view/projection.ts`、`camera.ts` | 投影、反查、視野範圍、縮放和移動限制 |
| `src/view/ground/` | 地表插值、材質著色、分塊生成與回收 |
| `src/view/art.ts`、`objects.ts`、`territory.ts`、`scene.ts` | 圖集、深度排序、邊界及 PixiJS 場景生命週期 |
| `src/ui/` | DOM 介面、控制、地形資訊、圖示及小地圖 |
| `src/ui/path-tool.ts`、`src/view/route.ts` | 診斷面板、操作狀態與路線圖形 |
| `src/main.ts`、`src/session.ts` | 初始化、切換地圖、監聽器、渲染幀與模擬的組合點 |

## 生成與可重現性

`generateWorld(seed)` 接受 uint32。由種子、串流偏移及格點座標計算雜湊，分別取樣地勢、濕度與資源。先建立格點、評估起點、整平並產生連通領地，再計算六鄰坡度及配置資源。各階段都使用同一份世界座標。渲染時的樹形和裝飾另取樣，不會消耗模擬亂數。

`World.tiles` 以 `row * width + col` 索引，內容為地形、帶正負號的高程、可見表面高度、坡度、濕度和玩家 ID。`resources` 是以格點索引為鍵的稀疏 Map，每格最多一個資源節點。`buildings` 存放建築與占地，ID 在各自的集合內有效。若後續允許同格堆疊物資，應增加獨立物件索引，不改寫現有資源欄位語意。

網址中的 `seed` 僅重建該版本的初始狀態。V0.7 存檔獨立保存完整地形、版本和所有動態狀態。正式遊戲選用生成器 2。`generateWorld(seed)` 保留版本 1，經濟高密度對照也用同一舊版土地。兩版共用地形、起點、資源及整平範圍。版本 2 只調整領土邊緣，開局再用 carrier 從入口反向搜尋，計算可達原木及石材的差額。讀檔直接還原格點，略過生成、配置職業、開局補差和初始工具發放。

## V0.8 產業與自然資源

- 一般地圖保持生成器 2。驗收網址專用的生成器 3 以 [valley](src/world/valley.ts) 建立山脊、林地與湖岸。[deposits](src/simulation/economy/deposits.ts) 讀取格點，分別用獨立座標亂數建立水域魚群與地下礦床。格點索引作為節點 ID。探勘、預約及數量獨立於占地和地表資源。
- 每次固定更新中，Logistics 按順序處理工地、分配、探勘與再生、人口、栽培和工廠。派工沿用 WorkerSystem 與 JobManager。探勘工作要先抵達指定空地，捕魚工作須預約與魚群相鄰的陸格。礦場沿用工廠派工。範圍縮小先取消相關作業，探勘完成後清除礦源清單快取。
- Industry 按 job ID 在派工時預留一個批量。Ledger.convert 先檢查工單、輸入與輸出，最後由 Industry.extract 重驗並扣除自然數量，同一同步呼叫中結算成品與逐批收支。取消只解除預約。驗證所有節點累計扣量等於帳本對應產量。
- [Allocation](src/simulation/logistics/allocation.ts) 在 Shipping 的實體運單上決定保留量、清庫加權及同級分料。每筆收入只在交付成功時計入。跨原料換線會暫停收貨、釋放舊運單，再把未加工原料分批移到同一建築輸出端等候搬運，完整退完才重設輸入上限。滿載仍等待。
- 產業效果圖層以可視範圍、鏡頭及 tick 刷新。地圖、存檔及派工不依賴畫面效果。完整交接規則見[產業驗證](docs/INDUSTRY.md)。

## 存檔邊界

格式 1 使用凍結的 [V0.7 登錄表](src/save/v1.json) 和舊欄位驗證器。檢查原校驗與原槽位身分後在副本遷移，依序以格式 2、3、4 驗證候選世界及產業憑證。只有明確存檔或匯入才會寫入新格式。


1. `FixedClock` 阻擋同步交易內擷取。每個系統用 `checkpoint()` 匯出純資料，WorldChanges 同步通知後留下的 dirty、removed、指令佇列和餘數都保留。Map 與 Set 的迭代順序以陣列保存，任務、工人、物資及收發端透過 ID 連接。摘要排除視角、儲存時間、效能與渲染資料。
2. `SaveManager` 在第一次 await 前複製狀態。鍵排序的 UTF-8 JSON 經 SHA-256 校驗，陣列不排序。實際序列化結果先通過完整候選恢復，再以同一筆交易寫入 contents 和 slots。交易內核對舊校驗值、回讀內容，最後才輪替舊自動備份。只有 oncomplete 才回報成功。
3. `restore` 在獨立世界重建 WorldChanges、Workers、Jobs、Traffic、PathQueue、Logistics 及 Simulation。重新連接檢查載重路線的用途和運單 ID，重建占地、入口和接近點查詢，重用合法的待處理路徑。施工與轉職恢復原預約。結束的運單歷史、場景、尋路 LRU 和取樣紀錄不參與未來決策。
4. `GameAccess` 負責載入驗證後的世界、視角和選取。先建立新場景，再解除舊世界通知、路徑工具、工人與場景資源。介面與 ticker 只註冊一次，從目前 session 取值。完整欄位和異常測試見[存檔系統](docs/SAVE_SYSTEM.md)。

## 格點與投影

1. 儲存座標為 `col, row`。軸向座標為 `q = col - floor(row / 2)`、`r = row`。六角格距離取 `max(|Δq|, |Δr|, |Δq + Δr|)`。六方向由東北順時針排列。
2. 主畫面採正交的 2.5D 等角風格。中心投影為 `x = (col + 0.5 × (row & 1) + 0.5) × 54` 與 `y = (row + 0.5) × 27 − height × 3.3`，單位為世界像素。格點資料不受縮放影響。
3. 每個六角頂點為三個相鄰格心的投影重心，確保共享邊一致。點選時先反算鏡頭平移與縮放，再以最大高度偏移限定列範圍，透過多邊形半平面檢查選格。最外圈不足一格的畫布邊緣採限界回退。
4. 地形高程和濕度以三格中心構成的三角網在投影空間內插值。坡度為 `atan(最大鄰格高差 / 5)` 轉成度數。地形分類及歸屬維持離散格點，畫面呈現連續地貌。

## 時間與場景生命週期

PixiJS 每個畫面幀提供實際相隔時間，最多採用 250 毫秒再乘上 0、1、2 或 4 倍。每累積 50 毫秒執行一次更新，正常每秒 20 tick。系統按註冊順序接收 `world, tick, seconds`。時鐘餘數僅供畫面內插，暫停時保持不變。尋路除錯光點獨立於工人模擬。

鏡頭狀態獨立於模擬。平移、縮放、尺寸或圖層改變時更新視野和小地圖。滑鼠或視野改變時才反查地形格。重新生成會建立新的 World、Simulation、Projection、Camera、Scene 和 Hud，並銷毀舊場景的專用紋理和圖形。輸入監聽僅在啟動時綁定一次，共用圖集由 PixiJS Assets 保留。

## 渲染與效能

- 先使用 WebGL，若不可用則由 PixiJS 嘗試 Canvas。裝置像素比上限為 2。圖層依序是地表、格線、領土、陰影與物件、游標高亮。介面與小地圖位在獨立 DOM 層。
- 只為視野相交的 432 × 432 世界像素分塊建立地表。每邊多取樣 1 像素，降低縮放接縫。離開視野的分塊移出場景，依最近使用順序回收，目標上限為 48 塊。若同時可見塊數更高，優先保留可見塊。
- 依視野反查列與欄，預留高度、樹冠及大型物件的延伸空間。分區改變時重建候選清單，以落腳點 Y 排序，重用 Sprite 池，避免每幀遍歷全世界。控制列可關閉邊界與格線。
- 領土從相鄰格所有權差異找出外露邊，串為閉合輪廓後平滑，並沿周長等距置旗。小地圖預繪全域地形與所有權，移動時重繪視野白框。
- `public/art/` 存放原創圖檔。每個物件由 `src/data/art.json` 指定獨立的 `file`、`frame`（左、上、寬、高）及垂直錨點 `anchor`。替換單一物件可加入新檔並只更新該鍵。新素材需留存授權與來源。
- 地表分塊首次生成在主執行緒完成。高解析度、快速跳轉及大幅縮小時可能出現短暫停頓。未來可量測後考慮 Worker 或逐幀生成預算。

## V0.2 世界寫入與失效

每個 `MapSession` 持有唯一的 `WorldChanges`。初始化後透過 `setResource`、`setGoods`、`addBuilding`、`removeBuilding`、`setElevation`、`setOwner`、`setBarrier` 和 `clearBarriers` 寫入。資源或物資設成 null 即移除。建築要有唯一 ID、完整占地及與占地相鄰的入口。變更前先檢查占用衝突，淹沒格點前須先清空其物件。

寫入後同步送出 `{kind, ids, revision}`。ID 是格點的線性索引。場景先修正投影與局部快取，尋路服務同步修改成本，最後由路線工具重算。畫面幀將重複的髒格合併後交給小地圖和資訊面板，鏡頭靜止時也會執行。重新生成時釋放監聽器、路線與場景。

| 變更 | 通行資料 | 視覺更新 |
| --- | --- | --- |
| 資源、路障 | 該格進出邊及路徑快取 | 可見物件、小地圖與阻擋層 |
| 建築增拆 | 更新占地索引及所有占用格的進出邊 | 物件、相交的地表分塊、小地圖與主堡標牌 |
| 高程 | 重分類地形，重算該格及六鄰的坡度、邊及快取 | 投影、格線、高亮、受影響地表、領土、物件與小地圖 |
| 所有權 | 保留路徑快取 | 維護領地索引，重繪玩家領土輪廓及小地圖 |
| 地面物資 | 保留路徑快取 | 物件及小地圖。每格可放一堆，可從上方通行 |

地表失效涵蓋新舊高度、光照、地表插值及建築前院。最大投影抬升量保留歷史上界，降低高度時不掃描全圖。小地圖以 32 × 32 像素分片，重繪含標記邊緣的相交區域。可見物件重用池並重新排序。領土索引只巡訪玩家占有的格點。現有資料型別仍可變，直接改寫世界集合會繞過通知。

## 尋路與排程

1. `Pathfinder` 綁定一個世界，預建每格六向索引，各能力首次使用才建立有向成本表。地圖外連結以 -1 表示，不可行走邊成本為 Infinity。規則由 `MovementPolicy` 和 JSON 決定，與 PixiJS 無關。
2. `find({ start, target, profile })` 接受一般格、`{resource: cell}` 或 `{buildingId}`。每次先驗證站立位置並解析可接受的終點集合。多目標搜尋不需為每個工作格各跑一次 A*。
3. 估價為到最近候選終點的六角格距離乘以該能力最小正成本。所有額外費用非負，因此估價不會超過實際最短成本。二元最小堆按估計總成本、剩餘估價及格點 ID 排序，略過已被更低成本取代的節點。搜尋陣列以代次戳記重用。
4. 結果包含狀態、唯讀路徑、成本、實際展開數、快取命中和查詢時的世界版本。展開數不含終點、過期堆項及快取取用。耗時由 UI 或基準測試單獨量測。
5. 世界內的 LRU 上限預設 512 筆，以能力、起點與實際候選格編號為鍵。地形、資源或占地改變時，修正髒格所有入邊與出邊。若任何髒格 d 滿足 `(dist(start,d) + min dist(d,goals)) × 最小步成本 ≤ 舊成本`，就移除快取。任何經過變更格的更佳或等價路線都在此範圍內，包含原路徑之外的新捷徑。不可達快取在通行變更時一律失效。
6. `PathQueue.enqueue` 複製輸入並回傳 ID，`cancel` 可取消等待項，`process(limit)` 依 FIFO 處理指定筆數，以執行時的靜態占地為準。工人共用每世界一個 Pathfinder，診斷工具另用獨立快取。每 tick 有筆數上限，單次 A* 仍同步執行。

## V0.3 工人資料流

1. `MapSession` 建立一個 WorkerSystem 並註冊進 Simulation。建立角色時從入口用可走邊廣度搜尋，按種子抽取不同出生點。MapSession 銷毀時會解除訂閱、釋出工作格、路段、排隊查詢和快取。UI 只透過目前的 session 讀取角色，切換地圖清空選取。
2. 世界變更先更新尋路圖。WorkerSystem 記下消失目標與通行變動，在 tick 開頭處理，之後才讀玩家指令、保留上一姿勢、派工、執行尋路、處理進格意圖與移動。渲染不會改變任務。
3. 任務預約以 Job ID 綁定工作格。Traffic 以 Worker 綁定腳下格與下一格，兩者獨立。路權先比較受阻時間，再按工作優先度與穩定 ID 排序。迎面相遇由較小 ID 在一個 tick 內提交兩人位置，避免半邊交換。詳見 [工人協議與限制](docs/WORKERS.md)。
4. 每幀先用 Projection 得到前後兩個姿勢的投影，再內插落腳點。角色與靜態物件共用可排序的 PixiJS 容器。相機停住時仍會刷新工人，但不重建地表。監測耗時不參與狀態判斷。

## 審查時可追蹤的兩條流程

- **放置路障**。從 [PathTool.select](src/ui/path-tool.ts) 進入 `WorldChanges.setBarrier`，檢查占用並發出事件。依訂閱順序，`MapSession` 將格點標為待刷新，`Pathfinder` 更新受影響的邊和快取，`PathTool` 重算已選路線。即使相機版本未改變，下一次 `present` 仍會更新場景和小地圖。
- **切換種子**。[主程式](src/main.ts) 建立新的 `MapSession`，解除舊工具的訂閱、清空舊尋路服務並銷毀舊場景，再連接新工具。跨世界的查詢不會共用快取。單一世界的 `revision` 標示結果所依據的狀態，無關的領土或地面物資變動可保留既有路徑。

## V0.6 聚落經濟

- [Logistics](src/simulation/logistics/system.ts) 組裝每個世界的系統。先建收發端、配發初始裝備和備料，再建立資產快照。舊版基準不發裝備。人口上限、職業、工具與生長時間見 [經濟設定](src/data/economy.json) 和 [工人設定](src/data/workers.json)。
- 固定步進先執行取消指令、施工、人口、栽培、配方控制、運單及採集驗證，再處理角色指令、抵達與工作。派工先續派運輸階段，每五個 tick 依序處理轉職、物流、栽培、施工及生產、採集。接著處理路徑佇列、動態互讓及移動。鏡頭不參與決策。
- [Population](src/simulation/economy/population.ts) 以建築 ID 保管剩餘名額、下次入住 tick，成功加入角色後才扣名額。從門口沿合法邊找相鄰站位，避開田地、貨物、占用及預約。職業目標與實際人數分離。有工具的領還一次由一人到倉庫旁交接，抵達後重查需求、可用量及容量。無工具交換時可由待命居民直接轉職。
- [Cultivation](src/simulation/economy/cultivation.ts) 分別保有作業格預約和地塊權利。農田狀態由 WorldChanges 發出外觀事件，田地可通行，禁止建築或堆貨。幼樹第一次種下即阻擋，成長中只換外觀，成熟經資源通知進入採集索引。樹苗位置周圍六條邊須同時支援兩種通行能力。
- [ProductionSystem](src/simulation/economy/production.ts) 管理完工後的配方、操作員、工作量、優先度、暫停和收發端。保留有限的輸出容量。配方以輸入比例分配緩衝，避免單一原料占滿。工作完成才呼叫 Ledger.convert，交易檢查庫存與對應建築，以工作物件當一次性憑證。逐配方核對批次、投入與產出總和。工坊只接受相容的配方切換。
- [Shipping](src/simulation/logistics/shipping.ts) 每輪依物資與玩家重用目的端排序分數，線性找最近搬運工。每三輪有一輪限制等待加分，另外兩輪保留無上限的等待加分。無工作時不自動巡遊，仍會處理每名居民的占用與互讓。
- [地表快取](src/view/ground/chunks.ts) 用 Set 合併重複失效鍵。每幀最多替換一塊可見的失效舊圖，等待期間保留舊圖，鏡頭不動仍會繼續處理。冷啟或平移進入未快取區時可同步生成多塊。WorldChanges 通知與通行修正仍立即生效。
- [經濟介面](src/ui/economy-panel.ts) 以模擬 tick 取樣，顯示最近最多 1,200 tick 的產出與投入速率。每次重建清空取樣與舊建築操作。基準測試以 structuredClone 固定最後一個 tick 的結果，避免取回報告期間數值繼續改變。[驗收與效能](docs/ECONOMY.md) 列出重播方法。

## V0.5 工地與收發

- [Construction](src/simulation/construction/system.ts) 是 Logistics 持有的每世界系統。輸入排入命令，WorkerSystem 在下一個固定 tick 驗證。預覽和放置共用 [placement](src/simulation/construction/placement.ts)。檢查當前站位、動態進格、相鄰通行、地形與原有入口能否繼續接通。新建築沿用同一筆 Building，放置及啟用經 WorldChanges。階段切換使用 appearance 事件，保留 A* 與地表快取。
- 所有工作共用 JobManager、Traffic 和 WorkerRoutes。建築工抵達合法相鄰格後，每個有效工作 tick 增加一單位整地或施工。多位工人依穩定順序工作。過門檻時終止同階段其他工作，防止重複完工。舊版對照使用一般工人鋸木，V0.6 由配備鋸子的鋸木工接單。達到加工量後，原料扣減與成品增加在同一次模擬更新完成。
- [物資定義](src/data/logistics.json) 衍生 Material 與數量表。Logistics.ports 包含一般倉庫、工地、輸入及輸出庫存。stores 只列一般倉庫。每個入口收發工作格只屬一個任務。Gate 在鄰近格短距排隊。地面來源以堆 ID、建築來源以庫存身分與運輸編號核對。兩種來源共用載重預查。容量憑證存放於目的端。
- [Recovery](src/simulation/construction/recovery.ts) 先規劃可達堆放位置，確認全數容納後才取消工作及憑證。WorldChanges.refund 一次寫入所有地面堆並同步核帳，再釋放占地與退役庫存。受管理的工地與建築禁止用低階 removeBuilding 略過退料流程。舊版測試用城鎮中心仍有獨立移除測試。
- [Ledger](src/simulation/logistics/inventory.ts) 分別累計自然產出、加工投入與產出、建築消耗、拆除回收及測試編輯器事件。Shipping.audit 核對任務、取貨權、容量與待補量，不把預約重複算成資產。完整公式及重播方式見 [施工文件](docs/CONSTRUCTION.md)。

## V0.4 物流整合（歷史版本）

1. MapSession 建立 WorkerSystem 後掛上 Logistics，後者與工人共用固定 tick。舊版純巡遊基準使用獨立建置模式。普通遊戲不依賴壓測指令或資料。
2. `World.goods` 仍以格點編號作鍵。Pile 有獨立流水號、座標、種類、所有者、容量、實際量及預約量。新堆不重用已消失的 ID。WorldChanges.harvest 在寫入前核對節點、產出和堆放空間，完成兩側變更才通知渲染及通行層。取貨經 WorldChanges.take 同步轉移到工人。情境編輯器的 setGoods 額外通知外部存入或取出，不混入採集。
3. JobManager 管理工作格及職業限制。Harvest 維護領土內的候選節點及採集權。Shipping 管理待派、已預約、空手取貨及載重交付。每個運輸 ID 可跨兩個不同的工人任務 ID。取貨前預查與實際路線共用 PathQueue，貨物決定 profile。領土、來源或倉庫變動在下個 tick 驗證。
4. 工人開始取貨和交付前必須實際抵達，工作倒數歸零後才結算。Shipping 檢查運輸 ID、階段、工人、任務、座標及收貨憑證。取消後若仍有貨物，下一筆運輸沿用攜帶量，略過取貨。倉庫入口沿用互斥工作格，與倉容預約分離。
5. Ledger 讀取地面堆、工人欄位與全部庫存，另核對自然節點減少量。移除倉庫後原有庫存封存，無法再接單，但仍計入帳本。替代倉庫取得新的識別碼。物資不會因建築消失而轉移到另一座倉庫。
6. 共用的圖集中依角色與攜帶種類分組。原木及石材堆由 SVG 素材呈現。堆量改變只送出 goods 事件，節點耗盡才同時送出 resource 事件並修正路徑快取。

## 測試邊界

`tests/unit` 驗證鄰接、決定性、起點、坡度、座標、時鐘、通行規則、A*、快取、工人和物流守恆。獨立 Dijkstra 使用順序掃描及相同的原始通行政策，不共用堆或有向成本表。`tests/e2e` 在正式建置測試操作、路線、重建、物流、靜態子路徑、裁切及窄螢幕。另由獨立 Vite 測試頁載入同一個 MapSession，比對固定鏡頭下的畫面與小地圖。測試寫入介面不打包至正式版。
