/**
 * Mudaala Most Valuable Partner workflow integration test.
 *
 * Runs against the disposable CI database and local Next app.
 * It verifies offer ownership, partner approval, referral cookies,
 * enquiry attribution, private customer data, commission calculation,
 * idempotency and direct-payment evidence. It never calls a payment provider.
 */
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { hashSessionToken } from '../src/lib/session-token'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required for MVP network tests')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 5 }) })
const BASE = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
const userIds: string[] = []
const sessionIds: string[] = []

type TestUser = { id: string; token: string; phone: string }
async function createUser(label: string): Promise<TestUser> {
  const phone = '+2567' + String(Math.floor(10_000_000 + Math.random() * 89_999_999))
  const user = await db.user.create({
    data: { phone, name: 'MVP test ' + label + ' ' + suffix, country: 'UG', passwordHash: 'test-only-not-a-login-secret' },
    select: { id: true, phone: true },
  })
  userIds.push(user.id)
  const token = randomBytes(32).toString('hex')
  // Phase 1 keeps id=token for rollback compatibility while adding the digest.
  await db.session.create({ data: { id: token, tokenHash: hashSessionToken(token), userId: user.id, expiresAt: new Date(Date.now() + 60 * 60 * 1000) } })
  sessionIds.push(token)
  const storedSession = await db.session.findUnique({ where: { tokenHash: hashSessionToken(token) }, select: { id: true, tokenHash: true } })
  assert.ok(storedSession, 'session can be found by its token digest')
  assert.equal(storedSession.id, token, 'phase 1 retains the legacy row ID until the compatibility cutover')
  return { id: user.id, phone: user.phone, token }
}

function assertStatus(actual: number, expected: number, label: string) {
  assert.equal(actual, expected, label + ': expected HTTP ' + expected + ', got ' + actual)
}

async function requestJson(path: string, options: RequestInit = {}, token?: string) {
  const headers = new Headers(options.headers)
  headers.set('content-type', 'application/json')
  headers.set('origin', BASE)
  if (token) headers.set('authorization', 'Bearer ' + token)
  const response = await fetch(BASE + path, { ...options, headers })
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}

async function run() {
  const publicTerms = await fetch(BASE + '/mvp-terms')
  assertStatus(publicTerms.status, 200, 'public Most Valuable Partner programme terms page is available')
  const publicTermsHtml = await publicTerms.text()
  assert.match(publicTermsHtml, /Most Valuable Partner Programme Terms/, 'public terms page exposes its title')
  assert.match(publicTermsHtml, /v1\.0-2026-11-21/, 'public terms page exposes the current version')

  const merchant = await createUser('merchant')
  const mvp = await createUser('partner')
  const buyer = await createUser('buyer')
  const outsider = await createUser('outsider')
  await db.businessProfile.create({
    data: { userId: merchant.id, businessName: 'MVP test shop ' + suffix, phone: merchant.phone },
  })
  const listing = await db.listing.create({
    data: {
      userId: merchant.id, type: 'OFFER', title: 'MVP test shoes ' + suffix,
      description: 'A test product for the Most Valuable Partner workflow.',
      category: 'fashion', price: 100000, currency: 'UGX', county: 'Kampala',
      country: 'UG', contactPhone: merchant.phone, photos: '[]',
      status: 'ACTIVE', expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    },
    select: { id: true },
  })

  const offerTermsText = 'Reward is cleared after delivery and the stated return period; shop pays within seven calendar days of clearing.'
  const createOffer = await requestJson('/api/my/affiliate-offers', {
    method: 'POST',
    body: JSON.stringify({
      listingId: listing.id, commissionType: 'PERCENT', commissionValue: 8,
      applicationMode: 'APPROVAL', attributionWindowDays: 14,
      termsText: offerTermsText,
    }),
  }, merchant.token)
  assertStatus(createOffer.status, 201, 'merchant creates an MVP offer')
  const offerId = createOffer.body.offer?.id
  assert.ok(offerId, 'offer id returned')

  const duplicateOffer = await requestJson('/api/my/affiliate-offers', {
    method: 'POST',
    body: JSON.stringify({ listingId: listing.id, commissionType: 'PERCENT', commissionValue: 9, applicationMode: 'OPEN', termsText: offerTermsText }),
  }, merchant.token)
  assertStatus(duplicateOffer.status, 409, 'same product cannot have two active offers')

  const ownApplication = await requestJson('/api/mvp/offers/' + encodeURIComponent(offerId) + '/apply', { method: 'POST', body: JSON.stringify({ acceptProgrammeTerms: true, acceptOfferTerms: true, offerTermsText, programmeTermsVersion: 'v1.0-2026-11-21' }) }, merchant.token)
  assertStatus(ownApplication.status, 409, 'merchant cannot become their own MVP')

  const opportunities = await requestJson('/api/mvp/offers', {}, mvp.token)
  assertStatus(opportunities.status, 200, 'MVP can view current opportunities')
  assert.ok(opportunities.body.offers.some((item: { id: string }) => item.id === offerId), 'eligible offer is visible')

  const missingAcceptance = await requestJson('/api/mvp/offers/' + encodeURIComponent(offerId) + '/apply', { method: 'POST', body: JSON.stringify({}) }, mvp.token)
  assertStatus(missingAcceptance.status, 400, 'MVP cannot apply without explicitly accepting the programme terms')

  const staleProgrammeVersion = await requestJson('/api/mvp/offers/' + encodeURIComponent(offerId) + '/apply', { method: 'POST', body: JSON.stringify({ acceptProgrammeTerms: true, acceptOfferTerms: true, offerTermsText, programmeTermsVersion: 'v0.9-old' }) }, mvp.token)
  assertStatus(staleProgrammeVersion.status, 400, 'MVP cannot apply using an outdated programme terms version')

  const staleOfferTerms = await requestJson('/api/mvp/offers/' + encodeURIComponent(offerId) + '/apply', { method: 'POST', body: JSON.stringify({ acceptProgrammeTerms: true, acceptOfferTerms: true, offerTermsText: 'Old offer terms that are no longer current.', programmeTermsVersion: 'v1.0-2026-11-21' }) }, mvp.token)
  assertStatus(staleOfferTerms.status, 409, 'MVP cannot accept stale shop-specific offer terms')

  const application = await requestJson('/api/mvp/offers/' + encodeURIComponent(offerId) + '/apply', { method: 'POST', body: JSON.stringify({ acceptProgrammeTerms: true, acceptOfferTerms: true, offerTermsText, programmeTermsVersion: 'v1.0-2026-11-21' }) }, mvp.token)
  assertStatus(application.status, 201, 'MVP applies for a partner offer')
  assert.equal(application.body.partnership.status, 'PENDING', 'approval-required offer waits for shop decision')
  const partnershipId = application.body.partnership.id
  const acceptanceRecord = await db.affiliatePartnership.findUnique({ where: { id: partnershipId }, select: { acceptedProgrammeTermsVersion: true, acceptedProgrammeTermsAt: true, acceptedOfferTermsAt: true } })
  assert.equal(acceptanceRecord?.acceptedProgrammeTermsVersion, 'v1.0-2026-11-21', 'accepted programme terms version is recorded against the partnership')
  assert.ok(acceptanceRecord?.acceptedProgrammeTermsAt instanceof Date, 'programme terms acceptance timestamp is recorded')
  assert.ok(acceptanceRecord?.acceptedOfferTermsAt instanceof Date, 'shop offer terms acceptance timestamp is recorded')

  const merchantOffers = await requestJson('/api/my/affiliate-offers', {}, merchant.token)
  assertStatus(merchantOffers.status, 200, 'merchant can view their offers')
  assert.ok(merchantOffers.body.offers[0].partnerships.some((item: { id: string }) => item.id === partnershipId), 'merchant sees the incoming request')

  const wrongMerchantDecision = await requestJson('/api/my/affiliate-partnerships/' + encodeURIComponent(partnershipId), {
    method: 'PATCH', body: JSON.stringify({ decision: 'APPROVE' }),
  }, outsider.token)
  assertStatus(wrongMerchantDecision.status, 404, 'unrelated shop cannot approve this partner')

  const approval = await requestJson('/api/my/affiliate-partnerships/' + encodeURIComponent(partnershipId), {
    method: 'PATCH', body: JSON.stringify({ decision: 'APPROVE' }),
  }, merchant.token)
  assertStatus(approval.status, 200, 'merchant approves the MVP')
  assert.equal(approval.body.partnership.status, 'APPROVED', 'partner becomes approved')

  const mvpHome = await requestJson('/api/mvp/me', {}, mvp.token)
  assertStatus(mvpHome.status, 200, 'MVP can view their own partner page')
  const ownPartnership = mvpHome.body.partnerships.find((item: { id: string }) => item.id === partnershipId)
  assert.ok(ownPartnership?.referral?.url, 'approved MVP receives a unique referral URL')
  const referralCode = ownPartnership.referral.code
  assert.ok(referralCode.length >= 20, 'referral code is high entropy')
  const outsiderHome = await requestJson('/api/mvp/me', {}, outsider.token)
  assertStatus(outsiderHome.status, 200, 'another account can view its own partner page')
  assert.equal(outsiderHome.body.partnerships.length, 0, 'partner activity is private to its owner')

  const referralResponse = await fetch(BASE + '/r/' + encodeURIComponent(referralCode), { redirect: 'manual' })
  assertStatus(referralResponse.status, 302, 'referral URL redirects to the product')
  assert.equal(new URL(referralResponse.headers.get('location') || 'http://invalid').pathname, '/l/' + listing.id, 'referral uses the canonical product URL without a spoofable query marker')
  const setCookie = referralResponse.headers.get('set-cookie') || ''
  assert.match(setCookie, /mudaala_mvp_referral=/, 'referral response sets the first-party attribution cookie')
  const attributionCookie = setCookie.split(';')[0]
  const referredProductPage = await fetch(BASE + '/l/' + encodeURIComponent(listing.id), { headers: { cookie: attributionCookie } })
  assertStatus(referredProductPage.status, 200, 'referred customer can open the public product page')
  const referredProductHtml = await referredProductPage.text()
  assert.match(referredProductHtml, /Recommended by a Mudaala Most Valuable Partner/, 'product page discloses the partner reward using the server-validated cookie')

  const enquiry = await requestJson('/api/enquiries', {
    method: 'POST',
    headers: { cookie: attributionCookie },
    body: JSON.stringify({ listingId: listing.id, message: 'Hello, is this product available? I would like to buy it.' }),
  }, buyer.token)
  assertStatus(enquiry.status, 201, 'buyer creates a normal private enquiry')
  const enquiryId = enquiry.body.enquiry?.id
  assert.ok(enquiryId, 'enquiry is created')
  const storedEnquiry = await db.enquiry.findUnique({ where: { id: enquiryId } })
  const referral = await db.affiliateReferral.findUnique({ where: { code: referralCode } })
  assert.equal(storedEnquiry?.affiliateReferralId, referral?.id, 'valid MVP referral is preserved on the matching product enquiry')

  const partnerCannotReadBuyerMessages = await requestJson('/api/enquiries/' + encodeURIComponent(enquiryId) + '/messages', {}, mvp.token)
  assertStatus(partnerCannotReadBuyerMessages.status, 404, 'MVP cannot read a buyer private conversation')

  // Ending a partnership stops new referrals, but it must not erase a referral
  // already preserved on a private enquiry before the relationship ended.
  const revoke = await requestJson('/api/my/affiliate-partnerships/' + encodeURIComponent(partnershipId), {
    method: 'PATCH', body: JSON.stringify({ decision: 'REVOKE' }),
  }, merchant.token)
  assertStatus(revoke.status, 200, 'merchant can end an approved MVP partnership')
  assert.equal(revoke.body.partnership.status, 'REVOKED', 'partnership ends for future referrals')

  const idempotencyKey = randomUUID()
  const conversionPayload = {
    referralCode, enquiryId, quantity: 1, productSubtotal: 100000,
    merchantOrderReference: 'shop-order-' + suffix, idempotencyKey, confirmGenuineSale: true,
  }
  const conversion = await requestJson('/api/my/affiliate-conversions', {
    method: 'POST', body: JSON.stringify(conversionPayload),
  }, merchant.token)
  assertStatus(conversion.status, 201, 'merchant records the completed sale')
  assert.equal(conversion.body.conversion.commissionAmount, 8000, '8 percent reward is calculated from eligible product subtotal')
  assert.equal(conversion.body.conversion.status, 'PENDING', 'reward waits for the shop to clear it')

  const retry = await requestJson('/api/my/affiliate-conversions', {
    method: 'POST', body: JSON.stringify(conversionPayload),
  }, merchant.token)
  assertStatus(retry.status, 200, 'retry returns the original partner sale')
  assert.equal(retry.body.replayed, true, 'retry is idempotent')
  assert.equal(await db.affiliateConversion.count({ where: { idempotencyKey } }), 1, 'retry creates only one commission record')

  const merchantCannotViewOtherMvp = await requestJson('/api/mvp/me', {}, merchant.token)
  assertStatus(merchantCannotViewOtherMvp.status, 200, 'merchant account has its own MVP activity')
  assert.equal(merchantCannotViewOtherMvp.body.partnerships.length, 0, 'merchant does not see partner earnings as their own')
  const partnerActivity = await requestJson('/api/mvp/me', {}, mvp.token)
  const partnerSale = partnerActivity.body.partnerships.find((item: { id: string }) => item.id === partnershipId).conversions[0]
  assert.equal(partnerSale.commissionAmount, 8000, 'MVP can see the reward amount, not buyer identity or messages')
  assert.equal(partnerSale.sale, null, 'a merchant-reported reward is not presented as a linked ledger sale')


  const ledgerProduct = await db.businessProduct.create({
    data: {
      userId: merchant.id, listingId: listing.id, name: 'MVP linked-sale product ' + suffix,
      unit: 'piece', currency: 'UGX', sellingPrice: '100000', costPrice: '50000',
      stockOnHand: '5', trackInventory: true,
    },
    select: { id: true },
  })
  const ledgerSaleResponse = await requestJson('/api/my/sales', {
    method: 'POST',
    body: JSON.stringify({
      idempotencyKey: randomUUID(), enquiryId, channel: 'IN_PERSON',
      items: [{ productId: ledgerProduct.id, quantity: 1, unitPrice: 100000 }],
    }),
  }, merchant.token)
  assertStatus(ledgerSaleResponse.status, 201, 'merchant records the referred sale in the existing sales ledger')
  const ledgerSaleId = ledgerSaleResponse.body.sale.id
  const linkedReward = await db.affiliateConversion.findUnique({ where: { id: conversion.body.conversion.id }, select: { saleId: true, productSubtotal: true, commissionAmount: true } })
  assert.equal(linkedReward?.saleId, ledgerSaleId, 'waiting MVP reward links to the exact sale record')
  assert.equal(Number(linkedReward?.productSubtotal), 100000, 'reward amount is based on ledger sales value')
  assert.equal(Number(linkedReward?.commissionAmount), 8000, 'linked reward retains the accepted 8 percent terms')

  const linkedPartnerActivity = await requestJson('/api/mvp/me', {}, mvp.token)
  const linkedPartnerSale = linkedPartnerActivity.body.partnerships.find((item: { id: string }) => item.id === partnershipId).conversions.find((item: { id: string }) => item.id === conversion.body.conversion.id)
  assert.equal(linkedPartnerSale?.sale?.id, ledgerSaleId, 'MVP can see the exact linked ledger sale')
  assert.equal(linkedPartnerSale?.sale?.buyerConfirmedAt, null, 'MVP sees that the linked sale is awaiting buyer confirmation')

  const prematureClear = await requestJson('/api/my/affiliate-conversions/' + encodeURIComponent(conversion.body.conversion.id), {
    method: 'PATCH', body: JSON.stringify({ action: 'CLEAR', reason: 'Customer kept the product after the agreed return period.' }),
  }, merchant.token)
  assertStatus(prematureClear.status, 409, 'merchant cannot clear an MVP reward before buyer confirmation')

  const tradeToken = randomBytes(32).toString('base64url')
  await db.saleConfirmation.create({
    data: {
      saleId: ledgerSaleId,
      tokenHash: createHash('sha256').update(tradeToken).digest('hex'),
      channel: 'SMS',
      deliveryStatus: 'SENT',
      deliveredAt: new Date(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  })
  const buyerTradeConfirmation = await requestJson('/api/sale-confirmations/' + tradeToken, {
    method: 'POST', body: JSON.stringify({ action: 'CONFIRM' }),
  })
  assertStatus(buyerTradeConfirmation.status, 200, 'buyer confirms the linked trade')
  assert.equal(buyerTradeConfirmation.body.status, 'CONFIRMED', 'buyer confirmation outcome is recorded')

  const clear = await requestJson('/api/my/affiliate-conversions/' + encodeURIComponent(conversion.body.conversion.id), {
    method: 'PATCH', body: JSON.stringify({ action: 'CLEAR', reason: 'Customer kept the product after the agreed return period.' }),
  }, merchant.token)
  assertStatus(clear.status, 200, 'merchant clears the reward')
  assert.equal(clear.body.conversion.status, 'CLEARED', 'reward is ready to be paid')

  const payment = await requestJson('/api/my/affiliate-conversions/' + encodeURIComponent(conversion.body.conversion.id), {
    method: 'PATCH', body: JSON.stringify({ action: 'RECORD_PAYMENT', paymentChannel: 'MOBILE_MONEY', paymentReference: 'CI-MOMO-' + suffix }),
  }, merchant.token)
  assertStatus(payment.status, 200, 'merchant records direct payment evidence')
  assert.match(payment.body.note, /Mudaala has not independently verified the transfer/, 'API explicitly does not claim payment verification')
  assert.equal(payment.body.conversion.status, 'PAID', 'reward is marked as recorded paid')

  const paidActivity = await requestJson('/api/mvp/me', {}, mvp.token)
  const paidSale = paidActivity.body.partnerships.find((item: { id: string }) => item.id === partnershipId).conversions[0]
  assert.equal(paidSale.status, 'PAID', 'MVP sees the payment status recorded by the shop')
  assert.equal(paidSale.paymentReference, 'CI-MOMO-' + suffix, 'MVP sees the merchant payment reference')

  const selfEnquiry = await requestJson('/api/enquiries', {
    method: 'POST',
    headers: { cookie: attributionCookie },
    body: JSON.stringify({ listingId: listing.id, message: 'I am checking this product for myself.' }),
  }, mvp.token)
  assertStatus(selfEnquiry.status, 201, 'MVP can still use normal buyer enquiries')
  const selfEnquiryRow = await db.enquiry.findUnique({ where: { id: selfEnquiry.body.enquiry.id } })
  assert.equal(selfEnquiryRow?.affiliateReferralId, null, 'self-referral is not attributed')
  const selfConversion = await requestJson('/api/my/affiliate-conversions', {
    method: 'POST',
    body: JSON.stringify({
      referralCode, enquiryId: selfEnquiry.body.enquiry.id, quantity: 1, productSubtotal: 100000,
      idempotencyKey: randomUUID(), confirmGenuineSale: true,
    }),
  }, merchant.token)
  assertStatus(selfConversion.status, 400, 'MVP self-enquiry cannot become an attributed partner sale')

  const merchantSales = await requestJson('/api/my/affiliate-conversions', {}, merchant.token)
  assertStatus(merchantSales.status, 200, 'merchant can view partner sale records')
  assert.equal(merchantSales.body.conversions.length, 1, 'merchant sees only the single genuine recorded sale')

  console.log('MVP partner workflow passed: offer ownership, application, approval, referral, enquiry attribution, privacy, commission arithmetic, idempotency, clearing, payout evidence and self-referral rejection.')
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(async () => {
  if (userIds.length) {
    await db.affiliateConversion.deleteMany({ where: { OR: [{ merchantId: { in: userIds } }, { mvpId: { in: userIds } }] } }).catch(() => undefined)
    await db.enquiry.deleteMany({ where: { OR: [{ merchantId: { in: userIds } }, { shopperId: { in: userIds } }] } }).catch(() => undefined)
    await db.affiliateOffer.deleteMany({ where: { merchantId: { in: userIds } } }).catch(() => undefined)
    await db.listing.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined)
    await db.businessProfile.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined)
    await db.session.deleteMany({ where: { id: { in: sessionIds } } }).catch(() => undefined)
    await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined)
  }
  await db.$disconnect()
})
