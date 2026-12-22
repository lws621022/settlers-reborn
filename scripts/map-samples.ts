import { mkdir, writeFile } from 'node:fs/promises'
import { generateRegion } from '../src/world/regions'
import { defaults, type Settings } from '../src/world/atlas'
import { exportMap, importMap } from '../src/world/map-file'
import { validateMap } from '../src/world/validate-map'
const examples: [string, Partial<Settings>][] = [
  ['蘆溪渡', { type: 'valley', seed: 240618, forest: 64, water: 48 }],
  ['潮汐諸島', { type: 'islands', seed: 86041, players: 4, water: 51 }],
  ['雪鷹隘口', { type: 'alpine', seed: 79258, mountains: 87, richness: 81 }],
  ['琥珀泉', { type: 'desert', seed: 77850, water: 40, mountains: 27 }],
]
await mkdir('public/maps', { recursive: true })
for (const [name, s] of examples) {
  const w = generateRegion({ ...defaults, size: 64, ...s })
  const info = { name, author: 'Settlers Reborn', createdAt: '2026-12-21T00:00:00.000Z' }
  const text = await exportMap(w, info)
  const { draft } = await importMap(text)
  const issues = validateMap(draft)
  if (issues.some((i) => i.level === 'error') || text !== (await exportMap(draft, info)))
    throw Error(name + JSON.stringify(issues.slice(0, 5)))
  console.log(
    name,
    Object.fromEntries(
      [...new Set(w.atlas.cover)].map((k) => [k, w.atlas.cover.filter((c) => c === k).length])
    )
  )
  await writeFile('public/maps/' + s.type + '.settlersmap.json', text)
}
