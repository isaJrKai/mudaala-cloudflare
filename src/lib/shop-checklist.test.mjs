import { describe, expect, it } from 'bun:test'
import { shopChecklistComplete, shopChecklistFor, shopProfileChecklistFor, shopNotificationGateRequired } from './shop-checklist'
const profile = { photoUrl: '/shop.jpg', description: 'Hardware', area: 'Nakawa', hours: '8-6', whatsapp: '+256700000000' }

describe('seller shop completion', () => {
  it('requires a seller-acknowledged visible test alert after profile details are complete', () => {
    expect(shopChecklistComplete(shopChecklistFor(profile, false))).toBe(false)
    expect(shopChecklistComplete(shopChecklistFor(profile, true))).toBe(true)
  })
  it('does not mark a missing shop profile complete when notifications are enabled', () => {
    expect(shopChecklistComplete(shopChecklistFor(null, true))).toBe(false)
  })
  it('never includes private device-notification readiness in the public shop checklist', () => {
    const publicChecklist = shopProfileChecklistFor(profile)
    expect(publicChecklist).toEqual({
      photo: true,
      description: true,
      area: true,
      hours: true,
      whatsapp: true,
    })
    expect('notifications' in publicChecklist).toBe(false)
  })

  it('requires the persistent prompt only for an existing retail shop without an acknowledged test alert', () => {
    expect(shopNotificationGateRequired(false, false, false)).toBe(false)
    expect(shopNotificationGateRequired(true, false, false)).toBe(true)
    expect(shopNotificationGateRequired(true, false, true)).toBe(false)
    expect(shopNotificationGateRequired(true, true, false)).toBe(false)
  })
})
