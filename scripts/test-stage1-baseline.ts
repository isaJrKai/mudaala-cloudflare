/**
 * Stage 1 acceptance verification.
 *
 * This diagnostic exercises the corrected F01/F02/F03/F05 paths against the
 * disposable PostgreSQL database and local CI app. It creates only synthetic
 * users, listings, showrooms, enquiries and notifications, then deletes those
 * fixtures. It is intentionally guarded against every non-local database/app.
 *
 * Never point this script at a remote database.
 */
import assert from 'node:assert/strict'
import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { hashSessionToken } from '../src/lib/session-token'
import { assertDisposableDatabase } from './lib/assert-disposable-database'
import { businessProductCreateSchema, stockMovementSchema } from '../src/lib/business-records'
import { getListingPriceSummary } from '../src/lib/listing-pricing'
import { isQuantityAllowedForUnit } from '../src/lib/quantity-policy'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required for Stage 1 baseline tests')
assertDisposableDatabase()
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 3 }) })
const BASE = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')
const BASE_URL = new URL(BASE)
if (BASE_URL.protocol !== 'http:' || !['localhost', '127.0.0.1', '::1'].includes(BASE_URL.hostname.toLowerCase())) {
  throw new Error('Refusing to run Stage 1 fixture requests outside the local disposable CI app.')
}
const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
const userIds: string[] = []
const sessions: Array<{ userId: string; rawToken: string }> = []
let browser: any = null
let context: any = null

type Actor = { id: string; phone: string; rawToken: string }

function phone(): string {
  return '+2567' + randomInt(0, 100_000_000).toString().padStart(8, '0')
}

async function createActor(label: string, withProfile = false): Promise<Actor> {
  const user = await db.user.create({
    data: {
      phone: phone(),
      name: 'stage1_' + label + '_' + suffix,
      passwordHash: 'stage1-fixture-not-a-login-password',
    },
    select: { id: true, phone: true },
  })
  userIds.push(user.id)
  const rawToken = randomBytes(32).toString('hex')
  await db.session.create({
    data: {
      id: hashSessionToken(rawToken),
      userId: user.id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  })
  sessions.push({ userId: user.id, rawToken })
  if (withProfile) {
    await db.businessProfile.create({
      data: {
        userId: user.id,
        businessName: 'Stage 1 ' + label + ' shop ' + suffix,
        phone: user.phone,
        whatsapp: user.phone,
      },
    })
  }
  return { id: user.id, phone: user.phone, rawToken }
}

function report(name: string, detail: Record<string, unknown>): void {
  console.log('[STAGE1 ACCEPTANCE] ' + name + ' ' + JSON.stringify(detail))
}

async function reproduceF01(): Promise<void> {
  const owner = await createActor('showroom_owner', true)
  const sections = [
    { heading: 'First section', body: 'First section copy.', photoUrl: '/uploads/stage1-first.webp' },
    { heading: 'Second section', body: 'Second section copy.', photoUrl: '/uploads/stage1-second.webp' },
    { heading: 'Third section', body: 'Third section copy.', photoUrl: '/uploads/stage1-third.webp' },
  ]
  const showroom = await db.shopShowroom.create({
    data: {
      userId: owner.id,
      slug: 'stage1-' + suffix,
      templateId: 'atelier-edit',
      templateVersion: 1,
      title: 'Original showroom title',
      photos: '[]',
      content: JSON.stringify(sections),
      listingIds: '[]',
      status: 'DRAFT',
    },
    select: { id: true, updatedAt: true },
  })

  const testRequire = createRequire(import.meta.url)
  const { chromium } = testRequire('/tmp/mudaala-browser-test/node_modules/playwright')
  browser = await chromium.launch({ headless: true })
  context = await browser.newContext({ viewport: { width: 1365, height: 900 } })
  await context.addCookies([{ name: 'mudaala_session', value: sessions.find((item) => item.userId === owner.id)!.rawToken, url: BASE }])
  const page = await context.newPage()
  // The design selector is present in the server-rendered shell before its
  // client state is hydrated. Wait for both authenticated data requests that
  // the page starts from its React effect before interacting with the
  // controlled filter, otherwise the first change can be overwritten by
  // hydration and make this acceptance check flaky.
  const showroomResponses = Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/showrooms', { timeout: 60_000 }),
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/showrooms/products', { timeout: 60_000 }),
  ])
  await page.goto(BASE + '/seller/showrooms?edit=' + encodeURIComponent(showroom.id), {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  })
  const [showroomsResponse, productsResponse] = await showroomResponses
  assert.equal(showroomsResponse.status(), 200, 'showroom editor must load the owner showroom list')
  assert.equal(productsResponse.status(), 200, 'showroom editor must load the owner product list')
  // The owner showroom card is only rendered after the data effect commits,
  // so this confirms the client has hydrated and applied the response state.
  await page.getByRole('heading', { name: 'Your showrooms', exact: true }).waitFor({ state: 'visible', timeout: 30_000 })
  // Check the existing template filter and the whole guided editor at phone width.
  await page.setViewportSize({ width: 390, height: 844 })
  const templateFilter = page.getByLabel('Filter showroom designs by shop type')
  await templateFilter.waitFor({ state: 'visible', timeout: 30_000 })
  await templateFilter.selectOption('food')
  await page.getByText('Showing 1 of 20 designs', { exact: true }).waitFor({ state: 'visible', timeout: 30_000 })
  await templateFilter.selectOption('all')
  const assertMobileLayout = async (stage: string) => {
    const metrics = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    }))
    assert.ok(metrics.scroll <= metrics.viewport, `showroom ${stage} overflows a 390px viewport: ${JSON.stringify(metrics)}`)
  }
  await assertMobileLayout('design selection')

  // The showroom editor is a guided flow: design selection precedes shop story.
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  // The guided editor keeps inactive steps mounted and hidden. Scope the
  // locator to the visible title field so an earlier hidden step cannot win.
  const titleInput = page.locator('input[placeholder="e.g. The new season collection"]:visible').first()
  await titleInput.waitFor({ state: 'visible', timeout: 30_000 })
  await assertMobileLayout('shop story')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await assertMobileLayout('photo selection')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await assertMobileLayout('product selection')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.setViewportSize({ width: 1365, height: 900 })
  await titleInput.waitFor({ state: 'visible', timeout: 30_000 })
  // The editor renders before its /api/showrooms request resolves. Wait for the
  // fixture's persisted title to hydrate so the test does not race the load effect.
  await page.waitForFunction(() => {
    return [...document.querySelectorAll('input[placeholder="e.g. The new season collection"]')]
      .some((element) => element instanceof HTMLInputElement
        && element.getClientRects().length > 0
        && element.value === 'Original showroom title')
  }, { timeout: 30_000 })
  await titleInput.fill('Title-only edit ' + suffix)
  // Save controls are deliberately reserved for the final step of the guided flow.
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await page.waitForURL(/\/seller\/showrooms\/[^/]+\/preview/, { timeout: 30_000 })

  const saved = await db.shopShowroom.findUnique({
    where: { id: showroom.id },
    select: { title: true, content: true, updatedAt: true },
  })
  assert.ok(saved, 'showroom fixture remains present after the edit')
  const actualSections = JSON.parse(saved.content) as Array<{ heading?: string; body?: string; photoUrl?: string | null }>
  const photoUrls = actualSections.map((section) => section.photoUrl ?? null)
  assert.equal(saved.title, 'Title-only edit ' + suffix)
  assert.equal(actualSections.length, sections.length, 'title-only edit preserves every showroom section')
  assert.deepEqual(photoUrls, sections.map((section) => section.photoUrl), 'title-only edit preserves every section photo URL')

  // A save opened against the old timestamp must not overwrite the newer edit.
  const staleResponse = await context.request.patch(BASE + '/api/showrooms/' + encodeURIComponent(showroom.id), {
    data: { title: 'Stale overwrite ' + suffix, expectedUpdatedAt: showroom.updatedAt.toISOString() },
    headers: { origin: BASE, referer: BASE + '/' },
    timeout: 30_000,
  })
  assert.equal(staleResponse.status(), 409, 'stale editor submission is rejected with conflict')
  const afterStale = await db.shopShowroom.findUnique({
    where: { id: showroom.id },
    select: { title: true, content: true },
  })
  assert.equal(afterStale?.title, 'Title-only edit ' + suffix, 'stale write cannot replace the newer title')
  assert.deepEqual(
    JSON.parse(afterStale!.content).map((section: { photoUrl?: string | null }) => section.photoUrl ?? null),
    sections.map((section) => section.photoUrl),
    'stale write cannot alter section photo references',
  )

  // Exercise an intentional section edit and prove neighbouring content/photos stay intact.
  await page.goto(BASE + '/seller/showrooms?edit=' + encodeURIComponent(showroom.id), {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  })
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByPlaceholder('e.g. The new season collection').waitFor({ state: 'visible', timeout: 30_000 })
  // Shop story sections live inside the intentionally collapsed optional-details disclosure.
  // Open it explicitly before asserting that a section field is visible.
  await page.getByText('Add more shop details', { exact: false }).click()
  const secondHeading = page.getByLabel('Section 2 heading')
  await secondHeading.waitFor({ state: 'visible', timeout: 30_000 })
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Section 2 heading"]')
    return input instanceof HTMLInputElement && input.value === 'Second section'
  }, { timeout: 30_000 })
  await secondHeading.fill('Edited second section ' + suffix)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await page.waitForURL(/\/seller\/showrooms\/[^/]+\/preview/, { timeout: 30_000 })
  const afterSectionEdit = await db.shopShowroom.findUnique({
    where: { id: showroom.id },
    select: { content: true },
  })
  assert.ok(afterSectionEdit)
  const finalSections = JSON.parse(afterSectionEdit.content) as Array<{ heading?: string; body?: string; photoUrl?: string | null }>
  assert.equal(finalSections.length, 3, 'editing one section preserves every other section')
  assert.equal(finalSections[1]?.heading, 'Edited second section ' + suffix)
  assert.deepEqual(
    finalSections.map((section) => section.photoUrl ?? null),
    sections.map((section) => section.photoUrl),
    'editing section text preserves every section photo',
  )
  report('F01_PASSED', {
    titleOnlySectionsPreserved: actualSections.length,
    titleOnlyPhotosPreserved: photoUrls,
    staleEditStatus: staleResponse.status(),
    sectionTextEditPreservedOrderAndPhotos: finalSections.map((section) => ({ heading: section.heading, photoUrl: section.photoUrl })),
  })
}



async function reproduceF03(): Promise<void> {
  const decimalCost = businessProductCreateSchema.safeParse({
    name: 'Stage 1 decimal cost ' + suffix,
    sellingPrice: 1_000,
    costPrice: 0.29,
    trackInventory: false,
  })
  const measuredQuantity = stockMovementSchema.safeParse({
    type: 'RESTOCK',
    quantity: 1.001,
  })
  const fractionalPieceStock = businessProductCreateSchema.safeParse({
    name: 'Stage 1 fractional piece ' + suffix,
    unit: 'piece',
    sellingPrice: 1_000,
    openingStock: 1.5,
    trackInventory: true,
  })
  const measuredKgStock = businessProductCreateSchema.safeParse({
    name: 'Stage 1 measured kg ' + suffix,
    unit: 'kg',
    sellingPrice: 1_000,
    openingStock: 1.001,
    costPrice: 0.29,
    trackInventory: true,
  })
  assert.equal(decimalCost.success, true, 'valid two-decimal cost 0.29 is accepted exactly')
  assert.equal(measuredQuantity.success, true, 'valid measured quantity 1.001 is accepted exactly')
  assert.equal(fractionalPieceStock.success, false, 'fractional pieces remain invalid')
  assert.equal(measuredKgStock.success, true, 'measured stock accepts the defined thousandth increment')
  assert.equal(isQuantityAllowedForUnit(1.5, 'piece'), false)
  assert.equal(isQuantityAllowedForUnit(1.001, 'kg'), true)
  assert.equal(isQuantityAllowedForUnit(1.0001, 'kg'), false)
  const seller = await createActor('precision_seller', true)
  const variantListing = await db.listing.create({
    data: {
      userId: seller.id,
      type: 'OFFER',
      title: 'Stage 1 variant unit ' + suffix,
      description: 'Synthetic listing to verify variant stock follows its parent unit.',
      category: 'food-groceries',
      price: 1_000,
      currency: 'UGX',
      unit: 'kg',
      quantity: 1.001,
      country: 'UG',
      county: 'Kampala',
      contactPhone: seller.phone,
      photos: '[]',
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    },
    select: { id: true },
  })
  await db.listingVariant.create({
    data: {
      listingId: variantListing.id,
      label: 'Stage 1 measured option',
      options: { size: 'Regular' },
      stockQuantity: 1.001,
      trackInventory: true,
      availabilityStatus: 'IN_STOCK',
      photos: '[]',
      sortOrder: 0,
    },
  })
  const rejectedUnitChange = await requestAuthenticatedJson('PATCH', '/api/listings/' + variantListing.id, {
    unit: 'piece',
    quantity: 1,
  }, seller.rawToken)
  assert.equal(rejectedUnitChange.status, 409, 'a measured variant quantity blocks an incompatible parent unit change')

  const wholeVariantUpdate = await requestAuthenticatedJson('PUT', '/api/listings/' + variantListing.id + '/variants', {
    variants: [{
      label: 'Stage 1 whole option',
      options: { size: 'Regular' },
      stockQuantity: 1,
      trackInventory: true,
      availabilityStatus: 'IN_STOCK',
      photos: [],
    }],
  }, seller.rawToken)
  assert.equal(wholeVariantUpdate.status, 200, 'variant stock can be corrected under the current measured unit')
  const acceptedUnitChange = await requestAuthenticatedJson('PATCH', '/api/listings/' + variantListing.id, {
    unit: 'piece',
    quantity: 1,
  }, seller.rawToken)
  assert.equal(acceptedUnitChange.status, 200, 'a parent unit change succeeds after variant stock is compatible')
  const rejectedFractionalPieceVariant = await requestAuthenticatedJson('PUT', '/api/listings/' + variantListing.id + '/variants', {
    variants: [{
      label: 'Stage 1 invalid fractional piece option',
      options: { size: 'Regular' },
      stockQuantity: 1.5,
      trackInventory: true,
      availabilityStatus: 'IN_STOCK',
      photos: [],
    }],
  }, seller.rawToken)
  assert.equal(rejectedFractionalPieceVariant.status, 400, 'fractional piece variant stock remains invalid after the unit change')

  const productResult = await requestEnquiry('/api/my/business-products', {
    name: 'Stage 1 exact sale ' + suffix,
    unit: 'kg',
    currency: 'UGX',
    sellingPrice: 1_001,
    costPrice: 0.29,
    openingStock: 1.001,
    reorderLevel: 0,
    trackInventory: true,
  }, seller.rawToken)
  assert.equal(productResult.status, 201, 'a measured business product accepts exact two-decimal cost and three-decimal stock')
  const product = productResult.body.product
  const saleResult = await requestEnquiry('/api/my/sales', {
    idempotencyKey: randomUUID(),
    channel: 'IN_PERSON',
    items: [{ productId: product.id, quantity: 1.001, unitPrice: 1_001 }],
  }, seller.rawToken)
  assert.equal(saleResult.status, 201, 'valid measured quantity and whole UGX unit price can be recorded as a sale')
  assert.equal(saleResult.body.sale.items[0].unitPrice, 1_001)
  assert.equal(saleResult.body.sale.items[0].lineTotal, 1_002, 'each line is rounded once from exact 1.001 × 1001')
  assert.equal(saleResult.body.sale.items[0].unitCost, 0.29, 'two-decimal internal cost is preserved')
  assert.equal(saleResult.body.sale.revenue, 1_002, 'revenue sums rounded whole-UGX lines')
  assert.equal(saleResult.body.sale.grossProfit, 1_001.71, 'gross profit uses the stored two-decimal cost and exact quantity')
  const storedProduct = await db.businessProduct.findUnique({
    where: { id: product.id },
    select: { stockOnHand: true },
  })
  assert.equal(Number(storedProduct?.stockOnHand), 0, 'sale deducts exactly 1.001 kg from opening stock')

  report('F03_PASSED', {
    decimalCost: 0.29,
    decimalCostAccepted: decimalCost.success,
    measuredQuantity: 1.001,
    measuredQuantityAccepted: measuredQuantity.success,
    fractionalPieceStockAccepted: fractionalPieceStock.success,
    measuredKgStockAccepted: measuredKgStock.success,
    variantUnitChangeBlockedStatus: rejectedUnitChange.status,
    variantWholeStockUpdateStatus: wholeVariantUpdate.status,
    compatibleUnitChangeStatus: acceptedUnitChange.status,
    fractionalPieceVariantStatus: rejectedFractionalPieceVariant.status,
    measuredSaleStatus: saleResult.status,
    measuredSaleLineTotal: saleResult.body.sale.items[0].lineTotal,
    storedUnitCost: saleResult.body.sale.items[0].unitCost,
    grossProfit: saleResult.body.sale.grossProfit,
    remainingStock: Number(storedProduct?.stockOnHand),
  })
}

async function requestAuthenticatedJson(method: 'PATCH' | 'PUT', path: string, payload: unknown, token: string) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: BASE,
      authorization: 'Bearer ' + token,
    },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({})) as Record<string, any>
  return { status: response.status, body }
}

async function requestEnquiry(path: string, payload: unknown, token: string) {
  const response = await fetch(BASE + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: BASE,
      authorization: 'Bearer ' + token,
      'cf-connecting-ip': '127.0.0.' + (20 + randomInt(0, 200)),
    },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => ({})) as Record<string, any>
  return { status: response.status, body }
}

async function reproduceF05(): Promise<void> {
  const seller = await createActor('enquiry_seller', true)
  const shopper = await createActor('enquiry_shopper')
  const listing = await db.listing.create({
    data: {
      userId: seller.id,
      type: 'OFFER',
      title: 'Stage 1 enquiry product ' + suffix,
      description: 'Synthetic listing for initial enquiry retry verification in disposable CI.',
      category: 'food-groceries',
      price: 14_900,
      compareAtPrice: 20_000,
      currency: 'UGX',
      unit: 'piece',
      quantity: 10,
      country: 'UG',
      county: 'Kampala',
      contactPhone: seller.phone,
      // A real-photo fixture is required to exercise the deliberately
      // photo-bound tote sticker; the image URL itself is not fetched here.
      photos: JSON.stringify(['/uploads/stage1-sale-sticker.webp']),
      status: 'ACTIVE',
      expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
    },
    select: { id: true },
  })

  const publicPage = await fetch(BASE + '/l/' + listing.id)
  assert.equal(publicPage.status, 200, 'public product page renders for the synthetic discount fixture')
  const publicHtml = await publicPage.text()
  // React may serialize adjacent text nodes with comment separators. Compare
  // the rendered text representation after removing those SSR-only markers.
  const normalizedPublicHtml = publicHtml.replaceAll('<!-- -->', '')
  const sharedSummary = getListingPriceSummary(14_900, 20_000)
  assert.equal(sharedSummary.discountPercent, 25)
  assert.ok(normalizedPublicHtml.includes('aria-label="25% off"'), 'public product page renders the accessible Mudaala sale sticker with the shared floor percentage')
  assert.ok(!normalizedPublicHtml.includes('aria-label="26% off"'), 'public product page never rounds the discount up')
  assert.ok(!normalizedPublicHtml.includes('>OFFER</span>'), 'public product detail does not expose the internal OFFER type label')
  report('F02_PASSED', {
    currentPrice: 14_900,
    referencePrice: 20_000,
    sharedPricingHelperPercent: sharedSummary.discountPercent,
    publicPageShows25PercentSticker: normalizedPublicHtml.includes('aria-label="25% off"'),
    publicPageShows26PercentSticker: normalizedPublicHtml.includes('aria-label="26% off"'),
  })

  const clientMessageId = randomUUID()
  const payload = {
    listingId: listing.id,
    message: 'Please confirm availability for the same initial enquiry. ' + suffix,
    clientMessageId,
  }
  const [first, concurrentRetry] = await Promise.all([
    requestEnquiry('/api/enquiries', payload, shopper.rawToken),
    requestEnquiry('/api/enquiries', payload, shopper.rawToken),
  ])
  assert.ok([200, 201].includes(first.status), 'one concurrent initial enquiry request commits or replays')
  assert.ok([200, 201].includes(concurrentRetry.status), 'the concurrent retry commits or replays')
  assert.ok(first.body.messageId && concurrentRetry.body.messageId)
  assert.equal(first.body.messageId, concurrentRetry.body.messageId, 'concurrent retries resolve to one message')
  assert.equal(first.body.enquiry?.id, concurrentRetry.body.enquiry?.id, 'concurrent retries resolve to one enquiry thread')
  assert.notEqual(first.body.replayed, concurrentRetry.body.replayed, 'exactly one caller creates the message and the other replays it')

  const [messageCountAfterRetry, notificationCountAfterRetry] = await Promise.all([
    db.enquiryMessage.count({ where: { enquiryId: first.body.enquiry.id } }),
    db.notification.count({ where: { userId: seller.id, type: 'NEW_ENQUIRY' } }),
  ])
  assert.equal(messageCountAfterRetry, 1, 'same logical initial submission creates one message')
  assert.equal(notificationCountAfterRetry, 1, 'same logical initial submission creates one seller notification')

  const changedPayload = { ...payload, message: payload.message + ' Changed request.' }
  const keyConflict = await requestEnquiry('/api/enquiries', changedPayload, shopper.rawToken)
  assert.equal(keyConflict.status, 409, 'same sender/key with different content is rejected')
  const intentional = await requestEnquiry('/api/enquiries', { ...payload, clientMessageId: randomUUID() }, shopper.rawToken)
  assert.equal(intentional.status, 201, 'a new UUID represents an intentional new submission')
  assert.notEqual(intentional.body.messageId, first.body.messageId)

  // Exercise a distinct initial submission against an already-existing thread,
  // then retry that exact key to prove the existing thread does not duplicate it.
  const existingThreadPayload = {
    ...payload,
    clientMessageId: randomUUID(),
    message: 'Please keep the same conversation open for collection. ' + suffix,
  }
  const existingThreadFirst = await requestEnquiry('/api/enquiries', existingThreadPayload, shopper.rawToken)
  const existingThreadRetry = await requestEnquiry('/api/enquiries', existingThreadPayload, shopper.rawToken)
  assert.equal(existingThreadFirst.status, 201, 'a new logical submission is accepted on an existing thread')
  assert.equal(existingThreadRetry.status, 200, 'an existing-thread retry replays the original message')
  assert.equal(existingThreadFirst.body.enquiry.id, first.body.enquiry.id, 'the later submission continues the same thread')
  assert.equal(existingThreadRetry.body.enquiry.id, first.body.enquiry.id)
  assert.equal(existingThreadFirst.body.messageId, existingThreadRetry.body.messageId, 'existing-thread retries resolve to one message')

  await db.listing.update({ where: { id: listing.id }, data: { status: 'FULFILLED' } })
  // Consume this shopper's remaining create budget with invalid synthetic IDs.
  // These requests fail before creating data; a committed key must still replay
  // even after the rate limiter has begun rejecting new requests.
  const rateLimitProbes = await Promise.all(Array.from({ length: 12 }, (_, index) =>
    requestEnquiry('/api/enquiries', {
      listingId: 'stage1-missing-' + suffix + '-' + index,
      message: 'Rate-limit probe ' + index,
      clientMessageId: randomUUID(),
    }, shopper.rawToken),
  ))
  assert.ok(rateLimitProbes.some((result) => result.status === 429), 'new submissions are rate-limited after the per-shopper budget is exhausted')
  const afterFulfilment = await requestEnquiry('/api/enquiries', payload, shopper.rawToken)
  assert.equal(afterFulfilment.status, 200, 'a committed initial retry replays after fulfilment and rate-limit exhaustion')
  assert.equal(afterFulfilment.body.messageId, first.body.messageId)
  assert.equal(afterFulfilment.body.enquiry.id, first.body.enquiry.id)

  // Reusing an initial-enquiry key in the follow-up endpoint must conflict:
  // the sender-global key identifies one submission kind, not one thread.
  const crossRouteKeyReuse = await requestEnquiry(
    '/api/enquiries/' + encodeURIComponent(first.body.enquiry.id) + '/messages',
    { clientMessageId, message: payload.message },
    shopper.rawToken,
  )
  assert.equal(crossRouteKeyReuse.status, 409, 'an initial enquiry key cannot be reused as a follow-up message key')

  const followUpKey = randomUUID()
  const followUpPayload = {
    clientMessageId: followUpKey,
    message: 'Please confirm the collection time. ' + suffix,
  }
  const [followUpFirst, followUpConcurrent] = await Promise.all([
    requestEnquiry('/api/enquiries/' + encodeURIComponent(first.body.enquiry.id) + '/messages', followUpPayload, shopper.rawToken),
    requestEnquiry('/api/enquiries/' + encodeURIComponent(first.body.enquiry.id) + '/messages', followUpPayload, shopper.rawToken),
  ])
  assert.ok([200, 201].includes(followUpFirst.status))
  assert.ok([200, 201].includes(followUpConcurrent.status))
  assert.equal(followUpFirst.body.message?.id, followUpConcurrent.body.message?.id, 'concurrent follow-up retries resolve to one message')
  assert.notEqual(followUpFirst.body.replayed, followUpConcurrent.body.replayed, 'exactly one follow-up request creates the message')
  const followUpMessageCount = await db.enquiryMessage.count({ where: { enquiryId: first.body.enquiry.id } })
  const followUpNotificationCount = await db.notification.count({ where: { userId: seller.id, type: 'NEW_ENQUIRY_MESSAGE' } })
  assert.equal(followUpMessageCount, 4, 'three logical initial submissions and one follow-up are stored')
  assert.equal(followUpNotificationCount, 1, 'the follow-up retry creates only one seller notification')

  const changedFollowUp = await requestEnquiry(
    '/api/enquiries/' + encodeURIComponent(first.body.enquiry.id) + '/messages',
    { ...followUpPayload, message: followUpPayload.message + ' Changed.' },
    shopper.rawToken,
  )
  assert.equal(changedFollowUp.status, 409, 'follow-up key reuse with changed content is rejected')

  await db.enquiry.update({ where: { id: first.body.enquiry.id }, data: { status: 'RESOLVED' } })
  const replayAfterResolution = await requestEnquiry(
    '/api/enquiries/' + encodeURIComponent(first.body.enquiry.id) + '/messages',
    followUpPayload,
    shopper.rawToken,
  )
  assert.equal(replayAfterResolution.status, 200, 'committed follow-up remains replayable after the thread is resolved')
  assert.equal(replayAfterResolution.body.message.id, followUpFirst.body.message.id)

  const [finalMessageCount, finalInitialNotificationCount, finalFollowUpNotificationCount] = await Promise.all([
    db.enquiryMessage.count({ where: { enquiryId: first.body.enquiry.id } }),
    db.notification.count({ where: { userId: seller.id, type: 'NEW_ENQUIRY' } }),
    db.notification.count({ where: { userId: seller.id, type: 'NEW_ENQUIRY_MESSAGE' } }),
  ])
  assert.equal(finalMessageCount, 4)
  assert.equal(finalInitialNotificationCount, 3, 'only the three logical initial submissions notify the seller')
  assert.equal(finalFollowUpNotificationCount, 1, 'only the winning follow-up transaction notifies the seller')
  report('F05_PASSED', {
    suppliedInitialClientMessageId: clientMessageId,
    initialMessageId: first.body.messageId,
    concurrentInitialRetryMessageId: concurrentRetry.body.messageId,
    initialRetryStatuses: [first.status, concurrentRetry.status],
    keyReuseWithDifferentContentStatus: keyConflict.status,
    crossRouteKeyReuseStatus: crossRouteKeyReuse.status,
    intentionalNewSubmissionStatus: intentional.status,
    existingThreadRetryStatuses: [existingThreadFirst.status, existingThreadRetry.status],
    rateLimitProbeStatuses: rateLimitProbes.map((result) => result.status),
    initialReplayAfterFulfilmentAndRateLimitStatus: afterFulfilment.status,
    concurrentFollowUpRetryStatuses: [followUpFirst.status, followUpConcurrent.status],
    followUpReplayAfterResolutionStatus: replayAfterResolution.status,
    storedMessages: finalMessageCount,
    initialNotifications: finalInitialNotificationCount,
    followUpNotifications: finalFollowUpNotificationCount,
  })
}

async function main(): Promise<void> {
  try {
    await reproduceF03()
    await reproduceF01()
    await reproduceF05()
    console.log('Stage 1 F01/F02/F03/F05 acceptance tests passed on the disposable PostgreSQL database.')
  } finally {
    if (context) await context.close().catch(() => undefined)
    if (browser) await browser.close().catch(() => undefined)
    if (userIds.length) {
      // Delete dependent WEB enquiries before the users: the buyer-identity
      // CHECK intentionally prevents an enquiry being left with neither
      // shopperId nor a retained telephone identity after account deletion.
      await db.enquiry.deleteMany({
        where: { OR: [{ shopperId: { in: userIds } }, { merchantId: { in: userIds } }] },
      }).catch(() => undefined)
      await db.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined)
      await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined)
    }
    await db.$disconnect().catch(() => undefined)
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
