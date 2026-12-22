import { generateRegion } from './regions'
import type { Settings } from './atlas'
self.onmessage = (event: MessageEvent<Settings>) => {
  try {
    self.postMessage({ draft: generateRegion(event.data) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : '地圖生成失敗' })
  }
}
