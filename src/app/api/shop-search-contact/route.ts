import { NextResponse } from 'next/server'
import { ApiError, route } from '@/lib/api'
import { db } from '@/lib/db'
import { getClientIp } from '@/lib/client-ip'
import { normalizeShopCode } from '@/lib/format'
import { normalizeShopSearchQuery } from '@/lib/shop-search-terms'
import { publicShopOwnerWhere } from '@/lib/shop-visibility'
import { ugandaCalendarDay } from '@/lib/listing-analytics'
import { hit } from '@/lib/rate-limit'

/**
 * Buyer explicitly chooses to contact this shop about an unlisted product.
 * The redirect keeps the merchant's contact number out of page markup; only
 * the chosen WhatsApp or phone action receives it. Counts are taps, not sent
 * messages or unique customers.
 */
export async function GET(request: Request) {
  return route(async () => {
    const verdict = await hit('shop-search-contact:ip:' + getClientIp(request), 30, 15 * 60_000)
    if (!verdict.ok) throw new ApiError(429, 'Please wait before contacting this shop again.')

    const url = new URL(request.url)
    const shopCode = normalizeShopCode(url.searchParams.get('shopCode') ?? '')
    const query = normalizeShopSearchQuery(url.searchParams.get('query') ?? '')
    if (!shopCode || !query) throw new ApiError(400, 'This shop contact link is not valid.')

    const shop = await db.businessProfile.findUnique({
      where: { shopCode, user: { is: publicShopOwnerWhere } },
      select: { userId: true, whatsapp: true, phone: true },
    })
    if (!shop) throw new ApiError(404, 'This shop is not available.')

    const day = ugandaCalendarDay()
    await db.shopSearchTermDaily.upsert({
      where: { ownerId_day_term: { ownerId: shop.userId, day, term: query } },
      create: { ownerId: shop.userId, day, term: query, searches: 0, contactClicks: 1 },
      update: { contactClicks: { increment: 1 } },
    })

    const contactNumber = shop.whatsapp || shop.phone
    const number = contactNumber.replace(/\D/g, '')
    if (number.length < 7 || number.length > 15) throw new ApiError(409, 'This shop has no usable contact number.')

    const message = 'Hi, I was looking for ' + query + ' in your Mudaala shop. Do you have it or something similar?'
    const destination = shop.whatsapp
      ? new URL('https://wa.me/' + number)
      : new URL('tel:+' + number)
    if (shop.whatsapp) destination.searchParams.set('text', message)

    const response = NextResponse.redirect(destination, 302)
    response.headers.set('Cache-Control', 'no-store')
    return response
  })
}
