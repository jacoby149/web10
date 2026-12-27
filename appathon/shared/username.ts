/** Normalize and validate a web10 username for sharing. Returns null when invalid or reserved. */
export function normalizeUsername(raw: string): string | null {
  const name = raw.trim().replace(/^@/, '').toLowerCase()
  if (!/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(name)) return null
  if (name === 'anyone' || name === 'anon' || name === 'authenticated') return null
  return name
}
