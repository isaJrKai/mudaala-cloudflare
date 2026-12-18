import assert from 'node:assert/strict'

const baseUrl = process.env.APP_URL || 'http://127.0.0.1:8791'

const pages = [
  { path: '/safety', markers: ['The three habits', 'Medicines and health products', 'Reporting a bad ad'] },
  { path: '/privacy', markers: ['What we collect', 'How your data is protected', 'Deleting your data'] },
  { path: '/terms', markers: ['What Mudaala is', 'Your account', 'traditional or herbal medicines'] },
  { path: '/business-terms', markers: ['What Mudaala provides', 'Accurate business information', 'traditional or herbal medicines'] },
  { path: '/mvp-terms', markers: ['Version:', 'Effective date:', 'single-level'] },
]

for (const page of pages) {
  const response = await fetch(new URL(page.path, baseUrl), { redirect: 'manual' })
  const html = await response.text()
  assert.equal(response.status, 200, `${page.path} should return HTTP 200`)
  assert.match(response.headers.get('content-type') || '', /text\/html/i, `${page.path} should return HTML`)
  assert.ok(!html.includes('This document is being written.'), `${page.path} must not show the missing-document placeholder`)
  for (const marker of page.markers) {
    assert.ok(html.includes(marker), `${page.path} should render the section ${marker}`)
  }
}

console.log(`Public legal pages passed: ${pages.map((page) => page.path).join(', ')}`)