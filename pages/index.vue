<template>
  <main class="relative mx-auto flex min-h-screen max-w-5xl flex-col px-6">
    <!-- Header -->
    <header class="flex items-center justify-between py-7">
      <div class="flex items-center gap-2.5">
        <span class="grid h-9 w-9 place-items-center rounded-xl bg-accent/10 ring-1 ring-accent/30">
          <svg viewBox="0 0 24 24" class="h-5 w-5 text-accent" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M12 3l7 3v5c0 4.4-3 8.4-7 9.5C8 19.4 5 15.4 5 11V6l7-3z" stroke-linejoin="round" />
            <circle cx="12" cy="10.5" r="1.8" fill="currentColor" stroke="none" />
            <path d="M12 12v3.2" stroke-linecap="round" />
          </svg>
        </span>
        <span class="font-mono text-lg font-semibold tracking-tight text-white">sma-alt<span class="text-accent">.</span></span>
      </div>
      <a
        href="https://github.com/samasend/sma-alt"
        target="_blank"
        rel="noopener"
        class="badge border-white/10 text-slate-400 hover:text-accent-soft transition-colors"
      >
        zero-knowledge · open source
      </a>
    </header>

    <!-- Hero -->
    <section class="flex flex-1 flex-col items-center justify-center py-10 text-center">
      <span class="badge border-accent/30 bg-accent/5 text-accent-soft">
        <span class="h-1.5 w-1.5 rounded-full bg-accent animate-pulse"></span>
        end-to-end encrypted · server is blind
      </span>

      <h1 class="mt-6 text-balance text-5xl font-semibold leading-[1.05] tracking-tight text-white sm:text-6xl">
        A fleeting, anonymous<br />
        <span class="text-accent text-glow">secure drop-box.</span>
      </h1>

      <p class="mt-5 max-w-xl text-pretty text-base leading-relaxed text-slate-400">
        Spin up a room whose keys never leave your browser. Anyone with the link can drop
        an encrypted message; only you can read it. The server only ever sees ciphertext —
        rooms vanish after 7 days.
      </p>

      <!-- Action cards -->
      <div class="mt-12 grid w-full max-w-3xl gap-5 sm:grid-cols-2">
        <!-- Generate -->
        <button
          class="card group relative overflow-hidden p-7 text-left transition-all duration-300 hover:border-accent/40 hover:shadow-glow disabled:hover:border-white/5 disabled:hover:shadow-none"
          :disabled="generating"
          @click="generateRoom"
        >
          <div class="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-accent/10 blur-2xl transition-opacity group-hover:opacity-100 opacity-40"></div>
          <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent ring-1 ring-accent/20">
            <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M12 5v14M5 12h14" stroke-linecap="round" />
            </svg>
          </div>

          <!-- Smooth text transition during generation -->
          <Transition name="fade" mode="out-in">
            <div v-if="!generating" key="idle" class="mt-5">
              <h2 class="text-lg font-semibold text-white">Generate Secure Room</h2>
              <p class="mt-1.5 text-sm text-slate-400">
                Forge a fresh asymmetric keypair locally and get a private link to share.
              </p>
            </div>
            <div v-else key="busy" class="mt-5">
              <h2 class="font-mono text-lg font-semibold text-accent animate-flicker">{{ phase }}</h2>
              <p class="mt-1.5 text-sm text-slate-400">{{ phaseDetail }}</p>
              <div class="mt-3 h-1 w-full overflow-hidden rounded-full bg-obsidian-500">
                <div class="h-full rounded-full bg-accent transition-all duration-200" :style="{ width: progress + '%' }"></div>
              </div>
            </div>
          </Transition>
        </button>

        <!-- Join -->
        <div class="card p-7 text-left">
          <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-white/5 text-slate-300 ring-1 ring-white/10">
            <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M9 7H6a3 3 0 00-3 3v4a3 3 0 003 3h3M15 7h3a3 3 0 013 3v4a3 3 0 01-3 3h-3M8 12h8" stroke-linecap="round" />
            </svg>
          </div>
          <h2 class="mt-5 text-lg font-semibold text-white">Join Existing Room</h2>
          <p class="mt-1.5 text-sm text-slate-400">Paste a room link or hash to drop an encrypted message.</p>
          <form class="mt-4 flex gap-2" @submit.prevent="joinRoom">
            <input
              v-model="joinInput"
              class="input flex-1 font-mono text-xs"
              placeholder="room link or hash…"
              spellcheck="false"
              autocomplete="off"
            />
            <button type="submit" class="btn-ghost shrink-0" :disabled="!joinInput.trim()">Enter</button>
          </form>
          <p v-if="joinError" class="mt-2 text-xs text-rose-400">{{ joinError }}</p>
        </div>
      </div>

      <p v-if="error" class="mt-6 text-sm text-rose-400">{{ error }}</p>

      <!-- Rooms hosted from this browser (keys live in local IndexedDB only) -->
      <ClientOnly>
        <div v-if="myRooms.length" class="mt-12 w-full max-w-3xl text-left">
          <h2 class="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
            <svg viewBox="0 0 24 24" class="h-3.5 w-3.5 text-accent" fill="none" stroke="currentColor" stroke-width="1.8">
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d="M8 11V8a4 4 0 018 0v3" stroke-linecap="round" />
            </svg>
            Your rooms
            <span class="text-slate-600 normal-case">— keys held by this browser</span>
          </h2>
          <ul class="space-y-2">
            <li v-for="r in myRooms" :key="r.room_hash">
              <NuxtLink
                :to="`/room/${r.room_hash}`"
                class="card group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:border-accent/40"
              >
                <span class="hash-pill truncate">{{ truncateHash(r.room_hash) }}</span>
                <span class="flex shrink-0 items-center gap-3">
                  <span class="font-mono text-[10px] text-slate-500">{{ remainingFor(r) }}</span>
                  <svg viewBox="0 0 24 24" class="h-4 w-4 text-slate-600 transition-colors group-hover:text-accent" fill="none" stroke="currentColor" stroke-width="1.8">
                    <path d="M9 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </div>
      </ClientOnly>
    </section>

    <!-- Footer -->
    <footer class="grid grid-cols-1 gap-3 py-8 text-xs text-slate-500 sm:grid-cols-3">
      <Feature title="Non-extractable keys" detail="Private keys are minted in-browser and can't be exported, even by injected script." />
      <Feature title="Hourly key ratchet" detail="Each hour gets its own epoch keypair; old keys are destroyed for forward secrecy." />
      <Feature title="Self-erasing" detail="Messages expire in 48h, rooms in 7 days, then the disk pages are VACUUM-wiped." />
    </footer>
  </main>
</template>

<script setup lang="ts">
import {
  generateMasterKeypair,
  generateEpochKeypairs,
  epochRange
} from '~/composables/useCrypto'
import {
  idbPutRoom,
  idbPutEpoch,
  idbListRooms,
  idbPurgeRoom,
  type HostRoomRecord
} from '~/composables/useIdb'

const ROOM_LIFETIME_HOURS = 24 * 7 // pre-publish epoch keys for the full 7-day room life

const router = useRouter()

const generating = ref(false)
const progress = ref(0)
const phase = ref('')
const phaseDetail = ref('')
const error = ref('')

const joinInput = ref('')
const joinError = ref('')

// --- rooms this browser hosts (private keys in IndexedDB) -------------------
const myRooms = ref<HostRoomRecord[]>([])

onMounted(async () => {
  try {
    const rooms = await idbListRooms()
    const nowMs = Date.now()
    let live: HostRoomRecord[] = []
    for (const r of rooms) {
      // Self-erase: the server already dropped expired rooms, so purge their
      // local keys and cached plaintext instead of listing dead links.
      if (new Date(r.expires_at).getTime() <= nowMs) await idbPurgeRoom(r.room_hash)
      else live.push(r)
    }

    // The server is the source of truth for existence: rooms destroyed from
    // another device or erased server-side get purged locally too. One bulk
    // request checks them all; on network failure we keep the local list
    // rather than wrongly wiping keys.
    if (live.length) {
      try {
        const existing = new Set<string>()
        // The endpoint caps a request at 100 hashes; chunk just in case.
        for (let i = 0; i < live.length; i += 100) {
          const res = (await $fetch('/api/room/check', {
            method: 'POST',
            body: { hashes: live.slice(i, i + 100).map((r) => r.room_hash) }
          })) as { existing: string[] }
          for (const h of res.existing) existing.add(h)
        }
        const gone = live.filter((r) => !existing.has(r.room_hash))
        for (const r of gone) await idbPurgeRoom(r.room_hash)
        live = live.filter((r) => existing.has(r.room_hash))
      } catch {
        /* offline or server unreachable — show the local list as-is */
      }
    }

    live.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    myRooms.value = live
  } catch {
    /* IndexedDB unavailable — just skip the list */
  }
})

function truncateHash(h: string) {
  return h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-8)}` : h
}

function remainingFor(r: HostRoomRecord) {
  const ms = Math.max(0, new Date(r.expires_at).getTime() - Date.now())
  const d = Math.floor(ms / 86_400_000)
  const h = Math.floor((ms % 86_400_000) / 3_600_000)
  return d > 0 ? `${d}d ${h}h left` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m left`
}

async function generateRoom() {
  if (generating.value) return
  generating.value = true
  progress.value = 0
  error.value = ''

  try {
    // 1) Master identity keypair (ECDSA) — derives the room hash.
    phase.value = 'forging identity keypair…'
    phaseDetail.value = 'ECDSA P-256 · non-extractable'
    await nextTick()
    const master = await generateMasterKeypair()
    progress.value = 5

    // 2) Pre-generate the hourly epoch keypairs for the room's lifetime.
    phase.value = 'spinning up key ratchet…'
    phaseDetail.value = 'one ECDH epoch key per hour'
    await nextTick()
    const epochIds = epochRange(ROOM_LIFETIME_HOURS)
    const epochs = await generateEpochKeypairs(
      master.keyPair.privateKey,
      epochIds,
      (done, total) => {
        progress.value = 5 + Math.round((done / total) * 80)
        phaseDetail.value = `epoch ${done} / ${total}`
      }
    )

    // 3) Register the room with the untrusted server (public material only).
    phase.value = 'registering room…'
    phaseDetail.value = 'publishing public keys'
    await nextTick()
    const res = (await $fetch('/api/room/create', {
      method: 'POST',
      body: {
        public_key: master.publicKeyB64,
        epochs: epochs.map((e) => ({ epoch_id: e.epoch_id, public_key: e.public_key, sig: e.sig }))
      }
    })) as { room_hash: string }
    progress.value = 92

    // 4) Persist host secrets to IndexedDB (private keys never hit the wire).
    phase.value = 'sealing private keys…'
    phaseDetail.value = 'IndexedDB · local only'
    await nextTick()
    const now = new Date()
    await idbPutRoom({
      room_hash: master.roomHash,
      publicKeyB64: master.publicKeyB64,
      masterPrivateKey: master.keyPair.privateKey,
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + ROOM_LIFETIME_HOURS * 3600_000).toISOString()
    })
    for (const e of epochs) {
      await idbPutEpoch({
        key: `${master.roomHash}:${e.epoch_id}`,
        room_hash: master.roomHash,
        epoch_id: e.epoch_id,
        privateKey: e.privateKey
      })
    }
    progress.value = 100

    phase.value = 'room secured ✓'
    await new Promise((r) => setTimeout(r, 350))
    await router.push(`/room/${res.room_hash}`)
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || 'Failed to generate room.'
    generating.value = false
  }
}

function joinRoom() {
  joinError.value = ''
  const raw = joinInput.value.trim()
  // Accept a full URL, a /room/<hash> path, or a bare hash.
  let hash = raw
  const match = raw.match(/room\/([^/?#\s]+)/)
  if (match) hash = match[1]
  if (!/^[A-Za-z0-9_-]{16,}$/.test(hash)) {
    joinError.value = 'That doesn’t look like a valid room hash.'
    return
  }
  router.push(`/room/${hash}`)
}
</script>

<script lang="ts">
// Tiny presentational helper kept local to the landing page.
export default {}
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.fade-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
