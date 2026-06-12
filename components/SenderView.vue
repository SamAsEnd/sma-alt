<template>
  <main class="mx-auto flex min-h-screen max-w-2xl flex-col px-6">
    <header class="flex items-center justify-between py-6">
      <NuxtLink to="/" class="font-mono text-base font-semibold tracking-tight text-white">
        sma-alt<span class="text-accent">.</span>
      </NuxtLink>
      <span class="badge border-white/10 text-slate-400">
        <span class="h-1.5 w-1.5 rounded-full bg-accent"></span>
        incognito drop
      </span>
    </header>

    <section class="flex flex-1 flex-col justify-center py-8">
      <!-- Loading / error gates -->
      <div v-if="state === 'loading'" class="text-center text-slate-400">
        <span class="font-mono text-sm">verifying room keys…</span>
      </div>

      <div v-else-if="state === 'error'" class="card p-8 text-center">
        <p class="text-rose-400">{{ error }}</p>
        <NuxtLink to="/" class="btn-ghost mt-6">Go home</NuxtLink>
      </div>

      <!-- Compose -->
      <div v-else>
        <div class="mb-6 text-center">
          <h1 class="text-2xl font-semibold text-white">Drop an encrypted message</h1>
          <p class="mt-2 inline-flex items-center gap-2 text-sm text-slate-400">
            <svg viewBox="0 0 24 24" class="h-4 w-4 text-accent" fill="none" stroke="currentColor" stroke-width="1.8">
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d="M8 11V8a4 4 0 018 0v3" stroke-linecap="round" />
            </svg>
            Encrypted in your browser for
            <span class="hash-pill">{{ truncate(roomHash) }}</span>
          </p>
        </div>

        <form class="card p-6" @submit.prevent="send">
          <label class="mb-2 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Alias <span class="text-slate-600">(optional)</span>
          </label>
          <input
            v-model="alias"
            class="input mb-4"
            maxlength="40"
            placeholder="anonymous"
            spellcheck="false"
            autocomplete="off"
          />

          <label class="mb-2 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Message
          </label>
          <textarea
            v-model="text"
            rows="6"
            class="input resize-none"
            :class="{ 'ring-2 ring-accent/40': text.length }"
            placeholder="Type something only the host can read…"
            maxlength="4000"
          ></textarea>

          <div class="mt-2 flex items-center justify-between text-xs text-slate-500">
            <span>{{ text.length }} / 4000</span>
            <span class="inline-flex items-center gap-1.5">
              <span class="h-1.5 w-1.5 rounded-full bg-accent"></span>
              epoch {{ epoch?.epoch_id }}
            </span>
          </div>

          <button
            type="submit"
            class="btn-primary mt-5 w-full text-base"
            :class="sent ? '!bg-emerald-400' : ''"
            :disabled="!text.trim() || sending"
          >
            <template v-if="sent">
              <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.5">
                <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              Payload delivered
            </template>
            <template v-else-if="sending">Encrypting…</template>
            <template v-else>Send Encrypted Payload</template>
          </button>

          <p v-if="sendError" class="mt-3 text-center text-xs text-rose-400">{{ sendError }}</p>
        </form>

        <p class="mt-6 text-center text-xs leading-relaxed text-slate-600">
          Your message is sealed with a one-time key and the host's current hourly epoch key.
          The server stores only ciphertext — it can never read what you wrote.
        </p>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import {
  encryptForEpoch,
  verifyWithMaster,
  bufToB64url,
  b64urlToBuf
} from '~/composables/useCrypto'
import { usePresence } from '~/composables/usePresence'

const props = defineProps<{ roomHash: string }>()

interface RoomInfo {
  room_hash: string
  public_key: string
  epoch: { epoch_id: string; public_key: string; sig: string } | null
}

const state = ref<'loading' | 'ready' | 'error'>('loading')
const error = ref('')
const masterPubKey = ref('')
const epoch = ref<RoomInfo['epoch']>(null)

const alias = ref('')
const text = ref('')
const sending = ref(false)
const sent = ref(false)
const sendError = ref('')
let sentTimer: ReturnType<typeof setTimeout> | null = null

usePresence(props.roomHash)

onBeforeUnmount(() => {
  if (sentTimer) clearTimeout(sentTimer)
})

onMounted(async () => {
  try {
    const info = (await $fetch(`/api/room/${props.roomHash}`)) as RoomInfo

    // Trust the URL hash, not the server: the returned master key must hash
    // to the room hash, and the epoch key must be signed by that master key.
    const digest = await crypto.subtle.digest('SHA-256', b64urlToBuf(info.public_key))
    if (bufToB64url(digest) !== props.roomHash) {
      throw new Error('Server returned a key that does not match this room hash.')
    }
    if (!info.epoch) {
      throw new Error('No active epoch key for this hour. The room may be expired.')
    }
    const sigOk = await verifyWithMaster(
      info.public_key,
      info.epoch.sig,
      `${info.epoch.epoch_id}:${info.epoch.public_key}`
    )
    if (!sigOk) throw new Error('Epoch key signature failed verification — aborting.')

    masterPubKey.value = info.public_key
    epoch.value = info.epoch
    state.value = 'ready'
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.message || 'Room not found.'
    state.value = 'error'
  }
})

async function send() {
  if (!text.value.trim() || !epoch.value || sending.value) return
  sending.value = true
  sendError.value = ''
  try {
    const bundle = await encryptForEpoch(epoch.value.public_key, epoch.value.epoch_id, {
      alias: alias.value.trim() || 'anonymous',
      text: text.value.trim(),
      ts: Date.now()
    })
    await $fetch(`/api/room/${props.roomHash}/message`, { method: 'POST', body: bundle })

    sent.value = true
    text.value = ''
    if (sentTimer) clearTimeout(sentTimer)
    sentTimer = setTimeout(() => (sent.value = false), 2200)
  } catch (e: any) {
    sendError.value = e?.data?.statusMessage || e?.message || 'Failed to send.'
  } finally {
    sending.value = false
  }
}

function truncate(h: string) {
  return h.length > 16 ? `${h.slice(0, 8)}…${h.slice(-6)}` : h
}
</script>
