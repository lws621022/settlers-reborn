import { index, neighbors } from './hex'
import type { Size } from './hex'

/** Priority flood from the coast. Earlier cells are downstream, even on a filled flat. */
export function drainage(size: Size, relief: Float64Array, protectedLand: Uint8Array, wet: number) {
  const n = relief.length,
    parent = new Int32Array(n).fill(-2),
    level = relief.slice(),
    flow = new Uint32Array(n).fill(1)
  const sea = new Uint8Array(n),
    lake = new Uint8Array(n),
    stream = new Uint8Array(n)
  const width = size.width,
    heap: number[] = [],
    order: number[] = []
  const before = (a: number, b: number) => level[a] < level[b] || (level[a] === level[b] && a < b)
  function push(id: number) {
    let i = heap.length
    while (i > 0) {
      const p = (i - 1) >> 1
      if (!before(id, heap[p])) break
      heap[i] = heap[p]
      i = p
    }
    heap[i] = id
  }
  for (let i = 0; i < n; i++)
    if (i < width || i >= n - width || i % width === 0 || i % width === width - 1) {
      parent[i] = -1
      sea[i] = 1
      push(i)
    }
  while (heap.length) {
    const id = heap[0],
      tail = heap.pop()!
    if (heap.length) {
      let i = 0
      while (i * 2 + 1 < heap.length) {
        let j = i * 2 + 1
        if (j + 1 < heap.length && before(heap[j + 1], heap[j])) j++
        if (!before(heap[j], tail)) break
        heap[i] = heap[j]
        i = j
      }
      heap[i] = tail
    }
    order.push(id)
    for (const cell of neighbors(size, { col: id % width, row: Math.floor(id / width) })) {
      const j = index(size, cell)
      if (parent[j] !== -2 || protectedLand[j]) continue
      parent[j] = id
      if (sea[id] && relief[j] <= 0) sea[j] = 1
      else level[j] = Math.max(0, relief[j], level[id])
      push(j)
    }
  }
  // Adjacent rain catchments merge before marking all downstream channels.
  const threshold = Math.max(12, Math.round(width * (0.66 - 0.004 * wet)))
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i],
      to = parent[id]
    if (to >= 0) flow[to] += flow[id]
    if (sea[id]) continue
    if (level[id] - relief[id] > 0.47 || relief[id] <= 0) lake[id] = 1
    else if (flow[id] >= threshold) stream[id] = 1
  }
  return { parent, level, sea, lake, stream, flow }
}
