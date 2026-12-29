const DB_NAME = 'picidae'
const DB_VERSION = 1
const STORE = 'kv'
const STATE_KEY = 'learner-state'
const FALLBACK_KEY = 'picidae-state-fallback'

interface Envelope {
  savedAt: number
  value: unknown
}

let dbPromise: Promise<IDBDatabase> | null = null

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
      req.onsuccess = () => {
        const db = req.result
        // A closed or upgraded connection must not be reused.
        db.onclose = () => {
          dbPromise = null
        }
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        resolve(db)
      }
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
    }).catch((e) => {
      dbPromise = null
      throw e
    })
  }
  return dbPromise
}

function isEnvelope(v: unknown): v is Envelope {
  return typeof v === 'object' && v !== null && 'savedAt' in v && 'value' in v && typeof (v as Envelope).savedAt === 'number'
}

/** Pre-envelope data (version 0.1) was stored directly; treat it as the oldest possible save. */
function unwrap(v: unknown): Envelope | null {
  if (v === undefined || v === null) return null
  return isEnvelope(v) ? v : { savedAt: 0, value: v }
}

function readFallback(): Envelope | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(FALLBACK_KEY) : null
    return raw ? unwrap(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

async function readIdb(): Promise<Envelope | null> {
  const db = await openDb()
  const raw = await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(STATE_KEY)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return unwrap(raw)
}

/** Loads the most recently saved copy (IndexedDB or the localStorage fallback). */
export async function loadRawState(): Promise<unknown> {
  const fallback = readFallback()
  if (!hasIndexedDb()) return fallback?.value
  let idb: Envelope | null = null
  try {
    idb = await readIdb()
  } catch {
    return fallback?.value
  }
  if (fallback && (!idb || fallback.savedAt > idb.savedAt)) return fallback.value
  return idb?.value
}

export async function saveRawState(value: unknown): Promise<void> {
  const env: Envelope = { savedAt: Date.now(), value }
  if (!hasIndexedDb()) {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(env))
    return
  }
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(env, STATE_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(FALLBACK_KEY)
    } catch {
      /* the fallback copy is optional */
    }
  } catch (e) {
    dbPromise = null
    // Last-resort copy so data is not lost when IndexedDB fails (private mode, quota error).
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(env))
    } catch {
      throw e
    }
  }
}

export async function clearStoredState(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(FALLBACK_KEY)
  } catch {
    /* ignore */
  }
  if (!hasIndexedDb()) return
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(STATE_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* nothing else to clear */
  }
}
