import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { db } from '@/lib/db'
import {
  acknowledgeCoordinationTaskCancellation,
  cancelCoordinationTask,
  claimCoordinationTask,
  completeCoordinationTask,
  CoordinationTaskError,
  createCoordinationTask,
  failCoordinationTask,
  recoverExpiredCoordinationTask,
} from './coordination-tasks'

test('coordination task lifecycle enforces owner scope, immutable ownership, idempotency and lease fencing', async () => {
  const suffix = randomBytes(5).toString('hex')
  const ownerA = 'coord-owner-a-' + suffix
  const ownerB = 'coord-owner-b-' + suffix
  const phoneA = '+2567' + String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')
  const phoneB = '+2567' + String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')

  await db.user.create({ data: { id: ownerA, phone: phoneA, name: 'Coordination fixture A', passwordHash: 'not-a-login-hash' } })
  await db.user.create({ data: { id: ownerB, phone: phoneB, name: 'Coordination fixture B', passwordHash: 'not-a-login-hash' } })

  try {
    const original = await createCoordinationTask({
      ownerId: ownerA,
      taskType: 'RESTOCK_ANALYSIS',
      idempotencyKey: 'restock-' + suffix,
      payload: { retailerId: ownerA, filters: { category: 'FOOD', region: 'KAMPALA' } },
      maxAttempts: 2,
    })
    const replay = await createCoordinationTask({
      ownerId: ownerA,
      taskType: 'RESTOCK_ANALYSIS',
      idempotencyKey: 'restock-' + suffix,
      payload: { filters: { region: 'KAMPALA', category: 'FOOD' }, retailerId: ownerA },
      maxAttempts: 2,
    })
    assert.equal(replay.id, original.id, 'same owner/key/payload returns the original task')

    await assert.rejects(
      createCoordinationTask({
        ownerId: ownerA,
        taskType: 'RESTOCK_ANALYSIS',
        idempotencyKey: 'restock-' + suffix,
        payload: { retailerId: ownerA, filters: { category: 'FOOD', region: 'KAMPALA' } },
        maxAttempts: 3,
      }),
      (error: unknown) => error instanceof CoordinationTaskError && error.code === 'IDEMPOTENCY_CONFLICT',
    )

    await assert.rejects(
      createCoordinationTask({
        ownerId: ownerA,
        taskType: 'RESTOCK_ANALYSIS',
        idempotencyKey: 'credential-' + suffix,
        payload: { accessToken: 'must-not-be-stored' },
      }),
      (error: unknown) => error instanceof CoordinationTaskError && error.code === 'INVALID_INPUT',
    )

    await assert.rejects(
      createCoordinationTask({
        ownerId: ownerA,
        taskType: 'RESTOCK_ANALYSIS',
        idempotencyKey: 'restock-' + suffix,
        payload: { retailerId: ownerA, filters: { category: 'OTHER' } },
        maxAttempts: 2,
      }),
      (error: unknown) => error instanceof CoordinationTaskError && error.code === 'IDEMPOTENCY_CONFLICT',
    )

    const otherTenantTask = await createCoordinationTask({
      ownerId: ownerB,
      taskType: 'RESTOCK_ANALYSIS',
      idempotencyKey: 'restock-' + suffix,
      payload: { retailerId: ownerB },
    })
    assert.notEqual(otherTenantTask.id, original.id, 'idempotency keys are scoped to the owner')
    const otherTenantLease = await claimCoordinationTask({ ownerId: ownerB, taskId: otherTenantTask.id })
    assert.ok(otherTenantLease)

    const hiddenFromOwnerA = await db.$transaction(async (tx) => {
      await tx.$queryRawUnsafe<Array<{ set_config: string }>>(
        "SELECT set_config('app.mudaala_owner_id', $1, true)", ownerA,
      )
      const [task, attemptCount, eventCount] = await Promise.all([
        tx.coordinationTask.findFirst({ where: { id: otherTenantTask.id } }),
        tx.coordinationTaskAttempt.count({ where: { taskId: otherTenantTask.id } }),
        tx.coordinationTaskEvent.count({ where: { taskId: otherTenantTask.id } }),
      ])
      return { task, attemptCount, eventCount }
    })
    assert.deepEqual(hiddenFromOwnerA, { task: null, attemptCount: 0, eventCount: 0 }, 'RLS hides another owner task, attempts and events even when IDs are known')

    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$queryRawUnsafe<Array<{ set_config: string }>>(
          "SELECT set_config('app.mudaala_owner_id', $1, true)", ownerA,
        )
        await tx.coordinationTask.update({
          where: { id: original.id },
          data: { ownerId: ownerB },
        })
      }),
      /ownership and request identity are immutable/,
    )

    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$queryRawUnsafe<Array<{ set_config: string }>>(
          "SELECT set_config('app.mudaala_owner_id', $1, true)", ownerA,
        )
        await tx.coordinationTask.update({
          where: { id: original.id },
          data: { submittedByUserId: ownerB },
        })
      }),
      /ownership and request identity are immutable/,
    )

    const claimResults = await Promise.all([
      claimCoordinationTask({ ownerId: ownerA, taskId: original.id }),
      claimCoordinationTask({ ownerId: ownerA, taskId: original.id }),
    ])
    const claimed = claimResults.filter((value) => value !== null)
    assert.equal(claimed.length, 1, 'only one concurrent worker wins the claim')
    const lease = claimed[0]!
    assert.equal(lease.task.status, 'RUNNING')
    assert.equal(lease.task.attemptCount, 1)

    await assert.rejects(
      completeCoordinationTask({
        ownerId: ownerB, taskId: original.id, leaseToken: lease.leaseToken, result: { shouldNot: 'work' },
      }),
      (error: unknown) => error instanceof CoordinationTaskError && error.code === 'LEASE_CONFLICT',
    )

    const retried = await failCoordinationTask({
      ownerId: ownerA,
      taskId: original.id,
      leaseToken: lease.leaseToken,
      kind: 'TRANSIENT',
      failureCode: 'SUPPLIER_TIMEOUT',
    })
    assert.equal(retried.status, 'QUEUED')
    assert.equal(retried.attemptCount, 1)

    const secondLease = await claimCoordinationTask({ ownerId: ownerA, taskId: original.id })
    assert.ok(secondLease)
    assert.equal(secondLease.task.failureCode, null, 'reclaim clears the prior attempt failure code')
    const failed = await failCoordinationTask({
      ownerId: ownerA,
      taskId: original.id,
      leaseToken: secondLease.leaseToken,
      kind: 'TRANSIENT',
      failureCode: 'SUPPLIER_TIMEOUT',
    })
    assert.equal(failed.status, 'FAILED', 'retry budget exhaustion is terminal')

    const cancellationTask = await createCoordinationTask({
      ownerId: ownerA,
      taskType: 'CANCELLATION_TEST',
      idempotencyKey: 'cancel-' + suffix,
      payload: {},
    })
    const cancelLease = await claimCoordinationTask({ ownerId: ownerA, taskId: cancellationTask.id })
    assert.ok(cancelLease)
    const requested = await cancelCoordinationTask({ ownerId: ownerA, taskId: cancellationTask.id })
    assert.equal(requested.status, 'CANCEL_REQUESTED')
    await assert.rejects(
      completeCoordinationTask({
        ownerId: ownerA,
        taskId: cancellationTask.id,
        leaseToken: cancelLease.leaseToken,
        result: {},
      }),
      (error: unknown) => error instanceof CoordinationTaskError && error.code === 'LEASE_CONFLICT',
    )
    const cancelled = await acknowledgeCoordinationTaskCancellation({
      ownerId: ownerA,
      taskId: cancellationTask.id,
      leaseToken: cancelLease.leaseToken,
    })
    assert.equal(cancelled.status, 'CANCELLED')

    const queuedCancellation = await createCoordinationTask({
      ownerId: ownerA,
      taskType: 'CANCEL_BEFORE_START',
      idempotencyKey: 'cancel-queued-' + suffix,
      payload: {},
    })
    const cancelledBeforeStart = await cancelCoordinationTask({ ownerId: ownerA, taskId: queuedCancellation.id })
    assert.equal(cancelledBeforeStart.status, 'CANCELLED')

    const successTask = await createCoordinationTask({
      ownerId: ownerA,
      taskType: 'SAFE_COMPLETION_TEST',
      idempotencyKey: 'success-' + suffix,
      payload: { reference: 'synthetic-only' },
    })
    const successLease = await claimCoordinationTask({ ownerId: ownerA, taskId: successTask.id })
    assert.ok(successLease)
    const succeeded = await completeCoordinationTask({
      ownerId: ownerA,
      taskId: successTask.id,
      leaseToken: successLease.leaseToken,
      result: { recommendationCount: 0 },
    })
    assert.equal(succeeded.status, 'SUCCEEDED')
    assert.ok(succeeded.resultHash)

    const expiryTask = await createCoordinationTask({
      ownerId: ownerA,
      taskType: 'LEASE_RECOVERY_TEST',
      idempotencyKey: 'expiry-' + suffix,
      payload: {},
      maxAttempts: 2,
    })
    const leaseStart = new Date('2026-12-11T12:00:00.000Z')
    const expiredLease = await claimCoordinationTask({
      ownerId: ownerA, taskId: expiryTask.id, leaseMs: 5_000, now: leaseStart,
    })
    assert.ok(expiredLease)
    const recovered = await recoverExpiredCoordinationTask({
      ownerId: ownerA,
      taskId: expiryTask.id,
      now: new Date(leaseStart.getTime() + 5_001),
    })
    assert.equal(recovered?.status, 'QUEUED', 'expired worker lease returns to the queue within the retry budget')
    await assert.rejects(
      completeCoordinationTask({
        ownerId: ownerA,
        taskId: expiryTask.id,
        leaseToken: expiredLease.leaseToken,
        result: {},
        now: new Date(leaseStart.getTime() + 5_002),
      }),
      (error: unknown) => error instanceof CoordinationTaskError && error.code === 'LEASE_CONFLICT',
    )

    const events = await db.$transaction(async (tx) => {
      await tx.$queryRawUnsafe<Array<{ set_config: string }>>(
        "SELECT set_config('app.mudaala_owner_id', $1, true)", ownerA,
      )
      return tx.coordinationTaskEvent.findMany({
        where: { taskId: original.id },
        orderBy: { version: 'asc' },
      })
    })
    assert.deepEqual(events.map((event) => event.version), [0, 1, 2, 3, 4], 'all transitions have contiguous durable versions')
    assert.deepEqual(events.map((event) => event.actorType), ['OWNER', 'WORKER', 'WORKER', 'WORKER', 'WORKER'])
    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$queryRawUnsafe<Array<{ set_config: string }>>(
          "SELECT set_config('app.mudaala_owner_id', $1, true)", ownerA,
        )
        await tx.coordinationTaskEvent.update({
          where: { id: events[0]!.id },
          data: { eventType: 'REWRITTEN' },
        })
      }),
      /cannot be updated|permission denied/,
    )

    const privileges = await db.$queryRawUnsafe<Array<{ task_delete: boolean; event_update: boolean; event_delete: boolean }>>(
      "SELECT has_table_privilege(current_user, 'public.\"CoordinationTask\"', 'DELETE') AS task_delete, " +
      "has_table_privilege(current_user, 'public.\"CoordinationTaskEvent\"', 'UPDATE') AS event_update, " +
      "has_table_privilege(current_user, 'public.\"CoordinationTaskEvent\"', 'DELETE') AS event_delete",
    )
    assert.equal(privileges[0]?.task_delete, false, 'runtime role cannot delete task rows directly')
    assert.equal(privileges[0]?.event_update, false, 'runtime role cannot update lifecycle events')
    assert.equal(privileges[0]?.event_delete, false, 'runtime role cannot delete lifecycle events directly')

    console.log('Coordination task lifecycle integration checks passed.')
  } finally {
    await db.user.deleteMany({ where: { id: { in: [ownerA, ownerB] } } })
  }
})
