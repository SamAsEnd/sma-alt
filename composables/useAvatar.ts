/**
 * Deterministic avatar colors derived from sender aliases.
 *
 * Unlike a cryptographic hash, this mapping is locality-preserving: the leading
 * characters of the alias dominate the hue, so similar aliases ("sam", "sami",
 * "sam2") land on nearly identical colors while unrelated aliases ("bob") sit
 * far away on the wheel. Identical aliases always yield identical colors.
 */

const ALPHABET_SIZE = 36 // a-z + 0-9

function charIndex(ch: string): number {
  const c = ch.charCodeAt(0)
  if (c >= 97 && c <= 122) return c - 97 // a-z -> 0..25
  if (c >= 48 && c <= 57) return 26 + (c - 48) // 0-9 -> 26..35
  return c % ALPHABET_SIZE
}

export function avatarForAlias(alias: string): { hue: number; label: string } {
  const a = (alias || '').trim().toLowerCase() || 'anonymous'

  // Position-weighted projection onto the hue wheel: the first character picks
  // a ~10° band, the second and third refine within it with shrinking weight.
  const band = 360 / ALPHABET_SIZE
  let hue = charIndex(a[0]) * band
  if (a.length > 1) hue += (charIndex(a[1]) / ALPHABET_SIZE) * band
  if (a.length > 2) hue += (charIndex(a[2]) / (ALPHABET_SIZE * ALPHABET_SIZE)) * band
  hue = Math.round((hue % 360) * 10) / 10

  const visible = a.replace(/\s+/g, '')
  const label = (visible.slice(0, 2) || '??').toUpperCase()
  return { hue, label }
}
