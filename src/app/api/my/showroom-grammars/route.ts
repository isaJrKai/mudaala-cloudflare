import { z } from 'zod'
import { route, jsonOk, parseBody, requireSeller } from '@/lib/api'
import { db } from '@/lib/db'
import { proposeMerchandisingGrammar } from '@/lib/showroom/merchandising-grammar'

const grammarIds = ['EDITORIAL', 'AISLE', 'SPECIFICATION', 'ROOM'] as const
const grammarBindingSchema = z.object({
  categoryKey: z.string().trim().min(2).max(80).transform((value) =>
    value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  ),
  grammarId: z.enum(grammarIds),
}).strict().refine((value) => value.categoryKey.length >= 2, {
  message: 'Enter a valid category name.',
  path: ['categoryKey'],
})

/**
 * Category grammar assignments are merchant-owned. Inference only proposes a
 * value; this endpoint records a binding after an explicit merchant action.
 */
export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const [bindings, listings] = await Promise.all([
      db.showroomCategoryGrammar.findMany({
        where: { userId: user.id },
        orderBy: { categoryKey: 'asc' },
        select: {
          id: true, categoryKey: true, grammarId: true, source: true,
          confirmedAt: true, createdAt: true, updatedAt: true,
        },
      }),
      db.listing.findMany({
        where: { userId: user.id, type: 'OFFER', status: 'ACTIVE' },
        orderBy: { id: 'asc' },
        take: 5000,
        select: {
          category: true, price: true,
          typedAttributes: { select: { key: true, valueType: true, numericValue: true } },
          variants: { select: { options: true } },
        },
      }),
    ])
    const grouped = new Map<string, typeof listings>()
    for (const listing of listings) {
      const categoryKey = listing.category.trim().toLowerCase()
      if (!categoryKey) continue
      grouped.set(categoryKey, [...(grouped.get(categoryKey) ?? []), listing])
    }
    const proposals = [...grouped.entries()].map(([category, products]) => {
      const prices = products.map((product) => product.price).filter((price): price is number => typeof price === 'number' && Number.isFinite(price)).sort((a, b) => a - b)
      const numericCounts = products.map((product) => product.typedAttributes.filter((attribute) => ['NUMBER', 'MEASUREMENT'].includes(attribute.valueType)).length)
      const allKeys = products.flatMap((product) => product.typedAttributes.map((attribute) => attribute.key.toLowerCase().replace(/[^a-z0-9]+/g, '-')))
      const hasPackSize = allKeys.some((key) => ['pack-size', 'packsize', 'package-size'].includes(key))
      const hasDimensions = allKeys.some((key) => ['width', 'depth', 'height', 'dimensions', 'overall-width'].includes(key))
      const hasSizeVariant = products.some((product) => product.variants.some((variant) => Boolean(variant.options && typeof variant.options === 'object' && !Array.isArray(variant.options) && Object.keys(variant.options as Record<string, unknown>).some((key) => key.toLowerCase() === 'size'))))
      const median = prices.length ? prices[Math.floor(prices.length / 2)] : null
      const proposal = proposeMerchandisingGrammar({
        skuCount: products.length,
        medianUnitPrice: median,
        priceSpread: prices.length > 1 && prices[0] > 0 ? prices[prices.length - 1] / prices[0] : null,
        numericAttributesPerProduct: numericCounts.length ? numericCounts.reduce((sum, count) => sum + count, 0) / numericCounts.length : 0,
        hasPackSize,
        hasDimensions,
        hasSizeVariant,
      })
      return {
        categoryKey: category.trim().normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        skuCount: products.length,
        grammarId: proposal.grammarId,
        confidence: proposal.confidence,
        blocked: proposal.blocked,
        reasons: proposal.reasons,
      }
    })
    return jsonOk({
      bindings: bindings.map((binding) => ({
        ...binding,
        confirmedAt: binding.confirmedAt?.toISOString() ?? null,
        createdAt: binding.createdAt.toISOString(),
        updatedAt: binding.updatedAt.toISOString(),
      })),
      proposals,
    })
  })
}

export async function POST(request: Request) {
  return route(async () => {
    const user = await requireSeller('Sign in as the shop owner to set category merchandising.')
    const data = await parseBody(request, grammarBindingSchema)
    const now = new Date()
    const result = await db.$transaction(async (tx) => {
      const previous = await tx.showroomCategoryGrammar.findUnique({
        where: { userId_categoryKey: { userId: user.id, categoryKey: data.categoryKey } },
        select: { grammarId: true },
      })
      const binding = await tx.showroomCategoryGrammar.upsert({
        where: { userId_categoryKey: { userId: user.id, categoryKey: data.categoryKey } },
        create: {
          userId: user.id,
          categoryKey: data.categoryKey,
          grammarId: data.grammarId,
          source: 'MERCHANT_CONFIRMED',
          confirmedAt: now,
          createdByUserId: user.id,
        },
        update: {
          grammarId: data.grammarId,
          source: 'MERCHANT_CONFIRMED',
          confirmedAt: now,
          createdByUserId: user.id,
        },
      })
      const changed = previous?.grammarId !== data.grammarId
      await tx.showroomGrammarAudit.create({
        data: {
          ownerId: user.id,
          actorUserId: user.id,
          categoryKey: data.categoryKey,
          previousGrammarId: previous?.grammarId ?? null,
          grammarId: data.grammarId,
          action: previous ? (changed ? 'CHANGED' : 'MERCHANT_CONFIRMED') : 'CREATED',
        },
      })
      return binding
    })
    return jsonOk({
      binding: {
        id: result.id,
        categoryKey: result.categoryKey,
        grammarId: result.grammarId,
        source: result.source,
        confirmedAt: result.confirmedAt?.toISOString() ?? null,
        updatedAt: result.updatedAt.toISOString(),
      },
    })
  })
}
