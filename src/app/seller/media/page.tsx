import { forbidden, notFound } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { isAdminUser } from '@/lib/admin'
import { withRequestDb } from '@/lib/db'
import { isMediaTestAdmin, mediaTestingModeEnabled, mediaPublishingEnabled } from '@/lib/merchant-media'
import SellerMediaClientPage from './seller-media-client'

export const dynamic = 'force-dynamic'

export default async function SellerMediaPage() {
  const user = await withRequestDb(() => getSessionUser())
  if (!user) forbidden()
  if (mediaTestingModeEnabled()) {
    if (!isMediaTestAdmin(user.id, isAdminUser(user))) forbidden()
  } else if (!mediaPublishingEnabled()) {
    notFound()
  }
  return <SellerMediaClientPage />
}
