import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { api, openStream, waitFor, sleep } from './http-helpers.mjs'
import { makeMaster, makeEpoch, encryptFor, decryptFrom, epochId, b64url } from './crypto-helpers.mjs'

const subtle = globalThis.crypto.subtle

/** Build a master + a full room payload whose current-hour epoch key is present. */
async function buildRoom({ epochs } = {}) {
  const master = await makeMaster()
  const now = epochId()
  const list = epochs ?? [await makeEpoch(master, now)]
  return { master, now, list }
}
async function createRoom() {
  const { master, now, list } = await buildRoom()
  const res = await api('/api/room/create', {
    method: 'POST',
    body: { public_key: master.publicKeyB64, epochs: list.map(({ epoch_id, public_key, sig }) => ({ epoch_id, public_key, sig })) }
  })
  assert.equal(res.status, 200)
  return { master, now, epoch: list[0], roomHash: master.roomHash }
}

before(async () => {
  const ok = await waitFor(async () => (await api('/').catch(() => ({ status: 0 }))).status === 200, { timeout: 20000 })
  assert.ok(ok, 'server did not become ready')
})

// ---------------------------------------------------------------------------
// create.post
// ---------------------------------------------------------------------------
test('create: rejects missing fields', async () => {
  // No JSON body at all -> exercises the `body == null` optional-chain branch.
  assert.equal((await api('/api/room/create', { method: 'POST' })).status, 400)
  assert.equal((await api('/api/room/create', { method: 'POST', body: {} })).status, 400)
  const m = await makeMaster()
  // public_key present but epochs is not an array
  assert.equal((await api('/api/room/create', { method: 'POST', body: { public_key: m.publicKeyB64 } })).status, 400)
  // public_key present but epochs empty
  assert.equal((await api('/api/room/create', { method: 'POST', body: { public_key: m.publicKeyB64, epochs: [] } })).status, 400)
})

test('create: rejects too many epoch keys', async () => {
  const m = await makeMaster()
  const epochs = Array.from({ length: 200 }, (_, i) => ({ epoch_id: `e${i}`, public_key: 'x', sig: 'y' }))
  assert.equal((await api('/api/room/create', { method: 'POST', body: { public_key: m.publicKeyB64, epochs } })).status, 400)
})

test('create: rejects malformed epoch entry', async () => {
  const m = await makeMaster()
  const res = await api('/api/room/create', { method: 'POST', body: { public_key: m.publicKeyB64, epochs: [{ epoch_id: 'e' }] } })
  assert.equal(res.status, 400)
})

test('create: rejects invalid epoch signature', async () => {
  const m = await makeMaster()
  const ek = await makeEpoch(m, epochId())
  ek.sig = b64url(new Uint8Array(64)) // valid-shaped but wrong signature
  const res = await api('/api/room/create', { method: 'POST', body: { public_key: m.publicKeyB64, epochs: [ek] } })
  assert.equal(res.status, 400)
})

test('create: rejects malformed public key (verify catch path)', async () => {
  // A public_key that cannot be imported as an EC point makes importKey throw
  // inside verifySignature -> caught -> returns false -> 400.
  const bogus = b64url(new Uint8Array(10))
  const res = await api('/api/room/create', { method: 'POST', body: { public_key: bogus, epochs: [{ epoch_id: epochId(), public_key: bogus, sig: bogus }] } })
  assert.equal(res.status, 400)
})

test('create: succeeds and is idempotent-guarded (409 on duplicate)', async () => {
  const { master, now, list } = await buildRoom()
  const body = { public_key: master.publicKeyB64, epochs: list.map(({ epoch_id, public_key, sig }) => ({ epoch_id, public_key, sig })) }
  const first = await api('/api/room/create', { method: 'POST', body })
  assert.equal(first.status, 200)
  assert.equal(first.data.room_hash, master.roomHash)
  assert.equal(first.data.epochs, 1)
  const dup = await api('/api/room/create', { method: 'POST', body })
  assert.equal(dup.status, 409)
})

// ---------------------------------------------------------------------------
// index.get (sender descriptor)
// ---------------------------------------------------------------------------
test('index: 404 for unknown room', async () => {
  assert.equal((await api('/api/room/does-not-exist-hash')).status, 404)
})

test('index: returns master key + current epoch', async () => {
  const { roomHash, master, now } = await createRoom()
  const res = await api(`/api/room/${roomHash}`)
  assert.equal(res.status, 200)
  assert.equal(res.data.public_key, master.publicKeyB64)
  assert.equal(res.data.epoch.epoch_id, now)
  assert.ok(res.data.expires_at)
})

test('index: epoch is null when current hour has no published key', async () => {
  // Publish only a non-current epoch id so the current-hour lookup misses.
  const master = await makeMaster()
  const stale = await makeEpoch(master, '1999-01-01-00')
  await api('/api/room/create', { method: 'POST', body: { public_key: master.publicKeyB64, epochs: [stale] } })
  const res = await api(`/api/room/${master.roomHash}`)
  assert.equal(res.status, 200)
  assert.equal(res.data.epoch, null)
})

// ---------------------------------------------------------------------------
// check.post (bulk existence)
// ---------------------------------------------------------------------------
test('check: 400 on missing, empty, oversized or malformed input', async () => {
  assert.equal((await api('/api/room/check', { method: 'POST' })).status, 400)
  assert.equal((await api('/api/room/check', { method: 'POST', body: {} })).status, 400)
  assert.equal((await api('/api/room/check', { method: 'POST', body: { hashes: [] } })).status, 400)
  assert.equal((await api('/api/room/check', { method: 'POST', body: { hashes: 'not-an-array' } })).status, 400)
  assert.equal(
    (await api('/api/room/check', { method: 'POST', body: { hashes: Array(101).fill('h') } })).status,
    400
  )
  assert.equal((await api('/api/room/check', { method: 'POST', body: { hashes: [123] } })).status, 400)
  assert.equal((await api('/api/room/check', { method: 'POST', body: { hashes: [''] } })).status, 400)
  assert.equal(
    (await api('/api/room/check', { method: 'POST', body: { hashes: ['x'.repeat(200)] } })).status,
    400
  )
})

test('check: returns only rooms that exist, and reflects deletion', async () => {
  const a = await createRoom()
  const b = await createRoom()

  let res = await api('/api/room/check', {
    method: 'POST',
    body: { hashes: [a.roomHash, 'does-not-exist', b.roomHash] }
  })
  assert.equal(res.status, 200)
  assert.deepEqual(new Set(res.data.existing), new Set([a.roomHash, b.roomHash]))

  // Destroy room A via the challenge flow; the check must now exclude it.
  const ch = await api(`/api/room/${a.roomHash}/challenge`)
  const sig = await a.master.sign(ch.data.challenge)
  await api(`/api/room/${a.roomHash}/delete`, { method: 'POST', body: { nonce: ch.data.nonce, sig } })

  res = await api('/api/room/check', {
    method: 'POST',
    body: { hashes: [a.roomHash, b.roomHash] }
  })
  assert.equal(res.status, 200)
  assert.deepEqual(res.data.existing, [b.roomHash])
})

// ---------------------------------------------------------------------------
// message.post
// ---------------------------------------------------------------------------
test('message: 400 on incomplete bundle', async () => {
  const { roomHash } = await createRoom()
  // No body at all (null-body branch), then a partial bundle.
  assert.equal((await api(`/api/room/${roomHash}/message`, { method: 'POST' })).status, 400)
  assert.equal((await api(`/api/room/${roomHash}/message`, { method: 'POST', body: { epoch_id: 'e' } })).status, 400)
})

test('message: 413 on oversized payload', async () => {
  const { roomHash, now } = await createRoom()
  const big = 'A'.repeat(64 * 1024 + 10)
  const res = await api(`/api/room/${roomHash}/message`, { method: 'POST', body: { epoch_id: now, ephemeral_pubkey: 'x', encrypted_payload: big } })
  assert.equal(res.status, 413)
})

test('message: 400 on each individually missing field', async () => {
  const { roomHash, now } = await createRoom()
  assert.equal((await api(`/api/room/${roomHash}/message`, { method: 'POST', body: { epoch_id: now, ephemeral_pubkey: 'x' } })).status, 400)
  assert.equal((await api(`/api/room/${roomHash}/message`, { method: 'POST', body: { epoch_id: now, encrypted_payload: 'y' } })).status, 400)
  assert.equal((await api(`/api/room/${roomHash}/message`, { method: 'POST', body: { ephemeral_pubkey: 'x', encrypted_payload: 'y' } })).status, 400)
})

test('message: 404 for unknown room', async () => {
  const res = await api('/api/room/nope/message', { method: 'POST', body: { epoch_id: 'e', ephemeral_pubkey: 'x', encrypted_payload: 'y' } })
  assert.equal(res.status, 404)
})

test('message: full encrypt -> store -> host decrypt roundtrip', async () => {
  const { roomHash, epoch, now } = await createRoom()
  const bundle = await encryptFor(epoch.public_key, now, { alias: 'tester', text: 'roundtrip!', ts: Date.now() })
  const res = await api(`/api/room/${roomHash}/message`, { method: 'POST', body: bundle })
  assert.equal(res.status, 200)
  assert.ok(res.data.id > 0)
  const plain = await decryptFrom(epoch.privateKey, bundle.ephemeral_pubkey, bundle.encrypted_payload, now)
  assert.equal(plain.text, 'roundtrip!')
})

// ---------------------------------------------------------------------------
// ping.post
// ---------------------------------------------------------------------------
test('ping: 400 when session_id missing or too long', async () => {
  const { roomHash } = await createRoom()
  assert.equal((await api(`/api/room/${roomHash}/ping`, { method: 'POST' })).status, 400)
  assert.equal((await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: {} })).status, 400)
  assert.equal((await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: { session_id: 'x'.repeat(200) } })).status, 400)
})

test('ping: 404 for unknown room', async () => {
  assert.equal((await api('/api/room/nope/ping', { method: 'POST', body: { session_id: 's' } })).status, 404)
})

test('ping: upserts presence (200, repeatable)', async () => {
  const { roomHash } = await createRoom()
  assert.equal((await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: { session_id: 'sess-1' } })).status, 200)
  assert.equal((await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: { session_id: 'sess-1' } })).status, 200)
})

// ---------------------------------------------------------------------------
// challenge.get
// ---------------------------------------------------------------------------
test('challenge: 404 for unknown room', async () => {
  assert.equal((await api('/api/room/nope/challenge')).status, 404)
})

test('challenge: issues nonce + challenge', async () => {
  const { roomHash } = await createRoom()
  const res = await api(`/api/room/${roomHash}/challenge`)
  assert.equal(res.status, 200)
  assert.ok(res.data.nonce && res.data.challenge)
})

// ---------------------------------------------------------------------------
// stream.get (SSE, challenge-response)
// ---------------------------------------------------------------------------
test('stream: 404 for unknown room', async () => {
  const s = openStream('/api/room/nope/stream?nonce=a&sig=b')
  assert.equal(await s.statusOf(), 404)
  s.abort()
})

test('stream: 401 without nonce/sig', async () => {
  const { roomHash } = await createRoom()
  const s = openStream(`/api/room/${roomHash}/stream`)
  assert.equal(await s.statusOf(), 401)
  s.abort()
})

test('stream: 401 with unknown/expired nonce', async () => {
  const { roomHash } = await createRoom()
  const s = openStream(`/api/room/${roomHash}/stream?nonce=ghost&sig=zzz`)
  assert.equal(await s.statusOf(), 401)
  s.abort()
})

test('stream: 401 when challenge belongs to a different room', async () => {
  const a = await createRoom()
  const b = await createRoom()
  const ch = await api(`/api/room/${a.roomHash}/challenge`)
  const sig = await a.master.sign(ch.data.challenge)
  // Use room A's nonce against room B -> roomHash mismatch in peekChallenge.
  const s = openStream(`/api/room/${b.roomHash}/stream?nonce=${ch.data.nonce}&sig=${encodeURIComponent(sig)}`)
  assert.equal(await s.statusOf(), 401)
  s.abort()
})

test('stream: 403 on bad signature', async () => {
  const { roomHash } = await createRoom()
  const ch = await api(`/api/room/${roomHash}/challenge`)
  const s = openStream(`/api/room/${roomHash}/stream?nonce=${ch.data.nonce}&sig=deadbeef`)
  assert.equal(await s.statusOf(), 403)
  s.abort()
})

test('stream: authorized — backlog + presence + live message + replay rejection', async () => {
  const { roomHash, master, epoch, now } = await createRoom()
  // Seed one backlog message.
  const b1 = await encryptFor(epoch.public_key, now, { alias: 'a', text: 'backlog', ts: Date.now() })
  await api(`/api/room/${roomHash}/message`, { method: 'POST', body: b1 })
  await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: { session_id: 'live-sess' } })

  const ch = await api(`/api/room/${roomHash}/challenge`)
  const sig = await master.sign(ch.data.challenge)
  const s = openStream(`/api/room/${roomHash}/stream?nonce=${ch.data.nonce}&sig=${encodeURIComponent(sig)}`)

  assert.ok(await waitFor(() => s.events.some((e) => e.event === 'backlog')), 'no backlog event')
  assert.ok(await waitFor(() => s.events.some((e) => e.event === 'presence')), 'no presence event')

  // Live message should arrive over the open stream.
  const b2 = await encryptFor(epoch.public_key, now, { alias: 'b', text: 'live', ts: Date.now() })
  await api(`/api/room/${roomHash}/message`, { method: 'POST', body: b2 })
  assert.ok(await waitFor(() => s.events.some((e) => e.event === 'message')), 'no live message event')

  const presenceEv = s.events.find((e) => e.event === 'presence')
  assert.ok(JSON.parse(presenceEv.data).online >= 1)

  // The challenge was single-use: reusing the same nonce must now fail.
  const replay = openStream(`/api/room/${roomHash}/stream?nonce=${ch.data.nonce}&sig=${encodeURIComponent(sig)}`)
  assert.equal(await replay.statusOf(), 401)
  replay.abort()

  // Abort the stream, then immediately post: if the bus subscriber is still
  // attached during the close window, the push rejects into its catch handler.
  s.abort()
  const b3 = await encryptFor(epoch.public_key, now, { alias: 'c', text: 'after-close', ts: Date.now() })
  await api(`/api/room/${roomHash}/message`, { method: 'POST', body: b3 })
  await s.done
  await sleep(300)
})

test('stream: stays alive across presence tick (interval coverage)', async () => {
  const { roomHash, master } = await createRoom()
  await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: { session_id: 'tick' } })
  const ch = await api(`/api/room/${roomHash}/challenge`)
  const sig = await master.sign(ch.data.challenge)
  const s = openStream(`/api/room/${roomHash}/stream?nonce=${ch.data.nonce}&sig=${encodeURIComponent(sig)}`)
  // Wait long enough to cover the 5s presence interval re-push.
  await sleep(6500)
  const presenceCount = s.events.filter((e) => e.event === 'presence').length
  assert.ok(presenceCount >= 2, `expected repeated presence pushes, got ${presenceCount}`)
  s.abort()
  await s.done
  // Give the server a beat to run its onClosed teardown (clear timers, unsub).
  await sleep(800)
})

// Opt-in slow test: with CHALLENGE_TTL_MS=5000 (set by the coverage
// orchestrator), a challenge left unused for >5s expires; using it must 401.
// The leftover expired entry also feeds the 30s GC sweep's delete branch.
test('challenge: expires after TTL (slow)', { skip: !process.env.COVERAGE_SLOW }, async () => {
  const { roomHash, master } = await createRoom()
  const ch = await api(`/api/room/${roomHash}/challenge`)
  const sig = await master.sign(ch.data.challenge)
  // Park a second, never-used challenge for the GC sweep to reap later.
  await api(`/api/room/${roomHash}/challenge`)
  await sleep(6500)
  const s = openStream(`/api/room/${roomHash}/stream?nonce=${ch.data.nonce}&sig=${encodeURIComponent(sig)}`)
  assert.equal(await s.statusOf(), 401)
  s.abort()
})

// Opt-in slow test: keeps a stream open past the 20s keep-alive interval so the
// keep-alive timer callback is exercised (run with COVERAGE_SLOW=1 for ~100%).
test('stream: keep-alive ping fires after 20s (slow)', { skip: !process.env.COVERAGE_SLOW }, async () => {
  const { roomHash, master } = await createRoom()
  const ch = await api(`/api/room/${roomHash}/challenge`)
  const sig = await master.sign(ch.data.challenge)
  const s = openStream(`/api/room/${roomHash}/stream?nonce=${ch.data.nonce}&sig=${encodeURIComponent(sig)}`)
  // While waiting out the 20s keep-alive interval, park a fresh challenge every
  // 4s: when the server's 30s challenge-GC sweep fires, the map then holds both
  // expired entries (>5s TTL) and a fresh one — covering both sweep branches.
  for (let i = 0; i < 6; i++) {
    await sleep(3_500)
    await api(`/api/room/${roomHash}/challenge`)
  }
  assert.ok(s.events.some((e) => e.event === 'ping'), 'expected a keep-alive ping event')
  s.abort()
  await s.done
  await sleep(500)
})

// ---------------------------------------------------------------------------
// delete.post (challenge-response)
// ---------------------------------------------------------------------------
test('delete: 404 for unknown room', async () => {
  assert.equal((await api('/api/room/nope/delete', { method: 'POST', body: { nonce: 'a', sig: 'b' } })).status, 404)
})

test('delete: 401 without challenge', async () => {
  const { roomHash } = await createRoom()
  assert.equal((await api(`/api/room/${roomHash}/delete`, { method: 'POST' })).status, 401)
  assert.equal((await api(`/api/room/${roomHash}/delete`, { method: 'POST', body: {} })).status, 401)
})

test('delete: 401 when only one of nonce/sig present', async () => {
  const { roomHash } = await createRoom()
  assert.equal((await api(`/api/room/${roomHash}/delete`, { method: 'POST', body: { nonce: 'only-nonce' } })).status, 401)
  assert.equal((await api(`/api/room/${roomHash}/delete`, { method: 'POST', body: { sig: 'only-sig' } })).status, 401)
})

test('delete: 401 with unknown nonce', async () => {
  const { roomHash } = await createRoom()
  assert.equal((await api(`/api/room/${roomHash}/delete`, { method: 'POST', body: { nonce: 'ghost', sig: 'x' } })).status, 401)
})

test('delete: 403 on bad signature', async () => {
  const { roomHash } = await createRoom()
  const ch = await api(`/api/room/${roomHash}/challenge`)
  const res = await api(`/api/room/${roomHash}/delete`, { method: 'POST', body: { nonce: ch.data.nonce, sig: 'deadbeef' } })
  assert.equal(res.status, 403)
})

test('delete: succeeds and wipes the room', async () => {
  const { roomHash, master, epoch, now } = await createRoom()
  const bundle = await encryptFor(epoch.public_key, now, { alias: 'a', text: 'bye', ts: Date.now() })
  await api(`/api/room/${roomHash}/message`, { method: 'POST', body: bundle })
  await api(`/api/room/${roomHash}/ping`, { method: 'POST', body: { session_id: 'd' } })

  const ch = await api(`/api/room/${roomHash}/challenge`)
  const sig = await master.sign(ch.data.challenge)
  const res = await api(`/api/room/${roomHash}/delete`, { method: 'POST', body: { nonce: ch.data.nonce, sig } })
  assert.equal(res.status, 200)
  assert.equal(res.data.destroyed, roomHash)
  assert.equal((await api(`/api/room/${roomHash}`)).status, 404)
})

// ---------------------------------------------------------------------------
// db singleton second-call path
// ---------------------------------------------------------------------------
test('db: concurrent requests reuse the singleton connection', async () => {
  const results = await Promise.all(Array.from({ length: 5 }, () => api('/api/room/nope-x')))
  for (const r of results) assert.equal(r.status, 404)
})
