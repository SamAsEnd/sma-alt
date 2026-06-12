import { useDatabase } from '~~/server/utils/db'
import { currentEpochId } from '~~/server/utils/epoch'

/**
 * Public room descriptor consumed by the anonymous Sender view.
 *
 * Returns the master public key (so the sender can verify the URL hash and the
 * epoch-key signatures) plus the *current* epoch's public key to encrypt
 * against. Everything here is public material — no auth required.
 */
export default defineEventHandler((event) => {
  const roomHash = getRouterParam(event, 'hash')!
  const db = useDatabase()

  const room = db
    .prepare('SELECT room_hash, public_key, created_at, expires_at FROM rooms WHERE room_hash = ?')
    .get(roomHash) as
    | { room_hash: string; public_key: string; created_at: string; expires_at: string }
    | undefined

  if (!room) throw createError({ statusCode: 404, statusMessage: 'room not found' })

  const epochId = currentEpochId()
  const epoch = db
    .prepare('SELECT epoch_id, public_key, sig FROM epoch_keys WHERE room_hash = ? AND epoch_id = ?')
    .get(roomHash, epochId) as { epoch_id: string; public_key: string; sig: string } | undefined

  return {
    room_hash: room.room_hash,
    public_key: room.public_key,
    created_at: room.created_at,
    expires_at: room.expires_at,
    epoch: epoch ?? null
  }
})
