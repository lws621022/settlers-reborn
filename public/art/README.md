# 原創圖集

V0.4 延伸原創工人繪製程式，增加伐木工、採石工的工具與揮動姿勢，搬運工空手、抱持原木、抱持石材三組六向圖集。地面原木與石材堆由專案自行繪製為 `log.svg`、`stone-pile.svg`。

V0.3 的工人為專案原創程式繪製素材。見 `src/view/worker-art.ts`。以腳底為原點分層繪製草帽、臉、領巾、束腰外衣、手腳與靴子，啟動時依職業配色產生透明圖集。每格 156 × 156 像素，錨點 (78, 132)。六列依東北、東、東南、西南、西、西北排列，每列 8 格行走、4 格待命及 6 格俯身檢查動作。替換時讓 `workerAtlas` 回傳相同順序的材質即可。

V0.1 使用內建 image_gen 生成下列透明 PNG 圖集。每個物件的來源、裁切範圍與錨點由 `src/data/art.json` 獨立設定。可新增單張圖並指定其檔名與範圍，無須重繪其他物件。下列為生成時的完整提示詞。

## settlement.png

Use case: stylized-concept. Asset type: one production sprite atlas for an original medieval European alpine settlement strategy video game. Render on real transparent alpha. SQUARE canvas, arranged PRECISELY as a symmetric TWO BY TWO array of 4 separated, complete objects with generous empty transparent gaps. Each centered in own quadrant with 8% padding each side, equal sized occupied areas. No outlines around cells or dividers.
ALL FOUR ASSETS have the same elevated isometric 3/4 camera angle, orthographic from above at 36 degrees, looking down. Beautiful detailed hand-painted miniature diorama style, charming, vibrant natural colors, very legible at small scale, strong contrast, elegant pixel-crisp silhouettes, like premium painterly 2.5D historical city-builder game art. Sunlight from upper LEFT. Side faces in cool deep shadow. 
TOP LEFT QUADRANT: A substantial picturesque medieval village headquarters, warm cream stone and exposed dark oak timber, multiple steep red-orange terracotta shingle gabled roofs including one tall central square watch tower with peaked red roof flying a bold royal blue pennant, a stone chimney, tiny glowing golden windows, small blue banners and wooden entry steps, a few stacked crates and barrels and a tiny bit of cobble by front door. Charming, bustling, richly detailed and heroic. Show full building from weathervane down to foundations, no trees. 
TOP RIGHT QUADRANT: a single very healthy old European oak tree, rounded irregular leafy masses, lime green lit tips and rich dark blue-green shade beneath, visible brown trunk and roots. 
BOTTOM LEFT QUADRANT: a single tall lush conical evergreen fir tree with many layered uneven boughs, forest green with yellow green sunlit tips, dark teal shade beneath, short visible trunk. 
BOTTOM RIGHT QUADRANT: a low natural outcrop of craggy clustered angular slate grey boulders of mixed sizes, pale warm sunlit surfaces, subtle moss speckles, dark cracks, tiny stones at its foot. 
These are individual isolated sprites, no ground planes, no bases, no environment or sky, NO cast shadows, no text or labels, no watermarks, no people. Keep everything completely inside its quadrant with padding.

## highlands.png

Use case: stylized-concept. Asset type: one production sprite atlas for an original medieval alpine settlement strategy video game. Transparent PNG. SQUARE canvas, arranged PRECISELY as a symmetric TWO BY TWO array of 4 separated, complete objects with generous empty transparent gaps. Each centered in own quadrant with 8% padding each side, equal sized occupied areas. No outlines around cells or dividers. 
ALL FOUR ASSETS have the same elevated isometric 3/4 camera angle, orthographic from above at 36 degrees, looking down. Beautiful detailed hand-painted miniature diorama style, charming, vibrant natural colors, very legible at small scale, strong contrast, elegant pixel-crisp silhouettes, like premium painterly 2.5D historical city-builder game art. Sunlight from upper LEFT. Side faces in cool deep shadow. 
TOP LEFT: A majestic sharp triangular grey granite mountainous peak with a dusting of broken white snow at the summit, forming a craggy alpine ridge of layered rocky cliffs with secondary spires on the right and smaller boulders and flecks of green moss towards its foot. Single wide mountain isolated, no trees, no base. 
TOP RIGHT: A single healthy young birch tree, bright golden yellow and lime-green spring foliage in lacy irregular clusters, forest-green shade below, white slender forked trunk with roots. 
BOTTOM LEFT: A small wild rounded cluster of dense green bushes speckled with tiny bright white and yellow wildflowers and a few blades of grass at the base. Rich dark green leafy shadow below, yellow-green sunlit tips.
BOTTOM RIGHT: a low natural outcrop of angular charcoal grey boulders of mixed sizes with several extremely visible bright shiny golden ochre copper mineral veins and chunks of bright ore, subtle moss speckles, dark cracks, tiny stones at its foot. 
These are individual isolated sprites, no ground planes, no platforms, no sky, NO cast shadows, no text or labels, no watermarks, no people. Keep everything completely inside its quadrant with padding.

## V0.5 工地與建築

- `settlement-buildings.png` 是以專案原創 settlement.png 為美術參考，使用 OpenAI imagegen 於 2026-12-13 產生的配套透明圖集。六個獨立框、錨點和檔案對照見 src/data/art.json。建築以同一組原始紋理做選單、預覽及完工顯示。
- src/view/construction-art.ts 使用自製木構、石基、桁架與梯子搭配分階段牆面。木板圖示 plank.svg、建築工木槌與木板搬運動畫均為專案原創。沿用本專案素材的使用條件，未取用第三方遊戲資產。

## V0.6 聚落經濟

- `economy.png` 於 2026-12-13 以專案自有的 settlement-buildings.png 為風格參照，透過 OpenAI imagegen 生成一張透明圖集。上排為造林場、農場、水井、磨坊，下排為麵包坊、工具工坊、中型住宅、大型住宅。獨立邊框與錨點在 src/data/art.json。
- src/view/economy-art.ts、worker-art.ts 與 src/ui/icons.ts 的麥穗、耕地、物資、工具及人物動作為本專案程式繪製。幼樹按生長狀態重用原創樹種圖。沿用本專案素材的使用條件，未匯入其他遊戲的素材。

## V0.8 產業擴充

- `industry.png` 為本專案使用 OpenAI imagegen 生成的原創透明圖集。第一排是漁夫小屋、養豬場、屠宰場，第二排是煤、鐵、金礦場，第三排是鐵礦及黃金冶煉廠、武器工坊。各自的框及錨點收錄於 src/data/art.json，選單、施工預覽、分階段建造及完工圖共用。
- 礦脈標誌、魚群與漣漪、養豬進度、爐火與煙霧由 src/view/industry.ts 原創繪製。物資、工作與搬運動態見 economy-art.ts 和 worker-art.ts。沿用本專案素材的使用條件，未擷取其他遊戲的圖像。
