# sma-alt.

> A zero-knowledge, asymmetric-encrypted, asynchronous anonymous chatroom — a
> fleeting secure drop-box where the server only ever sees ciphertext.

A **Host** creates a room entirely client-side by generating an asymmetric
keypair; the hash of the public key is the `room_hash` in `/room/:room_hash`.
Anonymous **Senders** drop messages encrypted with a hybrid (ECIES) scheme.
The server is **untrusted**: it never handles a private key or a byte of
plaintext — only public keys, hashes, and opaque encrypted payloads.

Built with **Nuxt 3** (Nitro), **Tailwind CSS**, **better-sqlite3**, and the
native **Web Crypto API**.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
# production
npm run build && node .output/server/index.mjs
```

The SQLite database is created automatically at `.data/sma-alt.db` (git-ignored).

### Tests

```bash
npm run build                          # the e2e suite runs against the built server
npm test                               # fast e2e suite (server must be running)
npm run test:coverage                  # boot server + e2e suite + c8 report (~10s)
COVERAGE_SLOW=1 npm run test:coverage  # full run incl. timer paths — 100% coverage (~60s)
```

The coverage harness (`test/run-coverage.mjs`) seeds stale/expired rows so the
cleanup plugin's sweep branches execute, boots the built Nitro server under
`NODE_V8_COVERAGE`, drives every endpoint (including SSE auth, replay rejection
and challenge expiry) with `node:test`, and renders a c8 report source-mapped
back to `server/**`. The slow mode waits out the 20s SSE keep-alive and 30s
challenge-GC timers and does a second boot with the default challenge TTL,
reaching **100% statement / branch / function / line** coverage of the server.

---

## How it works

### Roles & routing
`/pages/room/[hash].vue` is dual-purpose. On mount it checks IndexedDB: if this
browser holds the **host private key** for that hash it renders the **Host
Dashboard**, otherwise the anonymous **Sender View**.

### Cryptography (Web Crypto API, no external crypto libs)

| Purpose | Key | Notes |
| --- | --- | --- |
| Host identity / auth | **ECDSA P-256** | Master keypair. `room_hash = base64url(SHA-256(rawPublicKey))`. Signs challenges & epoch keys. |
| Per-hour ratchet | **ECDH P-256** | One "epoch" keypair per UTC hour (`YYYY-MM-DD-HH`). |
| Per-message secrecy | **ECDH → HKDF-SHA256 → AES-GCM-256** | Sender ephemeral key + epoch key → fresh symmetric key. |

- **Non-extractable keys.** All private keys are generated with
  `extractable: false`, so they can be *used* (sign / derive) but never exported
  to raw bytes — even by injected XSS script. They are persisted across reloads
  as `CryptoKey` objects in IndexedDB via structured clone.
- **Hybrid per-message encryption (ECIES).** Each sender generates a one-time
  ephemeral ECDH keypair, runs ECDH against the host's current epoch public key,
  derives a fresh AES-GCM-256 key via HKDF (salt = `epoch_id`), and ships
  `{ ephemeral_pubkey, iv‖ciphertext }`. The host re-derives the same key from
  its epoch **private** key and the bundled ephemeral public key.
- **Forward secrecy via a time-sliced ratchet.** As the clock passes 48h beyond
  an epoch, the host **destroys that epoch's private key** from IndexedDB. Past
  ciphertext for that hour becomes permanently undecryptable, even on the host's
  own device. Decrypted plaintext the host has already read is cached locally so
  the visible log survives the wipe.

#### A note on "non-interactive" derivation
True non-interactive HD derivation of *public* keys requires elliptic-curve
point arithmetic, which `crypto.subtle` does not expose. To keep the room fully
**asynchronous** (the host can be offline while senders drop messages) we
instead **pre-publish** the epoch public keys: at room creation the host
generates one ECDH keypair per hour for the room's 7-day life, signs each public
key with the master key, and publishes the public halves. Senders fetch the
current epoch's signed public key and verify the signature against the master
key whose hash is in the URL — so a malicious server cannot substitute its own
key. The private halves never leave the browser and are destroyed on schedule.

### Challenge-response host auth
Opening the host SSE stream or deleting a room requires proving ownership of the
master private key without ever sending it:

1. `GET /api/room/:hash/challenge` → a single-use, short-lived random challenge.
2. The host signs it with the master ECDSA key.
3. The server verifies the signature against the stored master public key and
   burns the challenge (anti-replay).

`EventSource` can't set headers, so the stream passes `?nonce=…&sig=…`.

---

## API

| Method & path | Purpose |
| --- | --- |
| `POST /api/room/create` | Register a room: master public key + signed epoch public keys. |
| `POST /api/room/check` | Bulk existence check: `{ hashes: [...] }` → `{ existing: [...] }` (max 100). Lets hosts prune locally-stored rooms the server has forgotten. |
| `GET  /api/room/:hash` | Public room descriptor for senders (master key + current epoch key). |
| `POST /api/room/:hash/message` | Drop an encrypted bundle `{ epoch_id, ephemeral_pubkey, encrypted_payload }`. |
| `POST /api/room/:hash/ping` | Presence heartbeat (random per-tab `session_id`, every 20s). |
| `GET  /api/room/:hash/challenge` | Issue a challenge for the host handshake. |
| `GET  /api/room/:hash/stream` | Authenticated SSE: backlog, live messages, online-peer count. |
| `POST /api/room/:hash/delete` | Manual room destruction (challenge-response gated) + `VACUUM`. |

### Database (SQLite)
`rooms`, `messages`, `presence`, and `epoch_keys` (pre-published epoch **public**
keys + their master signatures). Every stored column is a hash, a public key, or
opaque ciphertext.

### Background scheduler
`server/plugins/cleanup.ts` runs on boot and hourly: hard-deletes messages older
than **48h**, drops rooms past their **7-day** `expires_at` (cascading their
data), wipes stale presence rows, and runs `VACUUM` to physically erase freed
pages from disk.

---

## Project layout

```
server/
  api/room/                create · [hash]/{index,message,ping,challenge,stream,delete}
  plugins/cleanup.ts       hourly self-erasing janitor
  utils/                   db · crypto verify · epoch · event bus · challenges · encoding
composables/
  useCrypto.ts             all Web Crypto operations (keygen, ECIES, signing)
  useIdb.ts                IndexedDB vault for private keys + decrypted cache
  usePresence.ts           anonymous heartbeat
pages/
  index.vue                landing + room generation
  room/[hash].vue          dual-purpose host / sender router
components/
  HostDashboard.vue        status bar, live log, soft-color avatars, destroy flow
  SenderView.vue           incognito compose + encrypt
```

---

## Security model & limitations

- The server is **honest-but-curious** and learns only ciphertext, public keys,
  message timing, and coarse presence counts. It cannot read messages.
- Senders verify the master key against the URL hash and verify epoch-key
  signatures, defeating a key-substitution MITM by the server.
- This is a demonstration of a zero-knowledge architecture, **not** an audited
  product. Notably: metadata (timing, payload sizes, room lifetime) is visible
  to the server, and post-compromise *backward* secrecy is bounded because the
  full set of epoch private keys is pre-generated on the host device.

## License
MIT — see [LICENSE](./LICENSE).
