# Settlers Reborn

**Settlers Reborn V0.12** 是繁體中文的 2.5D 即時聚落模擬。從 20 位居民開始，安排造林、耕作、磨粉和烘焙。每一批成品都需要工人到崗，原料由搬運工實際運抵。

## V0.12 單人遭遇戰

![雙城河谷兩軍交戰](docs/skirmish/battle.jpg)

在主選單 **M → 單人遭遇戰** 選擇琥珀河盟或赤崖守軍、電腦難度、種子、岸別、128 或 256 格地圖與起始補給。兩地各有 20 位居民，沒有預設士兵。前期先建鋸木廠、大型住宅和糧食鏈，探勘煤鐵後發展武器生產。用 **K** 開啟兵營訓練、編隊和進攻。準備期結束後，連續控制中央據點 120 秒即可勝利。

[完整操作與驗收](docs/SKIRMISH.md) · [勢力能力](docs/FACTIONS.md) · [電腦決策](docs/AI.md) · [測試數據](docs/AI_BENCHMARK.md) · [格式 6 存檔](docs/SAVE_SYSTEM.md)

普通模式無法看到對手的經濟與軍令。開發伺服器可在軍事面板展開「開發者 · 電腦決策」。原有自由建設、地圖編輯和雙河邊境都可從同一選單進入。

## V0.11 雙河邊境

![雙河邊境，弓兵支援中央堡前的交戰](docs/military/battle.jpg)

- **M → 雙河邊境 · 快速** 先模擬備料、建造及訓練，再交給你 3 名劍士、3 名弓兵。按上方「中央據點」定位，選「攻擊移動」，點堡壘旁的地面。先守滿 120 秒的一方獲勝，爭奪時停表。
- **M → 雙河邊境 · 經濟** 從 20 人和正常物資開始，在 40 分鐘遊戲時間內發展產業。**C** 蓋武器工坊、兵營、警戒塔或邊境堡壘。**K → 兵營** 招募，居民要到場，劍或弓也須實際送到。
- **K** 開關軍事管理。單擊或拖曳選兵，Shift 加選，Ctrl 加 1 至 9 編隊，右鍵移動。觸控可直接用軍令按鈕。普通地圖及匯入的舊局不會自動生成敵人。

參閱[操作、實測和截圖](docs/MILITARY.md)、[軍令與戰鬥](docs/COMBAT.md)、[勢力及控制權](docs/FACTIONS.md)。這是等待實機驗收的版本。

## V0.10 動態領土、探索與戰爭迷霧

![哨站與領土管理面板](docs/territory-panel.png)

1. 按 **M → 新遊戲設定 → 開局**，確認「戰爭迷霧」已勾選。快速開局保留完整視野。開發伺服器可直接進入[有迷霧的固定種子快速局](http://localhost:5173/?seed=240618&fog=1)。
2. 按 **T** 或點小地圖上方「領土與探索」，指定一或多個目標，或啟動自動探索。若人手不足，在 **E** 降低一個現有職業的目標人數，騰出一般居民。探險員負責視野，礦種仍需地質探勘。
3. 按 **C → 拓荒哨站**。先備好木板，選擇自家邊界內有合法出入口的陸地。有人擋住時可先預約，工人會自行清場。完工後逐圈擴張。**B** 切換邊界。
4. 想驗證三礦，選地圖「赤砂三泉」或勾選「生成時確保可接近煤、鐵、金礦」再生成。編輯器的預覽不改變正式遊戲。

[施工對照、量測與操作](docs/TERRITORY.md) · [迷霧與讀檔](docs/VISION.md) · [窄螢幕](docs/territory-portrait.png) · [大型聚落](docs/territory-district.png)

![世界地圖編輯器中的群島、六鄰接地貌與畫筆工具](docs/atlas-editor.png)

## V0.9 世界生成與地圖編輯器

按 **M** 打開遊戲選單。選「新遊戲設定」調整世界，或選「地圖編輯器」在獨立草稿上繪製。可從「生成」分頁直接選取蘆溪渡、潮汐諸島、雪鷹隘口或琥珀泉。取消後原局會繼續，確認「開始遊戲」才會替換原局。「開始新遊戲」仍提供舊版 128 × 128 的隨機快速開局。

「開局」可選正常經濟或自由建設，調整人口、物資、快速施工和領土限制。分享地圖請用「分享」匯出 `.settlersmap.json`。要保留聚落進度請在正式遊戲中存檔，格式 6 支援舊格式 1、2、3、4、5 逐版遷移。512 × 512 為實驗尺寸，建議先用 128 或 256。

[編輯器圖解、範例檔與實測](docs/MAP_EDITOR.md) · [桌機](docs/atlas-editor.png) · [窄螢幕](docs/atlas-mobile.png) · [實際聚落](docs/atlas-desert.png)

套件 `0.10.0` 待實機驗收。[v0.9.0](https://github.com/lws621022/settlers-reborn/tree/v0.9.0) 已驗收，指向 `b65a86d`。用 `git diff v0.9.0 HEAD` 檢視差異。

## V0.8 產業擴充驗收

![河谷試煉，三座礦場的供應與停工原因](docs/industry.png)

[產業指南、完整配方與實測](docs/INDUSTRY.md)涵蓋探勘、漁畜、糧食、三礦、冶煉、工具及武器。

1. 啟動後直接開啟[河谷試煉](http://localhost:5173/?industry=1)，或按 **E → 地質探勘** 切換到驗收圖。切換前請先存檔。單獨指定 `?seed=808` 仍是一般地圖。
2. 按「指定探勘」後點北側山腳空地。在第 58 列分別探查第 59、64、69 欄附近。等探勘員抵達並完成工作，再按 **C** 施工。一般地圖可能缺少合法海岸或可用礦床。
3. 按 **E → 產業管理** 查看原料、輸出、利用率、停工原因，切換武器配方或調整配送。物資流向頁可保留建材和工具所需的鐵錠。
4. 想直接查看完整產業，匯入[新版河谷存檔](docs/industry.settlers.json)，含 40 人與 19 座完工設施，另有城鎮中心。詳見[存檔與遷移](docs/SAVE_SYSTEM.md)。

按 **M** 或右上角三條線開啟選單。遊戲會暫停，返回時沿用原速度。試玩請下載[V0.7 原始示範存檔](docs/demo.settlers.json)，在選單中匯入後選擇「讀取遊戲」。這份存檔取自固定種子的模擬，含 30 人、14 棟建築和工地。

| 審查重點 | 實作入口 | 驗證依據 |
| --- | --- | --- |
| 礦脈、捕魚、食物與金屬 | [自然資源](src/simulation/economy/industry.ts)、[分料](src/simulation/logistics/allocation.ts) | [產業單元測試](tests/unit/industry.test.ts)、[真實操作](tests/e2e/industry.spec.ts)、[決定性重播](docs/industry-replay.json) |
| 快照、校驗、遷移與恢復 | [存檔模組](src/save/)、[伴隨重播](scripts/save-replay.ts) | [單元測試](tests/unit/save.test.ts)、[完整狀態摘要](docs/save-replay.json) |
| 資料庫、選單及備份 | [交易](src/save/storage.ts)、[介面](src/ui/save-menu.ts) | [跨瀏覽器驗證](tests/e2e/saves.spec.ts)、[原始量測](docs/saves.json) |
| 林業、農田與配方 | [栽培](src/simulation/economy/cultivation.ts)、[生產](src/simulation/economy/production.ts)、[配方表](src/data/recipes.json) | [聚落測試](tests/unit/economy.test.ts) |
| 人口、工具與職業 | [人口](src/simulation/economy/population.ts)、[經濟面板](src/ui/economy-panel.ts) | [實機互動自動化](tests/e2e/economy.spec.ts)、[長測](docs/economy.json) |
| 放置、整地、工作量及退料 | [放置驗證](src/simulation/construction/placement.ts)、[工地狀態](src/simulation/construction/system.ts)、[拆除](src/simulation/construction/recovery.ts) | [施工單元測試](tests/unit/construction.test.ts) |
| 工地操作、門口候位 | [建造介面](src/ui/construction-panel.ts)、[門口協調](src/simulation/logistics/gate.ts) | [瀏覽器驗收](tests/e2e/construction.spec.ts) |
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

## 儲存及續玩

[桌機選單](docs/saves.png) · [窄螢幕選單](docs/saves-mobile.png) · [存讀檔驗證紀錄](docs/SAVE_SYSTEM.md)

- 在上方輸入名稱，按「儲存遊戲」新增手動存檔。點清單選擇，按「覆蓋」可更新原有手動檔。清單以最後修改時間排序，最多 20 份手動、1 份快速、5 份當前格式的自動備份。舊格式的自動備份另行保留。
- **Shift + S** 快速存檔，**Shift + L** 讀取快速檔。覆蓋、刪除、讀取和開始新遊戲會先確認。關閉選單用 Esc、右上角叉號或「繼續遊戲」。
- 自動存檔預設每 5 分鐘，可改為 1、10、15 分鐘或關閉。依實際遊玩時間計算，暫停、選單、分頁隱藏期間停止計時，4× 不加快頻率。離開前請先手動儲存，等候成功訊息。
- 存檔位於瀏覽器的 IndexedDB，使用 localhost 或 HTTPS。不同主機名、埠、瀏覽器或使用者設定檔各自獨立。更換裝置或清除瀏覽器資料前先「匯出存檔」。選「匯入存檔」可把最高 64 MiB 的 `.settlers.json` 複製成新手動檔，驗證失敗會保留原世界。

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
| 聚落經濟 | E 或底部「經濟」。在人口頁設定目標，物資頁橫滑調整配送，產業頁安排職缺、優先度、配方與暫停 |
| 建造 | C 或底部金色建造鍵，選建築後點綠色占地。金色表示入口，紅色會顯示原因。Esc、右鍵或叉號取消放置 |
| 工地與建築 | 點地基，或按 C 後用清單切換。可調整優先度、暫停、取消、拆除或設定採集半徑 |
| 倉庫與物流 | L 或點上方物資列。檢查待運、攜帶、庫存和預留容量，調整優先度或取消運輸 |
| 物資與守恆 | 點地面物資堆查看數量及預約。倉庫面板底部可展開帳本核對 |
| 工人管理 | J、上方工人按鈕或點角色。左右箭頭切換，按名字定位 |
| 指派與取消 | 點「指派」再選空地、樹木或石材所在格。可改按「返城」或「取消任務」 |
| 模擬速度 | 上方暫停、1×、2×、4×。暫停時可移動視角，指令在下一個 tick 送出 |
| 工人診斷 | 勾選路線、工作格與預約。展開除錯欄可用 1 至 1,000 人重建世界 |
| 地形資訊、全螢幕、說明 | I、F、? |
| 檢視地形 | 按 I 再移動游標，右下方顯示地形、歸屬、欄列、高度、坡度及 FPS |

地圖種子是 0 至 4294967295 的整數。輸入後按 Enter 或「重新生成」，骰子按鈕會直接生成隨機地圖。也能用 [種子 240618，100 位工人](http://localhost:5173/?seed=240618&workers=100) 啟動。同一生成版本和種子會重現初始地圖。重新生成會重設鏡頭、角色與任務。網址只保留快速開局的種子與人數，無法重現手繪地圖或新版地貌設定，進度請另行存檔。

## 試建第一座生產建築

1. 開啟 [種子 240618](http://localhost:5173/?seed=240618)，按 C 選「鋸木廠」，在主堡右側空地移動游標並依占地顏色選址。選定後可用 4× 加速。
2. 查看工地面板的整地、在途、送達及施工。鋸木廠需要原木 6 和石材 4。待工地收到足額材料，建築工到達後才會施工。
3. 再放置小型住宅或倉庫。鋸木工領取鋸子後在鋸木廠將原木鋸成木板，搬運工送至工地或倉庫。L 只把可用倉庫的實際存量列入上方資源列。
4. 工地清單可回到各建築。取消或拆除會退回未使用的材料，另按每種已投入材料回收一半並捨去小數。空間不足時整筆拒絕。城鎮中心固定保留。

## 經營第一條麵包生產線

1. 完成鋸木廠後，先建中型住宅讓居民陸續入住，再建造林場補充木材。C 可調整造林及農場半徑。保留入口和卸貨空地，避免把建築擠在一起。
2. 建農場、水井、磨坊、麵包坊。水井要選在濕潤低地。農夫收割後，查看小麥從地面經搬運進入磨坊，再觀察麵粉及水送至麵包坊。
3. 按 E 查看缺工、缺工具、缺料或輸出已滿。未手動設定的生產職業會依完工建築數調整。一般工人欄位代表最低保留人數。若人力不足，降低其他職業的目標或增建住宅。
4. 需要第二名農夫時，建工具工坊，將預設斧頭切成鐮刀，製作後及時暫停以節省有限的鐵錠。缺倉位可增建雙入口倉庫。

![經濟面板與職業目標](docs/economy.png)

## 驗收一次交付

1. 開啟 [預設城鎮](http://localhost:5173/?seed=240618)，按 L。此種子起始倉庫有 12 鐵錠和 6 件備用工具，原木、石材及木板皆為零。按 4× 可加速觀察。
2. 觀察樹木和石材附近的職業工人，待地面出現物資堆後，搬運工才會前往取貨。取貨時待運量減少，攜帶量增加。卸貨後入庫量增加。
3. 在物流面板調整原木或石材的優先度。取消已取貨的運輸後，貨物仍由該工人持有並等待改派。展開「物資守恆除錯」核對各物資差額均為 0。
4. J 的手動移動和檢查是 V0.3 測試工作。正式採集和運輸由各職業自動執行。

## 試走一條路

1. 在 [預設種子 240618](http://localhost:5173/?seed=240618) 按 P，用「步行」測試。按 G 可輔助選格，座標依序為欄和列。
2. 點城鎮中心下方草地的 (64, 60)，再點 (72, 60)。綠點為起點，紅點為指定終點，金線顯示 8 步、成本 84。移動光點只用於檢查路線投影。
3. 按「重算」可看到快取命中、展開 0 個節點。選「障礙」後點 (68, 60)，路線會繞成 9 步、成本 94。再點同一格移除路障，路徑回到 8 步。
4. 「標示阻擋」在無法站立的格點加上紅色與叉號。切換「載重」可比較通行能力。選「起點」或「終點」可單獨重新指定。
5. 勾選「工作位置」，再指定資源或建築為終點。金線會停在可達的採集格或入口，面板列出實際抵達座標。一般模式下直接指定占地會顯示無法站立。
6. 「清除全部」清除路線及本次路障。關閉面板、重新生成也會移除測試物件。拖曳與雙指縮放不會放置路障。

面板顯示步數、移動成本、單次查詢耗時、實際展開節點和快取狀態。首次使用一種能力可能包含建圖時間。無法站立的端點不查快取，無路可走的結果可以命中快取。路障和工地同樣會觸發局部通行更新。

## 建置與驗證

| 指令 | 工作 |
| --- | --- |
| `npm run build` | 先執行 TypeScript 檢查，再輸出正式版至 `dist/` |
| `npm run preview` | 預覽正式版，預設為 [http://localhost:4173/](http://localhost:4173/) |
| `npm test` | Vitest 涵蓋世界資料、通行、Dijkstra 對照、動態快取、座標、時鐘與鏡頭 |
| `npm run test:e2e` | Playwright 在 4836 埠測試已建置的 `dist/`，另以 4837 埠的獨立測試頁驗證世界變更 |
| `npm run check` | 依序執行單元測試、建置和瀏覽器測試 |
| `npm run bench:industry` | 4848 埠，30 分鐘實時完整生產線及四組 90 秒分級測試。可選 `-- --long` 或 `-- --scale`，另用 `-- --district` 量測不同分工 |
| `npm run verify:industry -- --long --scale --district` | 重播示範檔、五個完整狀態摘要及所有產業量測的實際結束 tick |
| `npm run bench:territory` | 實際居民、哨站、產業與視野對照。分開執行 `-- --repeat`、`-- --photos` 及 `npm run bench:territory:long` |
| `npm run verify:military` | 四版示範檔、招募與戰鬥讀檔、10,000 tick 完整摘要、正常產業與勝負 |
| `npm run bench:military` | 實際訓練後量測 30 至 1000 名軍民，輸出 [五級資料](docs/military-scale.json) |
| `npm run bench:military:long` | 一次 30 分鐘的 4 倍速經濟試煉，另用 `npm run verify:military:long` 重播 |
| `npm run verify:military:supply` | 144,000 tick，按正常造價補建倉庫並驗證六個時段的交付與烘焙 |
| `npm run verify:territory` | 相同 tick 施工對照、各組模擬重播及完整摘要 |
| `npm run verify:saves` | 對照連續模擬與重新載入的完整狀態，檢查範例與已記錄摘要。加 `-- --samples` 重播原始量測的 32 個時點，加 `-- --samples --scale` 重播[場景回收修正後的 12 個時點](docs/saves-scale.json)。加 `-- --samples --current` 重播 V0.8 分級樣本。加 `-- --samples --maps` 重播 V0.9 分級樣本。加 `-- --samples --territory` 核對 V0.10 四級量測 |
| `npm run bench:saves` | 4844 埠的 30 分鐘混合存讀檔及 20 至 1000 人量測。分別以 `-- --long`、`-- --scale` 選擇單一類別 |
| `node scripts/check-save-lifecycle.mjs` | 正式建置後在 4845 埠進行 12 輪示範檔讀取與地圖切換，檢查釋放後的記憶體和監聽器數量 |
| `npm run samples:maps` | 依固定種子重建四張原創地圖，驗證匯入匯出 |
| `npm run bench:maps -- --sizes` | 4849 埠，四種地圖規模，另有 `--scale` 分散聚落與 `--long` 大圖 30 分鐘測試 |
| `npm run verify:maps` | 依瀏覽器記錄重播物流、產線與資產。加 `-- --files` 核對四種尺寸地圖及存檔 |
| `npm run bench:paths` | 使用固定種子在 Node.js 量測 100、500、1000 筆不重複及混合查詢，輸出 JSON |
| `npm run bench:workers -- --regression` | 使用 4840 埠重跑 V0.3 純巡遊模式，另存本版回歸資料。請與 check 分開執行 |
| `npm run bench:logistics` | 4841 埠，實際時間約 15 分鐘。分別用 `-- endurance`、`-- scale`、`-- scenarios` 可只跑單一組別 |
| `npm run verify:logistics` | 在 Node 以每組實測 tick 數重播並比對數量和模擬事件 |
| `npm run bench:construction` | 4842 埠，約 14 分鐘加上建置與載入。含 10 分鐘聚落、4× 取消重建及四種工人規模。V0.9 寫入 `docs/v09-construction.json`，用 `npm run verify:construction -- --maps` 重播。V0.8 保留 `--current` |
| `npm run verify:construction` | 依 [原始量測](docs/construction.json) 重播六組施工記錄，核對建築、帳本與所有收發庫存 |
| `npm run verify:construction -- --redraw` | 加 `-- --v07` 可回放上版施工。此處的 `--redraw` 重播 [地形重繪對照](docs/v06-construction.json)。物流預設重播 V0.5，若自行重測三組物流可用 `npm run verify:logistics -- --current` |
| `npm run bench:openings` | 比較 32 個種子的兩版開局、可達資源與選址 |
| `npm run bench:economy` | 4843 埠，30 分鐘聚落與四組高密度實測。加 `-- --crowd` 會保留相容的長測並重測短組 |
| `npm run verify:economy` | 依 [聚落量測](docs/economy.json) 重播 5 組。加 `-- --metrics` 另存運輸重試與改派次數 |
| `npm run trace:startup` | 4843 埠，另行量測啟動幀、主執行緒事件與垃圾回收 |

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
