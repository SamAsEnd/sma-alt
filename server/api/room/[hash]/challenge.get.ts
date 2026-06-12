import { useDatabase } from '~~/server/utils/db'
import { issueChallenge } from '~~/server/utils/challenges'

/**
 * Step 1 of the host challenge-response handshake. Hands out a short-lived,
 * single-use random challenge bound to this room. The host signs it with the
 * master private key; the server later verifies that signature against the
 * stored master public key before opening the SSE stream or deleting the room.
 */
export default defineEventHandler((event) => {
  const roomHash = getRouterParam(event, 'hash')!
  const db = useDatabase()

  if (!db.prepare('SELECT 1 FROM rooms WHERE room_hash = ?').get(roomHash)) {
    throw createError({ statusCode: 404, statusMessage: 'room not found' })
  }

  return issueChallenge(roomHash)
})
