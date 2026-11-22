import { NextRequest, NextResponse } from 'next/server'
import { db, withRequestDb } from '@/lib/db'
import { isAuthorisedHermesRead } from '@/lib/hermes-service-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(request: NextRequest) {
  if (!await isAuthorisedHermesRead(request)) {
    return NextResponse.json({ ok: false, error: 'unauthorised_service_identity' }, { status: 401 })
  }

  return withRequestDb(async () => {
    try {
      await db.$queryRaw`SELECT 1`
      return NextResponse.json({
        ok: true,
        application: 'up',
        database: 'up',
        checkedAt: new Date().toISOString(),
      }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
    } catch {
      return NextResponse.json({
        ok: false,
        application: 'up',
        database: 'down',
        checkedAt: new Date().toISOString(),
      }, { status: 503, headers: { 'Cache-Control': 'private, no-store, max-age=0' } })
    }
  })
}
