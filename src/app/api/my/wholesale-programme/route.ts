import { z } from 'zod'
import { route, jsonOk, parseBody, requireSeller, ApiError } from '@/lib/api'
import { db } from '@/lib/db'
import { hit } from '@/lib/rate-limit'

const requirementSchema = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).default(''),
  kind: z.enum(['REQUIRED', 'PREFERRED']),
})
const programmeSchema = z.object({
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().min(20).max(1500),
  status: z.enum(['DRAFT', 'PUBLISHED', 'PAUSED']),
  requirements: z.array(requirementSchema).max(20),
  benefits: z.array(z.string().trim().min(2).max(160)).max(12),
  termsText: z.string().trim().max(3000).nullable().optional(),
}).superRefine((value, ctx) => {
  const ids = value.requirements.map((item) => item.id)
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Each requirement must have a unique id', path: ['requirements'] })
  if (value.status === 'PUBLISHED' && !value.requirements.some((item) => item.kind === 'REQUIRED')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Add at least one required retailer standard before publishing.', path: ['requirements'] })
  }
})

export async function GET() {
  return route(async () => {
    const user = await requireSeller()
    const programme = await db.wholesaleProgramme.findUnique({
      where: { wholesalerId: user.id },
      include: { _count: { select: { applications: true } } },
    })
    return jsonOk({ programme })
  })
}

export async function PUT(request: Request) {
  return route(async () => {
    const user = await requireSeller()
    const limit = await hit('wholesale-programme:' + user.id, 20, 60 * 60 * 1000)
    if (!limit.ok) throw new ApiError(429, 'You have updated this programme several times. Try again later.')
    const data = await parseBody(request, programmeSchema)
    const profile = await db.businessProfile.findUnique({
      where: { userId: user.id },
      select: { isSeed: true, moderationStatus: true },
    })
    if (!profile || profile.isSeed || profile.moderationStatus !== 'ACTIVE' || user.suspendedAt) {
      throw new ApiError(403, 'An active business profile is required to manage a retailer programme.')
    }
    const programme = await db.wholesaleProgramme.upsert({
      where: { wholesalerId: user.id },
      create: {
        wholesalerId: user.id,
        title: data.title,
        description: data.description,
        status: data.status,
        requirements: data.requirements,
        benefits: data.benefits,
        termsText: data.termsText ?? null,
      },
      update: {
        title: data.title,
        description: data.description,
        status: data.status,
        requirements: data.requirements,
        benefits: data.benefits,
        termsText: data.termsText ?? null,
      },
    })
    return jsonOk({ programme })
  })
}
