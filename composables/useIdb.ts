/**
 * IndexedDB persistence for host-only secret material and the decrypted
 * message cache. CryptoKey objects (including non-extractable ones) are stored
 * directly via the structured-clone algorithm — so private keys persist across
 * reloads yet can never be exported to raw bytes by injected script.
 *
 * Object stores:
 *   - rooms    : one record per room this browser hosts (master keypair, meta)
 *   - epochs   : per-hour ECDH private keys, keyed `${room_hash}:${epoch_id}`
 *   - messages : cached decrypted plaintext, keyed `${room_hash}:${id}`
 */

const DB_NAME = 'sma-alt'
const DB_VERSION = 1

export interface HostRoomRecord {
  room_hash: string
  publicKeyB64: string
  masterPrivateKey: CryptoKey
  created_at: string
  expires_at: string
}

export interface EpochRecord {
  key: string // `${room_hash}:${epoch_id}`
  room_hash: string
  epoch_id: string
  privateKey: CryptoKey
}

export interface CachedMessage {
  key: string // `${room_hash}:${id}`
  room_hash: string
  id: number
  alias: string
  text: string
  ts: number
  ephemeral_pubkey: string
  epoch_id: string
}

let _dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (_dbPromise) return _dbPromise
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('rooms')) {
        db.createObjectStore('rooms', { keyPath: 'room_hash' })
      }
      if (!db.objectStoreNames.contains('epochs')) {
        const s = db.createObjectStore('epochs', { keyPath: 'key' })
        s.createIndex('room_hash', 'room_hash', { unique: false })
      }
      if (!db.objectStoreNames.contains('messages')) {
        const s = db.createObjectStore('messages', { keyPath: 'key' })
        s.createIndex('room_hash', 'room_hash', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return _dbPromise
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode)
        const req = fn(t.objectStore(store))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
  )
}

function getAllByIndex<T>(store: string, indexName: string, value: string): Promise<T[]> {
  return openDb().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const t = db.transaction(store, 'readonly')
        const req = t.objectStore(store).index(indexName).getAll(value)
        req.onsuccess = () => resolve(req.result as T[])
        req.onerror = () => reject(req.error)
      })
  )
}

// --- rooms -----------------------------------------------------------------
export const idbPutRoom = (r: HostRoomRecord) =>
  tx('rooms', 'readwrite', (s) => s.put(r))

export const idbGetRoom = (roomHash: string) =>
  tx<HostRoomRecord | undefined>('rooms', 'readonly', (s) => s.get(roomHash))

export const idbDeleteRoom = (roomHash: string) =>
  tx('rooms', 'readwrite', (s) => s.delete(roomHash))

export const idbListRooms = () =>
  tx<HostRoomRecord[]>('rooms', 'readonly', (s) => s.getAll())

// --- epochs ----------------------------------------------------------------
export const idbPutEpoch = (e: EpochRecord) =>
  tx('epochs', 'readwrite', (s) => s.put(e))

export const idbGetEpoch = (roomHash: string, epochId: string) =>
  tx<EpochRecord | undefined>('epochs', 'readonly', (s) => s.get(`${roomHash}:${epochId}`))

export const idbDeleteEpoch = (roomHash: string, epochId: string) =>
  tx('epochs', 'readwrite', (s) => s.delete(`${roomHash}:${epochId}`))

export const idbListEpochs = (roomHash: string) =>
  getAllByIndex<EpochRecord>('epochs', 'room_hash', roomHash)

// --- messages (decrypted cache) -------------------------------------------
export const idbPutMessage = (m: CachedMessage) =>
  tx('messages', 'readwrite', (s) => s.put(m))

export const idbListMessages = (roomHash: string) =>
  getAllByIndex<CachedMessage>('messages', 'room_hash', roomHash)

// --- wipe everything for a destroyed room ---------------------------------
export async function idbPurgeRoom(roomHash: string): Promise<void> {
  await idbDeleteRoom(roomHash)
  const epochs = await idbListEpochs(roomHash)
  await Promise.all(epochs.map((e) => idbDeleteEpoch(e.room_hash, e.epoch_id)))
  const msgs = await idbListMessages(roomHash)
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction('messages', 'readwrite')
    const store = t.objectStore('messages')
    for (const m of msgs) store.delete(m.key)
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
  })
}
