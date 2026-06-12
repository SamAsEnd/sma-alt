import { useDatabase } from '~~/server/utils/db'
import { deriveRoomHash, verifySignature } from '~~/server/utils/verify'

interface EpochInput {
  epoch_id: string
  public_key: string
  sig: string
}

interface CreateBody {
  public_key: string // raw master ECDSA P-256 pubkey, base64url
  epochs: EpochInput[] // pre-published per-hour ECDH pubkeys, each signed by master key
}

/**
 * Register a new room. The server recomputes the room_hash from the supplied
 * master public key (so a hash can't be squatted for a key it doesn't match)
 * and verifies that every pre-published epoch public key carries a valid
 * signature from that master key before storing it.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<CreateBody>(event)

  if (!body || !body.public_key || !Array.isArray(body.epochs) || body.epochs.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'public_key and epochs are required' })
  }
  if (body.epochs.length > 24 * 8) {
    throw createError({ statusCode: 400, statusMessage: 'too many epoch keys' })
  }

  const roomHash = await deriveRoomHash(body.public_key)
  const db = useDatabase()

  if (db.prepare('SELECT 1 FROM rooms WHERE room_hash = ?').get(roomHash)) {
    throw createError({ statusCode: 409, statusMessage: 'room already exists' })
  }

  // Validate every epoch signature before we commit anything.
  for (const e of body.epochs) {
    if (!e.epoch_id || !e.public_key || !e.sig) {
      throw createError({ statusCode: 400, statusMessage: 'malformed epoch entry' })
    }
    const ok = await verifySignature(body.public_key, e.sig, `${e.epoch_id}:${e.public_key}`)
    if (!ok) {
      throw createError({ statusCode: 400, statusMessage: `invalid signature for epoch ${e.epoch_id}` })
    }
  }

  const insertRoom = db.prepare('INSERT INTO rooms (room_hash, public_key) VALUES (?, ?)')
  const insertEpoch = db.prepare(
    'INSERT OR REPLACE INTO epoch_keys (room_hash, epoch_id, public_key, sig) VALUES (?, ?, ?, ?)'
  )

  const tx = db.transaction(() => {
    insertRoom.run(roomHash, body.public_key)
    for (const e of body.epochs) insertEpoch.run(roomHash, e.epoch_id, e.public_key, e.sig)
  })
  tx()

  return { room_hash: roomHash, epochs: body.epochs.length }
})
