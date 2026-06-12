// Pre-seeds the SQLite database with stale/expired/orphaned rows BEFORE the
// server boots, so the cleanup plugin's boot sweep exercises every branch:
// expired-room cascade, 48h message expiry, stale presence, orphan epoch keys.
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import Database from 'better-sqlite3'

const dbPath = resolve(process.cwd(), '.data', 'sma-alt.db')
mkdirSync(resolve(process.cwd(), '.data'), { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')

db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    room_hash  TEXT PRIMARY KEY,
    public_key TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME GENERATED ALWAYS AS (DATETIME(created_at, '+7 days')) STORED
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, room_hash TEXT, epoch_id TEXT,
    ephemeral_pubkey TEXT, encrypted_payload TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS presence (
    room_hash TEXT, session_id TEXT, last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (room_hash, session_id)
  );
  CREATE TABLE IF NOT EXISTS epoch_keys (
    room_hash TEXT, epoch_id TEXT, public_key TEXT NOT NULL, sig TEXT NOT NULL,
    PRIMARY KEY (room_hash, epoch_id)
  );
`)

// 1) Expired room (created 8 days ago -> expires_at in the past) + its rows.
db.prepare(`INSERT OR REPLACE INTO rooms (room_hash, public_key, created_at) VALUES ('EXPIRED', 'k', DATETIME('now','-8 days'))`).run()
db.prepare(`INSERT INTO messages (room_hash, epoch_id, ephemeral_pubkey, encrypted_payload, created_at) VALUES ('EXPIRED','e','p','c', DATETIME('now','-8 days'))`).run()
db.prepare(`INSERT OR REPLACE INTO presence (room_hash, session_id, last_seen) VALUES ('EXPIRED','s', DATETIME('now','-8 days'))`).run()
db.prepare(`INSERT OR REPLACE INTO epoch_keys (room_hash, epoch_id, public_key, sig) VALUES ('EXPIRED','e','p','sg')`).run()

// 2) Live room with an OLD message (>48h) and a stale presence row.
db.prepare(`INSERT OR REPLACE INTO rooms (room_hash, public_key, created_at) VALUES ('LIVE', 'k', CURRENT_TIMESTAMP)`).run()
db.prepare(`INSERT INTO messages (room_hash, epoch_id, ephemeral_pubkey, encrypted_payload, created_at) VALUES ('LIVE','e','p','c', DATETIME('now','-72 hours'))`).run()
db.prepare(`INSERT OR REPLACE INTO presence (room_hash, session_id, last_seen) VALUES ('LIVE','stale', DATETIME('now','-30 minutes'))`).run()

// 3) Orphan epoch key whose room no longer exists.
db.prepare(`INSERT OR REPLACE INTO epoch_keys (room_hash, epoch_id, public_key, sig) VALUES ('ORPHAN','e','p','sg')`).run()

db.close()
console.log('[seed] inserted expired/stale/orphan rows for cleanup coverage')
