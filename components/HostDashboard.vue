<template>
  <main class="mx-auto flex min-h-screen max-w-3xl flex-col px-4 sm:px-6">
    <!-- Status bar -->
    <header class="sticky top-0 z-10 -mx-4 border-b border-white/5 bg-obsidian-900/80 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6">
      <div class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          <NuxtLink to="/" class="font-mono text-sm font-semibold tracking-tight text-white shrink-0">
            sma-alt<span class="text-accent">.</span>
          </NuxtLink>

          <!-- Copyable truncated hash -->
          <button
            class="group flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 transition-colors hover:border-accent/40"
            :title="roomHash"
            @click="copyLink"
          >
            <span class="hash-pill">{{ truncate(roomHash) }}</span>
            <svg v-if="!copied" viewBox="0 0 24 24" class="h-3.5 w-3.5 text-slate-500 group-hover:text-accent" fill="none" stroke="currentColor" stroke-width="1.8">
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15V5a2 2 0 012-2h10" stroke-linecap="round" />
            </svg>
            <svg v-else viewBox="0 0 24 24" class="h-3.5 w-3.5 text-emerald-400" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>

        <div class="flex items-center gap-2 sm:gap-3">
          <!-- Presence counter -->
          <span class="badge border-accent/25 bg-accent/5 text-accent-soft">
            <span class="relative flex h-2 w-2">
              <span class="absolute inline-flex h-full w-full rounded-full bg-accent opacity-60 animate-ping"></span>
              <span class="relative inline-flex h-2 w-2 rounded-full bg-accent"></span>
            </span>
            {{ online }} peer{{ online === 1 ? '' : 's' }} active
          </span>

          <!-- Destroy -->
          <button class="btn-danger !px-3 !py-1.5 text-xs" :disabled="destroying" @click="confirmDestroy">
            <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M4 7h16M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2M6 7l1 13a2 2 0 002 2h6a2 2 0 002-2l1-13" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            {{ destroying ? 'Destroying…' : 'Destroy Room' }}
          </button>
        </div>
      </div>

      <!-- 7-day lifetime countdown bar -->
      <div class="mt-2.5 flex items-center gap-2">
        <div class="h-1 flex-1 overflow-hidden rounded-full bg-obsidian-500">
          <div class="h-full rounded-full bg-gradient-to-r from-accent-deep to-accent transition-all duration-1000" :style="{ width: lifePct + '%' }"></div>
        </div>
        <span class="font-mono text-[10px] text-slate-500">{{ remainingLabel }}</span>
      </div>
    </header>

    <!-- Connection state -->
    <div v-if="connection !== 'open'" class="mt-3">
      <span class="badge border-amber-500/30 bg-amber-500/5 text-amber-300">
        <span class="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse"></span>
        {{ connection === 'connecting' ? 'authenticating stream…' : 'reconnecting…' }}
      </span>
    </div>

    <!-- Message log -->
    <section ref="logEl" class="flex-1 space-y-3 overflow-y-auto py-5">
      <div v-if="messages.length === 0 && connection === 'open'" class="flex flex-col items-center justify-center py-24 text-center">
        <div class="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.03] ring-1 ring-white/5">
          <svg viewBox="0 0 24 24" class="h-7 w-7 text-slate-600" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M4 6h16v10a2 2 0 01-2 2H9l-5 4V6z" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <p class="mt-4 text-sm text-slate-400">No messages yet.</p>
        <p class="mt-1 text-xs text-slate-600">Share your room link — drops appear here, decrypted on this device only.</p>
        <button class="btn-ghost mt-5" @click="copyLink">{{ copied ? 'Link copied ✓' : 'Copy room link' }}</button>
      </div>

      <TransitionGroup name="slide" tag="div" class="space-y-3">
        <article
          v-for="m in messages"
          :id="`msg-${m.id}`"
          :key="m.id"
          class="card flex gap-3 p-4"
        >
          <!-- Mathematical soft-color avatar -->
          <div
            class="grid h-9 w-9 shrink-0 place-items-center rounded-lg font-mono text-xs font-semibold"
            :style="{
              backgroundColor: `hsl(${m.hue} 70% 18%)`,
              color: `hsl(${m.hue} 85% 70%)`,
              boxShadow: `0 0 0 1px hsl(${m.hue} 70% 30% / 0.6)`
            }"
          >
            {{ m.label }}
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-sm font-semibold" :style="{ color: `hsl(${m.hue} 80% 72%)` }">
                {{ m.alias }}
              </span>
              <span class="flex shrink-0 items-center gap-2">
                <time class="font-mono text-[10px] text-slate-500">{{ formatTime(m.ts) }}</time>
                <!-- Copy this message card to the clipboard as a PNG -->
                <button
                  data-share-exclude
                  class="text-slate-500 transition-colors hover:text-accent focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/60 rounded"
                  :title="sharedId === m.id ? 'Copied as image' : 'Copy message as image'"
                  @click="shareMessage(m)"
                >
                  <svg v-if="sharedId !== m.id" viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="1.8">
                    <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" stroke-linecap="round" stroke-linejoin="round" />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                  <svg v-else viewBox="0 0 24 24" class="h-3.5 w-3.5 text-emerald-400" fill="none" stroke="currentColor" stroke-width="2.2">
                    <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </span>
            </div>

            <p v-if="!m.undecryptable" class="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">{{ m.text }}</p>
            <p v-else class="mt-1 text-sm italic text-slate-500">
              🔒 Epoch key destroyed — this message can no longer be decrypted (forward secrecy).
            </p>
          </div>
        </article>
      </TransitionGroup>
    </section>

    <!-- Destroy confirmation -->
    <Teleport to="body">
      <Transition name="fade">
        <div v-if="showConfirm" class="fixed inset-0 z-50 grid place-items-center bg-obsidian-900/70 p-6 backdrop-blur-sm">
          <div class="card max-w-sm p-6 text-center shadow-glow-lg">
            <div class="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-rose-500/10 text-rose-400 ring-1 ring-rose-500/30">
              <svg viewBox="0 0 24 24" class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M12 9v4M12 17h.01M10.3 4.3L2.6 18a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.3a2 2 0 00-3.4 0z" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <h3 class="mt-4 text-lg font-semibold text-white">Destroy this room?</h3>
            <p class="mt-2 text-sm text-slate-400">
              All ciphertext, presence and epoch keys are wiped from the server and this device.
              This is irreversible.
            </p>
            <div class="mt-6 flex gap-3">
              <button class="btn-ghost flex-1" @click="showConfirm = false">Cancel</button>
              <button class="btn-danger flex-1" :disabled="destroying" @click="destroyRoom">
                {{ destroying ? 'Destroying…' : 'Destroy' }}
              </button>
            </div>
            <p v-if="destroyError" class="mt-3 text-xs text-rose-400">{{ destroyError }}</p>
          </div>
        </div>
      </Transition>
    </Teleport>
  </main>
</template>

<script setup lang="ts">
import { toBlob } from 'html-to-image'
import {
  decryptFromEpoch,
  signWithMaster,
  epochIdFor
} from '~/composables/useCrypto'
import { avatarForAlias } from '~/composables/useAvatar'
import {
  idbGetEpoch,
  idbListEpochs,
  idbDeleteEpoch,
  idbPutMessage,
  idbListMessages,
  idbPurgeRoom,
  type HostRoomRecord
} from '~/composables/useIdb'
import { usePresence } from '~/composables/usePresence'

const props = defineProps<{ roomHash: string; record: HostRoomRecord }>()
const router = useRouter()

interface UiMessage {
  id: number
  alias: string
  text: string
  ts: number
  hue: number
  label: string
  epoch_id: string
  undecryptable: boolean
}

const messages = ref<UiMessage[]>([])
const seen = new Set<number>()
const online = ref(0)
const connection = ref<'connecting' | 'open' | 'reconnecting'>('connecting')
const copied = ref(false)
const logEl = ref<HTMLElement | null>(null)

const showConfirm = ref(false)
const destroying = ref(false)
const destroyError = ref('')

usePresence(props.roomHash)

// --- 7-day lifetime bar ----------------------------------------------------
const now = ref(Date.now())
const createdMs = new Date(props.record.created_at).getTime()
const expiresMs = new Date(props.record.expires_at).getTime()
const lifePct = computed(() => {
  const pct = ((now.value - createdMs) / (expiresMs - createdMs)) * 100
  return Math.min(100, Math.max(0, pct))
})
const remainingLabel = computed(() => {
  const ms = Math.max(0, expiresMs - now.value)
  const d = Math.floor(ms / 86_400_000)
  const h = Math.floor((ms % 86_400_000) / 3_600_000)
  if (d > 0) return `${d}d ${h}h left`
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return `${h}h ${m}m left`
})

// --- decryption ------------------------------------------------------------
/**
 * Parse SQLite's `CURRENT_TIMESTAMP` format ("YYYY-MM-DD HH:MM:SS", UTC but
 * without a zone marker) into epoch millis; bare Date.parse would read it as
 * local time.
 */
function serverTs(createdAt?: string): number {
  if (!createdAt) return Date.now()
  const t = Date.parse(createdAt.includes('T') ? createdAt : createdAt.replace(' ', 'T') + 'Z')
  return Number.isNaN(t) ? Date.now() : t
}

async function ingestRow(row: {
  id: number
  epoch_id: string
  ephemeral_pubkey: string
  encrypted_payload: string
  created_at?: string
}) {
  if (seen.has(row.id)) return
  seen.add(row.id)

  let ui: UiMessage

  const ep = await idbGetEpoch(props.roomHash, row.epoch_id)
  if (!ep) {
    const { hue, label } = avatarForAlias('unknown')
    ui = { id: row.id, alias: 'unknown', text: '', ts: serverTs(row.created_at), hue, label, epoch_id: row.epoch_id, undecryptable: true }
  } else {
    try {
      const plain = await decryptFromEpoch(
        ep.privateKey,
        row.ephemeral_pubkey,
        row.encrypted_payload,
        row.epoch_id
      )
      const alias = String(plain.alias || 'anonymous').slice(0, 60)
      const { hue, label } = avatarForAlias(alias)
      ui = {
        id: row.id,
        alias,
        text: String(plain.text || ''),
        ts: Number(plain.ts) || serverTs(row.created_at),
        hue,
        label,
        epoch_id: row.epoch_id,
        undecryptable: false
      }
      // Cache plaintext locally so reloads are instant & survive epoch wipes.
      await idbPutMessage({
        key: `${props.roomHash}:${row.id}`,
        room_hash: props.roomHash,
        id: row.id,
        alias: ui.alias,
        text: ui.text,
        ts: ui.ts,
        ephemeral_pubkey: row.ephemeral_pubkey,
        epoch_id: row.epoch_id
      })
    } catch {
      const { hue, label } = avatarForAlias('unknown')
      ui = { id: row.id, alias: 'unknown', text: '', ts: serverTs(row.created_at), hue, label, epoch_id: row.epoch_id, undecryptable: true }
    }
  }

  insertSorted(ui)
}

function insertSorted(ui: UiMessage) {
  const arr = messages.value
  // Newest first: descending ts, ties broken by descending id.
  let i = arr.length
  while (i > 0 && (arr[i - 1].ts < ui.ts || (arr[i - 1].ts === ui.ts && arr[i - 1].id < ui.id))) i--
  arr.splice(i, 0, ui)
  // New messages land at the top; keep the view pinned there unless the user
  // has scrolled down into history.
  const atTop = logEl.value ? logEl.value.scrollTop < 120 : true
  if (atTop) nextTick(() => logEl.value?.scrollTo({ top: 0, behavior: 'smooth' }))
}

// --- SSE stream with challenge-response + auto-reconnect --------------------
let es: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let backoff = 1000
let closedByUs = false

async function connect() {
  try {
    connection.value = es ? 'reconnecting' : 'connecting'
    const { nonce, challenge } = (await $fetch(
      `/api/room/${props.roomHash}/challenge`
    )) as { nonce: string; challenge: string }
    const sig = await signWithMaster(props.record.masterPrivateKey, challenge)

    es = new EventSource(
      `/api/room/${props.roomHash}/stream?nonce=${nonce}&sig=${encodeURIComponent(sig)}`
    )

    es.onopen = () => {
      connection.value = 'open'
      backoff = 1000
    }
    es.addEventListener('backlog', async (e) => {
      try {
        const rows = JSON.parse((e as MessageEvent).data)
        for (const row of rows) await ingestRow(row)
      } catch {
        /* malformed frame — ignore, stream stays open */
      }
    })
    es.addEventListener('message', (e) => {
      // ingestRow is async; guard the parse and the promise so a malformed
      // frame or IDB error can't become an unhandled rejection.
      try {
        ingestRow(JSON.parse((e as MessageEvent).data)).catch(() => {})
      } catch {
        /* ignore malformed message frame */
      }
    })
    es.addEventListener('presence', (e) => {
      try {
        online.value = JSON.parse((e as MessageEvent).data).online
      } catch {
        /* ignore malformed presence frame */
      }
    })
    es.onerror = () => {
      es?.close()
      es = null
      if (closedByUs) return
      connection.value = 'reconnecting'
      scheduleReconnect()
    }
  } catch {
    scheduleReconnect()
  }
}

function scheduleReconnect() {
  if (closedByUs || reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connect()
  }, backoff)
  backoff = Math.min(backoff * 2, 15_000)
}

// --- forward secrecy: destroy epoch private keys older than 48h ------------
async function reapOldEpochs() {
  const cutoff = epochIdFor(new Date(Date.now() - 48 * 3600_000))
  const epochs = await idbListEpochs(props.roomHash)
  for (const e of epochs) {
    // epoch_id strings are lexically ordered (YYYY-MM-DD-HH), so a string
    // compare is a valid chronological compare.
    if (e.epoch_id < cutoff) await idbDeleteEpoch(props.roomHash, e.epoch_id)
  }
}

// --- destroy room ----------------------------------------------------------
function confirmDestroy() {
  showConfirm.value = true
}
async function destroyRoom() {
  destroying.value = true
  destroyError.value = ''
  try {
    const { nonce, challenge } = (await $fetch(
      `/api/room/${props.roomHash}/challenge`
    )) as { nonce: string; challenge: string }
    const sig = await signWithMaster(props.record.masterPrivateKey, challenge)
    await $fetch(`/api/room/${props.roomHash}/delete`, { method: 'POST', body: { nonce, sig } })
  } catch (e: any) {
    const status = e?.statusCode ?? e?.status ?? e?.response?.status
    if (status !== 404) {
      destroyError.value = e?.data?.statusMessage || e?.message || 'Failed to destroy room.'
      destroying.value = false
      return
    }
    // 404: the server already forgot this room (expired, destroyed elsewhere,
    // or erased) — still wipe the local keys and cache below.
  }

  closedByUs = true
  es?.close()
  await idbPurgeRoom(props.roomHash)
  await router.push('/')
}

// --- share message as image --------------------------------------------------
const sharedId = ref<number | null>(null)
let shareTimer: ReturnType<typeof setTimeout> | null = null

function renderMessagePng(node: HTMLElement): Promise<Blob> {
  return toBlob(node, {
    // The card background is translucent over the page; bake in solid obsidian
    // so the PNG looks right pasted onto any surface.
    backgroundColor: '#0f131a',
    pixelRatio: 2,
    // Valueless data attributes read back as '' (falsy), so test for the
    // attribute's presence rather than its value.
    filter: (el) => !(el as HTMLElement).hasAttribute?.('data-share-exclude')
  }).then((b) => {
    if (!b) throw new Error('image render failed')
    return b
  })
}

async function shareMessage(m: UiMessage) {
  const node = document.getElementById(`msg-${m.id}`)
  if (!node) return
  try {
    // Hand the ClipboardItem the *promise* — Safari only allows the write if
    // it is constructed synchronously within the user gesture.
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': renderMessagePng(node) })
    ])
  } catch {
    // Clipboard images unsupported (or denied) — fall back to a download.
    try {
      const blob = await renderMessagePng(node)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `sma-alt-message-${m.id}.png`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      return
    }
  }
  sharedId.value = m.id
  if (shareTimer) clearTimeout(shareTimer)
  shareTimer = setTimeout(() => (sharedId.value = null), 1800)
}

// --- utilities -------------------------------------------------------------
async function copyLink() {
  try {
    await navigator.clipboard.writeText(`${location.origin}/room/${props.roomHash}`)
    copied.value = true
    setTimeout(() => (copied.value = false), 1800)
  } catch {
    /* clipboard may be blocked; ignore */
  }
}
function truncate(h: string) {
  return h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h
}
function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// --- lifecycle -------------------------------------------------------------
let clockTimer: ReturnType<typeof setInterval>
let reapTimer: ReturnType<typeof setInterval>

onMounted(async () => {
  // Paint cached plaintext instantly (survives epoch-key destruction).
  const cached = await idbListMessages(props.roomHash)
  for (const c of cached.sort((a, b) => b.ts - a.ts)) {
    if (seen.has(c.id)) continue
    seen.add(c.id)
    const { hue, label } = avatarForAlias(c.alias)
    insertSorted({
      id: c.id, alias: c.alias, text: c.text, ts: c.ts, hue, label, epoch_id: c.epoch_id, undecryptable: false
    })
  }

  await reapOldEpochs()
  connect()

  clockTimer = setInterval(() => (now.value = Date.now()), 30_000)
  reapTimer = setInterval(reapOldEpochs, 30 * 60_000)
})

onBeforeUnmount(() => {
  closedByUs = true
  es?.close()
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (shareTimer) clearTimeout(shareTimer)
  clearInterval(clockTimer)
  clearInterval(reapTimer)
})
</script>

<style scoped>
.slide-enter-active {
  transition: all 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}
.slide-enter-from {
  opacity: 0;
  transform: translateY(10px) scale(0.985);
}
.slide-move {
  transition: transform 0.3s ease;
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
