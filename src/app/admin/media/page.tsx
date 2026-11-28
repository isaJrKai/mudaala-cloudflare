import { forbidden } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { withRequestDb } from '@/lib/db'
import { isMediaTestAdmin, mediaTestingModeEnabled } from '@/lib/merchant-media'
import AdminMediaClientPage from './admin-media-client'

export const dynamic = 'force-dynamic'

export default async function AdminMediaReviewPage() {
  const user = await withRequestDb(() => getSessionUser())
  if (!user || !isAdminUser(user)) forbidden()
  if (mediaTestingModeEnabled() && !isMediaTestAdmin(user.id, isAdminUser(user))) forbidden()
  return <AdminMediaClientPage />
}
