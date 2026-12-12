import { PathQueue, type Pathfinder, type Request, type Result } from '../../navigation/pathfinder'
import type { Worker } from './model'

interface Pending { worker: Worker; tick: number; jobId: number }

/** Timings are observations only. Decisions use the simulation tick and a fixed request budget. */
export class WorkerRoutes {
  private readonly queue: PathQueue
  private readonly pending = new Map<number, Pending>()
  private readonly probes = new Map<number, { tick: number; done: (r: Result) => void }>()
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

  probe(request: Request, tick: number, done: (r: Result) => void) {
    const id = this.queue.enqueue(request)
    this.probes.set(id, { tick, done })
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
        probe.done(result)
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
