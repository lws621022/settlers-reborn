import { regions, surfaces, sizes } from '../world/atlas'
import { tools, type Tool } from '../world/editor'
import config from '../data/atlas.json'
import rules from '../data/logistics.json'
import { materials } from '../simulation/logistics/inventory'
import type { Allowance } from '../world/atlas'
import './atlas.css'

const glyphs: Record<Tool, string> = {
  terrain: 'M2 17 6 10 10 13 16 4 22 17Z M7 20H19 M14 8L16 10 18 8',
  water: 'M2 10Q5 6 9 10T16 10T23 10M2 15Q5 11 9 15T16 15T23 15M3 20H21',
  raise: 'M4 18H20M12 15V4M6 10L12 4L18 10',
  lower: 'M4 20H20M12 17V4M6 11L12 17L18 11',
  smooth: 'M2 17Q8 10 14 15T22 14M3 5L9 10 15 4 21 9',
  tree: 'M12 2L5 11H8L3 17H21L16 11H19ZM12 17V22',
  stone: 'M2 18L6 8 15 5 21 12 19 19ZM6 8L12 14 21 12M12 14L11 19',
  ironOre: 'M3 17L5 6 13 9 16 3 22 7 18 19ZM5 6L9 17M13 9L15 18M13 9L22 7',
  coal: 'M3 17L4 8 11 4 19 6 22 16 15 21ZM4 8L12 10 19 6M12 10L15 21',
  goldOre: 'M3 18L6 11H17L21 18ZM5 7H11M8 4V10M15 4L17 6M19 3V8',
  fish: 'M2 12Q10 3 18 11L22 7V17L18 13Q10 21 2 12ZM7 11H8M10 8L13 4 15 9',
  start: 'M6 21V3Q10 1 14 4T21 4V14Q17 16 13 13T6 13M3 21H10',
  claim: 'M12 2L21 6V13L12 22 3 13V6ZM8 11H16M12 7V15',
  release: 'M12 2L21 6V13L12 22 3 13V6ZM8 11H16',
  landmark: 'M4 20H20M6 17H18L16 6 12 2 8 6ZM8 6H16M12 7V17',
  erase: 'M3 14L14 3 21 10 11 20H9ZM8 9L15 16M11 20H22',
}

const options = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
    .join('')
const choices = Object.entries(surfaces)
const water = new Set(['shallow', 'deep', 'lake', 'river'])
const list = (wet: boolean) => options(Object.fromEntries(choices.filter(([k]) => water.has(k) === wet)))
const slider = (key: string, name: string) =>
  `<label class="slider">${name}<input type="range" id="m-${key}" min="0" max="100"><output></output></label>`
const supplies = config.opening as Allowance
const buttons = Object.entries(tools)
  .map(
    ([key, label]) =>
      `<button data-brush="${key}" title="${label}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${glyphs[key as Tool]}"/></svg>${label}</button>`
  )
  .join('')
export function makePanel() {
  const panel = document.createElement('dialog')
  panel.id = 'atlas'
  panel.setAttribute('aria-label', '新遊戲與地圖編輯器')
  panel.innerHTML = `
 <div id="map-plane" aria-label="編輯地圖"></div>
 <aside class="panel">
 <header><img src="./art/crest.svg" alt=""><div><h2>世界地圖</h2><small id="map-summary"></small></div><button id="map-close" title="返回原遊戲 (Esc)" aria-label="返回原遊戲">×</button></header>
 <nav><button data-atlas-tab="settings">生成</button><button data-atlas-tab="draw">編輯</button><button data-atlas-tab="share">分享</button><button data-atlas-tab="rules">開局</button></nav>
 <div id="map-scroll">
 <section id="map-settings">
 <div class="pair">
 <label>尺寸<select id="m-size">${sizes.map((n) => '<option value="' + n + '">' + n + ' × ' + n + (n === 512 ? ' 實驗' : '') + '</option>').join('')}</select></label>
 <label>地貌<select id="m-type">${options(regions)}</select></label></div>
 <div class="pair"><label>地圖種子<input id="m-seed" type="number" min="0" max="4294967295"></label>
 <label>起點數量<input id="m-players" type="number" min="1" max="8"></label></div>
 ${slider('forest', '森林密度')}${slider('richness', '資源豐度')}${slider('mountains', '山脈密度')}${slider('water', '水域比例')}
 <label><input id="need-ores" type="checkbox">生成時確保可接近煤、鐵、金礦</label>
 <div class="pair"><button id="map-random">隨機生成</button><button id="map-generate">更新預覽</button></div>
 <small>只有第一個起點會建立聚落。其餘起點供地圖設計與驗證使用。</small>
 <label>範例地圖<select id="map-example"><option value="">選取原創地圖…</option><option value="valley">河谷 · 蘆溪渡</option><option value="islands">群島 · 潮汐諸島</option><option value="alpine">高山 · 雪鷹隘口</option><option value="desert">沙漠 · 琥珀泉</option><option value="oasis">三礦沙漠 · 赤砂三泉</option></select></label>
 </section>
 <section id="map-draw" hidden>
 <div id="map-tools">${buttons}</div>
 <label id="land-row">地貌種類<select id="land-type">${list(false)}</select></label>
 <label id="water-row">水域種類<select id="water-type">${list(true)}</select></label>
 <label id="amount-row">每格資源量<input type="number" min="1" max="1000000" id="map-amount" value="6"></label>
 <div id="start-row" class="pair"><label>玩家起點<select id="map-player"></select></label><button id="remove-start">刪除起點</button></div>
 <label class="slider" id="radius-row">畫筆半徑<input id="map-radius" type="range" value="0" min="0" max="8"><output>0</output></label>
 <div class="pair"><button id="map-undo">復原</button><button id="map-redo">重做</button></div>
 <small>按住左鍵繪製，右鍵或 Shift 拖曳移動。橡皮擦會清除資源與界碑。</small>
 </section>
 <section id="map-share" hidden>
 <label>地圖名稱<input id="map-name" maxlength="60"></label><label>作者<input id="map-author" maxlength="60" value=""></label>
 <small id="map-date"></small>
 <div class="pair"><button id="map-import">匯入地圖</button><button id="map-export">匯出地圖</button></div>
 <input type="file" id="map-file" accept=".json" hidden>
 <small>地圖檔 .settlersmap.json 只保存世界設計，不含遊戲進度與自由建設選項。</small>
 </section>
 <section id="map-rules" hidden>
 <label><input type="checkbox" id="use-fog" checked>戰爭迷霧 · 保留探索記憶</label>
 <label>遊戲模式<select id="map-mode"><option value="normal">正常經濟</option><option value="free">自由建設</option></select></label>
 <small id="normal-rule">依標準配置建立 20 人聚落，空間不足時依實際出生人數開局。</small>
 <div id="free-rules" hidden>
 <label>起始人口<input id="map-pop" type="number" min="1" max="1000" value="20"></label>
 <label><input id="unlimited" type="checkbox">無限資源 · 定期補充城鎮倉庫</label>
 <label><input id="fast" type="checkbox">快速施工 · 仍需運料與工人</label>
 <label><input id="outside" type="checkbox">允許在領土外建築</label>
 <details open><summary>起始物資 <span id="supplied"></span> / 600</summary>
 <div class="pair">${materials.map((k) => '<label>' + rules.materials[k].name + '<input type="number" min="0" max="600" id="s-' + k + '" value="' + (supplies[k] ?? 0) + '"></label>').join('')}</div>
 </details></div>
 </section>
 <div id="map-analysis"></div>
 <label>開局預覽<select id="draft-overlay"><option value="none">完整編輯視野</option><option value="claims">初始領土</option><option value="sight">初始視野</option><option value="fog">戰爭迷霧</option></select></label>
 <div id="map-issues"></div>
 </div>
 <footer><div id="map-status" role="status"></div><div class="pair"><button id="map-validate">驗證地圖</button><button class="gold" id="map-play">開始遊戲</button></div></footer>
 </aside>
 <div id="atlas-inset" class="panel"><canvas id="map-mini" aria-label="地圖預覽"></canvas><div><button id="map-home">起點</button><button id="map-grid">格線</button><button id="map-pan">移動</button></div></div>
 <div id="map-inspect" class="panel" hidden></div>
 <div id="map-busy" hidden><img src="./art/crest.svg" alt=""><strong>正在描繪地形…</strong></div>`
  document.body.append(panel)
  return panel
}
