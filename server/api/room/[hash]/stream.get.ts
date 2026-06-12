import { useDatabase } from '~~/server/utils/db'
import { subscribeMessages } from '~~/server/utils/bus'
import { claimChallenge } from '~~/server/utils/challenges'
import { verifySignature } from '~~/server/utils/verify'

// Swallows push rejections from a stream torn down mid-write (client vanished);
// nothing to do here — onClosed performs the actual cleanup.
/* v8 ignore next */
const swallow = () => {}

/**
 * Authenticated host SSE stream (Step 2 of the challenge-response).
 *
 * EventSource cannot set headers, so the signed challenge arrives as query
 * params: `?nonce=...&sig=...`. We verify the signature against the room's
 * master public key, burn the challenge (anti-replay), then stream:
 *   - `backlog` : every existing ciphertext row (so a returning host catches up)
 *   - `message` : each new ciphertext drop, in real time
 *   - `presence`: live online peer count, refreshed every few seconds
 */
export default defineEventHandler(async (event) => {
  const roomHash = getRouterParam(event, 'hash')!
  const { nonce, sig } = getQuery(event) as { nonce?: string; sig?: string }

  const db = useDatabase()
  const room = db
    .prepare('SELECT public_key FROM rooms WHERE room_hash = ?')
    .get(roomHash) as { public_key: string } | undefined
  if (!room) throw createError({ statusCode: 404, statusMessage: 'room not found' })

  if (!nonce || !sig) throw createError({ statusCode: 401, statusMessage: 'challenge required' })
  // Claim (burn) the challenge synchronously before awaiting verification so a
  // captured (nonce, sig) pair can't be replayed by a concurrent request.
  const challenge = claimChallenge(nonce, roomHash)
  if (!challenge) throw createError({ statusCode: 401, statusMessage: 'challenge expired' })

  const valid = await verifySignature(room.public_key, sig, challenge)
  if (!valid) throw createError({ statusCode: 403, statusMessage: 'signature rejected' })

  const stream = createEventStream(event)

  const presenceStmt = db.prepare(
    `SELECT COUNT(session_id) AS n FROM presence
     WHERE room_hash = ? AND last_seen > DATETIME('now', '-45 seconds')`
  )
  const pushPresence = () => {
    const { n } = presenceStmt.get(roomHash) as { n: number }
    stream.push({ event: 'presence', data: JSON.stringify({ online: n }) }).catch(swallow)
  }

  // NOTE: never `await` a push before send() — pushes are queued and only
  // flush once the stream is connected, so awaiting here would deadlock the
  // handler (the response headers would never be sent).

  // 1) Backlog: replay stored ciphertext rows so the host can decrypt history.
  const backlog = db
    .prepare(
      `SELECT id, epoch_id, ephemeral_pubkey, encrypted_payload, created_at
       FROM messages WHERE room_hash = ? ORDER BY id ASC`
    )
    .all(roomHash)
  stream.push({ event: 'backlog', data: JSON.stringify(backlog) }).catch(swallow)

  // 2) Live messages via the in-process bus.
  const unsubscribe = subscribeMessages(roomHash, (msg) => {
    stream.push({ event: 'message', data: JSON.stringify(msg) }).catch(swallow)
  })

  // 3) Presence heartbeat to the host.
  pushPresence()
  const presenceTimer = setInterval(pushPresence, 5_000)
  // Keep-alive event so proxies don't cut idle connections.
  const keepAlive = setInterval(() => {
    stream.push({ event: 'ping', data: '{}' }).catch(swallow)
  }, 20_000)

  stream.onClosed(() => {
    clearInterval(presenceTimer)
    clearInterval(keepAlive)
    unsubscribe()
  })

  return stream.send()
})
