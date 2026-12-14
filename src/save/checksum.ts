// Object keys are sorted. Array order, including FIFO and Map insertion order, is significant.
export function canonical(data: unknown): string {
  return JSON.stringify(data, (_, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw Error('存檔含有無效數字')
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const sorted: Record<string, unknown> = Object.create(null)
    for (const key of Object.keys(value).sort()) sorted[key] = value[key]
    return sorted
  })
}

export async function digest(data: unknown) {
  if (!globalThis.crypto?.subtle) throw Error('存檔校驗需要 HTTPS 或 localhost')
  const bytes = new TextEncoder().encode(canonical(data))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
