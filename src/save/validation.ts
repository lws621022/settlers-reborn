import {hallColumn,hallId,residentOffset} from '../simulation/skirmish/identity'
import { sizes, base } from '../world/atlas'
import { headerSchema, stateSchema } from './format'
import type { Draft, SimulationState } from './schema'
import type { WorkerSystem } from '../simulation/workers/system'
import { distance, index, neighbors, inBounds } from '../world/hex'
import { slopeAt } from '../world/terrain'
import defs from '../data/buildings.json'
import { materials, quantities, sum } from '../simulation/logistics/inventory'
import { blueprint } from '../simulation/construction/placement'
import { ref } from '../core/records'
import { capable } from '../simulation/workers/jobs'
import { entries, recipes } from '../simulation/economy/recipes'

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error('存檔資料異常 · ' + reason)
}
const unique = (ids: readonly (number | string)[]) => check(new Set(ids).size === ids.length, '編號重複')

export function validateHeader(input: unknown): Draft {
  const parsed = headerSchema.safeParse(input)
  if (!parsed.success) throw Error('存檔基本資料異常 · ' + parsed.error.issues[0].path.join('.'))
  const h = parsed.data,
    s = h.state
  check(
    h.modifiedAt >= h.createdAt &&
      h.seed === s.world?.seed &&
      h.generatorVersion === s.world.generatorVersion &&
      h.tick === s.clock?.tick &&
      h.seconds === h.tick / 20 &&
      h.population === s.crew?.workers?.filter(w=>w.owner===1).length &&
      h.buildings === s.world.buildings?.filter(b=>b.owner===1).length,
    '摘要不符'
  )
  return h
}

export function validateState(input: unknown): SimulationState {
  // Short circuit oversized tables before a validator can allocate an issue per entry.
  const dataIn = input as Partial<SimulationState> | null
  check(
    dataIn?.world && sizes.some(size => size === dataIn.world?.width) &&
      dataIn.world.height === dataIn.world.width && dataIn.world.tiles?.length === dataIn.world.width ** 2 && (dataIn?.crew?.workers?.length ?? Infinity) <= 16384,
    '地圖或人口規模'
  )
  for (const group of [
    dataIn.skirmish?.second?.crew,
    dataIn.skirmish?.second?.logistics,
    dataIn.skirmish?.second?.logistics?.shipping,
    dataIn.crew,
    dataIn.crew?.routes,
    dataIn.crew?.jobs,
    dataIn.world,
    dataIn.logistics,
    dataIn.logistics?.shipping,
    dataIn.logistics?.construction,
  ]) {
    if (group && typeof group === 'object')
      for (const table of Object.values(group)) {
        if (Array.isArray(table)) check(table.length <= (group === dataIn.world ? dataIn.world.tiles.length : 65536), '資料表過大')
      }
  }
  const parsed = stateSchema(dataIn.world.width).safeParse(input)
  if (!parsed.success) throw Error('存檔欄位異常 · ' + parsed.error.issues[0].path.join('.'))
  const data = parsed.data as unknown as SimulationState
  const { world: w, skirmish, clock } = data
  const a = w.atlas
  if (w.generatorVersion === 4) {
    check(a && a.settings.size === w.width && a.settings.seed === w.seed && data.logistics.modern &&
      a.settings.players === a.starts.length && distance(a.starts[0],w.buildings[0]) === 0, '地圖設定')
    check(a.mode.free || !(a.mode.unlimited || a.mode.fast || a.mode.outside), '自由建設規則')
    check(a.mode.unlimited || !Object.keys(a.grants).length, '額外補給來源')
    unique(a.landmarks)
    unique(a.sites.map(o=>o.id))
    for (const [i,t] of w.tiles.entries()) check(base[a.cover[i]]===t[0] &&
      (t[0]==='water'?t[5]===null:t[1]>0),'地貌與地形不符')
    for (const o of a.sites) check(o.kind==='fish' ? w.tiles[o.id][0]==='water':
      ['rock','mountain'].includes(w.tiles[o.id][0]), '天然資源地形')
  } else check((w.width===128||skirmish&&w.width===256) && !a, '舊版世界尺寸')
  check(!!skirmish===(w.generatorVersion===5),'遭遇戰資料')
  if(skirmish){
    const {second,options,minds,firstContact,outcomeTick}=skirmish
    const x=data.military?.data,y=second.military?.data
    check(options.seed===w.seed&&options.size===w.width&&x&&y&&
      x.winner===y.winner&&x.hold===y.hold&&JSON.stringify(x.posts)===JSON.stringify(y.posts)&&
      !!outcomeTick===!!x.winner&&outcomeTick<=clock.tick&&firstContact<=clock.tick&&
      !!x.hits===!!firstContact,'對局狀態')
    for(const brain of minds)check(brain.cycles<=clock.tick&&brain.lastChange<=clock.tick&&
      brain.avoid.every(k=>k<w.tiles.length)&&brain.next<=clock.tick+1000,'電腦決策')
    for(const [i,brain] of minds.entries()){
      const bot=options.auto||i>0
      check(bot?brain.next>clock.tick&&(!clock.tick||brain.cycles>0):!brain.cycles,'決策時間')
    }
    unique([...data.crew.workers,...second.crew.workers].map(p=>index(w,p.cell)))
    unique([...data.logistics.industry.nodes,...second.logistics.industry.nodes].map(d=>d.id))
  }else check([...w.buildings,...w.goods].every(b=>b.owner===1),'多餘的勢力')
  unique(w.buildings.map((b) => b.id))
  unique(w.buildings.flatMap((b) => b.entrances.map((p) => index(w, p))))
  unique(w.goods.map((p) => p.id))
  unique(w.changes.fields.map((f) => index(w, f)))
  unique([
    ...w.barriers,
    ...w.resources.map((r) => r.id),
    ...w.goods.map((p) => index(w, p)),
    ...w.changes.fields.map((f) => index(w, f)),
    ...w.buildings.flatMap((b) => b.footprint.map((p) => index(w, p))),
  ])
  for (const r of w.resources)
    check(r.id === index(w, r) && (r.growth ? r.amount === 0 && r.kind === 'tree' : r.amount > 0), '資源節點')
  validateFaction(data,data,1)
  if(skirmish)validateFaction(data,skirmish.second,2)
  return data
}

function validateFaction(data:SimulationState,side:import('./schema').FactionState,owner:number){
  const {world:w,skirmish,clock}=data
  const {crew:s,logistics:l}=side,hallID=hallId(owner),offset=residentOffset(owner)
  const own=w.buildings.filter(b=>b.owner===owner)
  if(skirmish){
    const here=own[0],west=(owner===1)!==skirmish.options.swap
    check(here&&here.row===w.height/2&&here.col===hallColumn(w.width,west),'出生位置')
    check(l.construction.serial<hallId(owner+1)&&l.population&&l.population.serial<=residentOffset(owner+1),'跨勢力編號')
    for(const d of l.industry.nodes)check((d.col<w.width/2)===west,'礦產及漁場歸屬')
    for(const {task} of [...s.jobs.jobs,...s.orders]){
      if(task&&'buildingId' in task)check(!w.buildings.some(b=>b.id===task.buildingId&&b.owner!==owner),'跨勢力工作')
    }
  }
  if(skirmish)check(side.frontier?.fog&&side.military&&l.modern&&
    !side.military.visible&&!side.military.memory.length&&s.workers.every(p=>p.owner===owner),'勢力成員')
  check([...s.jobs.jobs,...l.shipping.active,...l.shipping.pending].every(j=>j.owner===owner||(!skirmish&&!!side.military&&'task' in j)),'工作所有權')
  check(clock.tick === s.tick && l.modern === !!l.population && l.modern === !!l.cultivation, '世界版本或時間不符')
  check(s.config.count <= s.config.maxCount && s.workers.length > 0, '居民上限')
  unique(l.ports.map((p) => p.building + '-' + p.port))
  unique(l.cancelIds)
  unique(l.shipping.lastStore.map(([key]) => key))
  unique(l.shipping.rejected.map(([key]) => key))
  unique(l.shipping.pending.map((t) => (t.source.type === 'pile' ? t.source.pile : -1)))
  for (const site of l.construction.sites) {
    unique(site.operators)
    unique(site.jobs)
    check(site.building !== hallID && (site.materials === null) === (site.state === 'Completed'), '工地收發端')
  }
  for (const p of l.ports) {
    unique(p.accepted)
    check(p.id <= l.serial, '收發端流水號')
  }
  check(own[0]?.kind === 'hall' && own[0].id === hallID && !own[0].stage, '城鎮中心')
  check(
    l.construction.sites.length === own.length - 1 && l.construction.last <= l.construction.serial,
    '建築清單'
  )
  for (const b of own) {
    check(b.id <= l.construction.serial && (b.kind !== 'hall' || b.id === hallID), '建築編號')
    const plan =
      b.kind === 'hall'
        ? { footprint: [b, ...neighbors(w, b)], entrances: [{ col: b.col, row: b.row + 2 }] }
        : blueprint(b.kind, b, b.id)
    for (const k of ['entrances', 'footprint'] as const) {
      check(
        plan[k].every((p) => inBounds(w, p)),
        '建築邊界'
      )
      const expected = new Set(plan[k].map((p) => index(w, p)))
      const actual = b[k].map((p) => index(w, p))
      unique(actual)
      check(expected.size === actual.length && actual.every((key) => expected.has(key)), '建築占地或入口')
    }
  }
  unique(l.construction.sites.map((a) => a.building))
  unique(l.production.plants.map((p) => p.site))
  unique(s.jobs.pending)
  unique(s.orders.map((o) => o.worker))
  unique(s.waiting.map((o) => o.worker))
  unique(s.removed)
  unique(l.shipping.origins.map((o) => o.worker))
  unique(l.shipping.pending.map((o) => o.id).concat(l.shipping.active.map((t) => t.id)))
  unique(l.shipping.active.map((t) => t.worker))
  const ports = new Set(l.ports.map((p) => p.id)),
    piles = new Set(w.goods.filter(g=>g.owner===owner).map((p) => p.id))
  for (const t of [...l.shipping.active, ...l.shipping.pending, ...l.shipping.origins]) {
    const p = t.source
    if ('id' in t) check(t.id <= l.shipping.serial, '運單流水號')
    if (!p) continue
    if (p.type === 'pile')
      check(p.gone ? p.gone.owner===owner && p.gone.id === p.pile && !piles.has(p.pile) : piles.has(p.pile), '物資堆來源')
    else check((!p.retired||p.retired.owner===owner) && p.port <= l.serial && (p.retired ? !ports.has(p.port) : ports.has(p.port)), '收發端來源')
  }
  unique(s.routes.pending.map((p) => p.id).concat(s.routes.probes.map(([id]) => id)))
  if (l.population) {
    check(l.population.serial === s.workers.filter(w=>w.owner===owner).length+l.population.removed+offset && offset+l.population.initial+l.population.added===l.population.serial && l.population.initial <= s.config.count, '人口流水號')
    check(
      Object.values(l.population.targets).every((n) => n <= s.config.maxCount) &&
        l.population.queued.every(([, n]) => n <= s.config.maxCount),
      '職業人數'
    )
    unique(l.population.manual)
    unique(l.population.transferring.map(([id]) => id))
  }
}

export function audit(s: WorkerSystem) {
  const {
      changes: { world: w },
      traffic,
      jobs,
      routes,
    } = s,
    l = s.logistics!
  for (const t of w.tiles)
    check(t.height === Math.max(0, t.elevation) && Math.abs(slopeAt(w, t) - t.slope) < 1e-7, '地形高度或坡度')
  const workers = new Map(s.workers.map((a) => [a.id, a]))
  const people = l.population?.checkpoint(),
    c = l.construction,
    ships = l.shipping
  const { allocation } = l.shipping
  const inputs = new Set(l.ports.filter((p) => p.port === 'input').map((p) => p.id))
  unique(allocation.state.shares.map((v) => v.port + ':' + v.kind))
  for (const v of allocation.state.shares) check(inputs.has(v.port), '配送比例')
  for (const v of allocation.state.orders) check(v.port <= 0 || inputs.has(v.port), '待分配收貨端')
  check(allocation.state.reserve.iron >= 1, '鐵錠保留')
  unique([...l.industry.state.orders,...l.industry.state.surveys].map(p=>index(w,p)))
  const jdata = jobs.checkpoint(),
    pending = new Set(jdata.pending)
  const q = routes.checkpoint(),
    queue = new Map(q.queue.fifo)
  check(
    queue.size === q.queue.fifo.length &&
      queue.size === q.pending.length + q.probes.length &&
      q.queue.serial === q.requested &&
      q.processed + q.cancelled + queue.size === q.requested,
    '尋路佇列'
  )
  const ids = new Set<number>()
  const moving = new Set(q.pending.map((p) => p.worker))
  const probing = new Map(q.probes)
  for (const [worker] of people?.retry ?? []) ref(workers, worker)
  for (const [home] of people?.homes ?? []) {
    const site = ref(c.sites, home)
    check(site.state === 'Completed' && defs[site.building.kind].housing > 0, '住宅引用')
  }
  for (const a of s.workers)
    if (s.pending(a)) check(s.pending(a)!.assignee === a.id && pending.has(s.pending(a)!.id), '待派工人')
  for (const p of q.pending) {
    const a = ref(workers, p.worker),
      request = ref(queue, p.id)
    check(
      a.requestId === p.id &&
        p.jobId === a.jobId &&
        p.tick <= s.tick &&
        a.target &&
        !distance(a.cell, request.start) &&
        'col' in request.target &&
        !distance(a.target, request.target) &&
        request.profile === a.profile,
      '工人尋路請求'
    )
    ids.add(p.id)
  }
  for (const [id, p] of q.probes) {
    const t = ref(ships.active, p.shipment),
      request = ref(queue, id)
    check(
      t.probe === id &&
        (p.purpose === 'check' ? t.phase === 'checking' : t.phase === 'pickup') &&
        request.profile === 'carrier' &&
        'col' in request.target &&
        !distance(t.entrance, request.target),
      '運輸預查'
    )
    ids.add(id)
  }
  for (const id of queue.keys()) check(id <= q.queue.serial && ids.has(id), '尋路流水號')
  for (const a of s.workers) {
    const key = index(w, a.cell)
    check(traffic.occupants.get(key) === a && (!people || a.owner===2 || a.id <= people.serial), '工人位置或編號')
    check(
      (a.requestId !== undefined) === (a.state === 'WaitingPath') &&
        (!a.requestId || (moving.has(a.id) && queue.has(a.requestId))),
      '尋路狀態'
    )
    check(a.jobId ? ref(jobs.all, a.jobId).workerId === a.id : !a.target && a.state !== 'Working', '工作指派')
    check(!a.cargo || a.profession === 'porter', '貨物持有人')
    check(
      a.path.length ? a.cursor < a.path.length && !distance(a.path[a.cursor], a.cell) : a.cursor <= 1,
      '移動游標'
    )
    for (let i = 1; i < a.path.length; i++) check(distance(a.path[i - 1], a.path[i]) === 1, '非相鄰路徑')
    if (!a.next) check(!a.passing && !a.progress, '移動進度')
    else {
      const to = index(w, a.next),
        peer = traffic.occupants.get(to)
      check(
        traffic.inbound.get(to) === a && a.path[a.cursor + 1] && !distance(a.path[a.cursor + 1], a.next),
        '移動預約'
      )
      check(
        a.passing
          ? peer?.passing && peer.owner===a.owner && peer.next && !distance(peer.next, a.cell) && peer.progress === a.progress
          : !peer,
        '交錯通行'
      )
    }
  }
  for (const id of pending) check(!ref(jobs.all, id).workerId, '重複派工')
  for (const [key, id] of jobs.spots) {
    const job = ref(jobs.all, id)
    check(job.spot && index(w, job.spot) === key && job.workerId, '工作格')
  }
  for (const j of jobs.all.values()) {
    check(j.id <= jdata.serial && j.created <= s.tick && (!j.assignee || workers.has(j.assignee)), '任務編號')
    if (!j.workerId) check(pending.has(j.id), '未派工作')
    else {
      const a = ref(workers, j.workerId)
      check(
        a.jobId === j.id &&
          j.spot &&
          jobs.spots.get(index(w, j.spot)) === j.id &&
          a.target &&
          !distance(a.target, j.spot),
        '工人與任務引用'
      )
      check(a.owner===j.owner && (!a.duty||j.task.kind==='move') && capable(a, j.task), '職業或負重能力')
      if (j.task.kind === 'craft') {
        const p = ref(l.production.plants, j.task.buildingId)
        check(p.site.operators.has(a.id) && !distance(j.spot,j.task.cell) &&
          j.task.role === (l.modern ? p.recipe.role : 'general') &&
          j.task.tool === (l.modern ? p.recipe.tool || null : null), '配方與到崗人員')
      }
      if ('shipment' in j.task) check(ref(ships.active, j.task.shipment).job === j.id, '運輸工作')
      if ('buildingId' in j.task && !['transfer', 'return'].includes(j.task.kind))
        check(ref(c.sites, j.task.buildingId).jobs.has(j.id), '生產工作')
    }
  }
  for (const t of ships.active.values()) {
    check(
      t.store.building.entrances.some((p) => !distance(t.entrance, p)) &&
        t.worker.profession === 'porter' &&
        (!t.probe || probing.get(t.probe)?.shipment === t.id) &&
        (t.phase !== 'checking' || t.probe) &&
        (t.phase === 'checking' ||
          (t.phase === 'pickup'
            ? t.sourceReserved
            : !t.sourceReserved && t.picked !== undefined && t.picked <= s.tick)) &&
        (!t.job || ref(jobs.all, t.job).workerId === t.worker.id) &&
        t.owner === t.worker.owner &&
        t.owner === t.store.owner,
      '運輸目的地'
    )
  }
  for (const bid of ships.pending.values())
    check(bid.kind === bid.source.kind && bid.owner === bid.source.owner && bid.created <= s.tick, '待派運輸')
  const warehouse = new Set(l.stores.map((p) => p.building))
  for (const b of w.buildings) {
    if(b.owner!==s.owner)continue
    const def = defs[b.kind]
    check(warehouse.has(b) === (!b.stage && !!def.warehouse), '倉儲引用')
    const recipe = recipes[def.production]
    check(l.production.plants.has(b.id) === (!b.stage && recipe?.building === b.kind), '工廠引用')
    for (const p of b.entrances) check(!s.changes.buildingAt(p), '入口占地')
  }
  for (const [id, a] of c.sites) {
    const b = a.building,
      def = defs[b.kind],
      complete = a.state === 'Completed',
      paid = complete || a.state === 'Building'
    const cost = quantities(def.cost)
    check(
      (['Planned', 'Clearing'].includes(a.state) || a.level === def.level) &&
        (paid || a.work === 0) &&
        (a.state !== 'Ready' || materials.every((k) => a.materials.stock[k] === cost[k])),
      '整地或備料進度'
    )
    check(
      complete === !b.stage &&
        a.level <= def.level &&
        a.work <= def.work &&
        complete === (a.work === def.work) &&
        (complete || (a.materials.building === b && a.materials.port === 'site')) &&
        materials.every((k) => a.cost[k] === cost[k] && a.paid[k] === (paid ? cost[k] : 0)),
      '施工進度或材料'
    )
    for (const job of a.jobs) {
      const t = ref(jobs.all, job).task
      check('buildingId' in t && t.buildingId === id, '工地工作')
    }
    for (const worker of a.operators) ref(workers, worker)
    if (complete && people && def.housing) check(ref(l.population!.homes, id).remaining <= def.housing, '住宅名額')
  }
  for (const p of l.ports) {
    check(p.active && p.available >= 0 && sum(p.stock) <= p.capacity, '收發端容量')
    if (p.port === 'site') check(ref(c.sites, p.building.id).materials === p, '工地庫存')
    else if (p.port !== 'warehouse' && p.building.kind!=='barracks')
      check(ref(l.production.plants, p.building.id)[p.port === 'input' ? 'supply' : 'product'] === p, '生產庫存')
  }
  for (const p of l.production.plants.values()) {
    const inputs = entries(p.recipe.inputs).reduce((n,[,quantity])=>n+quantity,0)
    const batches = inputs ? Math.floor(p.recipe.inputCapacity / inputs) : 0
    check(
      (!p.switching || (p.supply.paused && recipes[p.switching]?.building===p.site.building.kind &&
        p.switching!==p.recipe.id && p.site.building.kind==='armoury')) &&
      p.recipe.building === p.site.building.kind &&
        p.supply.port === 'input' &&
        p.product.port === 'output' &&
        p.supply.capacity === p.recipe.inputCapacity &&
        p.product.capacity === p.recipe.outputCapacity &&
        materials.every(k => p.supply.limit[k] === batches * (p.recipe.inputs[k] ?? 0) &&
          p.supply.stock[k] + p.supply.incoming(k) <= p.supply.limit[k]) &&
        p.supply.building === p.site.building &&
        p.product.building === p.site.building &&
        p.progress < p.recipe.work &&
        p.slots <= p.recipe.maxWorkers,
      '配方或庫存不符'
    )
  }
  for (const r of w.resources.values()) if (r.growth) check((s.match?.players??[s]).some(p=>p.logistics!.cultivation?.trees.has(r.id)), '樹木成長資料')
  for (const f of s.changes.fields.values())
    check((s.match?.players??[s]).some(p=>p.logistics!.construction.sites.get(f.farm)?.building.kind === 'farm') && f.since <= s.tick, '農田狀態')
  for (const [key, tree] of l.cultivation?.trees ?? [])
    check(ref(w.resources, key).growth && tree.since <= s.tick, '樹齡')
  for (const [key, id] of l.cultivation?.claims ?? []) {
    const t = ref(jobs.all, id).task
    check('plot' in t && index(w, t.plot) === key, '地塊預約')
  }
  for (const [key, id] of l.harvest.checkpoint().reserved) {
    const t = ref(jobs.all, id).task
    check(t.kind === 'harvest' && index(w, t.node) === key, '採集預約')
  }
  for (const [id, worker] of people?.transferring ?? []) {
    const job = ref(jobs.all, id)
    check(job.workerId === worker && job.task.kind === 'transfer', '轉職任務')
  }
  l.ledger.verify(false)
  l.population?.verify(false)
  ships.audit()
}
