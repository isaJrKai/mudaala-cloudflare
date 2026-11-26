export type WholesaleConversationRole = 'RETAILER' | 'WHOLESALER'

export function wholesaleConversationRole(
  userId: string,
  retailerId: string,
  wholesalerId: string,
): WholesaleConversationRole | null {
  if (userId === retailerId) return 'RETAILER'
  if (userId === wholesalerId) return 'WHOLESALER'
  return null
}

/**
 * Message history remains visible to the two original parties after a
 * relationship ends. Sending stops when an application is withdrawn/declined
 * or a resulting partnership is suspended/ended.
 */
export function canSendWholesaleConversation(
  applicationStatus: string,
  partnershipStatus: string | null,
): boolean {
  if (['DECLINED', 'WITHDRAWN'].includes(applicationStatus)) return false
  if (['SUSPENDED', 'ENDED'].includes(partnershipStatus ?? '')) return false
  return [
    'SUBMITTED',
    'UNDER_REVIEW',
    'NEEDS_INFORMATION',
    'APPROVED',
    'CONDITIONAL',
  ].includes(applicationStatus)
}
