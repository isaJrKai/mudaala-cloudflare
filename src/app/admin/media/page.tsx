import { forbidden } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser, requireAdmin } from '@/lib/admin'
import { withRequestDb } from '@/lib/db'
import { isMediaTestAdmin, mediaTestingModeEnabled } from '@/lib/merchant-media'
import AdminMediaClientPage from './admin-media-client'

export const dynamic = 'force-dynamic'

export default async function AdminMediaReviewPage() {
  const user = await withRequestDb(() => getSessionUser())
  if (!user) forbidden()
  if (mediaTestingModeEnabled()) {
    if (!isMediaTestAdmin(user.id, false)) forbidden()
  } else if (!isAdminUser(user)) {
    forbidden()
  } else {
    const authorized = await withRequestDb(() => requireAdmin().then(() => true).catch(() => false))
    if (!authorized) forbidden()
  }
  return <AdminMediaClientPage />
}
