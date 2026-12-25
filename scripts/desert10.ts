import {writeFile} from 'node:fs/promises'
import {completeMinerals,surveyMap} from '../src/world/industry-map'
import {generateRegion} from '../src/world/regions'
import {defaults} from '../src/world/atlas'
import {exportMap,importMap} from '../src/world/map-file'

const w=completeMinerals(generateRegion({...defaults,type:'desert',size:64,seed:77850,water:40,mountains:27}))
const data=await exportMap(w,{name:'赤砂三泉',author:'Settlers Reborn',createdAt:'2026-12-24T00:00:00.000Z'})
const {draft}=await importMap(data)
console.log(surveyMap(draft).rows)
await writeFile('public/maps/oasis.settlersmap.json',data)
