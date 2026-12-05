// Safety guard for destructive local database commands (db:push, db:reset,
// db:migrate and db:seed). Every configured Prisma URL must be local.
// Explicit environment values override the same key in .env, but a second
// configured DIRECT_URL is never ignored just because DATABASE_URL is local.
import fs from 'node:fs'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])
const KEYS = ['DATABASE_URL', 'DIRECT_URL']

function readDotEnv() {
  try {
    return fs.readFileSync('.env', 'utf8')
  } catch {
    return ''
  }
}

export function configuredDatabaseUrls(env = process.env, dotEnvText = readDotEnv()) {
  const configured = new Map()

  for (const key of KEYS) {
    const value = typeof env[key] === 'string' ? env[key].trim() : ''
    if (value) configured.set(key, value)
  }

  for (const line of dotEnvText.split(/\r?\n/)) {
    const match = /^\s*(DATABASE_URL|DIRECT_URL)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match) continue
    const key = match[1]
    if (configured.has(key)) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (value) configured.set(key, value)
  }

  return configured
}

export function assertLocalDatabaseUrls(env = process.env, dotEnvText = readDotEnv()) {
  const urls = configuredDatabaseUrls(env, dotEnvText)
  if (urls.size === 0) {
    throw new Error('DATABASE_URL or DIRECT_URL is required; refusing a destructive database command.')
  }

  for (const [key, value] of urls) {
    let parsed
    try {
      parsed = new URL(value)
    } catch {
      throw new Error(`Refusing destructive database command: ${key} is not a valid PostgreSQL URL.`)
    }

    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(`Refusing destructive database command: ${key} must use localhost, 127.0.0.1 or ::1 (configured host: ${parsed.hostname || 'invalid'}).`)
    }
  }
}

try {
  assertLocalDatabaseUrls()
} catch (error) {
  console.error('')
  console.error('STOPPED: local database commands cannot run against a remote or unknown database.')
  console.error(error instanceof Error ? error.message : 'Database URL validation failed.')
  console.error('')
  process.exit(1)
}
