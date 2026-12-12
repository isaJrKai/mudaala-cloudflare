import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { getWorkersDevMigrationResponse, WORKERS_DEV_HOST } from './workers-dev-migration.mjs'

const documentRequest = (path = '/', init = {}) => new Request(
  'https://' + WORKERS_DEV_HOST + path,
  {
    ...init,
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
      ...init.headers,
    },
  },
)

describe('workers.dev migration landing page', () => {
  it('intercepts browser navigation to the legacy hostname only', () => {
    expect(getWorkersDevMigrationResponse(documentRequest())).not.toBeNull()
    expect(getWorkersDevMigrationResponse(new Request('https://mudaala.store/', {
      headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' },
    }))).toBeNull()
    expect(getWorkersDevMigrationResponse(new Request('https://other.kaisoisaac.workers.dev/', {
      headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' },
    }))).toBeNull()
    expect(getWorkersDevMigrationResponse(new Request(
      'https://mudaala-cloudflare.kaisoisaac.workers.dev.attacker.invalid/',
      { headers: { accept: 'text/html', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } },
    ))).toBeNull()
  })

  it('shows the same migration message on the root and old page URLs', async () => {
    for (const path of ['/', '/some/old/page?campaign=legacy']) {
      const response = getWorkersDevMigrationResponse(documentRequest(path))
      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-type')).toContain('text/html')
      expect(response?.headers.get('x-robots-tag')).toContain('noindex')
      expect(response?.headers.get('content-security-policy')).toContain("default-src 'none'")
      expect(response?.headers.get('cache-control')).toContain('private')
      expect(response?.headers.get('cache-control')).toContain('no-store')
      expect(response?.headers.get('cdn-cache-control')).toBe('no-store')
      expect(response?.headers.get('vary')).toBe('Host')

      const html = await response?.text()
      expect(html).toContain('<h1 id="page-title">Mudaala has moved.</h1>')
      expect(html).toContain('href="https://mudaala.store/"')
      expect(html).toContain('Visit mudaala.store')
      expect(html).toContain('src="https://mudaala.store/logo.svg"')
      expect(html).toContain('Buy and sell near you.')
      expect(html).not.toMatch(/http-equiv\s*=\s*["']refresh/i)
      expect(html).not.toMatch(/<script\b/i)
    }
  })

  it('closes legacy API and webhook paths even when requested as HTML', async () => {
    for (const path of ['/api', '/api/health', '/api/webhooks/telegram']) {
      const response = getWorkersDevMigrationResponse(documentRequest(path))
      expect(response?.status).toBe(410)
      expect(response?.headers.get('cache-control')).toContain('no-store')
      expect((await response?.json()).error).toContain('mudaala.store')
    }

    const postWebhook = new Request('https://' + WORKERS_DEV_HOST + '/api/webhooks/telegram', {
      method: 'POST',
      headers: { accept: 'text/html', 'content-type': 'application/json' },
      body: '{}',
    })
    expect(getWorkersDevMigrationResponse(postWebhook)?.status).toBe(410)
  })

  it('accepts HTML document requests when the edge reports fetch mode as cors', () => {
    const response = getWorkersDevMigrationResponse(documentRequest('/', {
      headers: { 'sec-fetch-mode': 'cors' },
    }))
    expect(response?.status).toBe(200)
  })

  it('closes assets, API fetches and non-document requests on the retired hostname', () => {
    for (const request of [
      new Request('https://' + WORKERS_DEV_HOST + '/logo.svg', {
        headers: { accept: 'image/svg+xml', 'sec-fetch-dest': 'image' },
      }),
      new Request('https://' + WORKERS_DEV_HOST + '/', {
        headers: { accept: 'application/json', 'sec-fetch-mode': 'cors' },
      }),
      new Request('https://' + WORKERS_DEV_HOST + '/', {
        headers: { accept: 'text/html', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' },
      }),
      documentRequest('/', { method: 'POST' }),
    ]) {
      expect(getWorkersDevMigrationResponse(request)?.status).toBe(410)
    }
  })

  it('supports HEAD without returning a response body', async () => {
    const response = getWorkersDevMigrationResponse(documentRequest('/', { method: 'HEAD' }))
    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-type')).toContain('text/html')
    expect(await response?.text()).toBe('')
  })

  it('routes the homepage through the Worker before static assets are served', () => {
    const wranglerConfig = readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8')
    expect(wranglerConfig).toMatch(/"run_worker_first"\s*:\s*\[\s*"\/"\s*,\s*"\/index\.html"\s*,\s*"\/\*\.\*"/)
    expect(wranglerConfig).toContain('"html_handling": "none"')
  })

})
