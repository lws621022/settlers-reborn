import { arch, cpus, platform, release, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import { WorldChanges } from '../src/world/changes'
import { generateWorld } from '../src/world/generate'
import { index, neighbors, type Cell } from '../src/world/hex'
import { random } from '../src/core/random'
import { MovementPolicy } from '../src/navigation/policy'
import { Pathfinder } from '../src/navigation/pathfinder'
import { cacheEntries } from '../src/data/navigation.json'

const seed = 240618, profile = 'walker'
const world = generateWorld(seed)
const changes = new WorldChanges(world)
const policy = new MovementPolicy(changes, profile)
const free = world.tiles.filter(t => policy.canStand(t))

// Standability and step limits are symmetric for this profile. Verify reachability
// using a flood fill independent of A* and its precomputed adjacency array.
const component = new Int32Array(world.tiles.length)
let components = 0
for (const start of free) {
  const i = index(world, start)
  if (component[i]) continue
  component[i] = ++components
  const pending = [start]
  while (pending.length) {
    const p = pending.pop()!
    for (const n of neighbors(world, p)) {
      const j = index(world, n)
      if (component[j] || !Number.isFinite(policy.cost(p, n))) continue
      component[j] = components
      pending.push(world.tiles[j])
    }
  }
}

interface Sample { start: Cell; target: Cell; profile: 'walker'; reachable: boolean }
const requests: Sample[] = []
const keys = new Set<number>()
for (let i = 0; requests.length < 1000; i++) {
  const a = Math.floor(random(seed, i, 300) * free.length)
  const b = Math.floor(random(seed, i, 301) * free.length)
  const key = a * free.length + b
  if (a === b || keys.has(key)) continue
  keys.add(key)
  const start = free[a], target = free[b]
  const reachable = component[index(world, start)] === component[index(world, target)]
  requests.push({ start, target, profile, reachable })
}

const round = (v: number) => Number(v.toFixed(4))
const mib = (bytes: number) => round(bytes / 1048576)
function run(count: number, repeat: boolean) {
  const batch = requests.slice(0, count).map((q, i) => repeat && i % 5 === 4 ? requests[i - 1] : q)
  const init = performance.now()
  const finder = new Pathfinder(changes)
  finder.policy(profile)
  const setupMs = performance.now() - init
  let successful = 0, hits = 0, expanded = 0
  const latencies: number[] = []
  const before = process.memoryUsage()
  const begin = performance.now()
  for (const request of batch) {
    const t = performance.now()
    const result = finder.find(request)
    latencies.push(performance.now() - t)
    if (Boolean(result.path) !== request.reachable) throw new Error('Reachability mismatch')
    if (result.path) successful++
    if (result.hit) hits++
    expanded += result.expanded
  }
  const batchMs = performance.now() - begin
  const after = process.memoryUsage()
  if (hits !== (repeat ? count / 5 : 0)) throw new Error('Unexpected cache hits')
  finder.destroy()
  latencies.sort((a, b) => a - b)
  const percentile = (p: number) => round(latencies[Math.ceil(count * p) - 1])
  return {
    workload: repeat ? 'mixed' : 'unique', count, successful, successPct: round(successful * 100 / count),
    hits, hitPct: 100 * hits / count, expanded, expandedPerRequest: round(expanded / count),
    setupMs: round(setupMs), batchMs: round(batchMs),
    latencyMs: { mean: round(latencies.reduce((sum, t) => sum + t, 0) / count),
      p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: percentile(1) },
    heapBeforeMiB: mib(before.heapUsed), heapAfterMiB: mib(after.heapUsed), rssAfterMiB: mib(after.rss),
  }
}

const cpu = cpus()
run(100, false) // Warm up JIT only. Each timed run uses a fresh cache.
const runs = [false, true].flatMap(repeat => [100, 500, 1000].map(n => run(n, repeat)))
console.log(JSON.stringify({
  environment: { platform: platform(), release: release(), arch: arch(), node: process.version,
    cpu: cpu[0]?.model, logicalCpus: cpu.length, ramMiB: mib(totalmem()), renderer: 'none' },
  seed, profile, generatorVersion: world.generatorVersion, width: world.width, height: world.height,
  standable: free.length, components, cacheEntries, warmup: 100, runs,
}, null, 2))
