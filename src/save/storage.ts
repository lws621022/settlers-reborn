import type { SaveInfo, SaveSnapshot } from './schema'

export interface Listing extends SaveInfo {
  bytes: number
  checksum: string
}
const meta = 'slots',
  body = 'contents'
// IDB success callbacks run outside the executor of the transaction promise.
function success<T>(req: IDBRequest<T>, fail: (error: Error) => void, run: (value: T) => void) {
  req.onsuccess = () => {
    try {
      run(req.result)
    } catch (error) {
      fail(error as Error)
    }
  }
}
const recent = (a: Listing, b: Listing) => b.modifiedAt - a.modifiedAt || b.id.localeCompare(a.id)

export class SaveStorage {
  constructor(readonly name = 'settlers-reborn') {}

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.name, 1)
      let blocked = false
      req.onupgradeneeded = () => {
        req.result.createObjectStore(meta, { keyPath: 'id' })
        req.result.createObjectStore(body)
      }
      req.onsuccess = () => (blocked ? req.result.close() : resolve(req.result))
      req.onerror = () => reject(req.error)
      req.onblocked = () => {
        blocked = true
        reject(Error('請先關閉其他使用此存檔的分頁'))
      }
    })
  }

  private async transaction<T>(
    mode: IDBTransactionMode,
    run: (tx: IDBTransaction, finish: (result: T) => void, fail: (error: Error) => void) => void
  ) {
    const db = await this.open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction([meta, body], mode)
        let result: T, error: Error | undefined
        tx.oncomplete = () => (error ? reject(error) : resolve(result))
        tx.onabort = () => reject(error ?? tx.error ?? Error('存檔交易已中止'))
        const fail = (e: Error) => {
          error = e
          try {
            tx.abort()
          } catch {
            /* Already aborted. onabort settles the promise. */
          }
        }
        try {
          run(
            tx,
            (value) => {
              result = value
            },
            fail
          )
        } catch (e) {
          fail(e as Error)
        }
      })
    } finally {
      db.close()
    }
  }

  list() {
    return this.transaction<Listing[]>('readonly', (tx, done, fail) => {
      const req = tx.objectStore(meta).getAll()
      success(req, fail, (rows) => done(rows.sort(recent)))
    })
  }

  read(id: string) {
    return this.transaction<string>('readonly', (tx, done, fail) => {
      const req = tx.objectStore(body).get(id)
      success(req, fail, (value) => (typeof value === 'string' ? done(value) : fail(Error('找不到存檔內容'))))
    })
  }

  remove(entry: Listing) {
    return this.transaction<void>('readwrite', (tx, done, fail) => {
      const slots = tx.objectStore(meta),
        req = slots.get(entry.id)
      success(req, fail, (entryOnDisk) => {
        if (entryOnDisk?.checksum !== entry.checksum) return fail(Error('存檔已變更，請重新確認'))
        slots.delete(entry.id)
        tx.objectStore(body).delete(entry.id)
        done()
      })
    })
  }

  /** Call after validating the complete candidate. Read back the staged bytes within this same transaction. */
  write(save: SaveSnapshot, json: string, previous?: Listing) {
    const { state, view, ...header } = save
    const listing: Listing = { ...header, bytes: new TextEncoder().encode(json).length }
    return this.transaction<Listing>('readwrite', (tx, done, fail) => {
      const slots = tx.objectStore(meta),
        files = tx.objectStore(body)
      const req = slots.getAll()
      success(req, fail, (all: Listing[]) => {
        const current = all.find((v) => v.id === save.id)
        if (
          previous
            ? !current ||
              current.slot !== save.slot ||
              current.checksum !== previous.checksum ||
              current.id !== previous.id
            : current
        )
          return fail(Error('存檔已變更，請重新確認'))
        const same = all.filter((v) => v.slot === save.slot).sort(recent)
        if (!current && ((save.slot === 'manual' && same.length >= 20) || (save.slot === 'quick' && same.length)))
          return fail(Error('沒有空的存檔位置，請先選擇要覆蓋的存檔'))
        success(files.put(json, save.id), fail, () => {
          success(files.get(save.id), fail, (staged) => {
            if (staged !== json) return fail(Error('存檔寫入驗證失敗'))
            slots.put(listing)
            if (save.slot === 'auto')
              // Rotation never discards the original bytes of an older format.
              for (const v of same.filter((x) => x.schemaVersion === save.schemaVersion).slice(4)) {
                slots.delete(v.id)
                files.delete(v.id)
              }
            done(listing)
          })
        })
      })
    })
  }
}
