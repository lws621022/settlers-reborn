import skirmishRules from '../../data/skirmish.json'
import { pick, ref } from '../../core/records'
import defaults from '../../data/workers.json'
import { random } from '../../core/random'
import { affectsRoutes, Pathfinder } from '../../navigation/pathfinder'
import { type Cell, distance, index, neighbor, neighbors } from '../../world/hex'
import type { WorldChanges } from '../../world/changes'
import type { World } from '../../world/model'
import type { SimulationSystem } from '../systems'
import { JobManager, type Job, type Task } from './jobs'
import { WorkerRoutes } from './routing'
import { spawn, type Settings, Worker } from './model'
import { facing, Traffic } from './traffic'
import type { Logistics } from '../logistics/system'

export class WorkerSystem implements SimulationSystem {
  readonly name = 'workers'
  readonly workers: Worker[]
  readonly finder: Pathfinder
  readonly jobs: JobManager
  readonly traffic: Traffic
  readonly routes: WorkerRoutes
  readonly config: Settings
  private readonly byId = new Map<number, Worker>()
  private readonly stop: () => void
  private dirty = false
  private readonly removed = new Set<number>()
  private readonly orders = new Map<Worker, Task | null>()
  private readonly waiting = new Map<Worker, Job>()
  tick = 0
  arrived = 0
  blocked = 0
  shippingRetries = 0
  // Interval diagnostics only. These counters never participate in dispatch.
  readonly retriesByCause={gate:0,spot:0,collision:0,invalid:0,unreachable:0,capacity:0,other:0}
  doorLimit=skirmishRules.doors
  coordinated=false
  recoveries = 0
  recovered = 0
  autonomous = true
  get hall(){return this.changes.world.buildings.find(b=>b.kind==='hall'&&b.owner===this.owner)!}
  match?: import('../skirmish/match').Match
  military?: import('../military/system').MilitarySystem
  frontier?: import('../territory/system').TerritorySystem
  logistics?: Logistics
  lastMs = 0
  onSample?: () => void

  constructor(readonly changes: WorldChanges, options: Partial<Settings> = {}, initial?: Worker[],
    private readonly now = () => performance.now(), spread=false, readonly owner=1, shared?:WorkerSystem) {
    this.config = { ...defaults, ...options }
    this.finder = shared?.finder ?? new Pathfinder(changes)
    const policy = this.finder.policy()
    this.workers = initial ?? spawn(policy, this.config,spread,owner)
    for (const w of this.workers) this.byId.set(w.id, w)
    this.jobs = new JobManager(policy,owner)
    this.traffic = new Traffic(this.finder, this.config, this.workers, shared?.traffic)
    this.routes = new WorkerRoutes(this.finder, now)
    this.stop = changes.subscribe(({ kind }) => {
      if (!affectsRoutes(kind)) return
      this.dirty = true
      if (kind === 'resource' || kind === 'building') {
        for (const j of this.jobs.all.values()) if (!this.jobs.exists(j.task)) this.removed.add(j.id)
      }
    })
  }

  checkpoint() {
    return { config:this.config, dirty:this.dirty, removed:[...this.removed],
      ...pick(this,'tick','arrived','blocked','shippingRetries','recoveries','recovered','autonomous'),
      workers:this.workers.map(w=>pick(w,'id','owner','home','speed','state','profession','tool','cargo',
        'jobId','requestId','target','path','cursor','direction','progress','next','passing','previous',
        'wait','stuck','delay','lastJob','trips','detours','walk','cell')),
      jobs:this.jobs.checkpoint(), routes:this.routes.checkpoint(),
      traffic:pick(this.traffic,'passes','yields'),
      orders:[...this.orders].map(([w,task])=>({worker:w.id,task})),
      waiting:[...this.waiting].map(([w,j])=>({worker:w.id,job:j.id})) }
  }

  resume(data:ReturnType<WorkerSystem['checkpoint']>) {
    const {config,workers,jobs,routes,traffic,orders,waiting,removed,...state}=data
    Object.assign(this,state)
    Object.assign(this.traffic,traffic)
    for(const w of this.workers) if(w.next) this.traffic.inbound.set(index(this.changes.world,w.next),w)
    this.jobs.resume(jobs)
    this.routes.resume(routes,this.byId)
    for(const {worker,task} of orders) this.orders.set(ref(this.byId,worker),task)
    for(const {worker,job} of waiting) this.waiting.set(ref(this.byId,worker),ref(this.jobs.all,job))
    for(const id of removed) this.removed.add(id)
  }

  admit(id: number, owner: number, cell: Cell) {
    const key = index(this.changes.world, cell)
    if (owner!==this.owner || this.residents>=this.config.maxCount || !this.jobs.policy.canStand(cell) || this.byId.has(id) || !this.traffic.free(cell)
      || this.frontier?.clearance.held.has(key) || this.jobs.spots.has(key) || this.changes.world.tiles[key].owner !== owner) return false
    const w = new Worker(id, owner, cell, this.config.speed)
    this.workers.push(w)
    this.byId.set(id, w)
    this.traffic.occupants.set(key, w)
    return true
  }

  person(id:number){return this.byId.get(id)}
  get residents(){return this.workers.length-(this.military?.enemyCount??0)}

  opponent(id:number,cell:Cell){
    if(this.match)throw Error('遭遇戰不可部署預設敵軍')
    if(this.byId.has(id)||!this.traffic.free(cell)||!this.jobs.policy.canStand(cell))throw Error('敵軍部署位置無效')
    const w=new Worker(id,2,cell,this.config.speed)
    this.byId.set(id,w)
    this.workers.push(w)
    this.traffic.occupants.set(index(this.changes.world,cell),w)
    return w
  }
  releaseMarch(w:Worker){
    if(this.person(w.id)!==w)return
    this.orders.delete(w)
    const queued=this.waiting.get(w)
    if(queued)this.cancel(queued.id)
    this.waiting.delete(w)
    if(w.jobId)this.cancel(w.jobId)
    this.reset(w)
    w.state='Idle'
    w.delay=0
  }
  casualty(w:Worker){
    if(!w.weapon||this.byId.get(w.id)!==w)throw Error('無效的陣亡身分')
    this.releaseMarch(w)
    this.byId.delete(w.id)
    this.traffic.occupants.delete(index(this.changes.world,w.cell))
    this.workers.splice(this.workers.indexOf(w),1)
    if(w.owner===this.owner){
      const l=this.logistics!
      l.ledger.consumed[w.weapon]++
      l.population!.lost(w.id)
      l.ledger.verify()
    }
  }

  get active() { return this.jobs.spots.size }

  /** Player input is consumed only at a tick boundary, including while paused. */
  order(w: Worker, task: Task | null) {
    if (this.match&&task&&'buildingId' in task&&!this.jobs.exists(task))return
    if (this.byId.get(w.id) === w) this.orders.set(w, structuredClone(task))
  }

  hasOrder(w: Worker) { return this.orders.has(w) }
  pending(w: Worker) { return this.waiting.get(w) }

  private issueOrders() {
    for (const [w, task] of this.orders) {
      const transport = this.logistics?.shipping.get(w)
      if (transport) this.logistics!.shipping.cancel(transport.id)
      const old = this.waiting.get(w)
      if (old) this.cancel(old.id)
      this.waiting.delete(w)
      if (w.jobId) this.cancel(w.jobId)
      if (!task || w.cargo) continue
      const job = this.jobs.add(task, this.tick, 10, w.owner)
      job.assignee = w.id
      this.waiting.set(w, job)
      if (!w.next && this.jobs.policy.canStand(w.cell)) w.state = 'SeekingJob'
    }
    this.orders.clear()
  }

  private reset(w: Worker) {
    this.routes.cancel(w)
    this.traffic.abort(w)
    w.path = []
    w.cursor = w.wait = 0
  }

  private end(job: Job, reason: 'completed' | 'failed' | 'cancelled') {
    const w = job.workerId && this.byId.get(job.workerId)
    if (w) {
      this.reset(w)
      w.state = 'Idle'
      w.delay = job.task.kind === 'approach' ? 1 : this.config.idleTicks
      w.jobId = w.target = undefined
    }
    this.frontier?.exploration.release(job,reason==='completed')
    this.jobs.close(job, reason)
    this.logistics?.release(job, reason)
  }

  cancel(id: number) {
    const job = this.jobs.all.get(id)
    if (job) this.end(job, 'cancelled')
  }

  private recover(w: Worker, unreachable = false) {
    this.reset(w)
    const job = w.jobId && this.jobs.all.get(w.jobId)
    w.stuck++
    this.recoveries++
    if (job && ++job.retries > this.config.maxRetries) {
      this.end(job, 'failed')
      return
    }
    if (job && 'shipment' in job.task) {
      this.shippingRetries++
      const t=this.logistics?.shipping.get(w)
      const cause=!t?'other':!t.store.active?'invalid':!t.store.receipts.has(t.id)?'capacity':unreachable?'unreachable':
        this.logistics!.entrance(job.task.cell)?'gate':!this.traffic.free(job.task.cell)?'spot':'collision'
      this.retriesByCause[cause]++
    }
    if (job && unreachable) this.jobs.alternative(job, w)
    w.state = 'Recovering'
    w.delay = this.config.retryTicks + (w.id % 4) + (this.coordinated && job && 'shipment' in job.task ? 5*job.retries+w.id%9 : 0)
  }

  private validate() {
    for (const id of this.removed) this.cancel(id)
    this.removed.clear()
    for (const w of this.workers) {
      const policy = this.finder.policy(w.profile)
      if (!policy.canStand(w.cell)) {
        // An editor may place an obstacle directly on a unit. Only evacuate to an open neighbour.
        this.traffic.displace(w)
        this.recover(w)
      } else if (w.target && !policy.canStand(w.target)) {
        this.cancel(w.jobId!)
      } else if (w.next && !Number.isFinite(policy.cost(w.cell, w.next))) {
        this.recover(w)
      }
    }
    this.dirty = false
  }

  /** Local, seed-stable walks around each spawn anchor keep large populations distributed. */
  private patrol(w: Worker) {
    const { world } = this.changes
    const policy = this.jobs.policy
    let p = w.cell
    const legs = 4 + (w.id + w.trips) % 5
    const heading = Math.floor(random(world.seed, w.id, ++w.trips) * 6)
    for (let i = 0; i < legs; i++) {
      const dir = (heading + Math.floor(random(w.id, w.trips, i) * 3) + 5) % 6
      const step = [0, 1, 5, 2, 4, 3].map(d => neighbor(p, (dir + d) % 6)).find(q =>
        distance(q, w.home) <= Math.max(this.config.patrolRadius, distance(p, w.home) - 1)
          && Number.isFinite(policy.cost(p, q)))
      if (!step) break
      p = step
    }
    const free = (q: typeof p) => distance(w.cell, q) > 0 && !this.jobs.spots.has(index(world, q))
      && !this.logistics?.entrance(q)
    if (!free(p)) {
      const alt = neighbors(world, w.cell).find(q => free(q) && Number.isFinite(policy.cost(w.cell, q)))
      if (!alt) return
      p = alt
    }
    const job = this.jobs.add({ kind: 'patrol', cell: p }, this.tick, -1, w.owner)
    if (!this.jobs.claim(job, w, this.tick)) this.jobs.close(job, 'cancelled')
  }

  private arrive(w: Worker, job: Job) {
    w.state = 'Working'
    w.delay = this.config.workTicks
    w.wait = 0
    w.path = []
    w.cursor = 0
    const task: Task = job.task
    if (task.kind === 'tree' || task.kind === 'stone') w.direction = facing(w.cell, task.cell)
    this.logistics?.arrive(w, job)
    if(w.duty) w.delay=1
    this.arrived++
    if (job.retries) this.recovered++
  }

  private prepare(w: Worker) {
    w.snapshot()
    if (w.state === 'Idle' && --w.delay <= 0) w.state = 'SeekingJob'
    else if (w.state === 'Working' && --w.delay <= 0) {
      const job = this.jobs.all.get(w.jobId!)!
      const result = this.logistics?.finish(w, job) ?? true
      if (result === 'again') w.delay = 1
      else if (result === 'wait') w.delay = this.config.retryTicks
      else this.end(job, result ? 'completed' : 'failed')
    }
    else if (w.state === 'Recovering' && --w.delay <= 0) {
      if (!this.finder.policy(w.profile).canStand(w.cell) && !this.traffic.displace(w)) {
        if (w.jobId) this.cancel(w.jobId)
        w.state = 'Recovering'
        w.delay = this.config.retryTicks
      } else if (w.jobId) this.routes.submit(w, this.tick)
      else w.state = 'SeekingJob'
    } else if (w.state === 'WaitingPath') w.wait++
  }

  update(_world: World, tick: number, seconds: number) {
    const start = this.now()
    this.tick = tick
    this.frontier?.exploration.update()
    this.logistics?.validate()
    if (this.dirty) this.validate()
    this.military?.before()
    this.issueOrders()
    for (const w of this.workers) this.prepare(w)
    this.jobs.dispatch(this.workers, tick)
    for (const [w, j] of this.waiting) if (j.workerId || !this.jobs.all.has(j.id)) this.waiting.delete(w)
    this.frontier?.clearance.dispatch()
    this.logistics?.dispatch()
    for (const w of this.workers) {
      if (w.state !== 'SeekingJob') continue
      if (this.waiting.has(w)) continue
      if (!w.jobId && this.autonomous && !w.duty && !this.logistics?.hold(w)) this.patrol(w)
      if (w.jobId) this.routes.submit(w, tick)
    }
    this.routes.process(tick, this.config.pathBudget, w => this.recover(w, true))
    const intents: Worker[] = []
    for (const w of this.workers) {
      if (w.next || (w.state !== 'Moving' && w.state !== 'Returning' && w.state !== 'Blocked')) continue
      if (w.cursor + 1 < w.path.length) intents.push(w)
      else if (w.jobId) this.arrive(w, this.jobs.all.get(w.jobId)!)
      else { w.state = 'Idle'; w.path = [] }
    }
    const priority = (w: Worker) => this.jobs.all.get(w.jobId!)?.priority ?? 0
    intents.sort((a, b) => b.wait - a.wait || priority(b) - priority(a) || a.id - b.id)
    for (const w of intents) {
      if (w.next) continue
      const action = this.traffic.request(w)
      if (action === 'invalid') this.recover(w)
      else if (action === 'waiting') {
        if (w.state !== 'Blocked') this.blocked++
        w.state = 'Blocked'
        const job=w.jobId&&this.jobs.all.get(w.jobId)
        const freight=this.coordinated&&job&&'shipment' in job.task
        if (++w.wait >= this.config.blockedTicks+(freight?30:0)) this.recover(w)
      }
    }
    for (const w of this.workers) {
      if (!w.next) continue
      w.state = this.jobs.all.get(w.jobId!)?.task.kind === 'return' ? 'Returning' : 'Moving'
      this.traffic.advance(w, seconds)
    }
    if(!this.match)this.military?.after()
    if(!this.match)this.frontier?.grow()
    this.lastMs = this.now() - start
    this.onSample?.()
  }

  destroy() {
    this.stop()
    this.logistics?.destroy()
    this.onSample = undefined
    for (const w of this.workers) {
      this.reset(w)
      w.jobId = w.target = undefined
    }
    this.jobs.clear()
    this.orders.clear()
    this.waiting.clear()
    this.byId.clear()
    this.removed.clear()
    this.traffic.occupants.clear()
    this.workers.length = 0
    if(this.owner===1){
      this.match?.dispose()
      this.finder.destroy()
    }
  }
}
