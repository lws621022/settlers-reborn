import { pick, ref, loadMap } from '../../core/records'
import type { MovementPolicy, Destination } from '../../navigation/policy'
import { distance, inBounds, index, type Cell } from '../../world/hex'
import type { Profession, Worker } from './model'
import type { Material } from '../../world/model'
import { toolFor } from '../economy/recipes'
import rules from '../../data/logistics.json'

export type Task = { kind: 'survey'; cell: Cell; order: number }
  | { kind: 'move' | 'patrol'; cell: Cell }
  | { kind: 'return'; buildingId: number }
  | { kind: 'tree' | 'stone'; cell: Cell }
  | { kind: 'harvest'; cell: Cell; material: Material; node: Cell; baseId?: number }
  | { kind: 'grade' | 'build'; cell: Cell; buildingId: number }
  | { kind: 'craft'; cell: Cell; buildingId: number; role: Profession; tool: Material | null }
  | { kind: 'transfer'; cell: Cell; buildingId: number; role: Profession }
  | { kind: 'plant' | 'prepare' | 'sow' | 'reap'; cell: Cell; buildingId: number; plot: Cell }
  | { kind: 'pickup' | 'deliver' | 'approach'; cell: Cell; shipment: number }

export function capable(w: Worker, task: Task) {
  if (task.kind === 'approach') return w.profession === 'porter'
  if (w.cargo) return w.profession === 'porter' && task.kind === 'deliver'
  if (task.kind === 'survey') return w.profession === 'geologist'
  if (task.kind === 'grade' || task.kind === 'build') return w.profession === 'builder'
  if (task.kind === 'craft') return w.profession === task.role && w.tool === task.tool
  if (task.kind === 'plant') return w.profession === 'planter' && w.tool === 'shovel'
  if (['prepare','sow','reap'].includes(task.kind)) return w.profession === 'farmer' && w.tool === 'sickle'
  if (task.kind === 'harvest') return rules.materials[task.material].profession === w.profession
  if (task.kind === 'pickup') return w.profession === 'porter'
  return task.kind !== 'deliver'
}

export interface Job {
  id: number
  owner: number
  priority: number
  task: Task
  created: number
  workerId?: number
  assignee?: number
  spot?: Cell
  retries: number
  ready: number
}

export class JobManager {
  private serial = 0
  private readonly pending = new Set<Job>()
  readonly all = new Map<number, Job>()
  readonly spots = new Map<number, number>()
  completed = 0
  failed = 0
  cancelled = 0

  requireTools = false

  constructor(readonly policy: MovementPolicy,private owner=1) {}

  checkpoint() {
    return { serial:this.serial, ...pick(this,'completed','cancelled','failed'),
      jobs:[...this.all.values()], pending:[...this.pending].map(j=>j.id), spots:[...this.spots] }
  }

  resume(data:ReturnType<JobManager['checkpoint']>) {
    const {jobs,pending,spots,...state}=data
    Object.assign(this,state)
    loadMap(this.all,jobs.map(j=>[j.id,j] as const))
    for(const id of pending) this.pending.add(ref(this.all,id))
    loadMap(this.spots,spots)
  }

  add(task: Task, tick: number, priority = 0, owner = this.owner) {
    const job: Job = { id: ++this.serial, task: structuredClone(task), created: tick, priority,
      owner, retries: 0, ready: tick }
    this.pending.add(job)
    this.all.set(job.id, job)
    return job
  }

  exists(task: Task) {
    const { world } = this.policy.changes
    if (task.kind === 'return') return world.buildings.some(b => b.owner===this.owner&&b.id === task.buildingId)
    if (!inBounds(world, task.cell)) return false
    if ('buildingId' in task) return world.buildings.some(b => b.owner===this.owner&&b.id === task.buildingId)
    if (task.kind === 'harvest') return world.resources.get(index(world, task.node))?.kind === rules.materials[task.material].source
    if (task.kind === 'tree' || task.kind === 'stone') {
      return world.resources.get(index(world, task.cell))?.kind === task.kind
    }
    return true
  }

  private destinations(task: Task) {
    const goal: Destination = task.kind === 'return' ? { buildingId: task.buildingId }
      : task.kind === 'tree' || task.kind === 'stone' ? { resource: task.cell } : task.cell
    return this.policy.goals(goal)
  }

  claim(job: Job, w: Worker, tick: number) {
    if (w.duty && (job.assignee!==w.id || job.task.kind!=='move'))return false
    if (this.requireTools && w.tool !== toolFor(w.profession)) return false
    if (w.state !== 'SeekingJob' || w.jobId || w.owner !== job.owner || !this.pending.has(job)
      || job.ready > tick || !capable(w, job.task) || !this.exists(job.task)) return false
    const { world } = this.policy.changes
    const spot = this.destinations(job.task)
      .filter(p => !this.spots.has(index(world, p)))
      .sort((a, b) => distance(w.cell, a) - distance(w.cell, b))[0]
    if (!spot) return false
    this.pending.delete(job)
    this.spots.set(index(world, spot), job.id)
    job.spot = w.target = spot
    job.workerId = w.id
    w.jobId = job.id
    w.lastJob = tick
    return true
  }

  alternative(job: Job, w: Worker) {
    if (!job.spot) return
    const { world } = this.policy.changes
    const options = this.destinations(job.task).filter(p => !this.spots.has(index(world, p)))
    if (!options.length) return
    this.spots.delete(index(world, job.spot))
    job.spot = w.target = options[(job.retries - 1) % options.length]
    this.spots.set(index(world, job.spot), job.id)
  }

  dispatch(workers: Worker[], tick: number) {
    if (!this.pending.size) return
    const available = workers.filter(w => w.state === 'SeekingJob' && !w.jobId)
    const score = (j: Job) => j.priority + Math.floor((tick - j.created) / 100)
    const queue = [...this.pending].sort((a, b) => score(b) - score(a) || a.id - b.id)
    for (const job of queue) {
      if (!this.exists(job.task)) { this.close(job, 'cancelled'); continue }
      if (job.ready > tick) continue
      const goals = this.destinations(job.task)
      if (!goals.length) { this.close(job, 'failed'); continue }
      if (!available.length || goals.every(p => this.spots.has(index(this.policy.changes.world, p)))) continue
      // Oldest service time takes precedence. Distance and stable ID break ties.
      let best = -1, nearest = Infinity
      for (let i = 0; i < available.length; i++) {
        const w = available[i]
        if ((w.duty&&!job.assignee) || w.owner !== job.owner || !capable(w, job.task) || (job.assignee && w.id !== job.assignee)) continue
        const d = distance(w.cell, goals[0])
        if (best < 0 || w.lastJob < available[best].lastJob || (w.lastJob === available[best].lastJob && d < nearest)) {
          best = i
          nearest = d
        }
      }
      if (best >= 0 && this.claim(job, available[best], tick)) available.splice(best, 1)
    }
  }

  close(job: Job, reason: 'completed' | 'cancelled' | 'failed') {
    if (!this.all.delete(job.id)) return
    this.pending.delete(job)
    if (job.spot) this.spots.delete(index(this.policy.changes.world, job.spot))
    this[reason]++
  }

  clear() {
    this.pending.clear()
    this.all.clear()
    this.spots.clear()
  }
}
