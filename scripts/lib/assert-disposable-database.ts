import { readFileSync } from 'node:fs'

const DATABASE_URL_KEYS = ['DATABASE_URL', 'DIRECT_URL'] as const
const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** Permit destructive fixture scripts only when every configured DB URL is local. */
export function assertDisposableDatabase(env: Record<string, string | undefined> = process.env): void {
  const urls = new Map<string, string>()

  for (const key of DATABASE_URL_KEYS) {
    const configured = env[key]?.trim()
    if (configured) urls.set(key, configured)
  }

  // Script-level env values take precedence, but an unset second connection
  // must not hide a remote URL in .env (for example DATABASE_URL local while
  // DIRECT_URL still points at production).
  if (env === process.env) {
    try {
      const dotEnv = readFileSync('.env', 'utf8')
      for (const line of dotEnv.split(/\r?\n/)) {
        const match = /^\s*(DATABASE_URL|DIRECT_URL)\s*=\s*(.*?)\s*$/.exec(line)
        if (!match) continue
        const key = match[1]!
        if (urls.has(key)) continue
        let value = match[2]!.trim()
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1)
        }
        if (value) urls.set(key, value)
      }
    } catch { /* environment-only execution */ }
  }

  if (urls.size === 0) {
    throw new Error('DATABASE_URL or DIRECT_URL is required for this fixture script')
  }

  for (const [key, value] of urls) {
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      throw new Error(`Refusing destructive fixture operation: ${key} is not a valid PostgreSQL URL`)
    }

    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !LOCAL_DATABASE_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error('Refusing to run fixture cleanup or seed operations against a remote database. Every configured PostgreSQL URL must use localhost, 127.0.0.1 or ::1.')
    }
  }
}
