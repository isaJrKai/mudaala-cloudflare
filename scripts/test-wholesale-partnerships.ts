/**
 * Wholesale retailer partnership API integration test.
 * Runs against the disposable CI database and local Next app.
 * Verifies programme privacy, retailer applications, wholesaler review,
 * conditional product access, pre-order gates and immutable agreed pricing.
 */
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required for wholesale partnership tests')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 5 }) })
const BASE = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
const userIds: string[] = []
const sessionIds: string[] = []

type TestUser = { id: string; phone: string; token: string }
async function createUser(label: string): Promise<TestUser> {
  const phone = '+2567' + String(Math.floor(10_000_000 + Math.random() * 89_999_999))
  const user = await db.user.create({
    data: { phone, name: 'Wholesale test ' + label + ' ' + suffix, country: 'UG', passwordHash: 'test-only-not-a-login-secret' },
    select: { id: true, phone: true },
  })
  userIds.push(user.id)
  const token = randomBytes(32).toString('hex')
  await db.session.create({ data: { id: token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60 * 1000) } })
  sessionIds.push(token)
  await db.businessProfile.create({ data: { userId: user.id, businessName: 'Wholesale test ' + label + ' shop ' + suffix, phone: user.phone, whatsapp: user.phone } })
  return { ...user, token }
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
  const wholesaler = await createUser('wholesaler')
  const retailer = await createUser('retailer')
  const outsider = await createUser('outsider')
  const listing = await db.listing.create({
    data: {
      userId: wholesaler.id, type: 'OFFER',
      title: 'Wholesale test cooking oil ' + suffix,
      description: 'A test wholesale product with agreed retailer pricing.',
      category: 'food', price: 12000, currency: 'UGX', county: 'Kampala',
      country: 'UG', contactPhone: wholesaler.phone, photos: '[]',
      status: 'ACTIVE', expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    },
    select: { id: true },
  })
  const retailerListing = await db.listing.create({
    data: {
      userId: retailer.id, type: 'OFFER', title: 'Retailer own product ' + suffix,
      description: 'Must not be addable to another shop programme.',
      category: 'food', price: 15000, currency: 'UGX', county: 'Kampala',
      country: 'UG', contactPhone: retailer.phone, photos: '[]',
      status: 'ACTIVE', expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    },
    select: { id: true },
  })

  const privateCatalogueResponse = await requestJson('/api/my/supplier-catalogue', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Retailer-only cooking oil carton ' + suffix,
      description: 'Private supplier item. It is not a consumer listing.',
      category: 'food',
      unit: 'carton of 12',
      photos: ['https://example.com/supplier-carton.jpg'],
      isPublicPreview: false,
    }),
  }, wholesaler.token)
  assertStatus(privateCatalogueResponse.status, 201, 'supplier can create a private product without a public listing')
  const privateItem = privateCatalogueResponse.body.item
  assert.ok(privateItem?.id, 'private supplier catalogue item id returned')
  assert.equal(privateItem.isPublicPreview, false, 'supplier can keep a product out of public supplier previews')
  assert.deepEqual(JSON.parse(privateItem.photos), ['https://example.com/supplier-carton.jpg'], 'supplier catalogue photos are stored for approved retailer previews')

  const stockConfirmation = await requestJson('/api/my/supplier-catalogue/' + encodeURIComponent(privateItem.id) + '/availability', {
    method: 'POST',
    body: JSON.stringify({ availabilityStatus: 'IN_STOCK', availableQuantity: 18, validHours: 24 }),
  }, wholesaler.token)
  assertStatus(stockConfirmation.status, 200, 'supplier can confirm current stock')
  assert.equal(stockConfirmation.body.item.availabilityStatus, 'IN_STOCK', 'supplier stock status is saved')
  assert.equal(stockConfirmation.body.item.availableQuantity, 18, 'supplier quantity is saved with its natural supply unit')
  assert.ok(Date.parse(stockConfirmation.body.item.availabilityExpiresAt) > Date.now(), 'supplier availability confirmation has an expiry')

  const outsiderStockUpdate = await requestJson('/api/my/supplier-catalogue/' + encodeURIComponent(privateItem.id) + '/availability', {
    method: 'POST',
    body: JSON.stringify({ availabilityStatus: 'OUT_OF_STOCK' }),
  }, outsider.token)
  assertStatus(outsiderStockUpdate.status, 404, 'another merchant cannot update supplier availability')

  const expiredAt = new Date(Date.now() - 60_000)
  await db.supplierCatalogueItem.update({ where: { id: privateItem.id }, data: { availabilityExpiresAt: expiredAt } })
  const staleCatalogue = await requestJson('/api/my/supplier-catalogue', {}, wholesaler.token)
  assert.equal(staleCatalogue.body.items.find((item: { id: string }) => item.id === privateItem.id).effectiveAvailabilityStatus, 'NEEDS_CONFIRMATION', 'expired in-stock confirmation stops being presented as current stock')

  const refreshedStock = await requestJson('/api/my/supplier-catalogue/' + encodeURIComponent(privateItem.id) + '/availability', {
    method: 'POST',
    body: JSON.stringify({ availabilityStatus: 'IN_STOCK', availableQuantity: 18, validHours: 24 }),
  }, wholesaler.token)
  assertStatus(refreshedStock.status, 200, 'supplier can reconfirm availability after expiry')

  const ownCatalogue = await requestJson('/api/my/supplier-catalogue', {}, wholesaler.token)
  assertStatus(ownCatalogue.status, 200, 'supplier can view their own product catalogue')
  assert.ok(ownCatalogue.body.items.some((item: { id: string }) => item.id === privateItem.id), 'supplier sees the private catalogue item')
  const outsiderCatalogue = await requestJson('/api/my/supplier-catalogue', {}, outsider.token)
  assertStatus(outsiderCatalogue.status, 200, 'another account can view only its own supplier catalogue')
  assert.equal(outsiderCatalogue.body.items.some((item: { id: string }) => item.id === privateItem.id), false, 'private supplier catalogue item is owner-isolated')

  const privateIdIsNotRetailListing = await db.listing.findUnique({ where: { id: privateItem.id }, select: { id: true } })
  assert.equal(privateIdIsNotRetailListing, null, 'supplier-only product is not inserted into the consumer Listing table')

  const programmeBody = {
    title: 'Kampala retailer network ' + suffix,
    description: 'Wholesale supplies for independent retailers in Kampala.',
    serviceArea: 'Kampala and Wakiso',
    status: 'ACTIVE',
    openingOrderMinimum: 300000,
    reorderOrderMinimum: 150000,
    criteria: [
      {
        title: 'Operating retail shop',
        description: 'Describe your active retail business and the customers you serve.',
        importance: 'REQUIRED', timing: 'APPLICATION', evidenceType: 'TEXT', sortOrder: 0,
      },
      {
        title: 'First-order collection plan',
        description: 'Confirm how you will collect or receive the first order.',
        importance: 'REQUIRED', timing: 'BEFORE_FIRST_ORDER', evidenceType: 'TEXT', sortOrder: 1,
      },
      {
        title: 'Keep product handling standards',
        description: 'Maintain safe storage and handle the products responsibly.',
        importance: 'ONGOING', timing: 'ONGOING', evidenceType: 'ACKNOWLEDGEMENT', sortOrder: 2,
      },
    ],
    products: [
      { listingId: listing.id, wholesalePrice: 7000, minimumQuantity: 12, packIncrement: 6 },
      // A carton is a different selling unit, so it can cost more than one retail bottle.
      { listingId: privateItem.id, wholesalePrice: 48000, minimumQuantity: 1, packIncrement: 1, unit: 'carton of 12' },
    ],
  }

  // Private supplier items have their own supply unit and no assumed retail reference price.

  const invalidProduct = await requestJson('/api/my/wholesale-programme', {
    method: 'PUT',
    body: JSON.stringify({ ...programmeBody, products: [{ ...programmeBody.products[0], listingId: retailerListing.id }] }),
  }, wholesaler.token)
  assertStatus(invalidProduct.status, 400, 'wholesaler cannot add another shop product to their programme')

  const savedProgramme = await requestJson('/api/my/wholesale-programme', {
    method: 'PUT', body: JSON.stringify(programmeBody),
  }, wholesaler.token)
  assertStatus(savedProgramme.status, 200, 'wholesaler creates and publishes a retailer programme')
  const programme = savedProgramme.body.programme
  assert.ok(programme?.id, 'programme id returned')
  const applicationCriterion = programme.criteria.find((item: { timing: string; importance: string }) => item.timing === 'APPLICATION' && item.importance === 'REQUIRED')
  const preOrderCriterion = programme.criteria.find((item: { timing: string; importance: string }) => item.timing === 'BEFORE_FIRST_ORDER' && item.importance === 'REQUIRED')
  assert.ok(applicationCriterion?.id, 'required application standard receives an id')
  assert.ok(preOrderCriterion?.id, 'required first-order standard receives an id')

  const publicProgramme = await requestJson('/api/wholesale-programmes/' + encodeURIComponent(programme.id))
  assertStatus(publicProgramme.status, 200, 'public programme is viewable without a session')
  const publicText = JSON.stringify(publicProgramme.body)
  assert.equal(publicText.includes('wholesalePrice'), false, 'public programme never exposes wholesale prices')
  // Exclude opaque generated identifiers before looking for private amount literals;
  // cuid IDs are random strings and can coincidentally contain the digits "7000".
  const publicTextWithoutIdentifiers = JSON.stringify(publicProgramme.body, (key, value) =>
    key === 'id' || key === 'listingId' ? undefined : value,
  )
  assert.equal(publicTextWithoutIdentifiers.includes('7000'), false, 'public programme never exposes the agreed retail-listing wholesale amount')
  assert.equal(publicTextWithoutIdentifiers.includes('48000'), false, 'public programme never exposes the agreed private-catalogue wholesale amount')
  assert.equal(publicProgramme.body.programme.products.length, 1, 'public programme shows the retail product and hides the private supplier item')
  assert.equal(publicProgramme.body.programme.products[0].listedPrice, 12000, 'public programme shows the ordinary listed price as a reference')
  assert.equal(publicProgramme.body.programme.supplier.phone, undefined, 'public supplier discovery does not expose direct phone contact')
  assert.equal(publicProgramme.body.programme.supplier.whatsapp, undefined, 'public supplier discovery does not expose direct WhatsApp contact')
  assert.equal(publicText.includes('Retailer-only cooking oil carton'), false, 'private supplier product title stays hidden from public programme visitors')
  const discovery = await requestJson('/api/wholesale-programmes')
  assertStatus(discovery.status, 200, 'public retailer programme directory is available')
  assert.ok(discovery.body.programmes.some((item: { id: string }) => item.id === programme.id), 'active programme appears in discovery')
  assert.equal(JSON.stringify(discovery.body).includes('wholesalePrice'), false, 'discovery never exposes wholesale pricing')

  const missingRequired = await requestJson('/api/wholesale-programmes/' + encodeURIComponent(programme.id) + '/applications', {
    method: 'POST', body: JSON.stringify({ answers: [] }),
  }, retailer.token)
  assertStatus(missingRequired.status, 400, 'retailer must answer required application standards')

  const submitted = await requestJson('/api/wholesale-programmes/' + encodeURIComponent(programme.id) + '/applications', {
    method: 'POST',
    body: JSON.stringify({ answers: [{ criterionId: applicationCriterion.id, response: 'We run an active neighbourhood retail shop serving Kampala customers.' }] }),
  }, retailer.token)
  assertStatus(submitted.status, 201, 'retailer submits an application')
  const applicationId = submitted.body.application?.id
  assert.ok(applicationId, 'application id returned')

  // The same application thread is visible to exactly the two parties. Neither
  // public supplier discovery nor another retailer's account grants access.
  const retailerInbox = await requestJson('/api/conversations?limit=40', {}, retailer.token)
  assertStatus(retailerInbox.status, 200, 'retailer can view their unified Conversations inbox')
  const retailerThread = retailerInbox.body.conversations.find((item: { id: string; kind: string }) => item.id === applicationId && item.kind === 'WHOLESALE_APPLICATION')
  assert.ok(retailerThread, 'retailer sees their own wholesale application thread')
  assert.equal(retailerThread.contextRole, 'RETAILER', 'retailer is identified as the retailer side')
  assert.equal(retailerThread.shopName, 'Wholesale test wholesaler shop ' + suffix, 'retailer sees only the supplier business identity')
  const retailerInboxText = JSON.stringify(retailerInbox.body)
  assert.equal(retailerInboxText.includes('wholesalePrice'), false, 'inbox never exposes negotiated wholesale prices')
  assert.equal(retailerInboxText.includes(wholesaler.phone), false, 'inbox never exposes supplier private phone details')
  assert.equal(retailerInboxText.includes('retailer-only'), false, 'inbox never exposes private answers or catalogue details')

  const wholesalerInbox = await requestJson('/api/conversations?limit=40', {}, wholesaler.token)
  assertStatus(wholesalerInbox.status, 200, 'wholesaler can view their unified Conversations inbox')
  const wholesalerThread = wholesalerInbox.body.conversations.find((item: { id: string; kind: string }) => item.id === applicationId && item.kind === 'WHOLESALE_APPLICATION')
  assert.ok(wholesalerThread, 'wholesaler sees an application under their own programme')
  assert.equal(wholesalerThread.contextRole, 'WHOLESALER', 'wholesaler is identified as the supplier side')
  assert.equal(wholesalerThread.shopName, 'Wholesale test retailer shop ' + suffix, 'wholesaler sees the applying retailer business identity')
  const outsiderInbox = await requestJson('/api/conversations?limit=40', {}, outsider.token)
  assertStatus(outsiderInbox.status, 200, 'unrelated account can view its own inbox')
  assert.equal(outsiderInbox.body.conversations.some((item: { id: string }) => item.id === applicationId), false, 'unrelated account cannot discover another parties thread')

  const retailerThreadHistory = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {}, retailer.token)
  assertStatus(retailerThreadHistory.status, 200, 'retailer can read their own supplier conversation')
  assert.ok(retailerThreadHistory.body.messages.some((item: { senderType: string; body: string }) => item.senderType === 'SYSTEM' && item.body === 'Application submitted for review.'), 'public application workflow activity is visible in the thread')
  const outsiderThreadHistory = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {}, outsider.token)
  assertStatus(outsiderThreadHistory.status, 404, 'unrelated user cannot read the application thread')

  const firstWholesaleMessage = {
    message: 'Please confirm the first-order collection arrangement.',
    clientMessageId: randomUUID(),
  }
  const firstMessage = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {
    method: 'POST', body: JSON.stringify(firstWholesaleMessage),
  }, retailer.token)
  assertStatus(firstMessage.status, 201, 'retailer can send a private application message')
  const retriedMessage = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {
    method: 'POST', body: JSON.stringify(firstWholesaleMessage),
  }, retailer.token)
  assertStatus(retriedMessage.status, 200, 'retries with the same message idempotency key are accepted')
  assert.equal(retriedMessage.body.message.id, firstMessage.body.message.id, 'message retry returns the original durable row without duplicating it')
  const conflictingRetry = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {
    method: 'POST', body: JSON.stringify({ ...firstWholesaleMessage, message: 'Different text with the same idempotency key.' }),
  }, retailer.token)
  assertStatus(conflictingRetry.status, 409, 'a reused idempotency key cannot change message content')

  const supplierReply = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {
    method: 'POST',
    body: JSON.stringify({ message: 'We will confirm collection details in the agreed offer.', clientMessageId: randomUUID() }),
  }, wholesaler.token)
  assertStatus(supplierReply.status, 201, 'owning wholesaler can reply to their retailer application')
  const updatedThreadHistory = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {}, retailer.token)
  assert.ok(updatedThreadHistory.body.messages.some((item: { senderType: string; body: string }) => item.senderType === 'MERCHANT' && item.body === 'We will confirm collection details in the agreed offer.'), 'retailer can read the supplier reply')
  const outsiderSend = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {
    method: 'POST', body: JSON.stringify({ message: 'Unauthorised message', clientMessageId: randomUUID() }),
  }, outsider.token)
  assertStatus(outsiderSend.status, 404, 'unrelated user cannot send to the application thread')

  const duplicate = await requestJson('/api/wholesale-programmes/' + encodeURIComponent(programme.id) + '/applications', {
    method: 'POST',
    body: JSON.stringify({ answers: [{ criterionId: applicationCriterion.id, response: 'We run an active retail shop.' }] }),
  }, retailer.token)
  assertStatus(duplicate.status, 409, 'retailer cannot keep duplicate pending applications')

  const incoming = await requestJson('/api/my/wholesale-applications', {}, wholesaler.token)
  assertStatus(incoming.status, 200, 'wholesaler can view private applications')
  assert.ok(incoming.body.applications.some((item: { id: string }) => item.id === applicationId), 'wholesaler sees the retailer application')
  const wrongOwner = await requestJson('/api/my/wholesale-applications/' + encodeURIComponent(applicationId), {
    method: 'PATCH', body: JSON.stringify({ action: 'APPROVE' }),
  }, outsider.token)
  assertStatus(wrongOwner.status, 404, 'unrelated shop cannot review another wholesaler application')

  const underReview = await requestJson('/api/my/wholesale-applications/' + encodeURIComponent(applicationId), {
    method: 'PATCH', body: JSON.stringify({ action: 'MARK_UNDER_REVIEW' }),
  }, wholesaler.token)
  assertStatus(underReview.status, 200, 'wholesaler can mark an application under review')
  assert.equal(underReview.body.application.status, 'UNDER_REVIEW', 'review status is recorded')

  const conditionalApproval = await requestJson('/api/my/wholesale-applications/' + encodeURIComponent(applicationId), {
    method: 'PATCH',
    body: JSON.stringify({
      action: 'APPROVE_WITH_CONDITIONS',
      conditionText: 'Complete the collection plan before placing your first order.',
      internalNote: 'PRIVATE INTERNAL REVIEW NOTE — NEVER SHOW IN CONVERSATIONS',
      allowedProductIds: [listing.id, privateItem.id],
    }),
  }, wholesaler.token)
  assertStatus(conditionalApproval.status, 200, 'wholesaler can conditionally approve selected products')
  assert.equal(conditionalApproval.body.application.status, 'CONDITIONAL', 'application status records conditional approval')

  const threadAfterDecision = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {}, retailer.token)
  const threadTextAfterDecision = JSON.stringify(threadAfterDecision.body)
  assert.equal(threadTextAfterDecision.includes('PRIVATE INTERNAL REVIEW NOTE'), false, 'internal reviewer notes never enter the retailer conversation')
  assert.ok(threadAfterDecision.body.messages.some((item: { senderType: string; body: string }) => item.senderType === 'SYSTEM' && item.body.includes('approved with conditions')), 'public supplier decisions are visible in the conversation timeline')

  const retailerHome = await requestJson('/api/my/retailer-applications', {}, retailer.token)
  assertStatus(retailerHome.status, 200, 'retailer can view their own application status')
  let ownApplication = retailerHome.body.applications.find((item: { id: string }) => item.id === applicationId)
  assert.ok(ownApplication, 'retailer can find their application')
  assert.equal(ownApplication.partnership.status, 'PENDING_ACCEPTANCE', 'wholesaler approval waits for retailer acceptance')
  assert.equal(ownApplication.supplier.phone, null, 'supplier phone remains hidden before retailer accepts the offer')
  assert.equal(ownApplication.supplier.whatsapp, null, 'supplier WhatsApp remains hidden before retailer accepts the offer')
  assert.equal(ownApplication.partnership.offeredProducts.length, 2, 'retailer can review both public and private supplier product terms')
  const retailerPrivateOffer = ownApplication.partnership.offeredProducts.find((item: { listingId: string }) => item.listingId === privateItem.id)
  assert.equal(retailerPrivateOffer.availabilityStatus, 'IN_STOCK', 'retailer sees supplier live availability rather than only the accepted terms snapshot')
  assert.equal(retailerPrivateOffer.availableQuantity, 18, 'retailer sees the currently confirmed supplier quantity')
  assert.equal(ownApplication.partnership.offeredProducts[0].listedPrice, 12000, 'retailer can compare the public listed price with the wholesale offer')
  assert.equal(ownApplication.partnership.offeredProducts[0].potentialPriceGap, 5000, 'retailer can see the indicative retail reference difference before operating costs')
  const privateOffer = ownApplication.partnership.offeredProducts.find((item: { listingId: string }) => item.listingId === privateItem.id)
  assert.ok(privateOffer, 'retailer receives the approved private supplier product in the offer')
  assert.equal(privateOffer.listedPrice, null, 'private supplier product has no invented retail comparison price')
  assert.equal(privateOffer.unit, 'carton of 12', 'private supplier product retains its wholesale selling unit')
  assert.equal(privateOffer.wholesalePrice, 48000, 'private supplier product retains its supply price independently of retail pricing')
  assert.equal(privateOffer.description, 'Private supplier item. It is not a consumer listing.', 'retailer receives the private product description after supplier approval')
  assert.deepEqual(privateOffer.photos, ['https://example.com/supplier-carton.jpg'], 'retailer receives the supplier product photo after approval')
  assert.equal(ownApplication.partnership.products.length, 0, 'wholesale access is not active before retailer acceptance')
  assert.equal(ownApplication.programme.preOrderReady, false, 'required first-order standard remains outstanding')

  const retailerCannotSkipAcceptance = await requestJson('/api/my/retailer-applications/' + encodeURIComponent(applicationId), {
    method: 'PATCH',
    body: JSON.stringify({ answers: [{ criterionId: preOrderCriterion.id, response: 'We will collect the order.' }] }),
  }, retailer.token)
  assertStatus(retailerCannotSkipAcceptance.status, 409, 'retailer cannot submit first-order standards before accepting the offer')

  const wrongRetailerAcceptance = await requestJson('/api/my/wholesale-partnerships/' + encodeURIComponent(applicationId) + '/accept', {
    method: 'POST',
    body: JSON.stringify({ acceptTerms: true, termsVersion: 'wholesale-v1.0-2026-11-21' }),
  }, outsider.token)
  assertStatus(wrongRetailerAcceptance.status, 404, 'another retailer cannot accept this offer')

  const acceptance = await requestJson('/api/my/wholesale-partnerships/' + encodeURIComponent(applicationId) + '/accept', {
    method: 'POST',
    body: JSON.stringify({ acceptTerms: true, termsVersion: 'wholesale-v1.0-2026-11-21' }),
  }, retailer.token)
  assertStatus(acceptance.status, 200, 'retailer explicitly accepts the proposed wholesale terms')
  assert.equal(acceptance.body.partnership.status, 'CONDITIONAL', 'accepted conditional offer activates only its approved product scope')
  assert.ok(acceptance.body.partnership.acceptedTermsAt, 'retailer acceptance timestamp is recorded')

  const duplicateAfterApproval = await requestJson('/api/wholesale-programmes/' + encodeURIComponent(programme.id) + '/applications', {
    method: 'POST',
    body: JSON.stringify({ answers: [{ criterionId: applicationCriterion.id, response: 'We already have a retailer partnership with this wholesaler.' }] }),
  }, retailer.token)
  assertStatus(duplicateAfterApproval.status, 409, 'retailer cannot open a second application while an existing partnership is active')

  const retailerPrivacy = await requestJson('/api/my/retailer-applications', {}, outsider.token)
  assertStatus(retailerPrivacy.status, 200, 'another retailer can view only their own application list')
  assert.equal(retailerPrivacy.body.applications.length, 0, 'retailer application and private price data are isolated to its owner')

  const revisedProgramme = {
    ...programmeBody,
    criteria: programme.criteria.map((item: { id: string; title: string; description: string; importance: string; timing: string; evidenceType: string; sortOrder: number }) => ({
      id: item.id, title: item.title, description: item.description,
      importance: item.importance, timing: item.timing, evidenceType: item.evidenceType, sortOrder: item.sortOrder,
    })),
    products: [{ listingId: listing.id, wholesalePrice: 9500, minimumQuantity: 24, packIncrement: 12 }],
  }
  const updateProgramme = await requestJson('/api/my/wholesale-programme', {
    method: 'PUT', body: JSON.stringify(revisedProgramme),
  }, wholesaler.token)
  assertStatus(updateProgramme.status, 200, 'wholesaler can update future programme terms')

  // Change the public listing price after acceptance. The retailer's accepted
  // terms must retain the exact reference price and wholesale price snapshot.
  await db.listing.update({ where: { id: listing.id }, data: { price: 18000 } })
  const changedPublicListing = await db.listing.findUnique({ where: { id: listing.id }, select: { price: true } })
  assert.equal(changedPublicListing?.price, 18000, 'public listing price change is persisted for future buyers')

  const retailerAfterAcceptance = await requestJson('/api/my/retailer-applications', {}, retailer.token)
  assertStatus(retailerAfterAcceptance.status, 200, 'retailer can view access after accepting')
  ownApplication = retailerAfterAcceptance.body.applications.find((item: { id: string }) => item.id === applicationId)
  assert.equal(ownApplication.supplier.phone, wholesaler.phone, 'supplier phone is unlocked after the retailer accepts terms')
  assert.equal(ownApplication.supplier.whatsapp, wholesaler.phone, 'supplier WhatsApp is unlocked after the retailer accepts terms')
  assert.equal(ownApplication.partnership.status, 'CONDITIONAL', 'retailer partnership is active with its agreed scope')
  assert.equal(ownApplication.partnership.products.length, 0, 'required first-order standards still gate order-ready access')
  assert.equal(ownApplication.partnership.offeredProducts[0].listedPrice, 12000, 'pending accepted terms keep the original public reference price after a listing repricing')

  const preOrderUpdate = await requestJson('/api/my/retailer-applications/' + encodeURIComponent(applicationId), {
    method: 'PATCH',
    body: JSON.stringify({ answers: [{ criterionId: preOrderCriterion.id, response: 'We will collect from the wholesalers nominated pickup point.' }] }),
  }, retailer.token)
  assertStatus(preOrderUpdate.status, 200, 'retailer can complete required first-order standards')
  const retailerAfter = await requestJson('/api/my/retailer-applications', {}, retailer.token)
  assertStatus(retailerAfter.status, 200, 'retailer can refresh their agreement')
  ownApplication = retailerAfter.body.applications.find((item: { id: string }) => item.id === applicationId)
  assert.equal(ownApplication.programme.preOrderReady, true, 'first-order standards are complete')
  assert.equal(ownApplication.partnership.products.length, 2, 'approved retailer sees only the products included in their accepted offer')
  assert.equal(ownApplication.partnership.products.find((item: { listingId: string }) => item.listingId === listing.id).wholesalePrice, 7000, 'existing retailer retains the original agreed public product price after programme updates')
  assert.equal(ownApplication.partnership.products.find((item: { listingId: string }) => item.listingId === privateItem.id).wholesalePrice, 48000, 'existing retailer retains the original agreed private product price after programme updates')
  assert.equal(ownApplication.partnership.products[0].listedPrice, 12000, 'existing retailer retains the original listed-price reference after public listing repricing')
  assert.equal(ownApplication.partnership.products[0].minimumQuantity, 12, 'existing retailer retains the original agreed minimum quantity')
  assert.equal(ownApplication.partnership.products[0].packIncrement, 6, 'existing retailer retains the original agreed pack increment')
  assert.equal(ownApplication.partnership.products[0].potentialPriceGap, 5000, 'agreed reference price and indicative gap remain unchanged after programme edits')

  const endedApplicationWrongOwner = await requestJson('/api/my/retailer-applications/' + encodeURIComponent(applicationId), {
    method: 'PATCH', body: JSON.stringify({ answers: [] }),
  }, outsider.token)
  assertStatus(endedApplicationWrongOwner.status, 404, 'unrelated user cannot update another retailer application')

  const wholesalerProgramme = await requestJson('/api/my/wholesale-programme', {}, wholesaler.token)
  assertStatus(wholesalerProgramme.status, 200, 'wholesaler can view their own programme and negotiated terms')
  assert.equal(wholesalerProgramme.body.programme.products[0].wholesalePrice, 9500, 'future programme rate reflects the wholesaler edit')
  assert.equal(wholesalerProgramme.body.programme.products[0].minimumQuantity, 24, 'future programme minimum reflects the wholesaler edit')

  // Long-running supplier threads are paged oldest-first without losing
  // or repeating records. Seed historical messages directly so this test
  // stays within the shared production rate limit.
  const conversation = await db.wholesaleConversation.findUnique({
    where: { applicationId },
    select: { id: true },
  })
  assert.ok(conversation, 'application conversation exists')
  const historyMessages = Array.from({ length: 55 }, (_, index) => ({
    id: randomUUID(),
    conversationId: conversation.id,
    senderUserId: retailer.id,
    clientMessageId: randomUUID(),
    body: 'Historical pagination record ' + index,
    createdAt: new Date(Date.UTC(2026, 9, 1, 0, 0, index)),
  }))
  await db.wholesaleConversationMessage.createMany({ data: historyMessages })
  const historyFirstPage = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages?limit=50', {}, retailer.token)
  assertStatus(historyFirstPage.status, 200, 'retailer can load the first bounded history page')
  assert.equal(historyFirstPage.body.messages.length, 50, 'thread history page is capped at fifty entries')
  assert.ok(historyFirstPage.body.nextCursor, 'long thread returns an opaque older-history cursor')
  assert.ok(historyFirstPage.body.messages.some((item: { body: string }) => item.body === firstWholesaleMessage.message), 'latest page retains recent messages')
  const historySecondPage = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages?limit=50&cursor=' + encodeURIComponent(historyFirstPage.body.nextCursor), {}, retailer.token)
  assertStatus(historySecondPage.status, 200, 'retailer can request earlier history with the cursor')
  assert.ok(historySecondPage.body.messages.length > 0, 'earlier history page contains older records')
  const firstPageIds = new Set(historyFirstPage.body.messages.map((item: { id: string }) => item.id))
  assert.equal(historySecondPage.body.messages.some((item: { id: string }) => firstPageIds.has(item.id)), false, 'history pagination does not repeat entries across pages')
  assert.equal(historySecondPage.body.nextCursor, null, 'final history page closes its cursor')
  const invalidHistoryCursor = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages?cursor=invalid', {}, retailer.token)
  assertStatus(invalidHistoryCursor.status, 400, 'malformed history cursors are rejected')

  // A suspended relationship remains auditable by its original parties,
  // but neither party can continue sending messages into the frozen agreement.
  await db.wholesalePartnership.update({
    where: { applicationId },
    data: { status: 'SUSPENDED' },
  })
  const suspendedRetailerThread = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {}, retailer.token)
  assertStatus(suspendedRetailerThread.status, 200, 'retailer can read the original conversation after suspension')
  assert.equal(suspendedRetailerThread.body.canSend, false, 'suspension makes the thread read-only')
  assert.ok(suspendedRetailerThread.body.messages.some((item: { body: string }) => item.body === firstWholesaleMessage.message), 'suspended conversation history is preserved')
  const suspendedWholesalerThread = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {}, wholesaler.token)
  assertStatus(suspendedWholesalerThread.status, 200, 'owning wholesaler can audit their suspended relationship conversation')
  const blockedAfterSuspension = await requestJson('/api/conversations/wholesale/' + encodeURIComponent(applicationId) + '/messages', {
    method: 'POST',
    body: JSON.stringify({ message: 'This should be blocked after suspension.', clientMessageId: randomUUID() }),
  }, retailer.token)
  assertStatus(blockedAfterSuspension.status, 409, 'suspended partnership blocks new conversation messages')

  console.log('Wholesale retailer workflow passed: programme privacy, application access, unified conversations, retry-safe messaging, internal-note exclusion, explicit acceptance, immutable terms, suspension and read-only history.')
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(async () => {
  if (userIds.length) {
    await db.retailerApplication.deleteMany({ where: { retailerId: { in: userIds } } }).catch(() => undefined)
    await db.wholesaleProgramme.deleteMany({ where: { wholesalerId: { in: userIds } } }).catch(() => undefined)
    await db.listing.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined)
    await db.businessProfile.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined)
    await db.session.deleteMany({ where: { id: { in: sessionIds } } }).catch(() => undefined)
    await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined)
  }
  await db.$disconnect()
})
