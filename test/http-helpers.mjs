export const BASE = process.env.BASE_URL || 'http://localhost:3000'

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  })
  let data = null
  const text = await res.text()
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

/**
 * Open an SSE stream and collect parsed events until `predicate(events)` is
 * satisfied or the timeout elapses. Returns the collected events and a handle
 * to the AbortController so the caller can interleave other requests.
 */
export function openStream(path, { onEvent } = {}) {
  const ac = new AbortController()
  const events = []
  const ready = fetch(`${BASE}${path}`, { headers: { accept: 'text/event-stream' }, signal: ac.signal })

  const start = ready.then(async (res) => {
    if (res.status !== 200) {
      ac.abort()
      return { status: res.status, events }
    }
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const parts = buf.split('\n\n')
        buf = parts.pop()
        for (const block of parts) {
          if (!block.trim()) continue
          const ev = { event: 'message', data: '' }
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) ev.event = line.slice(6).trim()
            else if (line.startsWith('data:')) ev.data += line.slice(5).trim()
          }
          events.push(ev)
          onEvent?.(ev)
        }
      }
    } catch {
      /* aborted */
    }
    return { status: res.status, events }
  })

  return {
    abort: () => ac.abort(),
    statusOf: () => ready.then((r) => r.status).catch(() => 0),
    done: start,
    events
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function waitFor(predicate, { timeout = 5000, interval = 50 } = {}) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await sleep(interval)
  }
  return false
}
