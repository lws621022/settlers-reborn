import { schemaVersion } from './schema'

export type Versioned = { schemaVersion: number }
export type Migration = (source: Versioned) => Versioned
export const migrations: ReadonlyMap<number, Migration> = new Map()

/** Inputs have already passed the checksum check. Never upgrade a slot in place. */
export function migrate<T>(
  original: Versioned,
  validate: (value: unknown) => T,
  steps = migrations,
  target = schemaVersion
): T {
  if (!Number.isSafeInteger(original.schemaVersion) || original.schemaVersion < 1) throw Error('未知的存檔格式')
  if (original.schemaVersion > target) throw Error('此存檔來自較新的版本，請更新遊戲')
  let data = original.schemaVersion === target ? original : structuredClone(original)
  while (data.schemaVersion < target) {
    const v = data.schemaVersion
    const step = steps.get(v)
    if (!step) throw Error('不支援此舊版存檔')
    data = step(data)
    if (data.schemaVersion !== v + 1) throw Error('存檔版本遷移失敗')
  }
  return validate(data)
}
