/**
 * Anonymous presence heartbeat. Generates a random session_id that lives only
 * in this tab's memory (never persisted, never derived from IP) and pings the
 * room every 20 seconds so the host's online-peer counter stays live.
 */
export function usePresence(roomHash: string) {
  const sessionId = crypto.randomUUID()
  let timer: ReturnType<typeof setInterval> | null = null

  const ping = async () => {
    try {
      await $fetch(`/api/room/${roomHash}/ping`, {
        method: 'POST',
        body: { session_id: sessionId }
      })
    } catch {
      /* presence is best-effort; ignore transient failures */
    }
  }

  const start = () => {
    if (timer) return
    ping()
    timer = setInterval(ping, 20_000)
  }

  const stop = () => {
    if (timer) clearInterval(timer)
    timer = null
  }

  onMounted(start)
  onBeforeUnmount(stop)

  return { sessionId, start, stop }
}
