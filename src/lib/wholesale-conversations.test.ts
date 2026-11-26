// @ts-nocheck
import { describe, expect, it } from 'bun:test'
import { canSendWholesaleConversation, wholesaleConversationRole } from './wholesale-conversations'

describe('wholesale conversation access', () => {
  it('recognises only the retailer and the owner of the application programme', () => {
    expect(wholesaleConversationRole('retailer-1', 'retailer-1', 'wholesaler-1')).toBe('RETAILER')
    expect(wholesaleConversationRole('wholesaler-1', 'retailer-1', 'wholesaler-1')).toBe('WHOLESALER')
    expect(wholesaleConversationRole('other-1', 'retailer-1', 'wholesaler-1')).toBeNull()
  })

  it('allows discussion during review and an accepted commercial relationship', () => {
    for (const status of ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION', 'APPROVED', 'CONDITIONAL']) {
      expect(canSendWholesaleConversation(status, null)).toBe(true)
    }
    expect(canSendWholesaleConversation('APPROVED', 'PENDING_ACCEPTANCE')).toBe(true)
    expect(canSendWholesaleConversation('CONDITIONAL', 'ACTIVE')).toBe(true)
    expect(canSendWholesaleConversation('APPROVED', 'PAUSED')).toBe(true)
  })

  it('keeps history readable but stops sending after a terminal decision or suspension', () => {
    expect(canSendWholesaleConversation('DECLINED', null)).toBe(false)
    expect(canSendWholesaleConversation('WITHDRAWN', null)).toBe(false)
    expect(canSendWholesaleConversation('APPROVED', 'SUSPENDED')).toBe(false)
    expect(canSendWholesaleConversation('APPROVED', 'ENDED')).toBe(false)
    expect(canSendWholesaleConversation('UNKNOWN', null)).toBe(false)
  })
})
