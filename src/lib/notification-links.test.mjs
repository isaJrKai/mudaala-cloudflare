import { describe, expect, it } from 'bun:test'
import { notificationActionPath, notificationPushPath } from './notification-links'

describe('notification action destinations', () => {
  const origin = 'https://mudaala.store'

  it('converts a canonical absolute buyer-confirmation URL to a same-origin path', () => {
    const token = 'A'.repeat(43)
    expect(notificationActionPath(origin + '/sale-confirmation/' + token, origin))
      .toBe('/sale-confirmation/' + token)
  })

  it('accepts same-origin app hash routes and the moderator appeal route', () => {
    expect(notificationActionPath('/#/enquiries', origin)).toBe('/#/enquiries')
    expect(notificationActionPath(origin + '/admin#appeals-heading', origin)).toBe('/admin#appeals-heading')
  })

  it('rejects external, malformed and unsupported destinations', () => {
    expect(notificationActionPath('https://example.com/phish', origin)).toBeNull()
    expect(notificationActionPath('javascript:alert(1)', origin)).toBeNull()
    expect(notificationActionPath('/sale-confirmation/short', origin)).toBeNull()
    expect(notificationActionPath('/ordinary-page', origin)).toBeNull()
    expect(notificationActionPath(null, origin)).toBeNull()
  })

  it('falls back to the in-app inbox for unsupported push destinations', () => {
    expect(notificationPushPath('https://example.com', origin)).toBe('/#/notifications')
    expect(notificationPushPath('/#/publish', origin)).toBe('/#/publish')
  })

  it('accepts local absolute confirmation links in local development', () => {
    expect(notificationActionPath('http://localhost:3000/sale-confirmation/' + 'B'.repeat(43), 'http://localhost:3000'))
      .toBe('/sale-confirmation/' + 'B'.repeat(43))
  })
})
