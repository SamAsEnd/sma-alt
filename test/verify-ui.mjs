// Live UI verification for the sma-alt dashboard changes, driving system
// Chrome via puppeteer-core (no downloads). Asserts:
//  1. no "Decrypted Client-Side" badge
//  2. newest-first message order (by payload ts)
//  3. similar aliases -> similar avatar hues (sam ~ sami, bob far away)
//  4. share button copies a PNG to the clipboard (+ success feedback)
//  5. presence counter reflects the sender peer via 5s SSE pushes
//  6. landing page lists this browser's rooms
import puppeteer from 'puppeteer-core'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = 'http://localhost:3000'
const results = []
const ok = (name, pass, detail = '') => {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: '/opt/google/chrome/chrome',
  headless: 'new',
  userDataDir: mkdtempSync(join(tmpdir(), 'sma-verify-')),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,900']
})

try {
  // ---- host: create a room ------------------------------------------------
  const host = await browser.newPage()
  await host.setViewport({ width: 1280, height: 900 })
  const consoleErrors = []
  host.on('pageerror', (e) => consoleErrors.push(String(e)))
  host.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })

  await host.goto(BASE, { waitUntil: 'networkidle2' })
  await host.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Generate Secure Room'))
    btn.click()
  })
  await host.waitForFunction(() => location.pathname.startsWith('/room/'), { timeout: 30000 })
  const roomUrl = await host.evaluate(() => location.href)
  const roomHash = roomUrl.split('/room/')[1]
  await host.waitForFunction(() => document.body.innerText.includes('peer'), { timeout: 15000 })
  console.log('room created:', roomHash.slice(0, 12) + '…')

  // Grant clipboard for the share test.
  await browser.defaultBrowserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'])

  // ---- sender: isolated incognito context (fresh IndexedDB -> sender view) -
  const senderCtx = await browser.createBrowserContext()
  const sender = await senderCtx.newPage()
  await sender.goto(roomUrl, { waitUntil: 'networkidle2' })
  await sender.waitForSelector('textarea', { timeout: 15000 })
  const isSenderView = await sender.evaluate(() => document.body.innerText.includes('Drop an encrypted message'))
  ok('sender view shown in isolated context', isSenderView)

  const drops = [
    { alias: 'sam', text: 'first message from sam' },
    { alias: 'sami', text: 'sami here, similar to sam' },
    { alias: 'bob', text: 'completely different alias' },
    { alias: '', text: 'anonymous drop' }
  ]
  for (const d of drops) {
    await sender.evaluate((dd) => {
      const alias = document.querySelector('input[maxlength="40"]')
      const ta = document.querySelector('textarea')
      const set = (el, v) => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
        Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }
      set(alias, dd.alias)
      set(ta, dd.text)
    }, d)
    await sender.evaluate(() => {
      [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Send Encrypted Payload')).click()
    })
    await sender.waitForFunction(() => document.body.innerText.includes('Payload delivered'), { timeout: 10000 })
    await sender.waitForFunction(() => document.body.innerText.includes('Send Encrypted Payload'), { timeout: 10000 })
    await new Promise((r) => setTimeout(r, 150)) // distinct ts ordering
  }
  console.log('4 messages sent')

  // ---- presence: sender still open; host should show 2 peers within ~8s ----
  let presenceOk = false
  try {
    await host.waitForFunction(() => /2 peers active/.test(document.body.innerText), { timeout: 12000 })
    presenceOk = true
  } catch {}
  const presenceText = await host.evaluate(() => document.body.innerText.match(/\d+ peers? active/)?.[0])
  ok('presence shows sender peer via SSE (5s cadence)', presenceOk, presenceText)

  // ---- message log assertions ----------------------------------------------
  await host.waitForFunction(() => document.querySelectorAll('article[id^="msg-"]').length >= 4, { timeout: 10000 })
  const cards = await host.evaluate(() =>
    [...document.querySelectorAll('article[id^="msg-"]')].map((a) => {
      const avatar = a.querySelector('div.font-mono')
      const hueMatch = (avatar?.getAttribute('style') || '').match(/hsl\((\d+(?:\.\d+)?)/)
      // Chrome serializes the bound hsl() to rgb(); convert back to a hue.
      const rgb = avatar ? getComputedStyle(avatar).backgroundColor.match(/\d+/g)?.map(Number) : null
      let hue = null
      if (rgb) {
        const [r, g, b] = rgb.map((v) => v / 255)
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
        if (d === 0) hue = 0
        else if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60
        else if (max === g) hue = ((b - r) / d + 2) * 60
        else hue = ((r - g) / d + 4) * 60
      }
      return {
        id: Number(a.id.replace('msg-', '')),
        alias: a.querySelector('span.font-semibold')?.textContent.trim(),
        label: avatar?.textContent.trim(),
        hue: hue === null ? null : Math.round(hue * 10) / 10,
        badge: a.textContent.includes('Decrypted Client-Side')
      }
    })
  )
  console.log('cards:', JSON.stringify(cards))

  ok('no "Decrypted Client-Side" badge', cards.every((c) => !c.badge))
  // Sent order: sam(1), sami(2), bob(3), anonymous(4) -> newest first = reverse
  const aliases = cards.map((c) => c.alias)
  ok('newest message on top (desc by ts)', JSON.stringify(aliases) === JSON.stringify(['anonymous', 'bob', 'sami', 'sam']), aliases.join(' > '))

  const hue = (n) => cards.find((c) => c.alias === n)?.hue
  const dist = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
  ok('sam/sami hues nearly identical', hue('sam') != null && hue('sami') != null && dist(hue('sam'), hue('sami')) < 2, `sam=${hue('sam')} sami=${hue('sami')}`)
  ok('bob hue far from sam', dist(hue('sam'), hue('bob')) > 30, `bob=${hue('bob')}`)
  const labels = Object.fromEntries(cards.map((c) => [c.alias, c.label]))
  ok('labels from alias', labels['sam'] === 'SA' && labels['bob'] === 'BO' && labels['anonymous'] === 'AN', JSON.stringify(labels))

  // ---- share button: copies PNG to clipboard -------------------------------
  const topId = cards[0].id
  await host.click(`#msg-${topId} button[data-share-exclude]`)
  let shareOk = false
  try {
    await host.waitForFunction(
      (id) => document.querySelector(`#msg-${id} button[data-share-exclude]`)?.title === 'Copied as image',
      { timeout: 15000 }, topId
    )
    shareOk = true
  } catch {}
  ok('share button success feedback', shareOk)
  const clip = await host.evaluate(async () => {
    try {
      const items = await navigator.clipboard.read()
      return items.flatMap((i) => i.types)
    } catch (e) { return ['read-error: ' + e.message] }
  })
  ok('clipboard holds image/png', clip.includes('image/png'), JSON.stringify(clip))

  await host.screenshot({ path: '/tmp/verify-dashboard.png' })

  // ---- landing page lists the room -----------------------------------------
  await host.goto(BASE, { waitUntil: 'networkidle2' })
  let roomsOk = false
  try {
    // Heading is styled with Tailwind `uppercase`, so innerText is "YOUR ROOMS".
    await host.waitForFunction(() => /your rooms/i.test(document.body.innerText), { timeout: 8000 })
    roomsOk = await host.evaluate((h) => {
      const links = [...document.querySelectorAll('a[href^="/room/"]')]
      return links.some((l) => l.getAttribute('href').includes(h)) && /left/.test(document.body.innerText)
    }, roomHash)
  } catch {}
  ok('landing page lists hosted room with lifetime', roomsOk)
  await host.screenshot({ path: '/tmp/verify-landing.png' })

  // ---- landing prunes rooms the server no longer knows (bulk check) ---------
  await host.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('sma-alt', 1)
      open.onsuccess = () => {
        const t = open.result.transaction('rooms', 'readwrite')
        t.objectStore('rooms').put({
          room_hash: 'ghost-room-not-on-server',
          publicKeyB64: 'x',
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 86_400_000).toISOString()
        })
        t.oncomplete = resolve
        t.onerror = () => reject(t.error)
      }
      open.onerror = () => reject(open.error)
    })
  })
  await host.reload({ waitUntil: 'networkidle2' })
  await new Promise((r) => setTimeout(r, 1000))
  const ghostListed = await host.evaluate(() =>
    [...document.querySelectorAll('a[href^="/room/"]')].some((l) => l.getAttribute('href').includes('ghost-room'))
  )
  const ghostPurged = await host.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('sma-alt', 1)
        open.onsuccess = () => {
          const req = open.result.transaction('rooms').objectStore('rooms').get('ghost-room-not-on-server')
          req.onsuccess = () => resolve(req.result === undefined)
          req.onerror = () => resolve(false)
        }
        open.onerror = () => resolve(false)
      })
  )
  ok('landing prunes server-forgotten rooms locally', !ghostListed && ghostPurged)

  // ---- destroy room wipes server and local state -----------------------------
  await host.goto(roomUrl, { waitUntil: 'networkidle2' })
  await host.waitForFunction(() => document.body.innerText.includes('Destroy Room'), { timeout: 10000 })
  await host.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Destroy Room')).click()
  })
  await host.waitForFunction(() => document.body.innerText.includes('Destroy this room?'), { timeout: 5000 })
  await host.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Destroy').click()
  })
  await host.waitForFunction(() => location.pathname === '/', { timeout: 10000 })
  await new Promise((r) => setTimeout(r, 800))
  const destroyedState = await host.evaluate(
    (h) =>
      new Promise((resolve) => {
        const listed = [...document.querySelectorAll('a[href^="/room/"]')].some((l) =>
          l.getAttribute('href').includes(h)
        )
        const open = indexedDB.open('sma-alt', 1)
        open.onsuccess = () => {
          const req = open.result.transaction('rooms').objectStore('rooms').get(h)
          req.onsuccess = () => resolve({ listed, inIdb: req.result !== undefined })
          req.onerror = () => resolve({ listed, inIdb: true })
        }
        open.onerror = () => resolve({ listed, inIdb: true })
      }),
    roomHash
  )
  const serverGone = (await fetch(`${BASE}/api/room/${roomHash}`)).status === 404
  ok(
    'destroy removes room on server and locally',
    !destroyedState.listed && !destroyedState.inIdb && serverGone,
    JSON.stringify({ ...destroyedState, serverGone })
  )

  await senderCtx.close()
  ok('no console errors on host page', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length ? 1 : 0)
