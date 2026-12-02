import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { ApiError, jsonOk, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { replyToTelegramMerchant } from '@/lib/telegram-assistant'
import { merchantKnowledgeAnswer } from '@/lib/telegram-merchant-kb'
import { recordTelegramActivation } from '@/lib/telegram-merchant'
import { telegramApiUrl } from '@/lib/telegram-api'
import { CHAT_PHOTO_FORMATS, INLINE_PHOTO_FORMATS, telegramListingPhotoUrl } from '@/lib/telegram-listing-photo'
import { isProxyablePhotoKey, telegramPhotoProxyUrl } from '@/lib/telegram-photo-proxy'
import { processEnquiryMessageDelivery } from '@/lib/enquiry-delivery'
import { restoreEnquiryInboxForIncoming } from '@/lib/conversation-inbox-state'
import { CATEGORY_KEYS } from '@/lib/constants'
import { listingCreateSchema } from '@/lib/validation'
import { publishListingForSeller } from '@/lib/listing-publisher'
import { importTelegramProductPhoto } from '@/lib/telegram-product-photo'
import { chooseStorage, S3Storage } from '@/lib/storage'
import { taxonomyAncestors } from '@/lib/product-taxonomy'
import { parseTelegramAttributes, resolveTelegramTaxonomyPath } from '@/lib/telegram-product-details'
import {
  appendTelegramIntakeSessionEvidence,
  cancelTelegramIntakeSession,
  getTelegramIntakeSession,
  startTelegramIntakeSession,
  submitTelegramIntakeSessionForReview,
  telegramIntakeSessionKey,
} from '@/lib/intelligence/telegram-intake-store'
import { telegramIntakeSummary, type TelegramIntakeEvidence } from '@/lib/intelligence/telegram-intake-session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type TelegramMessage = {
  message_id?: number
  text?: string
  caption?: string
  photo?: Array<{ file_id?: string; file_unique_id?: string; file_size?: number; width?: number; height?: number }>
  document?: { file_id?: string; file_unique_id?: string; file_name?: string; mime_type?: string; file_size?: number }
  voice?: { file_id?: string; file_unique_id?: string; mime_type?: string; file_size?: number }
  location?: { latitude?: number; longitude?: number }
  chat?: { id?: number; type?: string }
  from?: { id?: number }
}
type TelegramCallbackQuery = { id?: string; data?: string; from?: { id?: number }; message?: TelegramMessage }
type TelegramInlineQuery = { id?: string; query?: string; offset?: string; from?: { id?: number; is_bot?: boolean } }
type TelegramUpdate = { update_id?: number; message?: TelegramMessage; callback_query?: TelegramCallbackQuery; inline_query?: TelegramInlineQuery }

function secretMatches(expected: string, supplied: string | null): boolean {
  if (!supplied) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(supplied)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Telegram numeric IDs are enumerable. An unkeyed SHA-256 digest can be
// reversed by brute force, so buyer identity hashes must be keyed and
// domain-separated. This key is already required by production settings.
function buyerIdentityHash(telegramUserId: number): string {
  const key = process.env.SETTINGS_ENCRYPTION_KEY ?? process.env.SETTINGS_ENC_KEY
  if (!key) throw new Error('Settings encryption key is required to protect Telegram buyer identity')
  return createHmac('sha256', key)
    .update('mudaala:telegram-buyer:v1:', 'utf8')
    .update(String(telegramUserId), 'utf8')
    .digest('hex')
}

function telegramKey(id: number): string {
  const digest = createHash('sha256').update(String(id)).digest('hex')
  return 'telegram:user:' + digest
}

function telegramAccountKey(userId: string): string {
  return 'telegram:account:' + userId
}

function telegramChatKey(telegramUserId: number): string {
  const digest = createHash('sha256').update(String(telegramUserId)).digest('hex')
  return 'telegram:chat:' + digest
}

function telegramBuyerChatKey(telegramUserId: number): string {
  return 'telegram:buyer-chat:' + buyerIdentityHash(telegramUserId)
}

async function linkedMudaalaUserId(telegramUserId: number): Promise<string | null> {
  const mappingKey = telegramKey(telegramUserId)
  const mapping = await db.appSetting.findUnique({ where: { key: mappingKey } })
  if (!mapping) return null
  try {
    const value = JSON.parse(mapping.value) as { userId?: unknown }
    if (typeof value.userId !== 'string') return null
    const accountKey = telegramAccountKey(value.userId)
    const reverse = await db.appSetting.findUnique({ where: { key: accountKey } })
    if (reverse) return reverse.value === mappingKey ? value.userId : null

    // Backward-compatible lazy adoption: legacy accounts with exactly one
    // Telegram mapping remain linked; ambiguous legacy multi-links are denied
    // until the account owner links again and chooses one identity.
    const mappings = await db.appSetting.findMany({
      where: { key: { startsWith: 'telegram:user:' } },
      select: { key: true, value: true },
    })
    const owned = mappings.filter((item) => {
      try { return (JSON.parse(item.value) as { userId?: unknown }).userId === value.userId } catch { return false }
    })
    if (owned.length !== 1 || owned[0]?.key !== mappingKey) return null
    await db.appSetting.create({ data: { key: accountKey, value: mappingKey } }).catch((error) => {
      if ((error as { code?: string })?.code !== 'P2002') throw error
    })
    const adopted = await db.appSetting.findUnique({ where: { key: accountKey } })
    return adopted?.value === mappingKey ? value.userId : null
  } catch {
    return null
  }
}

async function sendMessage(chatId: number, text: string, replyMarkup?: Record<string, unknown>): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('Telegram bot is not configured')
  const response = await fetch(telegramApiUrl(token, 'sendMessage'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Telegram sendMessage failed with HTTP ' + response.status)
  const result = await response.json() as { ok?: boolean }
  if (!result.ok) throw new Error('Telegram rejected sendMessage')
}

async function sendPhoto(chatId: number, photoUrl: string, caption: string, replyMarkup?: Record<string, unknown>): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('Telegram bot is not configured')
  const response = await fetch(telegramApiUrl(token, 'sendPhoto'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, photo: photoUrl, caption: caption.slice(0, 1024), ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw new Error('Telegram sendPhoto failed with HTTP ' + response.status)
  const result = await response.json() as { ok?: boolean }
  if (!result.ok) throw new Error('Telegram rejected sendPhoto')
}

async function setShopMenuButton(chatId: number): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('Telegram bot is not configured')
  const response = await fetch(telegramApiUrl(token, 'setChatMenuButton'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: 'My Shop',
        web_app: { url: 'https://mudaala.store/telegram' },
      },
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Telegram setChatMenuButton failed with HTTP ' + response.status)
  const result = await response.json() as { ok?: boolean }
  if (!result.ok) throw new Error('Telegram rejected setChatMenuButton')
}

async function setBotCommands(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('Telegram bot is not configured')
  const response = await fetch(telegramApiUrl(token, 'setMyCommands'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      commands: [
        { command: 'start', description: 'Start using Mudaala' },
        { command: 'menu', description: 'Show merchant actions and help' },
        { command: 'post', description: 'Post a product using a photo' },
        { command: 'intake', description: 'Collect shop information and product materials' },
        { command: 'intake-finish', description: 'Submit collected shop information for review' },
        { command: 'intake-status', description: 'Check your current information intake' },
        { command: 'intake-cancel', description: 'Cancel your current information intake' },
        { command: 'products', description: 'View your active products' },
        { command: 'collections', description: 'View your shop collections' },
        { command: 'enquiries', description: 'View customer enquiries' },
        { command: 'publicshop', description: 'Get your public shop link' },
        { command: 'search', description: 'Find products on Mudaala' },
        { command: 'browse', description: 'Browse products and shops without an account' },
        { command: 'feedback', description: 'Send feedback to Mudaala' },
        { command: 'help', description: 'Get help with Mudaala' },
      ],
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Telegram setMyCommands failed with HTTP ' + response.status)
  const result = await response.json() as { ok?: boolean }
  if (!result.ok) throw new Error('Telegram rejected setMyCommands')
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<string> {
  if (!request.body) return ''
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let body = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new ApiError(413, 'Payload too large')
      }
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
    return body
  } finally {
    reader.releaseLock()
  }
}

// AppSetting is also used by unrelated application features. Keep Telegram
// housekeeping narrowly scoped and bounded so webhook traffic cannot trigger
// an unbounded table scan or delete another feature's settings.
async function cleanupTelegramRecords(): Promise<void> {
  const now = Date.now()
  const staleUpdates = await db.appSetting.findMany({
    where: { key: { startsWith: 'telegram:update:' }, updatedAt: { lt: new Date(now - 48 * 60 * 60 * 1000) } },
    select: { key: true },
    take: 100,
  })
  if (staleUpdates.length) {
    await db.appSetting.deleteMany({ where: { key: { in: staleUpdates.map((item) => item.key) } } })
  }
  const staleCodes = await db.appSetting.findMany({
    where: { key: { startsWith: 'telegram:link-code:' }, updatedAt: { lt: new Date(now - 60 * 60 * 1000) } },
    select: { key: true },
    take: 100,
  })
  if (staleCodes.length) {
    await db.appSetting.deleteMany({ where: { key: { in: staleCodes.map((item) => item.key) } } })
  }
  const staleProductDrafts = await db.appSetting.findMany({
    where: { key: { startsWith: 'telegram:product-draft:' }, updatedAt: { lt: new Date(now - 60 * 60 * 1000) } },
    select: { key: true, value: true },
    take: 100,
  })
  if (staleProductDrafts.length) {
    const storage = chooseStorage()
    for (const item of staleProductDrafts) {
      let draft: { photoUrl?: unknown; status?: unknown; draftId?: unknown; publishStartedAt?: unknown; listingId?: unknown } = {}
      try { draft = JSON.parse(item.value) as typeof draft } catch { /* malformed stale draft has no safe photo reference */ }
      if (draft.status === 'PUBLISHING') {
        if (typeof draft.draftId === 'string') {
          const receiptKey = 'listing-publish:' + createHash('sha256').update('telegram-product-draft:' + draft.draftId).digest('hex')
          const receipt = await db.appSetting.findUnique({ where: { key: receiptKey } })
          try {
            const parsed = JSON.parse(receipt?.value || '{}') as { status?: unknown; listingId?: unknown }
            if (parsed.status === 'COMPLETE' && typeof parsed.listingId === 'string') {
              await db.appSetting.deleteMany({ where: { key: item.key, value: item.value } })
              continue // the listing now owns the photo
            }
          } catch { /* no completed publication receipt */ }
        }
        const startedAt = typeof draft.publishStartedAt === 'string' ? Date.parse(draft.publishStartedAt) : 0
        if (now - startedAt >= 5 * 60 * 1000) {
          await db.appSetting.updateMany({
            where: { key: item.key, value: item.value },
            data: { value: JSON.stringify({ ...draft, status: 'READY', publishStartedAt: null }) },
          })
        }
        continue
      }
      // Delete only the exact stale value we inspected. A newer photo draft
      // may have replaced this key while storage cleanup was running.
      const deleted = await db.appSetting.deleteMany({ where: { key: item.key, value: item.value } })
      if (deleted.count !== 1) continue
      if (draft.status !== 'PUBLISHED' && typeof draft.photoUrl === 'string') {
        await storage.remove(draft.photoUrl).catch(() => undefined)
      }
    }
  }
  const staleIntakeSessions = await db.appSetting.findMany({
    where: { key: { startsWith: 'telegram:intake:v1:' }, updatedAt: { lt: new Date(now - 24 * 60 * 60 * 1000) } },
    select: { key: true },
    take: 100,
  })
  if (staleIntakeSessions.length) {
    await db.appSetting.deleteMany({ where: { key: { in: staleIntakeSessions.map((item) => item.key) } } })
  }
  const staleConversations = await db.appSetting.findMany({
    where: { key: { startsWith: 'telegram:conversation:' }, updatedAt: { lt: new Date(now - 24 * 60 * 60 * 1000) } },
    select: { key: true },
    take: 100,
  })
  if (staleConversations.length) {
    await db.appSetting.deleteMany({ where: { key: { in: staleConversations.map((item) => item.key) } } })
  }
  // Keep short-lived contact capabilities bounded without deleting recent
  // records needed to explain an expired or already-used enquiry link.
  await db.enquiryContactToken.deleteMany({ where: { expiresAt: { lt: new Date(now - 24 * 60 * 60 * 1000) } } })
}

const shopKeyboard = {
  inline_keyboard: [
    [{ text: 'Post a product', callback_data: 'menu:post' }, { text: 'My products', callback_data: 'menu:products' }],
    [{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }, { text: 'Collections', callback_data: 'menu:collections' }],
    [{ text: 'My shop link', callback_data: 'menu:shoplink' }, { text: 'Find products', callback_data: 'menu:search' }],
    [{ text: 'Prepare shop information', callback_data: 'menu:intake' }],
    [{ text: 'Browse Mudaala', url: 'https://mudaala.store/#/browse' }],
    [{ text: 'Send feedback', callback_data: 'menu:feedback' }, { text: 'Help & instructions', callback_data: 'menu:help' }],
    [{ text: 'Open My Shop', web_app: { url: 'https://mudaala.store/telegram' } }],
  ],
}

function navigationKeyboard(rows: Array<Array<Record<string, string>>> = []): { inline_keyboard: Array<Array<Record<string, string>>> } {
  return { inline_keyboard: [...rows, [{ text: 'Main menu', callback_data: 'menu:home' }]] }
}

function searchTerms(query: string): string[] {
  return [...new Set(query.toLocaleLowerCase().normalize('NFKC')
    .split(/\s+/)
    .map((term) => term.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((term) => term.length >= 2))].slice(0, 5)
}

// Shared by the /search command and inline mode so both only ever expose the
// same public, active, non-seed listings. An empty term list returns the
// newest listings, which inline mode uses before the user has typed anything.
async function findActiveListings(terms: string[], take: number) {
  return db.listing.findMany({
    where: {
      type: 'OFFER',
      status: 'ACTIVE',
      isSeed: false,
      expiresAt: { gt: new Date() },
      ...(terms.length ? {
        AND: terms.map((term) => ({
          OR: [
            { title: { contains: term, mode: 'insensitive' as const } },
            { description: { contains: term, mode: 'insensitive' as const } },
            { category: { contains: term, mode: 'insensitive' as const } },
            { county: { contains: term, mode: 'insensitive' as const } },
            { area: { contains: term, mode: 'insensitive' as const } },
          ],
        })),
      } : {}),
    },
    select: {
      id: true, title: true, photos: true, price: true, currency: true, county: true, area: true, availabilityStatus: true, availabilityUpdatedAt: true,
      user: { select: { profile: { select: { businessName: true } } } },
    },
    orderBy: [{ refreshedAt: 'desc' }, { publishedAt: 'desc' }],
    take,
  })
}

type ActiveListing = Awaited<ReturnType<typeof findActiveListings>>[number]

// Telegram fetches inline-result images from its own servers, so give it an
// absolute, HTTPS URL. Our upload paths are stored relative to the canonical
// Mudaala origin; externally hosted photos must already be public HTTPS URLs.
function listingSummaryText(item: ActiveListing): string {
  const location = listingLocationText(item)
  const shop = item.user.profile?.businessName
  return item.title + '\n' + listingPriceText(item) + ' · ' + listingAvailabilityText(item) + (location ? ' · ' + location : '') + (shop ? '\nShop: ' + shop : '')
}

// Older web uploads are stored as WebP, which Telegram will not render in
// inline photo results. Photos in our public storage are converted on demand.
function telegramPhotoConverter(): ((absoluteUrl: string) => string | null) | undefined {
  try {
    const storage = chooseStorage()
    if (!(storage instanceof S3Storage)) return undefined
    return (absoluteUrl) => {
      const key = storage.objectKeyFor(absoluteUrl)
      return key && isProxyablePhotoKey(key) ? telegramPhotoProxyUrl(key) : null
    }
  } catch {
    return undefined
  }
}

// Best-effort photo cards in the bot chat. A failed send never blocks the text
// response; the first failure stops further attempts to avoid stalling a reply.
type ListingPhotoCard = { id: string; photos: string; caption: string }

async function sendListingPhotoCards(chatId: number, cards: ListingPhotoCard[], max: number): Promise<Set<string>> {
  const sent = new Set<string>()
  const convert = telegramPhotoConverter()
  for (const item of cards) {
    if (sent.size >= max) break
    const photoUrl = telegramListingPhotoUrl(item.photos, CHAT_PHOTO_FORMATS, convert)
    if (!photoUrl) continue
    try {
      await sendPhoto(chatId, photoUrl, item.caption, {
        inline_keyboard: [[{ text: 'View listing', url: 'https://mudaala.store/l/' + encodeURIComponent(item.id) }]],
      })
      sent.add(item.id)
    } catch (error) {
      console.error('[telegram-photo-card] send failed', error instanceof Error ? error.message : 'unknown')
      break
    }
  }
  return sent
}

// Inline photo results are JPEG-only on Telegram's side, and Telegram rejects
// the entire answer if one result is unusable, so only JPEG photos qualify.
// Everything else stays discoverable as a text result.
function inlineListingResult(item: ActiveListing, includePhoto: boolean, convert?: (absoluteUrl: string) => string | null): Record<string, unknown> {
  const location = listingLocationText(item)
  const shop = item.user.profile?.businessName
  const url = listingUrl(item)
  const description = [listingPriceText(item), location, shop].filter(Boolean).join(' · ').slice(0, 200)
  const caption = listingSummaryText(item) + '\n\n' + url
  const photoUrl = includePhoto ? telegramListingPhotoUrl(item.photos, INLINE_PHOTO_FORMATS, convert) : null
  const reply_markup = { inline_keyboard: [[{ text: 'View listing', url }]] }
  if (photoUrl) {
    return {
      type: 'photo',
      id: item.id.slice(0, 64),
      photo_url: photoUrl,
      thumbnail_url: photoUrl,
      title: item.title.slice(0, 100),
      description,
      caption: caption.slice(0, 1024),
      reply_markup,
    }
  }
  return {
    type: 'article',
    id: item.id.slice(0, 64),
    title: item.title.slice(0, 100),
    description,
    input_message_content: { message_text: caption },
    reply_markup,
  }
}

function listingPriceText(item: ActiveListing): string {
  return item.price === null ? 'Ask seller' : item.currency + ' ' + item.price.toLocaleString('en-UG')
}

function listingLocationText(item: ActiveListing): string {
  return [item.area, item.county].filter(Boolean).join(', ')
}

function listingAvailabilityText(item: ActiveListing): string {
  const reported = item.availabilityStatus === 'IN_STOCK' ? 'in stock' : item.availabilityStatus === 'AVAILABLE_ON_ORDER' ? 'available on order' : item.availabilityStatus === 'OUT_OF_STOCK' ? 'out of stock' : null
  const updated = item.availabilityUpdatedAt ? ' · seller update ' + item.availabilityUpdatedAt.toLocaleDateString('en-UG', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
  return reported ? 'Seller reports ' + reported + updated : 'Availability not confirmed'
}

function listingUrl(item: ActiveListing): string {
  return 'https://mudaala.store/l/' + encodeURIComponent(item.id)
}

async function answerInlineQuery(inlineQueryId: string, results: Array<Record<string, unknown>>, cacheTime: number): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('Telegram bot is not configured')
  const response = await fetch(telegramApiUrl(token, 'answerInlineQuery'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // Results are public listings and identical for everyone, so they are not
    // personal and can be cached briefly by Telegram.
    body: JSON.stringify({ inline_query_id: inlineQueryId, results, cache_time: cacheTime, is_personal: false }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Telegram answerInlineQuery failed with HTTP ' + response.status)
  const result = await response.json() as { ok?: boolean }
  if (!result.ok) throw new Error('Telegram rejected answerInlineQuery')
}

// Inline mode: `@bot sneakers` in any chat. Read-only and stateless, so it
// needs no linked account and stores nothing about the person asking.
async function handleInlineQuery(inlineQuery: TelegramInlineQuery): Promise<void> {
  const inlineQueryId = inlineQuery.id
  const fromId = inlineQuery.from?.id
  if (typeof inlineQueryId !== 'string' || !inlineQueryId || inlineQueryId.length > 256) return
  if (typeof fromId !== 'number' || !Number.isSafeInteger(fromId)) return
  const query = (typeof inlineQuery.query === 'string' ? inlineQuery.query : '').trim().slice(0, 120)
  const limit = await hit('telegram:inline:' + fromId, 40, 60 * 1000)
  if (!limit.ok) {
    await answerInlineQuery(inlineQueryId, [], 5)
    return
  }
  const terms = searchTerms(query)
  // Text was typed but nothing searchable (for example one letter): show nothing
  // rather than the newest listings, which would look like a wrong match.
  if (query && !terms.length) {
    await answerInlineQuery(inlineQueryId, [], 5)
    return
  }
  const listings = await findActiveListings(terms, 10)
  const cacheTime = query ? 30 : 60
  const convert = telegramPhotoConverter()
  const results = listings.map((item) => inlineListingResult(item, true, convert))
  try {
    await answerInlineQuery(inlineQueryId, results, cacheTime)
  } catch (error) {
    if (!results.some((result) => result.type === 'photo')) throw error
    // A photo Telegram cannot fetch (too large, host unreachable) rejects the
    // whole answer. Retry once as text so the person still gets results.
    console.error('[telegram-inline] photo results rejected, retrying as text', error instanceof Error ? error.message : 'unknown')
    await answerInlineQuery(inlineQueryId, listings.map((item) => inlineListingResult(item, false)), cacheTime)
  }
}

const MAX_SEARCH_PHOTO_CARDS = 3

async function searchListings(chatId: number, rawQuery: string): Promise<void> {
  const query = rawQuery.trim().slice(0, 120)
  if (!query) {
    await sendMessage(chatId, 'What are you looking for? Try /search shoes or /search building materials.')
    return
  }
  const limit = await hit('telegram:search:' + chatId, 12, 60 * 60 * 1000)
  if (!limit.ok) {
    await sendMessage(chatId, 'You have made several searches recently. Please try again in a little while.')
    return
  }
  const terms = searchTerms(query)
  if (!terms.length) {
    await sendMessage(chatId, 'Please include a product or service name with at least two letters.')
    return
  }
  const listings = await findActiveListings(terms, 5)
  if (!listings.length) {
    await sendMessage(chatId, 'I could not find an active Mudaala listing matching “' + query + '”. Try fewer or different words. You can also browse at https://mudaala.store.')
    return
  }
  // Photo cards first (best effort); anything without a card stays in the text list.
  const withPhotoCard = await sendListingPhotoCards(
    chatId,
    listings.map((item) => ({ id: item.id, photos: item.photos, caption: listingSummaryText(item) })),
    MAX_SEARCH_PHOTO_CARDS,
  )
  const textListings = listings.filter((item) => !withPhotoCard.has(item.id))
  const inline_keyboard: Array<Array<Record<string, string>>> = textListings.map((item) => [{
    text: 'View ' + item.title.slice(0, 32),
    url: listingUrl(item),
  }])
  inline_keyboard.push([{ text: 'Main menu', callback_data: 'menu:home' }])
  if (!textListings.length) {
    await sendMessage(chatId, 'That is everything I found for “' + query + '”. Open a listing to see its details and contact the seller.', { inline_keyboard })
    return
  }
  const lines = textListings.map((item, index) => (index + 1) + '. ' + listingSummaryText(item))
  const heading = withPhotoCard.size ? 'More active Mudaala listings for “' : 'Active Mudaala listings for “'
  await sendMessage(chatId, heading + query + '”:\n\n' + lines.join('\n\n') + '\n\nOpen a listing to see its details and contact the seller.', { inline_keyboard })
}


async function answerCallbackQuery(callbackQueryId: string, text: string, showAlert = true): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('Telegram bot is not configured')
  const response = await fetch(telegramApiUrl(token, 'answerCallbackQuery'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text, show_alert: showAlert }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Telegram answerCallbackQuery failed')
  const result = await response.json() as { ok?: boolean }
  if (!result.ok) throw new Error('Telegram rejected callback acknowledgement')
}

async function startListingEnquiry(chatId: number, telegramUserId: number, rawToken: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{24,48}$/.test(rawToken)) {
    await sendMessage(chatId, 'That enquiry link is invalid or expired. Return to the product page and try again.')
    return
  }
  const tokenHash = createHash('sha256').update(rawToken).digest('hex')
  const capability = await db.enquiryContactToken.findFirst({
    where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
    include: { listing: { select: { id: true, userId: true, type: true, isSeed: true, title: true, photos: true, price: true, currency: true, county: true, area: true, status: true, expiresAt: true } } },
  })
  if (!capability || capability.listing.type !== 'OFFER' || capability.listing.isSeed || capability.listing.userId !== capability.merchantId || capability.listing.status !== 'ACTIVE' || capability.listing.expiresAt <= new Date()) {
    await sendMessage(chatId, 'That enquiry link has expired or the product is no longer active. Please return to Mudaala and try again.')
    return
  }
  if (capability.shopperId && await linkedMudaalaUserId(telegramUserId) !== capability.shopperId) {
    await sendMessage(chatId, 'This enquiry link was created from a signed-in Mudaala account. Link this same account to Telegram with /link CODE, then open the product link again.')
    return
  }
  const location = [capability.listing.area, capability.listing.county].filter(Boolean).join(', ')
  const price = capability.listing.price === null ? 'Ask seller' : capability.listing.currency + ' ' + capability.listing.price.toLocaleString('en-UG')
  await sendListingPhotoCards(chatId, [{ id: capability.listing.id, photos: capability.listing.photos, caption: capability.listing.title + '\n' + price }], 1)
  await sendMessage(chatId,
    'You are enquiring about this Mudaala listing:\n\n' + capability.listing.title + '\n' + price + (location ? '\n' + location : '') + '\n\nSend an enquiry to this seller? The seller will be notified only after you confirm.',
    { inline_keyboard: [[{ text: 'Confirm enquiry', callback_data: 'enq:' + rawToken }], [{ text: 'Cancel', callback_data: 'enq-cancel' }]] })
}

async function handleTelegramIntakeCallback(query: TelegramCallbackQuery): Promise<void> {
  const callbackId = query.id
  const chatId = query.message?.chat?.id
  const telegramUserId = query.from?.id
  const data = query.data || ''
  if (!callbackId) return
  if (!chatId || !telegramUserId || query.message?.chat?.type !== 'private' || chatId !== telegramUserId) {
    await answerCallbackQuery(callbackId, 'Open this intake from your own private chat with Mudaala.')
    return
  }
  const ownerId = await linkedMudaalaUserId(telegramUserId)
  if (!ownerId) { await answerCallbackQuery(callbackId, 'Connect your Mudaala account first.'); return }
  if (data === 'intake:cancel') {
    const cancelled = await cancelTelegramIntakeSession(telegramUserId)
    await answerCallbackQuery(callbackId, cancelled ? 'Intake cancelled.' : 'No active intake.')
    await sendMessage(chatId, cancelled ? 'Your temporary intake material has been discarded.' : 'There is no active information intake.')
    return
  }
  if (data === 'intake:finish') {
    const session = await submitTelegramIntakeSessionForReview(telegramUserId, ownerId)
    if (!session) { await answerCallbackQuery(callbackId, 'No active intake.'); return }
    const summary = telegramIntakeSummary(session)
    await answerCallbackQuery(callbackId, 'Information collected.')
    await sendMessage(chatId, 'Your information has been collected for the next review step. ' + summary.total + ' items received. Nothing has been published or changed in your shop; automated extraction is not enabled yet.')
    return
  }
  await answerCallbackQuery(callbackId, 'This intake action is not available.')
}

async function confirmListingEnquiry(query: TelegramCallbackQuery): Promise<void> {
  const callbackId = query.id
  const chatId = query.message?.chat?.id
  const telegramUserId = query.from?.id
  const data = query.data || ''
  if (!callbackId) return
  if (!chatId || !telegramUserId || query.message?.chat?.type !== 'private' || chatId !== telegramUserId) {
    await answerCallbackQuery(callbackId, 'Open this enquiry from your own private chat with Mudaala.')
    return
  }
  if (data === 'enq-cancel') {
    await answerCallbackQuery(callbackId, 'Enquiry cancelled.')
    await sendMessage(chatId, 'No enquiry was sent. You can continue browsing Mudaala.')
    return
  }
  const rawToken = data.startsWith('enq:') ? data.slice(4) : ''
  if (!/^[A-Za-z0-9_-]{24,48}$/.test(rawToken)) {
    await answerCallbackQuery(callbackId, 'This enquiry link is invalid.')
    return
  }

  const tokenHash = createHash('sha256').update(rawToken).digest('hex')
  const buyerHash = buyerIdentityHash(telegramUserId)
  const result = await db.$transaction(async (tx) => {
    const now = new Date()
    const capability = await tx.enquiryContactToken.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      include: {
        listing: {
          select: { id: true, userId: true, type: true, isSeed: true, title: true, status: true, expiresAt: true },
        },
      },
    })
    if (!capability) return { kind: 'invalid' as const }

    // Revalidate the exact listing and owner at confirmation time. A token
    // cannot outlive a delisted, expired, seeded or reassigned product.
    if (
      capability.listing.type !== 'OFFER' ||
      capability.listing.isSeed ||
      capability.listing.userId !== capability.merchantId ||
      capability.listing.status !== 'ACTIVE' ||
      capability.listing.expiresAt <= now
    ) return { kind: 'listing' as const }

    // A browser login is not proof of Telegram identity. Account-bound tokens
    // require the same Telegram account to have completed /link CODE.
    if (capability.shopperId) {
      const mapping = await tx.appSetting.findUnique({ where: { key: telegramKey(telegramUserId) } })
      let linkedUserId: string | null = null
      try {
        const parsed = JSON.parse(mapping?.value || '{}') as { userId?: unknown }
        if (typeof parsed.userId === 'string') linkedUserId = parsed.userId
      } catch { /* invalid mapping is not proof of identity */ }
      if (linkedUserId !== capability.shopperId) return { kind: 'identity' as const }
    }

    // Seller opt-in is checked inside the same transaction that consumes the
    // capability, so a stale opt-in read cannot create a new enquiry.
    const sellerSetting = await tx.appSetting.findUnique({
      where: { key: 'telegram:merchant:' + capability.merchantId },
    })
    let merchantChatId: number | null = null
    if (sellerSetting) {
      try {
        const settings = JSON.parse(sellerSetting.value) as { enabled?: unknown; activatedAt?: unknown; chatId?: unknown }
        if (typeof settings.activatedAt === 'string' && Number.isSafeInteger(settings.chatId)) {
          merchantChatId = settings.chatId as number
        }
      } catch { /* malformed settings cannot receive enquiries */ }
    }
    if (merchantChatId === null) return { kind: 'seller' as const }

    const consumed = await tx.enquiryContactToken.updateMany({
      where: { id: capability.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    })
    if (consumed.count !== 1) return { kind: 'used' as const }

    const enquiry = await tx.enquiry.create({
      data: {
        listingId: capability.listingId,
        merchantId: capability.merchantId,
        shopperId: capability.shopperId,
        buyerTelegramHash: buyerHash,
        contactChannel: 'TELEGRAM',
        messages: { create: { senderType: 'SHOPPER', body: 'Hello, I am interested in this listing.', deliveryStatus: 'PENDING', nextDeliveryAt: new Date() } },
      },
      include: { messages: true },
    })
    await restoreEnquiryInboxForIncoming(tx, enquiry.id, capability.merchantId, enquiry.messages[0]!.createdAt)
    return { kind: 'created' as const, enquiry, merchantChatId, listingTitle: capability.listing.title }
  }, { isolationLevel: 'Serializable' })

  if (result.kind === 'invalid' || result.kind === 'listing') {
    await answerCallbackQuery(callbackId, 'This enquiry link has expired or the listing is no longer active.')
    return
  }
  if (result.kind === 'identity') {
    await answerCallbackQuery(callbackId, 'Link the same Mudaala account before confirming this enquiry.')
    await sendMessage(chatId, 'This enquiry link belongs to a signed-in Mudaala account. Link that same account with /link CODE before confirming.')
    return
  }
  if (result.kind === 'seller') {
    await answerCallbackQuery(callbackId, 'The seller is no longer accepting Telegram enquiries.')
    await sendMessage(chatId, 'The seller is no longer accepting Telegram enquiries. Please use the phone or WhatsApp contact on the listing.')
    return
  }
  if (result.kind === 'used') {
    await answerCallbackQuery(callbackId, 'This enquiry link has already been used.')
    return
  }

  await answerCallbackQuery(callbackId, 'Your enquiry has been created.')
  const delivery = await processEnquiryMessageDelivery(result.enquiry.messages[0]!.id)
  if (!delivery.delivered) {
    await sendMessage(chatId, 'Your enquiry has been saved. Telegram delivery is queued for retry; you can also use the phone or WhatsApp contact on the listing.')
    return
  }
  await sendMessage(chatId, 'Your enquiry has been sent to the seller. Mudaala has kept your Telegram identity private.\n\nIf the seller replies, respond with /respond ' + result.enquiry.id + ' your message.')
}

async function sendMainMenu(chatId: number, intro = 'Welcome to Mudaala Merchant Assistant. What would you like to do?'): Promise<void> {
  await sendMessage(chatId, intro + '\n\nChoose an action below. You can return to this menu at any time.', shopKeyboard)
}

async function handleMenuCallback(query: TelegramCallbackQuery): Promise<void> {
  const callbackId = query.id
  const chatId = query.message?.chat?.id
  const telegramUserId = query.from?.id
  const data = query.data || ''
  if (!callbackId) return
  if (!chatId || !telegramUserId || query.message?.chat?.type !== 'private' || chatId !== telegramUserId) {
    await answerCallbackQuery(callbackId, 'Open Mudaala in your own private chat.', false)
    return
  }
  if (!data.startsWith('menu:')) {
    await answerCallbackQuery(callbackId, 'This menu action is not available.', false)
    return
  }
  await answerCallbackQuery(callbackId, 'Opening…', false)
  const action = data.slice(5)
  const identitySuffix = createHash('sha256').update(String(telegramUserId)).digest('hex')
  const feedbackStateKey = 'telegram:feedback-state:' + identitySuffix
  const replyStateKey = 'telegram:reply-state:' + identitySuffix
  const searchStateKey = 'telegram:search-state:' + identitySuffix
  if (action === 'intake') {
    const ownerId = await linkedMudaalaUserId(telegramUserId)
    if (!ownerId) { await sendMessage(chatId, 'Connect your Mudaala account with /link CODE before starting an information intake.'); return }
    const started = await startTelegramIntakeSession(telegramUserId, ownerId)
    await sendMessage(chatId, (started.resumed ? 'Your existing information intake is ready to continue.' : 'Your information intake has started.') + '\n\nSend shop details, product descriptions, photos, documents, voice notes or a location pin in any order. Text, file references and location pins are retained temporarily for up to 24 hours after your last item. Do not send passwords or sensitive identity documents. Use /intake-finish when done or /intake-cancel to discard it.', { inline_keyboard: [[{ text: 'Finish intake', callback_data: 'intake:finish' }, { text: 'Cancel intake', callback_data: 'intake:cancel' }]] })
    return
  }
  if (action === 'home') {
    await db.appSetting.deleteMany({ where: { key: { in: [feedbackStateKey, replyStateKey, searchStateKey] } } })
    await sendMainMenu(chatId)
    return
  }

  if (action.startsWith('enquiry:')) {
    const linkedUserId = await linkedMudaalaUserId(telegramUserId)
    if (!linkedUserId) {
      await sendMessage(chatId, 'Connect your Mudaala account before opening merchant enquiries.', shopKeyboard)
      return
    }
    const enquiryId = action.slice('enquiry:'.length)
    const enquiry = await db.enquiry.findFirst({
      where: { id: enquiryId, merchantId: linkedUserId, status: 'OPEN' },
      include: {
        listing: { select: { title: true } },
        messages: { orderBy: { createdAt: 'desc' }, take: 3 },
      },
    })
    if (!enquiry) {
      await sendMessage(chatId, 'That enquiry is no longer open or is not part of your shop.', navigationKeyboard([[{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }]]))
      return
    }
    const history = [...enquiry.messages].reverse().map((message) => (message.senderType === 'MERCHANT' ? 'You: ' : 'Customer: ') + message.body)
    const keyboard = navigationKeyboard([
      [{ text: 'Reply to customer', callback_data: 'menu:reply:' + enquiry.id }],
      [{ text: 'Back to enquiries', callback_data: 'menu:enquiries' }],
    ])
    await sendMessage(chatId, 'Customer enquiry\n' + enquiry.listing.title + '\n\n' + (history.join('\n\n') || 'New enquiry') + '\n\nChoose Reply to customer to send a message.', keyboard)
    return
  }

  if (action.startsWith('reply:')) {
    const linkedUserId = await linkedMudaalaUserId(telegramUserId)
    if (!linkedUserId) {
      await sendMessage(chatId, 'Connect your Mudaala account before replying to customer enquiries.', shopKeyboard)
      return
    }
    const enquiryId = action.slice('reply:'.length)
    const enquiry = await db.enquiry.findFirst({
      where: { id: enquiryId, merchantId: linkedUserId, status: 'OPEN' },
      select: { id: true, listing: { select: { title: true } } },
    })
    if (!enquiry) {
      await sendMessage(chatId, 'That enquiry is no longer open.', navigationKeyboard([[{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }]]))
      return
    }
    await db.appSetting.upsert({
      where: { key: replyStateKey },
      create: { key: replyStateKey, value: JSON.stringify({ enquiryId, userId: linkedUserId, startedAt: new Date().toISOString() }) },
      update: { value: JSON.stringify({ enquiryId, userId: linkedUserId, startedAt: new Date().toISOString() }) },
    })
    await sendMessage(chatId, 'Replying to the customer about ' + enquiry.listing.title + '.\n\nType your message below. It will be sent to this enquiry only.', {
      inline_keyboard: [[{ text: 'Cancel reply', callback_data: 'menu:reply-cancel' }, { text: 'Customer enquiries', callback_data: 'menu:enquiries' }], [{ text: 'Main menu', callback_data: 'menu:home' }]],
    })
    return
  }

  if (action === 'reply-cancel') {
    await db.appSetting.deleteMany({ where: { key: replyStateKey } })
    await sendMessage(chatId, 'Reply cancelled. No message was sent.', navigationKeyboard([[{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }]]))
    return
  }

  if (action === 'search') {
    await db.appSetting.upsert({
      where: { key: searchStateKey },
      create: { key: searchStateKey, value: JSON.stringify({ startedAt: new Date().toISOString() }) },
      update: { value: JSON.stringify({ startedAt: new Date().toISOString() }) },
    })
    await sendMessage(chatId, 'What product or service are you looking for? Type a few words and I will search active Mudaala listings.', {
      inline_keyboard: [[{ text: 'Cancel search', callback_data: 'menu:search-cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
    })
    return
  }
  if (action === 'search-cancel') {
    await db.appSetting.deleteMany({ where: { key: searchStateKey } })
    await sendMainMenu(chatId)
    return
  }

  if (action.startsWith('collection:')) {
    const linkedUserId = await linkedMudaalaUserId(telegramUserId)
    if (!linkedUserId) {
      await sendMessage(chatId, 'Connect your Mudaala account before opening shop collections.', shopKeyboard)
      return
    }
    const collectionId = action.slice('collection:'.length)
    const collection = await db.productCollection.findFirst({
      where: { id: collectionId, userId: linkedUserId },
      select: { id: true, title: true },
    })
    if (!collection) {
      await sendMessage(chatId, 'That collection is not available in your shop.', navigationKeyboard([[{ text: 'Collections', callback_data: 'menu:collections' }]]))
      return
    }
    const items = await db.productCollectionItem.findMany({
      where: {
        collectionId,
        listing: { is: { userId: linkedUserId, status: 'ACTIVE', type: 'OFFER', isSeed: false, expiresAt: { gt: new Date() } } },
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { listing: { select: { id: true, title: true, photos: true, price: true, currency: true } } },
      take: 20,
    })
    await sendListingPhotoCards(chatId, items.map((item) => ({
      id: item.listing.id,
      photos: item.listing.photos,
      caption: item.listing.title + '\n' + (item.listing.price === null ? 'Ask seller' : item.listing.currency + ' ' + item.listing.price.toLocaleString('en-UG')),
    })), MAX_SEARCH_PHOTO_CARDS)
    const lines = items.map((item, index) => (index + 1) + '. ' + item.listing.title + ' · ' + (item.listing.price === null ? 'Ask seller' : item.listing.currency + ' ' + item.listing.price.toLocaleString('en-UG')))
    const productButtons = items.map((item) => [{ text: item.listing.title.slice(0, 32), url: 'https://mudaala.store/l/' + encodeURIComponent(item.listing.id) }])
    const keyboard = navigationKeyboard([[{ text: 'Back to collections', callback_data: 'menu:collections' }], ...productButtons])
    await sendMessage(chatId, 'Collection: ' + collection.title + '\n\n' + (lines.join('\n') || 'There are no active products in this collection yet.'), keyboard)
    return
  }
  if (action === 'help') {
    await sendMessage(chatId,
      'Mudaala Merchant Assistant\n\n' +
      'Post a product: tap Post a product, send a clear product photo, then enter its name and price\n' +
      'Prepare shop information: send shop details, photos, documents, voice notes and location pins in any order with /intake; finish with /intake-finish\n' +
      'My products: open your active listings\n' +
      'Customer enquiries: choose an enquiry, read the conversation and tap Reply to customer\n' +
      'Collections: open a collection and browse its active products\n' +
      'Find products: enter a few search words to browse active Mudaala listings\n' +
      'Browse Mudaala: open the public marketplace. Anyone can browse without an account.\n' +
      'My shop link: open and share your public shop\n\n' +
      'You can return to the main menu from any screen. You only need to type information the bot asks you for, such as product details or a customer reply.',
      shopKeyboard)
    return
  }
  if (action === 'feedback') {
    await db.appSetting.upsert({
      where: { key: feedbackStateKey },
      create: { key: feedbackStateKey, value: JSON.stringify({ startedAt: new Date().toISOString() }) },
      update: { value: JSON.stringify({ startedAt: new Date().toISOString() }) },
    })
    await sendMessage(chatId, 'We value your feedback. Type your suggestion, complaint or experience in one message. Please do not include passwords, OTPs or payment credentials.', {
      inline_keyboard: [[{ text: 'Cancel', callback_data: 'menu:feedback-cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
    })
    return
  }
  if (action === 'feedback-cancel') {
    await db.appSetting.deleteMany({ where: { key: feedbackStateKey } })
    await sendMainMenu(chatId)
    return
  }
  const commands: Record<string, string> = {
    post: '/post',
    products: '/products',
    enquiries: '/enquiries',
    collections: '/collections',
    shoplink: '/publicshop',
    cancel: '/cancel',
  }
  const command = commands[action]
  if (!command) {
    await sendMainMenu(chatId, 'That option is not available. Please choose another action.')
    return
  }
  await handleMessage({ text: command, chat: query.message?.chat, from: { id: telegramUserId } })
}

function telegramIntakeEvidenceFromMessage(message: TelegramMessage): TelegramIntakeEvidence | null {
  const messageId = message.message_id
  if (!Number.isSafeInteger(messageId) || !messageId) return null
  const receivedAt = new Date().toISOString()
  const caption = typeof message.caption === 'string' ? message.caption.trim().slice(0, 1000) : undefined
  const text = typeof message.text === 'string' ? message.text.trim().slice(0, 4000) : undefined
  if (message.photo?.length) {
    const photo = [...message.photo].reverse().find((item) => typeof item.file_id === 'string' && item.file_id.length > 0)
    if (!photo?.file_id) return null
    return { id: String(messageId) + ':photo', messageId, kind: 'photo', source: caption ? 'telegram_caption' : 'telegram_photo', receivedAt,
      fileId: photo.file_id.slice(0, 512), ...(photo.file_unique_id ? { fileUniqueId: photo.file_unique_id.slice(0, 128) } : {}),
      ...(photo.file_size !== undefined ? { fileSize: photo.file_size } : {}), ...(caption ? { caption } : {}) }
  }
  if (message.document?.file_id) {
    const item = message.document
    const fileId = item.file_id
    if (!fileId) return null
    return { id: String(messageId) + ':document', messageId, kind: 'document', source: caption ? 'telegram_caption' : 'telegram_document', receivedAt,
      fileId: fileId.slice(0, 512), ...(item.file_unique_id ? { fileUniqueId: item.file_unique_id.slice(0, 128) } : {}),
      ...(item.mime_type ? { mimeType: item.mime_type.slice(0, 160) } : {}), ...(item.file_name ? { fileName: item.file_name.slice(0, 180) } : {}),
      ...(item.file_size !== undefined ? { fileSize: item.file_size } : {}), ...(caption ? { caption } : {}) }
  }
  if (message.voice?.file_id) {
    const item = message.voice
    const fileId = item.file_id
    if (!fileId) return null
    return { id: String(messageId) + ':voice', messageId, kind: 'voice', source: 'telegram_voice', receivedAt,
      fileId: fileId.slice(0, 512), ...(item.file_unique_id ? { fileUniqueId: item.file_unique_id.slice(0, 128) } : {}),
      ...(item.mime_type ? { mimeType: item.mime_type.slice(0, 160) } : {}), ...(item.file_size !== undefined ? { fileSize: item.file_size } : {}) }
  }
  if (message.location) {
    const latitude = message.location.latitude
    const longitude = message.location.longitude
    if (typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { id: String(messageId) + ':location', messageId, kind: 'location', source: 'telegram_location', receivedAt,
        latitude, longitude, ...(text ? { text } : {}) }
    }
  }
  if (text) return { id: String(messageId) + ':text', messageId, kind: 'text', source: 'telegram_text', receivedAt, text }
  return null
}

async function handleMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat?.id
  const telegramUserId = message.from?.id
  const text = (message.text || message.caption || '').trim()
  if (!chatId || !telegramUserId || (!text && !message.photo?.length && !message.document && !message.voice && !message.location) || message.chat?.type !== 'private') return

  const intakeCommand = text.split(/\s+/, 1)[0]?.split('@')[0]?.toLowerCase()
  if (intakeCommand === '/intake' || intakeCommand === '/onboard') {
    const ownerId = await linkedMudaalaUserId(telegramUserId)
    if (!ownerId) {
      await sendMessage(chatId, 'Before I can attach business information to a Mudaala account, connect your account securely with /link CODE. You can create your account on https://mudaala.store. Never send passwords or one-time codes except the short-lived link code generated inside your Mudaala account.')
      return
    }
    const started = await startTelegramIntakeSession(telegramUserId, ownerId)
    await sendMessage(chatId, (started.resumed ? 'Your existing information intake is ready to continue.' : 'Your information intake has started.') + '\n\nSend shop details, product descriptions, photos, documents, voice notes or a location pin in any order. I will keep the material together for review. You can send several messages.\n\nThis stage only collects your material; it does not change your shop, publish products or create an account. Text, file references and location pins are retained temporarily for up to 24 hours after your last item. Do not send passwords or sensitive identity documents. Use /intake-status to check progress, /intake-finish when you are done, or /intake-cancel to discard it.', { inline_keyboard: [[{ text: 'Finish intake', callback_data: 'intake:finish' }, { text: 'Cancel intake', callback_data: 'intake:cancel' }]] })
    return
  }
  if (intakeCommand === '/intake-cancel') {
    const ownerId = await linkedMudaalaUserId(telegramUserId)
    if (!ownerId) { await sendMessage(chatId, 'Connect your Mudaala account first with /link CODE.'); return }
    const cancelled = await cancelTelegramIntakeSession(telegramUserId)
    await sendMessage(chatId, cancelled ? 'Your information intake has been cancelled and its temporary Telegram references have been discarded.' : 'There is no active information intake to cancel.')
    return
  }
  if (intakeCommand === '/intake-status') {
    const ownerId = await linkedMudaalaUserId(telegramUserId)
    if (!ownerId) { await sendMessage(chatId, 'Connect your Mudaala account first with /link CODE.'); return }
    const session = await getTelegramIntakeSession(telegramUserId, ownerId)
    if (!session) { await sendMessage(chatId, 'You do not have an active information intake. Start one with /intake.'); return }
    const summary = telegramIntakeSummary(session)
    await sendMessage(chatId, 'Information intake status: ' + session.status + '\n\n' + summary.total + ' items collected: ' + summary.text + ' text messages, ' + summary.photos + ' photos, ' + summary.documents + ' documents, ' + summary.voiceNotes + ' voice notes and ' + summary.locations + ' location pins.' + (session.status === 'collecting' ? '\n\nContinue sending material or use /intake-finish.' : '\n\nThis intake has been submitted for the next review step.'))
    return
  }
  if (intakeCommand === '/intake-finish') {
    const ownerId = await linkedMudaalaUserId(telegramUserId)
    if (!ownerId) { await sendMessage(chatId, 'Connect your Mudaala account first with /link CODE.'); return }
    const session = await submitTelegramIntakeSessionForReview(telegramUserId, ownerId)
    if (!session) { await sendMessage(chatId, 'There is no intake material to submit yet. Send shop details, a photo or another item first, or use /intake-cancel.'); return }
    const summary = telegramIntakeSummary(session)
    await sendMessage(chatId, 'Your information has been collected and submitted for the next review step.\n\n' + summary.total + ' items received: ' + summary.text + ' text messages, ' + summary.photos + ' photos, ' + summary.documents + ' documents, ' + summary.voiceNotes + ' voice notes and ' + summary.locations + ' location pins.\n\nNothing has been published or changed in your shop. Automated extraction and product matching are not enabled yet. Your materials are retained temporarily for up to 24 hours from the last update.')
    return
  }

  const linkedIntakeOwner = await linkedMudaalaUserId(telegramUserId)
  if (linkedIntakeOwner) {
    const activeIntake = await getTelegramIntakeSession(telegramUserId, linkedIntakeOwner)
    if (activeIntake?.status === 'collecting') {
      if (intakeCommand === '/post' || text.toLowerCase() === 'post a product') {
        await sendMessage(chatId, 'Your information intake is still active. Finish it with /intake-finish or cancel it with /intake-cancel before starting a separate product post.')
        return
      }
      const evidence = text.startsWith('/') ? null : telegramIntakeEvidenceFromMessage(message)
      if (evidence) {
        let saved: Awaited<ReturnType<typeof appendTelegramIntakeSessionEvidence>>
        try {
          saved = await appendTelegramIntakeSessionEvidence({ telegramUserId, ownerId: linkedIntakeOwner, evidence })
        } catch {
          await sendMessage(chatId, 'This intake has reached its safe storage limit or could not save that item. Finish the current intake with /intake-finish, or cancel it with /intake-cancel before starting another.')
          return
        }
        if (!saved) {
          await sendMessage(chatId, 'Your information intake expired. Start a new one with /intake.')
          return
        }
        const summary = telegramIntakeSummary(saved.session)
        await sendMessage(chatId, saved.added
          ? 'Added to your information intake. ' + summary.total + ' items collected so far. Send more material in any order, or use /intake-finish when you are done.'
          : 'I already received that Telegram message, so I did not add it twice. Use /intake-status to see your collected material.', { inline_keyboard: [[{ text: 'Finish intake', callback_data: 'intake:finish' }, { text: 'Cancel intake', callback_data: 'intake:cancel' }]] })
        return
      }
    }
  }

  const identitySuffix = createHash('sha256').update(String(telegramUserId)).digest('hex')
  const replyStateKey = 'telegram:reply-state:' + identitySuffix
  const replyState = await db.appSetting.findUnique({ where: { key: replyStateKey } })
  if (replyState) {
    let replyStartedAt = 0
    try {
      const parsed = JSON.parse(replyState.value) as { startedAt?: unknown }
      replyStartedAt = typeof parsed.startedAt === 'string' ? Date.parse(parsed.startedAt) : 0
    } catch { /* malformed state is expired and removed */ }
    if (!Number.isFinite(replyStartedAt) || replyStartedAt <= 0 || Date.now() - replyStartedAt > 15 * 60 * 1000) {
      await db.appSetting.deleteMany({ where: { key: replyStateKey, value: replyState.value } })
      await sendMessage(chatId, 'Your reply session expired for your security. Open Customer enquiries and choose the conversation again.', navigationKeyboard([[{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }]]))
      return
    }
    if (!text || text.startsWith('/')) {
      if (text.startsWith('/')) await db.appSetting.deleteMany({ where: { key: replyStateKey } })
      else {
        await sendMessage(chatId, 'Please type your reply as a text message, or choose Cancel reply.', {
          inline_keyboard: [[{ text: 'Cancel reply', callback_data: 'menu:reply-cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
        })
        return
      }
    } else {
      let state: { enquiryId?: unknown; userId?: unknown } = {}
      try { state = JSON.parse(replyState.value) as typeof state } catch { /* invalid conversation state is discarded below */ }
      const linkedUserId = await linkedMudaalaUserId(telegramUserId)
      if (!linkedUserId || state.userId !== linkedUserId || typeof state.enquiryId !== 'string') {
        await db.appSetting.deleteMany({ where: { key: replyStateKey, value: replyState.value } })
        await sendMessage(chatId, 'Your reply session expired. Open Customer enquiries to choose a conversation again.', shopKeyboard)
        return
      }
      const enquiry = await db.enquiry.findFirst({
        where: { id: state.enquiryId, merchantId: linkedUserId, status: 'OPEN' },
        select: { id: true, shopperId: true, listing: { select: { title: true } } },
      })
      if (!enquiry) {
        await db.appSetting.deleteMany({ where: { key: replyStateKey, value: replyState.value } })
        await sendMessage(chatId, 'That enquiry is no longer open. Your message was not sent.', navigationKeyboard([[{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }]]))
        return
      }
      const replyText = text.trim().slice(0, 1200)
      const created = await db.enquiryMessage.create({
        data: {
          enquiryId: enquiry.id,
          senderType: 'MERCHANT',
          senderUserId: linkedUserId,
          body: replyText,
          deliveryStatus: 'PENDING',
          nextDeliveryAt: new Date(),
        },
      })
      await db.enquiry.update({ where: { id: enquiry.id }, data: { lastMessageAt: created.createdAt } })
      if (enquiry.shopperId) await restoreEnquiryInboxForIncoming(db, enquiry.id, enquiry.shopperId, created.createdAt)
      const delivery = await processEnquiryMessageDelivery(created.id)
      await db.appSetting.deleteMany({ where: { key: replyStateKey, value: replyState.value } })
      await sendMessage(chatId, delivery.delivered
        ? 'Your reply was sent to the customer.'
        : 'Your reply was saved. Telegram delivery is queued for retry.',
        navigationKeyboard([[{ text: 'Open this enquiry', callback_data: 'menu:enquiry:' + enquiry.id }], [{ text: 'Customer enquiries', callback_data: 'menu:enquiries' }]]))
      return
    }
  }

  const searchStateKey = 'telegram:search-state:' + identitySuffix
  const searchState = await db.appSetting.findUnique({ where: { key: searchStateKey } })
  if (searchState) {
    let searchStartedAt = 0
    try {
      const parsed = JSON.parse(searchState.value) as { startedAt?: unknown }
      searchStartedAt = typeof parsed.startedAt === 'string' ? Date.parse(parsed.startedAt) : 0
    } catch { /* malformed state is expired and removed */ }
    if (!Number.isFinite(searchStartedAt) || searchStartedAt <= 0 || Date.now() - searchStartedAt > 10 * 60 * 1000) {
      await db.appSetting.deleteMany({ where: { key: searchStateKey, value: searchState.value } })
      await sendMessage(chatId, 'Your search prompt expired. Start a new search from the menu.', navigationKeyboard([[{ text: 'Find products', callback_data: 'menu:search' }]]))
      return
    }
    if (text.startsWith('/')) {
      await db.appSetting.deleteMany({ where: { key: searchStateKey } })
    } else if (text) {
      await db.appSetting.deleteMany({ where: { key: searchStateKey, value: searchState.value } })
      await searchListings(chatId, text)
      return
    } else {
      await sendMessage(chatId, 'Type the product or service you want to find, or choose Cancel search.', {
        inline_keyboard: [[{ text: 'Cancel search', callback_data: 'menu:search-cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
      })
      return
    }
  }

  const feedbackStateKey = 'telegram:feedback-state:' + identitySuffix
  const feedbackState = await db.appSetting.findUnique({ where: { key: feedbackStateKey } })
  if (feedbackState && text.startsWith('/')) {
    if (text === '/cancel' || text === '/menu' || text === '/start') {
      await db.appSetting.deleteMany({ where: { key: feedbackStateKey } })
    }
  } else if (feedbackState) {
    const feedback = text.trim().slice(0, 2000)
    if (!feedback) {
      await sendMessage(chatId, 'Please type your feedback as a message, or choose Cancel.', {
        inline_keyboard: [[{ text: 'Cancel', callback_data: 'menu:feedback-cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
      })
      return
    }
    const feedbackId = randomBytes(12).toString('hex')
    await db.appSetting.create({
      data: {
        key: 'telegram:feedback:' + Date.now() + ':' + feedbackId,
        value: JSON.stringify({
          feedbackId,
          telegramUserHash: createHash('sha256').update(String(telegramUserId)).digest('hex'),
          message: feedback,
          receivedAt: new Date().toISOString(),
          channel: 'telegram',
        }),
      },
    })
    await db.appSetting.deleteMany({ where: { key: feedbackStateKey } })
    await sendMainMenu(chatId, 'Thank you. Your feedback has been received by Mudaala.')
    return
  }

  const normalizedText = text.toLocaleLowerCase().replace(/\s+/g, ' ').trim()
  const shortcuts: Record<string, string> = {
    'my products': '/products',
    'customer enquiries': '/enquiries',
    'my shop link': '/publicshop',
    'help & questions': '/menu',
  }
  const routedText = shortcuts[normalizedText] || text
  const parts = routedText.split(/\s+/)
  const command = (parts[0] || '').split('@')[0].toLowerCase()
  const identityHash = createHash('sha256').update(String(telegramUserId)).digest('hex')

  // Everyday greetings are deterministic: don't spend an AI request on hello.
  if (/^(?:(?:hi|hello|hey)(?:(?:,\s*|\s+)(?:how are you(?: doing)?))?|good morning|good afternoon|good evening|how are you(?: doing)?)[!.?]*$/i.test(normalizedText)) {
    const linked = await linkedMudaalaUserId(telegramUserId)
    await sendMessage(chatId, linked
      ? 'Hello! I am here to help with your Mudaala shop. Send a product photo to post it, or choose one of the actions below.'
      : 'Hello! Welcome to Mudaala. You can search for products with /search. If you run a shop, connect your account with /link CODE. Type /menu to see the help options.',
      linked ? shopKeyboard : undefined)
    return
  }

  if (normalizedText === 'post a product' || command === '/post') {
    const linked = await linkedMudaalaUserId(telegramUserId)
    if (!linked) {
      await sendMessage(chatId, 'To post a product, first connect your Mudaala account. Generate a link code in Mudaala Account, then send /link CODE.')
    } else {
      await sendMessage(chatId, 'Great. Send one clear photo of the product here. I will guide you through the details and publishing steps. You can cancel at any time.', { inline_keyboard: [[{ text: 'Cancel posting', callback_data: 'menu:cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]] })
    }
    return
  }

  if (command === '/start' || command === '/help' || command === '/menu') {
    if (command === '/start') {
      await recordTelegramActivation(telegramUserId, chatId).catch((error) => console.warn('[telegram] activation record failed:', error instanceof Error ? error.message : 'unknown error'))
      await db.appSetting.upsert({
        where: { key: 'telegram:chat:' + identityHash },
        create: { key: 'telegram:chat:' + identityHash, value: String(chatId) },
        update: { value: String(chatId) },
      })
      await db.appSetting.upsert({
        where: { key: telegramBuyerChatKey(telegramUserId) },
        create: { key: telegramBuyerChatKey(telegramUserId), value: String(chatId) },
        update: { value: String(chatId) },
      })
      if (parts[1]) {
        await startListingEnquiry(chatId, telegramUserId, parts[1])
        return
      }
    }
    await setShopMenuButton(chatId).catch((error) => console.warn('[telegram] could not set chat menu:', error instanceof Error ? error.message : 'unknown error'))
    await setBotCommands().catch((error) => console.warn('[telegram] could not register commands:', error instanceof Error ? error.message : 'unknown error'))
    await sendMainMenu(chatId, 'Welcome to Mudaala Merchant Assistant. Your shop tools are ready.');
    return
  }

  if (command === '/feedback') {
    const stateKey = 'telegram:feedback-state:' + createHash('sha256').update(String(telegramUserId)).digest('hex')
    await db.appSetting.upsert({
      where: { key: stateKey },
      create: { key: stateKey, value: JSON.stringify({ startedAt: new Date().toISOString() }) },
      update: { value: JSON.stringify({ startedAt: new Date().toISOString() }) },
    })
    await sendMessage(chatId, 'We value your feedback. Type your suggestion, complaint or experience in one message. Please do not include passwords, OTPs or payment credentials.', {
      inline_keyboard: [[{ text: 'Cancel', callback_data: 'menu:feedback-cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
    })
    return
  }

  if (command === '/browse') {
    await sendMessage(chatId, 'Browse Mudaala products and local shops. You can explore as a guest; sign-in is only needed when you want to publish or manage a shop.', {
      inline_keyboard: [[{ text: 'Browse Mudaala', url: 'https://mudaala.store/#/browse' }], [{ text: 'Search here in Telegram', callback_data: 'menu:search' }]],
    })
    return
  }

  if (command === '/search') {
    await searchListings(chatId, parts.slice(1).join(' '))
    return
  }

  if (command === '/link') {
    const code = (parts[1] || '').toUpperCase()
    if (!/^[A-F0-9]{10}$/.test(code)) {
      await sendMessage(chatId, 'That link code is not valid. Generate a fresh code in your Mudaala Account and send /link CODE.')
      return
    }
    const codeHash = createHash('sha256').update(code).digest('hex')
    const key = 'telegram:link-code:' + codeHash
    const record = await db.appSetting.findUnique({ where: { key } })
    if (!record) {
      await sendMessage(chatId, 'That code is invalid or has already been used. Generate a new one in your Mudaala Account.')
      return
    }
    let payload: { userId?: unknown; expiresAt?: unknown }
    try { payload = JSON.parse(record.value) as typeof payload } catch { payload = {} }
    if (typeof payload.userId !== 'string' || typeof payload.expiresAt !== 'string' || !Number.isFinite(Date.parse(payload.expiresAt)) || Date.parse(payload.expiresAt) <= Date.now()) {
      await db.appSetting.deleteMany({ where: { key } })
      await sendMessage(chatId, 'That code has expired. Generate a new one in your Mudaala Account.')
      return
    }
    const user = await db.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, name: true, country: true, sellerGoogleExempt: true, profile: { select: { businessName: true, shopCode: true, category: true, county: true, area: true, description: true, phone: true, whatsapp: true } } },
    })
    if (!user) {
      await db.appSetting.deleteMany({ where: { key } })
      await sendMessage(chatId, 'The Mudaala account for that code could not be found. Generate a new code.')
      return
    }
    const mappingKey = telegramKey(telegramUserId)
    const now = new Date()
    try {
      await db.$transaction(async (tx) => {
        // Re-read and consume the exact one-time code inside the transaction.
        // If a concurrent request wins, this transaction rolls back in full.
        const liveCode = await tx.appSetting.findUnique({ where: { key } })
        if (!liveCode || liveCode.value !== record.value) throw new Error('TELEGRAM_LINK_CODE_USED')
        const livePayload = JSON.parse(liveCode.value) as { userId?: unknown; expiresAt?: unknown }
        if (livePayload.userId !== user.id || typeof livePayload.expiresAt !== 'string' || !Number.isFinite(Date.parse(livePayload.expiresAt)) || Date.parse(livePayload.expiresAt) <= now.getTime()) {
          throw new Error('TELEGRAM_LINK_CODE_EXPIRED')
        }

        const existing = await tx.appSetting.findUnique({ where: { key: mappingKey } })
        let previous: { userId?: string } = {}
        if (existing) {
          try { previous = JSON.parse(existing.value) as typeof previous } catch { /* malformed mapping can be repaired */ }
          if (previous.userId && previous.userId !== user.id) throw new Error('TELEGRAM_ALREADY_LINKED')
        }

        const consumed = await tx.appSetting.deleteMany({ where: { key, value: record.value } })
        if (consumed.count !== 1) throw new Error('TELEGRAM_LINK_CODE_USED')

        // Revoke every other Telegram identity previously attached to this
        // Mudaala account before making the new identity authoritative.
        const accountMappings = await tx.appSetting.findMany({
          where: { key: { startsWith: 'telegram:user:' } },
          select: { key: true, value: true },
        })
        const staleKeys = accountMappings.filter((item) => {
          if (item.key === mappingKey) return false
          try { return (JSON.parse(item.value) as { userId?: unknown }).userId === user.id } catch { return false }
        }).map((item) => item.key)
        if (staleKeys.length) {
          // A revoked identity must not remain a delivery destination for old
          // buyer enquiries. Remove its hashed chat route in the same transaction.
          const staleChatKeys = staleKeys.map((item) => 'telegram:chat:' + item.slice('telegram:user:'.length))
          await tx.appSetting.deleteMany({ where: { key: { in: [...staleKeys, ...staleChatKeys] } } })
        }

        const mappingValue = JSON.stringify({ userId: user.id, linkedAt: now.toISOString() })
        if (existing) {
          await tx.appSetting.update({ where: { key: mappingKey }, data: { value: mappingValue } })
        } else {
          // The unique key is the final concurrency guard: two different
          // account codes cannot race to overwrite one Telegram identity.
          await tx.appSetting.create({ data: { key: mappingKey, value: mappingValue } })
        }
        await tx.appSetting.upsert({
          where: { key: telegramAccountKey(user.id) },
          create: { key: telegramAccountKey(user.id), value: mappingKey },
          update: { value: mappingKey },
        })

        const merchantKey = 'telegram:merchant:' + user.id
        const merchantRecord = await tx.appSetting.findUnique({ where: { key: merchantKey } })
        let merchantSettings: { enabled?: unknown; activatedAt?: unknown; chatId?: unknown } = {}
        try { merchantSettings = JSON.parse(merchantRecord?.value || '{}') as typeof merchantSettings } catch { /* repair malformed settings */ }
        const nextSettings = {
          ...merchantSettings,
          chatId,
          activatedAt: typeof merchantSettings.activatedAt === 'string' ? merchantSettings.activatedAt : now.toISOString(),
        }
        await tx.appSetting.upsert({
          where: { key: merchantKey },
          create: { key: merchantKey, value: JSON.stringify(nextSettings) },
          update: { value: JSON.stringify(nextSettings) },
        })
      }, { isolationLevel: 'Serializable' })
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      if (code === 'TELEGRAM_ALREADY_LINKED' || (error as { code?: string })?.code === 'P2002') {
        await sendMessage(chatId, 'This Telegram account is already linked to another Mudaala account. Unlink it there before connecting a different shop.')
        return
      }
      if (code === 'TELEGRAM_LINK_CODE_EXPIRED') {
        await sendMessage(chatId, 'That code has expired. Generate a new one in your Mudaala Account.')
        return
      }
      if (code === 'TELEGRAM_LINK_CODE_USED') {
        await sendMessage(chatId, 'That code has already been used. Generate a new one in your Mudaala Account.')
        return
      }
      throw error
    }
    await sendMessage(chatId, 'Connected successfully to ' + (user.profile?.businessName || user.name) + '.\n\nYour shop is connected. Open My Shop for the full workspace, or use this chat to manage products and enquiries.', shopKeyboard)
    return
  }

  if (message.photo?.length) {
    const linkedUserId = await linkedMudaalaUserId(telegramUserId)
    if (!linkedUserId) {
      await sendMessage(chatId, 'To publish products, first connect your Mudaala shop with /link CODE. You can create a link code in Mudaala Account.')
      return
    }
    const photo = [...message.photo].reverse().find((item) => typeof item.file_id === 'string' && item.file_id.length > 0)
    if (!photo?.file_id) {
      await sendMessage(chatId, 'I could not read that photo. Please send it again.')
      return
    }
    const verdict = await hit('telegram:photo-upload:' + linkedUserId, 10, 60 * 60 * 1000)
    if (!verdict.ok) {
      await sendMessage(chatId, 'You have sent several product photos recently. Please wait a little before trying again.')
      return
    }
    try {
      const draftKey = 'telegram:product-draft:' + createHash('sha256').update(String(telegramUserId)).digest('hex')
      const previousDraft = await db.appSetting.findUnique({ where: { key: draftKey } })
      if (previousDraft) {
        try {
          const parsed = JSON.parse(previousDraft.value) as { status?: unknown }
          if (parsed.status === 'PUBLISHING') {
            await sendMessage(chatId, 'Your previous product is still being published. Please wait before sending another photo.')
            return
          }
        } catch { /* malformed draft is replaced below */ }
      }
      const photoUrl = await importTelegramProductPhoto(photo.file_id, linkedUserId)
      const nextDraft = JSON.stringify({
        userId: linkedUserId,
        draftId: randomBytes(16).toString('hex'),
        photoUrl,
        status: 'READY',
        createdAt: new Date().toISOString(),
      })
      let saved = false
      if (previousDraft) {
        const replaced = await db.appSetting.updateMany({
          where: { key: draftKey, value: previousDraft.value },
          data: { value: nextDraft },
        })
        saved = replaced.count === 1
      } else {
        try {
          await db.appSetting.create({ data: { key: draftKey, value: nextDraft } })
          saved = true
        } catch (error) {
          if ((error as { code?: string })?.code !== 'P2002') throw error
        }
      }
      if (!saved) {
        await chooseStorage().remove(photoUrl).catch(() => undefined)
        await sendMessage(chatId, 'Your product draft changed while I was receiving that photo. Please send the photo again.')
        return
      }
      if (previousDraft) {
        try {
          const previous = JSON.parse(previousDraft.value) as { photoUrl?: unknown; status?: unknown }
          // A published listing owns its photo; only reclaim an unconsumed draft image.
          if (previous.status !== 'PUBLISHED' && typeof previous.photoUrl === 'string' && previous.photoUrl !== photoUrl) {
            await chooseStorage().remove(previous.photoUrl).catch(() => undefined)
          }
        } catch { /* the new draft is saved; an invalid old draft needs no cleanup */ }
      }
      await sendMessage(chatId, 'Photo received and passed Mudaala photo safety checks. Send the product name and price first, then optional details separated by |:\n\nProduct name | 85000 | Phones & Electronics > Phones > Smartphones | Apple | iPhone 13 | condition=USED;storage=128GB | Used iPhones\n\nOptional fields are product type path, brand, model, attributes and collection. If the collection name is new, I will create it in your shop.', {
      inline_keyboard: [[{ text: 'Cancel product', callback_data: 'menu:cancel' }, { text: 'Main menu', callback_data: 'menu:home' }]],
    })
    } catch (error) {
      await sendMessage(chatId, error instanceof ApiError ? error.message : 'I could not process that photo right now. Please try again later.')
    }
    return
  }

  if (command === '/cancel') {
    const draftKey = 'telegram:product-draft:' + createHash('sha256').update(String(telegramUserId)).digest('hex')
    const existingDraft = await db.appSetting.findUnique({ where: { key: draftKey } })
    if (!existingDraft) {
      await sendMessage(chatId, 'You do not have a product photo draft to cancel.')
      return
    }
    let draft: { photoUrl?: unknown; status?: unknown; draftId?: unknown; publishStartedAt?: unknown; listingId?: unknown } = {}
    try { draft = JSON.parse(existingDraft.value) as typeof draft } catch { /* invalid draft can be removed by exact value */ }
    if (draft.status === 'PUBLISHED' && typeof draft.listingId === 'string') {
      await db.appSetting.deleteMany({ where: { key: draftKey, value: existingDraft.value } })
      await sendMessage(chatId, 'That product has already been published. View it at https://mudaala.store/l/' + encodeURIComponent(draft.listingId))
      return
    }
    if (draft.status === 'PUBLISHING') {
      const startedAt = typeof draft.publishStartedAt === 'string' ? Date.parse(draft.publishStartedAt) : Date.now()
      if (Date.now() - startedAt < 5 * 60 * 1000) {
        await sendMessage(chatId, 'This product is already being published, so I cannot cancel it while that is in progress.')
        return
      }
      if (typeof draft.draftId === 'string') {
        const receiptKey = 'listing-publish:' + createHash('sha256').update('telegram-product-draft:' + draft.draftId).digest('hex')
        const receipt = await db.appSetting.findUnique({ where: { key: receiptKey } })
        try {
          const parsed = JSON.parse(receipt?.value || '{}') as { status?: unknown; listingId?: unknown }
          if (parsed.status === 'COMPLETE' && typeof parsed.listingId === 'string') {
            await db.appSetting.deleteMany({ where: { key: draftKey, value: existingDraft.value } })
            await sendMessage(chatId, 'That product has already been published. View it at https://mudaala.store/l/' + encodeURIComponent(parsed.listingId))
            return
          }
        } catch { /* no completed publication receipt */ }
      }
    }
    const deleted = await db.appSetting.deleteMany({ where: { key: draftKey, value: existingDraft.value } })
    if (deleted.count !== 1) {
      await sendMessage(chatId, 'Your product draft changed before I could cancel it. Please try /cancel again.')
      return
    }
    if (typeof draft.photoUrl === 'string') await chooseStorage().remove(draft.photoUrl).catch(() => undefined)
    await sendMessage(chatId, 'The current product photo draft has been cancelled.')
    return
  }

  if (command === '/unlink') {
    const linkedUserId = await linkedMudaalaUserId(telegramUserId)
    if (!linkedUserId) {
      await sendMessage(chatId, 'This Telegram account is not currently linked to a Mudaala account.')
      return
    }
    const mappingKey = telegramKey(telegramUserId)
    await db.$transaction(async (tx) => {
      const reverseKey = telegramAccountKey(linkedUserId)
      const reverse = await tx.appSetting.findUnique({ where: { key: reverseKey } })
      if (reverse?.value === mappingKey) {
        await tx.appSetting.delete({ where: { key: reverseKey } })
      }
      await tx.appSetting.deleteMany({ where: { key: { in: [mappingKey, telegramChatKey(telegramUserId), telegramBuyerChatKey(telegramUserId), telegramIntakeSessionKey(telegramUserId)] } } })
      const merchantKey = 'telegram:merchant:' + linkedUserId
      const merchantRecord = await tx.appSetting.findUnique({ where: { key: merchantKey } })
      if (merchantRecord) {
        let settings: { enabled?: unknown; chatId?: unknown; activatedAt?: unknown } = {}
        try { settings = JSON.parse(merchantRecord.value) as typeof settings } catch { /* malformed settings are disabled */ }
        if (settings.chatId === chatId) {
          await tx.appSetting.update({
            where: { key: merchantKey },
            data: { value: JSON.stringify({ ...settings, enabled: false, chatId: null, activatedAt: null }) },
          })
        }
      }
    })
    await sendMessage(chatId, 'Your Telegram account has been disconnected from Mudaala. Merchant Telegram enquiries have been switched off. You can reconnect any time using a fresh /link CODE.')
    return
  }

  if (command === '/followup') {
    const enquiryId = parts[1] || ''
    const choice = (parts[2] || '').toLowerCase()
    if (!enquiryId || !['yes', 'no'].includes(choice)) {
      await sendMessage(chatId, 'Choose explicitly: /followup ENQUIRY_ID yes or /followup ENQUIRY_ID no')
      return
    }
    const buyerHash = buyerIdentityHash(telegramUserId)
    const changed = await db.enquiry.updateMany({
      where: { id: enquiryId, buyerTelegramHash: buyerHash, status: 'OPEN' },
      data: { followUpConsentAt: choice === 'yes' ? new Date() : null },
    })
    if (!changed.count) {
      await sendMessage(chatId, 'That open enquiry was not found for your Telegram account.')
      return
    }
    await sendMessage(chatId, choice === 'yes' ? 'You allowed the seller to send a later follow-up for this enquiry. You can revoke this any time with /followup ' + enquiryId + ' no.' : 'Seller follow-up permission has been turned off for this enquiry.')
    return
  }

  if (command === '/shop') {
    await setShopMenuButton(chatId).catch((error) => console.warn('[telegram] could not set shop menu button:', error instanceof Error ? error.message : 'unknown error'))
    await sendMessage(chatId, 'Your Mudaala shop is connected. You can post products, view your catalogue and respond to customer enquiries here. The full workspace is still available if you need it.', shopKeyboard)
    return
  }

  // Buyer inbox and replies are keyed to the protected Telegram buyer hash;
  // they must remain usable for guest enquiries without merchant account linking.
  if (command === '/messages') {
    const buyerHash = buyerIdentityHash(telegramUserId)
    const enquiries = await db.enquiry.findMany({
      where: { buyerTelegramHash: buyerHash, status: 'OPEN' },
      include: { listing: { select: { title: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { lastMessageAt: 'desc' },
      take: 10,
    })
    if (!enquiries.length) {
      await sendMessage(chatId, 'You have no open Mudaala enquiries yet.')
      return
    }
    const lines = enquiries.map((item) => item.listing.title + '\\nLatest: ' + (item.messages[0]?.body || 'Enquiry created') + '\\n/respond ' + item.id + ' your message')
    await sendMessage(chatId, 'Your recent Mudaala enquiries:\\n\\n' + lines.join('\\n\\n'))
    return
  }

  if (command === '/respond') {
    const enquiryId = parts[1] || ''
    const replyText = parts.slice(2).join(' ').trim().slice(0, 1200)
    if (!enquiryId || !replyText) {
      await sendMessage(chatId, 'Use /respond ENQUIRY_ID your message')
      return
    }
    const enquiry = await db.enquiry.findFirst({
      where: { id: enquiryId, status: 'OPEN', buyerTelegramHash: buyerIdentityHash(telegramUserId) },
      select: { id: true, merchantId: true, listing: { select: { title: true } } },
    })
    if (!enquiry) {
      await sendMessage(chatId, 'That open enquiry was not found for your Telegram account. Check the enquiry reference and try again.')
      return
    }
    const created = await db.enquiryMessage.create({
      data: {
        enquiryId: enquiry.id,
        senderType: 'SHOPPER',
        senderUserId: null,
        body: replyText,
        deliveryStatus: 'PENDING',
        nextDeliveryAt: new Date(),
      },
    })
    await db.enquiry.update({ where: { id: enquiry.id }, data: { lastMessageAt: created.createdAt } })
    await restoreEnquiryInboxForIncoming(db, enquiry.id, enquiry.merchantId, created.createdAt)
    const delivery = await processEnquiryMessageDelivery(created.id)
    await sendMessage(chatId, delivery.delivered
      ? 'Your reply was sent.'
      : 'Your reply was saved. Telegram delivery is queued for retry.')
    return
  }

  const mapping = await db.appSetting.findUnique({ where: { key: telegramKey(telegramUserId) } })
  if (!mapping || await linkedMudaalaUserId(telegramUserId) === null) {
    await sendMessage(chatId, 'Connect your Mudaala account first with /link CODE. You can generate a code in Mudaala Account.')
    return
  }

  let linked: { userId?: unknown }
  try { linked = JSON.parse(mapping.value) as typeof linked } catch { linked = {} }
  if (typeof linked.userId !== 'string') {
    await sendMessage(chatId, 'Your link needs to be refreshed. Generate a new code from Mudaala Account and link again.')
    return
  }

  const user = await db.user.findUnique({
    where: { id: linked.userId },
    select: { id: true, name: true, country: true, sellerGoogleExempt: true, profile: { select: { businessName: true, shopCode: true, category: true, county: true, area: true, description: true, phone: true, whatsapp: true } } },
  })
  if (!user) {
    await db.appSetting.deleteMany({ where: { key: telegramKey(telegramUserId) } })
    await sendMessage(chatId, 'The linked Mudaala account no longer exists. Link your account again.')
    return
  }

  const draftKey = 'telegram:product-draft:' + createHash('sha256').update(String(telegramUserId)).digest('hex')
  const pendingDraft = await db.appSetting.findUnique({ where: { key: draftKey } })
  if (pendingDraft && !command.startsWith('/')) {
    let draft: { userId?: unknown; photoUrl?: unknown; createdAt?: unknown; draftId?: unknown; status?: unknown; publishStartedAt?: unknown; listingId?: unknown } = {}
    try { draft = JSON.parse(pendingDraft.value) as typeof draft } catch { /* invalid drafts are discarded below */ }
    const createdAt = typeof draft.createdAt === 'string' ? Date.parse(draft.createdAt) : NaN
    if (draft.userId !== user.id || typeof draft.photoUrl !== 'string' || !Number.isFinite(createdAt) || (draft.status !== 'PUBLISHING' && Date.now() - createdAt > 60 * 60 * 1000)) {
      if (draft.status === 'PUBLISHING') {
        await sendMessage(chatId, 'Your product is still being published. Please wait and check /products before starting another listing.')
        return
      }
      const deleted = await db.appSetting.deleteMany({ where: { key: draftKey, value: pendingDraft.value } })
      if (deleted.count === 1 && draft.status !== 'PUBLISHED' && typeof draft.photoUrl === 'string') {
        await chooseStorage().remove(draft.photoUrl).catch(() => undefined)
      }
      await sendMessage(chatId, 'That product photo draft expired. Send the photo again to start a new listing.')
      return
    }
    if (draft.status === 'PUBLISHED' && typeof draft.listingId === 'string') {
      await sendMessage(chatId, 'Your product has already been published: https://mudaala.store/l/' + encodeURIComponent(draft.listingId))
      return
    }
    if (draft.status === 'PUBLISHING') {
      const startedAt = typeof draft.publishStartedAt === 'string' ? Date.parse(draft.publishStartedAt) : Date.now()
      if (Date.now() - startedAt < 5 * 60 * 1000) {
        await sendMessage(chatId, 'I am already publishing this product. Please wait a moment; you do not need to send the details again.')
        return
      }
    }
    const partsForListing = text.split('|').map((part) => part.trim())
    const rawPrice = (partsForListing[1] || '').replace(/,/g, '')
    const price = /^\\d+(?:\\.\\d{1,2})?$/.test(rawPrice) ? Number(rawPrice) : NaN
    const title = partsForListing[0] || ''
    if (partsForListing.length < 2 || partsForListing.length > 7 || title.length < 4 || title.length > 120 || !Number.isFinite(price) || price < 0 || price > 100_000_000) {
      await sendMessage(chatId, 'Please send the product name and price first, then optional details separated by |. Example: Nike sneakers | 85000')
      return
    }
    const taxonomyPath = partsForListing[2] || ''
    const taxonomyNode = taxonomyPath ? resolveTelegramTaxonomyPath(taxonomyPath) : undefined
    if (taxonomyPath && !taxonomyNode) {
      await sendMessage(chatId, 'I could not match that product type. Use the full category path, for example: Phones & Electronics > Phones > Smartphones. You can also leave it out for now.')
      return
    }
    const taxonomyId = taxonomyNode?.id
    const category = taxonomyNode ? taxonomyAncestors(taxonomyNode.id)[0]?.id : user.profile?.category
    const brand = partsForListing[3] || null
    const model = partsForListing[4] || null
    const attributes = parseTelegramAttributes(partsForListing[5] || '', taxonomyId)
    const collectionTitle = partsForListing[6]?.trim() || ''
    if (brand && brand.length > 80 || model && model.length > 100 || collectionTitle.length > 80) {
      await sendMessage(chatId, 'Brand, model or collection name is too long. Please shorten it and send the details again.')
      return
    }
    const county = user.profile?.county
    const phone = user.profile?.phone
    if (!category || !CATEGORY_KEYS.includes(category) || !county || !phone) {
      await sendMessage(chatId, 'Before publishing, complete your shop category, district and contact phone in My Shop. Then send the product details here again.')
      return
    }
    const businessName = user.profile?.businessName || user.name
    const data = listingCreateSchema.safeParse({
      type: 'OFFER',
      title,
      description: title + ' offered by ' + businessName + '. Contact the shop for availability and product details.',
      category,
      taxonomyId: taxonomyId ?? null,
      brand,
      model,
      attributes,
      price,
      priceNegotiable: false,
      unit: category === 'services' ? null : 'piece',
      quantity: null,
      country: user.country || 'UG',
      county,
      area: user.profile?.area || null,
      contactPhone: phone,
      contactWhatsapp: user.profile?.whatsapp || null,
      photos: [draft.photoUrl],
    })
    if (!data.success) {
      const issue = data.error.issues[0]
      await sendMessage(chatId, issue?.message || 'I still need valid product details. Open My Shop to check your shop category, district and contact number.')
      return
    }
    if (process.env.SELLER_GOOGLE_REQUIRED?.trim().toLowerCase() === 'true' && !user.sellerGoogleExempt) {
      const googleIdentity = await db.googleIdentity.findUnique({
        where: { userId_provider: { userId: user.id, provider: 'google' } },
        select: { id: true },
      })
      if (!googleIdentity) {
        await sendMessage(chatId, 'Before publishing, link your Google account in Mudaala Settings. Your product photo draft is saved; return here and send the product name and price again after linking.')
        return
      }
    }

    const draftId = typeof draft.draftId === 'string'
      ? draft.draftId
      : createHash('sha256').update(draftKey + ':' + pendingDraft.updatedAt.toISOString() + ':' + String(draft.photoUrl)).digest('hex')
    const claimedDraft = {
      ...draft,
      draftId,
      status: 'PUBLISHING',
      publishStartedAt: new Date().toISOString(),
    }
    const claimedValue = JSON.stringify(claimedDraft)
    const claim = await db.appSetting.updateMany({
      where: { key: draftKey, value: pendingDraft.value },
      data: { value: claimedValue },
    })
    if (claim.count !== 1) {
      await sendMessage(chatId, 'Your product photo draft changed while I was preparing it. Please send the details again.')
      return
    }

    try {
      const listing = await publishListingForSeller({
        seller: { id: user.id, country: user.country },
        data: data.data,
        ipKey: 'telegram-' + chatId,
        idempotencyKey: 'telegram-product-draft:' + draftId,
      })
      if (collectionTitle) {
        const collection = await db.productCollection.findFirst({
          where: { userId: user.id, title: { equals: collectionTitle, mode: 'insensitive' } },
          select: { id: true },
        }) || await db.productCollection.create({
          data: {
            userId: user.id,
            title: collectionTitle,
            sortOrder: await db.productCollection.count({ where: { userId: user.id } }),
          },
          select: { id: true },
        })
        await db.productCollectionItem.createMany({
          data: [{ collectionId: collection.id, listingId: listing.id, sortOrder: await db.productCollectionItem.count({ where: { collectionId: collection.id } }) }],
          skipDuplicates: true,
        })
      }
      const consumed = await db.appSetting.deleteMany({ where: { key: draftKey, value: claimedValue } })
      if (consumed.count !== 1) {
        await db.appSetting.updateMany({
          where: { key: draftKey, value: claimedValue },
          data: { value: JSON.stringify({ ...claimedDraft, status: 'PUBLISHED', listingId: listing.id }) },
        })
      }
      await sendMessage(chatId, 'Your product is now published on Mudaala.' + (taxonomyNode ? '\nType: ' + taxonomyAncestors(taxonomyNode.id).map((node) => node.label).join(' > ') : '') + (brand ? '\nBrand: ' + brand : '') + (collectionTitle ? '\nCollection: ' + collectionTitle : '') + '\n' + title + ' · UGX ' + price.toLocaleString('en-UG') + '\n\nView product: https://mudaala.store/l/' + encodeURIComponent(listing.id), navigationKeyboard([[{ text: 'Open product', url: 'https://mudaala.store/l/' + encodeURIComponent(listing.id) }], [{ text: 'Post another product', callback_data: 'menu:post' }, { text: 'My products', callback_data: 'menu:products' }]]))
    } catch (error) {
      await db.appSetting.updateMany({
        where: { key: draftKey, value: claimedValue },
        data: { value: JSON.stringify({ ...draft, draftId, status: 'READY', publishStartedAt: null }) },
      })
      await sendMessage(chatId, error instanceof ApiError ? error.message : 'I could not publish that product right now. Your photo draft is saved; please try again.')
    }
    return
  }

  if (command === '/messages') {
    const enquiries = await db.enquiry.findMany({
      where: { buyerTelegramHash: buyerIdentityHash(telegramUserId), status: 'OPEN' },
      include: { listing: { select: { title: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { lastMessageAt: 'desc' },
      take: 10,
    })
    if (!enquiries.length) {
      await sendMessage(chatId, 'You have no open Mudaala enquiries yet.')
      return
    }
    const lines = enquiries.map((item) => item.listing.title + '\nLatest: ' + (item.messages[0]?.body || 'Enquiry created') + '\n/respond ' + item.id + ' your message')
    await sendMessage(chatId, 'Your recent Mudaala enquiries:\n\n' + lines.join('\n\n'))
    return
  }

  if (command === '/followup') {
    const enquiryId = parts[1] || ''
    const choice = (parts[2] || '').toLowerCase()
    if (!enquiryId || !['yes', 'no'].includes(choice)) {
      await sendMessage(chatId, 'Choose explicitly: /followup ENQUIRY_ID yes or /followup ENQUIRY_ID no')
      return
    }
    const changed = await db.enquiry.updateMany({
      where: { id: enquiryId, status: 'OPEN', OR: [{ shopperId: user.id }, { buyerTelegramHash: buyerIdentityHash(telegramUserId) }] },
      data: { followUpConsentAt: choice === 'yes' ? new Date() : null },
    })
    if (!changed.count) {
      await sendMessage(chatId, 'That open enquiry was not found in your Mudaala account.')
      return
    }
    await sendMessage(chatId, choice === 'yes' ? 'You allowed a later seller follow-up for this enquiry.' : 'Seller follow-up permission has been turned off.')
    return
  }

  if (command === '/reply' || command === '/respond') {
    const enquiryId = parts[1] || ''
    const replyText = parts.slice(2).join(' ').trim().slice(0, 1200)
    if (!enquiryId || !replyText) {
      await sendMessage(chatId, 'Use /' + command.slice(1) + ' ENQUIRY_ID your message')
      return
    }
    const isMerchant = command === '/reply'
    const enquiry = await db.enquiry.findFirst({
      where: {
        id: enquiryId,
        status: 'OPEN',
        ...(isMerchant ? { merchantId: user.id } : { buyerTelegramHash: buyerIdentityHash(telegramUserId) }),
      },
      select: { id: true, merchantId: true, shopperId: true, buyerTelegramHash: true, listing: { select: { title: true } } },
    })
    if (!enquiry) {
      await sendMessage(chatId, 'That open enquiry was not found for your account. Check the enquiry reference and try again.')
      return
    }
    const created = await db.enquiryMessage.create({
      data: {
        enquiryId: enquiry.id,
        senderType: isMerchant ? 'MERCHANT' : 'SHOPPER',
        senderUserId: isMerchant ? user.id : null,
        body: replyText,
        deliveryStatus: 'PENDING',
        nextDeliveryAt: new Date(),
      },
    })
    await db.enquiry.update({ where: { id: enquiry.id }, data: { lastMessageAt: created.createdAt } })
    const recipientId = isMerchant ? enquiry.shopperId : enquiry.merchantId
    if (recipientId) await restoreEnquiryInboxForIncoming(db, enquiry.id, recipientId, created.createdAt)
    const delivery = await processEnquiryMessageDelivery(created.id)
    await sendMessage(chatId, delivery.delivered
      ? 'Your reply was sent.'
      : 'Your reply was saved. Telegram delivery is queued for retry.')
    return
  }

  if (command === '/messages') {
    const buyerHash = buyerIdentityHash(telegramUserId)
    const enquiries = await db.enquiry.findMany({
      where: { buyerTelegramHash: buyerHash, status: 'OPEN' },
      include: { listing: { select: { title: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { lastMessageAt: 'desc' },
      take: 10,
    })
    if (!enquiries.length) {
      await sendMessage(chatId, 'You have no open Mudaala enquiries yet.')
      return
    }
    const lines = enquiries.map((item) => item.listing.title + '\nLatest: ' + (item.messages[0]?.body || 'Enquiry created') + '\n/respond ' + item.id + ' your message')
    await sendMessage(chatId, 'Your recent Mudaala enquiries:\n\n' + lines.join('\n\n'))
    return
  }

  if (command === '/enquiries') {
    const enquiries = await db.enquiry.findMany({
      where: { merchantId: user.id, status: 'OPEN' },
      include: { listing: { select: { title: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { lastMessageAt: 'desc' },
      take: 10,
    })
    if (!enquiries.length) {
      await sendMessage(chatId, 'You have no open shopper enquiries yet.', navigationKeyboard([[{ text: 'Post a product', callback_data: 'menu:post' }]]))
      return
    }
    const lines = enquiries.map((item, index) => (index + 1) + '. ' + item.listing.title + '\nLatest: ' + (item.messages[0]?.body || 'New enquiry'))
    const enquiryButtons = enquiries.map((item) => [{ text: item.listing.title.slice(0, 32), callback_data: 'menu:enquiry:' + item.id }])
    await sendMessage(chatId, 'Your recent shopper enquiries:\n\n' + lines.join('\n\n') + '\n\nTap an enquiry to read the conversation and reply.', navigationKeyboard(enquiryButtons))
    return
  }

  if (!user.profile && ['/publicshop', '/products', '/enquiries', '/reply'].includes(command)) {
    await sendMessage(chatId, 'That command is for Mudaala shop owners. As a shopper, use /search, /messages and /respond. If you want to sell, open /shop to create a shop profile.')
    return
  }

  if (command === '/publicshop') {
    const publicShopUrl = 'https://mudaala.store/#/shop/' + encodeURIComponent(user.id)
    await sendMessage(chatId, 'Your public Mudaala shop link:\n' + publicShopUrl, navigationKeyboard([[{ text: 'Open public shop', url: publicShopUrl }]]))
    return
  }
  if (command === '/collections') {
    const collections = await db.productCollection.findMany({
      where: { userId: user.id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, title: true, _count: { select: { items: true } } },
      take: 30,
    })
    if (!collections.length) {
      await sendMessage(chatId, 'You have no collections yet. When posting a product, add a collection name as the last field and I will create it for your shop.', navigationKeyboard([[{ text: 'Post a product', callback_data: 'menu:post' }]]))
      return
    }
    const lines = collections.map((item) => '- ' + item.title + ' (' + item._count.items + ' products)')
    const collectionButtons = collections.map((item) => [{ text: item.title.slice(0, 32) + ' · ' + item._count.items, callback_data: 'menu:collection:' + item.id }])
    await sendMessage(chatId, 'Your shop collections:\n\n' + lines.join('\n') + '\n\nTap a collection to open its active products.', navigationKeyboard(collectionButtons))
    return
  }

  if (command === '/products') {
    const listings = await db.listing.findMany({
      where: { userId: user.id, status: 'ACTIVE', isSeed: false, expiresAt: { gt: new Date() } },
      select: { id: true, title: true, photos: true, price: true, currency: true, county: true },
      orderBy: { updatedAt: 'desc' },
      take: 10,
    })
    if (!listings.length) {
      await sendMessage(chatId, 'You have no active products yet. Send a product photo here to start adding one.', navigationKeyboard([[{ text: 'Post a product', callback_data: 'menu:post' }]]))
      return
    }
    // A few photo cards first so the shop appears the way shoppers see it.
    await sendListingPhotoCards(chatId, listings.map((item) => ({
      id: item.id,
      photos: item.photos,
      caption: item.title + '\n' + (item.price === null ? 'Ask seller' : item.currency + ' ' + item.price.toLocaleString('en-UG')) + ' (' + item.county + ')',
    })), MAX_SEARCH_PHOTO_CARDS)
    const lines = listings.map((item) => '- ' + item.title + ' - ' + (item.price === null ? 'Ask seller' : item.currency + ' ' + item.price.toLocaleString('en-UG')) + ' (' + item.county + ')')
    const productButtons = listings.map((item) => [{ text: item.title.slice(0, 32), url: 'https://mudaala.store/l/' + encodeURIComponent(item.id) }])
    await sendMessage(chatId, 'Your latest active products:\n\n' + lines.join('\n') + '\n\nTap a product to open its Mudaala page.', navigationKeyboard(productButtons))
    return
  }
  if (user.profile) {
    const knownAnswer = merchantKnowledgeAnswer(text)
    if (knownAnswer !== null) {
      await sendMessage(chatId, knownAnswer, shopKeyboard)
      return
    }
  }
  const answer = await replyToTelegramMerchant({
    telegramUserId,
    text,
    // An empty object still means the Telegram identity is linked; null is
    // reserved for users who have not linked a Mudaala account.
    shop: user.profile ? {
      businessName: user.profile.businessName,
      category: user.profile.category,
      county: user.profile.county,
      area: user.profile.area,
      description: user.profile.description,
      shopCode: user.profile.shopCode,
    } : {},
  })
  await sendMessage(chatId, answer, user.profile ? shopKeyboard : undefined)
}

export async function POST(request: Request) {
  return route(async () => {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET
    const suppliedSecret = request.headers.get('x-telegram-bot-api-secret-token')
    const authenticated = Boolean(secret && secretMatches(secret, suppliedSecret))
    if (!authenticated) {
      // Never log either secret or a digest. These metadata-only diagnostics
      // distinguish a missing runtime binding from a value/transport mismatch.
      console.warn('[telegram] webhook authentication rejected', {
        expectedPresent: Boolean(secret),
        expectedLength: secret?.length ?? 0,
        suppliedPresent: Boolean(suppliedSecret),
        suppliedLength: suppliedSecret?.length ?? 0,
      })
      throw new ApiError(401, 'Unauthorized')
    }
    const contentLength = Number(request.headers.get('content-length') || 0)
    if (Number.isFinite(contentLength) && contentLength > 64 * 1024) throw new ApiError(413, 'Payload too large')
    const raw = await readBoundedBody(request, 64 * 1024)
    let update: TelegramUpdate
    try { update = JSON.parse(raw) as TelegramUpdate } catch { throw new ApiError(400, 'Invalid update') }
    const updateId = update?.update_id
    if (!update || typeof update !== 'object' || typeof updateId !== 'number' || !Number.isSafeInteger(updateId) || updateId < 0 || (!update.message && !update.callback_query && !update.inline_query)) return jsonOk({ ok: true })
    if (update.inline_query) {
      // Inline queries are read-only and fire on every keystroke, so they skip
      // the per-update dedupe row and the retry-on-error path: a retried query
      // would only answer a request the user has already moved past.
      await handleInlineQuery(update.inline_query).catch((error) => {
        console.error('[telegram] inline query failed:', error instanceof Error ? error.name : 'unknown error')
      })
      return jsonOk({ ok: true })
    }
    if (updateId % 100 === 0) {
      await cleanupTelegramRecords().catch((error) => {
        console.error('[telegram] housekeeping failed:', error instanceof Error ? error.name : 'unknown error')
      })
    }
    const updateKey = 'telegram:update:' + updateId
    try {
      // Reserve the update before sending a reply so parallel Telegram retries
      // cannot execute the same command twice.
      await db.appSetting.create({ data: { key: updateKey, value: new Date().toISOString() } })
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return jsonOk({ ok: true })
      throw error
    }
    try {
      const chatId = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id
      if (chatId) {
        const verdict = await hit('telegram:chat:' + chatId, 30, 60 * 1000)
        if (!verdict.ok) return jsonOk({ ok: true })
      }
      if (update.callback_query) {
        if ((update.callback_query.data || '').startsWith('menu:')) await handleMenuCallback(update.callback_query)
        else if ((update.callback_query.data || '').startsWith('intake:')) await handleTelegramIntakeCallback(update.callback_query)
        else await confirmListingEnquiry(update.callback_query)
      } else if (update.message) await handleMessage(update.message)
      return jsonOk({ ok: true })
    } catch (error) {
      await db.appSetting.deleteMany({ where: { key: updateKey } }).catch(() => undefined)
      throw error
    }
  })
}
