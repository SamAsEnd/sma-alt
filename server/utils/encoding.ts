/**
 * Server-side base64url helpers (Buffer based). The client has its own
 * atob/btoa implementation in `composables/useCrypto.ts`; both MUST agree
 * on the exact alphabet (URL-safe, no padding) so signatures verify.
 */

export function b64urlToBuffer(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/')
  const src = Buffer.from(b64, 'base64')
  const out = new Uint8Array(src.length)
  out.set(src)
  return out
}

export function bufferToB64url(buf: ArrayBuffer | Uint8Array): string {
  const b = Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
