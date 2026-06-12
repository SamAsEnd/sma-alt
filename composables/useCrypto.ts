/**
 * Client-side cryptography (Web Crypto API only — no external crypto libs).
 *
 * Threat model: the server is fully untrusted. It only ever receives public
 * keys, hashes and opaque ciphertext. Private keys are generated in the browser
 * as non-extractable CryptoKeys and never leave it.
 *
 * Scheme
 * ------
 *  - Master keypair: ECDSA P-256. Identity + auth only. The room hash is
 *    base64url(SHA-256(rawMasterPublicKey)).
 *  - Epoch keypairs: ECDH P-256, one per UTC hour (`YYYY-MM-DD-HH`). The host
 *    pre-generates the room's whole lifetime up front, signs each public key
 *    with the master key, and publishes the public halves. Private halves stay
 *    in IndexedDB and are destroyed as epochs age out → forward secrecy.
 *  - Per message (ECIES): the sender makes an ephemeral ECDH keypair, does
 *    ECDH against the epoch public key, runs HKDF-SHA256 (salt = epoch_id) to a
 *    fresh AES-GCM-256 key, and bundles { ephemeral_pubkey, iv||ciphertext }.
 */

const HKDF_INFO = 'sma-alt/v1'

// ---------------------------------------------------------------------------
// base64url helpers (must match server/utils/encoding.ts exactly)
// ---------------------------------------------------------------------------
export function bufToB64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function b64urlToBuf(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** UTF-8 encode with a definite ArrayBuffer backing (satisfies BufferSource). */
function te(s: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>
}

// ---------------------------------------------------------------------------
// epoch identifiers
// ---------------------------------------------------------------------------
export function epochIdFor(date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const h = String(date.getUTCHours()).padStart(2, '0')
  return `${y}-${m}-${d}-${h}`
}

/** Generate the ordered list of hourly epoch ids spanning `hours` from now. */
export function epochRange(hours: number, from = new Date()): string[] {
  const ids: string[] = []
  const base = new Date(Date.UTC(
    from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), from.getUTCHours()
  ))
  for (let i = 0; i < hours; i++) {
    ids.push(epochIdFor(new Date(base.getTime() + i * 3600_000)))
  }
  return ids
}

// ---------------------------------------------------------------------------
// master identity keypair (ECDSA)
// ---------------------------------------------------------------------------
export interface MasterIdentity {
  keyPair: CryptoKeyPair
  publicKeyB64: string
  roomHash: string
}

export async function generateMasterKeypair(): Promise<MasterIdentity> {
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, // private key non-extractable — unstealable via XSS, still usable to sign
    ['sign', 'verify']
  )) as CryptoKeyPair

  const rawPub = await crypto.subtle.exportKey('raw', keyPair.publicKey)
  const publicKeyB64 = bufToB64url(rawPub)
  const digest = await crypto.subtle.digest('SHA-256', rawPub)
  const roomHash = bufToB64url(digest)

  return { keyPair, publicKeyB64, roomHash }
}

export async function signWithMaster(privateKey: CryptoKey, data: string): Promise<string> {
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    te(data)
  )
  return bufToB64url(sig)
}

export async function verifyWithMaster(
  publicKeyB64: string,
  sig: string,
  data: string
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      b64urlToBuf(publicKeyB64),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    )
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      b64urlToBuf(sig),
      te(data)
    )
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// epoch keypairs (ECDH) — pre-generated & signed by the master key
// ---------------------------------------------------------------------------
export interface EpochKeypair {
  epoch_id: string
  public_key: string
  sig: string
  privateKey: CryptoKey // non-extractable; stays in IndexedDB
}

export async function generateEpochKeypairs(
  masterPrivate: CryptoKey,
  epochIds: string[],
  onProgress?: (done: number, total: number) => void
): Promise<EpochKeypair[]> {
  const out: EpochKeypair[] = []
  for (let i = 0; i < epochIds.length; i++) {
    const epoch_id = epochIds[i]
    const kp = (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    )) as CryptoKeyPair
    const rawPub = await crypto.subtle.exportKey('raw', kp.publicKey)
    const public_key = bufToB64url(rawPub)
    const sig = await signWithMaster(masterPrivate, `${epoch_id}:${public_key}`)
    out.push({ epoch_id, public_key, sig, privateKey: kp.privateKey })
    onProgress?.(i + 1, epochIds.length)
  }
  return out
}

// ---------------------------------------------------------------------------
// shared-secret derivation (ECDH -> HKDF -> AES-GCM)
// ---------------------------------------------------------------------------
async function deriveAesKey(
  privateKey: CryptoKey,
  publicKey: CryptoKey,
  epochId: string
): Promise<CryptoKey> {
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: publicKey },
    privateKey,
    256
  )
  const hkdfKey = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits'])
  const aesBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: te(epochId),
      info: te(HKDF_INFO)
    },
    hkdfKey,
    256
  )
  return crypto.subtle.importKey('raw', aesBits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

// ---------------------------------------------------------------------------
// sender side
// ---------------------------------------------------------------------------
export interface EncryptedBundle {
  epoch_id: string
  ephemeral_pubkey: string
  encrypted_payload: string
}

export async function encryptForEpoch(
  epochPublicKeyB64: string,
  epochId: string,
  plaintext: unknown
): Promise<EncryptedBundle> {
  const epochPub = await crypto.subtle.importKey(
    'raw',
    b64urlToBuf(epochPublicKeyB64),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
  const ephemeral = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  )) as CryptoKeyPair

  const aesKey = await deriveAesKey(ephemeral.privateKey, epochPub, epochId)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = te(JSON.stringify(plaintext))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, data)

  const combined = new Uint8Array(iv.length + ct.byteLength)
  combined.set(iv, 0)
  combined.set(new Uint8Array(ct), iv.length)

  const rawEph = await crypto.subtle.exportKey('raw', ephemeral.publicKey)

  return {
    epoch_id: epochId,
    ephemeral_pubkey: bufToB64url(rawEph),
    encrypted_payload: bufToB64url(combined)
  }
}

// ---------------------------------------------------------------------------
// host side
// ---------------------------------------------------------------------------
export async function decryptFromEpoch(
  epochPrivateKey: CryptoKey,
  ephemeralPublicKeyB64: string,
  encryptedPayloadB64: string,
  epochId: string
): Promise<any> {
  const ephemeralPub = await crypto.subtle.importKey(
    'raw',
    b64urlToBuf(ephemeralPublicKeyB64),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
  const aesKey = await deriveAesKey(epochPrivateKey, ephemeralPub, epochId)

  const combined = b64urlToBuf(encryptedPayloadB64)
  const iv = combined.slice(0, 12)
  const ct = combined.slice(12)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct)
  return JSON.parse(new TextDecoder().decode(plain))
}

/** Stable soft-color avatar derived from an ephemeral pubkey hash. */
export async function avatarFor(ephemeralPubB64: string): Promise<{ hue: number; label: string }> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', b64urlToBuf(ephemeralPubB64))
  )
  const hue = ((digest[0] << 8) | digest[1]) % 360
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const label = alphabet[digest[2] % 32] + alphabet[digest[3] % 32]
  return { hue, label }
}
