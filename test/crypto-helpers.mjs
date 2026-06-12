// Test-side mirror of the browser crypto (composables/useCrypto.ts), implemented
// with Node's Web Crypto so the e2e suite speaks the exact same wire format the
// real client does. Kept dependency-free.
const subtle = globalThis.crypto.subtle

export const b64url = (buf) =>
  Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

export const fromB64url = (s) =>
  new Uint8Array(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'))

const enc = (s) => new TextEncoder().encode(s)

export function epochId(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCHours())}`
}

export async function makeMaster() {
  const keyPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const raw = await subtle.exportKey('raw', keyPair.publicKey)
  const publicKeyB64 = b64url(raw)
  const roomHash = b64url(await subtle.digest('SHA-256', raw))
  const sign = async (s) => b64url(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, enc(s)))
  return { keyPair, publicKeyB64, roomHash, sign }
}

export async function makeEpoch(master, eid) {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const public_key = b64url(await subtle.exportKey('raw', kp.publicKey))
  const sig = await master.sign(`${eid}:${public_key}`)
  return { epoch_id: eid, public_key, sig, privateKey: kp.privateKey }
}

async function deriveAes(priv, pub, eid) {
  const shared = await subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256)
  const hk = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: enc(eid), info: enc('sma-alt/v1') }, hk, 256)
  return subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function encryptFor(epochPubB64, eid, plaintext) {
  const epochPub = await subtle.importKey('raw', fromB64url(epochPubB64), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const eph = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const aes = await deriveAes(eph.privateKey, epochPub, eid)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, aes, enc(JSON.stringify(plaintext))))
  const combined = new Uint8Array(12 + ct.length)
  combined.set(iv); combined.set(ct, 12)
  return {
    epoch_id: eid,
    ephemeral_pubkey: b64url(await subtle.exportKey('raw', eph.publicKey)),
    encrypted_payload: b64url(combined)
  }
}

export async function decryptFrom(epochPriv, ephPubB64, payloadB64, eid) {
  const ephPub = await subtle.importKey('raw', fromB64url(ephPubB64), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const aes = await deriveAes(epochPriv, ephPub, eid)
  const combined = fromB64url(payloadB64)
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: combined.slice(0, 12) }, aes, combined.slice(12))
  return JSON.parse(new TextDecoder().decode(plain))
}
