import { describe, expect, it } from 'bun:test'
import { validateStoredBasket } from './basket'

const shop = {
  name: 'Market Shop',
  photoUrl: null,
  phone: '+256700000000',
  whatsapp: '+256700000000',
}
const line = {
  title: 'Beans',
  price: 4500,
  currency: 'UGX',
  unit: 'kg',
  qty: 2.5,
}

describe('stored basket validation', () => {
  it('preserves valid shop and item snapshots', () => {
    const basket = validateStoredBasket({
      shops: { shop_1: shop },
      lines: { shop_1: { listing_1: line } },
      doneShops: { shop_1: true },
    })
    expect(basket.lines.shop_1?.listing_1).toEqual(line)
    expect(basket.shops.shop_1).toEqual(shop)
    expect(basket.doneShops?.shop_1).toBe(true)
  })

  it('drops malformed lines and stale done markers without losing valid lines', () => {
    const basket = validateStoredBasket({
      shops: { shop_1: shop },
      lines: {
        shop_1: {
          valid: line,
          invalidPrice: { ...line, price: -1 },
          invalidQuantity: { ...line, qty: 0 },
          invalidCurrency: { ...line, currency: 'US D' },
          invalidPrecision: { ...line, qty: 0.0001 },
        },
      },
      doneShops: { shop_1: true, missing_shop: true },
    })
    expect(Object.keys(basket.lines.shop_1 ?? {})).toEqual(['valid'])
    expect(basket.doneShops).toEqual({ shop_1: true })
  })

  it('rejects malformed top-level storage payloads', () => {
    expect(validateStoredBasket([])).toEqual({ shops: {}, lines: {} })
    expect(validateStoredBasket({ shops: {}, lines: null })).toEqual({ shops: {}, lines: {} })
  })
})
