import { randomBytes, createHash } from 'node:crypto'
import { ApiError, jsonOk, requireSeller, route } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'
import { chooseSmsProvider } from '@/lib/sms'
import { telegramApiUrl } from '@/lib/telegram-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ id: string }> }

function confirmationOrigin(): string {
  return process.env.NODE_ENV === 'production'
    ? 'https://mudaala.store'
    : (process.env.APP_ORIGIN || 'http://localhost:3000').replace(/\/$/, '')
}

function confirmationUrl(token: string): string {
  return confirmationOrigin() + '/sale-confirmation/' + token
}

async function issueBuyerQr(saleId: string) {
  const rawToken = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(rawToken, 'utf8').digest('hex')
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  await db.saleConfirmation.updateMany({
    where: { saleId, usedAt: null, outcome: null },
    data: { outcome: 'EXPIRED', usedAt: now, outcomeReason: 'Superseded by a newer buyer confirmation request.' },
  })
  await db.saleConfirmation.create({
    data: { saleId, tokenHash, channel: 'QR', deliveryStatus: 'READY', expiresAt },
  })
  return { url: confirmationUrl(rawToken), expiresAt: expiresAt.toISOString() }
}

async function sendTelegram(chatId: number, message: string, url: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) return false
  try {
    const response = await fetch(telegramApiUrl(token, 'sendMessage'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[{ text: 'Confirm or report a problem', url }]] },
      }),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return false
    const result = await response.json() as { ok?: boolean }
    return result.ok === true
  } catch {
    return false
  }
}

export async function POST(_request: Request, context: Context) {
  return route(async () => {
    const merchant = await requireSeller()
    const limit = await hit('sale-confirmation:request:' + merchant.id, 5, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have sent several buyer confirmation requests recently. Try again later.')

    const { id } = await context.params
    const sale = await db.sale.findFirst({
      where: { id, userId: merchant.id, status: 'COMPLETED' },
      include: {
        items: { select: { productName: true, quantity: true, unit: true, lineTotal: true } },
        enquiry: { include: { shopper: { select: { phone: true } }, listing: { select: { title: true } } } },
      },
    })
    if (!sale) throw new ApiError(404, 'Completed sale not found.')
    if (sale.buyerConfirmedAt) throw new ApiError(409, 'The buyer has already confirmed this sale.')
    if (!sale.enquiry) {
      const qr = await issueBuyerQr(sale.id)
      return jsonOk({ sent: false, ready: true, channel: 'QR', url: qr.url, expiresAt: qr.expiresAt }, 201)
    }

    const candidates: Array<{ channel: 'TELEGRAM' | 'SMS' | 'WEB'; send: (url: string, text: string) => Promise<boolean> }> = []
    if (sale.enquiry.shopperId && sale.enquiry.contactChannel === 'WEB') {
      candidates.push({
        channel: 'WEB',
        send: async (url, text) => {
          try {
            await db.notification.create({
              data: {
                userId: sale.enquiry!.shopperId!,
                type: 'SALE_BUYER_CONFIRMATION_REQUEST',
                category: 'SOCIAL',
                priority: 'NORMAL',
                title: 'Please confirm your recent purchase',
                body: text,
                actionUrl: url,
                actionLabel: 'Confirm purchase',
                dedupeKey: 'sale-confirmation-request:' + sale.id,
              },
            })
            return true
          } catch {
            return false
          }
        },
      })
    }
    if (sale.enquiry.buyerTelegramHash && process.env.TELEGRAM_BOT_TOKEN) {
      const record = await db.appSetting.findUnique({
        where: { key: 'telegram:buyer-chat:' + sale.enquiry.buyerTelegramHash },
        select: { value: true },
      })
      const chatId = record?.value ? Number(record.value) : NaN
      if (Number.isSafeInteger(chatId) && chatId > 0) {
        candidates.push({
          channel: 'TELEGRAM',
          send: (url, text) => sendTelegram(chatId, text, url),
        })
      }
    }
    if (sale.enquiry.shopper?.phone) {
      const sms = chooseSmsProvider()
      // The development console provider would expose the bearer link in logs.
      // Only real SMS providers are allowed to deliver buyer capabilities.
      if (sms.name !== 'console') {
        candidates.push({
          channel: 'SMS',
          send: async (url, text) => {
            try {
              await sms.send(sale.enquiry!.shopper!.phone, text + ' ' + url)
              return true
            } catch {
              return false
            }
          },
        })
      }
    }
    if (candidates.length === 0) {
      const qr = await issueBuyerQr(sale.id)
      return jsonOk({ sent: false, ready: true, channel: 'QR', url: qr.url, expiresAt: qr.expiresAt }, 201)
    }

    const rawToken = randomBytes(32).toString('base64url')
    const tokenHash = createHash('sha256').update(rawToken, 'utf8').digest('hex')
    const now = new Date()
    await db.saleConfirmation.updateMany({
      where: { saleId: sale.id, usedAt: null, outcome: null },
      data: { outcome: 'EXPIRED', usedAt: now, outcomeReason: 'Superseded by a newer buyer confirmation request.' },
    })
    const confirmation = await db.saleConfirmation.create({
      data: {
        saleId: sale.id,
        tokenHash,
        channel: candidates[0]!.channel,
        deliveryStatus: 'PENDING',
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      },
    })

    const link = confirmationUrl(rawToken)
    const productNames = sale.items.slice(0, 3).map((item) => item.productName).join(', ')
    const message = 'Mudaala: ' + (sale.enquiry.listing?.title || 'Your recent purchase') +
      '. The shop recorded ' + productNames + ' as a completed sale. Please confirm whether you received the goods, or report a problem. This secure link expires in 7 days.'

    let delivered = false
    let usedAttempts = 0
    let deliveredChannel: 'TELEGRAM' | 'SMS' | 'WEB' = candidates[0]!.channel
    for (const candidate of candidates) {
      deliveredChannel = candidate.channel
      await db.saleConfirmation.update({
        where: { id: confirmation.id },
        data: { channel: candidate.channel },
      })
      usedAttempts += 1
      if (await candidate.send(link, message)) {
        delivered = true
        break
      }
    }
    if (delivered) {
      await db.saleConfirmation.update({
        where: { id: confirmation.id },
        data: { deliveryStatus: 'SENT', deliveryAttempts: usedAttempts, deliveredAt: new Date() },
      })
      return jsonOk({ sent: true, channel: deliveredChannel, expiresAt: confirmation.expiresAt.toISOString() }, 201)
    }
    await db.saleConfirmation.update({
      where: { id: confirmation.id },
      data: { channel: 'QR', deliveryStatus: 'READY', deliveryAttempts: usedAttempts, deliveredAt: null },
    })
    return jsonOk({ sent: false, ready: true, channel: 'QR', url: link, expiresAt: confirmation.expiresAt.toISOString() }, 201)
  })
}
