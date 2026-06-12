import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import Database from 'better-sqlite3'

/**
 * Single shared SQLite connection for the whole Nitro process.
 *
 * The server is *untrusted* by design: every column below holds either a
 * public hash, a public key, or an opaque ciphertext blob. No private keys
 * and no plaintext ever touch this database.
 */

let _db: Database.Database | null = null

export function useDatabase(): Database.Database {
  if (_db) return _db

  const dbPath = resolve(process.cwd(), '.data', 'sma-alt.db')
  mkdirSync(dirname(dbPath), { recursive: true })

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      room_hash  TEXT PRIMARY KEY,
      public_key TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME GENERATED ALWAYS AS (DATETIME(created_at, '+7 days')) STORED
    );

    CREATE TABLE IF NOT EXISTS messages (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      room_hash         TEXT,
      epoch_id          TEXT,
      ephemeral_pubkey  TEXT,
      encrypted_payload TEXT,
      created_at        DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS presence (
      room_hash   TEXT,
      session_id  TEXT,
      last_seen   DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (room_hash, session_id)
    );

    /*
     * Pre-published per-hour epoch PUBLIC keys (forward-secrecy ratchet).
     * Public keys only — the matching private keys live exclusively in the
     * host's browser IndexedDB and are destroyed as epochs expire.
     */
    CREATE TABLE IF NOT EXISTS epoch_keys (
      room_hash  TEXT,
      epoch_id   TEXT,
      public_key TEXT NOT NULL,
      sig        TEXT NOT NULL,
      PRIMARY KEY (room_hash, epoch_id)
    );

    CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_hash, id);
    CREATE INDEX IF NOT EXISTS idx_presence_room ON presence(room_hash, last_seen);
    CREATE INDEX IF NOT EXISTS idx_epoch_room    ON epoch_keys(room_hash, epoch_id);
  `)

  _db = db
  return db
}
