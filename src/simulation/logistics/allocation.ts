import cfg from '../../data/industry.json'
import type { Material } from '../../world/model'
import type { Warehouse } from './inventory'
import { quantities } from './inventory'

export type PolicyOrder = { kind: Material; port: number; value: number }
export function defaultPolicy(enabled: boolean) {
  return {
    enabled,
    reserve: quantities(cfg.reserve),
    drain: cfg.drain,
    orders: [] as PolicyOrder[],
    shares: [] as { port: number; kind: Material; weight: number; sent: number }[],
  }
}

/** Dispatch accounting uses confirmed receipts plus outstanding orders, never a second physical balance. */
export class Allocation {
  state = defaultPolicy(false)
  constructor(private ports: Warehouse[]) {}
  request(kind: Material, port: number, value: number) {
    if (Number.isSafeInteger(value) && value >= 0 && value <= 99)
      this.state.orders.push({ kind, port, value })
  }
  update() {
    for (const { kind, port, value } of this.state.orders) {
      this.state.enabled = true
      if (port === 0) this.state.reserve[kind] = Math.max(kind === 'iron' ? 1 : 0, value)
      else if (port === -1) this.state.drain = Math.min(9, value)
      else if (this.ports.some((p) => p.id === port && p.port === 'input')) {
        this.share(port, kind).weight = Math.min(9, Math.max(1, value))
      }
    }
    this.state.orders.length = 0
  }
  share(port: number, kind: Material) {
    const old = this.state.shares.find((a) => a.kind === kind && a.port === port)
    if (old) return old
    const row = { port, kind, weight: 1, sent: 0 }
    this.state.shares.push(row)
    return row
  }
  value(p: Warehouse, k: Material) {
    const v = this.state.shares.find((a) => a.kind === k && a.port === p.id)
    return { weight: v?.weight ?? 1, sent: v?.sent ?? 0 }
  }
  compare(a: Warehouse, b: Warehouse, k: Material) {
    if (!this.state.enabled || a.port !== 'input' || b.port !== 'input') return 0
    const x = this.value(a, k),
      y = this.value(b, k)
    return (x.sent + a.incoming(k)) * y.weight - (y.sent + b.incoming(k)) * x.weight
  }
  allowed(to: Warehouse, k: Material) {
    const min = this.state.reserve[k]
    if (!this.state.enabled || !min || to.port !== 'input' || (k === 'iron' && to.building.kind === 'smithy'))
      return true
    let available = 0
    for (const p of this.ports)
      if (p.active && p.owner === to.owner && (p.port === 'warehouse' || p.port === 'output'))
        available += p.free(k)
    return available > min
  }
  bonus(source: Warehouse) {
    return this.state.enabled && source.port === 'output'
      ? this.state.drain * (source.available === 0 ? 1 : 0.35)
      : 0
  }
}
