import { useDatabase } from '~~/server/utils/db'

interface PingBody {
  session_id: string // random, in-memory-per-tab; never derived from IP/storage
}

/**
 * Presence heartbeat. Every open tab (host or sender) upserts an ephemeral,
 * randomly-generated session_id every ~20s. We deliberately never key presence
 * on IP address or any persisted identifier — it is anonymous liveness only.
 */
export default defineEventHandler(async (event) => {
  const roomHash = getRouterParam(event, 'hash')!
  const body = await readBody<PingBody>(event)

  if (!body || !body.session_id || body.session_id.length > 128) {
    throw createError({ statusCode: 400, statusMessage: 'session_id required' })
  }

  const db = useDatabase()
  if (!db.prepare('SELECT 1 FROM rooms WHERE room_hash = ?').get(roomHash)) {
    throw createError({ statusCode: 404, statusMessage: 'room not found' })
  }

  db.prepare(
    `INSERT INTO presence (room_hash, session_id, last_seen)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(room_hash, session_id)
     DO UPDATE SET last_seen = CURRENT_TIMESTAMP`
  ).run(roomHash, body.session_id)

  return { ok: true }
})
