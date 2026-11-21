import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { route, jsonOk, parseBody, requireUser, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'

type Context = { params: Promise<{ id: string }> }
const applicationSchema = z.object({
  answers: z.record(z.string().max(80), z.string().trim().max(500)).default({}),
  applicantMessage: z.string().trim().max(1200).optional().default(''),
  acceptTerms: z.boolean().optional().default(false),
})

export async function POST(request: Request, context: Context) {
  return route(async () => {
    const retailer = await requireUser('Sign in to apply to become a retailer')
    const limit = await hit('wholesale-apply:' + retailer.id, 10, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have sent several retailer applications recently. Try again later.')
    const data = await parseBody(request, applicationSchema)
    const { id } = await context.params
    const programme = await db.wholesaleProgramme.findFirst({
      where: {
        id,
        status: 'PUBLISHED',
        wholesaler: { suspendedAt: null, profile: { is: { isSeed: false, moderationStatus: 'ACTIVE' } } },
      },
      include: {
        wholesaler: { select: { id: true } },
      },
    })
    if (!programme) throw new ApiError(404, 'This retailer programme is no longer available.')
    if (programme.wholesalerId === retailer.id) throw new ApiError(409, 'You cannot apply to your own retailer programme.')
    const profile = await db.businessProfile.findUnique({
      where: { userId: retailer.id },
      select: { businessName: true, category: true, county: true, area: true, phone: true, websiteUrl: true, isSeed: true, moderationStatus: true },
    })
    if (!profile || profile.isSeed || profile.moderationStatus !== 'ACTIVE') {
      throw new ApiError(403, 'Set up an active Mudaala business profile before applying.')
    }
    const requirements = Array.isArray(programme.requirements) ? programme.requirements as Array<{ id: string; label: string; kind: string }> : []
    const missing = requirements.filter((item) => item.kind === 'REQUIRED' && !String(data.answers[item.id] ?? '').trim())
    if (missing.length) throw new ApiError(400, 'Answer all required retailer questions before submitting.', Object.fromEntries(missing.map((item) => [item.id, 'This answer is required.'])))
    if (programme.termsText?.trim() && !data.acceptTerms) throw new ApiError(400, 'Please review and accept the wholesaler’s additional terms before applying.')
    const existing = await db.wholesaleApplication.findUnique({
      where: { programmeId_retailerId: { programmeId: programme.id, retailerId: retailer.id } },
      select: { id: true, status: true },
    })
    if (existing) throw new ApiError(409, existing.status === 'PENDING' || existing.status === 'NEEDS_INFO' ? 'You already have an application with this wholesaler.' : 'You have already applied to this programme.')
    const application = await db.wholesaleApplication.create({
      data: {
        programmeId: programme.id,
        retailerId: retailer.id,
        businessNameSnapshot: profile.businessName,
        programmeTitleSnapshot: programme.title,
        requirementsSnapshot: programme.requirements as Prisma.InputJsonValue,
        acceptedTermsText: programme.termsText,
        acceptedTermsAt: programme.termsText?.trim() ? new Date() : null,
        profileSnapshot: {
          businessName: profile.businessName,
          category: profile.category,
          county: profile.county,
          area: profile.area,
          phone: profile.phone,
          websiteUrl: profile.websiteUrl,
        },
        answers: data.answers,
        applicantMessage: data.applicantMessage || null,
      },
      select: { id: true, status: true, createdAt: true },
    })
    await db.notification.create({
      data: {
        userId: programme.wholesalerId,
        type: 'WHOLESALE_RETAILER_APPLICATION',
        category: 'SOCIAL',
        priority: 'NORMAL',
        title: 'A retailer wants to join your network',
        body: profile.businessName + ' has applied to your retailer programme.',
        actionUrl: '/#/business',
        actionLabel: 'Review application',
        dedupeKey: 'wholesale-application:' + application.id,
      },
    }).catch(() => undefined)
    return jsonOk({ application, message: 'Your application has been sent to the wholesaler.' }, 201)
  })
}
