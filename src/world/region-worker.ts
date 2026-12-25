import { generateRegion } from './regions'
import {completeMinerals} from './industry-map'
import type { Settings } from './atlas'
self.onmessage = (event: MessageEvent<Settings & {minerals?:boolean}>) => {
  try {
    const {minerals,...settings}=event.data
    const draft=generateRegion(settings)
    self.postMessage({draft:minerals?completeMinerals(draft):draft})
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : '地圖生成失敗' })
  }
}
