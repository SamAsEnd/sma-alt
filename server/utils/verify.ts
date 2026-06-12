import { b64urlToBuffer } from './encoding'

/**
 * Verify an ECDSA P-256 / SHA-256 signature against a room's stored master
 * public key (raw, base64url). Used for the challenge-response that gates the
 * SSE stream and manual room deletion — proving the caller holds the host's
 * private key without that key ever leaving the browser.
 */
export async function verifySignature(
  rawPublicKeyB64: string,
  signatureB64: string,
  data: string
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      b64urlToBuffer(rawPublicKeyB64),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      b64urlToBuffer(signatureB64),
      new TextEncoder().encode(data) as Uint8Array<ArrayBuffer>
    )
  } catch {
    return false
  }
}

/**
 * Recompute room_hash = base64url(SHA-256(rawPublicKey)) server-side so a
 * client can't register a public key under a hash that doesn't match it.
 */
export async function deriveRoomHash(rawPublicKeyB64: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', b64urlToBuffer(rawPublicKeyB64))
  const { bufferToB64url } = await import('./encoding')
  return bufferToB64url(digest)
}
