/** Persist only explicitly named data. Decoders must validate before hydrating. */
export function pick<T, K extends keyof T>(obj: T, ...fields: K[]): Pick<T, K> {
  const result = {} as Pick<T, K>
  for (const key of fields) result[key] = obj[key]
  return result
}

export function ref<K, V>(map: ReadonlyMap<K, V>, id: K): V {
  const value = map.get(id)
  if (value === undefined) throw Error('存檔引用不存在的編號 ' + String(id))
  return value
}

export function loadMap<K, V>(map: Map<K, V>, entries: Iterable<readonly [K, V]>) {
  map.clear()
  for (const [key, v] of entries) {
    if (map.has(key)) throw Error('存檔包含重複編號 ' + String(key))
    map.set(key, v)
  }
  return map
}
