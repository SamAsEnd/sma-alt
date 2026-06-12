import { useDatabase } from '~~/server/utils/db'

/**
 * Hourly janitor for the untrusted drop-box. On each pass it:
 *   1. hard-deletes messages older than 48 hours,
 *   2. drops rooms past their 7-day expires_at (and cascades their data),
 *   3. wipes stale presence rows,
 *   4. runs VACUUM so freed pages are physically erased from disk.
 *
 * Runs in-process via Nitro; an immediate sweep fires on boot.
 */
export default defineNitroPlugin(() => {
  const sweep = () => {
    try {
      const db = useDatabase()

      const tx = db.transaction(() => {
        // 1) Messages older than 48h.
        db.prepare(`DELETE FROM messages WHERE created_at < DATETIME('now', '-48 hours')`).run()

        // 2) Expired rooms — cascade their messages, presence and epoch keys.
        const expired = db
          .prepare(`SELECT room_hash FROM rooms WHERE expires_at < CURRENT_TIMESTAMP`)
          .all() as { room_hash: string }[]
        const delMsg = db.prepare('DELETE FROM messages WHERE room_hash = ?')
        const delPres = db.prepare('DELETE FROM presence WHERE room_hash = ?')
        const delEpoch = db.prepare('DELETE FROM epoch_keys WHERE room_hash = ?')
        const delRoom = db.prepare('DELETE FROM rooms WHERE room_hash = ?')
        for (const { room_hash } of expired) {
          delMsg.run(room_hash)
          delPres.run(room_hash)
          delEpoch.run(room_hash)
          delRoom.run(room_hash)
        }

        // 3) Stale presence rows (well past the 45s liveness window).
        db.prepare(`DELETE FROM presence WHERE last_seen < DATETIME('now', '-10 minutes')`).run()

        // Orphaned epoch keys whose room is already gone.
        db.prepare(
          `DELETE FROM epoch_keys WHERE room_hash NOT IN (SELECT room_hash FROM rooms)`
        ).run()
      })
      tx()

      // 4) Physically reclaim and erase the freed pages.
      db.exec('VACUUM')
    } catch (err) {
      console.error('[cleanup] sweep failed:', err)
    }
  }

  // Boot sweep, then hourly.
  sweep()
  const timer = setInterval(sweep, 60 * 60 * 1000)
  timer.unref?.()
})
