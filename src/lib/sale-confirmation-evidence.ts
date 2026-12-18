import { createHmac } from 'node:crypto'

export type BuyerIdentityStatus = 'IDENTITY_LINKED' | 'UNLINKED'

export function createSaleBuyerIdentityKey(input: {
  secret: string | null | undefined
  shopperId?: string | null
  buyerTelegramHash?: string | null
  responderUserId?: string | null
}): string | null {
  const identity = input.shopperId
    ? 'shopper:' + input.shopperId
    : input.buyerTelegramHash
      ? 'telegram:' + input.buyerTelegramHash
      : input.responderUserId
        ? 'shopper:' + input.responderUserId
        : null
  if (!input.secret || !identity) return null
  return createHmac('sha256', input.secret)
    .update('mudaala:sale-buyer:v1:', 'utf8')
    .update(identity, 'utf8')
    .digest('hex')
}

export function buyerIdentityStatus(buyerKey: string | null | undefined): BuyerIdentityStatus {
  return buyerKey ? 'IDENTITY_LINKED' : 'UNLINKED'
}
