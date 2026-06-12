import { randomBytes } from 'node:crypto'

/**
 * Short-lived, single-use challenge store for the host challenge-response
 * handshake. A challenge is bound to a room, expires quickly, and is consumed
 * on first successful verification so a captured (challenge, signature) pair
 * can't be replayed.
 */

interface Challenge {
  roomHash: string
  value: string
  expires: number
}

const challenges = new Map<string, Challenge>()
const TTL_MS = 60_000

export function issueChallenge(roomHash: string): { nonce: string; challenge: string } {
  const nonce = randomBytes(16).toString('hex')
  const value = randomBytes(32).toString('hex')
  challenges.set(nonce, { roomHash, value, expires: Date.now() + TTL_MS })
  return { nonce, challenge: value }
}

/** Look up a challenge without consuming it (verification happens separately). */
export function peekChallenge(nonce: string, roomHash: string): string | null {
  const entry = challenges.get(nonce)
  if (!entry) return null
  if (entry.roomHash !== roomHash || entry.expires < Date.now()) {
    challenges.delete(nonce)
    return null
  }
  return entry.value
}

/** Consume (burn) a challenge so it can never be replayed. */
export function consumeChallenge(nonce: string): void {
  challenges.delete(nonce)
}

// Opportunistic GC of expired challenges.
setInterval(() => {
  const now = Date.now()
  for (const [nonce, c] of challenges) if (c.expires < now) challenges.delete(nonce)
}, 30_000).unref?.()
