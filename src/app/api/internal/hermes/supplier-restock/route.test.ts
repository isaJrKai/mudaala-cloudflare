import { expect, mock, test } from 'bun:test'
import { NextRequest } from 'next/server'

let authorised = true
let capability: { sub: string } | null = { sub: 'retailer-owner-a' }
const applicationsFind = mock(async (_args: any) => [] as any[])
const inventoryFind = mock(async (_args: unknown) => [] as any[])

mock.module('@/lib/db', () => ({
  db: {
    retailerApplication: { findMany: applicationsFind },
    businessProduct: { findMany: inventoryFind },
  },
  withRequestDb: async (handler: () => Promise<unknown>) => handler(),
}))
mock.module('@/lib/hermes-service-auth', () => ({
  isAuthorisedHermesRequest: mock(async (_request: unknown, _body: Uint8Array) => authorised),
}))
mock.module('@/lib/hermes-merchant-capability', () => ({
  verifySupplierRestockCapability: mock((_token: string) => capability),
}))

const { POST } = await import('./route')

const acceptedTerms = {
  programmeTitle: 'Kampala Retailer Supply',
  termsVersion: 'wholesale-v1',
  approvedStatus: 'ACTIVE',
  currency: 'UGX',
  reorderOrderMinimum: '200000',
  allowedProductIds: ['supplier-product-a'],
  paymentMethod: 'PREPAID',
  products: [{
    listingId: 'supplier-product-a',
    title: 'Premium Rice',
    category: 'Food',
    description: '25kg bag',
    unit: 'bag',
    wholesalePrice: '55000',
    minimumQuantity: '2',
    packIncrement: '1',
  }],
  requirements: [{
    id: 'cold-storage',
    title: 'Cold storage check',
    importance: 'REQUIRED',
    timing: 'BEFORE_FIRST_ORDER',
  }],
}

function partnership(overrides: Record<string, unknown> = {}) {
  return {
    id: 'partnership-private-id',
    status: 'ACTIVE',
    acceptedTermsAt: new Date('2026-11-20T10:00:00.000Z'),
    termsSnapshot: acceptedTerms,
    allowedProductIds: ['supplier-product-a'],
    conditionText: null,
    ...overrides,
  }
}

function application(overrides: Record<string, unknown> = {}) {
  return {
    id: 'application-private-id',
    status: 'APPROVED',
    retailerId: 'retailer-owner-a',
    answers: [{ criterionId: 'cold-storage', response: 'Available' }],
    partnership: partnership(),
    programme: {
      id: 'programme-private-id',
      title: 'Current programme title',
      currency: 'UGX',
      wholesaler: {
        id: 'supplier-private-id',
        name: 'Supplier legal name',
        suspendedAt: null,
        profile: {
          businessName: 'Kampala Grain Supply',
          county: 'Kampala',
          area: 'Nakawa',
          moderationStatus: 'ACTIVE',
          phone: '+256700000000',
          whatsapp: '+256700000000',
          email: 'private@example.invalid',
        },
      },
    },
    ...overrides,
  }
}

function decimal(value: string) {
  return { toString: () => value }
}

function inventoryProduct(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Premium Rice',
    unit: 'bag',
    currency: 'UGX',
    stockOnHand: decimal('1'),
    reorderLevel: decimal('2'),
    trackInventory: true,
    ...overrides,
  }
}

function request(body: unknown = { capability: 'v1.' + 'e'.repeat(72) }) {
  const raw = JSON.stringify(body)
  return new NextRequest('https://mudaala.store/api/internal/hermes/supplier-restock', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': String(new TextEncoder().encode(raw).length) },
    body: raw,
  })
}

function resetMocks() {
  authorised = true
  capability = { sub: 'retailer-owner-a' }
  applicationsFind.mockReset()
  inventoryFind.mockReset()
  applicationsFind.mockImplementation(async () => [application()] as any)
  inventoryFind.mockImplementation(async () => [inventoryProduct()] as any)
}

resetMocks()

test('returns only accepted supplier terms and the requesting retailer tracked inventory', async () => {
  resetMocks()
  const response = await POST(request())
  const body = await response.json()

  expect(response.status).toBe(200)
  expect(body.visibility).toBe('retailer_authorized_partnerships_and_own_inventory')
  expect(applicationsFind.mock.calls[0]?.[0].where.retailerId).toBe('retailer-owner-a')
  expect(inventoryFind.mock.calls[0]?.[0].where.userId).toBe('retailer-owner-a')
  expect(body.supplier_count).toBe(1)
  expect(body.suppliers[0].products[0]).toMatchObject({
    name: 'Premium Rice',
    wholesale_unit_price: 55000,
    minimum_order_quantity: 2,
    pack_increment: 1,
    currency: 'UGX',
  })
  expect(body.inventory.tracked_products[0]).toMatchObject({
    product: 'Premium Rice',
    stock_on_hand: 1,
    reorder_level: 2,
    stock_status: 'AT_OR_BELOW_REORDER_LEVEL',
  })
  expect(body.limitations.join(' ')).toContain('Exact restock quantities are unknown')
  expect(body.suppliers[0].supplier_availability).toBe('NOT_CONFIRMED_BY_THIS_READ')

  const serialised = JSON.stringify(body)
  for (const forbidden of [
    'retailer-owner-a',
    'partnership-private-id',
    'application-private-id',
    'supplier-private-id',
    'programme-private-id',
    'supplier-product-a',
    '+256700000000',
    'private@example.invalid',
    'phone',
    'whatsapp',
    'email',
    'costPrice',
  ]) {
    expect(serialised).not.toContain(forbidden)
  }
})

test('unauthorised Hermes service callers are rejected before database access', async () => {
  resetMocks()
  authorised = false

  const response = await POST(request())
  expect(response.status).toBe(401)
  expect(applicationsFind).not.toHaveBeenCalled()
  expect(inventoryFind).not.toHaveBeenCalled()
})

test('invalid encrypted retailer capabilities fail before database access', async () => {
  resetMocks()
  capability = null

  const response = await POST(request())
  expect(response.status).toBe(401)
  expect(applicationsFind).not.toHaveBeenCalled()
  expect(inventoryFind).not.toHaveBeenCalled()
})

test('model cannot supply or override retailer identity or select supplier records', async () => {
  resetMocks()

  const response = await POST(request({
    capability: 'v1.' + 'e'.repeat(72),
    retailer_id: 'victim-retailer',
    supplier_id: 'attacker-selected-supplier',
  }))
  expect(response.status).toBe(400)
  expect(applicationsFind).not.toHaveBeenCalled()
  expect(inventoryFind).not.toHaveBeenCalled()
})

test('excludes pending, unaccepted, paused, suspended and ended partnerships', async () => {
  resetMocks()
  applicationsFind.mockImplementation(async () => [
    application(),
    application({ id: 'pending', partnership: partnership({ status: 'PENDING_ACCEPTANCE', acceptedTermsAt: null }) }),
    application({ id: 'paused', partnership: partnership({ status: 'PAUSED' }) }),
    application({ id: 'suspended', partnership: partnership({ status: 'SUSPENDED' }) }),
    application({ id: 'ended', partnership: partnership({ status: 'ENDED' }) }),
    application({ id: 'unaccepted', partnership: partnership({ acceptedTermsAt: null }) }),
    application({ id: 'application-pending', status: 'UNDER_REVIEW' }),
    application({
      id: 'supplier-suspended',
      programme: {
        ...application().programme,
        wholesaler: { ...application().programme.wholesaler, suspendedAt: new Date() },
      },
    }),
    application({
      id: 'profile-hidden',
      programme: {
        ...application().programme,
        wholesaler: {
          ...application().programme.wholesaler,
          profile: { ...application().programme.wholesaler.profile, moderationStatus: 'HIDDEN' },
        },
      },
    }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(response.status).toBe(200)
  expect(body.supplier_count).toBe(1)
  expect(body.suppliers.map((item: { name: string }) => item.name)).toEqual(['Kampala Grain Supply'])
})

test('excludes suppliers until all required pre-order criteria are answered', async () => {
  resetMocks()
  applicationsFind.mockImplementation(async () => [
    application({ id: 'missing-answer', answers: [] }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.supplier_count).toBe(0)
  expect(body.blocked_suppliers[0].reason).toBe('pre_order_requirements_incomplete')
  expect(body.suppliers).toEqual([])
})

test('only products in the immutable accepted terms and retailer permission set are exposed', async () => {
  resetMocks()
  applicationsFind.mockImplementation(async () => [
    application({
      partnership: partnership({
        allowedProductIds: ['supplier-product-a', 'not-in-terms'],
        termsSnapshot: {
          ...acceptedTerms,
          allowedProductIds: ['supplier-product-a'],
          products: [
            ...acceptedTerms.products,
            { ...acceptedTerms.products[0], listingId: 'not-in-terms', title: 'Not accepted product' },
            { ...acceptedTerms.products[0], listingId: 'malformed', wholesalePrice: 'not-a-price' },
          ],
        },
      }),
    }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.supplier_count).toBe(1)
  expect(body.suppliers[0].products).toHaveLength(1)
  expect(body.suppliers[0].products[0].name).toBe('Premium Rice')
})

test('unknown reorder threshold is not treated as zero stock or a restock trigger', async () => {
  resetMocks()
  inventoryFind.mockImplementation(async () => [
    inventoryProduct({ stockOnHand: decimal('6'), reorderLevel: decimal('0') }),
    inventoryProduct({ name: 'Untracked', trackInventory: false }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.inventory.tracked_products[0].stock_status).toBe('NO_REORDER_THRESHOLD_SET')
  expect(body.inventory.tracked_product_count).toBe(1)
  expect(body.inventory.untracked_product_count).toBe(1)
})


test('a recorded zero balance remains a zero-stock fact even with no threshold', async () => {
  resetMocks()
  inventoryFind.mockImplementation(async () => [
    inventoryProduct({ stockOnHand: decimal('0'), reorderLevel: decimal('0') }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.inventory.tracked_products[0].stock_status).toBe('ZERO_STOCK')
})


test('tracked inventory with invalid recorded values is returned as unknown rather than dropped', async () => {
  resetMocks()
  inventoryFind.mockImplementation(async () => [
    inventoryProduct({ stockOnHand: decimal('not-a-number'), reorderLevel: decimal('2') }),
    inventoryProduct({ name: 'Missing threshold', stockOnHand: decimal('5'), reorderLevel: decimal('not-a-number') }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.inventory.tracked_product_count).toBe(2)
  expect(body.inventory.unknown_value_count).toBe(2)
  expect(body.inventory.tracked_products[0]).toMatchObject({
    stock_on_hand: null,
    reorder_level: 2,
    stock_status: 'UNKNOWN_STOCK_BALANCE',
    data_quality: 'STOCK_BALANCE_UNKNOWN',
  })
  expect(body.inventory.tracked_products[1]).toMatchObject({
    stock_on_hand: 5,
    reorder_level: null,
    stock_status: 'NO_REORDER_THRESHOLD_SET',
    data_quality: 'REORDER_THRESHOLD_UNKNOWN',
  })
})


test('does not fall back to a mutable partnership allowlist when accepted snapshot scope is missing', async () => {
  resetMocks()
  applicationsFind.mockImplementation(async () => [
    application({
      partnership: partnership({
        allowedProductIds: ['supplier-product-a'],
        termsSnapshot: {
          ...acceptedTerms,
          allowedProductIds: undefined,
          products: acceptedTerms.products,
        },
      }),
    }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.supplier_count).toBe(0)
  expect(body.blocked_suppliers[0].reason).toBe('no_products_in_accepted_terms')
})

test('blocks an accepted record when accepted snapshot status no longer matches partnership state', async () => {
  resetMocks()
  applicationsFind.mockImplementation(async () => [
    application({
      partnership: partnership({
        status: 'ACTIVE',
        termsSnapshot: { ...acceptedTerms, approvedStatus: 'CONDITIONAL' },
      }),
    }),
  ] as any)

  const response = await POST(request())
  const body = await response.json()
  expect(body.supplier_count).toBe(0)
  expect(body.blocked_suppliers[0].reason).toBe('accepted_terms_snapshot_incomplete')
})
