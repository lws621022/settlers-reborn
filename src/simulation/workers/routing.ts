import { pick, ref } from '../../core/records'
import { PathQueue, type Pathfinder, type Request, type Result } from '../../navigation/pathfinder'
import type { Worker } from './model'

export interface Probe { shipment:number; purpose:'check'|'recheck' }
interface Pending { worker: Worker; tick: number; jobId: number }

/** Timings are observations only. Decisions use the simulation tick and a fixed request budget. */
export class WorkerRoutes {
  private readonly queue: PathQueue
  private readonly pending = new Map<number, Pending>()
  private readonly probes = new Map<number, Probe & {tick:number}>()
  requested = 0
  cancelled = 0
  processed = 0
  totalWait = 0
  peak = 0
  lastMs = 0
  totalMs = 0
  lastCount = 0
  lastWaits: number[] = []

  constructor(private readonly finder: Pathfinder, private readonly now: () => number) {
    this.queue = new PathQueue(finder)
  }

  onProbe?: (probe:Probe, result:Result)=>void

  checkpoint() {
    return { ...pick(this,'requested','cancelled','processed','totalWait','peak'),
      queue:this.queue.checkpoint(), probes:[...this.probes],
      pending:[...this.pending].map(([id,{worker,tick,jobId}])=>({id,worker:worker.id,tick,jobId})) }
  }

  resume(data: ReturnType<WorkerRoutes['checkpoint']>, workers:Map<number,Worker>) {
    const {queue,probes,pending,...counters}=data
    Object.assign(this,counters)
    this.queue.resume(queue)
    for(const [id,p] of probes) this.probes.set(id,p)
    for(const {id,worker,tick,jobId} of pending) this.pending.set(id,{worker:ref(workers,worker),tick,jobId})
  }

  get size() { return this.queue.size }

  submit(w: Worker, tick: number) {
    if (!w.target || !w.jobId || w.requestId) throw new Error('Invalid route request')
    w.requestId = this.queue.enqueue({ start: w.cell, target: w.target, profile: w.profile })
    this.pending.set(w.requestId, { worker: w, tick, jobId: w.jobId })
    w.state = 'WaitingPath'
    w.wait = 0
    this.requested++
    this.peak = Math.max(this.size, this.peak)
  }

  probe(request: Request, tick: number, probe: Probe) {
    const id = this.queue.enqueue(request)
    this.probes.set(id, { tick, ...probe })
    this.requested++
    this.peak = Math.max(this.size, this.peak)
    return id
  }

  cancelProbe(id: number) {
    if (this.probes.delete(id) && this.queue.cancel(id)) this.cancelled++
  }

  cancel(w: Worker) {
    if (!w.requestId) return
    if (this.queue.cancel(w.requestId)) this.cancelled++
    this.pending.delete(w.requestId)
    w.requestId = undefined
  }

  process(tick: number, budget: number, retry: (w: Worker) => void) {
    const start = this.now()
    const results = this.queue.process(budget)
    this.lastMs = this.now() - start
    this.lastCount = results.size
    this.totalMs += this.lastMs
    this.lastWaits.length = 0
    for (const [id, result] of results) {
      const probe = this.probes.get(id)
      if (probe) {
        this.probes.delete(id)
        this.processed++
        this.totalWait += tick - probe.tick
        this.lastWaits.push(tick - probe.tick)
        this.onProbe?.(probe, result)
        continue
      }
      const request = this.pending.get(id)
      if (!request) continue
      this.pending.delete(id)
      const w = request.worker
      this.lastWaits.push(tick - request.tick)
      this.totalWait += tick - request.tick
      this.processed++
      if (w.requestId !== id || w.jobId !== request.jobId || w.state !== 'WaitingPath') continue
      w.requestId = undefined
      if (!result.path || result.revision !== this.finder.changes.revision) {
        retry(w)
        continue
      }
      w.path = result.path.cells
      w.detours = w.wait = w.cursor = 0
      w.state = 'Moving'
    }
  }
}
