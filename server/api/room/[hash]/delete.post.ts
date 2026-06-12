import { useDatabase } from '~~/server/utils/db'
import { claimChallenge } from '~~/server/utils/challenges'
import { verifySignature } from '~~/server/utils/verify'

interface DeleteBody {
  nonce: string
  sig: string
}

/**
 * Manual host-initiated room destruction, gated by the same challenge-response
 * proof of master-key ownership used for the SSE stream. Drops every row across
 * all tables for this room hash, then VACUUMs to physically reclaim the pages.
 */
export default defineEventHandler(async (event) => {
  const roomHash = getRouterParam(event, 'hash')!
  const body = await readBody<DeleteBody>(event)

  const db = useDatabase()
  const room = db
    .prepare('SELECT public_key FROM rooms WHERE room_hash = ?')
    .get(roomHash) as { public_key: string } | undefined
  if (!room) throw createError({ statusCode: 404, statusMessage: 'room not found' })

  if (!body || !body.nonce || !body.sig) {
    throw createError({ statusCode: 401, statusMessage: 'challenge required' })
  }
  // Claim (burn) synchronously before the await to defeat concurrent replay.
  const challenge = claimChallenge(body.nonce, roomHash)
  if (!challenge) throw createError({ statusCode: 401, statusMessage: 'challenge expired' })

  const valid = await verifySignature(room.public_key, body.sig, challenge)
  if (!valid) throw createError({ statusCode: 403, statusMessage: 'signature rejected' })

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM messages WHERE room_hash = ?').run(roomHash)
    db.prepare('DELETE FROM presence WHERE room_hash = ?').run(roomHash)
    db.prepare('DELETE FROM epoch_keys WHERE room_hash = ?').run(roomHash)
    db.prepare('DELETE FROM rooms WHERE room_hash = ?').run(roomHash)
  })
  tx()

  // Physically erase the freed pages from disk.
  db.exec('VACUUM')

  return { ok: true, destroyed: roomHash }
})
