import assert from 'node:assert/strict'
import test from 'node:test'
import { assertDisposableDatabase } from './assert-disposable-database'

const local = 'postgresql://tester:secret@127.0.0.1:5432/mudaala'
const localV6 = 'postgresql://tester:secret@[::1]:5432/mudaala'
const remote = 'postgresql://tester:secret@db.example.supabase.co:5432/postgres'

test('accepts a single local disposable database URL', () => {
  assert.doesNotThrow(() => assertDisposableDatabase({ DATABASE_URL: local }))
  assert.doesNotThrow(() => assertDisposableDatabase({ DIRECT_URL: localV6 }))
})

test('accepts both local URLs when both are configured', () => {
  assert.doesNotThrow(() => assertDisposableDatabase({ DATABASE_URL: local, DIRECT_URL: localV6 }))
})

test('rejects a remote DATABASE_URL even when DIRECT_URL is local', () => {
  assert.throws(
    () => assertDisposableDatabase({ DATABASE_URL: remote, DIRECT_URL: local }),
    /Every configured PostgreSQL URL must use localhost/,
  )
})

test('rejects a remote DIRECT_URL even when DATABASE_URL is local', () => {
  assert.throws(
    () => assertDisposableDatabase({ DATABASE_URL: local, DIRECT_URL: remote }),
    /Every configured PostgreSQL URL must use localhost/,
  )
})

test('rejects malformed and non-PostgreSQL URLs', () => {
  assert.throws(() => assertDisposableDatabase({ DATABASE_URL: 'not-a-url' }), /not a valid PostgreSQL URL/)
  assert.throws(() => assertDisposableDatabase({ DATABASE_URL: 'https://localhost/db' }), /Every configured PostgreSQL URL/)
})

test('rejects when no database URL is configured', () => {
  assert.throws(() => assertDisposableDatabase({}), /DATABASE_URL or DIRECT_URL is required/)
})
