import assert from 'node:assert/strict'
import { randomInt, randomBytes, randomUUID } from 'node:crypto'
import { db, withRequestDb } from '../src/lib/db'
import {
  SUPPLIER_RESTOCK_REVIEW_TASK,
  createSupplierRestockReviewTask,
  processNextSupplierRestockReviewTask,
} from '../src/lib/workflows/supplier-restock-review'
import { getTask } from '../src/lib/task-lifecycle'
import { assertDisposableDatabase } from './lib/assert-disposable-database'

assertDisposableDatabase()

const runPrefix = `restock_test_${randomBytes(6).toString('hex')}_`

function id(label: string): string {
  return `${runPrefix}${label}_${randomUUID()}`
}

function phone(): string {
  return `+2567${randomInt(0, 100_000_000).toString().padStart(8, '0')}`
}

async function createUser(label: string): Promise<string> {
  const userId = id(label)
  const userPhone = phone()
  await db.user.create({
    data: {
      id: userId,
      phone: userPhone,
      name: `Supplier restock test ${label}`,
      passwordHash: 'test-only-not-a-login-secret',
    },
  })
  await db.businessProfile.create({
    data: {
      userId,
      businessName: `Supplier restock test ${label} business`,
      phone: userPhone,
      whatsapp: userPhone,
    },
  })
  return userId
}

async function main(): Promise<void> {
  await withRequestDb(async () => {
    // Unique prefixes let concurrent invocations clean up only their own data.
    await db.user.deleteMany({ where: { id: { startsWith: runPrefix } } })
    const retailerId = await createUser('retailer')
    const supplierId = await createUser('supplier')

    const [lowStockProduct, adequateStockProduct, unitMismatchProduct] = await Promise.all([
      db.businessProduct.create({
        data: {
          userId: retailerId,
          name: 'Restock test cooking oil',
          unit: 'bottle',
          currency: 'UGX',
          sellingPrice: '10000.00',
          stockOnHand: '2.000',
          reorderLevel: '5.000',
          trackInventory: true,
        },
      }),
      db.businessProduct.create({
        data: {
          userId: retailerId,
          name: 'Restock test rice',
          unit: 'kg',
          currency: 'UGX',
          sellingPrice: '6000.00',
          stockOnHand: '8.000',
          reorderLevel: '5.000',
          trackInventory: true,
        },
      }),
      db.businessProduct.create({
        data: {
          userId: retailerId,
          name: 'Restock test oil cartons',
          unit: 'carton',
          currency: 'UGX',
          sellingPrice: '120000.00',
          stockOnHand: '1.000',
          reorderLevel: '2.000',
          trackInventory: true,
        },
      }),
    ])

    const programme = await db.wholesaleProgramme.create({
      data: {
        wholesalerId: supplierId,
        title: 'Restock test accepted supplier programme',
        description: 'Disposable integration-test supplier terms.',
        status: 'ACTIVE',
        currency: 'UGX',
      },
    })
    const [oilItem, riceItem] = await Promise.all([
      db.supplierCatalogueItem.create({
        data: {
          supplierId,
          title: 'Cooking oil bottle',
          category: 'food',
          unit: 'bottle',
          availabilityStatus: 'AVAILABLE_ON_ORDER',
          isActive: true,
        },
      }),
      db.supplierCatalogueItem.create({
        data: {
          supplierId,
          title: 'Rice bag',
          category: 'food',
          unit: 'kg',
          availabilityStatus: 'IN_STOCK',
          isActive: true,
        },
      }),
    ])
    await db.wholesaleProgrammeProduct.createMany({
      data: [
        {
          programmeId: programme.id,
          supplierCatalogueItemId: oilItem.id,
          wholesalePrice: '7000.00',
          minimumQuantity: '12.000',
          packIncrement: '6.000',
        },
        {
          programmeId: programme.id,
          supplierCatalogueItemId: riceItem.id,
          wholesalePrice: '4500.00',
          minimumQuantity: '5.000',
          packIncrement: '1.000',
        },
      ],
    })

    const application = await db.retailerApplication.create({
      data: {
        programmeId: programme.id,
        retailerId,
        status: 'APPROVED',
        businessNameSnapshot: 'Restock test retailer',
        businessPhoneSnapshot: phone(),
        answers: [],
      },
    })
    const termsSnapshot = {
      programmeTitle: programme.title,
      termsVersion: 'wholesale-v1.0-test',
      currency: 'UGX',
      openingOrderMinimum: '300000.00',
      reorderOrderMinimum: '150000.00',
      paymentMethod: 'PREPAID',
      conditionText: 'Confirm the supply unit before placing an order.',
      allowedProductIds: [oilItem.id, riceItem.id],
      products: [
        {
          listingId: oilItem.id,
          title: 'Cooking oil bottle',
          category: 'food',
          photos: '[]',
          listedPrice: null,
          unit: 'bottle',
          wholesalePrice: '7000.00',
          minimumQuantity: '12.000',
          packIncrement: '6.000',
        },
        {
          listingId: riceItem.id,
          title: 'Rice bag',
          category: 'food',
          photos: '[]',
          listedPrice: null,
          unit: 'kg',
          wholesalePrice: '4500.00',
          minimumQuantity: '5.000',
          packIncrement: '1.000',
        },
      ],
      requirements: [],
    }
    const partnership = await db.wholesalePartnership.create({
      data: {
        programmeId: programme.id,
        retailerId,
        applicationId: application.id,
        status: 'ACTIVE',
        allowedProductIds: [oilItem.id, riceItem.id],
        paymentMethod: 'PREPAID',
        openingOrderMinimum: '300000.00',
        reorderOrderMinimum: '150000.00',
        conditionText: 'Confirm the supply unit before placing an order.',
        acceptedTermsAt: new Date(),
        termsSnapshot,
      },
    })
    // A later supplier price edit must not rewrite the retailer's accepted terms.
    await db.wholesaleProgrammeProduct.updateMany({
      where: { programmeId: programme.id, supplierCatalogueItemId: oilItem.id },
      data: { wholesalePrice: '9000.00' },
    })

    const input = {
      matches: [
        {
          businessProductId: lowStockProduct.id,
          partnershipId: partnership.id,
          supplierProductId: oilItem.id,
        },
        {
          businessProductId: adequateStockProduct.id,
          partnershipId: partnership.id,
          supplierProductId: riceItem.id,
        },
        {
          businessProductId: unitMismatchProduct.id,
          partnershipId: partnership.id,
          supplierProductId: oilItem.id,
        },
      ],
    }
    const created = await createSupplierRestockReviewTask(retailerId, id('idempotency'), input)
    assert.equal(created.created, true)
    assert.equal(created.task.taskType, SUPPLIER_RESTOCK_REVIEW_TASK)
    const replay = await createSupplierRestockReviewTask(retailerId, created.task.idempotencyKey, input)
    assert.equal(replay.created, false)
    assert.equal(replay.task.id, created.task.id)

    const stockMovementCountBefore = await db.stockMovement.count({ where: { userId: retailerId } })
    const processed = await processNextSupplierRestockReviewTask('ci-supplier-restock-review')
    assert.ok(processed)
    assert.equal(processed.taskId, created.task.id)
    assert.equal(processed.status, 'succeeded')
    const result = processed.result!
    const recommendations = result.recommendations as Array<Record<string, unknown>>
    assert.equal(recommendations.length, 3)

    assert.equal(recommendations[0]?.status, 'RESTOCK_RECOMMENDED')
    assert.equal(recommendations[0]?.suggestedQuantity, '12.000')
    assert.equal(recommendations[0]?.acceptedUnitPrice, '7000.00', 'a later programme price edit cannot overwrite the accepted price snapshot')
    assert.equal(recommendations[0]?.acceptedTermsVersion, 'wholesale-v1.0-test')
    assert.ok(typeof recommendations[0]?.acceptedTermsAt === 'string')
    assert.equal(recommendations[0]?.estimatedTotal, '84000.00')

    assert.equal(recommendations[1]?.status, 'STOCK_ADEQUATE')
    assert.equal(recommendations[1]?.suggestedQuantity, null)
    assert.equal(recommendations[1]?.estimatedTotal, null)

    assert.equal(recommendations[0]?.openingOrderMinimum, '300000.00')
    assert.equal(recommendations[0]?.reorderOrderMinimum, '150000.00')
    assert.equal(recommendations[0]?.paymentMethod, 'PREPAID')
    assert.equal(recommendations[0]?.conditionText, 'Confirm the supply unit before placing an order.')
    assert.equal(typeof result.orderScopeNote, 'string')

    assert.equal(recommendations[2]?.status, 'UNIT_MISMATCH')
    assert.equal(recommendations[2]?.suggestedQuantity, null, 'different inventory and supplier units must not be compared')

    const completed = await getTask(retailerId, created.task.id)
    assert.equal(completed?.status, 'succeeded')
    assert.deepEqual(completed?.result, result)

    const stockAfter = await db.businessProduct.findUniqueOrThrow({
      where: { id: lowStockProduct.id },
      select: { stockOnHand: true },
    })
    assert.equal(stockAfter.stockOnHand.toString(), '2')
    assert.equal(await db.stockMovement.count({ where: { userId: retailerId } }), stockMovementCountBefore)

    // A task submitted under another owner cannot use the retailer's product
    // or accepted partnership, even if it knows both opaque IDs.
    const crossOwnerTask = await createSupplierRestockReviewTask(supplierId, id('cross_owner'), input)
    const crossOwnerProcessed = await processNextSupplierRestockReviewTask('ci-supplier-restock-review')
    assert.ok(crossOwnerProcessed)
    assert.equal(crossOwnerProcessed.taskId, crossOwnerTask.task.id)
    assert.equal(crossOwnerProcessed.status, 'failed')
    assert.equal(crossOwnerProcessed.failureCode, 'supplier_restock_scope_denied')
    assert.equal((await getTask(supplierId, crossOwnerTask.task.id))?.status, 'failed')

    // A conditional partnership is not treated as order-ready when its
    // free-text condition has no authoritative completion evidence.
    const conditionalSupplierId = await createUser('conditional_supplier')
    const conditionalProgramme = await db.wholesaleProgramme.create({
      data: {
        wholesalerId: conditionalSupplierId,
        title: 'Conditional restock test programme',
        status: 'ACTIVE',
        currency: 'UGX',
      },
    })
    const conditionalItem = await db.supplierCatalogueItem.create({
      data: {
        supplierId: conditionalSupplierId,
        title: 'Conditional cooking oil bottle',
        category: 'food',
        unit: 'bottle',
        availabilityStatus: 'AVAILABLE_ON_ORDER',
        isActive: true,
      },
    })
    await db.wholesaleProgrammeProduct.create({
      data: {
        programmeId: conditionalProgramme.id,
        supplierCatalogueItemId: conditionalItem.id,
        wholesalePrice: '7000.00',
        minimumQuantity: '12.000',
        packIncrement: '6.000',
      },
    })
    const conditionalApplication = await db.retailerApplication.create({
      data: {
        programmeId: conditionalProgramme.id,
        retailerId,
        status: 'CONDITIONAL',
        businessNameSnapshot: 'Restock test retailer',
        businessPhoneSnapshot: phone(),
        answers: [],
      },
    })
    const conditionalPartnership = await db.wholesalePartnership.create({
      data: {
        programmeId: conditionalProgramme.id,
        retailerId,
        applicationId: conditionalApplication.id,
        status: 'CONDITIONAL',
        allowedProductIds: [conditionalItem.id],
        paymentMethod: 'PREPAID',
        conditionText: 'Confirm the supplier delivery day before first order.',
        acceptedTermsAt: new Date(),
        termsSnapshot: {
          termsVersion: 'wholesale-v1-conditional-test',
          currency: 'UGX',
          paymentMethod: 'PREPAID',
          conditionText: 'Confirm the supplier delivery day before first order.',
          allowedProductIds: [conditionalItem.id],
          products: [{
            listingId: conditionalItem.id,
            title: conditionalItem.title,
            category: 'food',
            photos: '[]',
            listedPrice: null,
            unit: 'bottle',
            wholesalePrice: '7000.00',
            minimumQuantity: '12.000',
            packIncrement: '6.000',
          }],
          requirements: [],
        },
      },
    })
    const conditionalTask = await createSupplierRestockReviewTask(retailerId, id('conditional_terms'), {
      matches: [{
        businessProductId: lowStockProduct.id,
        partnershipId: conditionalPartnership.id,
        supplierProductId: conditionalItem.id,
      }],
    })
    const conditionalProcessed = await processNextSupplierRestockReviewTask('ci-supplier-restock-review')
    assert.ok(conditionalProcessed)
    assert.equal(conditionalProcessed.taskId, conditionalTask.task.id)
    assert.equal(conditionalProcessed.status, 'succeeded')
    const conditionalResult = conditionalProcessed.result!.recommendations as Array<Record<string, unknown>>
    assert.equal(conditionalResult[0]?.status, 'PARTNERSHIP_CONDITION_UNVERIFIED')
    assert.equal(conditionalResult[0]?.suggestedQuantity, null)

    console.log('Read-only supplier restock review workflow checks passed.')
  }, { disconnectTimeoutMs: 5_000 })
}

main().then(() => {
  // This disposable integration test can leave a PrismaPg handle alive after
  // the request-scoped database client has completed its work.
  // Exit explicitly so the next isolated CI test can start.
  process.exit(0)
}).catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
