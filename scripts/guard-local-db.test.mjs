import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const guardPath = fileURLToPath(new URL('./guard-local-db.mjs', import.meta.url))
const local = 'postgresql://user:pass@127.0.0.1:5432/mudaala'
const localV6 = 'postgresql://user:pass@[::1]:5432/mudaala'
const remote = 'postgresql://user:pass@db.example.supabase.co:5432/postgres'

function runGuard(env, dotEnv = '') {
  const cwd = mkdtempSync(path.join(tmpdir(), 'mudaala-local-db-'))
  try {
    if (dotEnv) writeFileSync(path.join(cwd, '.env'), dotEnv)
    return spawnSync(process.execPath, [guardPath], {
      cwd,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    })
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

test('allows a local DATABASE_URL', () => {
  assert.equal(runGuard({ DATABASE_URL: local, DIRECT_URL: '' }).status, 0)
})

test('allows both local Prisma URLs', () => {
  assert.equal(runGuard({ DATABASE_URL: local, DIRECT_URL: localV6 }).status, 0)
})

test('rejects a remote DATABASE_URL even when DIRECT_URL is local', () => {
  const result = runGuard({ DATABASE_URL: remote, DIRECT_URL: local })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DATABASE_URL must use localhost/)
})

test('rejects a remote DIRECT_URL even when DATABASE_URL is local', () => {
  const result = runGuard({ DATABASE_URL: local, DIRECT_URL: remote })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DIRECT_URL must use localhost/)
})

test('reads and rejects a remote second URL from .env', () => {
  const result = runGuard({ DATABASE_URL: local, DIRECT_URL: '' }, `DIRECT_URL="${remote}"\n`)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DIRECT_URL must use localhost/)
})

test('rejects when no database URL is configured', () => {
  const result = runGuard({ DATABASE_URL: '', DIRECT_URL: '' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DATABASE_URL or DIRECT_URL is required/)
})

test('rejects malformed and non-PostgreSQL URLs', () => {
  assert.notEqual(runGuard({ DATABASE_URL: 'not-a-url', DIRECT_URL: '' }).status, 0)
  assert.notEqual(runGuard({ DATABASE_URL: 'https://localhost/db', DIRECT_URL: '' }).status, 0)
})
