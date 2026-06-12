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
// Configurable so tests can exercise expiry deterministically; 60s in prod.
const TTL_MS = Number(process.env.CHALLENGE_TTL_MS) || 60_000

export function issueChallenge(roomHash: string): { nonce: string; challenge: string } {
  const nonce = randomBytes(16).toString('hex')
  const value = randomBytes(32).toString('hex')
  challenges.set(nonce, { roomHash, value, expires: Date.now() + TTL_MS })
  return { nonce, challenge: value }
}

/**
 * Atomically claim (read-and-burn) a challenge. Because this deletes the entry
 * synchronously — before the caller's `await verifySignature` yields the event
 * loop — two concurrent requests carrying the same captured (nonce, signature)
 * can never both pass: the first claim wins, the second gets null. This is what
 * makes the single-use guarantee hold under concurrency.
 */
export function claimChallenge(nonce: string, roomHash: string): string | null {
  const entry = challenges.get(nonce)
  if (!entry) return null
  challenges.delete(nonce) // burn on claim, regardless of outcome
  if (entry.roomHash !== roomHash || entry.expires < Date.now()) return null
  return entry.value
}

// Opportunistic GC of expired challenges.
setInterval(() => {
  const now = Date.now()
  for (const [nonce, c] of challenges) if (c.expires < now) challenges.delete(nonce)
}, 30_000).unref()
