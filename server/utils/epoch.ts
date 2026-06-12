/**
 * Epoch identifiers are hour-aligned UTC buckets: `YYYY-MM-DD-HH`.
 * Both the host (when pre-generating keypairs) and the server (when telling a
 * sender which epoch to encrypt against) must produce byte-identical strings.
 */
export function currentEpochId(date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const h = String(date.getUTCHours()).padStart(2, '0')
  return `${y}-${m}-${d}-${h}`
}
