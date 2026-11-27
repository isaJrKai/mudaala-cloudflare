import { describe, expect, it } from 'bun:test'
import { getWorkersDevMigrationResponse, WORKERS_DEV_HOST } from './workers-dev-migration.mjs'

const legacyUrl = (path = '/') => new Request('https://' + WORKERS_DEV_HOST + path)

describe('workers.dev migration landing page', () => {
  it('intercepts only the exact legacy Worker hostname', () => {
    expect(getWorkersDevMigrationResponse(legacyUrl())).not.toBeNull()
    expect(getWorkersDevMigrationResponse(new Request('https://mudaala.store/'))).toBeNull()
    expect(getWorkersDevMigrationResponse(new Request('https://other.kaisoisaac.workers.dev/'))).toBeNull()
    expect(getWorkersDevMigrationResponse(new Request('https://mudaala-cloudflare.kaisoisaac.workers.dev.attacker.invalid/'))).toBeNull()
  })

  it('serves the same self-contained migration page at the root and old deep links', async () => {
    for (const path of ['/', '/api/health?release_probe=1', '/some/old/page']) {
      const response = getWorkersDevMigrationResponse(legacyUrl(path))
      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-type')).toContain('text/html')
      expect(response?.headers.get('x-robots-tag')).toContain('noindex')
      expect(response?.headers.get('content-security-policy')).toContain("default-src 'none'")
      const html = await response?.text()
      expect(html).toContain('<h1 id="page-title">Mudaala has moved.</h1>')
      expect(html).toContain('href="https://mudaala.store/"')
      expect(html).toContain('Official address')
      expect(html).not.toMatch(/http-equiv\s*=\s*["']refresh/i)
    }
  })

  it('supports HEAD without sending a response body', async () => {
    const response = getWorkersDevMigrationResponse(new Request('https://' + WORKERS_DEV_HOST + '/', { method: 'HEAD' }))
    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-type')).toContain('text/html')
    expect(await response?.text()).toBe('')
  })

  it('returns 410 for write methods instead of pretending an old API request succeeded', async () => {
    const response = getWorkersDevMigrationResponse(new Request('https://' + WORKERS_DEV_HOST + '/api/anything', { method: 'POST' }))
    expect(response?.status).toBe(410)
    expect(response?.headers.get('cache-control')).toBe('no-store')
    expect(await response?.text()).toContain('https://mudaala.store/')
  })
})
