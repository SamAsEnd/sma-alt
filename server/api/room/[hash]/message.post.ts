import { useDatabase } from '~~/server/utils/db'
import { publishMessage } from '~~/server/utils/bus'

interface MessageBody {
  epoch_id: string
  ephemeral_pubkey: string // raw sender ephemeral ECDH pubkey, base64url
  encrypted_payload: string // base64url(iv || AES-GCM ciphertext)
}

/**
 * Accept an anonymous, fully-encrypted message drop. The server performs no
 * decryption and stores no identity — only the opaque ciphertext bundle. The
 * row is then fanned out to any authenticated host SSE stream in real time.
 */
export default defineEventHandler(async (event) => {
  const roomHash = getRouterParam(event, 'hash')!
  const body = await readBody<MessageBody>(event)

  if (!body || !body.epoch_id || !body.ephemeral_pubkey || !body.encrypted_payload) {
    throw createError({ statusCode: 400, statusMessage: 'incomplete message bundle' })
  }
  // Defensive size cap (~64 KiB of base64) to keep the drop-box cheap.
  if (body.encrypted_payload.length > 64 * 1024) {
    throw createError({ statusCode: 413, statusMessage: 'payload too large' })
  }

  const db = useDatabase()
  if (!db.prepare('SELECT 1 FROM rooms WHERE room_hash = ?').get(roomHash)) {
    throw createError({ statusCode: 404, statusMessage: 'room not found' })
  }

  const info = db
    .prepare(
      `INSERT INTO messages (room_hash, epoch_id, ephemeral_pubkey, encrypted_payload)
       VALUES (?, ?, ?, ?)`
    )
    .run(roomHash, body.epoch_id, body.ephemeral_pubkey, body.encrypted_payload)

  const row = db
    .prepare(
      'SELECT id, epoch_id, ephemeral_pubkey, encrypted_payload, created_at FROM messages WHERE id = ?'
    )
    .get(info.lastInsertRowid) as any

  publishMessage(roomHash, row)

  return { ok: true, id: row.id }
})
