import { EventEmitter } from 'node:events'

/**
 * Process-local pub/sub used to fan freshly-dropped messages out to any
 * authenticated SSE stream listening on the same room. better-sqlite3 is
 * in-process, so a plain EventEmitter is the lightest correct primitive.
 *
 * Payloads pushed here are the exact opaque rows from the DB — still
 * encrypted, still zero-knowledge from the server's point of view.
 */
const emitter = new EventEmitter()
// A busy room can have many concurrent host tabs / reconnects.
emitter.setMaxListeners(0)

export interface MessageEvent {
  id: number
  epoch_id: string
  ephemeral_pubkey: string
  encrypted_payload: string
  created_at: string
}

export function publishMessage(roomHash: string, message: MessageEvent): void {
  emitter.emit(`msg:${roomHash}`, message)
}

export function subscribeMessages(
  roomHash: string,
  handler: (message: MessageEvent) => void
): () => void {
  const channel = `msg:${roomHash}`
  emitter.on(channel, handler)
  return () => emitter.off(channel, handler)
}
