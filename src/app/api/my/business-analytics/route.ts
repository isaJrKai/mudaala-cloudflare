import { route, jsonOk, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { ugandaCalendarDayOffset, ugandaCalendarStart } from '@/lib/listing-analytics'

type SalesAggregate = {
  currency: string
  sales_count: number
  revenue: string
  gross_profit: string | null
  line_count: number
  costed_line_count: number
  buyer_confirmed_sales: number
  buyer_confirmed_revenue: string
}

type ConversationSalesAggregate = {
  product_conversations: number
  converted_conversations: number
}

type RepeatBuyerAggregate = {
  identified_contacts: number
  repeat_contacts: number
  repeat_sales: number
}

export async function GET(request: Request) {
  return route(async () => {
    const user = await requireSeller()
    const url = new URL(request.url)
    const period = url.searchParams.get('period') ?? '30d'
    const days = period === '7d' ? 7 : period === '30d' ? 30 : period === '90d' ? 90 : null
    if (days === null) throw new ApiError(400, 'Choose a 7d, 30d, or 90d reporting period')
    // Revenue timestamps and daily engagement now share one inclusive Uganda
    // calendar window instead of mixing rolling 24-hour slices with local days.
    const sinceDay = ugandaCalendarDayOffset(days - 1)
    const since = ugandaCalendarStart(days - 1)

    // Aggregate in PostgreSQL so the dashboard does not load an unbounded
    // sale-item history into a Worker. Only completed, seller-recorded sales
    // count. Profit stays null unless every line has a captured unit cost.
    const sales = await db.$queryRaw<SalesAggregate[]>`
      SELECT
        s."currency" AS currency,
        COUNT(DISTINCT s."id")::int AS sales_count,
        COALESCE(SUM(i."lineTotal"), 0)::text AS revenue,
        COUNT(DISTINCT s."id") FILTER (WHERE s."buyerConfirmedAt" IS NOT NULL)::int AS buyer_confirmed_sales,
        COALESCE(SUM(CASE WHEN s."buyerConfirmedAt" IS NOT NULL THEN i."lineTotal" ELSE 0 END), 0)::text AS buyer_confirmed_revenue,
        CASE
          WHEN COUNT(*) = COUNT(i."unitCost")
          THEN ROUND(COALESCE(SUM(i."lineTotal" - (i."quantity" * i."unitCost")), 0), 2)::text
          ELSE NULL
        END AS gross_profit,
        COUNT(*)::int AS line_count,
        COUNT(i."unitCost")::int AS costed_line_count
      FROM "Sale" s
      INNER JOIN "SaleItem" i ON i."saleId" = s."id"
      WHERE s."userId" = ${user.id}
        AND s."status" = 'COMPLETED'
        AND s."soldAt" >= ${since}
      GROUP BY s."currency"
    `
    const listingStats = await db.listing.aggregate({
      where: { userId: user.id },
      _sum: { viewCount: true },
      _count: { id: true },
    })
    const [productCount, trackedProducts, engagement, topListingRows, shopEngagement, shopSearchTermRows, conversationSalesRows, repeatBuyerRows] = await Promise.all([
      db.businessProduct.count({ where: { userId: user.id, archived: false } }),
      db.businessProduct.count({ where: { userId: user.id, archived: false, trackInventory: true } }),
      db.listingDailyAnalytics.aggregate({
        where: { ownerId: user.id, day: { gte: sinceDay } },
        _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
      }),
      db.listingDailyAnalytics.groupBy({
        by: ['listingId'],
        where: { ownerId: user.id, day: { gte: sinceDay }, listingId: { not: null } },
        _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
        orderBy: { _sum: { views: 'desc' } },
        take: 5,
      }),
      db.shopDailyAnalytics.aggregate({
        where: { ownerId: user.id, day: { gte: sinceDay } },
        _sum: { views: true, callClicks: true, whatsappClicks: true, shareClicks: true },
      }),
      db.shopSearchTermDaily.groupBy({
        by: ['term'],
        where: { ownerId: user.id, day: { gte: sinceDay } },
        _sum: { searches: true, zeroResultSearches: true, contactClicks: true },
        orderBy: [{ _sum: { searches: 'desc' } }, { term: 'asc' }],
        take: 40,
      }),
      // Count product enquiry threads, not buyers or messages. A thread converts
      // once when at least one completed sale is explicitly linked to it.
      db.$queryRaw<ConversationSalesAggregate[]>`
        SELECT
          COUNT(*)::int AS product_conversations,
          COUNT(*) FILTER (
            WHERE EXISTS (
              SELECT 1 FROM "Sale" s
              WHERE s."enquiryId" = e."id"
                AND s."userId" = e."merchantId"
                AND s."status" = 'COMPLETED'
            )
          )::int AS converted_conversations
        FROM "Enquiry" e
        WHERE e."merchantId" = ${user.id}
          AND e."createdAt" >= ${since}
      `,
      // The key is an HMAC of a verified shopper account or Telegram identity.
      // Aggregate it only; never return or log the pseudonymous key itself.
      db.$queryRaw<RepeatBuyerAggregate[]>`
        WITH buyer_sales AS (
          SELECT "buyerKey", COUNT(*)::int AS sale_count
          FROM "Sale"
          WHERE "userId" = ${user.id}
            AND "status" = 'COMPLETED'
            AND "soldAt" >= ${since}
            AND "buyerConfirmedAt" IS NOT NULL
            AND "buyerKey" IS NOT NULL
          GROUP BY "buyerKey"
        )
        SELECT
          COUNT(*)::int AS identified_contacts,
          COUNT(*) FILTER (WHERE sale_count >= 2)::int AS repeat_contacts,
          COALESCE(SUM(sale_count) FILTER (WHERE sale_count >= 2), 0)::int AS repeat_sales
        FROM buyer_sales
      `,
    ])
    const topListingIds = topListingRows.map((row) => row.listingId).filter((id): id is string => Boolean(id))
    const topListingNames = topListingIds.length
      ? await db.listing.findMany({ where: { id: { in: topListingIds }, userId: user.id }, select: { id: true, title: true } })
      : []
    const titleById = new Map(topListingNames.map((listing) => [listing.id, listing.title]))
    const listingEngagement = {
      views: engagement._sum.views ?? 0,
      callClicks: engagement._sum.callClicks ?? 0,
      whatsappClicks: engagement._sum.whatsappClicks ?? 0,
      shareClicks: engagement._sum.shareClicks ?? 0,
    }
    const conversationSalesAggregate = conversationSalesRows[0] ?? {
      product_conversations: 0,
      converted_conversations: 0,
    }
    const productConversations = conversationSalesAggregate.product_conversations
    const convertedConversations = conversationSalesAggregate.converted_conversations
    const repeatBuyerAggregate = repeatBuyerRows[0] ?? {
      identified_contacts: 0,
      repeat_contacts: 0,
      repeat_sales: 0,
    }
    const identifiedBuyerContacts = repeatBuyerAggregate.identified_contacts
    const repeatBuyerContacts = repeatBuyerAggregate.repeat_contacts
    const repeatBuyerSales = repeatBuyerAggregate.repeat_sales
    const topListings = topListingRows.flatMap((row) => {
      if (!row.listingId) return []
      const title = titleById.get(row.listingId)
      if (!title) return []
      return [{
        listingId: row.listingId,
        title,
        views: row._sum.views ?? 0,
        callClicks: row._sum.callClicks ?? 0,
        whatsappClicks: row._sum.whatsappClicks ?? 0,
        shareClicks: row._sum.shareClicks ?? 0,
      }]
    })

    return jsonOk({
      period,
      since: since.toISOString(),
      sales: sales.map((row) => ({
        currency: row.currency,
        completedSales: row.sales_count,
        recordedRevenue: Number(row.revenue),
        buyerConfirmedSales: row.buyer_confirmed_sales,
        buyerConfirmedRevenue: Number(row.buyer_confirmed_revenue),
        estimatedGrossProfit: row.gross_profit === null ? null : Number(row.gross_profit),
        saleLines: row.line_count,
        linesWithKnownCost: row.costed_line_count,
        costCoverage: row.line_count === 0 ? null : Number((row.costed_line_count / row.line_count).toFixed(4)),
      })),
      listingViews: listingStats._sum.viewCount ?? 0,
      listingCount: listingStats._count.id,
      engagement: {
        ...listingEngagement,
        contactClicks: listingEngagement.callClicks + listingEngagement.whatsappClicks,
        topListings,
        definitions: {
          views: 'Recorded public active listing-detail page loads in the selected Uganda-calendar period; not unique people reached or ad impressions.',
          callClicks: 'Taps on a listing Call link; not proof a call connected.',
          whatsappClicks: 'Taps on a listing WhatsApp link; not proof a message was sent.',
          shareClicks: 'Taps on a listing share/copy action; not proof the link was delivered or opened.',
          contactClicks: 'Call and WhatsApp button taps combined, not confirmed inquiries or sales.',
        },
      },
      shopEngagement: {
        views: shopEngagement._sum.views ?? 0,
        callClicks: shopEngagement._sum.callClicks ?? 0,
        whatsappClicks: shopEngagement._sum.whatsappClicks ?? 0,
        shareClicks: shopEngagement._sum.shareClicks ?? 0,
        contactClicks: (shopEngagement._sum.callClicks ?? 0) + (shopEngagement._sum.whatsappClicks ?? 0),
      },
      conversationSales: {
        productConversations,
        convertedConversations,
        conversionRate: productConversations === 0
          ? null
          : Math.round((convertedConversations / productConversations) * 100),
      },
      repeatBuyers: {
        identifiedContacts: identifiedBuyerContacts,
        repeatContacts: repeatBuyerContacts,
        repeatSales: repeatBuyerSales,
        repeatContactRate: identifiedBuyerContacts === 0
          ? null
          : Math.round((repeatBuyerContacts / identifiedBuyerContacts) * 100),
      },
      shopSearch: {
        // Suppress one-off words; sellers see repeated demand, not a buyer's isolated intent.
        terms: shopSearchTermRows
          .filter((row) => (row._sum.searches ?? 0) >= 2)
          .slice(0, 20)
          .map((row) => ({
            term: row.term,
            searches: row._sum.searches ?? 0,
            zeroResultSearches: row._sum.zeroResultSearches ?? 0,
            contactClicks: row._sum.contactClicks ?? 0,
          })),
      },
      activeBusinessProducts: productCount,
      inventoryTrackedProducts: trackedProducts,
      definitions: {
        recordedRevenue: 'Sum of seller-recorded completed sales in the selected period; not payment-processor verified.',
        buyerConfirmedRevenue: 'Sum of sales whose buyer used a one-time Mudaala confirmation link to confirm receipt. This is buyer-reported trade evidence, not payment verification.',
        estimatedGrossProfit: 'Revenue less recorded item costs only. Null if any item cost is unknown; excludes operating expenses.',
        listingViews: 'Recorded listing view count, not unique people reached or ad impressions.',
      },
    })
  })
}
