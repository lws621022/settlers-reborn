/** Binary min-heap. Prefer smaller h, then a stable cell index on equal f. */
export interface Node { id: number; g: number; f: number }

function before(a: Node, b: Node) {
  return a.f < b.f || (a.f === b.f && (a.g > b.g || (a.g === b.g && a.id < b.id)))
}

export class Frontier {
  private nodes: Node[] = []
  get size() { return this.nodes.length }
  clear() { this.nodes.length = 0 }

  push(item: Node) {
    const a = this.nodes
    let i = a.length
    while (i > 0) {
      const parent = (i - 1) >>> 1
      if (!before(item, a[parent])) break
      a[i] = a[parent]
      i = parent
    }
    a[i] = item
  }

  pop() {
    const a = this.nodes, first = a[0], last = a.pop()!
    if (a.length) {
      let i = 0
      while (2 * i + 1 < a.length) {
        let child = 2 * i + 1
        if (child + 1 < a.length && before(a[child + 1], a[child])) child++
        if (!before(a[child], last)) break
        a[i] = a[child]
        i = child
      }
      a[i] = last
    }
    return first
  }
}
