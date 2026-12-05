import { readFileSync } from 'node:fs'

/** Permit destructive fixture scripts only on a local disposable database. */
export function assertDisposableDatabase(env: Record<string, string | undefined> = process.env): void {
  let value = env.DIRECT_URL?.trim() || env.DATABASE_URL?.trim() || ''
  if (!value) {
    try {
      const dotEnv = readFileSync('.env', 'utf8')
      const match = /^(?:DIRECT_URL|DATABASE_URL)\s*=\s*["']?([^"'\r\n]+)["']?/m.exec(dotEnv)
      if (match) value = match[1]!.trim()
    } catch { /* environment-only deployment */ }
  }
  if (!value) throw new Error('DATABASE_URL or DIRECT_URL is required for this fixture script')
  let hostname = ''
  try { hostname = new URL(value).hostname.toLowerCase() } catch { /* reject below */ }
  if (!new Set(['localhost','127.0.0.1','::1','[::1]']).has(hostname)) {
    throw new Error('Refusing to run fixture cleanup or seed operations against a remote database. Use a local disposable PostgreSQL database.')
  }
}
