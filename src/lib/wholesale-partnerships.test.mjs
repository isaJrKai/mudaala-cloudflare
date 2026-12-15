import { describe, expect, test } from 'bun:test'
import {
  missingRequiredAnswers,
  retailerApplicationDecisionSchema,
  wholesaleProgrammeSaveSchema,
} from './wholesale-partnerships.ts'

const programme = {
  title: 'Retailer partnership',
  description: 'A simple wholesale programme.',
  status: 'ACTIVE',
  openingOrderMinimum: 500000,
  reorderOrderMinimum: 200000,
  criteria: [{
    title: 'Operating shop',
    description: 'You operate a retail shop.',
    importance: 'REQUIRED',
    timing: 'APPLICATION',
    evidenceType: 'TEXT',
    sortOrder: 0,
  }],
  products: [{
    listingId: 'listing_1',
    wholesalePrice: 10000,
    minimumQuantity: 1,
    packIncrement: 6,
  }],
}

describe('wholesale partnerships', () => {
  test('accepts a published UGX programme with requirements and wholesale products', () => {
    expect(wholesaleProgrammeSaveSchema.safeParse(programme).success).toBe(true)
  })

  test('requires a product but does not force wholesalers to invent a mandatory standard', () => {
    expect(wholesaleProgrammeSaveSchema.safeParse({ ...programme, products: [] }).success).toBe(false)
    expect(wholesaleProgrammeSaveSchema.safeParse({
      ...programme,
      criteria: [{ ...programme.criteria[0], importance: 'PREFERRED' }],
    }).success).toBe(true)
    expect(wholesaleProgrammeSaveSchema.safeParse({
      ...programme,
      criteria: [{ ...programme.criteria[0], importance: 'ONGOING', timing: 'ONGOING' }],
    }).success).toBe(true)
  })

  test('defers an omitted product unit to owner-scoped API resolution', () => {
    expect(wholesaleProgrammeSaveSchema.safeParse({
      ...programme,
      products: [{ ...programme.products[0], minimumQuantity: 1.001, packIncrement: 0.125 }],
    }).success).toBe(true)
    expect(wholesaleProgrammeSaveSchema.safeParse({
      ...programme,
      products: [{ ...programme.products[0], unit: 'kg', minimumQuantity: 1.001, packIncrement: 0.125 }],
    }).success).toBe(true)
    expect(wholesaleProgrammeSaveSchema.safeParse({
      ...programme,
      products: [{ ...programme.products[0], unit: 'piece', minimumQuantity: 1.5, packIncrement: 1 }],
    }).success).toBe(false)
  })

  test('requires answers to each required application-time criterion', () => {
    const criteria = [{ id: 'required', importance: 'REQUIRED', timing: 'APPLICATION', isActive: true }]
    expect(missingRequiredAnswers(criteria, [])).toEqual(['required'])
    expect(missingRequiredAnswers(criteria, [{ criterionId: 'required', response: 'We operate in Kampala.' }])).toEqual([])
  })

  test('accepts a confirmed acknowledgement as evidence without forcing a written essay', () => {
    const criteria = [{ id: 'ack', importance: 'REQUIRED', timing: 'APPLICATION', isActive: true }]
    expect(missingRequiredAnswers(criteria, [{ criterionId: 'ack', response: 'CONFIRMED' }])).toEqual([])
    expect(missingRequiredAnswers(criteria, [{ criterionId: 'ack', response: '' }])).toEqual(['ack'])
  })

  test('only allows conditional approval with an explicit condition and a restricted product set', () => {
    expect(retailerApplicationDecisionSchema.safeParse({
      action: 'APPROVE_WITH_CONDITIONS',
      conditionText: 'Cold-storage products remain locked until reviewed.',
      allowedProductIds: ['supplier_product_1'],
    }).success).toBe(true)
    expect(retailerApplicationDecisionSchema.safeParse({
      action: 'APPROVE_WITH_CONDITIONS',
      conditionText: 'Ok',
      allowedProductIds: [],
    }).success).toBe(false)
  })

  test('does not allow unstructured decision actions', () => {
    expect(retailerApplicationDecisionSchema.safeParse({ action: 'APPROVE' }).success).toBe(true)
    expect(retailerApplicationDecisionSchema.safeParse({ action: 'IGNORE' }).success).toBe(false)
  })
})
