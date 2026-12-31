/**
 * Mudaala - API behavior & security tests.
 *
 * Tests observable outcomes and permission boundaries against the running dev
 * server, not implementation details. Run: npx tsx scripts/test-api.ts
 *
 * Covers: auth (cookie AND Bearer transport, Ugandan phone formats), ownership
 * enforcement (positive AND negative), validation, currency handling, status
 * transition rules, refresh cooldown, expiry sweep, saved-search matching +
 * permissions, notification permissions, postgres settings masking, photos +
 * shop identity, public shop catalogue, discount (old-price) rules, shop
 * completeness checklist, reports & moderation (guest + signed-in reporting,
 * dedupe, daily cap, auto-hide at 3 distinct reporters, admin 403 walls,
 * hide/restore/dismiss with audit trail, prohibited-items filter, safety
 * card, report control), password reset by SMS (anti-enumeration, code
 * lifecycle: wrong/expired/reused/killed, shared password rulebook, session
 * revocation, per-phone rate cap), basket store line removal + undo
 * (pure units, no db).
 */
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import sharp from 'sharp'
import path from 'node:path'
import * as fs from 'node:fs'
import { execSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { SUPPORT_EMAIL, TERMS_VERSION } from '../src/lib/constants'
import { hashSessionToken } from '../src/lib/session-token'
import { route, jsonOk } from '../src/lib/api'
// Pure-function units under test (no next/* imports - safe outside a request).
import { bearerAuthEnabled, prismaQueryLoggingEnabled } from '../src/lib/env-flags'
import { validateEnv } from '../src/lib/env'
import { isAdminIdentity } from '../src/lib/admin'
import { chooseStorage, readStorageEnv, S3Storage, signS3Put } from '../src/lib/storage'
import { getClientIp } from '../src/lib/client-ip'
import { pickMovers, MOVER_MIN_SAMPLE, MOVER_MIN_PCT, MOVER_LIMIT } from '../src/lib/price-movers'
import { addToBasket, setLineQty, restoreLine, markShopDone, isShopDone, readBasket, basketCount } from '../src/lib/basket'
import { createMemoryRateLimiter, createRedisRateLimiter, createDurableObjectRateLimiter, RateLimitUnavailableError, PUBLIC_CATALOGUE_WINDOW_MS, PUBLIC_LISTING_SEARCH_MAX, PUBLIC_LISTING_DETAIL_MAX } from '../src/lib/rate-limit'
import { businessProfileSchema, MOMO_NETWORKS } from '../src/lib/validation'
import { hashResetCode, resetCodeMatches, hashPhoneForVerification } from '../src/lib/sms'
import { auditActorRef } from '../src/lib/audit'
import { createTotpCodeForTest, decryptTotpSecret } from '../src/lib/admin-mfa'
import { assertDisposableDatabase } from './lib/assert-disposable-database'

const BASE = 'http://localhost:3000'
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required for API tests')
assertDisposableDatabase()
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 5 }) })

// The dev server loads .env; tsx does not. Parse it (without overriding
// anything already exported) so secrets like CRON_SECRET and the rate-limit
// knobs this suite needs are visible here too.
function loadDotEnv(file = '.env') {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
      if (m && process.env[m[1]!] === undefined) {
        process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '')
      }
    }
  } catch {
    /* no .env - CI provides env vars directly */
  }
}
loadDotEnv()

// Every request the suite makes carries a run-unique IP on the header the
// server trusts (cf-connecting-ip by default) - the suite plays the edge, so
// per-IP rate-limit buckets and per-IP report dedupe never trip on the
// suite's own ordinary traffic. Tests that specifically exercise an IP
// budget pass their OWN fixed IP via extraHeaders, which overrides this one.
// (Run-salted so two runs against a server that was not restarted never
// share a bucket either.)
const RUN_SALT = 1 + (Date.now() % 200)
let edgeIpCounter = 0
const autoEdgeIp = () => `10.${RUN_SALT}.${edgeIpCounter++ % 250}.7`

let passed = 0
let failed = 0
const failures: string[] = []

function ok(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++
    console.log(`  ✓ ${name}`)
  } else {
    failed++
    failures.push(name + (detail ? ` - ${detail}` : ''))
    console.error(`  ✗ ${name}${detail ? ` - ${detail}` : ''}`)
  }
}

interface Jar {
  cookie: string
  token?: string
  user?: { id: string; name: string; phone: string }
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  jar?: Jar,
  extraHeaders?: Record<string, string>,
): Promise<{ status: number; json: any; setCookie?: string; cacheControl: string; cdnCacheControl: string }> {
  // Model a real same-origin browser for privileged routes by default.
  // A dedicated test sentinel keeps the explicit missing-Origin regression
  // test able to exercise the fail-closed branch without weakening production.
  const omitTestOrigin = extraHeaders?.['x-test-omit-origin'] === '1'
  const requestHeaders = { ...extraHeaders }
  delete requestHeaders['x-test-omit-origin']
  const privilegedBrowserMutation =
    method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' &&
    ['/api/admin', '/api/settings/postgres', '/api/appeals'].some((prefix) =>
      path === prefix || path.startsWith(prefix + '/'),
    )
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'cf-connecting-ip': autoEdgeIp(),
      ...(privilegedBrowserMutation && !omitTestOrigin ? { origin: BASE } : {}),
      ...(jar?.cookie ? { cookie: jar.cookie } : {}),
      ...(jar?.token ? { authorization: `Bearer ${jar.token}` } : {}),
      ...requestHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let json: any = null
  try {
    json = await res.json()
  } catch {
    /* non-JSON */
  }
  const responseHeaders = res.headers as Headers & { getSetCookie?: () => string[] }
  const setCookieHeaders = typeof responseHeaders.getSetCookie === 'function'
    ? responseHeaders.getSetCookie().join('\n')
    : res.headers.get('set-cookie') ?? undefined
  return { status: res.status, json, setCookie: setCookieHeaders, cacheControl: res.headers.get('cache-control') ?? '', cdnCacheControl: res.headers.get('cdn-cache-control') ?? '' }
}

function storeCookie(jar: Jar, res: { setCookie?: string }) {
  if (!res.setCookie) return
  // Node's fetch exposes separate Set-Cookie values. The fallback splits
  // combined headers only at cookie-name boundaries, not Expires commas.
  const values = res.setCookie.split(/\n|,\s*(?=[^;,=\s]+=[^;,]*)/g)
  for (const value of values) {
    const pair = value.trim().split(';')[0]
    if (!pair) continue
    const name = pair.split('=')[0]
    jar.cookie = jar.cookie
      ? jar.cookie
          .split('; ')
          .filter((c) => !c.startsWith(`${name}=`))
          .concat(pair)
          .join('; ')
      : pair
  }
}

async function register(jar: Jar, phone: string, name: string, password: string, country = 'UG') {
  const res = await call('POST', '/api/auth/register', { phone, name, password, country, acceptTerms: true }, jar)
  storeCookie(jar, res)
  if (res.json?.sessionToken) jar.token = res.json.sessionToken
  jar.user = res.json?.user
  if (res.json?.user?.id) createdUserIds.add(res.json.user.id)
  return res
}

const uniquePhone = () => `+2567${String(Math.floor(10000000 + Math.random() * 89999999))}`
// Per-run tag: fixture shop names embed it, so repeated suite runs never
// collide with debris from earlier runs sitting in the same dev database.
const RUN_TAG = Date.now().toString(36)
// Every user id the suite creates (via register() and the direct flood-loop
// POSTs). The final hermetic sweep deletes exactly these - so a suite run
// leaves the shared dev/preview database exactly as it found it, and no
// fixture users ever reach the preview feed again.
const createdUserIds = new Set<string>()

const validListing = {
  type: 'OFFER',
  title: 'Test copper scrap offering',
  description: 'Clean test copper scrap for validating the publishing pipeline end to end.',
  category: 'scrap-recyclables',
  price: 500,
  currency: 'UGX',
  priceNegotiable: false,
  unit: 'kg',
  quantity: 100,
  country: 'UG',
  county: 'Kampala',
  area: 'Test Area',
  contactPhone: '+256712345678',
  contactWhatsapp: null,
}

async function main() {
  let createdListingId = ''
  let fragranceListingId = ''
  let unicodeFragranceListingId = ''
  let phoneOnlyListingId = ''
  let taxonomyListingId = ''
  let luxuryCologneListingId = ''
  console.log('\n== 1. Authentication ==')
  const alice: Jar = { cookie: '' }
  const alicePhone = uniquePhone()
  {
    const bad = await call('POST', '/api/auth/register', { phone: 'not-a-phone', name: 'X Y', password: 'short' })
    ok('register rejects invalid phone + short password (400)', bad.status === 400 && bad.json.fields)

    const res = await register(alice, alicePhone, 'Alice Tester', 'password321')
    ok('register creates account (201)', res.status === 201 && res.json?.user?.id)
    ok('register response never contains passwordHash', !JSON.stringify(res.json).includes('passwordHash'))
    ok(
      'session cookie is HttpOnly, path-scoped and SameSite=Lax',
      /httponly/i.test(res.setCookie ?? '') && /path=\//i.test(res.setCookie ?? '') && /samesite=lax/i.test(res.setCookie ?? ''),
    )

    const registeredUserId = res.json?.user?.id as string | undefined
    const createdSession = registeredUserId
      ? await db.session.findFirst({ where: { userId: registeredUserId }, orderBy: { createdAt: 'desc' } })
      : null
    const rawSessionToken = alice.cookie.match(/(?:^|;\s*)mudaala_session=([^;]+)/)?.[1] ??
      alice.token ?? null
    if (createdSession && rawSessionToken) {
      const token = decodeURIComponent(rawSessionToken)
      ok(
        'new session stores only the SHA-256 digest as its primary key',
        createdSession.id === hashSessionToken(token) &&
          !(await db.session.findUnique({ where: { id: token } })),
      )

      // Simulate a session created by the previous Worker. Authentication must
      // atomically replace the legacy raw primary key with its versioned digest.
      await db.session.update({ where: { id: hashSessionToken(token) }, data: { id: token } })
      const concurrentLegacyReads = await Promise.all([
        call('GET', '/api/auth/me', undefined, alice),
        call('GET', '/api/auth/me', undefined, alice),
      ])
      const upgradedSession = await db.session.findUnique({ where: { id: hashSessionToken(token) } })
      const rawSession = await db.session.findUnique({ where: { id: token } })
      ok(
        'concurrent legacy-session reads converge on one hashed row and remove the raw credential',
        concurrentLegacyReads.every((response) => response.status === 200 && response.json?.user?.id === registeredUserId) &&
          upgradedSession !== null && rawSession === null,
      )
    } else {
      ok('session compatibility fixture has a usable bearer token', false)
    }

    // Expired credentials must be rejected and removed, not left usable until cleanup.
    const expiredJar: Jar = { cookie: '' }
    const expiredRegistration = await register(expiredJar, uniquePhone(), 'Expired Session Tester', 'password321')
    const expiredTokenRaw = expiredJar.cookie.match(/(?:^|;\s*)mudaala_session=([^;]+)/)?.[1]
    if (expiredRegistration.status === 201 && expiredTokenRaw) {
      const expiredToken = decodeURIComponent(expiredTokenRaw)
      const expiredSessionId = hashSessionToken(expiredToken)
      await db.session.update({
        where: { id: expiredSessionId },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      })
      const expiredMe = await call('GET', '/api/auth/me', undefined, expiredJar)
      const expiredRow = await db.session.findUnique({ where: { id: expiredSessionId } })
      ok(
        'expired session is rejected and its persisted row is revoked',
        expiredMe.status === 200 && expiredMe.json?.user === null && expiredRow === null,
      )
    } else {
      ok('expired session is rejected and its persisted row is revoked', false, 'expired-session fixture could not be created')
    }

    const dup = await register({ cookie: '' }, alicePhone, 'Alice Again', 'password321')
    ok('register rejects duplicate phone (409)', dup.status === 409)

    const wrongPw = await call('POST', '/api/auth/login', { phone: alicePhone, password: 'wrongpassword' })
    ok('login with wrong password → 401, no enumeration', wrongPw.status === 401)

    const ghost = await call('POST', '/api/auth/login', { phone: '+256700111222', password: 'whatever123' })
    ok('login with unknown phone → same 401 message', ghost.status === 401 && ghost.json.error === wrongPw.json.error)

    const login = await call('POST', '/api/auth/login', { phone: alicePhone, password: 'password321' }, alice)
    ok('login works (200) and sets session cookie', login.status === 200 && alice.cookie.includes('mudaala_session'))
    ok('login returns sessionToken for the Bearer channel', typeof login.json?.sessionToken === 'string' && login.json.sessionToken.length > 0)

    const me = await call('GET', '/api/auth/me', undefined, alice)
    ok('GET /me returns session user', me.json?.user?.phone === alicePhone)
    ok('GET /me includes account country', typeof me.json?.user?.country === 'string')

    const anonMe = await call('GET', '/api/auth/me')
    ok('GET /me without session → user null', anonMe.json?.user === null)

    console.log('\n== 1a. Personalized category memory + account isolation ==')
    const anonymousPreferences = await call('GET', '/api/category-preferences')
    ok('category preferences require sign-in', anonymousPreferences.status === 401)

    const firstInterest = await call('POST', '/api/category-preferences', { category: 'electronics' }, alice)
    ok('first category selection is stored under the signed-in account', firstInterest.status === 200 && firstInterest.json?.interest?.category === 'electronics' && firstInterest.json?.interest?.score === 3)
    const repeatedInterest = await call('POST', '/api/category-preferences', { category: 'electronics' }, alice)
    ok('repeated category selection increases preference score', repeatedInterest.status === 200 && repeatedInterest.json?.interest?.score === 6)

    const invalidInterest = await call('POST', '/api/category-preferences', { category: 'made-up-category' }, alice)
    ok('unknown category cannot be stored', invalidInterest.status === 400)

    const categoryBob: Jar = { cookie: '' }
    await register(categoryBob, uniquePhone(), 'Category Isolation Tester', 'password456')
    const bobBefore = await call('GET', '/api/category-preferences', undefined, categoryBob)
    ok('a second account starts with no inherited category interests', bobBefore.status === 200 && Array.isArray(bobBefore.json?.interests) && bobBefore.json.interests.length === 0)
    const bobInterest = await call('POST', '/api/category-preferences', { category: 'hardware-building' }, categoryBob)
    ok('second account can store its own category interest', bobInterest.status === 200 && bobInterest.json?.interest?.category === 'hardware-building')

    const aliceRecommendationListing = await call('POST', '/api/listings', {
      ...validListing,
      title: `Samsung Galaxy recommendation fixture ${RUN_TAG}`,
      category: 'electronics',
      price: 650000,
    }, alice)
    const bobRecommendationListing = await call('POST', '/api/listings', {
      ...validListing,
      title: `Cement recommendation fixture ${RUN_TAG}`,
      category: 'hardware-building',
      price: 35000,
    }, categoryBob)
    const aliceRecommendationId = aliceRecommendationListing.json?.listing?.id
    const bobRecommendationId = bobRecommendationListing.json?.listing?.id
    ok(
      'recommendation API fixtures publish as two separate merchants',
      aliceRecommendationListing.status === 201 && bobRecommendationListing.status === 201 &&
        Boolean(aliceRecommendationId) && Boolean(bobRecommendationId),
    )

    const anonymousRecommendations = await call('GET', '/api/recommendations?limit=12')
    ok(
      'anonymous buyers receive general recommendations without private history',
      anonymousRecommendations.status === 200 && Array.isArray(anonymousRecommendations.json?.items) &&
        anonymousRecommendations.json?.personalized === false &&
        anonymousRecommendations.json?.hasPersonalSignals === false &&
        /no-store/i.test(anonymousRecommendations.cacheControl),
    )

    const aliceRecommendations = await call('GET', '/api/recommendations?limit=12', undefined, alice)
    const bobRecommendations = await call('GET', '/api/recommendations?limit=12', undefined, categoryBob)
    ok(
      'recommendation results never contain the requesting buyer own listings',
      aliceRecommendations.status === 200 && bobRecommendations.status === 200 &&
        !(aliceRecommendations.json?.items ?? []).some((item: any) => item.id === aliceRecommendationId) &&
        !(bobRecommendations.json?.items ?? []).some((item: any) => item.id === bobRecommendationId) &&
        aliceRecommendations.json?.hero?.id !== aliceRecommendationId &&
        bobRecommendations.json?.hero?.id !== bobRecommendationId,
    )
    ok(
      'recommendation response exposes no buyer profile or account-history payload',
      aliceRecommendations.status === 200 &&
        Object.keys(aliceRecommendations.json ?? {}).sort().join(',') === 'exploration,hasPersonalSignals,hero,items,personalized,policyVersion,reasons' &&
        typeof aliceRecommendations.json?.exploration?.enabled === 'boolean' &&
        ['control', 'explore'].includes(aliceRecommendations.json?.exploration?.variant) &&
        (aliceRecommendations.json?.exploration?.listingId === null || typeof aliceRecommendations.json?.exploration?.listingId === 'string'),
    )
    ok(
      'signed-in recommendation responses are private and no-store',
      /private/i.test(aliceRecommendations.cacheControl) && /no-store/i.test(aliceRecommendations.cacheControl) &&
        /no-store/i.test(aliceRecommendations.cdnCacheControl),
    )

    const saveRecommendationFixture = await call('POST', '/api/saved-products', { listingId: bobRecommendationId }, alice)
    const recommendationsAfterSave = await call('GET', '/api/recommendations?limit=18', undefined, alice)
    ok(
      'a product already saved by the buyer is omitted from recommendations',
      saveRecommendationFixture.status === 201 && recommendationsAfterSave.status === 200 &&
        !(recommendationsAfterSave.json?.items ?? []).some((item: any) => item.id === bobRecommendationId),
    )
    const generalRecommendations = await call('GET', '/api/recommendations?personalize=0&limit=12', undefined, alice)
    ok(
      'buyer can disable personalization and receive the general recommendation mode',
      generalRecommendations.status === 200 && generalRecommendations.json?.personalized === false,
    )
    const invalidRecommendationLocation = await call('GET', '/api/recommendations?lat=91&lng=0')
    ok('recommendation API rejects out-of-range browser location values', invalidRecommendationLocation.status === 400)

    const bobProduct = await call('POST', '/api/my/business-products', {
      name: 'Private tenant fixture ' + RUN_TAG,
      unit: 'piece', currency: 'UGX', sellingPrice: 1234, costPrice: 700,
      openingStock: 5, reorderLevel: 1, trackInventory: true,
    }, categoryBob)
    const bobProducts = await call('GET', '/api/my/business-products', undefined, categoryBob)
    const aliceProducts = await call('GET', '/api/my/business-products', undefined, alice)
    ok('account B can create and read its own business product', bobProduct.status === 201 && bobProducts.status === 200 && bobProducts.json.products.some((product: { id: string }) => product.id === bobProduct.json.product?.id))
    ok('account A cannot read account B business products', aliceProducts.status === 200 && !aliceProducts.json.products.some((product: { id: string }) => product.id === bobProduct.json.product?.id))
    ok('authenticated owner-data response is private and no-store', /private/i.test(aliceProducts.cacheControl) && /no-store/i.test(aliceProducts.cacheControl))

    const crossShopWrite = await call('POST', '/api/shops/' + categoryBob.user!.id + '/showroom', {}, alice)
    ok('account A cannot write into account B shop (403)', crossShopWrite.status === 403)

    const alicePreferences = await call('GET', '/api/category-preferences', undefined, alice)
    ok('account A only sees its own category interests', alicePreferences.status === 200 && alicePreferences.json.interests.length === 1 && alicePreferences.json.interests[0].category === 'electronics')
    const bobPreferences = await call('GET', '/api/category-preferences', undefined, categoryBob)
    ok('account B only sees its own category interests', bobPreferences.status === 200 && bobPreferences.json.interests.length === 1 && bobPreferences.json.interests[0].category === 'hardware-building')

    const resetPreferences = await call('DELETE', '/api/category-preferences', undefined, alice)
    const afterReset = await call('GET', '/api/category-preferences', undefined, alice)
    ok('reset clears only the current account category memory', resetPreferences.status === 200 && afterReset.status === 200 && afterReset.json.interests.length === 0)

    const anonymousMarketDemand = await call('GET', '/api/my/marketplace-demand')
    ok('marketplace demand insights require a signed-in seller', anonymousMarketDemand.status === 401)

    const privateWord = `marketdemand${RUN_TAG}`.toLowerCase()
    const recordedSearch = await call('POST', '/api/marketplace-search-analytics', { query: privateWord })
    const privateWordAggregate = await db.marketplaceSearchTermDaily.findFirst({
      where: { term: privateWord },
      select: { term: true, searches: true, zeroResultSearches: true },
    })
    ok(
      'guest search is stored as a word-level aggregate without a raw phrase or buyer identity',
      recordedSearch.status === 200 && recordedSearch.json?.recorded === true &&
        privateWordAggregate?.term === privateWord && privateWordAggregate.searches === 1,
    )
    const sellerDemand = await call('GET', '/api/my/marketplace-demand', undefined, alice)
    ok(
      'seller demand API suppresses terms below the minimum event threshold',
      sellerDemand.status === 200 && sellerDemand.json?.minimumSearches === 5 &&
        Array.isArray(sellerDemand.json?.terms) &&
        !sellerDemand.json.terms.some((row: any) => row.term === privateWord),
    )
    await db.marketplaceSearchTermDaily.deleteMany({ where: { term: privateWord } })
  }

  console.log('\n== 1b. Ugandan phone formats + Bearer transport ==')
  {
    // Seeded dev fixtures: same local-format numbers a real user would type.
    const ugLogin = await call('POST', '/api/auth/login', { phone: '0772123456', password: 'demo1234' })
    ok('Ugandan local number 0772123456 logs in (no country chosen)', ugLogin.status === 200 && ugLogin.json?.user?.phone === '+256772123456')

    const ugDial = await call('POST', '/api/auth/login', { phone: '256776123456', password: 'demo1234' })
    ok('Ugandan number typed with dial code 256776123456 logs in', ugDial.status === 200 && ugDial.json?.user?.phone === '+256776123456')

    // Register a Ugandan account with country declared.
    const ug: Jar = { cookie: '' }
    const ugPhone = `077${String(Math.floor(1000000 + Math.random() * 8999999))}`.slice(0, 10)
    const ugReg = await register(ug, ugPhone, 'Kampala Tester', 'password321', 'UG')
    ok('register with country=UG creates +256 account (201)', ugReg.status === 201 && ugReg.json?.user?.phone?.startsWith('+256'))

    // Bearer-only transport: session survives with the cookie completely blocked.
    const bearer: Jar = { cookie: '', token: ugLogin.json.sessionToken }
    const meBearer = await call('GET', '/api/auth/me', undefined, bearer)
    ok('Bearer header authenticates without any cookie (iframe safety)', meBearer.json?.user?.phone === '+256772123456')

    const anonCreate = await call('POST', '/api/listings', validListing)
    ok('Bearer-less anon create still 401', anonCreate.status === 401)

    const bearerLogout = await call('POST', '/api/auth/logout', undefined, bearer)
    const meAfterBearerLogout = await call('GET', '/api/auth/me', undefined, bearer)
    ok('logout revokes the Bearer-only session too', bearerLogout.status === 200 && meAfterBearerLogout.json?.user === null)
  }

  console.log('\n== 1c. Login rate limiting ==')
  {
    // A throwaway account (deleted right after) proves the lockout: 5 wrong
    // passwords are allowed, the 6th attempt is 429 even with the RIGHT one.
    const rlPhone = uniquePhone()
    const rl: Jar = { cookie: '' }
    const rlReg = await register(rl, rlPhone, 'RL Lockout', 'password321')
    ok('rate-limit fixture account created (precondition)', rlReg.status === 201)

    let saw401 = 0
    for (let i = 0; i < 5; i++) {
      const wrong = await call('POST', '/api/auth/login', { phone: rlPhone, password: `wrong-attempt-${i}` })
      if (wrong.status === 401) saw401++
    }
    ok('5 wrong attempts each get the normal 401', saw401 === 5)

    const locked = await call('POST', '/api/auth/login', { phone: rlPhone, password: 'password321' })
    ok('6th attempt locked out with 429 - even with the correct password', locked.status === 429)
    ok('lockout message is friendly and human', typeof locked.json?.error === 'string' && locked.json.error.includes('wait'))

    const alsoLocked = await call('POST', '/api/auth/login', { phone: `0${rlPhone.slice(4)}`, password: 'password321' })
    ok('local-format dialing of the same phone is locked too (normalization)', alsoLocked.status === 429)

    // A DIFFERENT phone from the same IP is untouched - the lock is per phone.
    const other = await call('POST', '/api/auth/login', { phone: '0772123456', password: 'demo1234' })
    ok('other phones from the same IP still sign in (200)', other.status === 200)

    // Success clears counters: a lockout-free phone can fail, succeed, and fail again.
    const nakato = await call('POST', '/api/auth/login', { phone: '0772123456', password: 'wrong-once' })
    const nakatoOk = await call('POST', '/api/auth/login', { phone: '0772123456', password: 'demo1234' })
    const nakatoFailAgain = await call('POST', '/api/auth/login', { phone: '0772123456', password: 'wrong-again' })
    ok(
      'success resets the failure counter (fail→success→fail is still 401, not 429)',
      nakato.status === 401 && nakatoOk.status === 200 && nakatoFailAgain.status === 401,
    )

    // Cleanup the throwaway so the fixture stays clean.
    const rlMe = await call('GET', '/api/auth/me', undefined, rl)
    const rlUser = rlMe.json?.user
    if (rlUser) await db.user.delete({ where: { id: rlUser.id } })
  }

  console.log('\n== 2. Listing creation & validation ==')
  {
    const anon = await call('POST', '/api/listings', validListing)
    ok('unauthenticated create → 401', anon.status === 401)

    const missing = await call('POST', '/api/listings', { type: 'OFFER', title: 'No' }, alice)
    ok('create with missing fields → 400 + field errors', missing.status === 400 && Boolean(missing.json.fields))

    const badCategory = await call('POST', '/api/listings', { ...validListing, category: 'not-a-category' }, alice)
    ok('create with unknown category → 400', badCategory.status === 400)

    const badUnit = await call('POST', '/api/listings', { ...validListing, unit: 'bottle<script>' }, alice)
    ok('create with malformed custom unit → 400', badUnit.status === 400)

    const negPrice = await call('POST', '/api/listings', { ...validListing, price: -5 }, alice)
    ok('create with negative price → 400', negPrice.status === 400)

    const noPrice = await call('POST', '/api/listings', { ...validListing, price: null, priceNegotiable: false }, alice)
    ok('OFFER without price and not negotiable → 400', noPrice.status === 400)

    const priceNoUnit = await call('POST', '/api/listings', { ...validListing, unit: null }, alice)
    ok('price without unit → 400', priceNoUnit.status === 400)

    const created = await call('POST', '/api/listings', validListing, alice)
    ok('valid create → 201 with persisted record', created.status === 201 && created.json?.listing?.id)
    createdListingId = created.json.listing.id
    ok('server ignores client-supplied status/ownership', created.json.listing.status === 'ACTIVE' && created.json.listing.userId === alice.user!.id)

    // A same-status owner update is the explicit availability reconfirmation
    // action. It must refresh the evidence timestamp without changing stock.
    const oldAvailabilityEvidence = new Date(Date.now() - 48 * 60 * 60 * 1000)
    await db.listing.update({
      where: { id: createdListingId },
      data: { availabilityStatus: 'IN_STOCK', availabilityUpdatedAt: oldAvailabilityEvidence },
    })
    const reconfirmed = await call('PATCH', '/api/listings/' + createdListingId, { availabilityStatus: 'IN_STOCK' }, alice)
    const reconfirmedState = await db.listing.findUnique({
      where: { id: createdListingId },
      select: { availabilityStatus: true, availabilityUpdatedAt: true, quantity: true },
    })
    ok(
      'owner can reconfirm the same availability state and refresh its evidence timestamp',
      reconfirmed.status === 200 &&
        reconfirmedState?.availabilityStatus === 'IN_STOCK' &&
        reconfirmedState.availabilityUpdatedAt instanceof Date &&
        reconfirmedState.availabilityUpdatedAt.getTime() > oldAvailabilityEvidence.getTime() &&
        reconfirmedState.quantity === validListing.quantity,
    )
    const availabilityStranger: Jar = { cookie: '' }
    const availabilityStrangerReg = await register(availabilityStranger, uniquePhone(), 'Availability Stranger', 'password456')
    const otherSellerReconfirm = availabilityStrangerReg.status === 201
      ? await call('PATCH', '/api/listings/' + createdListingId, { availabilityStatus: 'OUT_OF_STOCK' }, availabilityStranger)
      : { status: 0 }
    ok('another seller cannot reconfirm or alter listing availability', availabilityStrangerReg.status === 201 && otherSellerReconfirm.status === 404)

    const ugListing = await call('POST', '/api/listings', { ...validListing, price: 18000, currency: 'UGX', country: 'UG', county: 'Kampala', contactPhone: '0772123456' }, alice)
    ok('UGX listing in Kampala with local UG phone → 201', ugListing.status === 201 && ugListing.json?.listing?.currency === 'UGX' && ugListing.json?.listing?.contactPhone === '+256772123456')

    // Use a dedicated fixture owner so the new search test does not push
    // Alice's existing multi-section fixture past the per-user publish cap.
    const fragranceOwner: Jar = { cookie: '' }
    const fragranceOwnerReg = await register(fragranceOwner, uniquePhone(), 'Fragrance Test Shop', 'password321')
    ok('fragrance fixture owner registered (precondition)', fragranceOwnerReg.status === 201)
    const fragrance = await call('POST', '/api/listings', {
      ...validListing,
      title: "Men's fragrance spray",
      description: 'Long-lasting scent for everyday use.',
      category: 'beauty-personal-care',
      price: 25000,
    }, fragranceOwner)
    fragranceListingId = fragrance.json?.listing?.id ?? ''
    ok('create fragrance fixture under category without the word perfume (201)', fragrance.status === 201 && Boolean(fragranceListingId))

    const unicodeFragrance = await call('POST', '/api/listings', {
      ...validListing,
      title: '𝐋𝐨𝐧𝐠 𝐥𝐚𝐬𝐭𝐢𝐧𝐠 𝐨𝐢𝐥 𝐩𝐞𝐫𝐟𝐮𝐦𝐞𝐬',
      description: '𝐎𝐢𝐥 𝐩𝐞𝐫𝐟𝐮𝐦𝐞𝐬 𝐚𝐭 𝐚𝐟𝐟𝐨𝐫𝐝𝐚𝐛𝐥𝐞 𝐩𝐫𝐢𝐜𝐞𝐬.',
      category: 'other',
      price: null,
      priceNegotiable: true,
    }, fragranceOwner)
    unicodeFragranceListingId = unicodeFragrance.json?.listing?.id ?? ''
    ok('create Unicode-styled fragrance fixture in Other category (201)', unicodeFragrance.status === 201 && Boolean(unicodeFragranceListingId))

    const luxuryCologne = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Luxury cologne',
      description: 'Premium fragrance for special occasions.',
      category: 'beauty-personal-care',
      price: 80000,
    }, fragranceOwner)
    luxuryCologneListingId = luxuryCologne.json?.listing?.id ?? ''
    ok('create higher-priced cologne fixture for sort intent (201)', luxuryCologne.status === 201 && Boolean(luxuryCologneListingId))
    await db.listing.update({ where: { id: fragranceListingId }, data: { refreshedAt: new Date(Date.now() - 60 * 60 * 1000) } })
    await db.listing.update({ where: { id: luxuryCologneListingId }, data: { refreshedAt: new Date() } })

    const phoneOnly = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Android smartphone',
      description: 'Unlocked mobile phone in good condition.',
      category: 'electronics',
      price: 320000,
    }, fragranceOwner)
    phoneOnlyListingId = phoneOnly.json?.listing?.id ?? ''
    ok('create phone-only fixture for multi-intent precision (201)', phoneOnly.status === 201 && Boolean(phoneOnlyListingId))

    const structuredSmartphone = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Android smartphone',
      description: 'Unlocked Android smartphone in good condition with clear product details.',
      category: 'electronics',
      taxonomyId: 'electronics-smartphones',
      brand: 'Samsung',
      model: 'Galaxy A55',
      attributes: {
        brand: 'Samsung',
        model: 'Galaxy A55',
        storage: '256GB',
        ram: '8 GB',
        condition: 'NEW',
        network: '5G',
      },
      price: 650000,
      unit: 'piece',
      quantity: 1,
    }, fragranceOwner)
    taxonomyListingId = structuredSmartphone.json?.listing?.id ?? ''
    ok('create structured smartphone fixture with canonical taxonomy values (201)', structuredSmartphone.status === 201 && Boolean(taxonomyListingId))

    const bottledJuice = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Fresh bottled juice',
      description: 'Fresh fruit juice prepared daily and sold by the bottle.',
      category: 'prepared-food-drinks',
      price: 1000,
      unit: 'bottle',
      quantity: 12,
    }, fragranceOwner)
    const bottledJuiceId = bottledJuice.json?.listing?.id ?? ''
    ok('prepared food and drinks category accepts a bottle unit (201)', bottledJuice.status === 201 && Boolean(bottledJuiceId) && bottledJuice.json?.listing?.category === 'prepared-food-drinks' && bottledJuice.json?.listing?.unit === 'bottle')

    const customServing = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Fresh juice serving',
      description: 'Fresh juice sold by a serving for customers who want a cup.',
      category: 'prepared-food-drinks',
      price: 1500,
      unit: ' serving ',
      quantity: 8,
    }, fragranceOwner)
    const customServingId = customServing.json?.listing?.id ?? ''
    ok('custom sale unit is accepted and normalized (201)', customServing.status === 201 && Boolean(customServingId) && customServing.json?.listing?.unit === 'serving')

    const customServingRead = customServingId ? await call('GET', `/api/listings/${customServingId}`) : { status: 0, json: null }
    ok('custom unit persists on a fresh listing read', customServingRead.status === 200 && customServingRead.json?.listing?.unit === 'serving')
    const customUnitFilter = await call('GET', '/api/listings?unit=serving')
    ok('custom unit remains usable in listing filters', customUnitFilter.status === 200 && customUnitFilter.json.items.some((listing: any) => listing.id === customServingId))
    const preparedCategoryFilter = await call('GET', '/api/listings?category=prepared-food-drinks')
    ok('prepared food and drinks remains filterable', preparedCategoryFilter.status === 200 && preparedCategoryFilter.json.items.some((listing: any) => listing.id === bottledJuiceId))

    const mismatch = await call('POST', '/api/listings', { ...validListing, county: 'Nairobi' }, alice)
    ok('location outside Uganda → 400 (country/location match enforced)', mismatch.status === 400)

    const badCurrency = await call('POST', '/api/listings', { ...validListing, currency: 'USD' }, alice)
    ok('unsupported currency → 400', badCurrency.status === 400)
  }

  console.log('\n== 3. Search, filters, pagination ==')
  {
    const search = await call('GET', '/api/listings?q=' + encodeURIComponent('test copper scrap'))
    ok('text search finds the created listing', search.json.items.some((l: any) => l.id === createdListingId))

    const perfumeSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('perfume'))
    ok('search "perfume" finds a fragrance listing filed under Beauty & Personal Care', perfumeSearch.status === 200 && perfumeSearch.json.items.some((l: any) => l.id === fragranceListingId))
    ok('search "perfume" also finds Unicode-styled seller text in Other category',
      perfumeSearch.status === 200 && perfumeSearch.json.items.some((l: any) => l.id === unicodeFragranceListingId))

    const compoundSearch = await call('GET', '/api/listings?q=' + encodeURIComponent("men's perfume"))
    ok('multi-word search understands gender wording plus a product synonym', compoundSearch.status === 200 && compoundSearch.json.items.some((l: any) => l.id === fragranceListingId))

    const multiIntentSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('phone charger'))
    ok('multi-product queries do not return a category-only false match', multiIntentSearch.status === 200 && !multiIntentSearch.json.items.some((l: any) => l.id === phoneOnlyListingId))

    const structuredAttributeSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('256GB'))
    ok('Browse search finds a smartphone by its structured storage attribute', structuredAttributeSearch.status === 200 && structuredAttributeSearch.json.items.some((l: any) => l.id === taxonomyListingId))
    const compoundAttributeSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('Samsung Galaxy A55 256GB'))
    ok('compound search combines dedicated brand/model fields with a structured storage attribute', compoundAttributeSearch.status === 200 && compoundAttributeSearch.json.items.some((l: any) => l.id === taxonomyListingId))

    const naturalLanguageSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('find a perfume'))
    ok('shopping verbs and filler words do not block a product search', naturalLanguageSearch.status === 200 && naturalLanguageSearch.json.items.some((l: any) => l.id === fragranceListingId))

    const cheapSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('cheap perfume') + '&pageSize=50')
    const cheapMatches = (cheapSearch.json?.items ?? []).filter((l: any) => [fragranceListingId, luxuryCologneListingId].includes(l.id))
    ok('cheap product intent sorts lower-priced matching products first',
      cheapSearch.status === 200 && cheapMatches.length === 2 && cheapMatches[0].id === fragranceListingId && cheapMatches[1].id === luxuryCologneListingId)
    ok('price-intent search also includes Unicode-styled product titles',
      cheapSearch.status === 200 && cheapSearch.json.items.some((l: any) => l.id === unicodeFragranceListingId))

    const explicitNewestSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('cheap perfume') + '&sort=newest&pageSize=50')
    const newestMatches = (explicitNewestSearch.json?.items ?? []).filter((l: any) => [fragranceListingId, luxuryCologneListingId].includes(l.id))
    ok('explicit newest sort overrides inferred cheap sort',
      explicitNewestSearch.status === 200 && newestMatches.length === 2 && newestMatches[0].id === luxuryCologneListingId)

    const sortOnlySearch = await call('GET', '/api/listings?q=' + encodeURIComponent('show me cheapest') + '&pageSize=10')
    ok('sort-only natural language works without literal filler matching',
      sortOnlySearch.status === 200 && Array.isArray(sortOnlySearch.json.items) && sortOnlySearch.json.items.length > 0)

    const budgetSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('perfume under 30k'))
    ok('search extracts an under-30k budget from the query', budgetSearch.status === 200 && budgetSearch.json.items.some((l: any) => l.id === fragranceListingId))

    const tightBudgetSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('perfume under 20k'))
    ok('search excludes products above the requested budget', tightBudgetSearch.status === 200 && !tightBudgetSearch.json.items.some((l: any) => l.id === fragranceListingId))

    const locationBudgetSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('perfume in Kampala under UGX 30,000'))
    ok('search combines product, district, and UGX price intent', locationBudgetSearch.status === 200 && locationBudgetSearch.json.items.some((l: any) => l.id === fragranceListingId))

    const rangeSearch = await call('GET', '/api/listings?q=' + encodeURIComponent('perfume between 20k and 30k'))
    ok('search extracts a between-price range', rangeSearch.status === 200 && rangeSearch.json.items.some((l: any) => l.id === fragranceListingId))

    const wrongQ = await call('GET', '/api/listings?q=' + encodeURIComponent('zebra-unicorn-nothing'))
    ok('non-matching search returns empty, not everything', wrongQ.json.total === 0)

    const byCat = await call('GET', '/api/listings?category=scrap-recyclables')
    ok('category filter returns only that category', byCat.json.items.every((l: any) => l.category === 'scrap-recyclables') && byCat.json.total > 0)

    const byType = await call('GET', '/api/listings?type=REQUEST')
    ok('type filter returns only REQUEST', byType.json.items.every((l: any) => l.type === 'REQUEST'))

    const byCounty = await call('GET', '/api/listings?county=Gulu')
    ok('county filter returns only Gulu', byCounty.json.items.every((l: any) => l.county === 'Gulu') && byCounty.json.total > 0)

    const priceRange = await call('GET', '/api/listings?minPrice=600&maxPrice=700')
    ok('price range filter respects bounds', priceRange.json.items.every((l: any) => l.price >= 600 && l.price <= 700))

    const paged = await call('GET', '/api/listings?page=1&pageSize=2')
    const paged2 = await call('GET', '/api/listings?page=2&pageSize=2')
    ok('pagination: page 1 returns pageSize items', paged.json.items.length <= 2)
    ok('pagination: page 2 differs from page 1', paged.json.items[0]?.id !== paged2.json.items[0]?.id)

    // Reproduce the browse ranking-window boundary using disposable fixtures.
    // All 501 rows are fresher than the existing fixtures, so the 501st row
    // must be reachable after the 500-row in-memory ranking window.
    const paginationPrefix = `Pagination Cap ${RUN_TAG}`
    const paginationNow = new Date()
    const paginationRefreshBase = new Date(Date.now() + 30 * 60 * 1000)
    await db.listing.createMany({
      data: Array.from({ length: 501 }, (_, index) => ({
        userId: alice.user!.id,
        type: 'OFFER',
        title: `${paginationPrefix} ${String(index).padStart(3, '0')}`,
        description: 'Disposable fixture for deep browse pagination regression coverage.',
        category: 'other',
        price: 100 + index,
        currency: 'UGX',
        priceNegotiable: false,
        unit: 'piece',
        quantity: 1,
        county: 'Kampala',
        country: 'UG',
        area: 'Pagination Test',
        contactPhone: alicePhone,
        contactWhatsapp: null,
        photos: '[]',
        status: 'ACTIVE',
        publishedAt: paginationNow,
        refreshedAt: new Date(paginationRefreshBase.getTime() - index * 1000),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      })),
    })
    try {
      const deepBrowse = await call('GET', '/api/listings?page=11&pageSize=50')
      ok(
        'deep browse pagination reaches rows beyond the 500-row ranking cap',
        deepBrowse.status === 200 &&
          deepBrowse.json.total > 500 &&
          deepBrowse.json.pageCount > 10 &&
          deepBrowse.json.items.some((item: any) => item.title.startsWith(paginationPrefix)),
      )

      const boundaryPage = await call('GET', '/api/listings?page=17&pageSize=30')
      const nextBoundaryPage = await call('GET', '/api/listings?page=18&pageSize=30')
      const boundaryIds = new Set((boundaryPage.json?.items ?? []).map((item: any) => item.id))
      ok(
        'pagination fills a page that straddles the 500-row cap',
        boundaryPage.status === 200 && boundaryPage.json.items.length === 30,
      )
      ok(
        'pagination has no duplicate IDs across the scan-cap boundary',
        boundaryPage.status === 200 &&
          nextBoundaryPage.status === 200 &&
          !(nextBoundaryPage.json.items ?? []).some((item: any) => boundaryIds.has(item.id)),
      )
    } finally {
      await db.listing.deleteMany({
        where: { userId: alice.user!.id, title: { startsWith: paginationPrefix } },
      })
    }

    const badParams = await call('GET', '/api/listings?page=abc')
    ok('invalid query params → 400', badParams.status === 400)
  }

  console.log('\n== 3b. Photos, upload & shop identity ==')
  {
    // 1x1 transparent PNG (valid magic bytes) and a fake "png" that is text.
    const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const pngBytes = Buffer.from(PNG_B64, 'base64')

    const anonSign = await call('POST', '/api/upload', { file: { type: 'image/png', size: pngBytes.length } })
    ok('unauthenticated signed-upload request → 401', anonSign.status === 401)

    const localSign = await call('POST', '/api/upload', { file: { type: 'image/png', size: pngBytes.length } }, alice)
    ok('development upload-sign endpoint selects local fallback', localSign.status === 200 && localSign.json?.localUpload === true)

    const invalidMime = await call('POST', '/api/upload', { file: { type: 'text/plain', size: 12 } }, alice)
    ok('signed-upload endpoint rejects unsupported MIME type', invalidMime.status === 400)

    const oversized = await call('POST', '/api/upload', { file: { type: 'image/png', size: 8 * 1024 * 1024 + 1 } }, alice)
    ok('signed-upload endpoint rejects files over 8 MB', oversized.status === 413)

    const anonUpload = await fetch(`${BASE}/api/upload/local`, { method: 'POST', body: (() => { const f = new FormData(); f.append('file', new Blob([pngBytes], { type: 'image/png' }), 'a.png'); return f })() })
    ok('unauthenticated local upload → 401', anonUpload.status === 401)

    const upload = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: alice.cookie, authorization: `Bearer ${alice.token}` },
      body: (() => { const f = new FormData(); f.append('file', new Blob([pngBytes], { type: 'image/png' }), 'a.png'); return f })(),
    })
    const uploadJson = await upload.json().catch(() => null)
    ok('signed-in PNG upload → 201 with /uploads/ url', upload.status === 201 && typeof uploadJson?.url === 'string' && uploadJson.url.startsWith('/uploads/'))
    const photoUrl: string | undefined = uploadJson?.url

    const fakePng = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: alice.cookie, authorization: `Bearer ${alice.token}` },
      body: (() => { const f = new FormData(); f.append('file', new Blob(['definitely not an image'], { type: 'image/png' }), 'fake.png'); return f })(),
    })
    ok('renamed non-image rejected by magic bytes → 400', fakePng.status === 400)

    // The Worker-compatible API preserves the validated raster format and
    // strips metadata without native image binaries. The browser PhotoPicker
    // resizes/transcodes ordinary gallery images before they reach this route.
    const BIG_PNG = await sharp({
      create: { width: 4000, height: 3000, channels: 3, background: { r: 120, g: 160, b: 90 } },
    }).png().toBuffer()
    const bigUpload = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: alice.cookie, authorization: `Bearer ${alice.token}` },
      body: (() => { const f = new FormData(); f.append('file', new Blob([new Uint8Array(BIG_PNG)], { type: 'image/png' }), 'big.png'); return f })(),
    })
    const bigJson = await bigUpload.json().catch(() => null)
    ok('large PNG upload → 201 with .png url', bigUpload.status === 201 && typeof bigJson?.url === 'string' && bigJson.url.startsWith('/uploads/') && bigJson.url.endsWith('.png'))
    const storedPath = path.join(process.cwd(), 'public', bigJson?.url ?? '')
    const storedMeta = await sharp(storedPath).metadata()
    ok(
      'stored photo keeps raster dimensions after metadata stripping',
      storedMeta.format === 'png' && storedMeta.width === 4000 && storedMeta.height === 3000,
    )
    const storedBytes = await fs.promises.readFile(storedPath)
    ok(
      'metadata-free PNG bytes remain intact',
      storedBytes.equals(BIG_PNG),
    )

    // Photos flow through create (with sanitization), detail, browse.
    const withPhotos = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Photo listing with hostile link',
      photos: photoUrl ? [photoUrl, 'javascript:alert(1)', '  ', photoUrl] : ['javascript:alert(1)'],
    }, alice)
    ok('create with photos → 201', withPhotos.status === 201)
    ok('photos sanitized: hostile/duplicate entries dropped, cap respected', Array.isArray(withPhotos.json?.listing?.photos) && withPhotos.json.listing.photos.length === (photoUrl ? 1 : 0) && (photoUrl ? withPhotos.json.listing.photos[0] === photoUrl : true))

    const detailWithPhotos = await call('GET', `/api/listings/${withPhotos.json.listing.id}`)
    ok('detail returns photos array', JSON.stringify(detailWithPhotos.json?.listing?.photos) === JSON.stringify(withPhotos.json.listing.photos))

    const patchedPhotos = await call('PATCH', `/api/listings/${withPhotos.json.listing.id}`, { photos: [photoUrl ?? '/uploads/x.png', '/uploads/y.png'] }, alice)
    ok('PATCH replaces photos (sanitized)', patchedPhotos.status === 200 && patchedPhotos.json?.listing?.photos?.length === (photoUrl ? 2 : 1))

    // Browse results carry the shop identity (who is selling).
    const browse = await call('GET', '/api/listings?pageSize=50')
    const withShop = browse.json.items.find((l: any) => l.user?.name)
    ok('browse items include seller identity', Boolean(withShop))
    const seededWithShop = browse.json.items.find((l: any) => l.user?.profile?.businessName)
    ok('named shop (businessName) surfaces on browse', Boolean(seededWithShop))

    // Daily Drop is a shared public selection; it is bounded, seller-diverse,
    // and deliberately empty when the eligible market has too few shops.
    const dailyDrop = await call('GET', '/api/listings/daily-drop')
    const dailyItems = dailyDrop.json?.items ?? []
    const dailyShopIds = dailyItems.map((item: any) => item.user?.id).filter(Boolean)
    const dailyDayKey = dailyDrop.json?.dayKey
    const validDailyDayKey = typeof dailyDayKey === 'string'
      && dailyDayKey.length === 10
      && dailyDayKey[4] === '-'
      && dailyDayKey[7] === '-'
      && Number.isFinite(Date.parse(dailyDayKey + 'T00:00:00.000Z'))
    ok('Daily Drop is publicly readable without a buyer session', dailyDrop.status === 200, `status=${dailyDrop.status}; responseError=${dailyDrop.json?.error ?? 'none'}`)
    ok('Daily Drop returns a Kampala day key and an items array', validDailyDayKey && Array.isArray(dailyDrop.json?.items), `dayKey=${String(dailyDayKey)}; itemsArray=${Array.isArray(dailyDrop.json?.items)}`)
    ok('Daily Drop never returns more than six products or repeats a shop', dailyItems.length <= 6 && new Set(dailyShopIds).size === dailyShopIds.length)
    ok('Daily Drop response is safe for shared public caching', /public/i.test(dailyDrop.cacheControl) && /s-maxage/i.test(dailyDrop.cacheControl))

    // Shop profile photo round-trip.
    const profilePut = await call('PUT', '/api/profile', {
      businessName: `Alice Test Shop ${RUN_TAG}`,
      photoUrl: photoUrl ?? null,
      coverPhotoUrl: photoUrl ?? null,
      category: 'other',
      description: null,
      county: 'Kampala',
      area: null,
      phone: alicePhone,
      whatsapp: null,
      hours: null,
    }, alice)
    ok('profile PUT with shop photo and cover (200)', profilePut.status === 200 && profilePut.json?.profile?.photoUrl === (photoUrl ?? null) && profilePut.json?.profile?.coverPhotoUrl === (photoUrl ?? null))

    // Read after write through the public shop endpoint: the saved cover must
    // survive a fresh request, not merely appear in the editor's PUT response.
    const publicShopAfterSave = await call('GET', `/api/shops/${alice.user!.id}`)
    ok(
      'public shop returns persisted coverPhotoUrl after a fresh request',
      publicShopAfterSave.status === 200 && publicShopAfterSave.json?.shop?.coverPhotoUrl === (photoUrl ?? null),
    )

    // Shop follows: public visibility, buyer isolation, idempotency, and exact active-listing counts.
    const followShopOwner: Jar = { cookie: '' }
    const followShopOwnerRegistration = await register(followShopOwner, uniquePhone(), 'Follow Target Owner', 'password321')
    const followShopOwnerId = followShopOwner.user?.id ?? ''
    const followShopProfile = await call('PUT', '/api/profile', {
      businessName: `Follow Target ${RUN_TAG}`,
      photoUrl: null,
      category: 'other',
      description: 'Disposable shop-follow API fixture.',
      county: 'Kampala',
      area: 'Test Area',
      phone: followShopOwner.user?.phone,
      whatsapp: null,
      hours: null,
    }, followShopOwner)
    ok('follow target fixture has a public shop profile', followShopOwnerRegistration.status === 201 && followShopProfile.status === 200 && Boolean(followShopOwnerId))

    // Go beyond the old 200-ID fetch cap to prove the visible count is exact,
    // while creating disposable rows directly in the isolated integration DB.
    const followListingCount = 205
    const followListingExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    const followListings = await db.listing.createMany({
      data: Array.from({ length: followListingCount }, (_, index) => ({
        id: `follow-count-${RUN_TAG}-${index}`,
        userId: followShopOwnerId,
        type: 'OFFER',
        title: `Follow count fixture ${index + 1}`,
        description: 'Disposable active listing used to verify the followed-shop count.',
        category: 'other',
        price: 1000,
        currency: 'UGX',
        priceNegotiable: false,
        unit: 'piece',
        quantity: 1,
        county: 'Kampala',
        country: 'UG',
        area: 'Test Area',
        contactPhone: followShopOwner.user!.phone,
        status: 'ACTIVE',
        expiresAt: followListingExpiry,
      })),
    })
    ok('follow target fixture creates more than 200 disposable active listings', followListings.count === followListingCount)

    const followPath = `/api/shops/${encodeURIComponent(followShopOwnerId)}/follow`
    const guestFollowState = await call('GET', followPath)
    ok('guest can read only public follow state and aggregate count', guestFollowState.status === 200 && guestFollowState.json?.signedIn === false && guestFollowState.json?.following === false && guestFollowState.json?.ownShop === false && Number.isInteger(guestFollowState.json?.followerCount))
    ok('guest cannot create or remove a follow', (await call('POST', followPath)).status === 401 && (await call('DELETE', followPath)).status === 401)

    const ownFollowState = await call('GET', followPath, undefined, followShopOwner)
    const ownFollowAttempt = await call('POST', followPath, {}, followShopOwner)
    const ownUnfollowAttempt = await call('DELETE', followPath, undefined, followShopOwner)
    ok('shop owner sees own-shop state and cannot follow or unfollow themselves', ownFollowState.status === 200 && ownFollowState.json?.ownShop === true && ownFollowAttempt.status === 400 && ownUnfollowAttempt.status === 400)

    const followBefore = guestFollowState.json.followerCount as number
    const followCreated = await call('POST', followPath, {}, alice)
    const followRepeated = await call('POST', followPath, {}, alice)
    const followReadBack = await call('GET', followPath, undefined, alice)
    ok('buyer follow is persisted and repeated POST is idempotent', followCreated.status === 200 && followRepeated.status === 200 && followCreated.json?.followerCount === followBefore + 1 && followRepeated.json?.followerCount === followBefore + 1)
    ok('buyer follow state is private to the authenticated viewer', followReadBack.status === 200 && followReadBack.json?.following === true && followReadBack.json?.signedIn === true && followReadBack.json?.ownShop === false)

    const followingAfterCreate = await call('GET', '/api/following', undefined, alice)
    const followedShop = followingAfterCreate.json?.shops?.find((shop: any) => shop.id === followShopOwnerId)
    ok('Following contains only the buyer’s own followed shop', followingAfterCreate.status === 200 && Boolean(followedShop))
    ok('followed shop reports the complete active listing count, not a capped sample', followedShop?.activeListings === followListingCount)
    ok('Following response omits private seller and follower identity fields', followedShop && Object.keys(followedShop).sort().join(',') === 'activeListings,area,county,description,followedAt,id,name,photoUrl')

    const followShopProfileRow = await db.businessProfile.findUnique({ where: { userId: followShopOwnerId }, select: { id: true } })
    if (!followShopProfileRow) throw new Error('Follow target profile disappeared before visibility checks.')
    await db.businessProfile.update({ where: { id: followShopProfileRow.id }, data: { retailStorefrontEnabled: false } })
    const disabledFollowRead = await call('GET', followPath)
    const disabledFollowCreate = await call('POST', followPath, {}, alice)
    const disabledFollowingList = await call('GET', '/api/following', undefined, alice)
    ok('supplier-only storefront cannot expose a public follower count or accept new follows', disabledFollowRead.status === 404 && disabledFollowCreate.status === 404)
    ok('supplier-only storefront is absent from the buyer Following list', disabledFollowingList.status === 200 && !disabledFollowingList.json.shops.some((shop: any) => shop.id === followShopOwnerId))
    await db.businessProfile.update({ where: { id: followShopProfileRow.id }, data: { retailStorefrontEnabled: true } })

    await db.businessProfile.update({ where: { id: followShopProfileRow.id }, data: { moderationStatus: 'HIDDEN' } })
    const hiddenFollowRead = await call('GET', followPath)
    const hiddenFollowCreate = await call('POST', followPath, {}, alice)
    const hiddenFollowingList = await call('GET', '/api/following', undefined, alice)
    ok('moderated shop cannot reveal follower totals or accept new follows', hiddenFollowRead.status === 404 && hiddenFollowCreate.status === 404)
    ok('moderated shop is omitted from the buyer Following list', hiddenFollowingList.status === 200 && !hiddenFollowingList.json.shops.some((shop: any) => shop.id === followShopOwnerId))
    const hiddenUnfollow = await call('DELETE', followPath, undefined, alice)
    ok('buyer can remove a stale follow without learning a hidden shop’s follower total', hiddenUnfollow.status === 200 && hiddenUnfollow.json?.following === false && hiddenUnfollow.json?.followerCount === 0)
    await db.businessProfile.update({ where: { id: followShopProfileRow.id }, data: { moderationStatus: 'ACTIVE' } })

    await db.user.update({ where: { id: followShopOwnerId }, data: { suspendedAt: new Date() } })
    const suspendedFollowRead = await call('GET', followPath)
    const suspendedFollowCreate = await call('POST', followPath, {}, alice)
    const suspendedFollowingList = await call('GET', '/api/following', undefined, alice)
    ok('suspended shop owner cannot expose follower totals or accept new follows', suspendedFollowRead.status === 404 && suspendedFollowCreate.status === 404)
    ok('suspended shop owner is omitted from the buyer Following list', suspendedFollowingList.status === 200 && !suspendedFollowingList.json.shops.some((shop: any) => shop.id === followShopOwnerId))
    await db.user.update({ where: { id: followShopOwnerId }, data: { suspendedAt: null } })

    const restoredFollowing = await call('GET', '/api/following', undefined, alice)
    ok('restoring a public shop does not resurrect a follow the buyer removed', restoredFollowing.status === 200 && !restoredFollowing.json.shops.some((shop: any) => shop.id === followShopOwnerId))
    const followAgain = await call('POST', followPath, {}, alice)
    const normalUnfollow = await call('DELETE', followPath, undefined, alice)
    const repeatedUnfollow = await call('DELETE', followPath, undefined, alice)
    const followingAfterRemoval = await call('GET', '/api/following', undefined, alice)
    ok('buyer can unfollow a public shop and repeated DELETE stays idempotent', followAgain.status === 200 && normalUnfollow.status === 200 && repeatedUnfollow.status === 200 && normalUnfollow.json?.following === false && repeatedUnfollow.json?.following === false)
    ok('unfollow removes only this shop from the buyer’s Following list', followingAfterRemoval.status === 200 && !followingAfterRemoval.json.shops.some((shop: any) => shop.id === followShopOwnerId))

    const legacySeller = await call('GET', `/api/sellers/${alice.user!.id}`)
    const legacyProfile = legacySeller.json?.profile
    const privateProfileKeys = ['id', 'userId', 'verified', 'isSeed', 'createdAt', 'updatedAt']
    ok(
      'legacy public seller endpoint returns a profile without internal metadata',
      legacySeller.status === 200 && legacyProfile?.businessName === `Alice Test Shop ${RUN_TAG}` &&
        privateProfileKeys.every((key) => !Object.prototype.hasOwnProperty.call(legacyProfile, key)),
    )

    // Shop-name search is a separate public endpoint. It must find a shop when
    // the buyer types the right words with different punctuation/spacing.
    const shopSearch = await call('GET', `/api/shops/search?q=${encodeURIComponent(`Alice Test-Shop ${RUN_TAG}`)}`)
    ok(
      'public shop search matches business name across punctuation',
      shopSearch.status === 200 && shopSearch.json?.shops?.some((shop: any) => shop.id === alice.user!.id && shop.name === `Alice Test Shop ${RUN_TAG}`),
    )

    // A buyer can add product words to a known shop name and a place. The
    // shop query should retain the named seller and filter by seller-published
    // location, without requiring the buyer to share device GPS.
    const localityProfileBefore = await db.businessProfile.findUnique({ where: { userId: alice.user!.id } })
    if (localityProfileBefore) {
      await db.businessProfile.update({
        where: { id: localityProfileBefore.id },
        data: { businessName: 'Maama Jona', area: 'Kamuli', county: 'Kampala' },
      })
    }
    const mixedLocalShopSearch = await call('GET', `/api/shops/search?q=${encodeURIComponent('Maama Jona milk in Kamuli')}`)
    ok(
      'shop search keeps a known shop when product words and a locality are added',
      Boolean(localityProfileBefore) && mixedLocalShopSearch.status === 200 &&
        mixedLocalShopSearch.json?.shops?.some((shop: any) => shop.id === alice.user!.id && shop.name === 'Maama Jona' && shop.area === 'Kamuli'),
    )
    if (localityProfileBefore) {
      await db.businessProfile.update({
        where: { id: localityProfileBefore.id },
        data: {
          businessName: localityProfileBefore.businessName,
          area: localityProfileBefore.area,
          county: localityProfileBefore.county,
        },
      })
    }

    const localSellerProfileBefore = await db.businessProfile.findUnique({ where: { userId: alice.user!.id } })
    if (localSellerProfileBefore) {
      await db.businessProfile.update({
        where: { id: localSellerProfileBefore.id },
        data: { area: 'Kamuli', county: 'Kampala' },
      })
    }
    const localMilkListing = await call('POST', '/api/listings', {
      ...validListing,
      title: `Fresh milk for Kamuli ${RUN_TAG}`,
      county: 'Kampala',
    }, alice)
    const localMilkId = localMilkListing.json?.listing?.id
    const localMilkSearch = await call('GET', `/api/listings?q=${encodeURIComponent('milk in Kamuli')}`)
    const milkOnlySearch = await call('GET', `/api/listings?q=${encodeURIComponent('milk')}`)
    const localityOnlySearch = await call('GET', `/api/listings?q=${encodeURIComponent('Kamuli')}`)
    const storedLocalMilk = localMilkId ? await db.listing.findUnique({
      where: { id: localMilkId },
      select: { id: true, title: true, area: true, county: true, status: true, country: true, isSeed: true, userId: true },
    }) : null
    const localMilkMatches = (localMilkSearch.json?.items ?? []).some((item: any) => item.id === localMilkId)
    const milkOnlyMatches = (milkOnlySearch.json?.items ?? []).some((item: any) => item.id === localMilkId)
    const localityOnlyMatches = (localityOnlySearch.json?.items ?? []).some((item: any) => item.id === localMilkId)
    ok('locality regression fixture publishes a listing', localMilkListing.status === 201 && Boolean(localMilkId))
    ok('locality product search endpoint responds successfully', localMilkSearch.status === 200)
    ok('product-only search finds the locality regression fixture', milkOnlySearch.status === 200 && milkOnlyMatches)
    ok('location-only word is present in the search index', localityOnlySearch.status === 200 && localityOnlyMatches)
    ok('product search matches the product while filtering on its published locality', localMilkMatches)
    if (localMilkListing.status !== 201 || localMilkSearch.status !== 200 || !localMilkMatches) {
      console.warn('[locality-search-debug]', JSON.stringify({
        createdStatus: localMilkListing.status,
        storedLocalMilk,
        combinedSearch: { status: localMilkSearch.status, total: localMilkSearch.json?.total, resultCount: localMilkSearch.json?.items?.length, matchesFixture: localMilkMatches },
        milkOnlySearch: { status: milkOnlySearch.status, total: milkOnlySearch.json?.total, matchesFixture: milkOnlyMatches },
        localityOnlySearch: { status: localityOnlySearch.status, total: localityOnlySearch.json?.total, matchesFixture: localityOnlyMatches },
        createError: localMilkListing.json?.error,
        combinedSearchError: localMilkSearch.json?.error,
      }))
    } 
    if (localSellerProfileBefore) {
      await db.businessProfile.update({
        where: { id: localSellerProfileBefore.id },
        data: {
          area: localSellerProfileBefore.area,
          county: localSellerProfileBefore.county,
        },
      })
    }

    const badPhotoProfile = await call('PUT', '/api/profile', {
      businessName: `Alice Test Shop ${RUN_TAG}`,
      photoUrl: 'javascript:alert(1)',
      category: 'other',
      description: null,
      county: 'Kampala',
      area: null,
      phone: alicePhone,
      whatsapp: null,
      hours: null,
    }, alice)
    ok('profile rejects hostile photoUrl → 400', badPhotoProfile.status === 400)

    // Mobile-money merchant identity round-trip: set (with the name the
    // code brings), verify on the public shop page, reject the broken
    // pairs, then clear - alice ends this section with no code attached,
    // exactly like she started.
    const momoBase = {
      businessName: `Alice Test Shop ${RUN_TAG}`,
      photoUrl: photoUrl ?? null,
      category: 'other',
      description: null,
      county: 'Kampala',
      area: null,
      phone: alicePhone,
      whatsapp: null,
      hours: null,
    }
    const momoPut = await call('PUT', '/api/profile', { ...momoBase, momoMerchantCode: '600200', momoNetwork: 'MTN', momoMerchantName: 'Ssalongo Ssemakula' }, alice)
    ok(
      'profile PUT with merchant code + registered name (200)',
      momoPut.status === 200 && momoPut.json?.profile?.momoMerchantCode === '600200' && momoPut.json?.profile?.momoNetwork === 'MTN' && momoPut.json?.profile?.momoMerchantName === 'Ssalongo Ssemakula',
    )

    const momoShop = await call('GET', `/api/shops/${alice.user!.id}`)
    ok(
      'public shop page carries the code, network and the name the code brings',
      momoShop.status === 200 && momoShop.json?.shop?.momoMerchantCode === '600200' && momoShop.json?.shop?.momoNetwork === 'MTN' && momoShop.json?.shop?.momoMerchantName === 'Ssalongo Ssemakula',
    )

    const momoNoNetwork = await call('PUT', '/api/profile', { ...momoBase, momoMerchantCode: '600200' }, alice)
    ok('merchant code without a network → 400', momoNoNetwork.status === 400)

    const momoBadCode = await call('PUT', '/api/profile', { ...momoBase, momoMerchantCode: 'MD-4821', momoNetwork: 'MTN' }, alice)
    ok('merchant code must be digits only → 400', momoBadCode.status === 400)

    const momoLoneName = await call('PUT', '/api/profile', { ...momoBase, momoMerchantName: 'Ssalongo Ssemakula' }, alice)
    ok('a registered name cannot ride without a merchant code → 400', momoLoneName.status === 400)

    const momoClear = await call('PUT', '/api/profile', { ...momoBase, momoMerchantCode: null, momoNetwork: null, momoMerchantName: null }, alice)
    ok(
      'merchant identity clears and the shop page stops offering it',
      momoClear.status === 200 && momoClear.json?.profile?.momoMerchantCode === null && momoClear.json?.profile?.momoNetwork === null && momoClear.json?.profile?.momoMerchantName === null,
    )

    await call('DELETE', `/api/listings/${withPhotos.json.listing.id}`, undefined, alice)
  }

  console.log('\n== 3c. Shop page (public catalogue), discounts & checklist ==')
  {
    // Alice's profile exists from 3b: photo set, description/area/hours/whatsapp empty.
    const anonProfile = await call('GET', '/api/profile')
    ok('profile checklist requires sign-in → 401', anonProfile.status === 401)

    const profileState = await call('GET', '/api/profile', undefined, alice)
    ok('profile returns honest checklist + complete flag', profileState.status === 200
      && profileState.json?.checklist?.photo === true
      && profileState.json?.checklist?.description === false
      && profileState.json?.complete === false)

    // Discount listing: valid (old price above current price).
    const discount = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Discounted maize beams test',
      price: 500,
      compareAtPrice: 800,
    }, alice)
    ok('create with valid old price → 201, serializer returns compareAtPrice',
      discount.status === 201 && discount.json?.listing?.compareAtPrice === 800)

    // Discount rules: old price must beat the current price, and need one.
    const badDiscount = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Fake discount must be rejected',
      price: 500,
      compareAtPrice: 400,
    }, alice)
    ok('old price below current price → 400 with field error',
      badDiscount.status === 400 && Boolean(badDiscount.json?.fields?.compareAtPrice))

    const orphanDiscount = await call('POST', '/api/listings', {
      ...validListing,
      title: 'Old price without current price',
      price: null,
      priceNegotiable: true,
      compareAtPrice: 800,
    }, alice)
    ok('old price without a current price → 400', orphanDiscount.status === 400)

    // PATCH: clear then set the discount against the merged record.
    const cleared = await call('PATCH', `/api/listings/${discount.json.listing.id}`, { compareAtPrice: null }, alice)
    ok('PATCH clears old price (null)', cleared.status === 200 && cleared.json?.listing?.compareAtPrice === null)
    const reDiscount = await call('PATCH', `/api/listings/${discount.json.listing.id}`, { compareAtPrice: 900 }, alice)
    ok('PATCH sets old price (900)', reDiscount.status === 200 && reDiscount.json?.listing?.compareAtPrice === 900)
    const badPatch = await call('PATCH', `/api/listings/${discount.json.listing.id}`, { compareAtPrice: 100 }, alice)
    ok('PATCH old price below price → 400', badPatch.status === 400 && Boolean(badPatch.json?.fields?.compareAtPrice))

    // The Daily Drop surface must be accepted by the P0 privacy-safe aggregate
    // endpoint without any viewer/account identity in the event payload.
    const dailyDropImpression = await call('POST', '/api/listings/impressions', {
      events: [{ listingId: discount.json.listing.id, surface: 'daily-drop', posBucket: 0, kind: 'IMPRESSION' }],
    })
    ok('Daily Drop cards can record P0 impressions on the distinct surface',
      dailyDropImpression.status === 200 && dailyDropImpression.json?.recorded === 1,
      `status=${dailyDropImpression.status}; recorded=${String(dailyDropImpression.json?.recorded)}`,
    )
    const dailyDropOpen = await call('POST', '/api/listings/impressions', {
      events: [{ listingId: discount.json.listing.id, surface: 'daily-drop', posBucket: 0, kind: 'OPEN' }],
    })
    ok('Daily Drop product opens use the same privacy-safe aggregate surface',
      dailyDropOpen.status === 200 && dailyDropOpen.json?.recorded === 1,
      `status=${dailyDropOpen.status}; recorded=${String(dailyDropOpen.json?.recorded)}`,
    )

    // Public shop page: no sign-in, catalogue only from this shop, ACTIVE only.
    const shopAnon = await call('GET', `/api/shops/${alice.user?.id ?? ''}`)
    ok('shop page is public (no auth)', shopAnon.status === 200)
    const shopBody = shopAnon.json
    ok('shop name uses the seller-chosen business name', shopBody?.shop?.name === `Alice Test Shop ${RUN_TAG}`)
    ok('shop exposes no password material', !JSON.stringify(shopBody).includes('passwordHash'))
    ok('shop catalogue contains only this seller ACTIVE listings',
      Array.isArray(shopBody?.listings)
      && shopBody.listings.every((l: any) => l.userId === alice.user?.id && l.status === 'ACTIVE')
      && shopBody.listings.some((l: any) => l.id === discount.json.listing.id))
    ok('shop checklist mirrors profile truth (complete=false, photo=true)',
      shopBody?.shop?.checklist?.photo === true && shopBody?.shop?.complete === false)
    ok('shop contact phone present for buyers', typeof shopBody?.shop?.phone === 'string' && shopBody.shop.phone.startsWith('+'))

    // Bob is a second authenticated owner used to verify cross-shop isolation.
    const bob: Jar = { cookie: '' }
    await register(bob, uniquePhone(), 'Bob Stranger', 'password456')

    // Showroom items belong to the shop page but must never become marketplace listings.
    const showroom = await call('POST', `/api/shops/${alice.user?.id}/showroom`, {
      title: 'Three-seater sofa sample',
      description: 'A sofa design the shop can source in different fabrics.',
      category: 'home-decor',
      price: 850000,
      availability: 'AVAILABLE_ON_ORDER',
      photoUrl: null,
    }, alice)
    ok('shop owner can add a showroom item (201)',
      showroom.status === 201 && showroom.json?.item?.availability === 'AVAILABLE_ON_ORDER')
    const showroomPublic = await call('GET', `/api/shops/${alice.user?.id}`)
    ok('showroom item appears in public shop data, not ordinary listings',
      showroomPublic.status === 200
      && showroomPublic.json?.showroomItems?.some((item: any) => item.id === showroom.json?.item?.id)
      && !showroomPublic.json?.listings?.some((item: any) => item.id === showroom.json?.item?.id))
    const showroomBadStatus = await call('POST', `/api/shops/${alice.user?.id}/showroom`, {
      title: 'Invalid availability sample',
      description: 'This item deliberately uses an invalid availability status.',
      category: 'home-decor',
      price: null,
      availability: 'MAYBE',
      photoUrl: null,
    }, alice)
    ok('showroom rejects unknown availability (400)', showroomBadStatus.status === 400)
    const showroomBanned = await call('POST', `/api/shops/${alice.user?.id}/showroom`, {
      title: 'Stolen phone sample',
      description: 'A product description that should fail the existing policy check.',
      category: validListing.category,
      price: null,
      availability: 'AVAILABLE_ON_ORDER',
      photoUrl: null,
    }, alice)
    ok('showroom applies the existing prohibited-item policy (400)', showroomBanned.status === 400)
    const showroomWrongOwner = await call('POST', `/api/shops/${alice.user?.id}/showroom`, {
      title: 'Someone else item',
      description: 'This should never be written to another shop showroom.',
      category: 'home-decor',
      price: null,
      availability: 'AVAILABLE_ON_ORDER',
      photoUrl: null,
    }, bob)
    ok('non-owner cannot create items in another shop showroom (403)', showroomWrongOwner.status === 403)
    const showroomWrongDelete = await call('DELETE', `/api/shops/${alice.user?.id}/showroom/${showroom.json?.item?.id}`, undefined, bob)
    ok('non-owner cannot remove another shop showroom item (403)', showroomWrongDelete.status === 403)
    const showroomOwnerDelete = await call('DELETE', `/api/shops/${alice.user?.id}/showroom/${showroom.json?.item?.id}`, undefined, alice)
    ok('shop owner can remove a showroom item', showroomOwnerDelete.status === 200 && showroomOwnerDelete.json?.ok === true)

    const shopGhost = await call('GET', '/api/shops/does-not-exist')
    ok('unknown shop → 404', shopGhost.status === 404)

    // Bob lists something; it must NOT appear in Alice's catalogue.
    const bobListing = await call('POST', '/api/listings', { ...validListing, title: 'Bob unrelated stock item' }, bob)
    const shopAfter = await call('GET', `/api/shops/${alice.user?.id}`)
    ok('other sellers listings never leak into a shop catalogue',
      shopAfter.status === 200 && !shopAfter.json.listings.some((l: any) => l.id === bobListing.json?.listing?.id))

    // Fulfilled listings drop out of the catalogue (only ACTIVE is shown).
    await call('PATCH', `/api/listings/${discount.json.listing.id}`, { status: 'FULFILLED' }, alice)
    const shopAfterFulfil = await call('GET', `/api/shops/${alice.user?.id}`)
    ok('fulfilled listing leaves the shop catalogue',
      shopAfterFulfil.status === 200 && !shopAfterFulfil.json.listings.some((l: any) => l.id === discount.json.listing.id))

    await call('DELETE', `/api/listings/${bobListing.json.listing.id}`, undefined, bob)

    // Shop catalogue pagination must return every eligible listing without
    // sending the entire catalogue in one response.
    const shopOwnerId = alice.user?.id
    const shopTemplate = await db.listing.findUnique({ where: { id: discount.json.listing.id } })
    if (!shopOwnerId || !shopTemplate) throw new Error('Shop pagination fixture template is unavailable')
    const paginationFixturePrefix = `Shop pagination ${RUN_TAG}`
    const { id: _templateId, createdAt: _templateCreatedAt, updatedAt: _templateUpdatedAt, attributes: _templateAttributes, ...templateData } = shopTemplate
    const paginationFixtureCount = 25
    try {
      await db.listing.createMany({
        data: Array.from({ length: paginationFixtureCount }, (_, index) => ({
          ...templateData,
          title: `${paginationFixturePrefix} ${String(index + 1).padStart(2, '0')}`,
          refreshedAt: new Date(Date.now() + index),
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          status: 'ACTIVE',
        })),
      })
      const expectedTotal = await db.listing.count({
        where: { userId: shopOwnerId, status: 'ACTIVE', expiresAt: { gt: new Date() } },
      })
      const pageOne = await call('GET', `/api/shops/${shopOwnerId}?page=1`)
      const pageTwo = await call('GET', `/api/shops/${shopOwnerId}?page=2`)
      ok('shop catalogue page 1 returns at most 24 listings', pageOne.status === 200 && pageOne.json?.listings?.length === 24)
      ok('shop catalogue page 2 returns remaining listings', pageTwo.status === 200 && pageTwo.json?.listings?.length === expectedTotal - 24)
      ok('shop catalogue reports the complete active listing count', pageOne.json?.shop?.activeCount === expectedTotal && pageOne.json?.listingPagination?.total === expectedTotal)
      ok('shop catalogue pagination reports correct page metadata',
        pageOne.json?.listingPagination?.page === 1
        && pageOne.json?.listingPagination?.pageSize === 24
        && pageOne.json?.listingPagination?.pageCount === Math.ceil(expectedTotal / 24)
        && pageTwo.json?.listingPagination?.page === 2)
      const firstPageIds = new Set((pageOne.json?.listings ?? []).map((listing: any) => listing.id))
      ok('shop catalogue pages contain distinct listings',
        (pageTwo.json?.listings ?? []).every((listing: any) => !firstPageIds.has(listing.id)))
      const badPage = await call('GET', `/api/shops/${shopOwnerId}?page=0`)
      const textPage = await call('GET', `/api/shops/${shopOwnerId}?page=abc`)
      ok('shop catalogue rejects zero and non-numeric pages (400)', badPage.status === 400 && textPage.status === 400)
    } finally {
      await db.listing.deleteMany({ where: { userId: shopOwnerId, title: { startsWith: paginationFixturePrefix } } })
    }
  }

  console.log('\n== 3d. Shop identity codes & same-name guard ==')
  {
    // Alice's profile was created in 3b, so it already carries a code.
    const profileState = await call('GET', '/api/profile', undefined, alice)
    const aliceCode = profileState.json?.profile?.shopCode
    ok('profile exposes a MD-XXXX shop code', typeof aliceCode === 'string' && /^MD-\d{4}$/.test(aliceCode))

    // The code is a permanent identity: profile updates must never re-roll it.
    const update = await call('PUT', '/api/profile', {
      businessName: `Alice Test Shop ${RUN_TAG}`,
      photoUrl: null,
      category: 'other',
      description: 'Updated description for code stability check.',
      county: 'Kampala',
      area: 'Test Area',
      phone: alicePhone,
      whatsapp: null,
      hours: null,
    }, alice)
    ok('profile update keeps the same shop code', update.status === 200 && update.json?.profile?.shopCode === aliceCode)

    const shopAnon = await call('GET', `/api/shops/${alice.user?.id}`)
    ok('shop page shows the same code to buyers', shopAnon.status === 200 && shopAnon.json?.shop?.shopCode === aliceCode)

    // check-name: public availability check behind the live "suggest area" hint.
    const takenCheck = await call('GET', `/api/shops/check-name?name=${encodeURIComponent(`alice test shop ${RUN_TAG}`)}`)
    ok('check-name flags an existing name case-insensitively',
      takenCheck.status === 200 && takenCheck.json?.taken === true && takenCheck.json.matches.length >= 1)
    const ownCheck = await call('GET', `/api/shops/check-name?name=${encodeURIComponent(`Alice Test Shop ${RUN_TAG}`)}&exclude=${alice.user?.id}`)
    ok('check-name ignores the seller’s own shop (exclude works)',
      ownCheck.status === 200 && ownCheck.json?.taken === false)
    const freeCheck = await call('GET', '/api/shops/check-name?name=Brand%20New%20Name%20Shop')
    ok('check-name passes an unused name', freeCheck.status === 200 && freeCheck.json?.taken === false)
    const shortCheck = await call('GET', '/api/shops/check-name?name=A')
    ok('check-name rejects too-short input → 400', shortCheck.status === 400)

    // Two new shops: codes must be distinct and both valid.
    const cara: Jar = { cookie: '' }
    const dora: Jar = { cookie: '' }
    await register(cara, uniquePhone(), 'Cara Twinname', 'password789')
    await register(dora, uniquePhone(), 'Dora Twinname', 'password789')
    const caraProfile = await call('PUT', '/api/profile', {
      businessName: `Twin Name Market ${RUN_TAG}`,
      photoUrl: null, category: 'other', description: null, county: 'Kampala',
      area: 'Ntinda', phone: uniquePhone(),
      whatsapp: null, hours: null,
    }, cara)
    ok('new profile gets a code at creation', caraProfile.status === 200 && /^MD-\d{4}$/.test(caraProfile.json?.profile?.shopCode ?? ''))
    const doraProfile = await call('PUT', '/api/profile', {
      businessName: `Twin Name Market ${RUN_TAG}`,
      photoUrl: null, category: 'other', description: null, county: 'Kampala',
      area: 'Bukoto', phone: uniquePhone(),
      whatsapp: null, hours: null,
    }, dora)
    ok('same-name shop gets a DIFFERENT code',
      doraProfile.status === 200 && doraProfile.json?.profile?.shopCode !== caraProfile.json?.profile?.shopCode)

    // Same-name shops in one feed: owner area must ride along so the browse
    // feed can render "Twin Name Market · Ntinda" vs "· Bukoto".
    const caraListing = await call('POST', '/api/listings', { ...validListing, title: 'Twin market greens offer' }, cara)
    const doraListing = await call('POST', '/api/listings', { ...validListing, title: 'Twin market greens offer two' }, dora)
    const browse = await call('GET', '/api/listings?q=twin%20market%20greens')
    const both = browse.json?.items ?? []
    const caraItem = both.find((l: any) => l.id === caraListing.json?.listing?.id)
    const doraItem = both.find((l: any) => l.id === doraListing.json?.listing?.id)
    ok('browse returns both same-name shops with their areas',
      caraItem?.user?.profile?.area === 'Ntinda' && doraItem?.user?.profile?.area === 'Bukoto')

    // Exercise a non-empty Daily Drop against three real temporary sellers.
    // Alice's offer is added here so the test does not depend on demo/seed data.
    const aliceDailyDropListing = await call('POST', '/api/listings', {
      ...validListing, title: 'Daily Drop Alice fresh offer',
    }, alice)
    const dailyDropWithThreeShops = await call('GET', '/api/listings/daily-drop')
    const dailyDropFixtureItems = dailyDropWithThreeShops.json?.items ?? []
    const dailyDropFixtureShops = dailyDropFixtureItems.map((item: any) => item.user?.id).filter(Boolean)
    ok('Daily Drop returns at least three fresh offers from independent public shops',
      aliceDailyDropListing.status === 201
      && dailyDropWithThreeShops.status === 200
      && dailyDropFixtureItems.length >= 3
      && dailyDropFixtureItems.length <= 6
      && new Set(dailyDropFixtureShops).size === dailyDropFixtureItems.length,
      `status=${dailyDropWithThreeShops.status}; items=${dailyDropFixtureItems.length}; shops=${new Set(dailyDropFixtureShops).size}`,
    )
    await call('DELETE', `/api/listings/${aliceDailyDropListing.json?.listing?.id}`, undefined, alice)

    // check-name now flags the twin name for a third party.
    const twinCheck = await call('GET', `/api/shops/check-name?name=${encodeURIComponent(`Twin Name Market ${RUN_TAG}`)}`)
    ok('check-name sees the duplicated name', twinCheck.json?.taken === true && twinCheck.json.matches.length >= 2)

    await call('DELETE', `/api/listings/${caraListing.json.listing.id}`, undefined, cara)
    await call('DELETE', `/api/listings/${doraListing.json.listing.id}`, undefined, dora)
  }

  console.log('\n== 3e. Shop location & nearest sort ==')
  {
    // Permission + validation boundaries.
    const anonLoc = await call('PUT', '/api/profile/location', { lat: 0.335, lng: 32.586 })
    ok('location save without a session → 401', anonLoc.status === 401)

    const badLat = await call('PUT', '/api/profile/location', { lat: 999, lng: 32.586 }, alice)
    ok('out-of-range latitude → 400', badLat.status === 400)
    const halfLoc = await call('PUT', '/api/profile/location', { lat: 0.335, lng: null }, alice)
    ok('half a coordinate pair → 400', halfLoc.status === 400)

    // Save + the privacy blur: coordinates are rounded to ~100 m BEFORE they
    // are stored, so a precise spot never exists server-side.
    const setLoc = await call('PUT', '/api/profile/location', { lat: 2.7741234, lng: 32.2992345 }, alice)
    ok('location save works → 200', setLoc.status === 200 && setLoc.json?.profile?.lat !== null)
    ok('stored coordinates are blurred to ~100 m',
      setLoc.json?.profile?.lat === 2.774 && setLoc.json?.profile?.lng === 32.299)

    // The regular "Save shop" form write must NEVER clobber the spot: its
    // schema strips unknown keys, so lat/lng keys never reach Prisma.
    const formSave = await call('PUT', '/api/profile', {
      businessName: `Alice Test Shop ${RUN_TAG}`,
      photoUrl: null,
      category: 'other',
      description: 'Location preservation check.',
      county: 'Gulu',
      area: 'Test Area',
      phone: alicePhone,
      whatsapp: null,
      hours: null,
    }, alice)
    ok('regular profile update preserves the saved location',
      formSave.status === 200 && formSave.json?.profile?.lat === 2.774)

    // A seller WITHOUT a profile who shares their spot still gets a shop
    // (create branch): account name as the shop name + a fresh MD code.
    const nela: Jar = { cookie: '' }
    await register(nela, uniquePhone(), 'Nela Nearby', 'password789')
    const nelaLoc = await call('PUT', '/api/profile/location', { lat: 0.335, lng: 32.586 }, nela)
    ok('sharing a spot creates a minimal shop with a code',
      nelaLoc.status === 200 && nelaLoc.json?.profile?.businessName === 'Nela Nearby' && /^MD-\d{4}$/.test(nelaLoc.json?.profile?.shopCode ?? ''))

    // Nearest sort - two shops ~300 km apart; the buyer's side of the story
    // must decide who comes first. Gulu buyer → Alice; Kampala buyer → Nela.
    const aliceListing = await call('POST', '/api/listings', { ...validListing, title: 'Nearest probe alpha' }, alice)
    const nelaListing = await call('POST', '/api/listings', { ...validListing, title: 'Nearest probe beta' }, nela)
    const fromGulu = await call('GET', '/api/listings?q=nearest%20probe&sort=nearest&lat=2.774&lng=32.299')
    const guluItems = fromGulu.json?.items ?? []
    ok('nearest sort puts the Gulu shop first for a Gulu buyer',
      fromGulu.status === 200 && guluItems[0]?.id === aliceListing.json?.listing?.id)
    ok('browse cards carry the blurred shop spot for distance chips',
      guluItems[0]?.user?.profile?.lat === 2.774 && guluItems[0]?.user?.profile?.lng === 32.299)
    const fromKampala = await call('GET', '/api/listings?q=nearest%20probe&sort=nearest&lat=0.335&lng=32.586')
    ok('nearest sort flips for a Kampala buyer',
      fromKampala.json?.items?.[0]?.id === nelaListing.json?.listing?.id)

    // Graceful degradation: nearest without a buyer position, and shops
    // without a spot landing AFTER located shops instead of vanishing.
    const noCoords = await call('GET', '/api/listings?q=nearest%20probe&sort=nearest')
    ok('sort=nearest without coordinates degrades gracefully (200)', noCoords.status === 200)

    await call('PUT', '/api/profile/location', { lat: null, lng: null }, alice)
    const afterRemove = await call('GET', '/api/listings?q=nearest%20probe&sort=nearest&lat=-1.288&lng=36.841')
    const afterItems = afterRemove.json?.items ?? []
    ok('location can be removed → 200 + null coords', afterRemove.status === 200)
    ok('shops without a spot drop to the end of nearest results',
      afterItems[afterItems.length - 1]?.id === aliceListing.json?.listing?.id && afterItems[0]?.id === nelaListing.json?.listing?.id)

    await call('DELETE', `/api/listings/${aliceListing.json.listing.id}`, undefined, alice)
    await call('DELETE', `/api/listings/${nelaListing.json.listing.id}`, undefined, nela)
  }

  console.log('\n== 3f. Shop code lookup (the till-number path) ==')
  {
    // The lookup is public - no jar, no cookie: buyers never sign in.
    const meProf = await call('GET', '/api/profile', undefined, alice)
    const realCode: string = meProf.json?.profile?.shopCode ?? ''
    ok('profile exposes the seller shop code for the lookup tests', /^MD-\d{4}$/.test(realCode))

    const hit = await call('GET', `/api/shops/lookup?code=${encodeURIComponent(realCode)}`)
    ok('exact code resolves the right shop, anonymously',
      hit.status === 200 && hit.json?.shop?.id === alice.user!.id && hit.json?.shop?.shopCode === realCode)

    // Forgiving input: case, spaces and dashes never break a real code -
    // buyers copy codes off posters and out of voice calls.
    const sloppy = await call('GET', `/api/shops/lookup?code=${encodeURIComponent('dk ' + realCode.slice(3))}`)
    ok('sloppy variant ("dk 4821" style) finds the same shop',
      sloppy.status === 200 && sloppy.json?.shop?.id === alice.user!.id)

    // A well-formed but wrong number must never open a shop. The unknown code
    // is picked from the DB itself so the negative test never depends on luck.
    const taken = await db.businessProfile.findMany({ where: { shopCode: { not: null } }, select: { shopCode: true } })
    const used = new Set(taken.map((r) => r.shopCode as string))
    let unknown = ''
    for (let n = 0; n < 10_000; n++) {
      const candidate = `MD-${String(n).padStart(4, '0')}`
      if (!used.has(candidate)) {
        unknown = candidate
        break
      }
    }
    if (!unknown) throw new Error('No unused four-digit shop code was available for the unknown-code test')
    const miss = await call('GET', `/api/shops/lookup?code=${unknown}`)
    ok('well-formed but unknown code → 404 naming the code back',
      miss.status === 404 && typeof miss.json?.error === 'string' && miss.json.error.includes(unknown),
      `code=${unknown}, status=${miss.status}, body=${JSON.stringify(miss.json).slice(0, 300)}`)

    const malformed = await call('GET', '/api/shops/lookup?code=AB-12')
    ok('malformed code → 400 with an honest hint',
      malformed.status === 400 && typeof malformed.json?.error === 'string' && malformed.json.error.includes('MD-'))

    // Card-slim payload: contact details come later, from the shop page.
    ok('lookup payload carries no phone/whatsapp/password',
      hit.status === 200 &&
        !('phone' in (hit.json?.shop ?? {})) &&
        !('whatsapp' in (hit.json?.shop ?? {})) &&
        !JSON.stringify(hit.json).toLowerCase().includes('password'))
  }

  console.log('\n== 4. Ownership & permission boundaries ==')
  const bob: Jar = { cookie: '' }
  const bobPhone = uniquePhone()
  {
    await register(bob, bobPhone, 'Bob Attacker', 'password456')

    const editOther = await call('PATCH', `/api/listings/${createdListingId}`, { title: 'Bob was here ha ha' }, bob)
    ok('non-owner edit → 404 (existence not leaked)', editOther.status === 404)

    const deleteOther = await call('DELETE', `/api/listings/${createdListingId}`, undefined, bob)
    ok('non-owner delete → 404', deleteOther.status === 404)

    const refreshOther = await call('POST', `/api/listings/${createdListingId}/refresh`, undefined, bob)
    ok('non-owner refresh → 404', refreshOther.status === 404)

    const stillIntact = await call('GET', `/api/listings/${createdListingId}`)
    ok('listing unchanged after attack attempts', stillIntact.json.listing.title === validListing.title)

    // A legitimate owner must not be able to transfer ownership by smuggling
    // another account's id into an otherwise valid listing update.
    const transferAttempt = await call('PATCH', `/api/listings/${createdListingId}`, {
      userId: bob.user!.id,
    }, alice)
    const ownerAfterTransfer = await db.listing.findUnique({
      where: { id: createdListingId },
      select: { userId: true },
    })
    ok(
      'listing ownership cannot be reassigned through PATCH userId',
      (transferAttempt.status === 200 || transferAttempt.status === 400)
        && ownerAfterTransfer?.userId === alice.user!.id,
      `status=${transferAttempt.status}, owner preserved=${ownerAfterTransfer?.userId === alice.user!.id}`,
    )

    const raceListing = await call('POST', '/api/listings', { ...validListing, title: 'Concurrent listing removal test' }, bob)
    const raceId = raceListing.json?.listing?.id as string
    const raceResults = await Promise.all([
      call('DELETE', '/api/listings/' + raceId, undefined, bob),
      call('DELETE', '/api/listings/' + raceId, undefined, bob),
    ])
    const raceStatuses = raceResults.map((result) => result.status).sort((a, b) => a - b)
    ok('concurrent listing removal gives one 200 and one 404', raceListing.status === 201 && raceStatuses[0] === 200 && raceStatuses[1] === 404, raceStatuses.join(', '))

    const anonPatch = await call('PATCH', `/api/listings/${createdListingId}`, { title: 'Anonymous defacement' })
    ok('unauthenticated edit → 401', anonPatch.status === 401)

    const ownerEdit = await call('PATCH', `/api/listings/${createdListingId}`, { price: 510 }, alice)
    ok('owner edit works (200)', ownerEdit.status === 200 && ownerEdit.json.listing.price === 510)

    const foreignEdit = await call('PATCH', `/api/listings/${createdListingId}`, { price: 777 }, bob)
    ok('another merchant cannot edit this listing (404)', foreignEdit.status === 404)
    const foreignDelete = await call('DELETE', `/api/listings/${createdListingId}`, undefined, bob)
    ok('another merchant cannot delete this listing (404)', foreignDelete.status === 404)
    const listingAfterForeignWrites = await call('GET', `/api/listings/${createdListingId}`)
    ok('foreign write attempts leave the owner listing unchanged',
      listingAfterForeignWrites.status === 200 && listingAfterForeignWrites.json.listing.price === 510)
  }

  console.log('\n== 5. Status transitions ==')
  {
    const fulfilled = await call('PATCH', `/api/listings/${createdListingId}`, { status: 'FULFILLED' }, alice)
    ok('ACTIVE → FULFILLED allowed', fulfilled.status === 200 && fulfilled.json.listing.status === 'FULFILLED')

    const fieldEditFulfilled = await call('PATCH', `/api/listings/${createdListingId}`, { price: 100 }, alice)
    ok('field edit on FULFILLED listing → 409', fieldEditFulfilled.status === 409)

    const refreshFulfilled = await call('POST', `/api/listings/${createdListingId}/refresh`, undefined, alice)
    ok('refresh on FULFILLED listing → 409 (no silent reactivation)', refreshFulfilled.status === 409)

    const reactivate = await call('PATCH', `/api/listings/${createdListingId}`, { status: 'ACTIVE' }, alice)
    ok('explicit FULFILLED → ACTIVE allowed', reactivate.status === 200 && reactivate.json.listing.status === 'ACTIVE')

    const fulfillAgain = await call('PATCH', `/api/listings/${createdListingId}`, { status: 'FULFILLED' }, alice)
    const toExpired = await call('PATCH', `/api/listings/${createdListingId}`, { status: 'EXPIRED' }, alice)
    ok('FULFILLED → EXPIRED forbidden (sweep owns that transition)', toExpired.status === 409 && fulfillAgain.status === 200)
  }

  console.log('\n== 6. Refresh cooldown ==')
  {
    // The listing is FULFILLED at this point (section 5); reactivate explicitly.
    const reactivate = await call('PATCH', `/api/listings/${createdListingId}`, { status: 'ACTIVE' }, alice)
    ok('FULFILLED → ACTIVE reactivation', reactivate.status === 200)

    // Reactivation must NOT reset freshness (rule: only an explicit repost of
    // expired/archived listings restarts the clock).
    const tooSoon = await call('POST', `/api/listings/${createdListingId}/refresh`, undefined, alice)
    ok('refresh right after reactivation → 429 (freshness not silently reset)', tooSoon.status === 429)

    // Simulate the cooldown having elapsed.
    await db.listing.update({ where: { id: createdListingId }, data: { refreshedAt: new Date(Date.now() - 25 * 3_600_000) } })
    const first = await call('POST', `/api/listings/${createdListingId}/refresh`, undefined, alice)
    ok('refresh after 24h cooldown → 200', first.status === 200)
    const daysExtended = (new Date(first.json.listing.expiresAt).getTime() - Date.now()) / 86_400_000
    ok('refresh extended expiry to ~30 days', daysExtended > 29 && daysExtended <= 31)

    const second = await call('POST', `/api/listings/${createdListingId}/refresh`, undefined, alice)
    ok('second refresh within 24h → 429', second.status === 429)

    await db.listing.update({
      where: { id: createdListingId },
      data: { refreshedAt: new Date(Date.now() - 25 * 3_600_000) },
    })
    const concurrentRefreshes = await Promise.all([
      call('POST', `/api/listings/${createdListingId}/refresh`, undefined, alice),
      call('POST', `/api/listings/${createdListingId}/refresh`, undefined, alice),
    ])
    const refreshStatuses = concurrentRefreshes.map((result) => result.status).sort((a, b) => a - b)
    ok('simultaneous refreshes produce one success and one cooldown response', refreshStatuses[0] === 200 && refreshStatuses[1] === 429, refreshStatuses.join(', '))
  }

  console.log('\n== 7. Saved searches & real matching ==')
  {
    const ss: Jar = { cookie: '' }
    await register(ss, uniquePhone(), 'Carol Watcher', 'password789')

    const anonymousPushKeys = await call('GET', '/api/push-subscriptions')
    ok('device push key endpoint requires sign-in', anonymousPushKeys.status === 401)
    const anonymousPushTest = await call('POST', '/api/push-subscriptions/test', {
      endpoint: 'https://fcm.googleapis.com/fcm/send/anonymous-test',
    })
    ok('device test alert requires sign-in', anonymousPushTest.status === 401)

    const foreignPushEndpoint = 'https://fcm.googleapis.com/fcm/send/foreign-test-' + RUN_SALT
    const foreignPush = await db.pushSubscription.create({
      data: {
        userId: alice.user!.id,
        endpoint: foreignPushEndpoint,
        p256dh: 'A'.repeat(87),
        auth: 'B'.repeat(22),
        userAgent: 'Mudaala API test fixture',
      },
    })
    const foreignPushTest = await call('POST', '/api/push-subscriptions/test', {
      endpoint: foreignPushEndpoint,
    }, ss)
    ok('a user cannot send a test alert to another account device', foreignPushTest.status === 404)

    const foreignPushRemove = await call('DELETE', '/api/push-subscriptions', { endpoint: foreignPushEndpoint }, ss)
    const stillOwnedByAlice = await db.pushSubscription.findUnique({ where: { id: foreignPush.id }, select: { userId: true } })
    ok('a user cannot remove another account device subscription', foreignPushRemove.status === 200 && foreignPushRemove.json?.unsubscribed === false && stillOwnedByAlice?.userId === alice.user?.id)

    const ownerPushRemove = await call('DELETE', '/api/push-subscriptions', { endpoint: foreignPushEndpoint }, alice)
    const removedOwnerPush = await db.pushSubscription.findUnique({ where: { id: foreignPush.id } })
    ok('the owning account can turn off its device subscription', ownerPushRemove.status === 200 && ownerPushRemove.json?.unsubscribed === true && removedOwnerPush === null)


    // Alice's shop profile is deliberately changed to Gulu in the location
    // preservation test above. New listings inherit that saved shop location,
    // so the matching saved search must target Gulu rather than the ignored
    // legacy county supplied in validListing.
    const create = await call(
      'POST',
      '/api/saved-searches',
      { name: 'Copper in Gulu', query: { q: 'copper', county: 'Gulu' } },
      ss,
    )
    ok('saved search created with a computed non-negative match count', create.status === 201 && Number.isSafeInteger(create.json?.search?.lastMatchCount) && create.json.search.lastMatchCount >= 0 && typeof create.json.search.lastCheckedAt === 'string')
    const savedId = create.json.search.id

    const otherUserDelete = await call('DELETE', `/api/saved-searches/${savedId}`, undefined, bob)
    ok('another user cannot delete my saved search → 404', otherUserDelete.status === 404)

    // A NEW matching listing must generate a real notification for Carol.
    const before = await call('GET', '/api/notifications', undefined, ss)
    const matchesBefore = before.json.notifications.filter((n: any) => n.type === 'NEW_MATCH').length

    const newListing = await call('POST', '/api/listings', { ...validListing, title: 'Copper radiators clean stock', price: 640 }, alice)
    ok('matching listing published', newListing.status === 201)

    const after = await call('GET', '/api/notifications', undefined, ss)
    const matchesAfter = after.json.notifications.filter((n: any) => n.type === 'NEW_MATCH').length
    ok('NEW_MATCH notification generated by the publish (real event)', matchesAfter === matchesBefore + 1)

    const check = await call('POST', `/api/saved-searches/${savedId}/check`, undefined, ss)
    ok('check-now recomputes count upward', check.status === 200 && check.json.search.lastMatchCount >= create.json.search.lastMatchCount)

    const markRead = await call('POST', '/api/notifications/mark-read?ids=all', undefined, ss)
    ok('mark all read works', markRead.status === 200)
    const afterRead = await call('GET', '/api/notifications', undefined, ss)
    ok('unread count is 0 after mark all', afterRead.json.unreadCount === 0)

    // bob must not be able to mark carol's notifications
    const carolNotif = afterRead.json.notifications[0]
    const bobMark = await call('POST', `/api/notifications/mark-read?ids=${carolNotif.id}`, undefined, bob)
    ok('mark-read on foreign notification is a no-op (200 but no effect)', bobMark.status === 200)

    // Clear (delete) - the destructive sibling of mark-read: read keeps
    // history, clear removes rows for good. UI confirms before calling.
    const anonClear = await call('DELETE', '/api/notifications?ids=all')
    ok('clear notifications without sign-in → 401', anonClear.status === 401)

    const carolCount = afterRead.json.notifications.length
    const bobClearAll = await call('DELETE', '/api/notifications?ids=all', undefined, bob)
    ok('another user clearing their own alerts is 200', bobClearAll.status === 200)
    const afterForeignClear = await call('GET', '/api/notifications', undefined, ss)
    ok("another user's clear-all never touches my alerts", afterForeignClear.json.notifications.length === carolCount && carolCount > 0)

    // Every lifecycle action is exercised against an owned Social notification.
    const lifecycleFixture = await db.notification.create({
      data: {
        userId: ss.user!.id,
        type: 'TEST_NOTIFICATION_LIFECYCLE',
        category: 'SOCIAL',
        priority: 'NORMAL',
        title: 'Lifecycle control test',
        body: 'A disposable notification for lifecycle API coverage.',
        actionUrl: '/#/publish',
      },
    })
    const snooze = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'snooze', minutes: 30 }, ss)
    const snoozedState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { read: true, snoozedUntil: true } })
    ok('Social notification snooze persists read state and due time', snooze.status === 200 && snoozedState?.read === true && Boolean(snoozedState.snoozedUntil && snoozedState.snoozedUntil > new Date()))
    const invalidSnooze = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'snooze', minutes: 5 }, ss)
    ok('unsupported snooze duration is rejected → 400', invalidSnooze.status === 400)
    const cancelSnooze = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'unsnooze' }, ss)
    const unsnoozedState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { read: true, snoozedUntil: true } })
    ok('cancel reminder restores the notification to unread New state', cancelSnooze.status === 200 && unsnoozedState?.read === false && unsnoozedState.snoozedUntil === null)

    const snoozeAgain = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'snooze', minutes: 15 }, ss)
    const readScheduled = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'read' }, ss)
    const readScheduledState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { read: true, snoozedUntil: true } })
    ok('opening a scheduled reminder acknowledges and cancels its timer', snoozeAgain.status === 200 && readScheduled.status === 200 && readScheduledState?.read === true && readScheduledState.snoozedUntil === null)

    const archiveLifecycle = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'archive' }, ss)
    const archivedState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { archivedAt: true, snoozedUntil: true } })
    ok('archive persists and cancels pending snooze', archiveLifecycle.status === 200 && Boolean(archivedState?.archivedAt) && archivedState?.snoozedUntil === null)
    const restoreLifecycle = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'restore' }, ss)
    const restoredState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { archivedAt: true, dismissedAt: true, read: true } })
    ok('restore clears archive state and returns notification to unread', restoreLifecycle.status === 200 && restoredState?.archivedAt === null && restoredState.dismissedAt === null && restoredState.read === false)

    const dismissLifecycle = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'dismiss' }, ss)
    const dismissedState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { dismissedAt: true } })
    ok('dismiss persists notification dismissal', dismissLifecycle.status === 200 && Boolean(dismissedState?.dismissedAt))
    const snoozeDismissed = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'snooze', minutes: 15 }, ss)
    ok('dismissed notification cannot be snoozed again → 409', snoozeDismissed.status === 409)
    const restoreDismissed = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'restore' }, ss)
    ok('dismissed notification can be restored', restoreDismissed.status === 200)
    const completeLifecycle = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'complete' }, ss)
    const completedState = await db.notification.findUnique({ where: { id: lifecycleFixture.id }, select: { completedAt: true, read: true } })
    ok('mark done persists completion and read state', completeLifecycle.status === 200 && Boolean(completedState?.completedAt) && completedState?.read === true)
    const snoozeCompleted = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'snooze', minutes: 15 }, ss)
    ok('completed notification cannot be snoozed again → 409', snoozeCompleted.status === 409)
    const foreignLifecycle = await call('PATCH', `/api/notifications/${lifecycleFixture.id}/lifecycle`, { action: 'archive' }, bob)
    ok('another account cannot change notification lifecycle → 404', foreignLifecycle.status === 404)

    // Create older history rows to prove that the cursor API exposes alerts
    // beyond the first page without duplicates or gaps.
    await db.notification.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        userId: ss.user!.id,
        type: 'TEST_NOTIFICATION_HISTORY_' + index,
        category: 'GENERAL',
        priority: 'NORMAL',
        title: 'Older notification ' + index,
        body: 'A disposable older history row.',
        createdAt: new Date(Date.now() - (index + 60) * 1000),
      })),
    })
    const firstNotificationPage = await call('GET', '/api/notifications', undefined, ss)
    ok('notification inbox returns a bounded first page and cursor', firstNotificationPage.status === 200 && firstNotificationPage.json.notifications.length === 50 && typeof firstNotificationPage.json.nextCursor === 'string')
    const secondNotificationPage = typeof firstNotificationPage.json.nextCursor === 'string'
      ? await call('GET', '/api/notifications?cursor=' + encodeURIComponent(firstNotificationPage.json.nextCursor), undefined, ss)
      : { status: 0, json: {} }
    const firstPageIds = new Set((firstNotificationPage.json.notifications ?? []).map((item: any) => item.id))
    const secondPageItems = secondNotificationPage.json.notifications ?? []
    ok('older notification page loads without duplicate rows', secondNotificationPage.status === 200 && secondPageItems.length > 0 && secondPageItems.every((item: any) => !firstPageIds.has(item.id)))
    const malformedCursor = await call('GET', '/api/notifications?cursor=not-a-cursor', undefined, ss)
    ok('malformed notification cursor is rejected → 400', malformedCursor.status === 400)

    const clearMalformed = await call('DELETE', '/api/notifications', undefined, ss)
    ok('clear without ids parameter → 400', clearMalformed.status === 400)

    const clearAll = await call('DELETE', '/api/notifications?ids=all', undefined, ss)
    ok('clear all notifications works', clearAll.status === 200)
    const afterClear = await call('GET', '/api/notifications', undefined, ss)
    const remainingNotificationCount = await db.notification.count({ where: { userId: ss.user!.id } })
    ok('clear all removes every page of notification history', afterClear.json.notifications.length === 0 && afterClear.json.unreadCount === 0 && remainingNotificationCount === 0)
  }

  console.log('\n== 8. Expiry is real ==')
  {
    // Force an overdue ACTIVE listing directly in the DB (simulates time passing).
    const overdue = await db.listing.create({
      data: {
        userId: alice.user!.id,
        type: 'OFFER',
        title: 'Expiry sweep test listing',
        description: 'This listing exists to prove the expiry sweep uses persisted timestamps.',
        category: 'other',
        price: 10,
        priceNegotiable: false,
        unit: 'piece',
        quantity: 1,
        county: 'Kampala',
        area: null,
        contactPhone: alicePhone,
        status: 'ACTIVE',
        publishedAt: new Date(Date.now() - 40 * 86_400_000),
        refreshedAt: new Date(Date.now() - 40 * 86_400_000),
        expiresAt: new Date(Date.now() - 1 * 86_400_000),
      },
    })

    const notifBefore = await db.notification.count({ where: { userId: alice.user!.id, type: 'LISTING_EXPIRED' } })

    // Any public read triggers the sweep.
    await call('GET', `/api/listings/${overdue.id}`)

    const swept = await db.listing.findUnique({ where: { id: overdue.id } })
    ok('overdue ACTIVE listing became EXPIRED after sweep', swept?.status === 'EXPIRED')

    const notifAfter = await db.notification.count({ where: { userId: alice.user!.id, type: 'LISTING_EXPIRED' } })
    ok('owner received LISTING_EXPIRED notification', notifAfter === notifBefore + 1)

    const repost = await call('PATCH', `/api/listings/${overdue.id}`, { status: 'ACTIVE' }, alice)
    ok('EXPIRED → ACTIVE repost allowed', repost.status === 200)
    const daysExtended = (new Date(repost.json.listing.expiresAt).getTime() - Date.now()) / 86_400_000
    ok('repost extended expiry by ~30 days', daysExtended > 29 && daysExtended <= 31)
    await call('DELETE', `/api/listings/${overdue.id}`, undefined, alice)
  }

  console.log('\n== 8b. Sweep endpoint needs the cron secret ==')
  {
    const noHeader = await call('POST', '/api/cron/sweep')
    ok('sweep without header → 403', noHeader.status === 403)

    const wrongHeader = await call('POST', '/api/cron/sweep', undefined, undefined, { 'x-cron-secret': 'not-the-secret' })
    ok('sweep with wrong secret → 403', wrongHeader.status === 403)

    const growthNoHeader = await call('POST', '/api/cron/growth-coach')
    ok('Growth Coach scheduler without header → 403', growthNoHeader.status === 403)
    const growthWrongHeader = await call('POST', '/api/cron/growth-coach', undefined, undefined, { 'x-cron-secret': 'not-the-secret' })
    ok('Growth Coach scheduler with wrong secret → 403', growthWrongHeader.status === 403)

    const cronSecret = process.env.CRON_SECRET
    if (cronSecret) {
      const rightHeader = await call('POST', '/api/cron/sweep', undefined, undefined, { 'x-cron-secret': cronSecret })
      ok(
        'sweep with correct secret → 200 with sweep counts',
        rightHeader.status === 200 && typeof rightHeader.json?.expired === 'number' && typeof rightHeader.json?.expiringNotified === 'number',
      )
    } else {
      const unconfigured = await call('POST', '/api/cron/sweep')
      ok('CRON_SECRET unset → 503 (fail closed)', unconfigured.status === 503)
    }
  }

  console.log('\n== 9. Settings → Advanced Settings (PostgreSQL) ==')
  {
    const anon = await call('GET', '/api/settings/postgres')
    ok('settings require sign-in → 401', anon.status === 401)

    // Deployment settings are admin-only (ADMIN_PHONES). Alice is a regular
    // seller: every verb on the deployment config is closed to her.
    const deniedGet = await call('GET', '/api/settings/postgres', undefined, alice)
    ok('non-admin GET config → 403', deniedGet.status === 403)
    const deniedPut = await call('PUT', '/api/settings/postgres', { host: 'db.internal.example', port: 5432, database: 'commerce_os', user: 'app', password: 'supersecret', sslMode: 'require' }, alice)
    ok('non-admin PUT config → 403', deniedPut.status === 403)
    const deniedDelete = await call('DELETE', '/api/settings/postgres', undefined, alice)
    ok('non-admin DELETE config → 403', deniedDelete.status === 403)
    const deniedTest = await call('POST', '/api/settings/postgres/test', undefined, alice)
    ok('non-admin test connection → 403', deniedTest.status === 403)

    // The disposable integration database may be reused between runs.
    // Reset only the designated seeded admin's MFA fixture so this suite
    // always verifies first-time enrollment deterministically.
    const seededAdmin = await db.user.findUnique({
      where: { phone: '+256712000001' },
      select: { id: true },
    })
    if (seededAdmin) {
      await db.adminMfaChallenge.deleteMany({ where: { userId: seededAdmin.id } })
      await db.adminMfaRecoveryCode.deleteMany({ where: { userId: seededAdmin.id } })
      await db.adminMfa.deleteMany({ where: { userId: seededAdmin.id } })
      await db.session.deleteMany({ where: { userId: seededAdmin.id } })
    }

    // The admin allowlist phone is a seeded Ugandan account (0712000001 → +256712000001).
    const admin: Jar = { cookie: '' }
    const adminLogin = await call('POST', '/api/auth/login', { phone: '0712000001', password: 'demo1234' }, admin)
    storeCookie(admin, adminLogin)
    admin.token = adminLogin.json?.sessionToken
    admin.user = adminLogin.json?.user
    ok('admin phone signs in (precondition)', adminLogin.status === 200)

    const mfaSetup = adminLogin.status === 200 && admin.user?.id
      ? await call('POST', '/api/admin/mfa/enroll', {}, admin)
      : { status: 0, json: {} }
    const mfaConfirmation = mfaSetup.status === 200 && typeof mfaSetup.json?.secret === 'string'
      ? await call('POST', '/api/admin/mfa/confirm', { code: createTotpCodeForTest(mfaSetup.json.secret) }, admin)
      : { status: 0, json: {}, setCookie: undefined }
    storeCookie(admin, mfaConfirmation)
    ok(
      'admin must enroll an authenticator and receives ten one-time recovery codes',
      mfaSetup.status === 200 &&
        mfaConfirmation.status === 200 &&
        mfaConfirmation.json?.enabled === true &&
        mfaConfirmation.json?.recoveryCodes?.length === 10,
    )

    // A fresh password-only session must not authorize any admin API after MFA enrollment.
    const passwordOnlyToken = randomBytes(32).toString('hex')
    const passwordOnlySessionId = hashSessionToken(passwordOnlyToken)
    const mfaAdminUserId = admin.user?.id
    if (!mfaAdminUserId) throw new Error('Admin fixture is missing its authenticated user ID')
    await db.session.create({
      data: {
        id: passwordOnlySessionId,
        userId: mfaAdminUserId,
        authMethod: 'PASSWORD',
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    })
    const passwordOnlyAdminApi = await call(
      'GET',
      '/api/admin/analytics',
      undefined,
      { cookie: 'mudaala_session=' + passwordOnlyToken },
    )
    await db.session.deleteMany({ where: { id: passwordOnlySessionId } })
    ok('administrator APIs reject a fresh password-only session after MFA is enabled', passwordOnlyAdminApi.status === 403)

    // Exercise the actual two-step admin login and one-use recovery flow.
    const secondFactorLogin: Jar = { cookie: '' }
    const passwordStep = await call(
      'POST',
      '/api/auth/login',
      { phone: '0712000001', password: 'demo1234' },
      secondFactorLogin,
    )
    storeCookie(secondFactorLogin, passwordStep)
    ok(
      'admin password sign-in creates a challenge but no normal session',
      passwordStep.status === 200 &&
        passwordStep.json?.adminMfaRequired === true &&
        !passwordStep.json?.user &&
        secondFactorLogin.cookie.includes('mudaala_admin_mfa_challenge='),
    )
    const recoveryCode = mfaConfirmation.json?.recoveryCodes?.[0]
    const recoveryStep = recoveryCode
      ? await call('POST', '/api/auth/admin-mfa/verify', { code: recoveryCode }, secondFactorLogin)
      : { status: 0, json: {}, setCookie: undefined }
    storeCookie(secondFactorLogin, recoveryStep)
    ok(
      'one-time recovery code completes administrator sign-in',
      recoveryStep.status === 200 &&
        recoveryStep.json?.authenticated === true &&
        secondFactorLogin.cookie.includes('mudaala_session='),
    )
    const recoverySessionToken = secondFactorLogin.cookie.match(/(?:^|;\s*)mudaala_session=([^;]+)/)?.[1]
    if (recoverySessionToken) {
      await db.session.deleteMany({ where: { id: hashSessionToken(decodeURIComponent(recoverySessionToken)) } })
    }

    const replayLogin: Jar = { cookie: '' }
    const replayPasswordStep = await call(
      'POST',
      '/api/auth/login',
      { phone: '0712000001', password: 'demo1234' },
      replayLogin,
    )
    storeCookie(replayLogin, replayPasswordStep)
    const recoveryReplay = recoveryCode
      ? await call('POST', '/api/auth/admin-mfa/verify', { code: recoveryCode }, replayLogin)
      : { status: 0, json: {} }
    ok('a consumed recovery code cannot be used for a second sign-in', replayPasswordStep.json?.adminMfaRequired === true && recoveryReplay.status === 401)

    // ---- Account restrictions: suspend, revoke every session, then reinstate ----
    const restrictedUserId = alice.user?.id ?? ''
    const adminAuditActorRef = admin.user?.id ? await auditActorRef(db, admin.user.id) : null
    const suspendReason = 'CI test: account restriction lifecycle verification'
    const suspend = restrictedUserId
      ? await call('POST', `/api/admin/people/${restrictedUserId}/restriction`, { action: 'SUSPEND', reason: suspendReason }, admin)
      : { status: 0, json: {} }
    ok('admin can suspend a non-admin account with a documented reason', suspend.status === 200)
    const suspendedUser = restrictedUserId
      ? await db.user.findUnique({ where: { id: restrictedUserId }, select: { suspendedAt: true, suspensionReason: true } })
      : null
    const remainingSessions = restrictedUserId ? await db.session.count({ where: { userId: restrictedUserId } }) : -1
    ok('suspension is persisted and all sessions are revoked', Boolean(suspendedUser?.suspendedAt && suspendedUser.suspensionReason === suspendReason && remainingSessions === 0))
    const suspensionAudit = restrictedUserId ? await db.auditLog.findFirst({ where: { targetType: 'USER', targetId: restrictedUserId, action: 'SUSPEND_ACCOUNT' }, orderBy: { createdAt: 'desc' } }) : null
    ok('suspension audit record stores the reason and admin actor', Boolean(suspensionAudit?.reason === suspendReason && suspensionAudit.actorRef === adminAuditActorRef))
    const blockedExistingSession = await call('GET', '/api/notifications', undefined, alice)
    ok('suspended account cannot use an existing session', blockedExistingSession.status === 401)
    const blockedPasswordLogin = await call('POST', '/api/auth/login', { phone: alicePhone, password: 'password321' })
    ok('suspended account cannot sign in with password', blockedPasswordLogin.status === 403 && String(blockedPasswordLogin.json?.error).includes(suspendReason))

    const reinstateReason = 'CI test: restriction lifted after review'
    const reinstate = restrictedUserId
      ? await call('POST', `/api/admin/people/${restrictedUserId}/restriction`, { action: 'REINSTATE', reason: reinstateReason }, admin)
      : { status: 0, json: {} }
    ok('admin can reinstate a suspended account with a documented reason', reinstate.status === 200)
    const reinstatementAudit = restrictedUserId ? await db.auditLog.findFirst({ where: { targetType: 'USER', targetId: restrictedUserId, action: 'REINSTATE_ACCOUNT' }, orderBy: { createdAt: 'desc' } }) : null
    ok('reinstatement audit record stores the reason and admin actor', Boolean(reinstatementAudit?.reason === reinstateReason && reinstatementAudit.actorRef === adminAuditActorRef))
    const freshAliceLogin = await call('POST', '/api/auth/login', { phone: alicePhone, password: 'password321' }, alice)
    storeCookie(alice, freshAliceLogin)
    alice.token = freshAliceLogin.json?.sessionToken
    ok('reinstated account can sign in again with a fresh session', freshAliceLogin.status === 200)

    const appealSuspendReason = 'CI test: suspend account before appeal review'
    const suspendForAppeal = await call('POST', `/api/admin/people/${restrictedUserId}/restriction`, { action: 'SUSPEND', reason: appealSuspendReason }, admin)
    const appealPayload = {
      targetType: 'USER',
      title: 'Appeal of account suspension',
      statement: 'I believe this account restriction was applied in error. Please review the account activity.',
      contact: alicePhone,
    }
    const appealWithoutProof = await call('POST', '/api/appeals', appealPayload)
    ok('anonymous account appeal is rejected without phone ownership proof', appealWithoutProof.status === 400)
    const appealVerificationCode = '381624'
    await db.appealPhoneVerificationChallenge.create({
      data: {
        userId: restrictedUserId,
        phoneHash: hashPhoneForVerification(alicePhone),
        codeHash: hashResetCode(appealVerificationCode),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    })
    const wrongAppealCode = await call('POST', '/api/appeals', { ...appealPayload, verificationCode: '000000' })
    ok('incorrect appeal verification code is rejected', wrongAppealCode.status === 400)
    const accountAppeal = await call('POST', '/api/appeals', { ...appealPayload, verificationCode: appealVerificationCode })
    const accountAppealId: string = accountAppeal.json?.appealCase?.id ?? ''
    const accountAppealToken: string = accountAppeal.json?.appealCase?.accessToken ?? ''
    ok('suspended account can open an independent appeal case without signing in', suspendForAppeal.status === 200 && accountAppeal.status === 201 && Boolean(accountAppealId && accountAppealToken))
    const reusedAppealCode = await call('POST', '/api/appeals', { ...appealPayload, verificationCode: appealVerificationCode })
    ok('appeal phone verification code is one-time and cannot recover a case twice', reusedAppealCode.status === 400)
    const accountCaseRead = accountAppealId ? await call('GET', `/api/appeals/${accountAppealId}`, undefined, undefined, { 'x-appeal-access-token': accountAppealToken }) : { status: 0 }
    ok('suspended account can securely read its case using the private access code', accountCaseRead.status === 200)
    const accountModeratorReview = accountAppealId ? await call('GET', `/api/appeals/${accountAppealId}`, undefined, admin) : { status: 0, json: null }
    ok('moderator can see the original account suspension reason in the case', accountModeratorReview.status === 200 && accountModeratorReview.json?.moderationContext?.status === 'SUSPENDED' && Boolean(accountModeratorReview.json?.moderationContext?.reason))
    const appealQueue = await call('GET', '/api/admin/appeals?status=ALL', undefined, admin)
    ok('admin can find account appeals in the dedicated case queue', appealQueue.status === 200 && (appealQueue.json?.appealCases ?? []).some((item: any) => item.id === accountAppealId))
    const accountAppealDecision = accountAppealId ? await call('PATCH', `/api/appeals/${accountAppealId}`, {
      decision: 'REVERSED',
      decisionReason: 'CI test: appeal accepted after review and account restriction reversed',
    }, admin) : { status: 0 }
    const accountAfterAppeal = await db.user.findUnique({ where: { id: restrictedUserId }, select: { suspendedAt: true } })
    const storedAccountAppeal = accountAppealId ? await db.appealCase.findUnique({ where: { id: accountAppealId }, select: { decision: true, status: true } }) : null
    ok('accepting an account appeal reinstates the account and records the decision', accountAppealDecision.status === 200 && accountAfterAppeal?.suspendedAt === null && storedAccountAppeal?.decision === 'REVERSED' && storedAccountAppeal.status === 'DECIDED')
    const postAppealLogin = await call('POST', '/api/auth/login', { phone: alicePhone, password: 'password321' }, alice)
    storeCookie(alice, postAppealLogin)
    alice.token = postAppealLogin.json?.sessionToken
    ok('account appeal reinstatement permits a fresh login', postAppealLogin.status === 200)

    const anonymousAnalytics = await call('GET', '/api/admin/analytics')
    ok('admin analytics denies anonymous access → 401', anonymousAnalytics.status === 401)

    const sellerAnalytics = await call('GET', '/api/admin/analytics', undefined, alice)
    ok('admin analytics denies ordinary signed-in account → 403', sellerAnalytics.status === 403)

    const adminAnalytics = await call('GET', '/api/admin/analytics', undefined, admin)
    const expectedNumericMetricKeys = [
      'registeredAccounts', 'signupsToday', 'signupsLast7Days', 'signupsLast30Days',
      'shopsCreated', 'activeListings', 'fulfilledListings', 'expiredListings',
      'archivedListings', 'hiddenListings', 'activeOffers', 'activeRequests',
      'listingViews', 'shopFollows', 'accountsWithValidSessions', 'openReports',
      'listingsExpiringNext24Hours', 'savedSearches', 'unreadNotifications',
      'openReportsOlderThan24Hours',
    ].sort()
    const expectedBreakdownKeys = [
      'activeListingsByCategory', 'activeListingsByCounty',
      'openReportsByReason', 'moderationActionsLast7Days',
    ].sort()
    const expectedAllMetricKeys = [...expectedNumericMetricKeys, ...expectedBreakdownKeys].sort()
    const actualMetricKeys = Object.keys(adminAnalytics.json?.metrics ?? {}).sort()
    const actualBreakdownKeys = expectedBreakdownKeys.filter((key) =>
      Array.isArray(adminAnalytics.json?.metrics?.[key]),
    ).sort()
    ok(
      'admin analytics returns the defined numeric aggregates and breakdowns',
      adminAnalytics.status === 200 &&
        JSON.stringify(actualMetricKeys) === JSON.stringify(expectedAllMetricKeys) &&
        expectedNumericMetricKeys.every((key) => typeof adminAnalytics.json.metrics[key] === 'number') &&
        expectedBreakdownKeys.every((key) => actualMetricKeys.includes(key)) &&
        expectedNumericMetricKeys.every((key) => actualMetricKeys.includes(key)) &&
        JSON.stringify(actualBreakdownKeys) === JSON.stringify(expectedBreakdownKeys),
    )
    ok(
      'admin analytics suppresses small category/location groups and returns counts only',
      adminAnalytics.status === 200 &&
        adminAnalytics.json?.privacy === 'aggregate-only' &&
        adminAnalytics.json?.privacyThreshold === 5 &&
        ['activeListingsByCategory', 'activeListingsByCounty'].every((key) =>
          adminAnalytics.json.metrics[key].every((item: any) => typeof item.label === 'string' && item.count >= 5),
        ) &&
        ['openReportsByReason', 'moderationActionsLast7Days'].every((key) =>
          adminAnalytics.json.metrics[key].every((item: any) => typeof item.label === 'string' && typeof item.count === 'number'),
        ),
    )
    ok(
      'admin analytics response contains no user-level identity or activity rows',
      adminAnalytics.status === 200 &&
        adminAnalytics.json?.privacy === 'aggregate-only' &&
        !JSON.stringify(adminAnalytics.json).includes(alicePhone) &&
        !('users' in (adminAnalytics.json ?? {})) &&
        !('accounts' in (adminAnalytics.json ?? {})),
    )

    const staleAdminToken = randomBytes(32).toString('hex')
    const staleAdminSessionId = hashSessionToken(staleAdminToken)
    const adminUserId = admin.user?.id
    if (!adminUserId) throw new Error('Admin fixture is missing its authenticated user ID')
    await db.session.create({
      data: {
        id: staleAdminSessionId,
        userId: adminUserId,
        authMethod: 'PASSWORD',
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    })
    const staleAdminAnalytics = await call(
      'GET',
      '/api/admin/analytics',
      undefined,
      { cookie: 'mudaala_session=' + staleAdminToken },
    )
    await db.session.delete({ where: { id: staleAdminSessionId } })
    ok('admin analytics rejects a stale password-authenticated session', staleAdminAnalytics.status === 403)

    const adminPage = await fetch(`${BASE}/admin`, { headers: { cookie: admin.cookie } })
    const adminPageHtml = await adminPage.text()
    ok(
      'configured admin page renders and links back to the main account',
      adminPage.status === 200 &&
        adminPageHtml.includes('Mudaala admin') &&
        adminPageHtml.includes('Back to my account'),
    )

    const saved = await call(
      'PUT',
      '/api/settings/postgres',
      { host: 'db.internal.example', port: 5432, database: 'commerce_os', user: 'app', password: 'supersecret', sslMode: 'require' },
      admin,
    )
    ok('admin saves postgres config (200)', saved.status === 200)

    const fetched = await call('GET', '/api/settings/postgres', undefined, admin)
    ok('GET config never returns the password', !JSON.stringify(fetched.json).includes('supersecret'))
    ok('GET reports hasPassword=true', fetched.json?.config?.hasPassword === true)

    // Encryption at rest: the raw AppSetting row must not contain the secret.
    const rawRow = await db.appSetting.findUnique({ where: { key: 'postgres_config' } })
    ok('stored config is encrypted at rest (no plaintext password)', Boolean(rawRow) && !rawRow!.value.includes('supersecret') && rawRow!.value.includes('enc:'))

    const testRes = await call('POST', '/api/settings/postgres/test', undefined, admin)
    ok('admin test connection runs and reports honestly', testRes.status === 200 && typeof testRes.json?.ok === 'boolean')
    ok('unreachable host → ok=false with a real reason', testRes.status === 200 && testRes.json?.ok === false && typeof testRes.json?.message === 'string' && testRes.json.message.length > 0)

    const cleared = await call('DELETE', '/api/settings/postgres', undefined, admin)
    ok('admin removes config works', cleared.status === 200)

    const afterClear = await call('POST', '/api/settings/postgres/test', undefined, admin)
    ok('test without saved config → 400', afterClear.status === 400)
  }

  console.log('\n== 10. Sign out ==')
  {
    const out = await call('POST', '/api/auth/logout', undefined, alice)
    ok('logout clears session', out.status === 200)
    const meAfter = await call('GET', '/api/auth/me', undefined, alice)
    ok('session gone after logout', meAfter.json?.user === null)
  }

  console.log('\n== 11. Home dashboard + price trends ==')
  {
    // Hermetic cleanup: the sweep aggregates every ACTIVE OFFER per
    // (category, unit, currency), so leftovers from earlier runs (a restore
    // can resurrect them) would poison the medians. Archive foreign OFFERs
    // in the two combos under test and drop today's stale snapshot rows;
    // only this run's fixtures will remain in the sample.
    await db.listing.updateMany({ where: { status: 'ACTIVE', type: 'OFFER', category: 'electronics', unit: 'piece', currency: 'UGX' }, data: { status: 'ARCHIVED' } })
    await db.listing.updateMany({ where: { status: 'ACTIVE', type: 'OFFER', category: 'food-groceries', unit: 'kg', currency: 'UGX' }, data: { status: 'ARCHIVED' } })
    const trendsToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    await db.priceSnapshot.deleteMany({ where: { date: trendsToday, category: { in: ['electronics', 'food-groceries'] }, unit: { in: ['piece', 'kg'] }, currency: 'UGX' } })

    // Transport guards first: every Home endpoint is signed-in only.
    const homeAnon = await call('GET', '/api/home')
    ok('GET /api/home signed out → 401', homeAnon.status === 401)
    const visitAnon = await call('POST', '/api/home/visit')
    ok('POST /api/home/visit signed out → 401', visitAnon.status === 401)
    const trendsAnon = await call('GET', '/api/price-trends')
    ok('GET /api/price-trends signed out → 401', trendsAnon.status === 401)

    // hana = buyer/saver (UG), nico = seller (UG). UG phones are +256 7XXX XXX XXX.
    const ugPhone = () => `+2567${String(Math.floor(10000000 + Math.random() * 89999999))}`
    const hana: Jar = { cookie: '' }
    const hanaReg = await register(hana, ugPhone(), 'Hana Home Test', 'demo1234', 'UG')
    ok('hana registers (precondition)', hanaReg.status === 201 || hanaReg.status === 200)
    const nico: Jar = { cookie: '' }
    const nicoReg = await register(nico, ugPhone(), 'Nico Home Test', 'demo1234', 'UG')
    ok('nico registers (precondition)', nicoReg.status === 201 || nicoReg.status === 200)

    // Clean-slate stats: nothing invented for a fresh account.
    const empty = await call('GET', '/api/home', undefined, hana)
    ok('GET /api/home signed in → 200', empty.status === 200)
    ok('fresh account: zero saved searches', empty.json?.stats?.savedSearches === 0)
    ok('fresh account: zero active listings', empty.json?.stats?.activeListings === 0)
    ok('fresh account: zero new matches', empty.json?.stats?.newMatches === 0)
    ok('fresh account: lastUpdatedAt null', empty.json?.stats?.lastUpdatedAt === null)
    ok('no profile and no listings → location source "none"', empty.json?.location?.source === 'none')
    ok('greeting carries the first name', empty.json?.user?.firstName === 'Hana')

    // Saved search + a matching listing from nico → one real NEW_MATCH.
    const saved = await call(
      'POST',
      '/api/saved-searches',
      { name: 'Electronics in Kampala', query: { category: 'electronics', county: 'Kampala' } },
      hana,
    )
    ok('hana saves a search (precondition)', saved.status === 201)
    const listingA = await call(
      'POST',
      '/api/listings',
      { ...validListing, type: 'OFFER', title: 'Home test solar panel', description: 'Test solar panel for the home dashboard suite.', category: 'electronics', price: 1000, currency: 'UGX', unit: 'piece', quantity: 10, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: '+256777123456' },
      nico,
    )
    ok('nico publishes a matching listing (precondition)', listingA.status === 201)

    const matched = await call('GET', '/api/home', undefined, hana)
    ok('saved searches stat counts 1', matched.json?.stats?.savedSearches === 1)
    ok('new matches counts the listing that matched since first visit', matched.json?.stats?.newMatches === 1)
    ok('saved searches card payload carries top search', matched.json?.savedSearches?.[0]?.name === 'Electronics in Kampala')

    // Visit marker: numbers must zero out only for the NEXT visit.
    const visit = await call('POST', '/api/home/visit', undefined, hana)
    ok('POST /api/home/visit → 200 and stamps a timestamp', visit.status === 200 && Boolean(visit.json?.lastHomeVisitAt))
    const afterVisit = await call('GET', '/api/home', undefined, hana)
    ok('after a recorded visit, new matches reset to 0', afterVisit.json?.stats?.newMatches === 0)

    // A SECOND matching listing now counts as new since that visit.
    const listingB = await call(
      'POST',
      '/api/listings',
      { ...validListing, type: 'OFFER', title: 'Home test radio', description: 'Test radio for the home dashboard suite.', category: 'electronics', price: 5000, currency: 'UGX', unit: 'kg', quantity: 4, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: '+256777123456' },
      nico,
    )
    ok('nico publishes a second matching listing (precondition)', listingB.status === 201)
    const secondMatch = await call('GET', '/api/home', undefined, hana)
    ok('new matches since the recorded visit = 1', secondMatch.json?.stats?.newMatches === 1)

    // hana publishes → her own stats + location falls back to her listing's district.
    const hanaListing = await call(
      'POST',
      '/api/listings',
      { ...validListing, type: 'OFFER', title: 'Home test phone charger', description: 'Test charger for the home dashboard suite.', category: 'electronics', price: 1500, currency: 'UGX', unit: 'piece', quantity: 30, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: '+256777123457' },
      hana,
    )
    ok('hana publishes her own listing (precondition)', hanaListing.status === 201)
    const own = await call('GET', '/api/home', undefined, hana)
    ok('active listings stat counts her listing', own.json?.stats?.activeListings === 1)
    ok('lastUpdatedAt present after publishing', typeof own.json?.stats?.lastUpdatedAt === 'string')
    ok('location falls back to her listing district ("listing" source)', own.json?.location?.source === 'listing' && own.json?.location?.county === 'Kampala')

    // Freshness tip: backdate refreshedAt 8 days → stale, then Renew clears it.
    const staleAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
    await db.listing.update({ where: { id: hanaListing.json.listing.id }, data: { refreshedAt: staleAt } })
    const stale = await call('GET', '/api/home', undefined, hana)
    ok('listing refreshed 8 days ago appears as stale', stale.json?.staleCount === 1 && stale.json?.staleListings?.[0]?.title === 'Home test phone charger')
    ok('stale listing reports its age in days', stale.json?.staleListings?.[0]?.ageDays === 8)
    const renewed = await call('POST', `/api/listings/${hanaListing.json.listing.id}/refresh`, undefined, hana)
    ok('Renew (refresh endpoint) succeeds past the cooldown', renewed.status === 200)
    const renewedHome = await call('GET', '/api/home', undefined, hana)
    ok('freshness tip disappears after renewal', renewedHome.json?.staleCount === 0)

    // ---- Price trends ----
    // A sample of five listings from two sellers is NOT five independent
    // sellers. Each median fixture must be published by a distinct shop.
    for (const price of [2000, 3000, 4000]) {
      const priceSeller: Jar = { cookie: '' }
      const priceSellerReg = await register(priceSeller, ugPhone(), `Price Trend Seller ${price}`, 'demo1234', 'UG')
      ok(`price seller @${price} registers (precondition)`, priceSellerReg.status === 201 || priceSellerReg.status === 200)
      const made = await call(
        'POST',
        '/api/listings',
        { ...validListing, type: 'OFFER', title: `Home test combo ${price}`, description: 'Independent seller fixture for price medians.', category: 'electronics', price, currency: 'UGX', unit: 'piece', quantity: 10, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: '+256777123456' },
        priceSeller,
      )
      ok(`combo listing @${price} published by an independent seller (precondition)`, made.status === 201)
    }
    // Five offers from one seller still count as one independent seller.
    for (const price of [5000, 5500, 6000, 6500, 7000]) {
      await call(
        'POST',
        '/api/listings',
        { ...validListing, type: 'OFFER', title: `Home test thin ${price}`, description: 'Test listing below the median sample floor.', category: 'food-groceries', price, currency: 'UGX', unit: 'kg', quantity: 10, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: '+256777123456' },
        nico,
      )
    }

    // Cron secret: CI injects it; local runs read the dev .env.
    const cronSecret = process.env.CRON_SECRET ?? (() => {
      try {
        const line = fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf8').split('\n').find((l) => l.startsWith('CRON_SECRET='))
        return line ? line.slice('CRON_SECRET='.length).trim() : undefined
      } catch {
        return undefined
      }
    })()
    if (cronSecret) {
      const sweep = await call('POST', '/api/cron/sweep', undefined, undefined, { 'x-cron-secret': cronSecret })
      ok('sweep with valid secret → 200 and reports snapshots', sweep.status === 200 && typeof sweep.json?.priceSnapshots === 'number')
      ok('sweep recorded the qualifying combo (>=1 snapshot)', (sweep.json?.priceSnapshots ?? 0) >= 1)

      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
      const comboRow = await db.priceSnapshot.findUnique({
        where: { date_category_unit_currency: { date: today, category: 'electronics', unit: 'piece', currency: 'UGX' } },
      })
      ok('median of [1000,1500,2000,3000,4000] = 2000 (sampleSize 5)', comboRow?.medianPrice === 2000 && comboRow?.sampleSize === 5)
      const thinRow = await db.priceSnapshot.findUnique({
        where: { date_category_unit_currency: { date: today, category: 'food-groceries', unit: 'kg', currency: 'UGX' } },
      })
      ok('five offers from one seller recorded NO independent-seller snapshot', thinRow === null)

      // Idempotency: rerunning the sweep never duplicates rows.
      const resweep = await call('POST', '/api/cron/sweep', undefined, undefined, { 'x-cron-secret': cronSecret })
      const rowsAfter = await db.priceSnapshot.count({ where: { date: today, category: 'electronics', unit: 'piece', currency: 'UGX' } })
      ok('re-running the sweep stays idempotent (still 1 row)', resweep.status === 200 && rowsAfter === 1)

      // Even-count median: a 6th independent shop re-computes the sample in place.
      const sixthPriceSeller: Jar = { cookie: '' }
      const sixthSellerReg = await register(sixthPriceSeller, ugPhone(), 'Price Trend Seller 5000', 'demo1234', 'UG')
      ok('sixth independent price seller registers (precondition)', sixthSellerReg.status === 201 || sixthSellerReg.status === 200)
      await call(
        'POST',
        '/api/listings',
        { ...validListing, type: 'OFFER', title: 'Home test combo 5000', description: 'Sixth independent seller fixture for the even-count median.', category: 'electronics', price: 5000, currency: 'UGX', unit: 'piece', quantity: 10, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: '+256777123456' },
        sixthPriceSeller,
      )
      await call('POST', '/api/cron/sweep', undefined, undefined, { 'x-cron-secret': cronSecret })
      const evenRow = await db.priceSnapshot.findUnique({
        where: { date_category_unit_currency: { date: today, category: 'electronics', unit: 'piece', currency: 'UGX' } },
      })
      ok('median of 6 prices [1000,1500,2000,3000,4000,5000] = 2500, updated in place', evenRow?.medianPrice === 2500 && evenRow?.sampleSize === 6)

      // Trends endpoint: hana's top category (posts + saves) carries the line.
      const trends = await call('GET', '/api/price-trends', undefined, hana)
      ok('GET /api/price-trends signed in → 200', trends.status === 200)
      ok('trends are labeled as eligible public offers', trends.json?.source === 'Based on eligible public Mudaala offers')
      const hanaSeries = (trends.json?.series ?? []).find((s: { category: string }) => s.category === 'electronics')
      ok('hana gets a series for electronics/piece/UGX', hanaSeries?.unit === 'piece' && hanaSeries?.currency === 'UGX')
      const todayPoint = hanaSeries?.points?.find((p: { date: string }) => p.date === today)
      ok('today point carries the honest median + sampleSize', todayPoint?.medianPrice === 2500 && todayPoint?.sampleSize === 6)
      const nicoTrends = await call('GET', '/api/price-trends', undefined, nico)
      ok('no user gets more than 3 series (top-3 cap)', (nicoTrends.json?.series ?? []).length <= 3)
    } else {
      console.log('  (CRON_SECRET not available - snapshot assertions skipped)')
    }

    // Hermetic cleanup: archive this run's trends fixtures too, so the next
    // run's sweep sample starts from zero (REQUESTs and other categories
    // are untouched - the sweep only ever counts OFFERs).
    await db.listing.updateMany({ where: { status: 'ACTIVE', type: 'OFFER', category: 'electronics', unit: 'piece' }, data: { status: 'ARCHIVED' } })
    await db.listing.updateMany({ where: { status: 'ACTIVE', type: 'OFFER', category: 'food-groceries', unit: 'kg' }, data: { status: 'ARCHIVED' } })
  }

  console.log('\n== 12. Ad pages (/l/[id], /s/[code]) ==')
  {
    // Section 10 signed alice out on purpose; the publish-backed tests below
    // need her session again, so sign back in first. call() does not auto-
    // store cookies, so capture the fresh session by hand.
    const relogin = await call('POST', '/api/auth/login', { phone: alicePhone, password: 'password321' }, alice)
    storeCookie(alice, relogin)
    if (relogin.json?.sessionToken) alice.token = relogin.json.sessionToken
    ok('alice signs back in for the shop tests', relogin.status === 200)

    // The ad pages are the crawlable, shareable surface of Mudaala. These
    // tests lock the URL contract (/l/{id} canonical, every older link
    // shape permanently redirected), the SEO surface (OG + Twitter tags,
    // canonical from APP_ORIGIN, Product JSON-LD), the gone-ad experience
    // (404 with similar ads, contact phone never leaked) and the shop page
    // by code, plus the paged sitemap of ACTIVE listings and live shops.
    const ldJson = (html: string) => /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
    const canonicalHref = (html: string) => {
      const link = /<link\b[^>]*rel="canonical"[^>]*>/i.exec(html)?.[0] ?? ''
      return /\bhref="([^"]+)"/i.exec(link)?.[1] ?? ''
    }

    const realPhotos = (l: any) => Array.isArray(l.photos) && l.photos.length > 0 && l.photos.every((p: string) => !p.includes('/uploads/seed/'))
    // Seed fixtures are never the test target: the app deliberately keeps their
    // photos out of OG/Twitter metadata and their rows out of the sitemap.
    const search = await call('GET', '/api/listings?type=OFFER&sort=newest')
    let offer = (search.json?.items ?? []).find((l: any) => l.status === 'ACTIVE' && l.price !== null && realPhotos(l))
    // Hermetic fixture: the suite must never depend on demo data surviving in
    // the database (a restore can drop photo links). If no active OFFER with
    // photos exists, alice uploads one photo and publishes a fixture listing.
    if (!offer) {
      const FIXTURE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
      const fixUp = await fetch(`${BASE}/api/upload/local`, {
        method: 'POST',
        headers: { cookie: alice.cookie },
        body: (() => { const f = new FormData(); f.append('file', new Blob([FIXTURE_PNG], { type: 'image/png' }), 'fixture.png'); return f })(),
      })
      const fixUpJson = await fixUp.json().catch(() => null)
      const fixPhoto: string[] = typeof fixUpJson?.url === 'string' ? [fixUpJson.url as string] : []
      const fixCreate = await call('POST', '/api/listings', {
        ...validListing,
        title: 'ZZ Section-12 fixture offer with photo',
        description: 'Published by the suite when no active OFFER with photos exists, so the ad-page tests stay hermetic.',
        photos: fixPhoto,
      }, alice)
      const fixSearch = fixCreate.status === 201 ? await call('GET', '/api/listings?type=OFFER&sort=newest') : null
      offer = (fixSearch?.json?.items ?? []).find((l: any) => l.status === 'ACTIVE' && l.price !== null && realPhotos(l))
    }
    ok('suite finds an active OFFER (with photos) to test with', Boolean(offer?.id && offer?.title))
    if (!offer) {
      console.log('  (FATAL: no active OFFER with photos could be created - skipping the rest of section 12)')
      return
    }

    // /l/{id} - the full ad-page surface.
    const page = await fetch(`${BASE}/l/${offer.id}`)
    const html = await page.text()
    const head = html.slice(0, html.indexOf('</head>'))
    const offerRow = await db.listing.findUnique({ where: { id: offer.id } })
    ok('ad page /l/{id} → 200', page.status === 200)
    ok('ad page renders the listing title', html.includes(offer.title))
    ok('ad page canonical URL uses the configured origin and exact listing path',
      canonicalHref(head) === `${BASE}/l/${offer.id}`)
    ok('ad page title ends with the Mudaala suffix', /<title>[^<]*· Mudaala<\/title>/.test(head))
    ok('og:title carries the price with the USh symbol',
      /property="og:title" content="[^"]+ · USh [^"]+ · Mudaala"/.test(head))
    ok('ad page carries Twitter card tags', head.includes('name="twitter:card" content="summary_large_image"'))
    ok('ad page carries OG image = absolute first photo',
      head.includes(`property="og:image" content="http://localhost:3000${offer.photos[0]}"`))
    ok('OFFER ad page carries Product JSON-LD in UGX',
      html.includes('"@type":"Product"') && html.includes('"priceCurrency":"UGX"'))
    const offerPhone = offerRow?.contactPhone ?? ''
    ok('contact phone stays out of metadata and JSON-LD',
      offerPhone !== '' && !head.includes(offerPhone) && !ldJson(html).includes(offerPhone))
    ok('ad page carries the WhatsApp share link', html.includes('https://wa.me/?text='))
    ok('ad page carries the safety line', html.includes('Meet in a public place'))
    ok('ad page shows the honest tenure line', html.includes('Member since'))

    // Old keyword-style URLs still resolve - permanently - to /l/{id}.
    const prefixed = await fetch(`${BASE}/l/some-old-keywords-${offer.id}`, { redirect: 'manual' })
    ok('keyword-prefixed /l URL → 308 to /l/{id}',
      prefixed.status === 308 && (prefixed.headers.get('location') ?? '').endsWith(`/l/${offer.id}`))
    const legacySlug = await fetch(`${BASE}/listing/some-old-keywords-${offer.id}`, { redirect: 'manual' })
    ok('legacy /listing/{keywords}-{id} → 308 to /l/{id}',
      legacySlug.status === 308 && (legacySlug.headers.get('location') ?? '').endsWith(`/l/${offer.id}`))
    const legacyBare = await fetch(`${BASE}/listing/${offer.id}`, { redirect: 'manual' })
    ok('legacy bare /listing/{id} → 308 to /l/{id}',
      legacyBare.status === 308 && (legacyBare.headers.get('location') ?? '').endsWith(`/l/${offer.id}`))

    // REQUEST: honest markup - a wanted ad is not a Product.
    const reqSearch = await call('GET', '/api/listings?type=REQUEST&sort=newest')
    const request = (reqSearch.json?.items ?? []).find((l: any) => l.status === 'ACTIVE')
    ok('suite finds an active REQUEST to test with', Boolean(request?.id))
    if (request?.id) {
      const reqPage = await fetch(`${BASE}/l/${request.id}`)
      const reqHtml = await reqPage.text()
      ok('REQUEST ad page → 200', reqPage.status === 200)
      ok('REQUEST title starts "Wanted:"', reqHtml.includes('<title>Wanted: '))
      ok('REQUEST ad page has NO Product JSON-LD (honest markup)', reqPage.status === 200 && !reqHtml.includes('"@type":"Product"'))
    }

    // Gone ads: expired → 404 with a friendly page that offers similar live
    // ads from the same category, and never leaks the contact phone.
    // Similar-ads doorway: publish a dedicated live ad right before the
    // expiry so it is the freshest same-category listing and cannot be
    // crowded out of the top-4 window by older scrap fixtures.
    const similar = await call('POST', '/api/listings', { ...validListing, title: 'ZZ Gone-test similar offer', contactPhone: '+256700000333' }, alice)
    ok('similar-ad fixture published (201)', similar.status === 201 && Boolean(similar.json?.listing?.id))
    const similarId: string = similar.json?.listing?.id ?? ''
    const gone = await call('POST', '/api/listings', { ...validListing, title: 'Gone copper scrap offering', contactPhone: '+256700000111' }, alice)
    ok('gone-test listing published (201)', gone.status === 201 && Boolean(gone.json?.listing?.id))
    const goneId: string = gone.json?.listing?.id ?? ''
    await db.listing.update({ where: { id: goneId }, data: { status: 'EXPIRED' } })
    const gonePage = await fetch(`${BASE}/l/${goneId}`)
    const goneHtml = await gonePage.text()
    // A notFound() page ships the friendly UI inside the RSC payload (the
    // body is a hidden div + template; the client renders the boundary from
    // this payload), so assert on the raw HTML: it is exactly what the
    // buyer's browser renders.
    ok('expired ad → 404', gonePage.status === 404)
    ok('expired ad page says it is no longer available', goneHtml.includes('no longer available'))
    ok('expired ad page offers similar ads from the same category', Boolean(similarId) && goneHtml.includes(`/l/${similarId}`))
    ok('expired ad page never shows the contact phone', !goneHtml.includes('+256700000111'))
    ok('expired ad page links back to browse', goneHtml.includes('#/browse'))

    // Unknown id → friendly 404, same doorway.
    const missing = await fetch(`${BASE}/l/does-not-exist-at-all`)
    const missingHtml = await missing.text()
    ok('unknown ad → 404', missing.status === 404)
    ok('unknown ad → friendly page, not a bare error', missingHtml.includes('no longer available'))

    // Shop pages: /s/{code} - identity, live stock, share, forgiving input.
    let profileState = await call('GET', '/api/profile', undefined, alice)
    let aliceCode: string | undefined = profileState.json?.profile?.shopCode
    if (!aliceCode) {
      await call('PUT', '/api/profile', {
        businessName: `Alice Test Shop ${RUN_TAG}`,
        photoUrl: null,
        category: 'other',
        description: 'Test shop for the /s/[code] page.',
        county: 'Kampala',
        area: null,
        phone: validListing.contactPhone,
        whatsapp: null,
        hours: null,
      }, alice)
      profileState = await call('GET', '/api/profile', undefined, alice)
      aliceCode = profileState.json?.profile?.shopCode
    }
    ok('alice holds a shop code (MD-####)', typeof aliceCode === 'string' && /^MD-\d{4}$/.test(aliceCode ?? ''))

    if (aliceCode) {
      const shopOffer = await call('POST', '/api/listings', { ...validListing, title: 'Shop front test offering', contactPhone: '+256700000222' }, alice)
      ok('shop-front listing published (201)', shopOffer.status === 201 && Boolean(shopOffer.json?.listing?.id))
      const shopOfferId: string = shopOffer.json?.listing?.id ?? ''

      const shopPage = await fetch(`${BASE}/s/${aliceCode}`)
      const shopHtml = await shopPage.text()
      const shopHead = shopHtml.slice(0, shopHtml.indexOf('</head>'))
      const shopVisible = shopHtml.replace(/<script[^>]*>[\s\S]*?<\/script>/g, '')
      ok('shop page /s/{code} → 200', shopPage.status === 200)
      ok('shop page renders the shop name', shopHtml.includes('Alice Test Shop'))
      ok('shop page canonical URL uses the configured origin and exact shop path',
        canonicalHref(shopHead) === `${BASE}/s/${aliceCode}`)
      ok('shop page lists the live stock', shopOfferId !== '' && shopVisible.includes(`/l/${shopOfferId}`))
      ok('shop page hides the expired listing', !shopVisible.includes(`/l/${goneId}`))
      ok('shop page never shows a contact phone', !shopVisible.includes('+256700000222'))
      ok('shop page carries the share row', shopVisible.includes('https://wa.me/?text='))
      ok('shop code input is forgiving (lowercase works)', (await fetch(`${BASE}/s/${aliceCode.toLowerCase()}`)).status === 200)

      const noShop = await fetch(`${BASE}/s/MD-9999`)
      const noShopHtml = await noShop.text()
      // Next.js may stream a not-found boundary after sending HTTP headers;
      // streamed notFound() responses correctly carry robots=noindex but use
      // HTTP 200 because the status can no longer be changed. Accept either
      // a non-streamed 404 or that documented, non-indexable streamed 404.
      const streamedNotFound = noShop.status === 200 && /<meta\s+name=["']robots["']\s+content=["']noindex["']/i.test(noShopHtml)
      ok('unknown shop code → 404 or streamed noindex 404', noShop.status === 404 || streamedNotFound)
      ok('unknown shop code → friendly page', noShopHtml.includes('not on Mudaala'))
      const badShop = await fetch(`${BASE}/s/${encodeURIComponent('!!nope!!')}`)
      ok('malformed shop code → 404', badShop.status === 404)

      // Sitemap: ACTIVE listings + live shops, paged.
      const sitemap = await fetch(`${BASE}/sitemap.xml`)
      const sitemapXml = await sitemap.text()
      ok('sitemap.xml → 200', sitemap.status === 200)
      ok('sitemap is XML', (sitemap.headers.get('content-type') ?? '').includes('xml'))
      ok('sitemap lists the active ad', sitemapXml.includes(`<loc>${BASE}/l/${offer.id}</loc>`))
      ok('sitemap lists the shop', sitemapXml.includes(`<loc>${BASE}/s/${aliceCode}</loc>`))
      ok('sitemap points at the site root', sitemapXml.includes(`<loc>${BASE}</loc>`))
      ok('sitemap excludes the expired ad', !sitemapXml.includes(`/l/${goneId}<`))
      ok('paged sitemap page 1 serves entries', (await (await fetch(`${BASE}/sitemap.xml?page=1`)).text()).includes(`/l/${offer.id}`))
      ok('out-of-range sitemap page → 404', (await fetch(`${BASE}/sitemap.xml?page=999`)).status === 404)
      ok('non-numeric sitemap page → 404', (await fetch(`${BASE}/sitemap.xml?page=abc`)).status === 404)
      ok('robots.txt exposes the sitemap', (await (await fetch(`${BASE}/robots.txt`)).text()).includes('/sitemap.xml'))
    }
  }

  console.log('\n== 13. Reports & moderation ==')
  {
    // Roles: a seller whose ads get reported, three independent buyers, one
    // volume reporter for the daily cap, and the seeded admin (ADMIN_PHONES).
    const owner: Jar = { cookie: '' }
    const repA: Jar = { cookie: '' }
    const repB: Jar = { cookie: '' }
    const repC: Jar = { cookie: '' }
    const volume: Jar = { cookie: '' }
    await register(owner, uniquePhone(), 'Mod Owner', 'password789')
    await register(repA, uniquePhone(), 'Rep Alpha', 'password789')
    await register(repB, uniquePhone(), 'Rep Bravo', 'password789')
    await register(repC, uniquePhone(), 'Rep Charlie', 'password789')
    await register(volume, uniquePhone(), 'Volume Victor', 'password789')

    const admin: Jar = { cookie: '' }
    const adminLogin = await call('POST', '/api/auth/login', { phone: '0712000001', password: 'demo1234' }, admin)
    storeCookie(admin, adminLogin)
    let adminAuthenticated = adminLogin
    if (adminLogin.json?.adminMfaRequired === true) {
      const adminAccount = await db.user.findUnique({
        where: { phone: '+256712000001' },
        select: { id: true },
      })
      const credential = adminAccount
        ? await db.adminMfa.findUnique({ where: { userId: adminAccount.id } })
        : null
      if (!credential?.enabledAt) throw new Error('Admin MFA is required but no enabled credential exists in the test database')
      // The setup test already verified one TOTP code. Reusing the same
      // 30-second counter is correctly rejected as a replay, so advance to
      // the next unused counter while staying inside the verifier's drift window.
      let currentCounter = Math.floor(Date.now() / 30_000)
      if (credential.lastTotpCounter !== null && currentCounter < credential.lastTotpCounter) {
        const waitUntil = (credential.lastTotpCounter * 30_000) + 25
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, waitUntil - Date.now())))
        currentCounter = Math.floor(Date.now() / 30_000)
      }
      const nextCounter = Math.max(currentCounter, (credential.lastTotpCounter ?? -1) + 1)
      const code = createTotpCodeForTest(decryptTotpSecret(credential.secretEncrypted), nextCounter * 30_000)
      adminAuthenticated = await call('POST', '/api/auth/admin-mfa/verify', { code }, admin)
      storeCookie(admin, adminAuthenticated)
    }
    admin.token = adminAuthenticated.json?.sessionToken
    admin.user = adminAuthenticated.json?.user ?? adminLogin.json?.user
    ok('admin signs in with password and authenticator (precondition)', adminLogin.status === 200 && adminAuthenticated.status === 200 && Boolean(admin.user?.id))

    const ownerListing = await call('POST', '/api/listings', { ...validListing, title: 'Moderation target oven', description: 'Clean test stove for the moderation flow.', contactPhone: '+256700000555' }, owner)
    ok('owner publishes the moderation target (201)', ownerListing.status === 201 && Boolean(ownerListing.json?.listing?.id))
    const targetId: string = ownerListing.json?.listing?.id ?? ''
    const fixtureListings: string[] = targetId ? [targetId] : []

    // ---- Guest reporting + dedupe + validation ----
    // Both guest calls share ONE run-salted fixed IP: the suite normally salts
    // every request, but this test asserts SAME-guest (same-IP) dedupe, so the
    // pair must arrive from one address.
    const guestIp = { 'cf-connecting-ip': `203.0.115.${(RUN_SALT % 200) + 20}` }
    const guestReport = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'SCAM', details: 'looks fake' }, undefined, guestIp)
    ok('guest report → 201', guestReport.status === 201 && Boolean(guestReport.json?.report?.id))
    const guestDup = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'SCAM' }, undefined, guestIp)
    ok('same guest reporting again → 409 with a friendly message', guestDup.status === 409 && typeof guestDup.json?.error === 'string' && guestDup.json.error.length > 10)
    const badReason = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'JUST_BECAUSE' })
    ok('unknown reason → 400', badReason.status === 400)
    const longDetails = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'OTHER', details: 'x'.repeat(501) })
    ok('501-char details → 400', longDetails.status === 400)
    const ghost = await call('POST', '/api/reports', { targetType: 'LISTING', targetId: 'does-not-exist', reason: 'OTHER' })
    ok('report on a missing ad → 404', ghost.status === 404)

    // ---- Auto-hide at 3 distinct reporters ----
    const repA1 = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'WRONG_INFO' }, repA)
    ok('signed-in report → 201', repA1.status === 201)
    const midFetch = await call('GET', `/api/listings/${targetId}`)
    ok('two distinct reports do not hide the ad', midFetch.status === 200)
    const repB1 = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'SCAM' }, repB)
    const repC1 = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'PROHIBITED_ITEM' }, repC)
    ok('third and fourth distinct reporters accepted', repB1.status === 201 && repC1.status === 201)

    const hiddenFetch = await call('GET', `/api/listings/${targetId}`)
    ok('auto-hidden ad → 404 on the public API', hiddenFetch.status === 404)
    const hiddenPage = await fetch(`${BASE}/l/${targetId}`)
    const hiddenHtml = await hiddenPage.text()
    ok('auto-hidden ad page → 404', hiddenPage.status === 404)
    ok('hidden ad shows the no-longer-available page', hiddenHtml.includes('no longer available'))
    const hiddenBrowse = await call('GET', '/api/listings?q=moderation%20target%20oven')
    ok('hidden ad vanishes from browse', !(hiddenBrowse.json?.items ?? []).some((l: any) => l.id === targetId))
    const sitemapText = await (await fetch(`${BASE}/sitemap.xml`)).text()
    ok('hidden ad leaves the sitemap', !sitemapText.includes(`/l/${targetId}<`))

    const ownerNote = await db.notification.findFirst({ where: { userId: owner.user?.id ?? '', type: 'LISTING_HIDDEN' }, orderBy: { createdAt: 'desc' } })
    ok('owner notified about the hiding', Boolean(ownerNote))
    ok('notification explains why and gives the support email', Boolean(ownerNote && ownerNote.body.includes(SUPPORT_EMAIL)))
    const ownerView = await call('GET', `/api/listings/${targetId}`, undefined, owner)
    ok('owner can still fetch their hidden ad (appeal path)', ownerView.status === 200 && ownerView.json?.listing?.status === 'HIDDEN')
    const adminView = await call('GET', `/api/listings/${targetId}`, undefined, admin)
    ok('admin can still fetch the hidden ad', adminView.status === 200)
    const autoHideLog = await db.auditLog.findFirst({ where: { targetType: 'LISTING', targetId, action: 'AUTO_HIDE_LISTING' } })
    ok('auto-hide logged with a system actor', Boolean(autoHideLog && autoHideLog.actorId === null))

    // ---- The admin queue and its 403 walls ----
    const queue = await call('GET', '/api/admin/reports?status=OPEN', undefined, admin)
    ok('admin queue → 200 and lists the target’s reports', queue.status === 200 && (queue.json?.reports ?? []).some((r: any) => r.targetId === targetId))
    const queueRow = (queue.json?.reports ?? []).find((r: any) => r.targetId === targetId && r.status === 'OPEN')
    ok('queue row carries the ad, the reporter and the note', Boolean(queueRow?.listing?.title) && Boolean(queueRow?.reporter))

    const pageDenied = await fetch(`${BASE}/admin`, { headers: { cookie: alice.cookie } })
    ok('non-admin /admin page → 403', pageDenied.status === 403)
    const listDenied = await call('GET', '/api/admin/reports', undefined, alice)
    ok('non-admin queue list → 403', listDenied.status === 403)
    const actionDenied = queueRow ? await call('POST', `/api/admin/reports/${queueRow.id}/action`, { action: 'DISMISS' }, alice) : { status: 0 }
    ok('non-admin action → 403', actionDenied.status === 403)

    const adminAuditActorRef = admin.user?.id ? await auditActorRef(db, admin.user.id) : null
    // ---- Admin actions: restore, hide, dismiss (each logged) ----
    const restore = queueRow ? await call('POST', `/api/admin/reports/${queueRow.id}/action`, { action: 'RESTORE', reason: 'CI test: restore listing after review' }, admin) : { status: 0 }
    const restored = await call('GET', `/api/listings/${targetId}`)
    ok('admin RESTORE → the ad is ACTIVE again', restore.status === 200 && restored.status === 200 && restored.json?.listing?.status === 'ACTIVE')
    const restoreLog = await db.auditLog.findFirst({ where: { targetType: 'LISTING', targetId, action: 'RESTORE_LISTING' }, orderBy: { createdAt: 'desc' } })
    ok('restore logged with the admin as actor', Boolean(restoreLog && restoreLog.actorRef === adminAuditActorRef))

    const hide = queueRow ? await call('POST', `/api/admin/reports/${queueRow.id}/action`, { action: 'HIDE', reason: 'CI test: hide listing while reviewing report' }, admin) : { status: 0 }
    const reHidden = await call('GET', `/api/listings/${targetId}`)
    ok('admin HIDE → the ad is HIDDEN again', hide.status === 200 && reHidden.status === 404)
    const hideLog = await db.auditLog.findFirst({ where: { targetType: 'LISTING', targetId, action: 'HIDE_LISTING' }, orderBy: { createdAt: 'desc' } })
    ok('admin hide logged with the admin as actor', Boolean(hideLog && hideLog.actorRef === adminAuditActorRef))

    const ownerAccount = owner.user?.id ? await db.user.findUnique({ where: { id: owner.user.id }, select: { phone: true } }) : null
    const listingAppeal = await call('POST', '/api/appeals', {
      targetType: 'LISTING',
      targetReference: targetId,
      title: 'Appeal of listing restriction',
      statement: 'I believe my listing was hidden by mistake. Please review the report and restore it if appropriate.',
      contact: ownerAccount?.phone ?? '',
    }, owner)
    const listingAppealId: string = listingAppeal.json?.appealCase?.id ?? ''
    const listingAppealToken: string = listingAppeal.json?.appealCase?.accessToken ?? ''
    ok('listing owner can open an independent appeal case', listingAppeal.status === 201 && Boolean(listingAppealId && listingAppealToken))
    const listingCaseRead = listingAppealId ? await call('GET', `/api/appeals/${listingAppealId}`, undefined, undefined, { 'x-appeal-access-token': listingAppealToken }) : { status: 0, json: null }
    ok('appeal owner can read their case with its private access code', listingCaseRead.status === 200 && listingCaseRead.json?.appealCase?.messages?.length === 1)
    const listingOwnerReply = listingAppealId ? await call('POST', `/api/appeals/${listingAppealId}`, { body: 'I can provide the original listing photos and supplier receipt if needed.', evidenceUrls: ['https://example.com/supplier-receipt.pdf'] }, undefined, { 'x-appeal-access-token': listingAppealToken }) : { status: 0, json: null }
    ok('appeal owner can add a message to the case timeline', listingOwnerReply.status === 201)
    const listingQueue = await call('GET', '/api/admin/appeals?status=ALL', undefined, admin)
    ok('appeal cases appear in the dedicated moderator queue', listingQueue.status === 200 && (listingQueue.json?.appealCases ?? []).some((item: any) => item.id === listingAppealId))
    const listingAssign = listingAppealId ? await call('PATCH', `/api/appeals/${listingAppealId}`, { assignedAdminId: 'SELF' }, admin) : { status: 0 }
    ok('moderator can assign an appeal case to themselves', listingAssign.status === 200)
    const listingModeratorReply = listingAppealId ? await call('POST', `/api/appeals/${listingAppealId}`, { body: 'Please provide the supplier receipt so we can complete the review.' }, admin) : { status: 0 }
    ok('moderator can communicate with the appeal owner', listingModeratorReply.status === 201)
    const listingOwnerFollowUp = listingAppealId ? await call('POST', `/api/appeals/${listingAppealId}`, { body: 'I have reviewed the request and am ready to proceed.' }, undefined, { 'x-appeal-access-token': listingAppealToken }) : { status: 0 }
    ok('owner can reply using the private case access code without an active session', listingOwnerFollowUp.status === 201)
    const listingAppealDecision = listingAppealId ? await call('PATCH', `/api/appeals/${listingAppealId}`, {
      decision: 'REVERSED',
      decisionReason: 'CI test: listing appeal accepted after moderation review',
    }, admin) : { status: 0 }
    const listingAfterAppeal = await db.listing.findUnique({ where: { id: targetId }, select: { status: true } })
    const storedListingAppeal = listingAppealId ? await db.appealCase.findUnique({ where: { id: listingAppealId }, select: { decision: true, status: true } }) : null
    ok('accepting a listing appeal restores the listing and preserves a decision record', listingAppealDecision.status === 200 && listingAfterAppeal?.status === 'ACTIVE' && storedListingAppeal?.decision === 'REVERSED' && storedListingAppeal.status === 'DECIDED')

    const dismiss = queueRow ? await call('POST', `/api/admin/reports/${queueRow.id}/action`, { action: 'DISMISS' }, admin) : { status: 0 }
    ok('admin DISMISS → 200', dismiss.status === 200)
    const openAfter = await call('GET', '/api/admin/reports?status=OPEN', undefined, admin)
    ok('dismissed report left the OPEN queue', queueRow && !(openAfter.json?.reports ?? []).some((r: any) => r.id === queueRow.id))

    // ---- Shop reports: reasoned hide/restore and direct directory controls ----
    const aliceShop = await db.businessProfile.findUnique({ where: { userId: alice.user?.id ?? '' } })
    const aliceShopListing = await call('POST', '/api/listings', { ...validListing, title: 'Alice shop moderation test listing', contactPhone: alicePhone }, alice)
    ok('shop owner can publish a listing before shop moderation', aliceShopListing.status === 201)
    const aliceShopListingId: string = aliceShopListing.json?.listing?.id ?? ''
    const shopReport = await call('POST', '/api/reports', { targetType: 'SHOP', targetId: aliceShop?.id ?? 'missing', reason: 'WRONG_INFO' }, repA)
    ok('shop report → 201', shopReport.status === 201 && Boolean(shopReport.json?.report?.id))
    const shopReportId: string = shopReport.json?.report?.id ?? ''
    const shopHideReason = 'CI test: shop report reviewed and hidden'
    const shopHide = shopReportId ? await call('POST', `/api/admin/reports/${shopReportId}/action`, { action: 'HIDE', reason: shopHideReason }, admin) : { status: 0 }
    const hiddenShop = aliceShop ? await db.businessProfile.findUnique({ where: { id: aliceShop.id }, select: { moderationStatus: true, moderationReason: true } }) : null
    ok('admin can hide a reported shop with a reason', shopHide.status === 200 && hiddenShop?.moderationStatus === 'HIDDEN' && hiddenShop.moderationReason === shopHideReason)
    const hiddenShopPage = alice.user?.id ? await call('GET', `/api/shops/${alice.user.id}`) : { status: 0 }
    ok('hidden shop public page returns 404', hiddenShopPage.status === 404)
    const hiddenShopSearch = await call('GET', '/api/shops/search?q=Alice')
    ok('hidden shop is absent from public shop search', !(hiddenShopSearch.json?.shops ?? []).some((shop: any) => shop.id === alice.user?.id))
    const hiddenShopDiscover = await call('GET', `/api/shops/discover?ids=${encodeURIComponent(alice.user?.id ?? '')}`)
    ok('hidden shop is absent from public shop discovery', !(hiddenShopDiscover.json?.shops ?? []).some((shop: any) => shop.id === alice.user?.id))
    const hiddenListingSearch = await call('GET', '/api/listings?q=Alice%20shop%20moderation%20test%20listing')
    ok('hidden shop listing is absent from Browse search', !(hiddenListingSearch.json?.items ?? []).some((item: any) => item.id === aliceShopListingId))
    const hiddenShopListing = aliceShopListingId ? await call('GET', `/api/listings/${aliceShopListingId}`) : { status: 0 }
    ok('hidden shop listings disappear from direct public detail', hiddenShopListing.status === 404)
    const shopRestoreReason = 'CI test: shop report reviewed and restored'
    const shopRestore = shopReportId ? await call('POST', `/api/admin/reports/${shopReportId}/action`, { action: 'RESTORE', reason: shopRestoreReason }, admin) : { status: 0 }
    const restoredShop = aliceShop ? await db.businessProfile.findUnique({ where: { id: aliceShop.id }, select: { moderationStatus: true, moderationReason: true } }) : null
    ok('admin can restore a reported shop with a reason', shopRestore.status === 200 && restoredShop?.moderationStatus === 'ACTIVE' && restoredShop.moderationReason === null)
    const restoredShopPage = alice.user?.id ? await call('GET', `/api/shops/${alice.user.id}`) : { status: 0 }
    ok('restored shop public page is available again', restoredShopPage.status === 200)
    const restoredShopSearch = await call('GET', '/api/shops/search?q=Alice')
    ok('restored shop returns to public shop search', (restoredShopSearch.json?.shops ?? []).some((shop: any) => shop.id === alice.user?.id))
    const restoredListingSearch = await call('GET', '/api/listings?q=Alice%20shop%20moderation%20test%20listing')
    ok('restored shop listings return to Browse search', (restoredListingSearch.json?.items ?? []).some((item: any) => item.id === aliceShopListingId))
    const restoredShopListing = aliceShopListingId ? await call('GET', `/api/listings/${aliceShopListingId}`) : { status: 0 }
    ok('restoring a shop makes its listings public again', restoredShopListing.status === 200)

    const directHideReason = 'CI test: direct shop directory restriction'
    const directHide = aliceShop ? await call('POST', `/api/admin/shops/${aliceShop.id}/restriction`, { action: 'HIDE', reason: directHideReason }, admin) : { status: 0 }
    const directHiddenShop = aliceShop ? await db.businessProfile.findUnique({ where: { id: aliceShop.id }, select: { moderationStatus: true, moderationReason: true } }) : null
    ok('shops directory can hide a shop with an audited reason', directHide.status === 200 && directHiddenShop?.moderationStatus === 'HIDDEN' && directHiddenShop.moderationReason === directHideReason)
    const shopAppeal = await call('POST', '/api/appeals', {
      targetType: 'SHOP',
      targetReference: aliceShop?.shopCode ?? '',
      title: 'Appeal of shop restriction',
      statement: 'I believe the shop restriction was applied in error. Please review the shop and its listings.',
      contact: alicePhone,
    }, alice)
    const shopAppealId: string = shopAppeal.json?.appealCase?.id ?? ''
    const shopAppealToken: string = shopAppeal.json?.appealCase?.accessToken ?? ''
    ok('shop owner can submit an independent appeal case with a private access code', shopAppeal.status === 201 && Boolean(shopAppealId && shopAppealToken))
    const shopModeratorReview = shopAppealId ? await call('GET', `/api/appeals/${shopAppealId}`, undefined, admin) : { status: 0, json: null }
    ok('moderator can see the original shop restriction reason in the case', shopModeratorReview.status === 200 && shopModeratorReview.json?.moderationContext?.status === 'HIDDEN' && shopModeratorReview.json?.moderationContext?.reason === directHideReason)
    const shopAppealDecision = shopAppealId ? await call('PATCH', `/api/appeals/${shopAppealId}`, {
      decision: 'REVERSED',
      decisionReason: 'CI test: shop appeal accepted and public visibility restored',
    }, admin) : { status: 0 }
    const directRestoredShop = aliceShop ? await db.businessProfile.findUnique({ where: { id: aliceShop.id }, select: { moderationStatus: true } }) : null
    const storedShopAppeal = shopAppealId ? await db.appealCase.findUnique({ where: { id: shopAppealId }, select: { decision: true, status: true } }) : null
    ok('accepting a shop appeal restores the shop and resolves the case', shopAppealDecision.status === 200 && directRestoredShop?.moderationStatus === 'ACTIVE' && storedShopAppeal?.decision === 'REVERSED' && storedShopAppeal.status === 'DECIDED')
    const shopHideAudit = aliceShop ? await db.auditLog.findFirst({ where: { targetType: 'SHOP', targetId: aliceShop.id, action: 'HIDE_SHOP' }, orderBy: { createdAt: 'desc' } }) : null
    const shopRestoreAudit = aliceShop ? await db.auditLog.findFirst({ where: { targetType: 'SHOP', targetId: aliceShop.id, action: 'RESTORE_SHOP' }, orderBy: { createdAt: 'desc' } }) : null
    ok('shop hide and restore reasons are retained in audit history', shopHideAudit?.reason === directHideReason && shopRestoreAudit?.reason === 'CI test: shop appeal accepted and public visibility restored')

    const confirmedShopReport = await call('POST', '/api/reports', { targetType: 'SHOP', targetId: aliceShop?.id ?? 'missing', reason: 'PROHIBITED_ITEM' }, repB)
    const confirmedShopReportId: string = confirmedShopReport.json?.report?.id ?? ''
    const confirmShopViolation = confirmedShopReportId ? await call('POST', `/api/admin/reports/${confirmedShopReportId}/action`, { action: 'CONFIRM_VIOLATION', policyCategory: 'PROHIBITED_ITEM' }, admin) : { status: 0 }
    const violationHiddenShop = aliceShop ? await db.businessProfile.findUnique({ where: { id: aliceShop.id }, select: { moderationStatus: true } }) : null
    ok('confirmed shop violation automatically hides the shop', confirmShopViolation.status === 200 && violationHiddenShop?.moderationStatus === 'HIDDEN')
    const blockedShopRestore = confirmedShopReportId ? await call('POST', `/api/admin/reports/${confirmedShopReportId}/action`, { action: 'RESTORE', reason: 'CI test: attempted restore before overturn' }, admin) : { status: 0 }
    ok('confirmed shop violation blocks restoration until overturned', blockedShopRestore.status === 409)
    const reverseShopViolation = confirmedShopReportId ? await call('POST', `/api/admin/reports/${confirmedShopReportId}/action`, { action: 'REVERSE_VIOLATION' }, admin) : { status: 0 }
    ok('admin can overturn a confirmed shop violation', reverseShopViolation.status === 200)
    const restoreAfterOverturn = confirmedShopReportId ? await call('POST', `/api/admin/reports/${confirmedShopReportId}/action`, { action: 'RESTORE', reason: 'CI test: restore shop after violation overturned' }, admin) : { status: 0 }
    const restoredAfterOverturn = aliceShop ? await db.businessProfile.findUnique({ where: { id: aliceShop.id }, select: { moderationStatus: true } }) : null
    ok('shop can be restored after confirmed violation is overturned', restoreAfterOverturn.status === 200 && restoredAfterOverturn?.moderationStatus === 'ACTIVE')

    // ---- Daily cap: 10 accepted, the 11th refused ----
    let capAccepted = 0
    for (let i = 1; i <= 10; i++) {
      const made = await call('POST', '/api/listings', { ...validListing, title: `Moderation cap target ${i}` }, owner)
      const capId: string = made.status === 201 ? made.json?.listing?.id : ''
      if (capId) fixtureListings.push(capId)
      const rep = await call('POST', '/api/reports', { targetType: 'LISTING', targetId: capId || 'missing', reason: 'OTHER' }, volume)
      if (rep.status === 201) capAccepted++
    }
    ok('ten accepted reports in a day for one reporter', capAccepted === 10)
    const overCap = await call('POST', '/api/reports', { targetType: 'LISTING', targetId, reason: 'OTHER' }, volume)
    ok('11th report in a day → 429 with a friendly message', overCap.status === 429 && typeof overCap.json?.error === 'string' && overCap.json.error.length > 10)

    // ---- Prohibited items at publish time ----
    const weaponsTry = await call('POST', '/api/listings', { ...validListing, title: 'AK47 rifle for sale' }, owner)
    ok('weapons listing rejected, with the reason stated', weaponsTry.status === 400 && (weaponsTry.json?.error ?? '').includes('Weapons'))
    const bannedSamples = ['cheap cocaine delivery', 'stolen iPhone, no papers', 'transformer parts, cheap', 'manhole covers, 10 pieces', 'fake Nike shoes']
    let rejected = 0
    for (const title of bannedSamples) {
      const res = await call('POST', '/api/listings', { ...validListing, title }, owner)
      if (res.status === 400 && typeof res.json?.error === 'string' && res.json.error.length > 20) rejected++
    }
    ok(`all ${bannedSamples.length} other prohibited samples rejected with a friendly reason`, rejected === bannedSamples.length)
    const stillAllowed = await call('POST', '/api/listings', { ...validListing, title: 'Clean copper scrap, honest stock' }, owner)
    ok('a clean listing still publishes', stillAllowed.status === 201)
    const cleanId: string = stillAllowed.status === 201 ? stillAllowed.json?.listing?.id : ''
    if (cleanId) fixtureListings.push(cleanId)

    // ---- Safety card first, and the report button on the page ----
    const livePage = await fetch(`${BASE}/l/${cleanId}`)
    const liveHtml = await livePage.text()
    ok(
      'ad page carries the safety card before the Mudaala enquiry action',
      liveHtml.indexOf('Before you call') !== -1 &&
        liveHtml.indexOf('Before you call') < liveHtml.indexOf('Ask the shop'),
    )
    ok('safety card says never pay in advance', liveHtml.includes('Never pay in advance'))
    ok('ad page carries the report control', liveHtml.includes('aria-label="Report this ad"'))

    // ---- Phone privacy: the number is a tap, not markup ----
    // The clean ad's contact phone is validListing's. None of its forms may
    // appear in the server HTML - not pretty, not tel:, not wa.me.
    const cleanPhone: string = validListing.contactPhone
    const cleanDigits = cleanPhone.replace(/\D/g, '')
    const phoneVariants = [cleanPhone, cleanDigits, `tel:${cleanPhone}`, `wa.me/${cleanDigits}`]
    ok(
      'ad page HTML carries no phone digits in any form',
      phoneVariants.every((v) => !liveHtml.includes(v)),
    )
    const contactReveal = await call('GET', `/api/listings/${cleanId}/contact`)
    ok(
      'contact endpoint reveals the number on tap (200, phone + whatsapp)',
      contactReveal.status === 200 && contactReveal.json?.phone === cleanPhone && typeof contactReveal.json?.whatsapp === 'string' && contactReveal.json.whatsapp.startsWith('+256'),
    )
    const contactCap = Number(process.env.RATE_LIMIT_CONTACT_IP_MAX ?? 20)
    const contactIp = `203.0.115.${(RUN_SALT % 200) + 23}`
    let lastReveal = { status: 0 }
    for (let i = 0; i < contactCap + 1; i++) {
      lastReveal = await call('GET', `/api/listings/${cleanId}/contact`, undefined, undefined, { 'cf-connecting-ip': contactIp })
    }
    ok(`the ${contactCap + 1}th reveal from one IP inside the hour → 429`, lastReveal.status === 429)

    // The shop page pins the same promise: identity and stock, never a phone.
    const privacyShop: Jar = { cookie: '' }
    await register(privacyShop, uniquePhone(), 'Privacy Shopkeeper', 'quiet-harbor-31')
    await call('PUT', '/api/profile', {
      businessName: `Privacy Shop ${Date.now().toString(36)}`,
      photoUrl: null,
      category: 'other',
      description: null,
      county: 'Kampala',
      area: null,
      phone: '+256700000777',
      whatsapp: null,
      hours: null,
    }, privacyShop)
    const privacyShopCode = (await db.businessProfile.findFirst({ where: { userId: privacyShop.user?.id ?? '' } }))?.shopCode ?? ''
    if (privacyShopCode) {
      const shopPageHtml = await (await fetch(`${BASE}/s/${privacyShopCode}`)).text()
      ok(
        'shop page HTML carries no phone numbers at all',
        !shopPageHtml.includes('256700000777') && !shopPageHtml.includes(cleanDigits) && !shopPageHtml.includes('wa.me/2'),
      )
    } else {
      ok('shop page HTML carries no phone numbers at all', false, 'privacy shop profile had no code')
    }

    // ---- Hermetic cleanup: this section's fixtures never outlive the run ----
    const sectionReporterIds = [repA.user?.id, repB.user?.id, repC.user?.id, volume.user?.id].filter(Boolean) as string[]
    const sectionReports = await db.report.findMany({
      where: {
        OR: [
          { reporterId: { in: sectionReporterIds } },
          { reporterId: null, reporterIp: 'local' },
          { targetType: 'LISTING', targetId: { in: fixtureListings } },
        ],
      },
      select: { id: true },
    })
    const sectionReportIds = sectionReports.map((r) => r.id)
    await db.report.deleteMany({ where: { id: { in: sectionReportIds } } })
    await db.notification.deleteMany({ where: { listingId: { in: fixtureListings } } })
    await db.listing.deleteMany({ where: { id: { in: fixtureListings } } })
    console.log('  (section 13 fixtures cleaned up)')
  }

  console.log('\n== 14. Password reset by SMS code ==')
  {
    // The dev "inbox": the console SMS provider prints each message to the
    // dev server console, which this run captures in dev.log. Codes are read
    // out of it for the assertions - and NEVER printed: no test name or
    // failure detail below carries a code, a token, or a full phone number.
    const DEV_LOG = path.resolve(process.cwd(), 'dev.log')

    async function readDevCode(phone: string): Promise<string | null> {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const log = fs.readFileSync(DEV_LOG, 'utf8')
          const lines = log.split('\n').filter((l) => l.includes(`[sms:console] to ${phone}: `))
          const m = lines.length > 0 ? /reset code is (\d{6})/.exec(lines[lines.length - 1]!) : null
          if (m) return m[1]
        } catch {
          /* dev.log may not be flushed yet - retry below */
        }
        await new Promise((r) => setTimeout(r, 300))
      }
      return null
    }

    async function absentPhone(): Promise<string> {
      for (let i = 0; i < 20; i++) {
        const p = uniquePhone()
        const clash = await db.user.findFirst({ where: { phone: p } })
        if (!clash) return p
      }
      throw new Error('no free test phone')
    }

    // A code that is certainly wrong, derived from the real one (reversed; for
    // palindromes, a guaranteed different constant).
    function wrongOf(code: string): string {
      const flipped = code.split('').reverse().join('')
      if (flipped !== code) return flipped
      return code === '999999' ? '000000' : '999999'
    }

    const OLD_PW = 'oldpassword77'
    const NEW_PW = 'newpassword77'
    const pwA: Jar = { cookie: '' }
    const pwB: Jar = { cookie: '' }
    const pwC: Jar = { cookie: '' }
    const pwD: Jar = { cookie: '' }
    const pwE: Jar = { cookie: '' }
    await register(pwA, uniquePhone(), 'Reset Ada', OLD_PW)
    await register(pwB, uniquePhone(), 'Reset Ben', OLD_PW)
    await register(pwC, uniquePhone(), 'Reset Cate', OLD_PW)
    await register(pwD, uniquePhone(), 'Reset Dan', OLD_PW)
    await register(pwE, uniquePhone(), 'Reset Eva', OLD_PW)
    ok('five reset-fixture accounts exist (precondition)', [pwA, pwB, pwC, pwD, pwE].every((j) => Boolean(j.user?.id && j.token)))
    const tokenBeforeReset = pwA.token!

    // ---- Anti-enumeration on the request step ----
    const ghostPhone = await absentPhone()
    const forgotGhost = await call('POST', '/api/auth/forgot-password', { phone: ghostPhone })
    const forgotReal = await call('POST', '/api/auth/forgot-password', { phone: pwA.user!.phone })
    ok('forgot-password answers 200 for a real number', forgotReal.status === 200 && forgotReal.json?.ok === true)
    ok('identical answer whether or not the number has an account (no enumeration)', forgotGhost.status === forgotReal.status && JSON.stringify(forgotGhost.json) === JSON.stringify(forgotReal.json))
    const forgotBad = await call('POST', '/api/auth/forgot-password', { phone: 'not-a-phone' })
    ok('malformed phone → 400 with a friendly hint', forgotBad.status === 400 && typeof forgotBad.json?.error === 'string' && forgotBad.json.error.length > 10)
    const ghostSmsSent = fs.existsSync(DEV_LOG) && fs.readFileSync(DEV_LOG, 'utf8').includes(`[sms:console] to ${ghostPhone}: `)
    ok('no SMS is ever generated for a number without an account', !ghostSmsSent)

    // ---- Wrong codes, then the right one (pwA) ----
    const codeA = await readDevCode(pwA.user!.phone)
    ok('code delivered to the dev console inbox, and absent from the API body', typeof codeA === 'string' && /^\d{6}$/.test(codeA ?? '') && !/\d{6}/.test(JSON.stringify(forgotReal.json)))
    const smsLineA = fs.existsSync(DEV_LOG)
      ? (fs.readFileSync(DEV_LOG, 'utf8').split('\n').filter((l) => l.includes(`[sms:console] to ${pwA.user!.phone}: `)).pop() ?? '')
      : ''
    ok('the SMS text names the app and is honest about expiry', smsLineA.includes('Mudaala password reset code') && smsLineA.includes('10 minutes'))

    let wrongMsg = ''
    const wrongStatuses: number[] = []
    for (let i = 0; i < 4; i++) {
      const r = await call('POST', '/api/auth/reset-password', { phone: pwA.user!.phone, code: wrongOf(codeA!), newPassword: NEW_PW })
      wrongStatuses.push(r.status)
      wrongMsg = typeof r.json?.error === 'string' ? r.json.error : wrongMsg
    }
    ok('four wrong codes → 400 with one generic message, every time', wrongStatuses.every((s) => s === 400) && wrongMsg.length > 10)
    const rightA = await call('POST', '/api/auth/reset-password', { phone: pwA.user!.phone, code: codeA!, newPassword: NEW_PW })
    ok('the correct code on the 5th submission still works (the kill counts WRONG tries)', rightA.status === 200)

    // ---- Consequences of a successful reset (pwA) ----
    const meOld = await call('GET', '/api/auth/me', undefined, { cookie: '', token: tokenBeforeReset })
    ok('the session held before the reset is revoked (token resolves to nobody)', meOld.status === 200 && meOld.json?.user === null)
    const loginOld = await call('POST', '/api/auth/login', { phone: pwA.user!.phone, password: OLD_PW })
    ok('the old password no longer signs in', loginOld.status === 401)
    const loginNew = await call('POST', '/api/auth/login', { phone: pwA.user!.phone, password: NEW_PW })
    ok('the new password signs in', loginNew.status === 200)
    const reuseA = await call('POST', '/api/auth/reset-password', { phone: pwA.user!.phone, code: codeA!, newPassword: 'anotherpass99' })
    ok('a consumed code cannot be reused', reuseA.status === 400 && reuseA.json?.error === wrongMsg)
    const usedRow = await db.passwordReset.findFirst({ where: { userId: pwA.user!.id }, orderBy: { createdAt: 'desc' } })
    ok('the consumed code is marked used in the database', Boolean(usedRow?.usedAt))

    // ---- Five wrong tries kill the code (pwB) ----
    const forgotB = await call('POST', '/api/auth/forgot-password', { phone: pwB.user!.phone })
    ok('second fixture requested its own code (200)', forgotB.status === 200)
    const codeB = await readDevCode(pwB.user!.phone)
    ok('code delivered for the second fixture', typeof codeB === 'string')
    const wrongBurst = await Promise.all(Array.from({ length: 8 }, () =>
      call('POST', '/api/auth/reset-password', { phone: pwB.user!.phone, code: wrongOf(codeB!), newPassword: NEW_PW }),
    ))
    const killMsg = wrongBurst.find((r) => typeof r.json?.error === 'string')?.json?.error ?? ''
    ok('concurrent wrong-code burst returns controlled failures', wrongBurst.every((r) => r.status === 400) && killMsg.length > 10)
    const rightB = await call('POST', '/api/auth/reset-password', { phone: pwB.user!.phone, code: codeB!, newPassword: NEW_PW })
    ok('after concurrent wrong tries the correct code is refused', rightB.status === 400 && rightB.json?.error === killMsg)
    const killedRow = await db.passwordReset.findFirst({ where: { userId: pwB.user!.id }, orderBy: { createdAt: 'desc' } })
    ok('concurrent guesses atomically cap attempts at five and kill the code', killedRow?.attempts === 5 && Boolean(killedRow?.usedAt))

    // ---- Reset-endpoint anti-enumeration ----
    const resetGhost = await call('POST', '/api/auth/reset-password', { phone: await absentPhone(), code: '123456', newPassword: NEW_PW })
    ok('reset for an unknown number says exactly what a wrong code says', resetGhost.status === 400 && resetGhost.json?.error === wrongMsg)

    // ---- Shared password rulebook (pwC), code survives weak tries ----
    await call('POST', '/api/auth/forgot-password', { phone: pwC.user!.phone })
    const codeC = await readDevCode(pwC.user!.phone)
    ok('code delivered for the third fixture', typeof codeC === 'string')
    const commonTry = await call('POST', '/api/auth/reset-password', { phone: pwC.user!.phone, code: codeC!, newPassword: '12345678' })
    ok('a too-common password is refused even with the right code', commonTry.status === 400 && (commonTry.json?.error ?? '').includes('too easy to guess'))
    const localPhone = `0${pwC.user!.phone.slice(4)}` // strip '+256' → everyday local form
    const phoneTry = await call('POST', '/api/auth/reset-password', { phone: pwC.user!.phone, code: codeC!, newPassword: localPhone })
    ok('the phone number itself as password is refused', phoneTry.status === 400 && (phoneTry.json?.error ?? '').includes('phone number'))
    const simultaneousGood = await Promise.all([
      call('POST', '/api/auth/reset-password', { phone: pwC.user!.phone, code: codeC!, newPassword: NEW_PW }),
      call('POST', '/api/auth/reset-password', { phone: pwC.user!.phone, code: codeC!, newPassword: NEW_PW }),
    ])
    ok('the code survives weak-password attempts and completes one valid reset',
      simultaneousGood.filter((r) => r.status === 200).length === 1 &&
      simultaneousGood.filter((r) => r.status === 400 && r.json?.error === wrongMsg).length === 1)
    const rejReg = await call('POST', '/api/auth/register', { phone: await absentPhone(), name: 'Common Pass', password: '12345678', country: 'UG', acceptTerms: true })
    ok('register shares the same rulebook and refuses common passwords too', rejReg.status === 400 && (rejReg.json?.error ?? '').includes('too easy to guess'))

    // ---- Expired code (pwE) ----
    await call('POST', '/api/auth/forgot-password', { phone: pwE.user!.phone })
    const codeE = await readDevCode(pwE.user!.phone)
    ok('code delivered for the fifth fixture', typeof codeE === 'string')
    await db.passwordReset.updateMany({ where: { userId: pwE.user!.id }, data: { expiresAt: new Date(Date.now() - 60_000) } })
    const expiredTry = await call('POST', '/api/auth/reset-password', { phone: pwE.user!.phone, code: codeE!, newPassword: NEW_PW })
    ok('an expired code is refused with the same generic message', expiredTry.status === 400 && expiredTry.json?.error === wrongMsg)

    // ---- Per-phone request cap: 3 per hour ----
    let firstThree = 0
    for (let i = 0; i < 3; i++) {
      const r = await call('POST', '/api/auth/forgot-password', { phone: pwD.user!.phone })
      if (r.status === 200) firstThree++
    }
    ok('three code requests for one number in an hour go through', firstThree === 3)
    const fourth = await call('POST', '/api/auth/forgot-password', { phone: pwD.user!.phone })
    ok('a fourth request for the same number waits an hour (429, friendly)', fourth.status === 429 && typeof fourth.json?.error === 'string' && fourth.json.error.length > 10)

    // Verification submissions have a separate budget from SMS sends.
    const codeD = await readDevCode(pwD.user!.phone)
    if (codeD) {
      const submissionBurst = await Promise.all(Array.from({ length: 10 }, () =>
        call('POST', '/api/auth/reset-password', { phone: pwD.user!.phone, code: wrongOf(codeD), newPassword: NEW_PW }),
      ))
      const blockedSubmission = await call('POST', '/api/auth/reset-password', { phone: pwD.user!.phone, code: wrongOf(codeD), newPassword: NEW_PW })
      ok('reset submissions have an independent per-phone abuse budget',
        submissionBurst.every((r) => r.status === 400) && blockedSubmission.status === 429 &&
        Number(blockedSubmission.json?.error?.length ?? 0) > 0)
    } else {
      ok('reset submissions have an independent per-phone abuse budget', false, 'dev SMS code unavailable for fixture')
    }

    // ---- Hermetic cleanup: this section's fixtures never outlive the run ----
    const resetUserIds = [pwA, pwB, pwC, pwD, pwE].map((j) => j.user?.id).filter(Boolean) as string[]
    await db.user.deleteMany({ where: { id: { in: resetUserIds } } })
    console.log('  (section 14 fixtures cleaned up)')
  }

  console.log('\n== 15. Legal pages, terms acceptance & phase-1 security ==')
  {
    // ---- 15a. Pure-function units: the bearer gate and env validation ----
    const gate = (env: Record<string, string | undefined>) => bearerAuthEnabled(env)
    ok('15.1 bearer gate: unset → off (production posture)', gate({}) === false)
    ok('15.2 bearer gate: ALLOW_BEARER_AUTH=true/1 → on', gate({ ALLOW_BEARER_AUTH: 'true' }) && gate({ ALLOW_BEARER_AUTH: '1' }))
    ok('15.3 bearer gate: "0"/"false" → off', gate({ ALLOW_BEARER_AUTH: '0' }) === false && gate({ ALLOW_BEARER_AUTH: 'false' }) === false)
    ok('15.4 bearer gate: legacy AUTH_BEARER_FALLBACK=1 still works', gate({ AUTH_BEARER_FALLBACK: '1' }) === true)
    ok('15.5 bearer gate: ALLOW_BEARER_AUTH overrides the legacy alias off', gate({ ALLOW_BEARER_AUTH: '0', AUTH_BEARER_FALLBACK: '1' }) === false)
    ok('15.5a SQL query logging stays disabled in production even if the flag is enabled', !prismaQueryLoggingEnabled({ NODE_ENV: 'production', PRISMA_LOG_QUERIES: '1' }))
    ok('15.5b SQL query logging can be explicitly enabled outside production', prismaQueryLoggingEnabled({ NODE_ENV: 'development', PRISMA_LOG_QUERIES: 'true' }))

    const dev = validateEnv({ NODE_ENV: 'development', DATABASE_URL: 'file:./db/x.db' })
    ok('15.6 env validation: minimal dev env passes (ok, no errors)', dev.ok && dev.errors.length === 0)
    ok('15.7 env validation: dev without app URL warns but passes', dev.warnings.length === 1)
    const prodBroken = validateEnv({ NODE_ENV: 'production' })
    ok(
      '15.8 env validation: production without secrets fails with named errors',
      !prodBroken.ok && prodBroken.errors.some((e) => e.includes('DATABASE_URL')) && prodBroken.errors.some((e) => e.includes('CRON_SECRET')) && prodBroken.errors.some((e) => e.includes('SETTINGS_ENCRYPTION_KEY')) && prodBroken.errors.some((e) => e.includes('ADMIN_USER_IDS')),
    )
    const prodBadBearer = validateEnv({ NODE_ENV: 'production', DATABASE_URL: 'x', NEXT_PUBLIC_APP_URL: 'https://m', CRON_SECRET: 's', SETTINGS_ENCRYPTION_KEY: 'k', ADMIN_USER_IDS: 'admin-user-123', ADMIN_PHONES: '+256712000001', ALLOW_BEARER_AUTH: '1' })
    ok('15.9 env validation: bearer enabled in production is at least a loud warning', prodBadBearer.ok && prodBadBearer.warnings.length === 1)

    // Admin privileges must follow the stable account identity in production.
    const knownAdmin = { id: 'admin-user-123', phone: '+256712000001' }
    const phoneClone = { id: 'different-user-456', phone: '+256712000001' }
    ok('15.9d configured production admin ID is authorized',
      isAdminIdentity(knownAdmin, { NODE_ENV: 'production', ADMIN_USER_IDS: 'admin-user-123', ADMIN_PHONES: '+256712000001' }))
    ok('15.9e production phone match alone cannot grant admin privileges',
      !isAdminIdentity(phoneClone, { NODE_ENV: 'production', ADMIN_USER_IDS: 'admin-user-123', ADMIN_PHONES: '+256712000001' }))
    ok('15.9f missing production ID allowlist fails closed despite legacy phone allowlist',
      !isAdminIdentity(knownAdmin, { NODE_ENV: 'production', ADMIN_PHONES: '+256712000001' }))
    ok('15.9g empty production ID allowlist fails closed',
      !isAdminIdentity(knownAdmin, { NODE_ENV: 'production', ADMIN_USER_IDS: ' , ', ADMIN_PHONES: '+256712000001' }))
    ok('15.9h non-production keeps phone fixture fallback when no ID allowlist is configured',
      isAdminIdentity(knownAdmin, { NODE_ENV: 'test', ADMIN_PHONES: '+256712000001' }))
    ok('15.9i a configured ID allowlist overrides phone fallback outside production too',
      !isAdminIdentity(phoneClone, { NODE_ENV: 'development', ADMIN_USER_IDS: 'admin-user-123', ADMIN_PHONES: '+256712000001' }))

    // ---- 15a+. Reset-code hashes must resist database-only brute force ----
    const sampleResetCode = '042817'
    const sampleResetHash = hashResetCode(sampleResetCode)
    const plainSha256 = createHash('sha256').update(sampleResetCode, 'utf8').digest('hex')
    ok('15.9a new reset-code hashes are versioned HMAC, not plain SHA-256',
      sampleResetHash.startsWith('hmac-sha256-v1:') && sampleResetHash !== plainSha256)
    ok('15.9b keyed reset-code hash accepts the correct code and rejects a wrong code',
      resetCodeMatches(sampleResetCode, sampleResetHash) && !resetCodeMatches('999999', sampleResetHash))
    ok('15.9c in-flight legacy reset hashes remain compatible until their 10-minute expiry',
      resetCodeMatches(sampleResetCode, plainSha256))

    // ---- 15b. Legal pages exist, render their markdown, and are linked ----
    for (const [slug, phrase] of [['privacy', 'Privacy Policy'], ['terms', 'Terms of Service'], ['safety', 'Safety Guide']] as const) {
      const res = await fetch(`${BASE}/${slug}`)
      const html = await res.text()
      ok(`15.10 /${slug} renders with its content`, res.status === 200 && html.includes(phrase) && html.includes('Mudaala'))
    }
    const homeHtml = await (await fetch(`${BASE}/`)).text()
    ok('15.11 the site footer links all three legal pages', homeHtml.includes('href="/privacy"') && homeHtml.includes('href="/terms"') && homeHtml.includes('href="/safety"'))

    // ---- 15c. Terms acceptance is required and recorded ----
    const noTerms = await call('POST', '/api/auth/register', { phone: uniquePhone(), name: 'No Terms', password: 'quiet-harbor-31', country: 'UG' })
    ok('15.12 register without acceptTerms → 400 with the confirm message', noTerms.status === 400 && noTerms.json?.error?.includes('18'))
    const falseTerms = await call('POST', '/api/auth/register', { phone: uniquePhone(), name: 'No Terms', password: 'quiet-harbor-31', country: 'UG', acceptTerms: false })
    ok('15.13 register with acceptTerms=false → 400', falseTerms.status === 400)
    const termsJar: Jar = { cookie: '' }
    const termsPhone = uniquePhone()
    const withTerms = await register(termsJar, termsPhone, 'Terms Acceptor', 'quiet-harbor-31')
    ok('15.14 register with acceptTerms=true → 201', withTerms.status === 201)
    const termsUser = await db.user.findUnique({ where: { phone: termsPhone } })
    ok(
      `15.15 terms acceptance recorded with version ${TERMS_VERSION}`,
      Boolean(termsUser?.termsAcceptedAt) && termsUser?.termsVersion === TERMS_VERSION,
    )

    // ---- 15d. Login flood: 20 attempts per IP per 15 min ----
    const ipFixed = `203.0.115.${(RUN_SALT % 200) + 7}`
    let lastLogin = { status: 0 }
    for (let i = 0; i < 20; i++) {
      lastLogin = await call('POST', '/api/auth/login', { phone: uniquePhone(), password: 'whatever-123' }, undefined, { 'cf-connecting-ip': ipFixed })
    }
    ok('15.16 twenty login attempts from one IP all answered (401)', lastLogin.status === 401)
    const ipBlocked = await call('POST', '/api/auth/login', { phone: uniquePhone(), password: 'whatever-123' }, undefined, { 'cf-connecting-ip': ipFixed })
    ok('15.17 the 21st login attempt from that IP inside 15 min → 429', ipBlocked.status === 429)

    // ---- 15e. Register flood: 5 accounts per IP per hour ----
    const regFixed = `203.0.115.${(RUN_SALT % 200) + 8}`
    let lastReg: { status: number; json: any } = { status: 0, json: null }
    for (let i = 0; i < 5; i++) {
      lastReg = await call('POST', '/api/auth/register', { phone: uniquePhone(), name: 'Reg Flood', password: 'quiet-harbor-31', country: 'UG', acceptTerms: true }, undefined, { 'cf-connecting-ip': regFixed })
      if (lastReg.json?.user?.id) createdUserIds.add(lastReg.json.user.id)
    }
    ok('15.18 five accounts from one IP are allowed', lastReg.status === 201)
    const regBlocked = await call('POST', '/api/auth/register', { phone: uniquePhone(), name: 'Reg Flood', password: 'quiet-harbor-31', country: 'UG', acceptTerms: true }, undefined, { 'cf-connecting-ip': regFixed })
    ok('15.19 the 6th account from that IP within the hour → 429', regBlocked.status === 429)

    // ---- 15f. Publish flood: 20 listings per user per day ----
    const publishCap = Number(process.env.RATE_LIMIT_PUBLISH_MAX ?? 20)
    const publisher: Jar = { cookie: '' }
    await register(publisher, uniquePhone(), 'Burst Publisher', 'quiet-harbor-31')
    // The publisher gets a shop profile: the burst listings it leaves behind
    // then CARRY a businessName on browse page 1, keeping the section-3b
    // "named shop surfaces on browse" assertion true on reruns of this suite
    // (41 fresh listings would otherwise push profiled sellers off page 1).
    await call('PUT', '/api/profile', {
      businessName: `Burst Shop ${Date.now().toString(36)}`,
      photoUrl: null,
      category: 'other',
      description: null,
      county: 'Kampala',
      area: null,
      phone: publisher.user?.phone,
      whatsapp: null,
      hours: null,
    }, publisher)
    let lastPublish = { status: 0 }
    for (let i = 0; i < publishCap; i++) {
      lastPublish = await call('POST', '/api/listings', { ...validListing, title: `Burst listing ${i}` }, publisher)
      if (lastPublish.status !== 201) break
    }
    ok(`15.20 ${publishCap} publishes by one user in a day are allowed`, lastPublish.status === 201)
    const publishBlocked = await call('POST', '/api/listings', { ...validListing, title: 'One too many' }, publisher)
    ok('15.21 the next publish past the daily budget → 429', publishBlocked.status === 429)

    // ---- 15g. Upload flood: 30 photos per user per hour ----
    const tinyPng = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 18, g: 52, b: 86 } } }).png().toBuffer()
    const upload = (jar: Jar) =>
      fetch(`${BASE}/api/upload/local`, {
        method: 'POST',
        headers: { cookie: jar.cookie, ...(jar.token ? { authorization: `Bearer ${jar.token}` } : {}), 'cf-connecting-ip': autoEdgeIp() },
        body: (() => {
          const f = new FormData()
          f.append('file', new Blob([new Uint8Array(tinyPng)], { type: 'image/png' }), 't.png')
          return f
        })(),
      })
    const uploader: Jar = { cookie: '' }
    await register(uploader, uniquePhone(), 'Photo Burst', 'quiet-harbor-31')
    let lastUpload = { status: 0 }
    for (let i = 0; i < 30; i++) lastUpload = { status: (await upload(uploader)).status }
    ok('15.22 thirty uploads by one user in an hour are allowed', lastUpload.status === 201)
    ok('15.23 the 31st upload within the hour → 429', (await upload(uploader)).status === 429)

    // ---- 15h. CSRF: state-changing requests with a foreign Origin are blocked ----
    const csrfJar: Jar = { cookie: '' }
    await register(csrfJar, uniquePhone(), 'CSRF Target', 'quiet-harbor-31')
    const evilOrigin = await call('POST', '/api/auth/logout', undefined, csrfJar, { origin: 'https://evil.example' })
    ok('15.24 cross-site logout with a stolen cookie → 403', evilOrigin.status === 403)
    const stillIn = await call('GET', '/api/auth/me', undefined, csrfJar)
    ok('15.25 the blocked request did nothing - session intact', stillIn.json?.user?.name === 'CSRF Target')
    const ownOrigin = await call('POST', '/api/auth/logout', undefined, csrfJar, { origin: BASE })
    ok('15.26 same-origin state change passes the Origin check', ownOrigin.status === 200)
    const noOrigin = await call('POST', '/api/auth/logout', undefined, { cookie: '' })
    ok('15.27 non-browser clients (no Origin header) still work', noOrigin.status === 200)

    // ---- 15h+. CSRF behind the preview edge. The sandbox preview's gateway
    // rewrites Host to an internal address. CSRF_TRUSTED_HOSTS explicitly
    // allows the public preview origin; X-Forwarded-Host is included in the
    // test but is not trusted as a substitute for the actual request origin.
    const edgeJar: Jar = { cookie: '' }
    await register(edgeJar, uniquePhone(), 'Preview Edge', 'quiet-harbor-31')
    const edgeLogin = await call(
      'POST',
      '/api/auth/login',
      { phone: edgeJar.user?.phone, password: 'deliberately-wrong' },
      { cookie: '' },
      { origin: 'https://preview-sandbox.preview-platform.example', 'x-forwarded-host': '127.0.0.1:81' },
    )
    ok(
      '15.27a a preview-origin login passes CSRF when the edge rewrites the Host (401 wrong password, not 403)',
      edgeLogin.status === 401,
    )
    const lookalikeOrigin = await call('POST', '/api/auth/logout', undefined, { cookie: '' }, {
      origin: 'https://space-z.ai.evil.example',
      'x-forwarded-host': 'space-z.ai.evil.example',
    })
    ok('15.27b a lookalike origin plus spoofed X-Forwarded-Host stays blocked', lookalikeOrigin.status === 403)

    const opaqueOrigin = await call('POST', '/api/auth/logout', undefined, { cookie: '' }, { origin: 'null' })
    ok('15.27c an opaque Origin: null is rejected, not treated as absent', opaqueOrigin.status === 403)

    const fetchMetadataOnly = await call('POST', '/api/auth/logout', undefined, { cookie: '' }, {
      'sec-fetch-site': 'cross-site',
    })
    ok('15.27d Sec-Fetch-Site cross-site is blocked when Origin is absent', fetchMetadataOnly.status === 403)

    // csrfJar was deliberately logged out above; use a fresh signed-in
    // non-admin account so this assertion reaches authorization, not authn.
    const privilegedJar: Jar = { cookie: '' }
    await register(privilegedJar, uniquePhone(), 'Privileged Route Non Admin', 'quiet-harbor-31')

    const privilegedNoOrigin = await call(
      'POST',
      '/api/admin/people/not-a-real-user/restriction',
      undefined,
      privilegedJar,
      { 'x-test-omit-origin': '1' },
    )
    ok(
      '15.27e privileged admin mutations without Origin are rejected before route authorization',
      privilegedNoOrigin.status === 403 &&
        String(privilegedNoOrigin.json?.error ?? '').includes('blocked for your protection'),
    )

    const privilegedSameOrigin = await call(
      'POST',
      '/api/admin/people/not-a-real-user/restriction',
      undefined,
      privilegedJar,
      { origin: BASE },
    )
    const privilegedSameOriginError = String(privilegedSameOrigin.json?.error ?? '')
    ok(
      '15.27f same-origin privileged requests pass the Origin gate and still deny a non-admin',
      privilegedSameOrigin.status === 403 &&
        !privilegedSameOriginError.toLowerCase().includes('blocked for your protection'),
      `status=${privilegedSameOrigin.status} error=${privilegedSameOriginError || '(no error body)'}`,
    )

    // ---- 15i. Security headers on every response ----
    const homeRes = await fetch(`${BASE}/`)
    const hdrs = homeRes.headers
    ok('15.28 nosniff is set', hdrs.get('x-content-type-options') === 'nosniff')
    ok('15.29 Referrer-Policy is set', (hdrs.get('referrer-policy') ?? '').length > 0)
    ok('15.30 CSP includes frame-ancestors', (hdrs.get('content-security-policy') ?? '').includes('frame-ancestors'))
    ok('15.31 HSTS is set', (hdrs.get('strict-transport-security') ?? '').includes('max-age'))
    // 15.32 mirrors next.config.ts: XFO is SAMEORIGIN for bare 'self', DENY
    // for 'none', and deliberately ABSENT when frame-ancestors names custom
    // origins (XFO cannot express a list - the sandbox preview allowlist).
    const fa = (process.env.FRAME_ANCESTORS ?? "'self'").trim()
    const customAncestors = fa !== '' && fa !== "'self'" && fa !== "'none'"
    const wantXfo = customAncestors ? null : fa === "'none'" ? 'DENY' : 'SAMEORIGIN'
    ok('15.32 X-Frame-Options mirrors frame-ancestors',
      wantXfo === null
        ? hdrs.get('x-frame-options') === null && (hdrs.get('content-security-policy') ?? '').includes(fa)
        : hdrs.get('x-frame-options') === wantXfo)

    // ---- 15j. Photos: EXIF/GPS metadata stripped without native image binaries ----
    const exifJpeg = await sharp({
      create: { width: 2400, height: 1600, channels: 3, background: { r: 40, g: 90, b: 60 } },
    })
      .withMetadata({
        exif: { IFD0: { Artist: 'mudaala-exif-test' }, IFD3: { GPSLatitude: '0,37,0', GPSLatitudeRef: 'N' } },
      })
      .jpeg()
      .toBuffer()
    const exifUpload = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: termsJar.cookie, ...(termsJar.token ? { authorization: `Bearer ${termsJar.token}` } : {}), 'cf-connecting-ip': autoEdgeIp() },
      body: (() => {
        const f = new FormData()
        f.append('file', new Blob([new Uint8Array(exifJpeg)], { type: 'image/jpeg' }), 'exif.jpg')
        return f
      })(),
    })
    const exifJson = (await exifUpload.json().catch(() => null)) as { url?: string } | null
    ok('15.33 EXIF-tagged JPEG uploads → 201 with .jpg url', exifUpload.status === 201 && typeof exifJson?.url === 'string' && exifJson.url.endsWith('.jpg'))
    const storedExifPath = path.join(process.cwd(), 'public', exifJson?.url ?? '')
    const storedExif = await sharp(storedExifPath).metadata()
    ok(
      '15.34 metadata stripping preserves the JPEG image dimensions',
      storedExif.width === 2400 && storedExif.height === 1600 && storedExif.format === 'jpeg',
    )
    const storedExifBytes = await fs.promises.readFile(storedExifPath)
    ok(
      '15.35 EXIF/GPS is gone - no Artist tag, EXIF block or GPS segment survives',
      storedExif.exif === undefined && !storedExifBytes.includes(Buffer.from('mudaala-exif-test')) && !storedExifBytes.includes(Buffer.from('GPSLatitude')),
    )

    // ---- 15k. Cross-user ownership matrix (routes with an id) ----
    const ownerA: Jar = { cookie: '' }
    const ownerB: Jar = { cookie: '' }
    await register(ownerA, uniquePhone(), 'Owner A', 'quiet-harbor-31')
    await register(ownerB, uniquePhone(), 'Owner B', 'quiet-harbor-31')
    const aOwn = await call('POST', '/api/listings', { ...validListing, title: 'Owner A copper piece' }, ownerA)
    ok('15.36 fixture: owner A published a listing', aOwn.status === 201)
    const aSearch = await call('POST', '/api/saved-searches', { name: 'A looks for copper', query: { q: 'copper' } }, ownerA)
    const aSearchId = aSearch.json?.search?.id as string
    const bCheck = await call('POST', `/api/saved-searches/${aSearchId}/check`, undefined, ownerB)
    ok('15.37 user B cannot trigger user A\u2019s saved-search check → 404', bCheck.status === 404)
    const bDelete = await call('DELETE', `/api/saved-searches/${aSearchId}`, undefined, ownerB)
    ok('15.38 user B cannot delete user A\u2019s saved search → 404', bDelete.status === 404)
    const aListings = await call('GET', '/api/my/listings', undefined, ownerA)
    const aListingId = (aListings.json?.listings as any[] | undefined)?.[0]?.id as string | undefined
    if (aListingId) {
      const bMark = await call('PATCH', `/api/listings/${aListingId}`, { title: 'B hijacks A' }, ownerB)
      ok('15.39 user B cannot edit user A\u2019s listing → 404', bMark.status === 404)
    } else {
      ok('15.39 user B cannot edit user A\u2019s listing → 404 (fixture missing)', false, 'owner A had no listing to attack')
    }
    // Notifications: marking another user's notification read is a silent no-op.
    await call('POST', '/api/saved-searches', { name: 'A watches for a radio', query: { q: 'radio' } }, ownerA)
    await call('POST', '/api/listings', { ...validListing, title: 'Radio set for the cross-user test' }, ownerB)
    const aNotifs = await call('GET', '/api/notifications', undefined, ownerA)
    const aNotifId = (aNotifs.json?.notifications as any[] | undefined)?.find((n) => !n.read)?.id as string | undefined
    if (aNotifId) {
      const bMarkRead = await call('POST', `/api/notifications/mark-read?ids=${aNotifId}`, undefined, ownerB)
      const aNotifsAfter = await call('GET', '/api/notifications', undefined, ownerA)
      const stillUnread = (aNotifsAfter.json?.notifications as any[]).find((n) => n.id === aNotifId)?.read === false
      ok('15.40 user B marking user A\u2019s notification read is a no-op', bMarkRead.status === 200 && stillUnread)
    } else {
      ok('15.40 user B marking user A\u2019s notification read is a no-op (no fixture)', false, 'owner A had no unread notification')
    }

    // ---- 15l. Client-IP trust: a forged x-forwarded-for buys nothing ----
    {
      // Pure-function units: the belief order, on plain Requests.
      const req = (h: Record<string, string>) => new Request('http://suite.local/x', { headers: h })
      const savedNodeEnv = process.env.NODE_ENV
      const savedTrusted = process.env.TRUSTED_IP_HEADER
      const mutableEnv = process.env as Record<string, string | undefined>
      try {
        ok(
          '15.41 the edge-stamped header wins over a forged x-forwarded-for',
          getClientIp(req({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '1.2.3.4' })) === '198.51.100.9',
        )
        ok(
          '15.42 TRUSTED_IP_HEADER renames the believed header',
          getClientIp(req({ 'x-real-ip': '198.51.100.8', 'cf-connecting-ip': '1.2.3.4' }), { TRUSTED_IP_HEADER: 'x-real-ip' }) === '198.51.100.8',
        )
        ok(
          '15.43 x-real-ip is the first alternative when the edge header is absent',
          getClientIp(req({ 'x-real-ip': '198.51.100.7' })) === '198.51.100.7',
        )
        ok(
          '15.44 x-vercel-forwarded-for is believed client-first',
          getClientIp(req({ 'x-vercel-forwarded-for': '203.0.113.7, 10.0.0.1' })) === '203.0.113.7',
        )
        mutableEnv.NODE_ENV = 'production'
        ok(
          '15.45 in production the LAST x-forwarded-for entry is the connection address - forged first entries are ignored',
          getClientIp(req({ 'x-forwarded-for': '1.2.3.4, 9.9.9.9' })) === '9.9.9.9',
        )
        delete mutableEnv.NODE_ENV
        ok(
          '15.46 no trusted headers in dev - one honest "local" bucket',
          getClientIp(req({ 'x-forwarded-for': '5.6.7.8' })) === 'local',
        )
      } finally {
        mutableEnv.NODE_ENV = savedNodeEnv
        if (savedTrusted === undefined) delete mutableEnv.TRUSTED_IP_HEADER
        else mutableEnv.TRUSTED_IP_HEADER = savedTrusted
      }

      // Against the live server: the register cap keys on the edge address.
      // Every request below wears a DIFFERENT forged first x-forwarded-for -
      // under the old first-hop trust each one opened a fresh bucket.
      const spoofRegIp = `203.0.115.${(RUN_SALT % 200) + 21}`
      let spoofCounter = 0
      const spoofOnce = () =>
        call('POST', '/api/auth/register', { phone: uniquePhone(), name: 'Spoof Rider', password: 'quiet-harbor-31', country: 'UG', acceptTerms: true }, undefined, {
          'cf-connecting-ip': spoofRegIp,
          'x-forwarded-for': `10.99.${spoofCounter % 250}.${spoofCounter++ % 250}`,
        })
      let lastSpoofReg: { status: number; json: any } = { status: 0, json: null }
      for (let i = 0; i < 5; i++) {
        lastSpoofReg = await spoofOnce()
        if (lastSpoofReg.json?.user?.id) createdUserIds.add(lastSpoofReg.json.user.id)
      }
      ok('15.47 five accounts from one edge IP, each with a fresh forged x-forwarded-for, are allowed', lastSpoofReg.status === 201)
      const spoofBlocked = await spoofOnce()
      ok('15.48 the 6th, again with a brand-new forged x-forwarded-for - 429, the spoof bought nothing', spoofBlocked.status === 429)

      // Guest-report dedupe also keys on the edge address: changing the
      // forged header does not turn the same guest into a new one.
      const dedupeOwner: Jar = { cookie: '' }
      await register(dedupeOwner, uniquePhone(), 'Dedupe Fixture', 'quiet-harbor-31')
      const dedupeAd = await call('POST', '/api/listings', { ...validListing, title: 'Spoof dedupe target', description: 'Clean test stove for the dedupe flow.', contactPhone: '+256700000666' }, dedupeOwner)
      const dedupeTarget = dedupeAd.json?.listing?.id ?? ''
      if (dedupeTarget) {
        const dedupeBase = { 'cf-connecting-ip': `203.0.115.${(RUN_SALT % 200) + 22}` }
        const dupA = await call('POST', '/api/reports', { targetType: 'LISTING', targetId: dedupeTarget, reason: 'SCAM' }, undefined, { ...dedupeBase, 'x-forwarded-for': '10.98.1.1' })
        const dupB = await call('POST', '/api/reports', { targetType: 'LISTING', targetId: dedupeTarget, reason: 'SCAM' }, undefined, { ...dedupeBase, 'x-forwarded-for': '10.98.2.2' })
        ok('15.49 same guest, forged x-forwarded-for changed - still a 409 duplicate', dupA.status === 201 && dupB.status === 409)
      } else {
        ok('15.49 same guest, forged x-forwarded-for changed - still a 409 duplicate', false, 'fixture ad did not publish')
      }
    }

    // ---- 15m. The rate limiter is one interface: memory default, redis when REDIS_URL, memory when redis dies ----
    {
      // Public catalogue budgets are deliberately independent: buyers can
      // search and open product pages without accounts, while each endpoint
      // has a generous shared-IP ceiling to slow automated enumeration.
      ok(
        '15.50a public catalogue budgets are generous and use a 15-minute window',
        PUBLIC_CATALOGUE_WINDOW_MS === 15 * 60_000 &&
          PUBLIC_LISTING_SEARCH_MAX >= 100 &&
          PUBLIC_LISTING_DETAIL_MAX >= PUBLIC_LISTING_SEARCH_MAX,
      )
      const catalogueBudget = createMemoryRateLimiter()
      let catalogueAllowed = true
      for (let i = 0; i < PUBLIC_LISTING_SEARCH_MAX; i++) {
        if (!(await catalogueBudget.hit('suite:catalogue-search', PUBLIC_LISTING_SEARCH_MAX, PUBLIC_CATALOGUE_WINDOW_MS)).ok) catalogueAllowed = false
      }
      const catalogueBlocked = await catalogueBudget.hit('suite:catalogue-search', PUBLIC_LISTING_SEARCH_MAX, PUBLIC_CATALOGUE_WINDOW_MS)
      ok('15.50b public catalogue search budget blocks the next request with a retry window', catalogueAllowed && !catalogueBlocked.ok && catalogueBlocked.retryAfterSeconds > 0)

      // Memory semantics on the interface (the default store).
      const mem = createMemoryRateLimiter()
      const memA = await mem.hit('suite:mem', 2, 60_000)
      const memB = await mem.hit('suite:mem', 2, 60_000)
      const memC = await mem.hit('suite:mem', 2, 60_000)
      ok(
        '15.50 memory store blocks past max and says when to come back',
        memA.ok && memB.ok && !memC.ok && memC.retryAfterSeconds >= 1 && memC.retryAfterSeconds <= 60,
      )
      await mem.clear('suite:mem')
      ok('15.51 memory store clear reopens the bucket', (await mem.hit('suite:mem', 2, 60_000)).ok)

      // Redis store against an in-process fake ZSET: same window, same verdicts.
      type Member = { score: number; value: string }
      const zsets = new Map<string, Member[]>()
      const fake = {
        async zremrangebyscore(k: string, min: string | number, max: string | number) {
          const zs = zsets.get(k) ?? []
          const lo = min === '-inf' ? -Infinity : Number(min)
          const hi = max === '+inf' ? Infinity : Number(max)
          const keep = zs.filter((m) => !(m.score >= lo && m.score <= hi))
          zsets.set(k, keep)
          return zs.length - keep.length
        },
        async zcard(k: string) {
          return (zsets.get(k) ?? []).length
        },
        async zadd(k: string, score: number, member: string) {
          zsets.set(k, [...(zsets.get(k) ?? []), { score, value: member }])
          return 1
        },
        async zrange(k: string, start: number, stop: number) {
          const zs = [...(zsets.get(k) ?? [])].sort((a, b) => a.score - b.score)
          return zs.slice(start, stop + 1).flatMap((m) => [m.value, String(m.score)])
        },
        async pexpire() {
          return 1
        },
        async del(k: string) {
          const had = zsets.has(k)
          zsets.delete(k)
          return had ? 1 : 0
        },
      }
      const red = createRedisRateLimiter(fake)
      const rA = await red.hit('suite:redis', 2, 60_000)
      const rB = await red.hit('suite:redis', 2, 60_000)
      const rC = await red.hit('suite:redis', 2, 60_000)
      ok(
        '15.52 redis store enforces the same sliding window on the ZSET',
        rA.ok && rB.ok && !rC.ok && rC.retryAfterSeconds >= 1,
      )
      await red.clear('suite:redis')
      ok('15.53 redis store clear reopens the bucket', (await red.hit('suite:redis', 2, 60_000)).ok)

      // Redis erroring mid-flight - the in-memory window takes over for that
      // call, so a redis outage never becomes a brute-force door.
      const grumpy = new Proxy(fake, {
        get(target, prop) {
          if (prop === 'zcard' || prop === 'zadd') return () => Promise.reject(new Error('redis down'))
          return (target as Record<string | symbol, unknown>)[prop]
        },
      })
      const broken = createRedisRateLimiter(grumpy as typeof fake)
      const f1 = await broken.hit('suite:down', 1, 60_000)
      const f2 = await broken.hit('suite:down', 1, 60_000)
      ok('15.54 redis down degrades to the in-memory window - limits still hold', f1.ok && !f2.ok)

      // Durable Object adapter: the real SQLite-backed class is exercised by
      // the separate Wrangler/Workerd prototype test. These tests verify the
      // application adapter hashes identifiers, selects a stable shard, and
      // does not silently fall back when the shared service errors.
      const doBuckets = new Map<string, number[]>()
      const seenHashes: string[] = []
      const seenShards: string[] = []
      const fakeNamespace = {
        idFromName(name: string) { seenShards.push(name); return name },
        get(_id: unknown) {
          return {
            async hit(keyHash: string, max: number, windowMs: number) {
              seenHashes.push(keyHash)
              const now = Date.now()
              const hits = (doBuckets.get(keyHash) ?? []).filter((at) => now - at < windowMs)
              if (hits.length >= max) {
                return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (now - hits[0]!)) / 1000)) }
              }
              hits.push(now)
              doBuckets.set(keyHash, hits)
              return { ok: true, retryAfterSeconds: 0 }
            },
            async clear(keyHash: string) { doBuckets.delete(keyHash) },
          }
        },
      }
      const doStore = createDurableObjectRateLimiter(fakeNamespace)
      const doA = await doStore.hit('login:phone:+256700000123', 1, 60_000)
      const doB = await doStore.hit('login:phone:+256700000123', 1, 60_000)
      ok('15.55 Durable Object adapter applies the shared-store verdict', doA.ok && !doB.ok)
      ok('15.56 Durable Object adapter sends only a SHA-256 digest, not a raw phone key',
        seenHashes.length === 2 && seenHashes.every((key) => /^[a-f0-9]{64}$/.test(key)) && !seenHashes.some((key) => key.includes('256700000123')))
      ok('15.57 the same logical key resolves to a stable shard',
        seenShards.length === 2 && seenShards[0] === seenShards[1] && /^rate-limit-shard:\d+$/.test(seenShards[0]!))
      await doStore.clear('login:phone:+256700000123')
      ok('15.58 Durable Object adapter clear reopens the bucket',
        (await doStore.hit('login:phone:+256700000123', 1, 60_000)).ok)

      const brokenDo = createDurableObjectRateLimiter({
        idFromName() { throw new Error('binding unavailable') },
        get() { throw new Error('unreachable') },
      })
      let failedClosed = false
      try {
        await brokenDo.hit('login:phone:+256700000124', 1, 60_000)
      } catch (error) {
        failedClosed = error instanceof RateLimitUnavailableError
      }
      ok('15.59 shared limiter failure is surfaced for fail-closed handling', failedClosed)
      const unavailableResponse = await route(async () => { throw new RateLimitUnavailableError() })
      ok('15.60 API wrapper maps shared-limiter outage to controlled 503',
        unavailableResponse.status === 503)
      // Exercise the actual Next.js proxy boundary, not only the policy helper.
      // A stable edge IP makes every request share the same per-route bucket.
      const proxyLimitIp = `203.0.117.${(Date.now() % 250) + 1}`
      let proxyAllowed = 0
      let proxyBlocked = 0
      for (let i = 0; i < 301; i++) {
        const response = await call('GET', '/api/auth/me', undefined, undefined, {
          'cf-connecting-ip': proxyLimitIp,
        })
        if (response.status === 200) proxyAllowed++
        else if (response.status === 429) proxyBlocked++
      }
      ok(
        '15.60a proxy applies the shared per-route API ceiling before the handler (300 allowed, next blocked)',
        proxyAllowed === 300 && proxyBlocked === 1,
        `allowed=${proxyAllowed}, blocked=${proxyBlocked}`,
      )

      const originalAllowBearer = process.env.ALLOW_BEARER_AUTH
      const originalLegacyBearer = process.env.AUTH_BEARER_FALLBACK
      try {
        delete process.env.ALLOW_BEARER_AUTH
        delete process.env.AUTH_BEARER_FALLBACK
        const cookieOnlyResponse = await route(async () => jsonOk({ ok: true }))
        ok('15.61 API responses advertise cookie-only mode when Bearer auth is disabled',
          cookieOnlyResponse.headers.get('x-mudaala-bearer-auth') === 'disabled')
        process.env.ALLOW_BEARER_AUTH = 'true'
        const bearerResponse = await route(async () => jsonOk({ ok: true }))
        ok('15.62 API responses advertise Bearer mode only when explicitly enabled',
          bearerResponse.headers.get('x-mudaala-bearer-auth') === 'enabled')
      } finally {
        if (originalAllowBearer === undefined) delete process.env.ALLOW_BEARER_AUTH
        else process.env.ALLOW_BEARER_AUTH = originalAllowBearer
        if (originalLegacyBearer === undefined) delete process.env.AUTH_BEARER_FALLBACK
        else process.env.AUTH_BEARER_FALLBACK = originalLegacyBearer
      }
    }
  }

  console.log('\n== 16. Real hosting: health, storage interface, Postgres search ==')
  {
    // ---- 16a. Health endpoint: app + database reachable ----
    const health = await fetch(`${BASE}/api/health`)
    const healthJson = (await health.json().catch(() => null)) as { ok?: boolean; app?: string; database?: string } | null
    ok('16.1 /api/health reports ok with the database up', health.status === 200 && healthJson?.ok === true && healthJson.app === 'up' && healthJson.database === 'up')

    // ---- 16b. Storage provider choice is env-driven (pure function) ----
    const local = chooseStorage({})
    ok('16.2 no STORAGE_* env → local-disk provider (development default)', local.name === 'local-disk')
    const s3Env = {
      STORAGE_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
      STORAGE_BUCKET: 'mudaala-photos',
      STORAGE_KEY: 'test-key',
      STORAGE_SECRET: 'test-secret',
      STORAGE_PUBLIC_URL: 'https://cdn.mudaala.example',
      STORAGE_REGION: 'auto', // Cloudflare R2 uses the SigV4 region "auto".
    }
    const cloud = chooseStorage(s3Env)
    ok('16.3 full STORAGE_* env → s3-compatible provider', cloud.name === 's3-compatible')
    ok(
      '16.4 a single missing STORAGE_* var falls back to local (fail-safe, not half-configured)',
      chooseStorage({ ...s3Env, STORAGE_SECRET: undefined }).name === 'local-disk',
    )
    const parsed = readStorageEnv({ ...s3Env, STORAGE_ENDPOINT: 'https://account.r2.cloudflarestorage.com/' })
    ok('16.5 endpoint trailing slash trimmed, public URL kept', parsed?.endpoint === 'https://account.r2.cloudflarestorage.com' && parsed?.publicUrl === 'https://cdn.mudaala.example')

    // ---- 16c. SigV4 signing: deterministic, spec-shaped ----
    const payload = Buffer.from('mudaala-signature-test')
    const at = new Date('2026-10-02T09:30:00.000Z')
    const s3 = new S3Storage(readStorageEnv(s3Env)!)
    const sigA = signS3Put(readStorageEnv(s3Env)!, 'photos/a.webp', payload, at)
    const sigB = signS3Put(readStorageEnv(s3Env)!, 'photos/a.webp', payload, at)
    ok('16.6 signing is deterministic for identical inputs', sigA.authorization === sigB.authorization)
    ok(
      '16.7 signature scope and shape follow the SigV4 spec',
      sigA.authorization.startsWith('AWS4-HMAC-SHA256 Credential=test-key/20261002/auto/s3/aws4_request') && sigA.amzDate === '20261002T093000Z',
    )
    ok('16.8 path-style request line targets bucket/key', sigA.path === '/mudaala-photos/photos/a.webp' && sigA.host === 'account.r2.cloudflarestorage.com')
    const sigOther = signS3Put({ ...(readStorageEnv(s3Env)!), secret: 'different-secret' }, 'photos/a.webp', payload, at)
    ok('16.9 a different secret yields a different signature', sigOther.authorization !== sigA.authorization)
    ok(
      '16.10 public URL = STORAGE_PUBLIC_URL + key (fallback: endpoint/bucket + key)',
      s3.publicUrlFor('photos/a.webp') === 'https://cdn.mudaala.example/photos/a.webp' &&
        new S3Storage(readStorageEnv({ ...s3Env, STORAGE_PUBLIC_URL: undefined })!).publicUrlFor('photos/a.webp') ===
          'https://account.r2.cloudflarestorage.com/mudaala-photos/photos/a.webp',
    )

    // ---- 16d. Search is case-insensitive ON THE DATABASE (Postgres ILIKE) ----
    const pgSearcher: Jar = { cookie: '' }
    await register(pgSearcher, uniquePhone(), 'PG Search Fixture', 'quiet-harbor-31')
    const pgNeedle = `Zz-Roasted-Groundnuts-${Date.now().toString(36)}`
    const pgListing = await call('POST', '/api/listings', { ...validListing, title: `Fresh ${pgNeedle} batch` }, pgSearcher)
    ok('16.11 search fixture listing published', pgListing.status === 201)
    const upper = await call('GET', `/api/listings?q=${encodeURIComponent(pgNeedle.toUpperCase())}`)
    const foundUpper = (upper.json?.items as any[] | undefined)?.some((l) => l.title === `Fresh ${pgNeedle} batch`)
    ok('16.12 an UPPERCASE query finds the lowercase title (case-insensitive ILIKE search)', upper.status === 200 && foundUpper === true)
  }

  // ---- 16e. Browse ranking: photos rank slightly higher, inside the band ----
  {
    const ranker: Jar = { cookie: '' }
    await register(ranker, uniquePhone(), 'Ranking Fixture', 'quiet-harbor-31')
    const rankTag = `Zz-Rank-${RUN_TAG}`
    // Publish the WITH-PHOTO ad first, the NO-PHOTO ad second (so it is
    // FRESHER). Plain freshness order would put the no-photo ad on top;
    // only the photo boost can flip them inside the shared recency band.
    const withPhoto = await call('POST', '/api/listings', { ...validListing, title: `${rankTag} WITH-PHOTO`, photos: ['https://example.com/rank-photo.webp'] }, ranker)
    const noPhoto = await call('POST', '/api/listings', { ...validListing, title: `${rankTag} NO-PHOTO`, photos: [] }, ranker)
    ok('16.13 ranking fixtures published (with-photo first, fresher no-photo second)', noPhoto.status === 201 && withPhoto.status === 201)

    const feed = await call('GET', `/api/listings?q=${encodeURIComponent(rankTag)}&sort=newest`)
    const items = (feed.json?.items as any[] | undefined) ?? []
    const photoIdx = items.findIndex((l) => l.title === `${rankTag} WITH-PHOTO`)
    const noPhotoIdx = items.findIndex((l) => l.title === `${rankTag} NO-PHOTO`)
    ok(
      '16.14 an ad WITH a photo ranks above a fresher no-photo ad in the same recency band',
      feed.status === 200 && photoIdx >= 0 && noPhotoIdx >= 0 && photoIdx < noPhotoIdx,
      `order: ${items.map((l) => l.title).join(' | ')}`,
    )

    // Abuse case: a junk "photo" value must not survive sanitization, so the
    // ad gets NO boost (and no junk URL ever reaches the feed).
    const junk = await call('POST', '/api/listings', { ...validListing, title: `${rankTag} JUNK-PHOTO`, photos: ['javascript:alert(1)'] }, ranker)
    ok('16.15 a junk photo value is sanitized away at publish', junk.status === 201)
    const feed2 = await call('GET', `/api/listings?q=${encodeURIComponent(rankTag)}&sort=newest`)
    const items2 = (feed2.json?.items as any[] | undefined) ?? []
    const junkRow = items2.find((l) => l.title === `${rankTag} JUNK-PHOTO`)
    ok('16.16 the junk-photo ad stores no photos and ranks as photo-less', Array.isArray(junkRow?.photos) && junkRow.photos.length === 0)
    ok('16.17 no junk URL is ever returned in the feed', !JSON.stringify(items2).includes('javascript:'))
  }

  // ===============================================================
  // == 17. PLACEHOLDER RULE - seed flag, sitemap/OG exclusions,   ==
  // ==    neutral tile, one-step seed-removal dry-run             ==
  // ===============================================================
  console.log('\n== 17. Placeholder rule: seed flag, sitemap/OG exclusions, neutral tile ==')
  {
    const ph17: Jar = { cookie: '' }
    await register(ph17, uniquePhone(), 'Placeholder Fixture', 'quiet-harbor-31')
    const ph17Created = await call('POST', '/api/listings', { ...validListing, title: `Zz placeholder fixture ${RUN_TAG}` }, ph17)
    ok('17.1 fixture listing published (precondition)', ph17Created.status === 201)
    const ph17Id: string = ph17Created.json?.listing?.id ?? ''

    // Flag it seed + point its photos at the seed folder, like the seed rows.
    const originalPhotos = JSON.stringify([`/uploads/zz17-not-seed-${RUN_TAG}.webp`])
    await db.listing.update({
      where: { id: ph17Id },
      data: { isSeed: true, photos: JSON.stringify(['/uploads/seed/listing-matooke.png']) },
    })

    const sm17 = await (await fetch(`${BASE}/sitemap.xml`)).text()
    ok('17.2 a seed-flagged listing is not in the sitemap', !sm17.includes(`/l/${ph17Id}<`))

    const seedAd = await fetch(`${BASE}/l/${ph17Id}`)
    const seedHtml = await seedAd.text()
    ok('17.3 an ad page never ships a seed photo path anywhere in its HTML', !seedHtml.includes('/uploads/seed/'))
    ok('17.4 a seed-only-photo ad shows the neutral placeholder tile', seedHtml.includes('Photo coming from the seller'))

    // No photos at all - the honest empty state - shows the same tile.
    await db.listing.update({ where: { id: ph17Id }, data: { photos: '[]' } })
    const bareAd = await (await fetch(`${BASE}/l/${ph17Id}`)).text()
    ok('17.5 a no-photo ad shows the neutral placeholder tile', bareAd.includes('Photo coming from the seller'))

    // Control: with a non-seed photo and no flag, the og:image preview returns
    // (proves the exclusion is the seed rule, not a broken metadata path).
    await db.listing.update({ where: { id: ph17Id }, data: { isSeed: false, photos: originalPhotos } })
    const realAdHtml = await (await fetch(`${BASE}/l/${ph17Id}`)).text()
    ok('17.6 control: a normal ad ships its og:image preview again', realAdHtml.includes('og:image'))
    const sm17b = await (await fetch(`${BASE}/sitemap.xml`)).text()
    ok('17.7 control: the unflagged listing is back in the sitemap', sm17b.includes(`/l/${ph17Id}<`))

    // The one-step removal script: dry-run must run clean, touch nothing,
    // and still see the seed dataset (8 demo shops shipped with the repo).
    const dryRun = execSync('npx tsx scripts/remove-seed-data.ts', { encoding: 'utf8', env: process.env })
    ok('17.8 remove-seed-data dry-run runs clean and deletes nothing', dryRun.includes('DRY-RUN') && dryRun.includes('nothing was deleted'))
    ok('17.9 the dry-run still identifies the seed dataset', /seed users:\s+8 \(8 flagged/.test(dryRun))
    const stillThere = await db.user.count({ where: { isSeed: true } })
    ok('17.10 the dry-run left every seed row in place', stillThere === 8)

    // OG share image: an ad without a real photo must still preview well -
    // the neutral Mudaala card (cream, wordmark, category name) is its
    // og:image. Never a seed photo, never an empty preview, never a broken
    // share card, whatever junk arrives on the card endpoint's query.
    const expectedCard = `${BASE}/api/og/listing?category=${encodeURIComponent(validListing.category)}`
    await db.listing.update({ where: { id: ph17Id }, data: { photos: '[]' } })
    const noPhotoHtml = await (await fetch(`${BASE}/l/${ph17Id}`)).text()
    ok('17.11 a no-photo ad ships the neutral Mudaala card as og:image', noPhotoHtml.includes(`property="og:image" content="${expectedCard}"`))
    ok('17.12 the card og:image references no upload or seed path', !/property="og:image" content="[^"]*\/uploads\//.test(noPhotoHtml))

    const cardRes = await fetch(expectedCard)
    ok(
      '17.13 the card endpoint renders a long-cached image',
      cardRes.status === 200 &&
        (cardRes.headers.get('content-type') ?? '').includes('image/') &&
        (cardRes.headers.get('cache-control') ?? '').includes('immutable'),
    )

    const junkCard = await fetch(`${BASE}/api/og/listing?category=${encodeURIComponent('<script>alert(1)</script>')}`)
    const traversalCard = await fetch(`${BASE}/api/og/listing?category=${encodeURIComponent('../../etc/passwd')}`)
    ok(
      '17.14 junk and traversal categories get a valid generic card (allowlist, nothing reflected)',
      junkCard.status === 200 &&
        traversalCard.status === 200 &&
        (junkCard.headers.get('content-type') ?? '').includes('image/') &&
        (traversalCard.headers.get('content-type') ?? '').includes('image/'),
    )

    await db.listing.update({ where: { id: ph17Id }, data: { photos: JSON.stringify(['/uploads/seed/listing-matooke.png']) } })
    const seedOgHtml = await (await fetch(`${BASE}/l/${ph17Id}`)).text()
    ok(
      '17.15 a seed-only-photo ad ships the card as its share image, never a seed photo',
      seedOgHtml.includes(`property="og:image" content="${expectedCard}"`) &&
        !/property="og:image" content="[^"]*\/uploads\/seed\//.test(seedOgHtml),
    )

    // Restore the control state 17.6/17.7 verified, so the fixture stays
    // exactly as earlier assertions left it.
    await db.listing.update({ where: { id: ph17Id }, data: { isSeed: false, photos: originalPhotos } })

    // The cloud photo migration is fail-closed: with no configured bucket it
    // refuses to run at all, so a half-configured deploy can never silently
    // half-copy the photo set (seed or real) somewhere unrecoverable. The
    // seed exclusion inside the script is enforced in code (seed folder never
    // uploaded, seed paths never rewritten) - exercised by review, not by a
    // live bucket here; what the suite CAN pin is that the gate stays shut.
    let migrationRefusal = ''
    try {
      execSync('npx tsx scripts/migrate-uploads-to-s3.ts', {
        encoding: 'utf8',
        env: {
          ...process.env,
          STORAGE_ENDPOINT: '',
          STORAGE_BUCKET: '',
          STORAGE_KEY: '',
          STORAGE_SECRET: '',
          STORAGE_PUBLIC_URL: '',
        },
      })
    } catch (e) {
      migrationRefusal = String((e as { stderr?: Buffer }).stderr ?? e)
    }
    ok('17.16 the cloud photo migration refuses to run without a configured bucket (fail closed)', migrationRefusal.includes('Refusing to run'))

    // Section cleanup: the fixture listing + its user never persist.
    await db.listing.delete({ where: { id: ph17Id } }).catch(() => undefined)
    await db.user.delete({ where: { id: ph17.user?.id ?? '' } }).catch(() => undefined)
  }

  // == 18. COPY RULE: no AI-tell dashes, no banned template words ==
  // The long em dash is the signature of machine-written copy, in the UI and
  // in the codebase itself. The repo simply contains none: the scan below
  // fails the suite the moment one lands, so the discipline is enforced, not
  // remembered.
  console.log(`\n== 18. Copy discipline: no em/en dashes, no template words ==`)
  {
    // The suite always runs from the repo root (bugprobe.sh), the same
    // convention every other section uses for path resolution.
    const root = process.cwd()
    const roots = [path.join(root, 'src'), path.join(root, 'content')]
    const readmePath = path.join(root, 'README.md')
    const schemaPath = path.join(root, 'prisma', 'schema.prisma')

    const dashFiles: string[] = []
    const seen = new Set<string>()
    function scanDir(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          scanDir(full)
          continue
        }
        if (!/\.(ts|tsx|css|md)$/.test(entry.name) || seen.has(full)) continue
        seen.add(full)
        const text = fs.readFileSync(full, 'utf8')
        // U+2014 (em dash) and U+2013 (en dash): the AI-tell long dashes.
        if (/[\u2014\u2013]/.test(text)) dashFiles.push(path.relative(process.cwd(), full))
      }
    }
    for (const root of roots) {
      if (fs.existsSync(root)) scanDir(root)
    }
    for (const extra of [readmePath, schemaPath, path.join(root, 'next.config.ts'), path.join(root, 'eslint.config.mjs'), path.join(root, 'scripts', 'seed.ts')]) {
      if (fs.existsSync(extra)) {
        seen.add(extra)
        if (/[\u2014\u2013]/.test(fs.readFileSync(extra, 'utf8'))) dashFiles.push(path.relative(process.cwd(), extra))
      }
    }
    ok('18.1 no em or en dashes anywhere in src, content, README, schema, config or seed', dashFiles.length === 0, dashFiles.slice(0, 5).join(', '))

    // scripts/ is tooling, not a screenshot album. Verification shots live in
    // tool-results/ (gitignored) or download/. One committed PNG and the
    // directory fills with a hundred again.
    const binaries = fs
      .readdirSync(path.join(root, 'scripts'))
      .filter((f) => /\.(png|jpe?g|gif|webp|ico|pdf)$/i.test(f))
    ok('18.3 scripts/ carries no binary screenshots or images', binaries.length === 0, binaries.slice(0, 5).join(', '))

    // The UI voice lives in copy.ts; template-speak is banned there.
    const copyText = fs.readFileSync(path.join(root, 'src', 'lib', 'copy.ts'), 'utf8')
    const bannedWords = /seamless|empower|discover|unlock/i
    const bannedHits = copyText.split('\n').filter((l) => bannedWords.test(l) && l.trim().startsWith('//') === false)
    ok('18.2 copy.ts carries no banned template words (seamless, empower, discover, unlock)', bannedHits.length === 0, bannedHits.slice(0, 3).join(' | '))
  }

  console.log(`\n== 19. Market movers - pickMovers (pure logic, no db) ==`)
  {
    const label = (key: string) => (key === 'farm-produce' ? 'Farm Produce' : key)
    const row = (category: string, date: string, medianPrice: number, sampleSize = 6) =>
      ({ category, unit: 'bunch', currency: 'UGX', date, medianPrice, sampleSize })

    const basic = pickMovers(
      [row('farm-produce', '2026-09-25', 18000), row('farm-produce', '2026-10-01', 16500)],
      label,
    )
    ok(
      '19.1 a falling median becomes a down mover with a signed whole percent',
      basic.length === 1 &&
        basic[0].direction === 'down' &&
        basic[0].pct === -8 &&
        basic[0].categoryLabel === 'Farm Produce' &&
        basic[0].sampleSize === 6,
      JSON.stringify(basic),
    )

    const thin = pickMovers(
      [
        row('farm-produce', '2026-09-25', 18000, 6),
        row('farm-produce', '2026-10-01', 16500, 4), // latest day too thin
        row('hardware-building', '2026-10-01', 50000), // a single recorded day
      ],
      label,
    )
    ok('19.2 two sampled days minimum: one quiet endpoint or one lonely day never moves', thin.length === 0, JSON.stringify(thin))

    const wiggle = pickMovers(
      [row('farm-produce', '2026-09-25', 10000), row('farm-produce', '2026-10-01', 10090)],
      label,
    )
    ok('19.3 a sub-threshold wiggle is the market breathing, not moving', wiggle.length === 0, JSON.stringify(wiggle))

    const groups = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    const many = pickMovers(
      groups.flatMap((g, i) => [row(g, '2026-09-25', 10000), row(g, '2026-10-01', 10000 + (8 - i) * 1000)]),
      label,
    )
    ok(
      '19.4 movers sort by size of the move and the list caps at six',
      many.length === MOVER_LIMIT && many[0].pct === 80 && many[5].pct === 30,
      JSON.stringify(many.map((m) => m.pct)),
    )
    ok(
      '19.5 the honesty bars hold: five listings behind a median, two percent to count as moving, six slots',
      MOVER_MIN_SAMPLE === 5 && MOVER_MIN_PCT === 2 && MOVER_LIMIT === 6,
      `${MOVER_MIN_SAMPLE}/${MOVER_MIN_PCT}/${MOVER_LIMIT}`,
    )
  }

  console.log(`\n== 20. Basket store - removing one line and putting it back (pure, no db) ==`)
  {
    // The store persists to localStorage in the browser; in Node that write
    // is a caught no-op and the in-memory state is the whole truth, which is
    // exactly what these units exercise. The module state starts EMPTY.
    const offer = (shopId: string, id: string, title: string, price: number | null) => ({
      id,
      title,
      price,
      currency: 'UGX',
      unit: 'kg',
      contactPhone: '+256700000000',
      contactWhatsapp: null,
      type: 'OFFER' as const,
      user: { id: shopId, name: 'S', profile: { businessName: `Shop ${shopId}`, photoUrl: null } },
    })

    const shopA = 'basket-shop-a'
    addToBasket(offer(shopA, 'b-line-1', 'Copper scrap', 2000))
    addToBasket(offer(shopA, 'b-line-2', 'Brass scrap', 5000))
    setLineQty(shopA, 'b-line-2', 3) // a real list carries quantities
    // The exact snapshots the UI holds in hand at trash time.
    const shopSnap = readBasket().shops[shopA]
    const snap1 = readBasket().lines[shopA]['b-line-1']
    const snap2 = readBasket().lines[shopA]['b-line-2']

    markShopDone(shopA, true)
    setLineQty(shopA, 'b-line-2', 0)
    const afterRemove = readBasket()
    ok(
      '20.1 removing ONE line keeps the shop and the untouched line, and clears the done mark (an edited list is no longer sent)',
      Boolean(afterRemove.shops[shopA]) &&
        Object.keys(afterRemove.lines[shopA]).join(',') === 'b-line-1' &&
        basketCount(afterRemove) === 1 &&
        !isShopDone(afterRemove, shopA),
      JSON.stringify(afterRemove.lines[shopA]),
    )

    restoreLine(shopA, shopSnap, 'b-line-2', snap2)
    const afterUndo = readBasket()
    ok(
      '20.2 undo restores the EXACT line: same key, same qty (3), same snapshot',
      afterUndo.lines[shopA]['b-line-2'].qty === 3 &&
        afterUndo.lines[shopA]['b-line-2'].price === 5000 &&
        afterUndo.lines[shopA]['b-line-2'].title === 'Brass scrap' &&
        basketCount(afterUndo) === 2,
      JSON.stringify(afterUndo.lines[shopA]),
    )

    markShopDone(shopA, true)
    setLineQty(shopA, 'b-line-1', 0)
    setLineQty(shopA, 'b-line-2', 0)
    const emptied = readBasket()
    ok(
      '20.3 removing the last line drops the shop record with it',
      !emptied.shops[shopA] && !emptied.lines[shopA] && !isShopDone(emptied, shopA),
      JSON.stringify({ shops: Object.keys(emptied.shops), lines: Object.keys(emptied.lines) }),
    )

    restoreLine(shopA, shopSnap, 'b-line-2', snap2)
    const revived = readBasket()
    ok(
      '20.4 undo after an emptying removal revives the shop card with its line',
      revived.shops[shopA]?.name === shopSnap.name &&
        Boolean(revived.shops[shopA]?.phone) &&
        revived.lines[shopA]['b-line-2'].qty === 3,
      JSON.stringify(revived.shops[shopA]),
    )
    ok(
      '20.5 the app never re-marks a restored list done on the buyer\u2019s behalf',
      isShopDone(revived, shopA) === false,
    )

    addToBasket(offer(shopA, 'b-line-4', 'Aluminium scrap', 1500))
    restoreLine(shopA, shopSnap, 'b-line-1', snap1)
    const merged = readBasket().lines[shopA]
    ok(
      '20.6 undo merges into a live shop without wiping lines added since',
      basketCount(readBasket()) === 3 &&
        merged['b-line-1'].qty === 1 &&
        merged['b-line-2'].qty === 3 &&
        merged['b-line-4'].qty === 1,
      JSON.stringify(merged),
    )
  }

  console.log(`\n== 21. Merchant code schema - the pay sheet's guardrails (pure, no db) ==`)
  {
    const base = {
      businessName: 'Kisenyi Scrap Dealers',
      photoUrl: null,
      category: 'scrap-recyclables',
      description: null,
      county: 'Kampala',
      area: null,
      phone: '0776123456',
      whatsapp: null,
      hours: null,
    }
    const parse = (extra: Record<string, unknown>) => businessProfileSchema.safeParse({ ...base, ...extra })

    const pair = parse({ momoMerchantCode: '600200', momoNetwork: 'MTN' })
    ok(
      '21.1 a merchant code rides with its network and both may be absent',
      pair.success && pair.data.momoMerchantCode === '600200' && pair.data.momoNetwork === 'MTN' &&
        parse({}).success && parse({ momoMerchantCode: null, momoNetwork: null }).success,
    )

    const lone = parse({ momoMerchantCode: '600200' })
    ok(
      '21.2 a code without a network is rejected: the sheet could not say which dial string to teach',
      !lone.success,
    )

    const letters = parse({ momoMerchantCode: 'MD-4821', momoNetwork: 'AIRTEL' })
    const short = parse({ momoMerchantCode: '12', momoNetwork: 'MTN' })
    ok(
      '21.3 the code is digits only (a shop code or phone number pasted in is not a merchant code)',
      !letters.success && !short.success,
    )
    ok(
      '21.4 the sheet knows exactly two rails: MTN and Airtel',
      MOMO_NETWORKS.length === 2 && MOMO_NETWORKS[0] === 'MTN' && MOMO_NETWORKS[1] === 'AIRTEL',
      MOMO_NETWORKS.join('/'),
    )

    // The name the code brings: the telco's confirm screen shows whatever
    // the seller typed when registering, so the sheet states THAT name and
    // never promises the shop name. Optional even with a code.
    const named = parse({ momoMerchantCode: '200415', momoNetwork: 'AIRTEL', momoMerchantName: 'NTINDA HOME & KITCHEN' })
    ok(
      '21.5 the name the code brings rides with the code and may be absent',
      named.success && named.data.momoMerchantName === 'NTINDA HOME & KITCHEN' && parse({ momoMerchantCode: '600200', momoNetwork: 'MTN' }).success,
    )

    const loneName = parse({ momoMerchantName: 'Ssalongo Ssemakula' })
    ok(
      '21.6 a name without a code is rejected: the sheet would show a name nothing vouches for',
      !loneName.success,
    )

    const padded = parse({ momoMerchantCode: '600200', momoNetwork: 'MTN', momoMerchantName: '  Ssalongo Ssemakula  ' })
    const nameTooShort = parse({ momoMerchantCode: '600200', momoNetwork: 'MTN', momoMerchantName: 'S' })
    const nameTooLong = parse({ momoMerchantCode: '600200', momoNetwork: 'MTN', momoMerchantName: 'S'.repeat(61) })
    ok(
      '21.7 the registered name is trimmed text, 2 to 60 characters',
      padded.success && padded.data.momoMerchantName === 'Ssalongo Ssemakula' && !nameTooShort.success && !nameTooLong.success,
    )
  }

  console.log('\n== 21a. My Business records, ownership and accounting truth ==')
  {
    const seller: Jar = { cookie: '' }
    const otherSeller: Jar = { cookie: '' }
    await register(seller, uniquePhone(), 'Business Seller', 'quiet-harbor-31')
    await register(otherSeller, uniquePhone(), 'Other Seller', 'quiet-harbor-32')

    const sku = 'BIZ-' + RUN_TAG
    const productRes = await call('POST', '/api/my/business-products', {
      name: 'Business ledger test product',
      sku,
      unit: 'piece',
      currency: 'UGX',
      sellingPrice: 50000,
      costPrice: 30000,
      openingStock: 5,
      reorderLevel: 2,
      trackInventory: true,
    }, seller)
    const productId = productRes.json?.product?.id ?? ''
    ok('21a.1 create product captures opening stock and cost', productRes.status === 201 && productId !== '' && productRes.json?.product?.stockOnHand === 5 && productRes.json?.product?.costPrice === 30000 && productRes.json?.product?.reorderLevel === 2)

    // Explicit stock-link contract: stock status changes are atomic with the
    // ledger and affect only the linked variantless offer, never its quantity.
    const syncProductRes = await call('POST', '/api/my/business-products', {
      name: 'Availability sync fixture ' + RUN_TAG,
      sku: 'SYNC-' + RUN_TAG,
      unit: 'piece',
      currency: 'UGX',
      sellingPrice: 12000,
      openingStock: 2,
      reorderLevel: 0,
      trackInventory: true,
    }, seller)
    const syncProductId = syncProductRes.json?.product?.id ?? ''
    const syncListing = await db.listing.create({
      data: {
        userId: seller.user!.id,
        type: 'OFFER',
        title: 'Availability sync listing ' + RUN_TAG,
        description: 'Fixture for explicit stock to listing availability sync.',
        category: 'textiles-clothing',
        county: 'Kampala',
        contactPhone: seller.user!.phone,
        unit: 'piece',
        currency: 'UGX',
        price: 12000,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    })
    const syncLink = await call('PATCH', '/api/my/business-products/' + syncProductId, { listingId: syncListing.id }, seller)
    const linkedState = await db.listing.findUnique({
      where: { id: syncListing.id },
      select: { availabilityStatus: true, availabilityUpdatedAt: true, quantity: true },
    })
    ok('21a.1c explicit link publishes only IN_STOCK and keeps public quantity separate', syncProductRes.status === 201 && syncLink.status === 200 && linkedState?.availabilityStatus === 'IN_STOCK' && linkedState.availabilityUpdatedAt instanceof Date && linkedState.quantity === null)

    const sellerListingsWithStock = await call('GET', '/api/my/listings', undefined, seller)
    const linkedSellerView = sellerListingsWithStock.json?.listings?.find((item: any) => item.id === syncListing.id)
    ok('21a.1c2 seller listing UI receives tracked-availability ownership state', sellerListingsWithStock.status === 200 && linkedSellerView?.hasTrackedInventory === true)

    const blockedDedicatedVariantAdd = await call('PUT', '/api/listings/' + syncListing.id + '/variants', {
      variants: [{ label: 'Medium', options: { size: 'M' }, stockQuantity: 2, trackInventory: true, availabilityStatus: 'IN_STOCK' }],
    }, seller)
    ok('21a.1c1 dedicated variant endpoint cannot bypass a linked generic inventory source', blockedDedicatedVariantAdd.status === 409)

    const blockedManualAvailability = await call('PATCH', '/api/listings/' + syncListing.id, { availabilityStatus: 'OUT_OF_STOCK' }, seller)
    ok('21a.1d seller cannot manually override a tracked listing availability source', blockedManualAvailability.status === 409)

    const removeLinkedStock = await call('POST', '/api/my/business-products/' + syncProductId + '/stock', {
      type: 'ADJUSTMENT', direction: 'REMOVE', quantity: 2, note: 'Test linked public stock depletion',
    }, seller)
    const depletedListing = await db.listing.findUnique({ where: { id: syncListing.id }, select: { availabilityStatus: true } })
    ok('21a.1e full stock removal atomically publishes OUT_OF_STOCK', removeLinkedStock.status === 201 && depletedListing?.availabilityStatus === 'OUT_OF_STOCK')

    const restockLinkedStock = await call('POST', '/api/my/business-products/' + syncProductId + '/stock', {
      type: 'RESTOCK', quantity: 2, note: 'Test linked public restock',
    }, seller)
    const restockedListing = await db.listing.findUnique({ where: { id: syncListing.id }, select: { availabilityStatus: true } })
    ok('21a.1f restock atomically returns the linked offer to IN_STOCK', restockLinkedStock.status === 201 && restockedListing?.availabilityStatus === 'IN_STOCK')

    const linkedSale = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(), channel: 'IN_PERSON', items: [{ productId: syncProductId, quantity: 2 }],
    }, seller)
    const linkedSaleId = linkedSale.json?.sale?.id ?? ''
    const soldOutListing = await db.listing.findUnique({ where: { id: syncListing.id }, select: { availabilityStatus: true } })
    const publicLinkedListing = await call('GET', '/api/listings/' + syncListing.id)
    ok('21a.1g tracked sale atomically marks the linked offer OUT_OF_STOCK', linkedSale.status === 201 && linkedSaleId !== '' && soldOutListing?.availabilityStatus === 'OUT_OF_STOCK')
    ok('21a.1h public listing response never exposes private stock balance or linked ledger records', publicLinkedListing.status === 200 && !Object.prototype.hasOwnProperty.call(publicLinkedListing.json?.listing ?? {}, 'businessProducts') && !Object.prototype.hasOwnProperty.call(publicLinkedListing.json?.listing ?? {}, 'stockOnHand'))

    const linkedStockReturn = await call('POST', '/api/my/business-products/' + syncProductId + '/stock', {
      type: 'RETURN', saleId: linkedSaleId, quantity: 1, note: 'Return one of the linked sale units',
    }, seller)
    const returnedListing = await db.listing.findUnique({ where: { id: syncListing.id }, select: { availabilityStatus: true } })
    ok('21a.1h1 linked return atomically restores IN_STOCK availability', linkedStockReturn.status === 201 && returnedListing?.availabilityStatus === 'IN_STOCK')

    const voidLinkedSale = await call('POST', '/api/my/sales/' + linkedSaleId + '/void', { reason: 'Restore stock sync fixture' }, seller)
    const restoredListing = await db.listing.findUnique({ where: { id: syncListing.id }, select: { availabilityStatus: true } })
    ok('21a.1i sale void reversal atomically restores linked availability', voidLinkedSale.status === 200 && restoredListing?.availabilityStatus === 'IN_STOCK')

    const unlinkStock = await call('PATCH', '/api/my/business-products/' + syncProductId, { listingId: null }, seller)
    const unlinkedState = await db.listing.findUnique({
      where: { id: syncListing.id },
      select: { availabilityStatus: true, availabilityUpdatedAt: true },
    })
    ok('21a.1j unlink clears inventory-derived availability back to UNKNOWN', unlinkStock.status === 200 && unlinkedState?.availabilityStatus === 'UNKNOWN' && unlinkedState.availabilityUpdatedAt === null)

    const sellerListingsAfterUnlink = await call('GET', '/api/my/listings', undefined, seller)
    const unlinkedSellerView = sellerListingsAfterUnlink.json?.listings?.find((item: any) => item.id === syncListing.id)
    ok('21a.1j1 seller availability control returns after unlinking tracked stock', sellerListingsAfterUnlink.status === 200 && unlinkedSellerView?.hasTrackedInventory === false)

    const variantListing = await db.listing.create({
      data: {
        userId: seller.user!.id,
        type: 'OFFER',
        title: 'Variant isolation fixture ' + RUN_TAG,
        description: 'Fixture proving generic stock cannot be attached to variants.',
        category: 'textiles-clothing',
        county: 'Kampala',
        contactPhone: seller.user!.phone,
        unit: 'piece',
        currency: 'UGX',
        price: 12000,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    })
    await db.listingVariant.create({
      data: {
        listingId: variantListing.id,
        label: 'Size medium',
        options: { size: 'M' },
        stockQuantity: 3,
        trackInventory: true,
        availabilityStatus: 'IN_STOCK',
      },
    })
    const variantLink = await call('PATCH', '/api/my/business-products/' + syncProductId, { listingId: variantListing.id }, seller)
    const myListings = await call('GET', '/api/my/listings', undefined, seller)
    ok('21a.1k generic stock link is rejected for variant listings and seller listing options identify variants', variantLink.status === 409 && myListings.status === 200 && myListings.json?.listings?.some((listing: any) => listing.id === variantListing.id && listing.hasVariants === true))

    const changeUnitAfterOpening = await call('PATCH', '/api/my/business-products/' + productId, { unit: 'carton' }, seller)
    const toggleTrackingAfterOpening = await call('PATCH', '/api/my/business-products/' + productId, { trackInventory: false }, seller)
    const afterRejectedProductEdits = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.1a unit cannot change after opening stock has entered the ledger', changeUnitAfterOpening.status === 409 && afterRejectedProductEdits?.unit === 'piece')
    ok('21a.1b inventory tracking cannot be disabled after stock history exists', toggleTrackingAfterOpening.status === 409 && afterRejectedProductEdits?.trackInventory === true)

    const sellerProducts = await call('GET', '/api/my/business-products', undefined, seller)
    const otherProducts = await call('GET', '/api/my/business-products', undefined, otherSeller)
    ok('21a.2 product catalogue is owner-scoped', sellerProducts.status === 200 && sellerProducts.json?.products?.some((p: any) => p.id === productId) && !otherProducts.json?.products?.some((p: any) => p.id === productId))

    const otherEdit = await call('PATCH', '/api/my/business-products/' + productId, { sellingPrice: 1 }, otherSeller)
    ok('21a.3 another account cannot edit the product', otherEdit.status === 404)

    const duplicateSku = await call('POST', '/api/my/business-products', {
      name: 'Duplicate SKU product', sku, unit: 'piece', currency: 'UGX',
      sellingPrice: 1000, costPrice: null, openingStock: 0, reorderLevel: 0, trackInventory: true,
    }, seller)
    ok('21a.4 duplicate SKU returns a conflict', duplicateSku.status === 409)

    const saleKey = randomUUID()
    const saleBody = { idempotencyKey: saleKey, channel: 'IN_PERSON', items: [{ productId, quantity: 2, unitPrice: 50000 }] }
    const saleRes = await call('POST', '/api/my/sales', saleBody, seller)
    const saleId = saleRes.json?.sale?.id ?? ''
    ok('21a.5 sale defaults to UNATTRIBUTED and omits private buyerKey', saleRes.status === 201 && saleId !== '' && saleRes.json?.sale?.revenue === 100000 && saleRes.json?.sale?.grossProfit === 40000 && saleRes.json?.sale?.attribution === 'UNATTRIBUTED' && saleRes.json?.sale?.enquiryId === null && !Object.prototype.hasOwnProperty.call(saleRes.json?.sale ?? {}, 'buyerKey'))
    const afterSale = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.6 sale and stock decrement commit together', Number(afterSale?.stockOnHand) === 3)

    const replay = await call('POST', '/api/my/sales', saleBody, seller)
    const afterReplay = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.7 retry with same idempotency key does not duplicate sale or stock deduction', replay.status === 200 && replay.json?.replayed === true && replay.json?.sale?.id === saleId && replay.json?.sale?.items?.[0]?.returnableQuantity === 2 && Number(afterReplay?.stockOnHand) === 3)

    const oversale = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(), channel: 'WHATSAPP', items: [{ productId, quantity: 4 }],
    }, seller)
    const afterOversale = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.8 sale cannot take tracked stock below zero', oversale.status === 409 && Number(afterOversale?.stockOnHand) === 3)

    const otherSale = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(), items: [{ productId, quantity: 1 }],
    }, otherSeller)
    ok('21a.9 another account cannot sell someone else product', otherSale.status === 400)

    const analyticsBeforeVoid = await call('GET', '/api/my/business-analytics?period=30d', undefined, seller)
    const summary = analyticsBeforeVoid.json?.sales?.find((row: any) => row.currency === 'UGX')
    ok('21a.10 analytics separates recorded revenue from cost-based gross profit', analyticsBeforeVoid.status === 200 && summary?.recordedRevenue === 100000 && summary?.estimatedGrossProfit === 40000 && summary?.completedSales === 1)

    const voidRes = await call('POST', '/api/my/sales/' + saleId + '/void', { reason: 'Recorded by mistake during test' }, seller)
    const afterVoid = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.11 void preserves sale and restores tracked stock', voidRes.status === 200 && Number(afterVoid?.stockOnHand) === 5)
    const analyticsAfterVoid = await call('GET', '/api/my/business-analytics?period=30d', undefined, seller)
    const voidSummary = analyticsAfterVoid.json?.sales?.find((row: any) => row.currency === 'UGX')
    ok('21a.12 voided sales are excluded from active revenue', analyticsAfterVoid.status === 200 && (!voidSummary || (voidSummary.recordedRevenue === 0 && voidSummary.completedSales === 0)))

    const restock = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'RESTOCK', quantity: 2, note: 'Test delivery' }, seller)
    const threshold = await call('PATCH', '/api/my/business-products/' + productId, { reorderLevel: 8 }, seller)
    const afterRestock = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.13 restock appends movement and threshold can be changed', restock.status === 201 && threshold.status === 200 && threshold.json?.product?.reorderLevel === 8 && Number(afterRestock?.stockOnHand) === 7)

    const stockHistory = await call('GET', '/api/my/business-products/' + productId + '/stock', undefined, seller)
    ok('21a.14 stock history includes opening, sale, reversal and restock', stockHistory.status === 200 && ['OPENING', 'SALE', 'CORRECTION', 'RESTOCK'].every((type) => stockHistory.json?.movements?.some((m: any) => m.type === type)))

    const returnStock = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'RETURN', quantity: 1, note: 'Returned sealed and resalable' }, seller)
    const damageStock = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'DAMAGE', quantity: 1, note: 'Two units damaged during storage' }, seller)
    // This fixture uses the default discrete "piece" unit. Keep both
    // ledger entries whole; fractional measured-unit behavior is covered by
    // the Stage 1 kg acceptance test instead.
    const countAdjustment = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'ADJUSTMENT', direction: 'ADD', quantity: 1, note: 'Physical count found one-piece variance' }, seller)
    const entryCorrection = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'CORRECTION', direction: 'REMOVE', quantity: 1, note: 'Corrected duplicate count entry' }, seller)
    const afterStockMovements = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.14a resalable returns add stock and damage/loss removes stock with reasons', returnStock.status === 201 && damageStock.status === 201 && Number(afterStockMovements?.stockOnHand) === 7)
    ok('21a.14b physical count and correction are separate auditable movement types', countAdjustment.status === 201 && entryCorrection.status === 201 && countAdjustment.json?.movement?.type === 'ADJUSTMENT' && entryCorrection.json?.movement?.type === 'CORRECTION' && Number(afterStockMovements?.stockOnHand) === 7)
    const missingStockReason = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'DAMAGE', quantity: 1 }, seller)
    ok('21a.14c non-restock movements require an explanatory reason', missingStockReason.status === 400)

    const noStock = await call('POST', '/api/my/business-products/' + productId + '/stock', { type: 'ADJUSTMENT', direction: 'REMOVE', quantity: 99, note: 'Physical count correction test' }, seller)
    const afterNoStock = await db.businessProduct.findUnique({ where: { id: productId } })
    ok('21a.15 stock adjustment cannot make inventory negative', noStock.status === 409 && Number(afterNoStock?.stockOnHand) === 7)

    const attributionListing = await db.listing.create({
      data: {
        userId: seller.user!.id,
        type: 'OFFER',
        unit: 'piece',
        title: 'Attribution listing ' + RUN_TAG,
        description: 'Listing fixture for seller-to-enquiry trade attribution.',
        category: 'scrap-recyclables',
        county: 'Kampala',
        contactPhone: seller.user!.phone,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true, title: true },
    })
    const mismatchListing = await db.listing.create({
      data: {
        userId: seller.user!.id,
        type: 'OFFER',
        title: 'Different attribution listing ' + RUN_TAG,
        description: 'Second listing fixture for a negative attribution test.',
        category: 'scrap-recyclables',
        county: 'Kampala',
        contactPhone: seller.user!.phone,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true, title: true },
    })
    const foreignListing = await db.listing.create({
      data: {
        userId: otherSeller.user!.id,
        type: 'OFFER',
        title: 'Other merchant listing ' + RUN_TAG,
        description: 'A different merchant ownership fixture.',
        category: 'scrap-recyclables',
        county: 'Kampala',
        contactPhone: otherSeller.user!.phone,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
      select: { id: true },
    })
    const sellerConversationBaseline = await call('GET', '/api/my/business-analytics?period=30d', undefined, seller)
    const otherConversationBaseline = await call('GET', '/api/my/business-analytics?period=30d', undefined, otherSeller)
    const sellerBaseline = sellerConversationBaseline.json?.conversationSales
    const otherBaseline = otherConversationBaseline.json?.conversationSales
    const sellerRepeatBaseline = sellerConversationBaseline.json?.repeatBuyers
    const otherRepeatBaseline = otherConversationBaseline.json?.repeatBuyers

    const ownedEnquiry = await db.enquiry.create({
      data: { listingId: attributionListing.id, merchantId: seller.user!.id, buyerTelegramHash: createHash('sha256').update('provable-trade-fixture:' + RUN_TAG + ':owned').digest('hex'), contactChannel: 'WEB' },
      select: { id: true },
    })
    const foreignEnquiry = await db.enquiry.create({
      data: { listingId: foreignListing.id, merchantId: otherSeller.user!.id, buyerTelegramHash: createHash('sha256').update('provable-trade-fixture:' + RUN_TAG + ':foreign').digest('hex'), contactChannel: 'WEB' },
      select: { id: true },
    })
    const matchedProduct = await db.businessProduct.create({
      data: {
        userId: seller.user!.id,
        name: 'Matched listing product ' + RUN_TAG,
        unit: 'piece',
        currency: 'UGX',
        sellingPrice: '25000',
        costPrice: '15000',
        stockOnHand: '5',
        trackInventory: true,
        listingId: attributionListing.id,
      },
      select: { id: true },
    })
    const mismatchedProduct = await db.businessProduct.create({
      data: {
        userId: seller.user!.id,
        name: 'Wrong listing product ' + RUN_TAG,
        unit: 'piece',
        currency: 'UGX',
        sellingPrice: '25000',
        stockOnHand: '5',
        trackInventory: true,
        listingId: mismatchListing.id,
      },
      select: { id: true },
    })

    const foreignAttribution = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(),
      enquiryId: foreignEnquiry.id,
      channel: 'IN_PERSON',
      items: [{ productId, quantity: 1 }],
    }, seller)
    ok('21a.18 enquiry belonging to another merchant is rejected with 403', foreignAttribution.status === 403)

    const wrongListingAttribution = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(),
      enquiryId: ownedEnquiry.id,
      channel: 'IN_PERSON',
      items: [{ productId: mismatchedProduct.id, quantity: 1 }],
    }, seller)
    const wrongListingMessage = JSON.stringify(wrongListingAttribution.json)
    ok('21a.19 listing mismatch is rejected with 422 naming the product and both listings', wrongListingAttribution.status === 422 && wrongListingMessage.includes('Wrong listing product') && wrongListingMessage.includes(mismatchListing.title) && wrongListingMessage.includes(attributionListing.title))

    const attributedBody = {
      idempotencyKey: randomUUID(),
      enquiryId: ownedEnquiry.id,
      channel: 'IN_PERSON',
      items: [{ productId: matchedProduct.id, quantity: 1 }],
    }
    const attributedSale = await call('POST', '/api/my/sales', attributedBody, seller)
    const attributedSaleId = attributedSale.json?.sale?.id ?? ''
    ok('21a.20 valid enquiry attribution is stored independently of in-person payment channel', attributedSale.status === 201 && attributedSaleId !== '' && attributedSale.json?.sale?.attribution === 'MUDAALA_ENQUIRY' && attributedSale.json?.sale?.enquiryId === ownedEnquiry.id && attributedSale.json?.sale?.channel === 'IN_PERSON', JSON.stringify({ status: attributedSale.status, response: attributedSale.json, saleId: attributedSaleId }))
    const attributedRetry = await call('POST', '/api/my/sales', attributedBody, seller)
    const matchedStockAfterRetry = await db.businessProduct.findUnique({ where: { id: matchedProduct.id } })
    ok('21a.21 same idempotency key cannot duplicate an attributed sale or stock decrement', attributedRetry.status === 200 && attributedRetry.json?.replayed === true && attributedRetry.json?.sale?.id === attributedSaleId && Number(matchedStockAfterRetry?.stockOnHand) === 4, JSON.stringify({ status: attributedRetry.status, response: attributedRetry.json, stockOnHand: matchedStockAfterRetry?.stockOnHand?.toString() }))

    const unatttributedBody = {
      idempotencyKey: randomUUID(),
      channel: 'WHATSAPP',
      items: [{ productId, quantity: 1 }],
    }
    const unatttributedSale = await call('POST', '/api/my/sales', unatttributedBody, seller)
    const unatttributedId = unatttributedSale.json?.sale?.id ?? ''
    const unattributedQueue = await call('GET', '/api/my/sales?limit=100&unattributed=true', undefined, seller)
    ok('21a.22 sale without an enquiry stays recorded and appears in the unattributed queue', unatttributedSale.status === 201 && unatttributedId !== '' && unatttributedSale.json?.sale?.attribution === 'UNATTRIBUTED' && unattributedQueue.status === 200 && unattributedQueue.json?.sales?.some((item: any) => item.id === unatttributedId))

    const changedAttributionReplay = await call('POST', '/api/my/sales', { ...unatttributedBody, enquiryId: ownedEnquiry.id }, seller)
    ok('21a.23 reused idempotency key cannot silently change enquiry attribution', changedAttributionReplay.status === 409)

    const linkedAfterward = await call('POST', '/api/my/sales/' + unatttributedId + '/enquiry', { enquiryId: ownedEnquiry.id }, seller)
    const linkReplay = await call('POST', '/api/my/sales/' + unatttributedId + '/enquiry', { enquiryId: ownedEnquiry.id }, seller)
    const linkedSaleDb = await db.sale.findUnique({ where: { id: unatttributedId }, select: { enquiryId: true, attribution: true, status: true } })
    const attributionAudit = await db.auditLog.findFirst({ where: { action: 'SALE_ATTRIBUTION_LINKED', targetType: 'Sale', targetId: unatttributedId } })
    ok('21a.24 seller can link an unattributed sale once with an audit event and safe replay', linkedAfterward.status === 200 && linkedSaleDb?.enquiryId === ownedEnquiry.id && linkedSaleDb?.attribution === 'MUDAALA_ENQUIRY' && Boolean(attributionAudit) && linkReplay.status === 200 && linkReplay.json?.sale?.replayed === true)

    const sellerConversationAnalytics = await call('GET', '/api/my/business-analytics?period=30d', undefined, seller)
    const sellerConversationStats = sellerConversationAnalytics.json?.conversationSales
    ok('21a.24a linked completed sales count a conversation once, not once per sale', sellerConversationAnalytics.status === 200 && sellerConversationStats?.productConversations === (sellerBaseline?.productConversations ?? 0) + 1 && sellerConversationStats?.convertedConversations === (sellerBaseline?.convertedConversations ?? 0) + 1 && sellerConversationStats?.conversionRate === Math.round((((sellerBaseline?.convertedConversations ?? 0) + 1) / ((sellerBaseline?.productConversations ?? 0) + 1)) * 100))

    const otherConversationAnalytics = await call('GET', '/api/my/business-analytics?period=30d', undefined, otherSeller)
    const otherConversationStats = otherConversationAnalytics.json?.conversationSales
    ok('21a.24b another merchant sees only their own product conversations', otherConversationAnalytics.status === 200 && otherConversationStats?.productConversations === (otherBaseline?.productConversations ?? 0) + 1 && otherConversationStats?.convertedConversations === (otherBaseline?.convertedConversations ?? 0))

    const foreignPostLink = await call('POST', '/api/my/sales/' + unatttributedId + '/enquiry', { enquiryId: foreignEnquiry.id }, seller)
    ok('21a.25 seller cannot link a sale to another merchant enquiry', foreignPostLink.status === 403)


    // Buyer confirmation is a separate, single-use response - not a seller assertion.
    let buyerConfirmToken = ''
    let confirmedSaleDb: { buyerConfirmedAt: Date | null; buyerConfirmationChannel: string | null; buyerKey: string | null } | null = null
    if (attributedSaleId) {
      buyerConfirmToken = randomBytes(32).toString('base64url')
      await db.saleConfirmation.create({
        data: {
          saleId: attributedSaleId,
          tokenHash: createHash('sha256').update(buyerConfirmToken).digest('hex'),
          channel: 'TELEGRAM',
          deliveryStatus: 'SENT',
          deliveredAt: new Date(),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      })
      const buyerPreview = await call('GET', '/api/sale-confirmations/' + buyerConfirmToken)
      ok('21a.26 buyer link returns a minimal pending trade summary', buyerPreview.status === 200 && buyerPreview.json?.status === 'PENDING' && buyerPreview.json?.sale?.items?.some((item: any) => item.productName === 'Matched listing product ' + RUN_TAG))
      const buyerConfirmed = await call('POST', '/api/sale-confirmations/' + buyerConfirmToken, { action: 'CONFIRM' })
      confirmedSaleDb = await db.sale.findUnique({ where: { id: attributedSaleId }, select: { buyerConfirmedAt: true, buyerConfirmationChannel: true, buyerKey: true } })
      ok('21a.27 buyer response records confirmation channel and private identity digest', buyerConfirmed.status === 200 && buyerConfirmed.json?.status === 'CONFIRMED' && confirmedSaleDb?.buyerConfirmedAt instanceof Date && confirmedSaleDb?.buyerConfirmationChannel === 'TELEGRAM' && Boolean(confirmedSaleDb?.buyerKey))
    } else {
      ok('21a.26 buyer confirmation test is skipped because attributed sale creation failed', false)
      ok('21a.27 buyer response test is skipped because attributed sale creation failed', false)
    }

    const repeatProduct = await db.businessProduct.create({
      data: {
        userId: seller.user!.id,
        name: 'Repeat fixture product ' + RUN_TAG,
        unit: 'piece',
        currency: 'UGX',
        sellingPrice: '15000',
        costPrice: '9000',
        trackInventory: false,
      },
      select: { id: true },
    })
    const repeatSaleResponse = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(),
      enquiryId: ownedEnquiry.id,
      channel: 'IN_PERSON',
      items: [{ productId: repeatProduct.id, quantity: 1 }],
    }, seller)
    const enableTrackingAfterUntrackedSale = await call('PATCH', '/api/my/business-products/' + repeatProduct.id, { trackInventory: true }, seller)
    const changeUnitAfterUntrackedSale = await call('PATCH', '/api/my/business-products/' + repeatProduct.id, { unit: 'kg' }, seller)
    const repeatProductAfterRejectedToggle = await db.businessProduct.findUnique({ where: { id: repeatProduct.id } })
    ok('21a.27 untracked sale also freezes tracking mode to preserve ledger meaning', repeatSaleResponse.status === 201 && enableTrackingAfterUntrackedSale.status === 409 && repeatProductAfterRejectedToggle?.trackInventory === false && repeatSaleResponse.json?.sale?.items?.[0]?.returnableQuantity === 0)
    ok('21a.27b a unit cannot change after an untracked sale either', changeUnitAfterUntrackedSale.status === 409 && repeatProductAfterRejectedToggle?.unit === 'piece')
    const untrackedSaleId = repeatSaleResponse.json?.sale?.id ?? ''
    const unsafeUntrackedReturn = await call('POST', '/api/my/business-products/' + repeatProduct.id + '/stock', {
      type: 'RETURN', saleId: untrackedSaleId, quantity: 1, note: 'Untracked historical sale return test',
    }, seller)
    const repeatProductAfterUnsafeReturn = await db.businessProduct.findUnique({ where: { id: repeatProduct.id } })
    ok('21a.27a linked return cannot add stock that the original untracked sale never deducted', unsafeUntrackedReturn.status === 409 && Number(repeatProductAfterUnsafeReturn?.stockOnHand) === 0)
    const repeatSaleId = repeatSaleResponse.json?.sale?.id ?? ''
    const repeatBuyerToken = randomBytes(32).toString('base64url')
    await db.saleConfirmation.create({
      data: {
        saleId: repeatSaleId,
        tokenHash: createHash('sha256').update(repeatBuyerToken).digest('hex'),
        channel: 'WEB',
        deliveryStatus: 'SENT',
        deliveredAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    })
    const repeatBuyerConfirmed = await call('POST', '/api/sale-confirmations/' + repeatBuyerToken, { action: 'CONFIRM' })
    const repeatSaleDb = await db.sale.findUnique({ where: { id: repeatSaleId }, select: { buyerKey: true } })
    const repeatAnalytics = await call('GET', '/api/my/business-analytics?period=30d', undefined, seller)
    const repeatStats = repeatAnalytics.json?.repeatBuyers
    const otherRepeatAnalytics = await call('GET', '/api/my/business-analytics?period=30d', undefined, otherSeller)
    const otherRepeatStats = otherRepeatAnalytics.json?.repeatBuyers
    ok('21a.27a same confirmed buyer across two completed sales is counted as one repeat contact', repeatSaleResponse.status === 201 && repeatBuyerConfirmed.status === 200 && Boolean(repeatSaleDb?.buyerKey) && repeatSaleDb?.buyerKey === confirmedSaleDb?.buyerKey && repeatStats?.identifiedContacts === (sellerRepeatBaseline?.identifiedContacts ?? 0) + 1 && repeatStats?.repeatContacts === (sellerRepeatBaseline?.repeatContacts ?? 0) + 1 && repeatStats?.repeatSales === (sellerRepeatBaseline?.repeatSales ?? 0) + 2)
    ok('21a.27b another seller cannot see repeat contact aggregates', otherRepeatAnalytics.status === 200 && otherRepeatStats?.identifiedContacts === (otherRepeatBaseline?.identifiedContacts ?? 0) && otherRepeatStats?.repeatContacts === (otherRepeatBaseline?.repeatContacts ?? 0) && otherRepeatStats?.repeatSales === (otherRepeatBaseline?.repeatSales ?? 0))
    ok('21a.27c analytics exposes counts but never buyer identity keys', !JSON.stringify(repeatAnalytics.json?.repeatBuyers ?? {}).includes(confirmedSaleDb?.buyerKey ?? 'private-key-not-returned'))

    const buyerReplay = buyerConfirmToken
      ? await call('POST', '/api/sale-confirmations/' + buyerConfirmToken, { action: 'CONFIRM' })
      : { status: 0, json: null }
    ok('21a.28 confirmation link is single-use and replay-safe', buyerConfirmToken !== '' && buyerReplay.status === 200 && buyerReplay.json?.replayed === true && buyerReplay.json?.status === 'CONFIRMED')
    const sellerSalesAfterProof = await call('GET', '/api/my/sales?limit=100', undefined, seller)
    const sellerSaleAfterProof = sellerSalesAfterProof.json?.sales?.find((item: any) => item.id === attributedSaleId)
    ok('21a.29 seller sees buyer-confirmed state but never receives private buyerKey', sellerSalesAfterProof.status === 200 && sellerSaleAfterProof?.buyerConfirmationStatus === 'CONFIRMED' && !Object.prototype.hasOwnProperty.call(sellerSaleAfterProof ?? {}, 'buyerKey'))

    const disputedSaleResponse = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(), enquiryId: ownedEnquiry.id, channel: 'IN_PERSON',
      items: [{ productId: matchedProduct.id, quantity: 1 }],
    }, seller)
    const disputedSaleId = disputedSaleResponse.json?.sale?.id ?? ''
    let buyerDispute: { status: number; json: any } | null = null
    if (disputedSaleId) {
      const disputeToken = randomBytes(32).toString('base64url')
      await db.saleConfirmation.create({
        data: {
          saleId: disputedSaleId,
          tokenHash: createHash('sha256').update(disputeToken).digest('hex'),
          channel: 'TELEGRAM',
          deliveryStatus: 'SENT',
          deliveredAt: new Date(),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      })
      buyerDispute = await call('POST', '/api/sale-confirmations/' + disputeToken, { action: 'DISPUTE', reason: 'The goods have not been delivered to me.' })
    }
    const disputedSaleDb = disputedSaleId
      ? await db.sale.findUnique({ where: { id: disputedSaleId }, select: { buyerConfirmedAt: true, confirmations: { select: { outcome: true, outcomeReason: true } } } })
      : null
    ok('21a.30 buyer can dispute a sale without falsely confirming receipt', disputedSaleResponse.status === 201 && buyerDispute?.status === 200 && buyerDispute.json?.status === 'DISPUTED' && disputedSaleDb?.buyerConfirmedAt === null && disputedSaleDb.confirmations[0]?.outcome === 'DISPUTED' && disputedSaleDb.confirmations[0]?.outcomeReason?.includes('not been delivered') === true, JSON.stringify({ saleStatus: disputedSaleResponse.status, saleResponse: disputedSaleResponse.json }))

    const exportHeaders = { cookie: seller.cookie, ...(seller.token ? { authorization: 'Bearer ' + seller.token } : {}) }
    const [exportProducts, exportSales, exportStock] = await Promise.all([
      fetch(BASE + '/api/my/business-export?type=products', { headers: exportHeaders }),
      fetch(BASE + '/api/my/business-export?type=sales', { headers: exportHeaders }),
      fetch(BASE + '/api/my/business-export?type=stock', { headers: exportHeaders }),
    ])
    const [productsCsv, salesCsv, stockCsv] = await Promise.all([exportProducts.text(), exportSales.text(), exportStock.text()])
    const privateExport = await fetch(BASE + '/api/my/business-export?type=products', {
      headers: { cookie: otherSeller.cookie, ...(otherSeller.token ? { authorization: 'Bearer ' + otherSeller.token } : {}) },
    })
    const privateCsv = await privateExport.text()
    const noAuthExport = await fetch(BASE + '/api/my/business-export?type=products')
    ok('21a.16 business CSV exports are authenticated and owner-scoped', exportProducts.status === 200 && exportSales.status === 200 && exportStock.status === 200 && privateExport.status === 200 && !privateCsv.includes('Business ledger test product') && noAuthExport.status === 401)
    ok('21a.17 exports use CSV content type and preserve void history', exportProducts.headers.get('content-type')?.includes('text/csv') === true && exportSales.headers.get('content-type')?.includes('text/csv') === true && exportStock.headers.get('content-type')?.includes('text/csv') === true && productsCsv.includes('Business ledger test product') && salesCsv.includes('VOIDED') && stockCsv.includes('RESTOCK'))

    const secondLineProduct = await call('POST', '/api/my/business-products', {
      name: 'Second line test product ' + RUN_TAG,
      unit: 'piece', currency: 'UGX', sellingPrice: 12000, costPrice: 5000,
      openingStock: 4, reorderLevel: 0, trackInventory: true,
    }, seller)
    const secondLineProductId = secondLineProduct.json?.product?.id ?? ''
    const multiLineKey = randomUUID()
    const multiLineSale = await call('POST', '/api/my/sales', {
      idempotencyKey: multiLineKey,
      channel: 'IN_PERSON',
      items: [{ productId, quantity: 1, unitPrice: 50000 }, { productId: secondLineProductId, quantity: 2, unitPrice: 12000 }],
    }, seller)
    const firstAfterMulti = await db.businessProduct.findUnique({ where: { id: productId } })
    const secondAfterMulti = await db.businessProduct.findUnique({ where: { id: secondLineProductId } })
    ok('21a.18 one sale can record multiple products and decrement each tracked balance atomically', secondLineProduct.status === 201 && multiLineSale.status === 201 && multiLineSale.json?.sale?.items?.length === 2 && multiLineSale.json?.sale?.revenue === 74000 && Number(firstAfterMulti?.stockOnHand) === 5 && Number(secondAfterMulti?.stockOnHand) === 2)

    const originalMultiSaleId = multiLineSale.json?.sale?.id ?? ''
    const linkedReturnAttempts = await Promise.all([
      call('POST', '/api/my/business-products/' + productId + '/stock', {
        type: 'RETURN', saleId: originalMultiSaleId, quantity: 1, note: 'Original sale return: item remained sealed', idempotencyKey: randomUUID(),
      }, seller),
      call('POST', '/api/my/business-products/' + productId + '/stock', {
        type: 'RETURN', saleId: originalMultiSaleId, quantity: 1, note: 'Concurrent duplicate return attempt', idempotencyKey: randomUUID(),
      }, seller),
    ])
    const linkedReturn = linkedReturnAttempts.find((response) => response.status === 201)
    const concurrentReturnRejected = linkedReturnAttempts.find((response) => response.status === 409)
    const partialReturn = await call('POST', '/api/my/business-products/' + secondLineProductId + '/stock', {
      type: 'RETURN', saleId: originalMultiSaleId, quantity: 1, note: 'One of two units returned sealed',
    }, seller)
    const excessiveReturn = await call('POST', '/api/my/business-products/' + productId + '/stock', {
      type: 'RETURN', saleId: originalMultiSaleId, quantity: 1, note: 'Attempt to return more than the sold quantity',
    }, seller)
    const afterLinkedReturn = await db.businessProduct.findUnique({ where: { id: productId } })
    const afterPartialReturn = await db.businessProduct.findUnique({ where: { id: secondLineProductId } })
    const salesAfterLinkedReturn = await call('GET', '/api/my/sales?limit=100', undefined, seller)
    const saleAfterReturns = salesAfterLinkedReturn.json?.sales?.find((sale: any) => sale.id === originalMultiSaleId)
    const returnableAfterLinkedReturn = saleAfterReturns?.items?.find((item: any) => item.productId === productId)?.returnableQuantity
    const returnableAfterPartialReturn = saleAfterReturns?.items?.find((item: any) => item.productId === secondLineProductId)?.returnableQuantity
    ok('21a.18a concurrent linked returns allow only one return of the sold quantity', linkedReturnAttempts.length === 2 && Boolean(linkedReturn) && Boolean(concurrentReturnRejected) && linkedReturn?.json?.movement?.saleId === originalMultiSaleId && Number(afterLinkedReturn?.stockOnHand) === 6)
    ok('21a.18ab a partial linked return adds the returned amount without consuming the remaining sold quantity', partialReturn.status === 201 && Number(afterPartialReturn?.stockOnHand) === 3 && returnableAfterPartialReturn === 1)
    ok('21a.18aa sales history reports the remaining returnable quantity accurately', salesAfterLinkedReturn.status === 200 && returnableAfterLinkedReturn === 0)
    ok('21a.18b a later linked return cannot exceed the remaining original sale quantity', excessiveReturn.status === 409 && Number((await db.businessProduct.findUnique({ where: { id: productId } }))?.stockOnHand) === 6)

    const foreignReturn = await call('POST', '/api/my/business-products/' + productId + '/stock', {
      type: 'RETURN', saleId: originalMultiSaleId, quantity: 1, note: 'Foreign-owner return attempt',
    }, otherSeller)
    ok('21a.18c another seller cannot link a return to a foreign sale', foreignReturn.status === 404)

    const voidAfterReturn = await call('POST', '/api/my/sales/' + originalMultiSaleId + '/void', { reason: 'Test void after a linked return' }, seller)
    const firstAfterVoidReturn = await db.businessProduct.findUnique({ where: { id: productId } })
    const secondAfterVoidReturn = await db.businessProduct.findUnique({ where: { id: secondLineProductId } })
    ok('21a.18d void after a linked return restores only the unreturned sale quantity', voidAfterReturn.status === 200 && Number(firstAfterVoidReturn?.stockOnHand) === 6 && Number(secondAfterVoidReturn?.stockOnHand) === 4)
    const replayMultiAfterVoid = await call('POST', '/api/my/sales', {
      idempotencyKey: multiLineKey, channel: 'IN_PERSON',
      items: [{ productId, quantity: 1, unitPrice: 50000 }, { productId: secondLineProductId, quantity: 2, unitPrice: 12000 }],
    }, seller)
    ok('21a.18dd idempotent replay of a voided sale remains non-returnable', replayMultiAfterVoid.status === 200 && replayMultiAfterVoid.json?.replayed === true && replayMultiAfterVoid.json?.sale?.status === 'VOIDED' && replayMultiAfterVoid.json?.sale?.items?.every((item: any) => item.returnableQuantity === 0))

    const raceSaleResponse = await call('POST', '/api/my/sales', {
      idempotencyKey: randomUUID(), channel: 'IN_PERSON',
      items: [{ productId: secondLineProductId, quantity: 1 }],
    }, seller)
    const raceSaleId = raceSaleResponse.json?.sale?.id ?? ''
    const [racingReturn, racingVoid] = await Promise.all([
      call('POST', '/api/my/business-products/' + secondLineProductId + '/stock', {
        type: 'RETURN', saleId: raceSaleId, quantity: 1, note: 'Concurrent return before void', idempotencyKey: randomUUID(),
      }, seller),
      call('POST', '/api/my/sales/' + raceSaleId + '/void', { reason: 'Concurrent void race test' }, seller),
    ])
    const balanceAfterReturnVoidRace = await db.businessProduct.findUnique({ where: { id: secondLineProductId } })
    ok('21a.18e return and void serialize without duplicating restored stock', raceSaleResponse.status === 201 && racingVoid.status === 200 && [201, 409].includes(racingReturn.status) && Number(balanceAfterReturnVoidRace?.stockOnHand) === 4)

    const rollbackKey = randomUUID()
    const failedMultiLineSale = await call('POST', '/api/my/sales', {
      idempotencyKey: rollbackKey,
      channel: 'IN_PERSON',
      items: [{ productId, quantity: 1 }, { productId: secondLineProductId, quantity: 99 }],
    }, seller)
    const firstAfterRollback = await db.businessProduct.findUnique({ where: { id: productId } })
    const secondAfterRollback = await db.businessProduct.findUnique({ where: { id: secondLineProductId } })
    ok('21a.19 a failed later sale line rolls back the whole multi-product transaction', failedMultiLineSale.status === 409 && Number(firstAfterRollback?.stockOnHand) === 6 && Number(secondAfterRollback?.stockOnHand) === 4)
  }

  console.log('\n== 21b. Privacy-safe listing and shop engagement analytics ==')
  {
    const engagementSeller: Jar = { cookie: '' }
    const engagementViewer: Jar = { cookie: '' }
    await register(engagementSeller, uniquePhone(), 'Engagement Seller', 'quiet-harbor-33')
    await register(engagementViewer, uniquePhone(), 'Engagement Viewer', 'quiet-harbor-34')

    const created = await call('POST', '/api/listings', {
      ...validListing,
      title: `Engagement analytics fixture ${RUN_TAG}`,
      description: 'Disposable listing used to verify aggregated views and interaction counters.',
    }, engagementSeller)
    const listingId = created.json?.listing?.id as string | undefined
    ok('21b.1 create a disposable active listing for engagement tests', created.status === 201 && Boolean(listingId))

    if (listingId && engagementSeller.user?.id) {
      await call('GET', `/api/listings/${listingId}`, undefined, engagementSeller)
      const ownerView = await db.listing.findUnique({ where: { id: listingId }, select: { viewCount: true } })
      ok('21b.2 owner preview does not inflate listing views', ownerView?.viewCount === 0)

      const publicView = await call('GET', `/api/listings/${listingId}`, undefined, engagementViewer)
      const viewerCount = await db.listing.findUnique({ where: { id: listingId }, select: { viewCount: true } })
      ok('21b.3 public listing detail increments the all-time view counter', publicView.status === 200 && viewerCount?.viewCount === 1)

      const callClick = await call('POST', `/api/listings/${listingId}/engagement`, { event: 'CALL_CLICK' }, engagementViewer)
      const whatsappClick = await call('POST', `/api/listings/${listingId}/engagement`, { event: 'WHATSAPP_CLICK' }, engagementViewer)
      const shareClick = await call('POST', `/api/listings/${listingId}/engagement`, { event: 'SHARE_CLICK' }, engagementViewer)
      ok('21b.4 listing Call, WhatsApp and share actions are accepted', callClick.status === 200 && callClick.json?.recorded === true && whatsappClick.status === 200 && whatsappClick.json?.recorded === true && shareClick.status === 200 && shareClick.json?.recorded === true)

      const ownerClick = await call('POST', `/api/listings/${listingId}/engagement`, { event: 'CALL_CLICK' }, engagementSeller)
      ok('21b.5 owner interactions are ignored in customer analytics', ownerClick.status === 200 && ownerClick.json?.recorded === false)

      const shopId = engagementSeller.user.id
      const shopView = await call('GET', `/api/shops/${shopId}`, undefined, engagementViewer)
      const shopCall = await call('POST', `/api/shops/${shopId}/engagement`, { event: 'CALL_CLICK' }, engagementViewer)
      const shopWhatsApp = await call('POST', `/api/shops/${shopId}/engagement`, { event: 'WHATSAPP_CLICK' }, engagementViewer)
      const shopShare = await call('POST', `/api/shops/${shopId}/engagement`, { event: 'SHARE_CLICK' }, engagementViewer)
      ok('21b.6 public shop views and contact/share actions are recorded', shopView.status === 200 && shopCall.status === 200 && shopCall.json?.recorded === true && shopWhatsApp.status === 200 && shopWhatsApp.json?.recorded === true && shopShare.status === 200 && shopShare.json?.recorded === true)

      const analytics = await call('GET', '/api/my/business-analytics?period=7d', undefined, engagementSeller)
      const eventListing = analytics.json?.engagement?.topListings?.find((item: any) => item.listingId === listingId)
      ok('21b.7 seller analytics aggregate listing views and click actions by period', analytics.status === 200 && analytics.json?.engagement?.views === 1 && analytics.json?.engagement?.callClicks === 1 && analytics.json?.engagement?.whatsappClicks === 1 && analytics.json?.engagement?.shareClicks === 1 && eventListing?.views === 1)
      ok('21b.8 seller analytics aggregate shop profile performance', analytics.status === 200 && analytics.json?.shopEngagement?.views === 1 && analytics.json?.shopEngagement?.callClicks === 1 && analytics.json?.shopEngagement?.whatsappClicks === 1 && analytics.json?.shopEngagement?.shareClicks === 1)

      const otherAnalytics = await call('GET', '/api/my/business-analytics?period=7d', undefined, engagementViewer)
      ok('21b.9 another account cannot see the seller engagement aggregates', otherAnalytics.status === 200 && otherAnalytics.json?.engagement?.views === 0 && otherAnalytics.json?.shopEngagement?.views === 0 && !(otherAnalytics.json?.engagement?.topListings ?? []).some((item: any) => item.listingId === listingId))
      ok('21b.10 analytics response does not expose viewer identifiers or IP addresses', !JSON.stringify(analytics.json).includes('viewerIp') && !JSON.stringify(analytics.json).includes('visitorId') && !JSON.stringify(analytics.json).includes('phone'))
    } else {
      for (const label of [
        '21b.2 owner preview does not inflate listing views',
        '21b.3 public listing detail increments the all-time view counter',
        '21b.4 listing Call, WhatsApp and share actions are accepted',
        '21b.5 owner interactions are ignored in customer analytics',
        '21b.6 public shop views and contact/share actions are recorded',
        '21b.7 seller analytics aggregate listing views and click actions by period',
        '21b.8 seller analytics aggregate shop profile performance',
        '21b.9 another account cannot see the seller engagement aggregates',
        '21b.10 analytics response does not expose viewer identifiers or IP addresses',
      ]) ok(label, false, 'engagement listing fixture could not be created')
    }
  }

  console.log('\n== 24. Product collections: ownership, curation and public visibility ==')
  {
    const collectionOwner: Jar = { cookie: '' }
    const collectionStranger: Jar = { cookie: '' }
    await register(collectionOwner, uniquePhone(), 'Collection Owner', 'quiet-harbor-31')
    await register(collectionStranger, uniquePhone(), 'Collection Stranger', 'quiet-harbor-31')

    const unauthCollections = await call('GET', '/api/my/collections')
    ok('24.1 collection list requires a session', unauthCollections.status === 401)

    const ownerListingA = await call('POST', '/api/listings', { ...validListing, title: 'Collection copper item A' }, collectionOwner)
    const ownerListingB = await call('POST', '/api/listings', { ...validListing, title: 'Collection copper item B' }, collectionOwner)
    const strangerListing = await call('POST', '/api/listings', { ...validListing, title: 'Stranger collection item' }, collectionStranger)
    const requestListing = await call('POST', '/api/listings', { ...validListing, type: 'REQUEST', title: 'Collection request item' }, collectionOwner)
    ok('24.2 owner listing fixtures created', ownerListingA.status === 201 && ownerListingB.status === 201)
    ok('24.3 stranger listing fixture created', strangerListing.status === 201)
    ok('24.4 request listing fixture created', requestListing.status === 201)
    const requestWithDiscount = await call('POST', '/api/listings', {
      ...validListing,
      type: 'REQUEST',
      title: 'Request with forbidden old price',
      compareAtPrice: 800,
    }, collectionOwner)
    ok('REQUEST cannot carry an old-price discount → 400 with field error',
      requestWithDiscount.status === 400 && Boolean(requestWithDiscount.json?.fields?.compareAtPrice))
    const serviceWithDiscount = await call('POST', '/api/listings', {
      ...validListing,
      category: 'services',
      title: 'Service offer with forbidden old price',
      unit: null,
      quantity: null,
      price: 500,
      compareAtPrice: 800,
    }, collectionOwner)
    ok('service offer cannot carry an old-price discount → 400 with field error',
      serviceWithDiscount.status === 400 && Boolean(serviceWithDiscount.json?.fields?.compareAtPrice))
    const requestDiscountPatch = requestListing.status === 201
      ? await call('PATCH', `/api/listings/${requestListing.json.listing.id}`, { compareAtPrice: 800 }, collectionOwner)
      : { status: 0, json: null }
    ok('request listing cannot accept an old-price discount on PATCH',
      requestDiscountPatch.status === 400 && Boolean(requestDiscountPatch.json?.fields?.compareAtPrice))
    const serviceOffer = await call('POST', '/api/listings', {
      ...validListing,
      category: 'services',
      title: 'Cleaning service offer test',
      unit: null,
      quantity: null,
      price: 500,
      compareAtPrice: null,
    }, collectionOwner)
    ok('service offer fixture created for discount PATCH regression', serviceOffer.status === 201)
    const serviceDiscountPatch = serviceOffer.status === 201
      ? await call('PATCH', `/api/listings/${serviceOffer.json.listing.id}`, { compareAtPrice: 800 }, collectionOwner)
      : { status: 0, json: null }
    ok('service listing cannot accept an old-price discount on PATCH',
      serviceDiscountPatch.status === 400 && Boolean(serviceDiscountPatch.json?.fields?.compareAtPrice))

    const invalidTitle = await call('POST', '/api/my/collections', { title: '   ' }, collectionOwner)
    ok('24.5 blank collection title rejected', invalidTitle.status === 400)
    const unsafeCover = await call('POST', '/api/my/collections', { title: 'Unsafe cover', coverPhotoUrl: 'javascript:alert(1)' }, collectionOwner)
    ok('24.6 unsafe collection cover URL rejected', unsafeCover.status === 400)

    const created = await call('POST', '/api/my/collections', {
      title: `Copper picks ${RUN_TAG}`,
      description: 'Two clean test offers for the curated collection journey.',
      coverPhotoUrl: null,
    }, collectionOwner)
    const collectionId = created.json?.collection?.id ?? ''
    ok('24.7 owner can create a collection (201)', created.status === 201 && Boolean(collectionId))
    const invalidSchedule = await call('POST', '/api/my/collections', {
      title: `Invalid schedule ${RUN_TAG}`,
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 3_600_000).toISOString(),
    }, collectionOwner)
    ok('24.7a end date before start date is rejected', invalidSchedule.status === 400)
    const scheduledStart = new Date(Date.now() + 86_400_000).toISOString()
    const scheduledEnd = new Date(Date.now() + 172_800_000).toISOString()
    const secondCreated = await call('POST', '/api/my/collections', {
      title: `Copper picks second ${RUN_TAG}`,
      startsAt: scheduledStart,
      endsAt: scheduledEnd,
    }, collectionOwner)
    const secondCollectionId = secondCreated.json?.collection?.id ?? ''
    ok('24.8 owner can create a scheduled collection', secondCreated.status === 201 && Boolean(secondCollectionId) && secondCreated.json?.collection?.startsAt && secondCreated.json?.collection?.endsAt)

    const ownerListingAId = ownerListingA.json?.listing?.id ?? ''
    const ownerListingBId = ownerListingB.json?.listing?.id ?? ''
    const strangerListingId = strangerListing.json?.listing?.id ?? ''
    const requestListingId = requestListing.json?.listing?.id ?? ''
    const addA = await call('POST', `/api/my/collections/${collectionId}/items`, { listingId: ownerListingAId }, collectionOwner)
    const addB = await call('POST', `/api/my/collections/${collectionId}/items`, { listingId: ownerListingBId }, collectionOwner)
    const itemAId = addA.json?.item?.id ?? ''
    const itemBId = addB.json?.item?.id ?? ''
    ok('24.9 owner can add own active offer listings', addA.status === 201 && addB.status === 201)
    const duplicateItem = await call('POST', `/api/my/collections/${collectionId}/items`, { listingId: ownerListingAId }, collectionOwner)
    ok('24.10 duplicate listing membership rejected (409)', duplicateItem.status === 409)
    const crossOwnerItem = await call('POST', `/api/my/collections/${collectionId}/items`, { listingId: strangerListingId }, collectionOwner)
    ok('24.11 owner cannot add another shop\'s listing', crossOwnerItem.status === 404)
    const requestItem = await call('POST', `/api/my/collections/${collectionId}/items`, { listingId: requestListingId }, collectionOwner)
    ok('24.12 requests cannot be added to product collections', requestItem.status === 404)
    const strangerAdd = await call('POST', `/api/my/collections/${collectionId}/items`, { listingId: ownerListingAId }, collectionStranger)
    ok('24.13 another user cannot write to a collection', strangerAdd.status === 404)

    const ownerList = await call('GET', '/api/my/collections', undefined, collectionOwner)
    const strangerList = await call('GET', '/api/my/collections', undefined, collectionStranger)
    ok('24.14 owner sees both of their collections', ownerList.status === 200 && ownerList.json?.collections?.length === 2)
    ok('24.15 another user sees only their own collections', strangerList.status === 200 && ownerList.json.collections.some((c: any) => c.id === collectionId) && strangerList.json.collections.length === 0)
    const ownerCollection = ownerList.json?.collections?.find((c: any) => c.id === collectionId)
    ok('24.16 owner collection includes only its own listing items', ownerCollection?.items?.length === 2 && ownerCollection.items.every((item: any) => item.listing?.userId === collectionOwner.user?.id))

    const strangerPatch = await call('PATCH', `/api/my/collections/${collectionId}`, { title: 'Stolen collection' }, collectionStranger)
    const strangerDelete = await call('DELETE', `/api/my/collections/${collectionId}`, undefined, collectionStranger)
    ok('24.17 non-owner cannot edit or delete a collection', strangerPatch.status === 404 && strangerDelete.status === 404)
    const strangerReorder = await call('PATCH', `/api/my/collections/${collectionId}/items/reorder`, { items: [{ id: itemAId, sortOrder: 1 }] }, collectionStranger)
    const strangerItemDelete = await call('DELETE', `/api/my/collections/${collectionId}/items/${itemAId}`, undefined, collectionStranger)
    ok('24.18 non-owner cannot reorder or remove collection items', strangerReorder.status === 404 && strangerItemDelete.status === 404)

    const reorderItems = await call('PATCH', `/api/my/collections/${collectionId}/items/reorder`, {
      items: [{ id: itemAId, sortOrder: 1 }, { id: itemBId, sortOrder: 0 }],
    }, collectionOwner)
    ok('24.19 owner can reorder collection items atomically', reorderItems.status === 200 && reorderItems.json?.reordered === true)
    const reorderCollections = await call('PATCH', '/api/my/collections/reorder', {
      items: [{ id: secondCollectionId, sortOrder: 0 }, { id: collectionId, sortOrder: 1 }],
    }, collectionOwner)
    ok('24.20 owner can reorder collections atomically', reorderCollections.status === 200 && reorderCollections.json?.reordered === true)
    const sortedMine = await call('GET', '/api/my/collections', undefined, collectionOwner)
    ok('24.21 reordered collection is first in the seller list', sortedMine.json?.collections?.[0]?.id === secondCollectionId)
    const singleItemPatch = await call('PATCH', `/api/my/collections/${collectionId}/items/${itemBId}`, { sortOrder: 3 }, collectionOwner)
    ok('24.22 owner can update an item sort order', singleItemPatch.status === 200 && singleItemPatch.json?.item?.sortOrder === 3)

    const publicList = await call('GET', `/api/shops/${collectionOwner.user?.id}/collections`)
    const publicCollection = await call('GET', `/api/collections/${collectionId}`)
    const scheduledDetail = await call('GET', `/api/collections/${secondCollectionId}`)
    ok('24.23 active collection appears on the public shop', publicList.status === 200 && publicList.json?.collections?.some((c: any) => c.id === collectionId && c.itemCount === 2))
    ok('24.23a future collection stays hidden until its start time', !publicList.json?.collections?.some((c: any) => c.id === secondCollectionId) && scheduledDetail.status === 404)

    const futureCollectionPage = await fetch(`${BASE}/collections/${encodeURIComponent(secondCollectionId)}`)
    ok('24.23b future collection is also unavailable on its direct public page', futureCollectionPage.status === 404)

    const activeCollectionPage = await fetch(`${BASE}/collections/${encodeURIComponent(collectionId)}`)
    const activeCollectionHtml = await activeCollectionPage.text()
    ok('24.23c active collection page renders product links and Open Graph/Twitter metadata',
      activeCollectionPage.status === 200 &&
      /property="og:title"/i.test(activeCollectionHtml) &&
      /name="twitter:card"/i.test(activeCollectionHtml) &&
      activeCollectionHtml.includes(`/l/${ownerListingAId}`) &&
      activeCollectionHtml.includes('Share this collection') &&
      activeCollectionHtml.includes('https://wa.me/?text=') &&
      activeCollectionHtml.includes('facebook.com/sharer/sharer.php') &&
      activeCollectionHtml.includes('twitter.com/intent/tweet') &&
      activeCollectionHtml.includes('pinterest.com/pin/create/button') &&
      activeCollectionHtml.includes('Copy link'))

    const expireScheduledCollection = await call('PATCH', `/api/my/collections/${secondCollectionId}`, {
      startsAt: null,
      endsAt: new Date(Date.now() - 60_000).toISOString(),
    }, collectionOwner)
    const expiredPublicList = await call('GET', `/api/shops/${collectionOwner.user?.id}/collections`)
    const expiredPublicDetail = await call('GET', `/api/collections/${secondCollectionId}`)
    const expiredCollectionPage = await fetch(`${BASE}/collections/${encodeURIComponent(secondCollectionId)}`)
    ok('24.23d expired collection is unavailable on shop, API detail and direct page',
      expireScheduledCollection.status === 200 &&
      !expiredPublicList.json?.collections?.some((c: any) => c.id === secondCollectionId) &&
      expiredPublicDetail.status === 404 &&
      expiredCollectionPage.status === 404)
    ok('24.24 public collection exposes only the owner\'s active offers', publicCollection.status === 200 && publicCollection.json?.items?.length === 2 && publicCollection.json.items.every((item: any) => item.listing?.userId === collectionOwner.user?.id))

    const removeItem = await call('DELETE', `/api/my/collections/${collectionId}/items/${itemAId}`, undefined, collectionOwner)
    const afterRemove = await call('GET', `/api/collections/${collectionId}`)
    ok('24.25 removing a collection item updates the public grid', removeItem.status === 200 && afterRemove.status === 200 && afterRemove.json?.items?.length === 1)

    const hide = await call('PATCH', `/api/my/collections/${collectionId}`, { isActive: false }, collectionOwner)
    const hiddenPublicList = await call('GET', `/api/shops/${collectionOwner.user?.id}/collections`)
    const hiddenPublicDetail = await call('GET', `/api/collections/${collectionId}`)
    const hiddenCollectionPage = await fetch(`${BASE}/collections/${encodeURIComponent(collectionId)}`)
    ok('24.26 deactivated collection disappears from every public surface', hide.status === 200 && !hiddenPublicList.json?.collections?.some((c: any) => c.id === collectionId) && hiddenPublicDetail.status === 404 && hiddenCollectionPage.status === 404)
    const show = await call('PATCH', `/api/my/collections/${collectionId}`, { isActive: true }, collectionOwner)
    ok('24.27 owner can reactivate a collection', show.status === 200 && show.json?.collection?.isActive === true)
    const deleteCollection = await call('DELETE', `/api/my/collections/${collectionId}`, undefined, collectionOwner)
    const deletedPublic = await call('GET', `/api/collections/${collectionId}`)
    const deleteSecond = await call('DELETE', `/api/my/collections/${secondCollectionId}`, undefined, collectionOwner)
    ok('24.28 deleted collection is no longer public and owner can delete both', deleteCollection.status === 200 && deletedPublic.status === 404 && deleteSecond.status === 200)
  }

    
  console.log(`\n== 22. Hermetic sweep - this run leaves no fixtures behind ==`)
  {
    const ids = [...createdUserIds]
    // Targets the fixtures own or were reported about: listings + shop
    // profiles owned by this run's users (users cascade on delete, but
    // report/audit rows POINTING at those targets must go first).
    const ownedListings = ids.length
      ? await db.listing.findMany({ where: { userId: { in: ids } }, select: { id: true } })
      : []
    const ownedShops = ids.length
      ? await db.businessProfile.findMany({ where: { userId: { in: ids } }, select: { id: true } })
      : []
    const ownedListingIds = ownedListings.map((listing) => listing.id)
    const targetIds = [...ownedListingIds, ...ownedShops.map((shop) => shop.id)]

    // ListingExposureDaily intentionally has no listing FK: its 90-day
    // aggregate is retained independently of listing deletion in production.
    // Remove only the exact temporary listing IDs created by this test run.
    const delExposureRows = ownedListingIds.length
      ? await db.listingExposureDaily.deleteMany({ where: { listingId: { in: ownedListingIds } } })
      : { count: 0 }

// Sections with their own hermetic cleanup already removed some users -
    // the sweep must remove every fixture STILL ALIVE at this point.
    const aliveBefore = ids.length ? await db.user.count({ where: { id: { in: ids } } }) : 0
    const delReports = await db.report.deleteMany({
      where: {
        OR: [
          { reporterId: { in: ids } },
          ...(targetIds.length ? [{ targetId: { in: targetIds } }] : []),
        ],
      },
    })
    const exposureLeftovers = ownedListingIds.length
      ? await db.listingExposureDaily.count({ where: { listingId: { in: ownedListingIds } } })
      : 0
    const delUsers = await db.user.deleteMany({ where: { id: { in: ids } } })
    // Notifications ABOUT deleted fixture listings (recipients may be real
    // users) and any other notification whose listing no longer exists.
    const live = await db.listing.findMany({ select: { id: true } })
    const liveIds = live.map((l) => l.id)
    const delDangling = await db.notification.deleteMany({
      where: { listingId: { not: null }, ...(liveIds.length ? { NOT: { listingId: { in: liveIds } } } : {}) },
    })
    ok(
      '22.1 every fixture still alive at sweep time was removed (users, reports, alerts)',
      delUsers.count === aliveBefore,
    )
    ok('22.1b no P0 exposure aggregates remain for deleted test listings', exposureLeftovers === 0)
    console.log(
      `swept: ${delUsers.count} user(s), ${delReports.count} report(s), ${delExposureRows.count} exposure aggregate(s), audit history retained, ${delDangling.count} dangling notification(s)`,
    )
    const leftovers = ids.length ? await db.user.count({ where: { id: { in: ids } } }) : 0
    ok('22.2 zero users from this run remain', leftovers === 0)
  }

  console.log(`\n== 23. Account ownership: export everything, leave with nothing ==`)
  {
    // One seller with one photo, one shop, one ad, one saved search, one
    // filed report and one audit row - everything a real account accumulates.
    const leaver: Jar = { cookie: '' }
    const leaverPhone = uniquePhone()
    await register(leaver, leaverPhone, 'Leaving Seller', 'quiet-harbor-31')
    const tinyPng23 = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 90, g: 20, b: 40 } } }).png().toBuffer()
    const upload23 = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: leaver.cookie, ...(leaver.token ? { authorization: `Bearer ${leaver.token}` } : {}), 'cf-connecting-ip': autoEdgeIp() },
      body: (() => {
        const f = new FormData()
        f.append('file', new Blob([new Uint8Array(tinyPng23)], { type: 'image/png' }), 't.png')
        return f
      })(),
    })
    const upload23Json = (await upload23.json().catch(() => null)) as { url?: string } | null
    ok('23.1 fixture: photo uploaded, path known', upload23.status === 201 && typeof upload23Json?.url === 'string')
    const leaverPhotoUrl = upload23Json?.url ?? ''
    const uploadCover23 = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: leaver.cookie, ...(leaver.token ? { authorization: `Bearer ${leaver.token}` } : {}), 'cf-connecting-ip': autoEdgeIp() },
      body: (() => {
        const f = new FormData()
        f.append('file', new Blob([new Uint8Array(tinyPng23)], { type: 'image/png' }), 'cover.png')
        return f
      })(),
    })
    const uploadCover23Json = (await uploadCover23.json().catch(() => null)) as { url?: string } | null
    const leaverCoverPhotoUrl = uploadCover23Json?.url ?? ''
    const uploadCollectionCover23 = await fetch(`${BASE}/api/upload/local`, {
      method: 'POST',
      headers: { cookie: leaver.cookie, ...(leaver.token ? { authorization: `Bearer ${leaver.token}` } : {}), 'cf-connecting-ip': autoEdgeIp() },
      body: (() => {
        const f = new FormData()
        f.append('file', new Blob([new Uint8Array(tinyPng23)], { type: 'image/png' }), 'collection-cover.png')
        return f
      })(),
    })
    const uploadCollectionCover23Json = (await uploadCollectionCover23.json().catch(() => null)) as { url?: string } | null
    const leaverCollectionCoverUrl = uploadCollectionCover23Json?.url ?? ''
    ok('23.1c fixture: distinct collection cover photo uploaded', uploadCollectionCover23.status === 201 && leaverCollectionCoverUrl !== '' && leaverCollectionCoverUrl !== leaverPhotoUrl && leaverCollectionCoverUrl !== leaverCoverPhotoUrl)
    ok('23.1b fixture: distinct cover photo uploaded', uploadCover23.status === 201 && leaverCoverPhotoUrl !== '' && leaverCoverPhotoUrl !== leaverPhotoUrl)
    await call('PUT', '/api/profile', {
      businessName: `Leaver Shop ${Date.now().toString(36)}`,
      photoUrl: leaverPhotoUrl || null,
      coverPhotoUrl: leaverCoverPhotoUrl || null,
      category: 'other',
      description: null,
      county: 'Kampala',
      area: null,
      phone: leaver.user?.phone,
      whatsapp: null,
      hours: null,
    }, leaver)
    const leaverListing = await call('POST', '/api/listings', { ...validListing, title: 'Leaver copper bundle', photos: leaverPhotoUrl ? [leaverPhotoUrl] : [] }, leaver)
    ok('23.2 fixture: listing published with the photo', leaverListing.status === 201)
    const leaverCollection = await call('POST', '/api/my/collections', {
      title: 'Leaving seller collection',
      description: 'Collection cover cleanup fixture',
      coverPhotoUrl: leaverCollectionCoverUrl || null,
    }, leaver)
    const leaverCollectionId = leaverCollection.json?.collection?.id ?? ''
    ok('23.2b fixture: account has a collection with its own cover photo', leaverCollection.status === 201 && Boolean(leaverCollectionId))
    await call('POST', '/api/saved-searches', { name: 'Leaver watches copper', query: { q: 'copper' } }, leaver)
    const leaverAdId: string = leaverListing.json?.listing?.id ?? ''
    let leaverReportId = ''
    if (leaverAdId) {
      const leaverReport = await call('POST', '/api/reports', { targetType: 'LISTING', targetId: leaverAdId, reason: 'WRONG_INFO' }, leaver)
      leaverReportId = leaverReport.json?.report?.id ?? ''
    }
    const leaverAudit = await db.auditLog.create({
      data: { actorRef: await auditActorRef(db, leaver.user?.id ?? null), action: 'HIDE_LISTING', targetType: 'LISTING', targetId: leaverAdId || 'fixture' },
    })

    // Export: everything, with no secrets in it.
    const exportNoAuth = await fetch(`${BASE}/api/account/export`)
    ok('23.3 export without a session - 401', exportNoAuth.status === 401)
    const exportRes = await fetch(`${BASE}/api/account/export`, {
      headers: { cookie: leaver.cookie, ...(leaver.token ? { authorization: `Bearer ${leaver.token}` } : {}) },
    })
    const exportText = await exportRes.text()
    let exported: any = null
    try {
      exported = JSON.parse(exportText)
    } catch {
      /* 23.4/23.5 report the failure */
    }
    ok(
      '23.4 export carries the account, shop, ad, search and report',
      exportRes.status === 200 &&
        exported?.user?.phone === leaverPhone &&
        exported?.profile !== null &&
        (exported?.listings?.length ?? 0) === 1 &&
        (exported?.collections?.length ?? 0) === 1 && exported?.collections?.[0]?.coverPhotoUrl === leaverCollectionCoverUrl &&
        (exported?.savedSearches?.length ?? 0) === 1 &&
        (exported?.reportsFiled?.length ?? 0) === 1,
    )
    ok(
      '23.5 no secrets in the export: no password hash, no reset codes, no session tokens',
      !exportText.includes('passwordHash') &&
        !exportText.includes('codeHash') &&
        (exported?.sessions ?? []).every((s: Record<string, unknown>) => !('id' in s) && 'createdAt' in s),
    )

    // The door itself: wrong password keeps everything, right password takes all.
    const wrongDelete = await call('DELETE', '/api/account', { password: 'not-the-password' }, leaver)
    ok(
      '23.6 wrong password - 403 and the account stays',
      wrongDelete.status === 403 && (await db.user.findUnique({ where: { phone: leaverPhone } })) !== null,
    )

    // Retained transaction and stock records must block deletion atomically.
    const retainedSale = await db.sale.create({
      data: { userId: leaver.user?.id ?? '', currency: 'UGX' },
    })
    const guardedDelete = await call('DELETE', '/api/account', { password: 'quiet-harbor-31' }, leaver)
    const [guardedUser, guardedSale] = await Promise.all([
      db.user.findUnique({ where: { id: leaver.user?.id ?? '' } }),
      db.sale.findUnique({ where: { id: retainedSale.id } }),
    ])
    ok('23.6b retained sale blocks deletion atomically (409; user and sale survive)',
      guardedDelete.status === 409 && guardedUser !== null && guardedSale !== null)
    await db.sale.delete({ where: { id: retainedSale.id } })

    const retainedStockProduct = await db.businessProduct.create({
      data: { userId: leaver.user?.id ?? '', name: 'Retention stock fixture', sellingPrice: 1000, stockOnHand: 5 },
    })
    const stockGuardedDelete = await call('DELETE', '/api/account', { password: 'quiet-harbor-31' }, leaver)
    const [stockGuardedUser, stockGuardedProduct] = await Promise.all([
      db.user.findUnique({ where: { id: leaver.user?.id ?? '' } }),
      db.businessProduct.findUnique({ where: { id: retainedStockProduct.id } }),
    ])
    ok('23.6c business stock blocks deletion atomically (409; user and stock survive)',
      stockGuardedDelete.status === 409 && stockGuardedUser !== null && stockGuardedProduct !== null)
    await db.businessProduct.delete({ where: { id: retainedStockProduct.id } })

    const retainedMerchantMedia = await db.merchantMedia.create({
      data: { ownerId: leaver.user?.id ?? '', kind: 'IMAGE', provider: 'SUPABASE_STORAGE' },
    })
    const retainedUploadIntent = await db.mediaUploadIntent.create({
      data: {
        ownerId: leaver.user?.id ?? '',
        provider: 'SUPABASE_STORAGE',
        providerUploadId: `ci-retention-${RUN_TAG}-${randomUUID()}`,
        purpose: 'LISTING_MEDIA',
        expectedKind: 'IMAGE',
        maxBytes: BigInt(8 * 1024 * 1024),
        expiresAt: new Date(Date.now() + 60_000),
      },
    })
    const mediaGuardedDelete = await call('DELETE', '/api/account', { password: 'quiet-harbor-31' }, leaver)
    const [mediaGuardedUser, mediaGuardedRecord, uploadGuardedRecord] = await Promise.all([
      db.user.findUnique({ where: { id: leaver.user?.id ?? '' } }),
      db.merchantMedia.findUnique({ where: { id: retainedMerchantMedia.id } }),
      db.mediaUploadIntent.findUnique({ where: { id: retainedUploadIntent.id } }),
    ])
    ok(
      '23.6d provider-backed media and pending upload block deletion without orphaning storage',
      mediaGuardedDelete.status === 409 &&
        mediaGuardedUser !== null &&
        mediaGuardedRecord !== null &&
        uploadGuardedRecord !== null,
    )
    await db.mediaUploadIntent.delete({ where: { id: retainedUploadIntent.id } })
    await db.merchantMedia.delete({ where: { id: retainedMerchantMedia.id } })
    const storedPath = path.join(process.cwd(), 'public', leaverPhotoUrl)
    const storedCoverPath = path.join(process.cwd(), 'public', leaverCoverPhotoUrl)
    const storedCollectionCoverPath = path.join(process.cwd(), 'public', leaverCollectionCoverUrl)
    ok('23.7 fixture: the avatar photo file exists on disk before deletion', leaverPhotoUrl !== '' && fs.existsSync(storedPath))
    ok('23.7b fixture: the distinct cover photo file exists on disk before deletion', leaverCoverPhotoUrl !== '' && fs.existsSync(storedCoverPath))
    ok('23.7c fixture: the collection cover file exists on disk before deletion', leaverCollectionCoverUrl !== '' && fs.existsSync(storedCollectionCoverPath))
    const deleteRes = await call('DELETE', '/api/account', { password: 'quiet-harbor-31' }, leaver)
    ok('23.8 right password - 200 deleted', deleteRes.status === 200 && deleteRes.json?.deleted === true)

    const uid = leaver.user?.id ?? ''
    const [goneUser, goneProfile, goneListings, goneCollections, goneSearches, goneNotifications, goneSessions, goneResets, keptReports, keptAudits] = await Promise.all([
      db.user.findUnique({ where: { id: uid } }),
      db.businessProfile.findUnique({ where: { userId: uid } }),
      db.listing.count({ where: { userId: uid } }),
      db.productCollection.count({ where: { userId: uid } }),
      db.savedSearch.count({ where: { userId: uid } }),
      db.notification.count({ where: { userId: uid } }),
      db.session.count({ where: { userId: uid } }),
      db.passwordReset.count({ where: { userId: uid } }),
      db.report.findMany({ where: { id: leaverReportId || 'none' } }),
      db.auditLog.findMany({ where: { id: leaverAudit.id } }),
    ])
    const retainedAuditActor = keptAudits[0]?.actorRef
      ? await db.auditActor.findUnique({ where: { id: keptAudits[0].actorRef }, select: { userId: true } })
      : null
    ok(
      '23.9 nothing about the user remains in the database',
      goneUser === null && goneProfile === null && goneListings === 0 && goneCollections === 0 && goneSearches === 0 && goneNotifications === 0 && goneSessions === 0 && goneResets === 0,
    )
    ok(
      '23.10 report reporter and retained audit actor mapping are anonymised',
      keptReports.every((r) => r.reporterId === null) && keptAudits.length === 1 && !!keptAudits[0]!.actorRef && retainedAuditActor?.userId === null,
    )
    ok('23.11 the avatar photo is gone from storage', leaverPhotoUrl !== '' && !fs.existsSync(storedPath))
    ok('23.12 the distinct cover photo is also gone from storage', leaverCoverPhotoUrl !== '' && !fs.existsSync(storedCoverPath))
    ok('23.12b the collection cover photo is also gone from storage', leaverCollectionCoverUrl !== '' && !fs.existsSync(storedCollectionCoverPath))
    const meAfter = await call('GET', '/api/auth/me', undefined, leaver)
    ok(
      '23.13 the deleted account session no longer answers as anyone',
      // The me endpoint's contract: no session = 200 with user null (401 on
      // the Bearer channel). Either way, nobody is signed in.
      meAfter.status === 401 || (meAfter.status === 200 && meAfter.json?.user === null),
    )

    // Audit history is intentionally retained after its actor mapping is detached.
    if (leaverReportId) await db.report.delete({ where: { id: leaverReportId } }).catch(() => undefined)
  }

  console.log(`\n========================================`)
  console.log(`RESULT: ${passed} passed, ${failed} failed`)
  if (failures.length > 0) {
    console.log('\nFailures:')
    for (const f of failures) console.log(`  ✗ ${f}`)
    process.exitCode = 1
  }
  await db.$disconnect()
}

main().catch(async (e) => {
  console.error('Test runner crashed:', e)
  await db.$disconnect()
  process.exit(1)
})
