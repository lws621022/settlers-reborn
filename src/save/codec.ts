import { canonical, digest } from './checksum'
import { migrate } from './migration'
import { fileLimit, schemaVersion, type Draft, type SaveSnapshot } from './schema'
import { validateHeader } from './validation'

export function serialize(save: SaveSnapshot) {
  const json = canonical(save)
  if (new TextEncoder().encode(json).length > fileLimit) throw Error('存檔超過 16 MiB')
  return json
}

export async function seal(draft: Draft): Promise<SaveSnapshot> {
  return { ...draft, checksum: await digest(draft) }
}

export async function decode(text: string): Promise<SaveSnapshot> {
  if (text.length > fileLimit || new TextEncoder().encode(text).length > fileLimit) throw Error('存檔超過 16 MiB')
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    throw Error('無法解析存檔 JSON')
  }
  if (!raw || !Number.isSafeInteger(raw.schemaVersion)) throw Error('未知的存檔格式')
  if (raw.schemaVersion > schemaVersion) throw Error('此存檔來自較新的版本，請更新遊戲')
  const { checksum, ...payload } = raw
  if (typeof checksum !== 'string' || checksum !== (await digest(payload))) throw Error('存檔校驗失敗，請改用備份')
  const draft = migrate(payload, validateHeader)
  return raw.schemaVersion === schemaVersion ? { ...draft, checksum } : seal(draft)
}
