import { useDatabase } from '~~/server/utils/db'

interface CheckBody {
  hashes: string[]
}

/**
 * Bulk room-existence check. Clients that hold local room state (the host's
 * IndexedDB vault) use this to prune rooms the server has since forgotten —
 * destroyed elsewhere, expired, or erased. One request covers many rooms.
 *
 * Reveals nothing beyond what GET /api/room/:hash already exposes per-hash:
 * whether a public room hash currently exists. Rooms past their expires_at are
 * reported as gone even if the hourly janitor hasn't physically swept them yet.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<CheckBody>(event)

  if (!body || !Array.isArray(body.hashes) || body.hashes.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'hashes array required' })
  }
  if (body.hashes.length > 100) {
    throw createError({ statusCode: 400, statusMessage: 'too many hashes (max 100)' })
  }
  if (body.hashes.some((h) => typeof h !== 'string' || h.length === 0 || h.length > 128)) {
    throw createError({ statusCode: 400, statusMessage: 'malformed hash entry' })
  }

  const db = useDatabase()
  const placeholders = body.hashes.map(() => '?').join(',')
  const rows = db
    .prepare(
      `SELECT room_hash FROM rooms
       WHERE room_hash IN (${placeholders}) AND expires_at > CURRENT_TIMESTAMP`
    )
    .all(...body.hashes) as { room_hash: string }[]

  return { existing: rows.map((r) => r.room_hash) }
})
