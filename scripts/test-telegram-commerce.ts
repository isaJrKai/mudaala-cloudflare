/**
 * Telegram commerce boundary tests.
 *
 * Run against the disposable CI database and local app:
 *   npx tsx scripts/test-telegram-commerce.ts
 *
 * Covers public/registered contact-token creation, self-enquiry prevention,
 * seller opt-in, saved-product persistence, account isolation and the 40-item
 * cap. It does not call Telegram or Groq.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { listingCreateSchema } from '../src/lib/validation'
import { publishListingForSeller } from '../src/lib/listing-publisher'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required for Telegram commerce tests')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 5 }) })
const BASE = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
const userIds: string[] = []
const sessionIds: string[] = []
const settingKeys: string[] = []
const listingIds: string[] = []
const telegramRequests: Array<{ method: string; body: Record<string, unknown> }> = []
let telegramMock: Server | null = null
const TELEGRAM_WEBHOOK_SECRET = 'ci-telegram-webhook-secret'

type TestUser = { id: string; token: string; phone: string }

function testTagCode(): string {
  const alphabet = '23456789abcdefghjkmnpqrstuvwxyz'
  return Array.from(randomBytes(10), (byte) => alphabet[byte % alphabet.length]).join('')
}

async function createUser(label: string): Promise<TestUser> {
  const phone = '+2567' + String(Math.floor(10_000_000 + Math.random() * 89_999_999))
  const user = await db.user.create({
    data: { phone, name: 'Telegram test ' + label + ' ' + suffix, country: 'UG', passwordHash: 'test-only-not-a-login-secret' },
    select: { id: true, phone: true },
  })
  userIds.push(user.id)
  const token = randomBytes(32).toString('hex')
  await db.session.create({ data: { id: token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60 * 1000) } })
  sessionIds.push(token)
  return { id: user.id, phone: user.phone, token }
}

async function createListing(userId: string, phone: string, index: number, photos: string[] = ['/uploads/test-telegram-product.jpg'], titleTag = '') {
  const listing = await db.listing.create({
    data: {
      userId,
      type: 'OFFER',
      title: 'Telegram boundary test product ' + suffix + ' ' + index + (titleTag ? ' ' + titleTag : ''),
      description: 'A real database fixture used only by the Telegram commerce test.',
      category: 'electronics',
      price: 15000 + index,
      currency: 'UGX',
      county: 'Kampala',
      country: 'UG',
      contactPhone: phone,
      photos: JSON.stringify(photos),
      expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    },
    select: { id: true },
  })
  listingIds.push(listing.id)
  return listing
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

function assertStatus(actual: number, expected: number, label: string) {
  assert.equal(actual, expected, label + ': expected HTTP ' + expected + ', got ' + actual)
}

async function startTelegramMock() {
  telegramMock = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => { raw += chunk.toString('utf8') })
    request.on('end', () => {
      const method = (request.url || '').split('/').pop() || ''
      const body = JSON.parse(raw || '{}') as Record<string, unknown>
      telegramRequests.push({ method, body })
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ ok: true, result: { message_id: telegramRequests.length } }))
    })
  })
  await new Promise<void>((resolve, reject) => {
    telegramMock!.once('error', reject)
    telegramMock!.listen(4010, '127.0.0.1', resolve)
  })
}

async function postTelegramUpdate(update: Record<string, unknown>) {
  const updateId = Number(update.update_id)
  if (Number.isSafeInteger(updateId)) settingKeys.push('telegram:update:' + updateId)
  const response = await fetch(BASE + '/api/telegram/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-telegram-bot-api-secret-token': TELEGRAM_WEBHOOK_SECRET,
    },
    body: JSON.stringify(update),
  })
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}

async function run() {
  const webhookRegistration = await readFile(new URL('./register-telegram-webhook.mjs', import.meta.url), 'utf8')
  assert.match(webhookRegistration, /allowed_updates:\s*\[[^\]]*'message'[^\]]*'callback_query'/, 'Telegram webhook must subscribe to callback_query so buyers can confirm enquiries')
  assert.match(webhookRegistration, /allowed_updates:\s*\[[^\]]*'inline_query'/, 'Telegram webhook must subscribe to inline_query so inline mode receives updates')
  assert.match(webhookRegistration, /telegram\('getMe'\)/, 'Telegram registration must verify its bot token before calling setWebhook')
  assert.match(webhookRegistration, /MudaalaMerchantbot/, 'Telegram registration must reject tokens for the wrong bot')
  const webhookWorkflow = await readFile(new URL('../.github/workflows/register-telegram-webhook.yml', import.meta.url), 'utf8')
  assert.match(webhookWorkflow, /--verify-only/, 'Webhook workflow must preflight the Telegram token before changing Worker secrets')
  assert.match(webhookWorkflow, /secret put TELEGRAM_BOT_TOKEN/, 'Webhook workflow must keep the production Worker token synchronized with GitHub Actions')
  assert.match(webhookWorkflow, /createHmac\('sha256', token\)/, 'Webhook workflow must derive a stable secret so retries do not desynchronize the Worker and Telegram')
  const merchant = await createUser('merchant')
  const shopper = await createUser('shopper')
  const stranger = await createUser('stranger')
  await db.businessProfile.create({
    data: {
      userId: merchant.id,
      businessName: 'Telegram boundary test shop ' + suffix,
      phone: merchant.phone,
      shopCode: 'MD-' + String(1000 + Number.parseInt(suffix.slice(0, 3), 16) % 8000).padStart(4, '0'),
    },
  })
  await db.businessProfile.create({
    data: {
      userId: stranger.id,
      businessName: 'Telegram boundary test second shop ' + suffix,
      phone: stranger.phone,
      shopCode: 'MD-' + String(1000 + ((Number.parseInt(suffix.slice(0, 3), 16) % 8000) + 1) % 8000).padStart(4, '0'),
    },
  })
  const merchantListing = await createListing(merchant.id, merchant.phone, 0)
  const noPhotoListing = await createListing(merchant.id, merchant.phone, 101, [])
  // Telegram inline photo results are JPEG-only; web uploads can be PNG or WebP.
  const pngTag = 'pngphoto' + suffix.toLowerCase()
  const webpTag = 'webpphoto' + suffix.toLowerCase()
  const pngListing = await createListing(merchant.id, merchant.phone, 102, ['/uploads/test-telegram-product.png'], pngTag)
  const webpListing = await createListing(merchant.id, merchant.phone, 103, ['/uploads/test-telegram-product.webp'], webpTag)

  // Use a separate listing fixture so the Telegram token test can count its own enquiries independently.
  const inAppListing = await createListing(merchant.id, merchant.phone, 98)
  const basketPrimaryListing = await createListing(merchant.id, merchant.phone, 97, [], 'basket-first')
  const basketSecondListing = await createListing(merchant.id, merchant.phone, 96, [], 'basket-second')
  // This fixture explicitly sells by kilogram, so a 1.5-unit basket line is valid.
  await db.listing.update({ where: { id: basketSecondListing.id }, data: { unit: 'kg' } })
  const crossShopListing = await createListing(stranger.id, stranger.phone, 95, [], 'cross-shop')
  const wrongOwnerTag = await db.shopTag.create({
    data: { ownerId: stranger.id, tagCode: testTagCode(), label: 'Another seller tag' },
  })
  const firstSourceTag = await db.shopTag.create({
    data: { ownerId: merchant.id, tagCode: testTagCode(), label: 'Market entrance' },
  })
  const laterSourceTag = await db.shopTag.create({
    data: { ownerId: merchant.id, tagCode: testTagCode(), label: 'Counter' },
  })
  const disabledSourceTag = await db.shopTag.create({
    data: { ownerId: merchant.id, tagCode: testTagCode(), label: 'Disabled tag', status: 'DISABLED' },
  })
  const wrongOwnerSourceListing = await createListing(merchant.id, merchant.phone, 94, [], 'wrong-owner-tag')
  const disabledSourceListing = await createListing(merchant.id, merchant.phone, 93, [], 'disabled-tag')

  // Native Mudaala messaging must create a durable WEB enquiry without any
  // Telegram opt-in, notify the seller inbox, and keep both sides private.
  const inAppEnquiryResponse = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: inAppListing.id,
      sourceTagCode: firstSourceTag.tagCode,
      message: 'Hello, is this product available? I would like to know more.',
    }),
  }, shopper.token)
  assertStatus(inAppEnquiryResponse.status, 201, 'buyer in-app enquiry')
  const inAppEnquiryId = inAppEnquiryResponse.body.enquiry?.id
  assert.ok(inAppEnquiryId, 'in-app enquiry returns its conversation id')
  const inAppEnquiry = await db.enquiry.findUnique({ where: { id: inAppEnquiryId } })
  assert.equal(inAppEnquiry?.contactChannel, 'WEB', 'native Mudaala conversation uses the existing WEB channel')
  assert.equal(inAppEnquiry?.shopperId, shopper.id, 'native enquiry is linked to the buyer account')
  assert.equal(inAppEnquiry?.sourceTagId, firstSourceTag.id, 'active tag owned by the listing seller is attached to the enquiry')

  const laterTagMessage = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: inAppListing.id,
      sourceTagCode: laterSourceTag.tagCode,
      message: 'Following up from a second tag location.',
    }),
  }, shopper.token)
  assertStatus(laterTagMessage.status, 201, 'follow-up enquiry from another tag')
  const preservedSource = await db.enquiry.findUnique({ where: { id: inAppEnquiryId }, select: { sourceTagId: true } })
  assert.equal(preservedSource?.sourceTagId, firstSourceTag.id, 'a later tag cannot overwrite first-touch attribution')

  const foreignTagAttempt = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: wrongOwnerSourceListing.id,
      sourceTagCode: wrongOwnerTag.tagCode,
      message: 'The other seller tag must not claim this enquiry.',
    }),
  }, shopper.token)
  assertStatus(foreignTagAttempt.status, 201, 'foreign tag does not block an enquiry')
  const foreignTagEnquiry = await db.enquiry.findFirst({
    where: { listingId: wrongOwnerSourceListing.id, shopperId: shopper.id, contactChannel: 'WEB' },
    select: { sourceTagId: true },
  })
  assert.equal(foreignTagEnquiry?.sourceTagId, null, 'a tag owned by another seller receives no attribution')

  const disabledTagAttempt = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: disabledSourceListing.id,
      sourceTagCode: disabledSourceTag.tagCode,
      message: 'A disabled tag must not receive attribution.',
    }),
  }, shopper.token)
  assertStatus(disabledTagAttempt.status, 201, 'disabled tag does not block an enquiry')
  const disabledTagEnquiry = await db.enquiry.findFirst({
    where: { listingId: disabledSourceListing.id, shopperId: shopper.id, contactChannel: 'WEB' },
    select: { sourceTagId: true },
  })
  assert.equal(disabledTagEnquiry?.sourceTagId, null, 'a disabled tag receives no attribution')

  const completedTagSale = await db.sale.create({
    data: { userId: merchant.id, enquiryId: inAppEnquiryId, status: 'COMPLETED', channel: 'MUDAALA', currency: 'UGX' },
    select: { id: true },
  })
  const voidedTagSale = await db.sale.create({
    data: { userId: merchant.id, enquiryId: inAppEnquiryId, status: 'VOIDED', channel: 'MUDAALA', currency: 'UGX' },
    select: { id: true },
  })
  assert.ok(completedTagSale.id && voidedTagSale.id, 'tag-attributed sale fixtures created')

  const ownerTags = await requestJson('/api/my/tags', {}, merchant.token)
  assertStatus(ownerTags.status, 200, 'seller tag analytics')
  const ownerFirstTag = ownerTags.body.tags.find((tag: { id: string }) => tag.id === firstSourceTag.id)
  assert.equal(ownerFirstTag?.enquiries30d, 1, 'seller sees one enquiry linked to the first-touch tag')
  assert.equal(ownerFirstTag?.sales30d, 1, 'seller sees one completed recorded sale, excluding voided sales')
  assert.equal('shopperId' in (ownerFirstTag ?? {}), false, 'tag analytics never exposes buyer account identity')
  assert.equal('buyerKey' in (ownerFirstTag ?? {}), false, 'tag analytics never exposes buyer identity hashes')
  assert.equal(ownerTags.body.tags.some((tag: { id: string }) => tag.id === wrongOwnerTag.id), false, 'seller cannot see another shop physical tag')

  const sellerAlert = await db.notification.findFirst({
    where: { userId: merchant.id, type: 'NEW_ENQUIRY', listingId: inAppListing.id },
  })
  assert.ok(sellerAlert, 'seller receives a persistent in-app notification while offline')

  const sellerInbox = await requestJson('/api/enquiries', {}, merchant.token)
  assertStatus(sellerInbox.status, 200, 'seller enquiry inbox')
  assert.ok(sellerInbox.body.enquiries.some((item: { id: string }) => item.id === inAppEnquiryId), 'seller inbox contains the buyer enquiry')
  const buyerInbox = await requestJson('/api/enquiries', {}, shopper.token)
  assertStatus(buyerInbox.status, 200, 'buyer messages inbox')
  assert.ok(buyerInbox.body.enquiries.some((item: { id: string }) => item.id === inAppEnquiryId), 'buyer can retrieve the same conversation')
  const buyerEnquiryItem = buyerInbox.body.enquiries.find((item: { id: string }) => item.id === inAppEnquiryId)
  assert.equal(buyerEnquiryItem?.sellerPhone, merchant.phone, 'buyer can access the seller phone only after opening the enquiry')
  const sellerEnquiryItem = sellerInbox.body.enquiries.find((item: { id: string }) => item.id === inAppEnquiryId)
  assert.equal(sellerEnquiryItem?.sellerPhone, null, 'merchant inbox does not receive a buyer contact number')
  const privateMessages = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages', {}, stranger.token)
  assertStatus(privateMessages.status, 404, 'unrelated account cannot read native conversation')

  // A basket creates one existing WEB conversation, with every active same-shop
  // product and quantity stored as a private, durable message snapshot.
  const basketEnquiryResponse = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: basketPrimaryListing.id,
      items: [
        { listingId: basketPrimaryListing.id, qty: 2 },
        { listingId: basketSecondListing.id, qty: 1.5 },
      ],
      message: 'Please confirm availability and the final prices for these products.',
    }),
  }, shopper.token)
  assertStatus(basketEnquiryResponse.status, 201, 'multi-product basket enquiry')
  const basketEnquiryId = basketEnquiryResponse.body.enquiry?.id
  assert.ok(basketEnquiryId, 'basket enquiry returns one conversation id')
  assert.equal(basketEnquiryResponse.body.basketItemCount, 2, 'basket response confirms both products were attached')
  const basketEnquiry = await db.enquiry.findUnique({ where: { id: basketEnquiryId } })
  assert.equal(basketEnquiry?.contactChannel, 'WEB', 'basket enquiry reuses the native WEB conversation channel')
  assert.equal(await db.enquiry.count({
    where: {
      listingId: { in: [basketPrimaryListing.id, basketSecondListing.id] },
      merchantId: merchant.id,
      shopperId: shopper.id,
      status: 'OPEN',
      contactChannel: 'WEB',
    },
  }), 1, 'one basket creates one conversation, not one thread per product')
  const basketMessage = await db.enquiryMessage.findFirst({
    where: { enquiryId: basketEnquiryId, senderUserId: shopper.id },
    orderBy: { createdAt: 'desc' },
    select: { basketSnapshot: true },
  })
  const basketSnapshot = basketMessage?.basketSnapshot as Array<{
    listingId: string; title: string; quantity: number; price: number | null; currency: string; unit: string | null; availabilityStatus: string
  }> | null
  assert.equal(basketSnapshot?.length, 2, 'message snapshot retains both basket products')
  assert.equal(basketSnapshot?.[0]?.listingId, basketPrimaryListing.id, 'basket keeps the lead listing first')
  assert.equal(basketSnapshot?.[0]?.quantity, 2, 'first product quantity is preserved')
  assert.equal(basketSnapshot?.[1]?.listingId, basketSecondListing.id, 'second product is not lost')
  assert.equal(basketSnapshot?.[1]?.quantity, 1.5, 'fractional measured quantity is preserved')
  assert.equal(basketSnapshot?.[1]?.unit, 'kg', 'fractional basket quantity retains its measured unit')
  assert.equal(basketSnapshot?.[1]?.title.includes('basket-second'), true, 'snapshot captures current product title')

  const crossShopBasket = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: basketPrimaryListing.id,
      items: [
        { listingId: basketPrimaryListing.id, qty: 1 },
        { listingId: crossShopListing.id, qty: 1 },
      ],
      message: 'This cross-shop basket must be rejected.',
    }),
  }, shopper.token)
  assertStatus(crossShopBasket.status, 409, 'one enquiry cannot mix products from different sellers')

  // A second merchant's private enquiry must remain in that merchant's tenant.
  // Client-supplied participant IDs are deliberately hostile: the API must
  // derive the shopper from the session and the merchant from the listing.
  const secondSellerEnquiryResponse = await requestJson('/api/enquiries', {
    method: 'POST',
    body: JSON.stringify({
      listingId: crossShopListing.id,
      merchantId: merchant.id,
      shopperId: stranger.id,
      message: 'This enquiry belongs only to the second seller and the signed-in shopper.',
    }),
  }, shopper.token)
  assertStatus(secondSellerEnquiryResponse.status, 201, 'shopper can enquire with the second seller')
  const secondSellerEnquiryId = secondSellerEnquiryResponse.body.enquiry?.id
  assert.ok(secondSellerEnquiryId, 'second seller enquiry returns a private conversation id')
  const secondSellerEnquiry = await db.enquiry.findUnique({
    where: { id: secondSellerEnquiryId },
    select: { merchantId: true, shopperId: true, listingId: true },
  })
  assert.deepEqual(secondSellerEnquiry, {
    merchantId: stranger.id,
    shopperId: shopper.id,
    listingId: crossShopListing.id,
  }, 'server-derived participant and tenant IDs cannot be reassigned by request fields')

  const firstSellerInboxAfterSecondShop = await requestJson('/api/enquiries', {}, merchant.token)
  assertStatus(firstSellerInboxAfterSecondShop.status, 200, 'first seller inbox remains available')
  assert.equal(
    firstSellerInboxAfterSecondShop.body.enquiries.some((item: { id: string }) => item.id === secondSellerEnquiryId),
    false,
    'first seller cannot see another merchant\'s buyer enquiry',
  )
  const secondSellerInbox = await requestJson('/api/enquiries', {}, stranger.token)
  assertStatus(secondSellerInbox.status, 200, 'second seller can read their own enquiry inbox')
  assert.ok(
    secondSellerInbox.body.enquiries.some((item: { id: string }) => item.id === secondSellerEnquiryId),
    'second seller can see their own buyer enquiry',
  )

  const foreignThreadRead = await requestJson(
    '/api/enquiries/' + encodeURIComponent(secondSellerEnquiryId) + '/messages',
    {},
    merchant.token,
  )
  assertStatus(foreignThreadRead.status, 404, 'first seller cannot read another merchant conversation')
  const foreignMessageCountBefore = await db.enquiryMessage.count({ where: { enquiryId: secondSellerEnquiryId } })
  const foreignThreadReply = await requestJson(
    '/api/enquiries/' + encodeURIComponent(secondSellerEnquiryId) + '/messages',
    {
      method: 'POST',
      body: JSON.stringify({
        message: 'This write must not cross the merchant boundary.',
        clientMessageId: randomUUID(),
      }),
    },
    merchant.token,
  )
  assertStatus(foreignThreadReply.status, 404, 'first seller cannot send a message to another merchant conversation')
  assert.equal(
    await db.enquiryMessage.count({ where: { enquiryId: secondSellerEnquiryId } }),
    foreignMessageCountBefore,
    'rejected cross-merchant message write creates no message row',
  )

  const firstSellerUnifiedInbox = await requestJson('/api/conversations?limit=40&filter=all', {}, merchant.token)
  assertStatus(firstSellerUnifiedInbox.status, 200, 'first seller unified inbox remains available')
  assert.equal(
    firstSellerUnifiedInbox.body.conversations.some((item: { id: string }) => item.id === secondSellerEnquiryId),
    false,
    'unified inbox cannot leak a different merchant enquiry',
  )
  const secondSellerUnifiedInbox = await requestJson('/api/conversations?limit=40&filter=all', {}, stranger.token)
  assertStatus(secondSellerUnifiedInbox.status, 200, 'second seller unified inbox is available')
  assert.ok(
    secondSellerUnifiedInbox.body.conversations.some((item: { id: string }) => item.id === secondSellerEnquiryId),
    'unified inbox returns the enquiry to its actual merchant',
  )

  const foreignInboxState = await requestJson('/api/conversations/inbox-state', {
    method: 'POST',
    body: JSON.stringify({ kind: 'PRODUCT_ENQUIRY', id: secondSellerEnquiryId, action: 'ARCHIVE' }),
  }, merchant.token)
  assertStatus(foreignInboxState.status, 404, 'foreign merchant cannot archive another shop enquiry')
  assert.equal(
    await db.enquiryInboxState.count({ where: { enquiryId: secondSellerEnquiryId, userId: merchant.id } }),
    0,
    'rejected foreign inbox-state mutation creates no state row',
  )
  const ownerInboxState = await requestJson('/api/conversations/inbox-state', {
    method: 'POST',
    body: JSON.stringify({ kind: 'PRODUCT_ENQUIRY', id: secondSellerEnquiryId, action: 'ARCHIVE' }),
  }, stranger.token)
  assertStatus(ownerInboxState.status, 200, 'actual merchant can archive their own enquiry')
  assert.equal(
    await db.enquiryInboxState.count({ where: { enquiryId: secondSellerEnquiryId, userId: stranger.id } }),
    1,
    'inbox state is stored under the acting participant only',
  )

  const foreignConsent = await requestJson('/api/enquiries/' + encodeURIComponent(secondSellerEnquiryId) + '/follow-up-consent', {
    method: 'PATCH',
    body: JSON.stringify({ consent: true }),
  }, merchant.token)
  assertStatus(foreignConsent.status, 404, 'merchant cannot grant or change shopper follow-up consent')
  const secondShopperConsent = await requestJson('/api/enquiries/' + encodeURIComponent(secondSellerEnquiryId) + '/follow-up-consent', {
    method: 'PATCH',
    body: JSON.stringify({ consent: true }),
  }, shopper.token)
  assertStatus(secondShopperConsent.status, 200, 'only the participating shopper can grant follow-up consent')
  assert.ok(secondShopperConsent.body.followUpConsentAt, 'shopper consent is recorded')
  const merchantConsentRevoke = await requestJson('/api/enquiries/' + encodeURIComponent(secondSellerEnquiryId) + '/follow-up-consent', {
    method: 'PATCH',
    body: JSON.stringify({ consent: false }),
  }, stranger.token)
  assertStatus(merchantConsentRevoke.status, 404, 'merchant cannot revoke or alter shopper-owned consent')
  assert.ok(
    (await db.enquiry.findUnique({ where: { id: secondSellerEnquiryId }, select: { followUpConsentAt: true } }))?.followUpConsentAt,
    'rejected merchant consent mutation leaves shopper consent unchanged',
  )
  const shopperConsentRevoke = await requestJson('/api/enquiries/' + encodeURIComponent(secondSellerEnquiryId) + '/follow-up-consent', {
    method: 'PATCH',
    body: JSON.stringify({ consent: false }),
  }, shopper.token)
  assertStatus(shopperConsentRevoke.status, 200, 'shopper can revoke their own follow-up consent')
  assert.equal(
    (await db.enquiry.findUnique({ where: { id: secondSellerEnquiryId }, select: { followUpConsentAt: true } }))?.followUpConsentAt,
    null,
    'shopper revocation is persisted',
  )

  const sellerConversationInbox = await requestJson('/api/conversations?limit=40&filter=all', {}, merchant.token)
  assertStatus(sellerConversationInbox.status, 200, 'seller conversation inbox returns basket context')
  const sellerBasketThread = sellerConversationInbox.body.conversations.find((item: { id: string }) => item.id === basketEnquiryId)
  assert.equal(sellerBasketThread?.basketItems?.length, 2, 'seller sees every attached basket product in the existing inbox')
  assert.equal(sellerBasketThread?.contextLabel, 'Basket enquiry · 2 products', 'seller inbox identifies a multi-product enquiry')
  assert.equal(sellerBasketThread?.sellerPhone, null, 'basket context does not expose buyer contact details to the seller')
  const buyerConversationInbox = await requestJson('/api/conversations?limit=40&filter=all', {}, shopper.token)
  const buyerBasketThread = buyerConversationInbox.body.conversations.find((item: { id: string }) => item.id === basketEnquiryId)
  assert.equal(buyerBasketThread?.basketItems?.length, 2, 'buyer sees the same full basket context')
  const strangerConversationInbox = await requestJson('/api/conversations?limit=40&filter=all', {}, stranger.token)
  assert.equal(strangerConversationInbox.body.conversations.some((item: { id: string }) => item.id === basketEnquiryId), false, 'unrelated account cannot read basket products')

  const inAppReply = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages', {
    method: 'POST',
    body: JSON.stringify({ message: 'Yes, it is available. You can ask me anything here.' }),
  }, merchant.token)
  assertStatus(inAppReply.status, 201, 'seller replies inside Mudaala')
  assert.equal(inAppReply.body.message?.deliveryStatus, 'SENT', 'in-app reply is saved without requiring Telegram delivery')
  const buyerThread = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages', {}, shopper.token)
  assertStatus(buyerThread.status, 200, 'buyer can read seller reply')
  assert.equal(buyerThread.body.messages.length, 3, 'buyer sees both shopper messages and the seller reply in the shared conversation')

  // Product enquiry histories use the same bounded, keyset-paged thread
  // surface while retaining the old unpaged API response for legacy callers.
  const legacyMessages = Array.from({ length: 55 }, (_, index) => ({
    id: randomUUID(),
    enquiryId: inAppEnquiryId,
    senderType: 'SHOPPER',
    senderUserId: shopper.id,
    body: 'Historical enquiry message ' + index,
    deliveryStatus: 'SENT',
    createdAt: new Date(Date.UTC(2026, 9, 1, 0, 0, index)),
  }))
  await db.enquiryMessage.createMany({ data: legacyMessages })
  const legacyHistory = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages', {}, shopper.token)
  assertStatus(legacyHistory.status, 200, 'legacy product message history remains available')
  assert.equal(legacyHistory.body.messages.length, 58, 'legacy caller keeps the existing unpaged history contract')
  const enquiryHistoryFirstPage = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages?limit=50', {}, shopper.token)
  assertStatus(enquiryHistoryFirstPage.status, 200, 'product enquiry returns a bounded latest history page')
  assert.equal(enquiryHistoryFirstPage.body.messages.length, 50, 'product history page is capped at fifty entries')
  assert.ok(enquiryHistoryFirstPage.body.nextCursor, 'long product enquiry history returns an opaque cursor')
  const enquiryHistorySecondPage = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages?limit=50&cursor=' + encodeURIComponent(enquiryHistoryFirstPage.body.nextCursor), {}, shopper.token)
  assertStatus(enquiryHistorySecondPage.status, 200, 'product enquiry supports loading earlier history')
  const enquiryFirstPageIds = new Set(enquiryHistoryFirstPage.body.messages.map((item: { id: string }) => item.id))
  assert.equal(enquiryHistorySecondPage.body.messages.some((item: { id: string }) => enquiryFirstPageIds.has(item.id)), false, 'product history pages do not repeat messages')
  assert.equal(enquiryHistorySecondPage.body.nextCursor, null, 'last product history page has no older cursor')
  const invalidEnquiryCursor = await requestJson('/api/enquiries/' + encodeURIComponent(inAppEnquiryId) + '/messages?cursor=invalid&limit=50', {}, shopper.token)
  assertStatus(invalidEnquiryCursor.status, 400, 'malformed product history cursor is rejected')

  // A retry of the same server-side Telegram draft must return its original
  // listing, not create a second public listing.
  const idempotentListingData = listingCreateSchema.parse({
    type: 'OFFER',
    title: 'Telegram idempotency product ' + suffix,
    description: 'A test product used to verify safe retry behaviour for Telegram publishing.',
    category: 'electronics',
    price: 125000,
    priceNegotiable: false,
    unit: 'piece',
    quantity: null,
    county: 'Kampala',
    country: 'UG',
    area: null,
    contactPhone: merchant.phone,
    contactWhatsapp: null,
    photos: [],
  })
  const publicationKey = 'telegram-draft-test:' + suffix
  settingKeys.push('listing-publish:' + createHash('sha256').update(publicationKey).digest('hex'))
  const firstPublication = await publishListingForSeller({
    seller: { id: merchant.id, country: 'UG' },
    data: idempotentListingData,
    ipKey: 'telegram-test-' + suffix,
    idempotencyKey: publicationKey,
  })
  const retryPublication = await publishListingForSeller({
    seller: { id: merchant.id, country: 'UG' },
    data: idempotentListingData,
    ipKey: 'telegram-test-' + suffix,
    idempotencyKey: publicationKey,
  })
  listingIds.push(firstPublication.id)
  assert.equal(retryPublication.id, firstPublication.id, 'repeating a Telegram draft publication returns the original listing')
  assert.equal(await db.listing.count({ where: { id: firstPublication.id, userId: merchant.id } }), 1, 'idempotent publication creates only one listing')

  const merchantSettingKey = 'telegram:merchant:' + merchant.id
  settingKeys.push(merchantSettingKey)
  await db.appSetting.create({
    data: {
      key: merchantSettingKey,
      value: JSON.stringify({ enabled: true, activatedAt: new Date().toISOString(), chatId: 712345678 }),
    },
  })

  // Guest buyers can request a listing-bound link, but the raw capability is
  // returned only once and the database stores its digest.
  const guestTokenResponse = await requestJson('/api/telegram/contact-token', {
    method: 'POST',
    body: JSON.stringify({ listingId: merchantListing.id }),
  })
  assertStatus(guestTokenResponse.status, 201, 'guest contact token')
  assert.deepEqual(Object.keys(guestTokenResponse.body).sort(), ['expiresInSeconds', 'listingTitle', 'url'], 'public token response exposes no account or seller identifiers')
  const guestUrl = new URL(guestTokenResponse.body.url)
  const guestRawToken = guestUrl.searchParams.get('start')
  assert.ok(guestRawToken, 'guest Telegram URL contains a start token')
  const guestToken = await db.enquiryContactToken.findUnique({
    where: { tokenHash: createHash('sha256').update(guestRawToken!).digest('hex') },
  })
  assert.ok(guestToken, 'guest token digest persisted')
  assert.equal(guestToken.shopperId, null, 'guest token does not claim a Mudaala account')
  assert.ok(guestToken.expiresAt.getTime() > Date.now(), 'guest token expires in the future')
  assert.ok(guestToken.expiresAt.getTime() <= Date.now() + 10 * 60 * 1000 + 5000, 'guest token lifetime is bounded')

  // A signed-in shopper is attached to the capability, but the webhook
  // must prove that the Telegram identity is linked to this exact account.
  const accountTokenResponse = await requestJson('/api/telegram/contact-token', {
    method: 'POST',
    body: JSON.stringify({ listingId: merchantListing.id }),
  }, shopper.token)
  assertStatus(accountTokenResponse.status, 201, 'registered shopper contact token')
  const accountRawToken = new URL(accountTokenResponse.body.url).searchParams.get('start')
  assert.ok(accountRawToken, 'registered shopper Telegram URL contains a start token')
  const accountToken = await db.enquiryContactToken.findUnique({
    where: { tokenHash: createHash('sha256').update(accountRawToken!).digest('hex') },
  })
  assert.ok(accountToken, 'registered shopper token digest persisted')
  assert.equal(accountToken.shopperId, shopper.id, 'registered shopper identity is persisted on the capability')

  // Exercise the actual webhook and Bot API delivery code against a local mock.
  // No real Telegram messages or external API calls are made by this test.
  await startTelegramMock()
  const merchantTelegramId = 8_120_000_000 + Math.floor(Math.random() * 100_000)
  const buyerTelegramId = merchantTelegramId + 1
  const secondBuyerTelegramId = merchantTelegramId + 2
  const updateBase = 1_000_000 + Math.floor(Math.random() * 100_000)
  const merchantMappingKey = 'telegram:user:' + createHash('sha256').update(String(merchantTelegramId)).digest('hex')
  const merchantChatKey = 'telegram:chat:' + createHash('sha256').update(String(merchantTelegramId)).digest('hex')
  const buyerChatKey = 'telegram:chat:' + createHash('sha256').update(String(buyerTelegramId)).digest('hex')
  settingKeys.push(merchantMappingKey, merchantChatKey, buyerChatKey)

  const linkCodeResponse = await requestJson('/api/telegram/link-code', { method: 'POST', body: '{}' }, merchant.token)
  assertStatus(linkCodeResponse.status, 201, 'merchant Telegram link code')
  const linkCode = String(linkCodeResponse.body.code)
  const linkCodeKey = 'telegram:link-code:' + createHash('sha256').update(linkCode).digest('hex')
  settingKeys.push(linkCodeKey)
  const linked = await postTelegramUpdate({
    update_id: updateBase + 1,
    message: { text: '/link ' + linkCode, chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(linked.status, 200, 'Telegram merchant linking webhook')
  const merchantMapping = await db.appSetting.findUnique({ where: { key: merchantMappingKey } })
  assert.ok(merchantMapping, 'Telegram identity mapping is created')
  assert.equal((JSON.parse(merchantMapping.value) as { userId: string }).userId, merchant.id, 'Telegram identity maps to the intended merchant')
  const linkedMerchantSettings = await db.appSetting.findUnique({ where: { key: merchantSettingKey } })
  assert.ok(linkedMerchantSettings, 'merchant Telegram settings remain available')
  assert.equal((JSON.parse(linkedMerchantSettings.value) as { chatId: number }).chatId, merchantTelegramId, 'private chat destination is recorded')
  assert.equal((JSON.parse(linkedMerchantSettings.value) as { enabled: boolean }).enabled, true, 'linking preserves explicit enquiry opt-in')
  assert.equal(await db.appSetting.findUnique({ where: { key: linkCodeKey } }), null, 'link code is consumed exactly once')

  const conflictingCodeResponse = await requestJson('/api/telegram/link-code', { method: 'POST', body: '{}' }, stranger.token)
  assertStatus(conflictingCodeResponse.status, 201, 'second account link code')
  const conflictingCode = String(conflictingCodeResponse.body.code)
  const conflictingCodeKey = 'telegram:link-code:' + createHash('sha256').update(conflictingCode).digest('hex')
  settingKeys.push(conflictingCodeKey)
  const conflict = await postTelegramUpdate({
    update_id: updateBase + 2,
    message: { text: '/link ' + conflictingCode, chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(conflict.status, 200, 'conflicting Telegram link webhook')
  assert.ok(await db.appSetting.findUnique({ where: { key: conflictingCodeKey } }), 'conflicting account code is not consumed')
  const mappingAfterConflict = await db.appSetting.findUnique({ where: { key: merchantMappingKey } })
  assert.equal((JSON.parse(mappingAfterConflict!.value) as { userId: string }).userId, merchant.id, 'a Telegram identity cannot be reassigned by a competing code')

  // Link the shopper's Telegram identity to the same Mudaala account
  // before opening an account-bound enquiry capability.
  const shopperLinkCodeResponse = await requestJson('/api/telegram/link-code', { method: 'POST', body: '{}' }, shopper.token)
  assertStatus(shopperLinkCodeResponse.status, 201, 'shopper Telegram link code')
  const shopperLinkCode = String(shopperLinkCodeResponse.body.code)
  const shopperLinkCodeKey = 'telegram:link-code:' + createHash('sha256').update(shopperLinkCode).digest('hex')
  const shopperMappingKey = 'telegram:user:' + createHash('sha256').update(String(buyerTelegramId)).digest('hex')
  const shopperAccountKey = 'telegram:account:' + shopper.id
  const shopperTelegramSettingsKey = 'telegram:merchant:' + shopper.id
  settingKeys.push(shopperLinkCodeKey, shopperMappingKey, shopperAccountKey, shopperTelegramSettingsKey)
  const shopperLinked = await postTelegramUpdate({
    update_id: updateBase + 30,
    message: { text: '/link ' + shopperLinkCode, chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } },
  })
  assertStatus(shopperLinked.status, 200, 'shopper Telegram identity linking')
  const shopperMapping = await db.appSetting.findUnique({ where: { key: shopperMappingKey } })
  assert.equal((JSON.parse(shopperMapping!.value) as { userId: string }).userId, shopper.id, 'shopper Telegram identity is linked to the intended account')
  const shopperTelegramStatus = await requestJson('/api/telegram/merchant', {}, shopper.token)
  assertStatus(shopperTelegramStatus.status, 200, 'linked shopper Telegram settings')
  assert.equal(shopperTelegramStatus.body.connected, true, 'shopper account connection is recorded')
  assert.equal(shopperTelegramStatus.body.hasShopProfile, false, 'shopper is not misclassified as a merchant')
  assert.equal(shopperTelegramStatus.body.enabled, false, 'shopper account cannot silently opt into seller enquiries')
  const shopperCannotOptIn = await requestJson('/api/telegram/merchant', {
    method: 'PUT', body: JSON.stringify({ enabled: true }),
  }, shopper.token)
  assertStatus(shopperCannotOptIn.status, 409, 'shopper cannot enable seller enquiries without a shop profile')

  // A forwarded account-bound token must not create an enquiry for the wrong
  // Mudaala account, even if the other Telegram user presses a crafted callback.
  const mismatchedChatId = secondBuyerTelegramId
  settingKeys.push('telegram:chat:' + createHash('sha256').update(String(mismatchedChatId)).digest('hex'))
  const mismatchedStart = await postTelegramUpdate({
    update_id: updateBase + 31,
    message: { text: '/start ' + accountRawToken, chat: { id: mismatchedChatId, type: 'private' }, from: { id: mismatchedChatId } },
  })
  assertStatus(mismatchedStart.status, 200, 'mismatched account-bound link start')
  assert.ok(!telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === mismatchedChatId && item.body.reply_markup), 'mismatched Telegram identity receives no confirmation action')
  const mismatchedCallback = await postTelegramUpdate({
    update_id: updateBase + 32,
    callback_query: {
      id: 'mismatched-' + suffix,
      from: { id: mismatchedChatId },
      message: { chat: { id: mismatchedChatId, type: 'private' } },
      data: 'enq:' + accountRawToken,
    },
  })
  assertStatus(mismatchedCallback.status, 200, 'mismatched account-bound confirmation callback')
  const stillUnusedAccountToken = await db.enquiryContactToken.findUnique({ where: { tokenHash: accountToken.tokenHash } })
  assert.equal(stillUnusedAccountToken?.usedAt, null, 'wrong Telegram identity cannot consume account-bound token')

  const started = await postTelegramUpdate({
    update_id: updateBase + 3,
    message: { text: '/start ' + accountRawToken, chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } },
  })
  assertStatus(started.status, 200, 'buyer listing deep-link start')
  const confirmationMessage = telegramRequests.find((item) => item.method === 'sendMessage' && item.body.chat_id === buyerTelegramId && item.body.reply_markup && String(item.body.text).includes('You are enquiring about this Mudaala listing'))
  assert.ok(confirmationMessage, 'buyer receives an explicit enquiry confirmation message')
  const markup = confirmationMessage.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> }
  const callbackData = markup.inline_keyboard?.[0]?.[0]?.callback_data
  assert.ok(callbackData?.startsWith('enq:'), 'confirmation button carries the one-time enquiry capability')

  const confirmed = await postTelegramUpdate({
    update_id: updateBase + 4,
    callback_query: {
      id: 'confirm-' + suffix,
      from: { id: buyerTelegramId },
      message: { chat: { id: buyerTelegramId, type: 'private' } },
      data: callbackData,
    },
  })
  assertStatus(confirmed.status, 200, 'buyer enquiry confirmation callback')
  const buyerHash = createHmac('sha256', process.env.SETTINGS_ENCRYPTION_KEY || process.env.SETTINGS_ENC_KEY || '').update('mudaala:telegram-buyer:v1:').update(String(buyerTelegramId)).digest('hex')
  const enquiry = await db.enquiry.findFirst({
    where: { listingId: merchantListing.id, shopperId: shopper.id, buyerTelegramHash: buyerHash },
    include: { messages: true },
  })
  assert.ok(enquiry, 'confirmation creates one enquiry linked to the signed-in shopper')
  assert.equal(enquiry.messages.length, 1, 'confirmation creates the initial enquiry message once')
  assert.equal(enquiry.messages[0]!.deliveryStatus, 'SENT', 'seller notification delivery is recorded')
  const consumedToken = await db.enquiryContactToken.findUnique({ where: { tokenHash: accountToken.tokenHash } })
  assert.ok(consumedToken?.usedAt, 'confirmation consumes the single-use token')
  const sellerNotice = telegramRequests.find((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes(enquiry.id))
  assert.ok(sellerNotice, 'only the selected seller receives the enquiry')
  assert.ok(String(sellerNotice.body.text).includes('private Mudaala shopper'), 'seller receives a privacy-safe buyer label')
  assert.ok(!String(sellerNotice.body.text).includes(String(buyerTelegramId)), 'seller is not shown the buyer Telegram identifier')

  const shopperInbox = await requestJson('/api/enquiries', {}, shopper.token)
  assertStatus(shopperInbox.status, 200, 'registered shopper enquiry inbox')
  assert.ok(shopperInbox.body.enquiries.some((item: { id: string; role: string }) => item.id === enquiry.id && item.role === 'SHOPPER'), 'registered shopper can see their enquiry in Mudaala')
  const merchantInbox = await requestJson('/api/enquiries', {}, merchant.token)
  assert.ok(merchantInbox.body.enquiries.some((item: { id: string; role: string }) => item.id === enquiry.id && item.role === 'MERCHANT'), 'merchant can see the selected buyer enquiry')
  const strangerInbox = await requestJson('/api/enquiries', {}, stranger.token)
  assert.ok(!strangerInbox.body.enquiries.some((item: { id: string }) => item.id === enquiry.id), 'unrelated account cannot see the enquiry')
  const strangerMessages = await requestJson('/api/enquiries/' + encodeURIComponent(enquiry.id) + '/messages', {}, stranger.token)
  assertStatus(strangerMessages.status, 404, 'unrelated account cannot read enquiry messages')

  const merchantReply = 'The seller can confirm the item at the shop today.'
  const sellerReplyUpdate = await postTelegramUpdate({
    update_id: updateBase + 5,
    message: { text: '/reply ' + enquiry.id + ' ' + merchantReply, chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(sellerReplyUpdate.status, 200, 'merchant Telegram reply')
  const buyerReplyDelivery = telegramRequests.find((item) => item.method === 'sendMessage' && item.body.chat_id === buyerTelegramId && String(item.body.text).includes(merchantReply))
  assert.ok(buyerReplyDelivery, 'merchant reply is relayed to the buyer private chat')

  const shopperReply = 'I can visit tomorrow afternoon.'
  const shopperReplyUpdate = await postTelegramUpdate({
    update_id: updateBase + 6,
    message: { text: '/respond ' + enquiry.id + ' ' + shopperReply, chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } },
  })
  assertStatus(shopperReplyUpdate.status, 200, 'shopper Telegram reply')
  const merchantReplyDelivery = telegramRequests.find((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes(shopperReply))
  assert.ok(merchantReplyDelivery, 'shopper reply is relayed only to the selected seller')

  await postTelegramUpdate({ update_id: updateBase + 7, message: { text: '/followup ' + enquiry.id + ' yes', chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } } })
  const consented = await db.enquiry.findUnique({ where: { id: enquiry.id }, select: { followUpConsentAt: true } })
  assert.ok(consented?.followUpConsentAt, 'buyer can explicitly grant follow-up consent in Telegram')
  await postTelegramUpdate({ update_id: updateBase + 8, message: { text: '/followup ' + enquiry.id + ' no', chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } } })
  const revoked = await db.enquiry.findUnique({ where: { id: enquiry.id }, select: { followUpConsentAt: true } })
  assert.equal(revoked?.followUpConsentAt, null, 'buyer can revoke follow-up consent in Telegram')

  const buyerMessagesCommand = await postTelegramUpdate({
    update_id: updateBase + 11,
    message: { text: '/messages', chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } },
  })
  assertStatus(buyerMessagesCommand.status, 200, 'buyer Telegram inbox command')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === buyerTelegramId && String(item.body.text).includes(enquiry.id)), 'buyer inbox command lists their enquiry reference')
  const merchantEnquiriesCommand = await postTelegramUpdate({
    update_id: updateBase + 12,
    message: { text: '/enquiries', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(merchantEnquiriesCommand.status, 200, 'merchant Telegram inbox command')
  const merchantEnquiryListMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Your recent shopper enquiries')).at(-1)
  const merchantEnquiryButtons = ((merchantEnquiryListMessage?.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> } | undefined)?.inline_keyboard || []).flat()
  assert.ok(merchantEnquiryButtons.some((button) => button.callback_data === 'menu:enquiry:' + enquiry.id), 'merchant inbox exposes the shopper enquiry as an inline button')
  settingKeys.push('telegram:chat:' + createHash('sha256').update(String(merchantTelegramId)).digest('hex'))
  const merchantStart = await postTelegramUpdate({
    update_id: updateBase + 20,
    message: { text: '/start', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(merchantStart.status, 200, 'linked merchant start command')
  assert.ok(telegramRequests.some((item) => item.method === 'setChatMenuButton' && (item.body.menu_button as { type?: string; text?: string })?.type === 'web_app' && (item.body.menu_button as { type?: string; text?: string })?.text === 'My Shop'), 'linked merchant start configures Telegram menu to show bot commands')
  assert.ok(telegramRequests.some((item) => item.method === 'setMyCommands'), 'linked merchant start registers the human-readable command menu')
  const merchantStartMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Welcome to Mudaala Merchant Assistant')).at(-1)
  assert.ok(merchantStartMessage?.body.reply_markup, 'merchant /start presents an inline keyboard')
  const startKeyboard = (merchantStartMessage!.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string; url?: string; web_app?: { url?: string } }>> }).inline_keyboard || []
  const startButtons = startKeyboard.flat()
  const startActions = startButtons.map((button) => button.callback_data)
  assert.ok(startActions.includes('menu:post'), 'main menu includes product posting')
  assert.ok(startActions.includes('menu:collections'), 'main menu includes collections')
  assert.ok(startActions.includes('menu:enquiries'), 'main menu includes customer enquiries')
  assert.ok(startActions.includes('menu:search'), 'main menu includes in-chat product discovery')
  assert.ok(startButtons.some((button) => button.url === 'https://mudaala.store/#/browse'), 'main menu offers public Mudaala Browse without account creation')
  assert.ok(startButtons.some((button) => button.web_app?.url === 'https://mudaala.store/telegram'), 'main menu launches the authenticated Mudaala Merchant Mini App')
  const registeredCommands = telegramRequests.filter((item) => item.method === 'setMyCommands').at(-1)?.body.commands as Array<{ command?: string }> | undefined
  assert.ok(registeredCommands?.some((item) => item.command === 'browse'), 'Telegram command menu includes public Browse')
  assert.ok(await db.appSetting.findUnique({ where: { key: merchantChatKey } }), 'merchant /start creates a private chat route')

  const browseCommand = await postTelegramUpdate({
    update_id: updateBase + 204,
    message: { text: '/browse', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(browseCommand.status, 200, 'public Browse command')
  const browseMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Browse Mudaala products and local shops')).at(-1)
  const browseButtons = ((browseMessage?.body.reply_markup as { inline_keyboard?: Array<Array<{ url?: string; callback_data?: string }>> } | undefined)?.inline_keyboard || []).flat()
  assert.ok(browseButtons.some((button) => button.url === 'https://mudaala.store/#/browse'), '/browse opens the public Mudaala marketplace')
  assert.ok(browseButtons.some((button) => button.callback_data === 'menu:search'), '/browse retains in-chat search as an alternate path')

  // The merchant inbox is navigated through inline buttons. The merchant
  // chooses an enquiry, taps Reply, then types only the message body.
  const inlineInbox = await postTelegramUpdate({
    update_id: updateBase + 200,
    callback_query: {
      id: 'inline-inbox-' + suffix,
      from: { id: merchantTelegramId },
      message: { chat: { id: merchantTelegramId, type: 'private' } },
      data: 'menu:enquiries',
    },
  })
  assertStatus(inlineInbox.status, 200, 'inline merchant enquiries menu')
  const inlineInboxMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Your recent shopper enquiries')).at(-1)
  assert.ok(inlineInboxMessage?.body.reply_markup, 'merchant enquiry list includes inline buttons')
  const inlineEnquiryButton = ((inlineInboxMessage!.body.reply_markup as { inline_keyboard: Array<Array<{ callback_data?: string }>> }).inline_keyboard)
    .flat().find((button) => button.callback_data === 'menu:enquiry:' + enquiry.id)
  assert.ok(inlineEnquiryButton?.callback_data, 'each merchant enquiry can be opened using a button')

  const inlineEnquiryOpened = await postTelegramUpdate({
    update_id: updateBase + 201,
    callback_query: {
      id: 'inline-enquiry-' + suffix,
      from: { id: merchantTelegramId },
      message: { chat: { id: merchantTelegramId, type: 'private' } },
      data: inlineEnquiryButton!.callback_data,
    },
  })
  assertStatus(inlineEnquiryOpened.status, 200, 'inline merchant enquiry detail')
  const inlineDetailMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Customer enquiry')).at(-1)
  const replyButton = ((inlineDetailMessage?.body.reply_markup as { inline_keyboard?: Array<Array<{ text?: string; callback_data?: string }>> } | undefined)?.inline_keyboard || [])
    .flat().find((button) => button.text === 'Reply to customer')
  assert.ok(replyButton?.callback_data, 'enquiry detail includes a Reply to customer button')

  const inlineReplyPrompt = await postTelegramUpdate({
    update_id: updateBase + 202,
    callback_query: {
      id: 'inline-reply-' + suffix,
      from: { id: merchantTelegramId },
      message: { chat: { id: merchantTelegramId, type: 'private' } },
      data: replyButton!.callback_data,
    },
  })
  assertStatus(inlineReplyPrompt.status, 200, 'inline merchant reply prompt')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Replying to the customer')), 'reply button starts a guided message composer')

  const inlineReplyText = 'A reply sent from the inline keyboard conversation.'
  const inlineReplySent = await postTelegramUpdate({
    update_id: updateBase + 203,
    message: { text: inlineReplyText, chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(inlineReplySent.status, 200, 'merchant sends reply from inline composer')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === buyerTelegramId && String(item.body.text).includes(inlineReplyText)), 'inline composer reply is delivered to the buyer')

  const greeting = await postTelegramUpdate({
    update_id: updateBase + 21,
    message: { text: 'Hello, how are you?', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(greeting.status, 200, 'ordinary greeting')
  const greetingMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId).at(-1)
  assert.ok(greetingMessage && String(greetingMessage.body.text).includes('Hello! I am here to help'), 'ordinary greetings receive a deterministic response')

  const postPrompt = await postTelegramUpdate({
    update_id: updateBase + 22,
    message: { text: 'Post a product', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(postPrompt.status, 200, 'merchant post-a-product menu action')
  const postPromptMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId).at(-1)
  assert.ok(postPromptMessage && String(postPromptMessage.body.text).includes('Send one clear photo'), 'post-a-product menu action starts the photo workflow')

  const assistantFallback = await postTelegramUpdate({
    update_id: updateBase + 13,
    message: { text: 'Can you tell me what products are available?', chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } },
  })
  assertStatus(assistantFallback.status, 200, 'assistant fallback webhook')
  const fallbackMessage = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === buyerTelegramId).at(-1)
  assert.ok(fallbackMessage && String(fallbackMessage.body.text).includes('assistant is unavailable') && String(fallbackMessage.body.text).includes('/search'), 'without a provider key, assistant gives a truthful discovery fallback')
  assert.ok(!String(fallbackMessage?.body.text).includes('Open My Shop'), 'shopper fallback does not assume the user is a merchant')

  // Inline mode (`@bot query` in any chat) answers from the same public
  // catalogue as /search, needs no linked account and stores nothing per query.
  const inlineFromId = merchantTelegramId + 50
  const inlineUpdateId = updateBase + 900
  const inlineSearch = await postTelegramUpdate({
    update_id: inlineUpdateId,
    inline_query: { id: 'inline-search-' + suffix, from: { id: inlineFromId }, query: 'Telegram boundary test product ' + suffix, offset: '' },
  })
  assertStatus(inlineSearch.status, 200, 'inline search webhook')
  const inlineAnswer = telegramRequests.filter((item) => item.method === 'answerInlineQuery' && item.body.inline_query_id === 'inline-search-' + suffix).at(-1)
  assert.ok(inlineAnswer, 'inline query is answered through answerInlineQuery')
  const inlineResults = inlineAnswer.body.results as Array<{ type?: string; id?: string; title?: string; description?: string; photo_url?: string; thumbnail_url?: string; caption?: string; input_message_content?: { message_text?: string }; reply_markup?: { inline_keyboard?: Array<Array<{ url?: string }>> } }>
  assert.ok(Array.isArray(inlineResults) && inlineResults.length >= 1, 'inline search returns real active listings')
  const inlineHit = inlineResults.find((result) => result.id === merchantListing.id)
  assert.ok(inlineHit, 'inline results include the matching active listing')
  assert.equal(inlineHit.type, 'photo', 'listings with photos use visual photo results')
  assert.equal(inlineHit.photo_url, 'https://mudaala.store/uploads/test-telegram-product.jpg', 'relative upload path is normalized to the canonical public image URL')
  assert.equal(inlineHit.thumbnail_url, inlineHit.photo_url, 'photo result provides Telegram a thumbnail URL')
  assert.ok(String(inlineHit.caption).includes('https://mudaala.store/l/' + encodeURIComponent(merchantListing.id)), 'photo caption links to the public listing')
  const noPhotoHit = inlineResults.find((result) => result.id === noPhotoListing.id)
  assert.equal(noPhotoHit?.type, 'article', 'listings without photos retain a text result fallback')
  assert.equal(inlineResults.find((result) => result.id === pngListing.id)?.type, 'article', 'PNG photos are not sent as inline photo results (Telegram accepts JPEG only)')
  assert.equal(inlineResults.find((result) => result.id === webpListing.id)?.type, 'article', 'WebP photos are not sent as inline photo results (Telegram accepts JPEG only)')
  assert.equal(inlineHit.reply_markup?.inline_keyboard?.[0]?.[0]?.url, 'https://mudaala.store/l/' + encodeURIComponent(merchantListing.id), 'inline result has a View listing link button')
  assert.equal(inlineAnswer.body.is_personal, false, 'inline results are public and not personalised')
  assert.ok(!JSON.stringify(inlineAnswer.body).includes(merchant.phone), 'inline results never expose the seller phone number')
  assert.ok(!JSON.stringify(inlineAnswer.body).includes(String(merchantTelegramId)), 'inline results never expose seller Telegram identifiers')
  const inlineTooShort = await postTelegramUpdate({
    update_id: inlineUpdateId + 1,
    inline_query: { id: 'inline-short-' + suffix, from: { id: inlineFromId }, query: 'a', offset: '' },
  })
  assertStatus(inlineTooShort.status, 200, 'inline one-letter query webhook')
  const shortAnswer = telegramRequests.filter((item) => item.method === 'answerInlineQuery' && item.body.inline_query_id === 'inline-short-' + suffix).at(-1)
  assert.deepEqual(shortAnswer?.body.results, [], 'a query with no searchable word returns no results')
  const inlineMalformed = await postTelegramUpdate({ update_id: inlineUpdateId + 2, inline_query: { id: 'inline-nofrom-' + suffix, query: 'x' } })
  assertStatus(inlineMalformed.status, 200, 'inline query without a sender is ignored safely')
  assert.ok(!telegramRequests.some((item) => item.method === 'answerInlineQuery' && item.body.inline_query_id === 'inline-nofrom-' + suffix), 'inline query without a sender is not answered')
  assert.equal(await db.appSetting.count({ where: { key: { in: ['telegram:update:' + inlineUpdateId, 'telegram:update:' + (inlineUpdateId + 1)] } } }), 0, 'inline queries do not write per-update dedupe rows')

  // /search in the bot chat shows a photo card for listings with a Telegram-supported photo.
  const pngSearchChatId = inlineFromId + 1
  const pngSearch = await postTelegramUpdate({
    update_id: inlineUpdateId + 10,
    message: { text: '/search ' + pngTag, chat: { id: pngSearchChatId, type: 'private' }, from: { id: pngSearchChatId } },
  })
  assertStatus(pngSearch.status, 200, 'chat search for a PNG-photo listing')
  const pngCard = telegramRequests.find((item) => item.method === 'sendPhoto' && item.body.chat_id === pngSearchChatId)
  assert.ok(pngCard, 'chat search sends a photo card for a PNG listing photo')
  assert.equal(pngCard.body.photo, 'https://mudaala.store/uploads/test-telegram-product.png', 'photo card uses the canonical public photo URL')
  assert.ok(String(pngCard.body.caption).includes(pngTag), 'photo card caption names the listing')
  assert.equal((pngCard.body.reply_markup as { inline_keyboard?: Array<Array<{ url?: string }>> })?.inline_keyboard?.[0]?.[0]?.url, 'https://mudaala.store/l/' + encodeURIComponent(pngListing.id), 'photo card has a View listing link button')
  const pngSearchSummary = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === pngSearchChatId).at(-1)
  assert.ok(pngSearchSummary && String(pngSearchSummary.body.text).includes('everything I found'), 'search ends with a closing message and main menu after photo cards')

  // WebP is not dependable for Telegram photo sends, so it falls back to the text list.
  const webpSearchChatId = inlineFromId + 2
  const webpSearch = await postTelegramUpdate({
    update_id: inlineUpdateId + 11,
    message: { text: '/search ' + webpTag, chat: { id: webpSearchChatId, type: 'private' }, from: { id: webpSearchChatId } },
  })
  assertStatus(webpSearch.status, 200, 'chat search for a WebP-photo listing')
  assert.ok(!telegramRequests.some((item) => item.method === 'sendPhoto' && item.body.chat_id === webpSearchChatId), 'WebP listing photo is not sent as a Telegram photo')
  const webpSearchText = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === webpSearchChatId).at(-1)
  assert.ok(webpSearchText && String(webpSearchText.body.text).includes('Active Mudaala listings for') && String(webpSearchText.body.text).includes(webpTag), 'WebP listing remains discoverable in the text list')

  // A linked merchant's /products adds a few visual cards but retains the complete text catalogue.
  const productsCommand = await postTelegramUpdate({
    update_id: inlineUpdateId + 12,
    message: { text: '/products', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(productsCommand.status, 200, 'merchant /products webhook')
  const productCards = telegramRequests.filter((item) => item.method === 'sendPhoto' && item.body.chat_id === merchantTelegramId && item.body.photo === 'https://mudaala.store/uploads/test-telegram-product.jpg')
  assert.ok(productCards.length >= 1, '/products sends photo cards for listings with a JPEG photo')
  assert.ok(productCards.length <= 3, '/products sends at most three photo cards')
  const productsText = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('Your latest active products')).at(-1)
  assert.ok(productsText, '/products still sends the full text list after the photo cards')

  const webReply = await requestJson('/api/enquiries/' + encodeURIComponent(enquiry.id) + '/messages', {
    method: 'POST', body: JSON.stringify({ message: 'A message sent from the Mudaala web inbox.' }),
  }, merchant.token)
  assertStatus(webReply.status, 201, 'merchant web inbox reply')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === buyerTelegramId && String(item.body.text).includes('Mudaala web inbox')), 'web inbox reply is delivered through the Telegram API')
  const shopperWebReply = await requestJson('/api/enquiries/' + encodeURIComponent(enquiry.id) + '/messages', {
    method: 'POST', body: JSON.stringify({ message: 'A shopper reply sent from the Mudaala web inbox.' }),
  }, shopper.token)
  assertStatus(shopperWebReply.status, 201, 'shopper web inbox reply')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('shopper reply sent from the Mudaala web inbox')), 'shopper web reply is delivered only to the selected merchant')

  const boundaryShopperConsent = await requestJson('/api/enquiries/' + encodeURIComponent(enquiry.id) + '/follow-up-consent', {
    method: 'PATCH', body: JSON.stringify({ consent: true }),
  }, shopper.token)
  assertStatus(boundaryShopperConsent.status, 200, 'shopper web follow-up consent')
  assert.ok(boundaryShopperConsent.body.followUpConsentAt, 'web inbox consent is persisted')
  const strangerConsent = await requestJson('/api/enquiries/' + encodeURIComponent(enquiry.id) + '/follow-up-consent', {
    method: 'PATCH', body: JSON.stringify({ consent: false }),
  }, stranger.token)
  assertStatus(strangerConsent.status, 404, 'unrelated account cannot change follow-up consent')

  settingKeys.push('telegram:chat:' + createHash('sha256').update(String(secondBuyerTelegramId)).digest('hex'))
  const secondStarted = await postTelegramUpdate({
    update_id: updateBase + 9,
    message: { text: '/start ' + guestRawToken, chat: { id: secondBuyerTelegramId, type: 'private' }, from: { id: secondBuyerTelegramId } },
  })
  assertStatus(secondStarted.status, 200, 'second buyer listing deep-link start')
  const secondConfirmation = telegramRequests.find((item) => item.method === 'sendMessage' && item.body.chat_id === secondBuyerTelegramId && item.body.reply_markup)
  assert.ok(secondConfirmation, 'second buyer receives a confirmation button')
  const secondMarkup = secondConfirmation.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data?: string }>> }
  const forwardedCallback = await postTelegramUpdate({
    update_id: updateBase + 10,
    callback_query: {
      id: 'forwarded-' + suffix,
      from: { id: secondBuyerTelegramId + 1 },
      message: { chat: { id: secondBuyerTelegramId, type: 'private' } },
      data: secondMarkup.inline_keyboard?.[0]?.[0]?.callback_data,
    },
  })
  assertStatus(forwardedCallback.status, 200, 'forwarded confirmation callback is safely rejected')
  const unusedGuestToken = await db.enquiryContactToken.findUnique({ where: { tokenHash: guestToken.tokenHash } })
  assert.equal(unusedGuestToken?.usedAt, null, 'another Telegram user cannot consume a buyer confirmation')
  const enquiriesForListing = await db.enquiry.count({ where: { listingId: merchantListing.id } })
  assert.equal(enquiriesForListing, 1, 'forwarded callback does not create a second enquiry')

  // A guest buyer who has not linked a Mudaala account can still read and
  // continue the enquiry they explicitly confirmed in Telegram.
  const validGuestConfirmation = await postTelegramUpdate({
    update_id: updateBase + 23,
    callback_query: {
      id: 'valid-guest-' + suffix,
      from: { id: secondBuyerTelegramId },
      message: { chat: { id: secondBuyerTelegramId, type: 'private' } },
      data: secondMarkup.inline_keyboard?.[0]?.[0]?.callback_data,
    },
  })
  assertStatus(validGuestConfirmation.status, 200, 'guest buyer enquiry confirmation')
  const secondBuyerHash = createHmac('sha256', process.env.SETTINGS_ENCRYPTION_KEY || process.env.SETTINGS_ENC_KEY || '')
    .update('mudaala:telegram-buyer:v1:').update(String(secondBuyerTelegramId)).digest('hex')
  const guestEnquiry = await db.enquiry.findFirst({
    where: { listingId: merchantListing.id, buyerTelegramHash: secondBuyerHash },
  })
  assert.ok(guestEnquiry, 'guest buyer enquiry is persisted without requiring account linking')

  const guestMessages = await postTelegramUpdate({
    update_id: updateBase + 24,
    message: { text: '/messages', chat: { id: secondBuyerTelegramId, type: 'private' }, from: { id: secondBuyerTelegramId } },
  })
  assertStatus(guestMessages.status, 200, 'unlinked guest buyer messages command')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === secondBuyerTelegramId && String(item.body.text).includes(guestEnquiry!.id)), 'unlinked buyer can retrieve their own enquiry')

  const guestReplyText = 'Is the item still available?'
  const guestReply = await postTelegramUpdate({
    update_id: updateBase + 25,
    message: { text: '/respond ' + guestEnquiry!.id + ' ' + guestReplyText, chat: { id: secondBuyerTelegramId, type: 'private' }, from: { id: secondBuyerTelegramId } },
  })
  assertStatus(guestReply.status, 200, 'unlinked guest buyer enquiry reply')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes(guestReplyText)), 'unlinked buyer reply is relayed to the selected seller')

  const selfEnquiry = await requestJson('/api/telegram/contact-token', {
    method: 'POST',
    body: JSON.stringify({ listingId: merchantListing.id }),
  }, merchant.token)
  assertStatus(selfEnquiry.status, 409, 'merchant cannot enquire with own listing')

  await db.appSetting.update({
    where: { key: merchantSettingKey },
    data: { value: JSON.stringify({ enabled: false, activatedAt: new Date().toISOString(), chatId: merchantTelegramId }) },
  })
  const optedOut = await requestJson('/api/telegram/contact-token', {
    method: 'POST',
    body: JSON.stringify({ listingId: merchantListing.id }),
  })
  assertStatus(optedOut.status, 409, 'seller opt-out blocks new Telegram enquiries')
  const existingThreadReply = await postTelegramUpdate({
    update_id: updateBase + 27,
    message: { text: '/respond ' + enquiry.id + ' I have one more question about the same item.', chat: { id: buyerTelegramId, type: 'private' }, from: { id: buyerTelegramId } },
  })
  assertStatus(existingThreadReply.status, 200, 'buyer can continue an existing Telegram thread after new-enquiry opt-out')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('one more question about the same item')), 'existing conversation replies still reach the seller after opt-out')
  const existingWebReply = await requestJson('/api/enquiries/' + encodeURIComponent(enquiry.id) + '/messages', {
    method: 'POST', body: JSON.stringify({ message: 'Existing enquiry web reply after opt-out.' }),
  }, shopper.token)
  assertStatus(existingWebReply.status, 201, 'shopper web reply remains available after new-enquiry opt-out')
  assert.ok(telegramRequests.some((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId && String(item.body.text).includes('web reply after opt-out')), 'web inbox can still deliver an existing conversation after opt-out')

  // Re-linking the same Mudaala account from a different Telegram identity
  // revokes the previous identity, and /unlink revokes the active identity.
  const replacementTelegramId = merchantTelegramId + 10
  const replacementMappingKey = 'telegram:user:' + createHash('sha256').update(String(replacementTelegramId)).digest('hex')
  const replacementChatKey = 'telegram:chat:' + createHash('sha256').update(String(replacementTelegramId)).digest('hex')
  const merchantAccountKey = 'telegram:account:' + merchant.id
  settingKeys.push(replacementMappingKey, replacementChatKey, merchantAccountKey)
  const replacementCodeResponse = await requestJson('/api/telegram/link-code', { method: 'POST', body: '{}' }, merchant.token)
  assertStatus(replacementCodeResponse.status, 201, 'replacement merchant Telegram link code')
  const replacementCode = String(replacementCodeResponse.body.code)
  const replacementCodeKey = 'telegram:link-code:' + createHash('sha256').update(replacementCode).digest('hex')
  settingKeys.push(replacementCodeKey)
  const replacementLinked = await postTelegramUpdate({
    update_id: updateBase + 80,
    message: { text: '/link ' + replacementCode, chat: { id: replacementTelegramId, type: 'private' }, from: { id: replacementTelegramId } },
  })
  assertStatus(replacementLinked.status, 200, 'replacement Telegram identity linking')
  assert.equal(await db.appSetting.findUnique({ where: { key: merchantMappingKey } }), null, 'previous Telegram identity mapping is revoked on relink')
  const replacementMapping = await db.appSetting.findUnique({ where: { key: replacementMappingKey } })
  assert.equal((JSON.parse(replacementMapping!.value) as { userId: string }).userId, merchant.id, 'replacement Telegram identity maps to the merchant')
  assert.equal((await db.appSetting.findUnique({ where: { key: merchantAccountKey } }))?.value, replacementMappingKey, 'reverse account mapping points only to the active Telegram identity')
  assert.equal(await db.appSetting.findUnique({ where: { key: merchantChatKey } }), null, 'relink removes the revoked identity chat route')
  const revokedIdentityCommand = await postTelegramUpdate({
    update_id: updateBase + 81,
    message: { text: '/enquiries', chat: { id: merchantTelegramId, type: 'private' }, from: { id: merchantTelegramId } },
  })
  assertStatus(revokedIdentityCommand.status, 200, 'revoked Telegram identity command is handled safely')
  const revokedIdentityResponse = telegramRequests.filter((item) => item.method === 'sendMessage' && item.body.chat_id === merchantTelegramId).at(-1)
  assert.ok(revokedIdentityResponse && !String(revokedIdentityResponse.body.text).includes(enquiry.id), 'revoked Telegram identity cannot access merchant enquiries')

  const replacementStarted = await postTelegramUpdate({
    update_id: updateBase + 83,
    message: { text: '/start', chat: { id: replacementTelegramId, type: 'private' }, from: { id: replacementTelegramId } },
  })
  assertStatus(replacementStarted.status, 200, 'replacement Telegram identity start')
  assert.ok(await db.appSetting.findUnique({ where: { key: replacementChatKey } }), 'replacement identity chat route remains active after /start')
  const unlinked = await postTelegramUpdate({
    update_id: updateBase + 84,
    message: { text: '/unlink', chat: { id: replacementTelegramId, type: 'private' }, from: { id: replacementTelegramId } },
  })
  assertStatus(unlinked.status, 200, 'Telegram /unlink command')
  assert.equal(await db.appSetting.findUnique({ where: { key: replacementMappingKey } }), null, 'unlink removes the active Telegram identity mapping')
  assert.equal(await db.appSetting.findUnique({ where: { key: merchantAccountKey } }), null, 'unlink removes the reverse account mapping')
  assert.equal(await db.appSetting.findUnique({ where: { key: replacementChatKey } }), null, 'unlink removes the active Telegram chat route')
  const disconnectedMerchantSettings = await db.appSetting.findUnique({ where: { key: merchantSettingKey } })
  const disconnectedSettings = JSON.parse(disconnectedMerchantSettings!.value) as { enabled: boolean; chatId: number | null; activatedAt: string | null }
  assert.equal(disconnectedSettings.enabled, false, 'unlink disables merchant Telegram enquiries')
  assert.equal(disconnectedSettings.chatId, null, 'unlink clears merchant Telegram chat destination')
  assert.equal(disconnectedSettings.activatedAt, null, 'unlink clears merchant Telegram activation')

  // Account shortlist operations are isolated and bounded at the database
  // transaction boundary, not only by the browser's local counter.
  const savedListings = await Promise.all(
    Array.from({ length: 40 }, (_, index) => createListing(merchant.id, merchant.phone, index + 1)),
  )
  await db.savedProduct.createMany({
    data: savedListings.map((listing) => ({ userId: shopper.id, listingId: listing.id })),
  })
  const extraListing = await createListing(merchant.id, merchant.phone, 99)

  const full = await requestJson('/api/saved-products', {
    method: 'POST',
    body: JSON.stringify({ listingId: extraListing.id }),
  }, shopper.token)
  assertStatus(full.status, 409, '41st saved product is rejected')

  const duplicateAtLimit = await requestJson('/api/saved-products', {
    method: 'POST',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, shopper.token)
  assertStatus(duplicateAtLimit.status, 201, 're-saving an existing item at the cap is idempotent')

  const shopperList = await requestJson('/api/saved-products', {}, shopper.token)
  assertStatus(shopperList.status, 200, 'shopper shortlist')
  assert.equal(shopperList.body.products.length, 40, 'shopper sees exactly their 40 saved products')

  // Boards organise SavedProduct rows; they never copy listing data or expose
  // a buyer's private shortlist to merchants or other accounts.
  const createdBoard = await requestJson('/api/boards', {
    method: 'POST',
    body: JSON.stringify({ name: 'Gift ideas' }),
  }, shopper.token)
  assertStatus(createdBoard.status, 201, 'shopper creates a private board')
  const boardId = createdBoard.body.board.id as string
  const boardList = await requestJson('/api/boards', {}, shopper.token)
  assertStatus(boardList.status, 200, 'shopper lists private boards')
  assert.equal(boardList.body.boards.length, 1, 'shopper sees their own board')
  assert.deepEqual(boardList.body.boards[0].listingIds, [], 'new board contains no copied products')

  const boardAdd = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, shopper.token)
  assertStatus(boardAdd.status, 201, 'shopper adds an already-saved product to a board')
  const boardDuplicateAdd = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, shopper.token)
  assertStatus(boardDuplicateAdd.status, 200, 'adding the same product to a board is idempotent')
  const boardAfterAdd = await requestJson('/api/boards', {}, shopper.token)
  assert.deepEqual(boardAfterAdd.body.boards[0].listingIds, [savedListings[0]!.id], 'board stores only the saved listing reference')
  for (const listing of savedListings.slice(1)) {
    const fillBoard = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
      method: 'POST',
      body: JSON.stringify({ listingId: listing.id }),
    }, shopper.token)
    assertStatus(fillBoard.status, 201, 'board accepts saved products up to its 40-item limit')
  }
  const fullBoard = await requestJson('/api/boards', {}, shopper.token)
  assert.equal(fullBoard.body.boards[0].itemCount, 40, 'board contains no more than 40 saved products')

  const strangerBoards = await requestJson('/api/boards', {}, stranger.token)
  assertStatus(strangerBoards.status, 200, 'another account can request only its own boards')
  assert.equal(strangerBoards.body.boards.length, 0, 'another account cannot see the shopper board')
  const strangerBoardAdd = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, stranger.token)
  assertStatus(strangerBoardAdd.status, 404, 'another account cannot add items to a foreign board')
  const unsavedBoardAdd = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: extraListing.id }),
  }, shopper.token)
  assertStatus(unsavedBoardAdd.status, 404, 'a product must already be saved before it can be placed on a board')

  const boardRemove = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'DELETE',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, shopper.token)
  assertStatus(boardRemove.status, 200, 'shopper removes a product from a board')
  assert.ok(await db.savedProduct.findUnique({
    where: { userId_listingId: { userId: shopper.id, listingId: savedListings[0]!.id } },
  }), 'removing a product from a board does not remove it from Loved')

  const boardAddAgain = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, shopper.token)
  assertStatus(boardAddAgain.status, 201, 'shopper can add the saved product to the board again')

  // An additional saved product fixture proves the board cap is enforced
  // independently from the 40-item Loved cap.
  await db.savedProduct.create({ data: { userId: shopper.id, listingId: extraListing.id } })
  const overfullBoardAdd = await requestJson('/api/boards/' + encodeURIComponent(boardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: extraListing.id }),
  }, shopper.token)
  assertStatus(overfullBoardAdd.status, 409, '41st saved product is rejected by the board cap')

  await db.savedProduct.deleteMany({
    where: { userId: shopper.id, listingId: extraListing.id },
  })

  const renameBoard = await requestJson('/api/boards/' + encodeURIComponent(boardId), {
    method: 'PATCH',
    body: JSON.stringify({ name: 'Gift ideas for later' }),
  }, shopper.token)
  assertStatus(renameBoard.status, 200, 'shopper renames their board')
  assert.equal(renameBoard.body.board.name, 'Gift ideas for later', 'board rename is persisted')
  const duplicateBoardName = await requestJson('/api/boards', {
    method: 'POST',
    body: JSON.stringify({ name: 'gift IDEAS FOR LATER' }),
  }, shopper.token)
  assertStatus(duplicateBoardName.status, 409, 'board names are unique per account ignoring case')

  const disposableBoard = await requestJson('/api/boards', {
    method: 'POST',
    body: JSON.stringify({ name: 'Temporary board' }),
  }, shopper.token)
  assertStatus(disposableBoard.status, 201, 'shopper can create a second board')
  const disposableBoardId = disposableBoard.body.board.id as string
  const disposableBoardAdd = await requestJson('/api/boards/' + encodeURIComponent(disposableBoardId) + '/items', {
    method: 'POST',
    body: JSON.stringify({ listingId: savedListings[1]!.id }),
  }, shopper.token)
  assertStatus(disposableBoardAdd.status, 201, 'shopper adds a second saved product to another board')
  const deleteBoard = await requestJson('/api/boards/' + encodeURIComponent(disposableBoardId), { method: 'DELETE' }, shopper.token)
  assertStatus(deleteBoard.status, 200, 'shopper deletes their board')
  assert.ok(await db.savedProduct.findUnique({
    where: { userId_listingId: { userId: shopper.id, listingId: savedListings[1]!.id } },
  }), 'deleting a board leaves the underlying Loved product saved')

  for (let index = 1; index <= 11; index += 1) {
    const board = await requestJson('/api/boards', {
      method: 'POST',
      body: JSON.stringify({ name: 'Board ' + index }),
    }, shopper.token)
    assertStatus(board.status, 201, 'buyer can create boards up to the 12-board limit')
  }
  const thirteenthBoard = await requestJson('/api/boards', {
    method: 'POST',
    body: JSON.stringify({ name: 'One too many' }),
  }, shopper.token)
  assertStatus(thirteenthBoard.status, 409, '13th board is rejected')

  const strangerList = await requestJson('/api/saved-products', {}, stranger.token)
  assertStatus(strangerList.status, 200, 'stranger shortlist')
  assert.equal(strangerList.body.products.length, 0, 'another account cannot see saved products')

  const strangerDelete = await requestJson('/api/saved-products', {
    method: 'DELETE',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, stranger.token)
  assertStatus(strangerDelete.status, 200, 'stranger delete remains non-disclosing')
  const stillSaved = await db.savedProduct.findUnique({
    where: { userId_listingId: { userId: shopper.id, listingId: savedListings[0]!.id } },
  })
  assert.ok(stillSaved, 'stranger cannot remove another account saved product')

  const remove = await requestJson('/api/saved-products', {
    method: 'DELETE',
    body: JSON.stringify({ listingId: savedListings[0]!.id }),
  }, shopper.token)
  assertStatus(remove.status, 200, 'shopper removes own saved product')
  const afterRemove = await requestJson('/api/saved-products', {}, shopper.token)
  assert.equal(afterRemove.body.products.length, 39, 'shortlist count updates after removal')

  const boardsAfterUnlove = await requestJson('/api/boards', {}, shopper.token)
  assert.equal(boardsAfterUnlove.body.boards.find((board: { id: string }) => board.id === boardId)?.listingIds.includes(savedListings[0]!.id), false, 'unloving a product cascades its board membership')

  // A saved product is a private buyer shortlist entry, not a seller signal.
  // Saving or repeating the save must never create a notification or push alert.
  const likedListing = await createListing(merchant.id, merchant.phone, 100)
  const liked = await requestJson('/api/saved-products', {
    method: 'POST',
    body: JSON.stringify({ listingId: likedListing.id }),
  }, shopper.token)
  assertStatus(liked.status, 201, 'shopper saves a seller product')
  assert.equal(await db.notification.count({
    where: { userId: merchant.id, type: 'PRODUCT_LIKED', listingId: likedListing.id },
  }), 0, 'saving a product does not notify the seller')
  const repeatedLike = await requestJson('/api/saved-products', {
    method: 'POST',
    body: JSON.stringify({ listingId: likedListing.id }),
  }, shopper.token)
  assertStatus(repeatedLike.status, 201, 'repeated save remains idempotent')
  assert.equal(await db.notification.count({
    where: { userId: merchant.id, type: 'PRODUCT_LIKED', listingId: likedListing.id },
  }), 0, 'repeated save remains private and does not notify the seller')

  // Inactive saved products remain addressable in the buyer's private list
  // so the Loved shelf can label them unavailable and let the buyer remove them.
  await db.listing.update({ where: { id: likedListing.id }, data: { status: 'FULFILLED' } })
  const unavailableSaved = await requestJson('/api/saved-products', {}, shopper.token)
  assertStatus(unavailableSaved.status, 200, 'shortlist still returns inactive saved product IDs')
  assert.deepEqual(
    unavailableSaved.body.products.find((item: { listingId: string }) => item.listingId === likedListing.id),
    { listingId: likedListing.id },
    'saved-product endpoint returns only the saved listing ID',
  )
  const removeUnavailable = await requestJson('/api/saved-products', {
    method: 'DELETE',
    body: JSON.stringify({ listingId: likedListing.id }),
  }, shopper.token)
  assertStatus(removeUnavailable.status, 200, 'buyer can remove an inactive saved product')

  console.log('Telegram commerce tests passed: account-bound contact, enquiry privacy, private shortlists, buyer board ownership, board item integrity and account isolation.')
}

run()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    if (telegramMock) await new Promise<void>((resolve) => telegramMock!.close(() => resolve()))
    if (settingKeys.length) await db.appSetting.deleteMany({ where: { key: { in: settingKeys } } }).catch(() => undefined)
    if (sessionIds.length) await db.session.deleteMany({ where: { id: { in: sessionIds } } }).catch(() => undefined)
    if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined)
    await db.$disconnect()
  })
