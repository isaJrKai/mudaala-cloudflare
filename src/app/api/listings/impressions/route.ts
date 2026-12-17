import { route, jsonOk, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { getClientIp } from '@/lib/client-ip'
import { hit } from '@/lib/rate-limit'
import { activePublicOfferWhere } from '@/lib/listing-visibility'
import { publicListingOwnerWhere } from '@/lib/shop-visibility'
import { recordListingExposure, type ListingExposureKind, type ListingExposureSurface } from '@/lib/listing-analytics'
import { recordDiscoveryDecisionExposures } from '@/lib/discovery-decision'

const MAX_EVENTS_PER_BEACON = 24
const MAX_BEACONS_PER_IP_PER_HOUR = 180
const WINDOW_MS = 60 * 60 * 1000
const SURFACES = new Set<ListingExposureSurface>(['browse', 'home', 'related', 'shop', 'daily-drop'])
const MAX_BODY_BYTES = 16 * 1024

async function readBoundedJson(request: Request): Promise<unknown> {
  const declaredLength = Number(request.headers.get('content-length') || 0)
  if (declaredLength > MAX_BODY_BYTES) throw new ApiError(413, 'Impression batch is too large')
  if (!request.body) throw new ApiError(400, 'Send a valid impression batch')

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  while (true) {
    const result = await reader.read()
    if (result.done) break
    totalBytes += result.value.byteLength
    if (totalBytes > MAX_BODY_BYTES) {
      await reader.cancel()
      throw new ApiError(413, 'Impression batch is too large')
    }
    chunks.push(result.value)
  }

  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new ApiError(400, 'Send a valid impression batch')
  }
}

type ExposureEvent = {
  listingId: string
  surface: ListingExposureSurface
  posBucket: number
  kind: ListingExposureKind
  decisionId?: string
}

/**
 * The browser batches cards after >=50% visibility for >=1 second.
 * Revalidate every listing against the public catalogue; never persist a
 * viewer, device, session or IP identifier.
 */
export async function POST(request: Request) {
  return route(async () => {
    const contentType = request.headers.get('content-type') || ''
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new ApiError(415, 'Impression batches must use application/json')
    }
    const body = await readBoundedJson(request) as { events?: unknown } | null
    if (!body || !Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_EVENTS_PER_BEACON) {
      throw new ApiError(400, 'Send a valid, bounded impression batch')
    }

    const parsedEvents = body.events.filter((value): value is ExposureEvent => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false
      const item = value as Record<string, unknown>
      return typeof item.listingId === 'string' && item.listingId.length >= 8 && item.listingId.length <= 32
        && typeof item.surface === 'string' && SURFACES.has(item.surface as ListingExposureSurface)
        && Number.isInteger(item.posBucket) && (item.posBucket as number) >= 0 && (item.posBucket as number) <= 3
        && (item.kind === 'IMPRESSION' || item.kind === 'OPEN')
        && (item.decisionId === undefined || (typeof item.decisionId === 'string' && /^[a-z0-9]{20,32}$/i.test(item.decisionId)))
    })
    const uniqueEvents = [...new Map(parsedEvents.map((event) => [
      `${event.decisionId ?? 'legacy'}:${event.listingId}:${event.surface}:${event.posBucket}:${event.kind}`,
      event,
    ])).values()]
    if (uniqueEvents.length === 0) return jsonOk({ recorded: 0 })

    const viewer = await getSessionUser()
    if (viewer && isAdminUser(viewer)) return jsonOk({ recorded: 0 })

    const verdict = await hit(
      'public-impression:ip:' + getClientIp(request),
      MAX_BEACONS_PER_IP_PER_HOUR,
      WINDOW_MS,
    )
    if (!verdict.ok) throw new ApiError(429, 'Feed activity is arriving too quickly. Please try again later.')

    const ids = [...new Set(uniqueEvents.map((event) => event.listingId))]
    const listings = await db.listing.findMany({
      where: {
        AND: [
          activePublicOfferWhere(new Date()),
          { id: { in: ids } },
          { user: { is: publicListingOwnerWhere } },
        ],
      },
      select: { id: true, userId: true },
    })
    const allowed = new Set(listings
      .filter((listing) => !viewer || listing.userId !== viewer.id)
      .map((listing) => listing.id))
    const accepted = uniqueEvents.filter((event) => allowed.has(event.listingId))
    await Promise.all(accepted.map((event) => recordListingExposure(event)))
    const decisionEvents = accepted.filter((event) => event.decisionId && event.surface === 'browse')
    if (decisionEvents.length > 0) {
      try {
        const decisionIds = [...new Set(decisionEvents.map((event) => event.decisionId!))]
        const decisions = await db.discoveryDecision.findMany({
          where: { id: { in: decisionIds }, surface: 'BROWSE' },
          select: { id: true, selectedListingIds: true },
        })
        const selectedByDecision = new Map(decisions.map((decision) => [
          decision.id,
          new Set(Array.isArray(decision.selectedListingIds)
            ? decision.selectedListingIds.filter((value): value is string => typeof value === 'string')
            : []),
        ]))
        const linked = decisionEvents.filter((event) =>
          selectedByDecision.get(event.decisionId!)?.has(event.listingId),
        )
        await recordDiscoveryDecisionExposures(linked.map((event) => ({
          decisionId: event.decisionId!,
          listingId: event.listingId,
          surface: event.surface,
          posBucket: event.posBucket,
          kind: event.kind,
        })))
      } catch {
        // Decision linking is optional: preserve the aggregate exposure path.
        console.error('[discovery-decision] exposure verification unavailable')
      }
    }
    return jsonOk({ recorded: accepted.length })
  })
}
