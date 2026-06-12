<template>
  <ClientOnly>
    <div v-if="role === 'loading'" class="flex min-h-screen items-center justify-center">
      <div class="flex items-center gap-3 text-slate-400">
        <span class="h-2 w-2 animate-ping rounded-full bg-accent"></span>
        <span class="font-mono text-sm">checking local vault…</span>
      </div>
    </div>

    <HostDashboard v-else-if="role === 'host'" :room-hash="hash" :record="record!" />
    <SenderView v-else :room-hash="hash" />

    <template #fallback>
      <div class="flex min-h-screen items-center justify-center">
        <span class="font-mono text-sm text-slate-500">loading…</span>
      </div>
    </template>
  </ClientOnly>
</template>

<script setup lang="ts">
import { idbGetRoom, type HostRoomRecord } from '~/composables/useIdb'

const route = useRoute()
const hash = computed(() => route.params.hash as string)

const role = ref<'loading' | 'host' | 'sender'>('loading')
const record = ref<HostRoomRecord | null>(null)

onMounted(async () => {
  // The room route is dual-purpose: if this browser holds the host private key
  // for this hash, render the Host Dashboard; otherwise the anonymous Sender.
  try {
    const r = await idbGetRoom(hash.value)
    if (r) {
      record.value = r
      role.value = 'host'
    } else {
      role.value = 'sender'
    }
  } catch {
    role.value = 'sender'
  }
})
</script>
