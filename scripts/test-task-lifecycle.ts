import assert from 'node:assert/strict'
import { createHash, randomInt, randomBytes } from 'node:crypto'
import { db, withRequestDb } from '../src/lib/db'
import {
  claimNextTask,
  createTask,
  getTask,
  getTaskEvents,
  recoverExpiredTasks,
  requestTaskCancellation,
  renewTaskLease,
  settleTask,
  TaskIdempotencyConflictError,
} from '../src/lib/task-lifecycle'
import { assertDisposableDatabase } from './lib/assert-disposable-database'

assertDisposableDatabase()

const runPrefix = `task_test_${randomBytes(6).toString('hex')}_`

function fixtureId(label: string): string {
  return `${runPrefix}${label}_${randomBytes(6).toString('hex')}`
}

function fixtureTaskType(label: string): string {
  return `${runPrefix}${label}`
}

function fixturePhone(): string {
  return `+2567${randomInt(0, 100_000_000).toString().padStart(8, '0')}`
}

async function createOwner(label: string): Promise<string> {
  const id = fixtureId(label)
  await db.user.create({
    data: {
      id,
      phone: fixturePhone(),
      name: `Task lifecycle fixture ${label}`,
      passwordHash: 'not-a-real-password-hash',
    },
  })
  return id
}

async function claimWithShortLease(ownerUserId: string, taskId: string, workerRef: string): Promise<string> {
  const leaseToken = randomBytes(32).toString('hex')
  const leaseTokenHash = createHash('sha256').update(leaseToken).digest('hex')
  const now = new Date()
  const leaseExpiresAt = new Date(now.getTime() + 2_000)

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
    await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', '', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${now.toISOString()}, true)`
    const changed = await tx.workflowTask.updateMany({
      where: { id: taskId, ownerUserId, status: 'queued', version: 0, availableAt: { lte: now } },
      data: {
        status: 'running',
        version: { increment: 1 },
        attemptCount: { increment: 1 },
        leaseTokenHash,
        leaseExpiresAt,
      },
    })
    assert.equal(changed.count, 1)
    await tx.workflowTaskEvent.create({
      data: {
        taskId,
        ownerUserId,
        version: 1,
        eventType: 'task_claimed',
        fromStatus: 'queued',
        toStatus: 'running',
        actorType: 'worker',
        actorRef: workerRef,
      },
    })
  })
  return leaseToken
}

async function withDueTaskInsert<T>(taskType: string, callback: () => Promise<T>): Promise<T> {
  if (!/^[a-z][a-z0-9_]{0,99}$/.test(taskType)) throw new TypeError('Invalid due-task fixture type')
  const suffix = runPrefix.slice('task_test_'.length, -1)
  const functionName = 'task_test_' + suffix + '_due_fn'
  const triggerName = 'AAA_task_test_' + suffix + '_due'
  await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS "' + triggerName + '" ON public."WorkflowTask"')
  await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS public."' + functionName + '"()')
  const functionSql = [
    'CREATE FUNCTION public."' + functionName + '"() RETURNS trigger',
    "LANGUAGE plpgsql SET search_path = ''",
    'AS $task_test
  if (!Number.isSafeInteger(sleepSeconds) || sleepSeconds < 1 || sleepSeconds > 15) {
    throw new RangeError('Slow-write test delay must be between 1 and 15 seconds')
  }
  const suffix = runPrefix.slice('task_test_'.length, -1)
  const functionName = `task_test_${suffix}_delay_fn`
  const triggerName = `AAA_task_test_${suffix}_delay`
  await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON public."WorkflowTask"`)
  await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
  const functionSql = `CREATE FUNCTION public."${functionName}"() RETURNS trigger
    LANGUAGE plpgsql SET search_path = ''
    AS $task_test$
    BEGIN
      IF left(OLD."ownerUserId", length('${runPrefix}')) = '${runPrefix}' THEN
        PERFORM pg_sleep(${sleepSeconds});
      END IF;
      RETURN NEW;
    END
    $task_test$`
  await db.$executeRawUnsafe(functionSql)
  await db.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" ${timing} UPDATE ON public."WorkflowTask"
    FOR EACH ROW EXECUTE FUNCTION public."${functionName}"()`)
  try {
    return await callback()
  } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON public."WorkflowTask"`)
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
  }
}

async function main(): Promise<void> {
  await withRequestDb(async () => {
    // Unique run prefixes isolate concurrent invocations. Remove only stale
    // fixtures from interrupted runs; never delete another live run's users.
    const staleFixtureCutoff = new Date(Date.now() - 60 * 60 * 1000)
    await db.user.deleteMany({
      where: { id: { startsWith: 'task_test_' }, createdAt: { lt: staleFixtureCutoff } },
    })
    const ownerA = await createOwner('owner_a')
    const ownerB = await createOwner('owner_b')
    const ownerDelete = await createOwner('owner_delete')

    // Duplicate and concurrent submissions converge on one owner-bound task.
    const createInput = {
      taskType: fixtureTaskType('test_idempotency'),
      idempotencyKey: fixtureId('idempotency'),
      payload: { kind: 'read_only_probe', count: 1 },
      maxAttempts: 2,
    } as const
    const [first, concurrentReplay] = await Promise.all([
      createTask(ownerA, createInput),
      createTask(ownerA, createInput),
    ])
    assert.equal(first.task.id, concurrentReplay.task.id)
    assert.equal(Number(first.created) + Number(concurrentReplay.created), 1)

    const replay = await createTask(ownerA, createInput)
    assert.equal(replay.task.id, first.task.id)
    assert.equal(replay.created, false)

    const mutablePayload = { kind: 'snapshot', nested: { count: 1 } }
    const pendingSnapshot = createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_snapshot'),
      idempotencyKey: fixtureId('payload_snapshot'),
      payload: mutablePayload,
    })
    mutablePayload.nested.count = 2
    const payloadSnapshot = await pendingSnapshot
    assert.deepEqual(payloadSnapshot.task.payload, { kind: 'snapshot', nested: { count: 1 } })

    let deeplyNestedPayload: unknown = { leaf: 'x' }
    for (let depth = 0; depth < 10_000; depth += 1) deeplyNestedPayload = [deeplyNestedPayload]
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_depth'),
      idempotencyKey: fixtureId('payload_depth'),
      payload: deeplyNestedPayload as never,
    }), /maximum nesting depth/)
    const widePayload = Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`key_${index}`, 0]))
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_width'),
      idempotencyKey: fixtureId('payload_width'),
      payload: widePayload as never,
    }), /64 KiB/)

    let repeatedPayload: unknown = { leaf: 'x'.repeat(32) }
    for (let depth = 0; depth < 22; depth += 1) repeatedPayload = [repeatedPayload, repeatedPayload]
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_limit'),
      idempotencyKey: fixtureId('payload_limit'),
      payload: repeatedPayload as never,
    }), RangeError)

    await assert.rejects(
      createTask(ownerA, {
        ...createInput,
        payload: { kind: 'different_payload', count: 1 },
      }),
      (error: unknown) => error instanceof TaskIdempotencyConflictError,
    )
    await assert.rejects(
      createTask(ownerA, {
        ...createInput,
        maxAttempts: 3,
      }),
      TaskIdempotencyConflictError,
      'idempotency also binds the retry policy',
    )

    await assert.rejects(
      createTask(ownerA, {
        taskType: fixtureTaskType('test_payload_limit'),
        idempotencyKey: fixtureId('oversized_payload'),
        payload: { data: 'x'.repeat(65 * 1024) },
      }),
      /64 KiB/,
    )

    const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"ordinary":1}')
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_proto_payload'),
      idempotencyKey: fixtureId('proto_payload'),
      payload: protoPayload,
    }), /reserved __proto__ key/)
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_large_string'),
      idempotencyKey: fixtureId('large_string'),
      payload: { data: '\u0000'.repeat(8 * 1024 * 1024) },
    }), /64 KiB/)

    // Owner scope is enforced by both the Prisma predicate and task-table RLS.
    assert.equal((await getTask(ownerA, first.task.id))?.id, first.task.id)
    assert.equal(await getTask(ownerB, first.task.id), null)
    assert.deepEqual(await getTaskEvents(ownerB, first.task.id), [])
    assert.equal(await requestTaskCancellation(ownerB, first.task.id), null)

    const rlsRows = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${ownerB}, true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
      return tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM public."WorkflowTask" WHERE "id" = ${first.task.id}
      `
    })
    assert.deepEqual(rlsRows, [], 'task table RLS hides foreign-owner records even without application predicates')

    const immutableEvent = (await getTaskEvents(ownerA, first.task.id))[0]
    assert.ok(immutableEvent)
    await assert.rejects(
      db.$executeRaw`UPDATE public."WorkflowTaskEvent" SET "eventType" = 'tampered' WHERE "id" = ${immutableEvent.id}`,
      /append-only/,
    )
    await assert.rejects(
      db.$executeRaw`UPDATE public."WorkflowTask" SET "submittedByUserId" = ${ownerB} WHERE "id" = ${first.task.id}`,
      /immutable/,
    )

    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
        await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${ownerA}, true)`
        await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
        await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
        await tx.workflowTask.update({
          where: { id: first.task.id },
          data: { status: 'succeeded', version: { increment: 1 } },
        })
      }),
      /Invalid WorkflowTask state transition/,
    )

    // Two simultaneous workers cannot claim one queued task. The first claim
    // creates a token+expiry atomically; only the hash is stored.
    const claimable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_claim'),
      idempotencyKey: fixtureId('claim'),
      payload: { action: 'claim_once' },
    })
    const claimTime = new Date(Date.now() + 5_000)
    const [claimOne, claimTwo] = await Promise.all([
      claimNextTask({ workerRef: 'ci-worker-a', taskTypes: [fixtureTaskType('test_claim')], leaseMs: 10_000, now: claimTime }),
      claimNextTask({ workerRef: 'ci-worker-b', taskTypes: [fixtureTaskType('test_claim')], leaseMs: 10_000, now: claimTime }),
    ])
    assert.equal(Number(Boolean(claimOne)) + Number(Boolean(claimTwo)), 1)
    const claimed = claimOne ?? claimTwo
    assert.ok(claimed)
    assert.equal(claimed.task.id, claimable.task.id)
    assert.equal('leaseTokenHash' in claimed.task, false)
    const storedTokenRows = await db.$queryRaw<Array<{ leaseTokenHash: string }>>`
      SELECT "leaseTokenHash" FROM public."WorkflowTask" WHERE "id" = ${claimed.task.id}
    `
    assert.equal(storedTokenRows.length, 1)
    assert.notEqual(storedTokenRows[0]?.leaseTokenHash, claimed.leaseToken)
    let deeplyNestedResult: unknown = { leaf: 'x' }
    for (let depth = 0; depth < 10_000; depth += 1) deeplyNestedResult = [deeplyNestedResult]
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: deeplyNestedResult as never,
      now: claimTime,
    }), /maximum nesting depth/)
    const protoResult = JSON.parse('{"__proto__":{"polluted":true},"ordinary":1}')
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: protoResult as never,
      now: claimTime,
    }), /reserved __proto__ key/)
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      leaseMs: 10_000,
      now: claimTime,
    }), false, 'a renewal must strictly extend the existing lease')
    const renewedAt = new Date(claimTime.getTime() + 1_000)
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      leaseMs: 10_000,
      now: renewedAt,
    }), true, 'only a current lease can be extended')

    // Owners can request cancellation while a worker has a live lease.
    const cancellation = await requestTaskCancellation(ownerA, claimed.task.id)
    assert.equal(cancellation?.status, 'cancel_requested')
    assert.equal(await settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: { shouldNotCommit: true },
      now: new Date(renewedAt.getTime() + 1_000),
    }), false, 'a worker cannot complete after cancellation was requested')
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      now: new Date(renewedAt.getTime() + 1_000),
    }), false, 'a worker cannot extend a cancellation request indefinitely')
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'cancelled',
      failureCode: 'worker_stopped',
      now: new Date(renewedAt.getTime() + 1_000),
    }), /Failure codes are only valid for failed outcomes/)
    assert.equal(await settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'cancelled',
      now: new Date(renewedAt.getTime() + 1_000),
    }), true)
    assert.equal((await getTask(ownerA, claimed.task.id))?.status, 'cancelled')

    // Expired leases are fenced before requeue. A stale token cannot renew or
    // commit an outcome; the next claim receives a different lease token.
    const recoverable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_recovery'),
      idempotencyKey: fixtureId('recoverable'),
      payload: { action: 'recover_expired_lease' },
      maxAttempts: 2,
    })
    const recoveryClaimTime = new Date(Date.now() + 5_000)
    const firstLease = await claimNextTask({
      workerRef: 'ci-recovery-worker',
      taskTypes: [fixtureTaskType('test_recovery')],
      leaseMs: 10_000,
      now: recoveryClaimTime,
    })
    assert.ok(firstLease)
    assert.equal(firstLease.task.id, recoverable.task.id)
    const expiredAt = new Date(recoveryClaimTime.getTime() + 11_000)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: expiredAt,
    }), false, 'an expired lease cannot settle before recovery')
    assert.equal(await renewTaskLease({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      now: expiredAt,
    }), false, 'an expired lease cannot renew before recovery')
    const recovery = await recoverExpiredTasks({ now: expiredAt, taskTypes: [fixtureTaskType('test_recovery')] })
    assert.equal(recovery.requeued, 1)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: expiredAt,
    }), false)
    assert.equal(await renewTaskLease({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      now: expiredAt,
    }), false)

    const secondClaimTime = new Date(expiredAt.getTime() + 61_000)
    const secondLease = await claimNextTask({
      workerRef: 'ci-recovery-worker',
      taskTypes: [fixtureTaskType('test_recovery')],
      leaseMs: 10_000,
      now: secondClaimTime,
    })
    assert.ok(secondLease)
    assert.equal(secondLease.task.id, recoverable.task.id)
    assert.notEqual(secondLease.leaseToken, firstLease.leaseToken)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: secondClaimTime,
    }), false, 'the previous token remains fenced after a replacement claim')
    const mutableResult = { recovered: true }
    const pendingSettlement = settleTask({
      taskId: recoverable.task.id,
      leaseToken: secondLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: mutableResult,
      now: secondClaimTime,
    })
    mutableResult.recovered = false
    assert.equal(await pendingSettlement, true)
    const recoveredTask = await getTask(ownerA, recoverable.task.id)
    assert.equal(recoveredTask?.status, 'succeeded')
    assert.deepEqual(recoveredTask?.result, { recovered: true })

    // Each recovered task starts its own retry delay. The delayed row trigger
    // makes the second recovery transaction begin three seconds after the first.
    const slowRecoveryType = fixtureTaskType('test_per_task_recovery_delay')
    const slowRecoveryA = await createTask(ownerA, {
      taskType: slowRecoveryType,
      idempotencyKey: fixtureId('slow_recovery_a'),
      payload: { action: 'recover_a' },
      maxAttempts: 2,
    })
    const slowRecoveryB = await createTask(ownerA, {
      taskType: slowRecoveryType,
      idempotencyKey: fixtureId('slow_recovery_b'),
      payload: { action: 'recover_b' },
      maxAttempts: 2,
    })
    await claimWithShortLease(ownerA, slowRecoveryA.task.id, 'ci-slow-recovery-worker')
    await claimWithShortLease(ownerA, slowRecoveryB.task.id, 'ci-slow-recovery-worker')
    await new Promise((resolve) => setTimeout(resolve, 2_300))
    const slowRecoveryTotals = await withSlowTaskWrite(
      () => recoverExpiredTasks({ limit: 2, taskTypes: [slowRecoveryType] }),
      3,
    )
    assert.equal(slowRecoveryTotals.requeued, 2)
    const slowRecoveryAState = await getTask(ownerA, slowRecoveryA.task.id)
    const slowRecoveryBState = await getTask(ownerA, slowRecoveryB.task.id)
    assert.equal(slowRecoveryAState?.status, 'queued')
    assert.equal(slowRecoveryBState?.status, 'queued')
    assert.ok(
      slowRecoveryBState!.availableAt.getTime() - slowRecoveryAState!.availableAt.getTime() >= 2_500,
      'second recovery task receives a fresh retry-delay start',
    )

    // Worker-reported transient failures are retried with bounded attempts.
    const retryable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_retryable_failure'),
      idempotencyKey: fixtureId('retryable'),
      payload: { action: 'retry_transient' },
      maxAttempts: 2,
    })
    const retryFirstAt = new Date(Date.now() + 5_000)
    const retryFirstLease = await claimNextTask({
      workerRef: 'ci-retry-worker',
      taskTypes: [fixtureTaskType('test_retryable_failure')],
      leaseMs: 10_000,
      now: retryFirstAt,
    })
    assert.ok(retryFirstLease)
    assert.equal(retryFirstLease.task.id, retryable.task.id)
    assert.equal(await settleTask({
      taskId: retryable.task.id,
      leaseToken: retryFirstLease.leaseToken,
      workerRef: 'ci-retry-worker',
      outcome: 'retryable_failure',
      failureCode: 'temporary_provider_unavailable',
      now: retryFirstAt,
    }), true)
    assert.equal((await getTask(ownerA, retryable.task.id))?.status, 'queued')
    const retrySecondAt = new Date(retryFirstAt.getTime() + 61_000)
    const retrySecondLease = await claimNextTask({
      workerRef: 'ci-retry-worker',
      taskTypes: [fixtureTaskType('test_retryable_failure')],
      leaseMs: 10_000,
      now: retrySecondAt,
    })
    assert.ok(retrySecondLease)
    assert.equal(retrySecondLease.task.id, retryable.task.id)
    assert.equal(await settleTask({
      taskId: retryable.task.id,
      leaseToken: retrySecondLease.leaseToken,
      workerRef: 'ci-retry-worker',
      outcome: 'retryable_failure',
      failureCode: 'temporary_provider_unavailable',
      now: retrySecondAt,
    }), true)
    assert.equal((await getTask(ownerA, retryable.task.id))?.status, 'failed')

    // Settlement snapshots the submitted outcome before the first async wait.
    const mutableOutcomeTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_mutable_outcome'),
      idempotencyKey: fixtureId('mutable_outcome'),
      payload: { action: 'snapshot_outcome' },
      maxAttempts: 3,
    })
    const mutableOutcomeClock = new Date(Date.now() + 5_000)
    const mutableOutcomeLease = await claimNextTask({
      workerRef: 'ci-mutable-outcome-worker',
      taskTypes: [fixtureTaskType('test_mutable_outcome')],
      leaseMs: 10_000,
      now: mutableOutcomeClock,
    })
    assert.ok(mutableOutcomeLease)
    assert.equal(mutableOutcomeLease.task.id, mutableOutcomeTask.task.id)
    const mutableSettlementInput: Parameters<typeof settleTask>[0] = {
      taskId: mutableOutcomeTask.task.id,
      leaseToken: mutableOutcomeLease.leaseToken,
      workerRef: 'ci-mutable-outcome-worker',
      outcome: 'failed',
      failureCode: 'submitted_failure',
      now: mutableOutcomeClock,
    }
    const pendingOutcomeSettlement = settleTask(mutableSettlementInput)
    mutableSettlementInput.outcome = 'succeeded'
    assert.equal(await pendingOutcomeSettlement, true)
    const mutableOutcomeSaved = await getTask(ownerA, mutableOutcomeTask.task.id)
    assert.equal(mutableOutcomeSaved?.status, 'failed')
    assert.equal(mutableOutcomeSaved?.failureCode, 'submitted_failure')

    // Exhaustion becomes an observable failure, never a permanently stuck row.
    const exhausted = await createTask(ownerA, {
      taskType: fixtureTaskType('test_exhaustion'),
      idempotencyKey: fixtureId('exhausted'),
      payload: { action: 'max_attempts' },
      maxAttempts: 1,
    })
    const exhaustedClaimTime = new Date(Date.now() + 5_000)
    const exhaustedLease = await claimNextTask({
      workerRef: 'ci-exhaustion-worker',
      taskTypes: [fixtureTaskType('test_exhaustion')],
      leaseMs: 10_000,
      now: exhaustedClaimTime,
    })
    assert.ok(exhaustedLease)
    assert.equal(exhaustedLease.task.id, exhausted.task.id)
    const exhaustedRecovery = await recoverExpiredTasks({
      now: new Date(exhaustedClaimTime.getTime() + 11_000),
      taskTypes: [fixtureTaskType('test_exhaustion')],
    })
    assert.equal(exhaustedRecovery.failed, 1)
    assert.equal((await getTask(ownerA, exhausted.task.id))?.status, 'failed')

    // Filtered recovery accepts the same 100-character task type contract as
    // task creation and claiming.
    const longTaskType = 'a'.repeat(65)
    const longTypeTask = await createTask(ownerA, {
      taskType: longTaskType,
      idempotencyKey: fixtureId('long_task_type'),
      payload: { action: 'recover_long_task_type' },
      maxAttempts: 1,
    })
    const longTypeClaimTime = new Date(Date.now() + 5_000)
    const longTypeClaim = await claimNextTask({
      workerRef: 'ci-long-task-type-worker',
      taskTypes: [longTaskType],
      leaseMs: 10_000,
      now: longTypeClaimTime,
    })
    assert.ok(longTypeClaim)
    assert.equal(longTypeClaim.task.id, longTypeTask.task.id)
    const longTypeRecovery = await recoverExpiredTasks({
      now: new Date(longTypeClaimTime.getTime() + 11_000),
      taskTypes: [longTaskType],
    })
    assert.equal(longTypeRecovery.failed, 1)

    // The database does not allow recovery to mark work failed while attempts
    // remain, nor can a worker forge "attempts exhausted" evidence early.
    const earlyFailureTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_early_failure'),
      idempotencyKey: fixtureId('early_failure'),
      payload: { action: 'permanent_failure_before_limit' },
      maxAttempts: 2,
    })
    const earlyFailureClock = new Date(Date.now() + 5_000)
    const earlyFailureLease = await claimNextTask({
      workerRef: 'ci-early-failure-worker',
      taskTypes: [fixtureTaskType('test_early_failure')],
      leaseMs: 10_000,
      now: earlyFailureClock,
    })
    assert.ok(earlyFailureLease)
    assert.equal(earlyFailureLease.task.id, earlyFailureTask.task.id)
    const earlyFailureExpiry = new Date(earlyFailureClock.getTime() + 11_000)
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
      // Recovery uses the internal worker role plus its dedicated recovery flag.
      // Without worker scope, RLS hides the row before the trigger is exercised.
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${earlyFailureExpiry.toISOString()}, true)`
      await tx.workflowTask.updateMany({
        where: { id: earlyFailureTask.task.id, status: 'running', version: 1 },
        data: {
          status: 'failed',
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          failureCode: 'forged_early_recovery_failure',
        },
      })
    }), /outcome requires its live lease or expired-lease recovery/)

    const earlyFailureTokenHash = createHash('sha256').update(earlyFailureLease.leaseToken).digest('hex')
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', ${earlyFailureTokenHash}, true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${earlyFailureClock.toISOString()}, true)`
      await tx.workflowTask.updateMany({
        where: { id: earlyFailureTask.task.id, status: 'running', version: 1, leaseTokenHash: earlyFailureTokenHash },
        data: {
          status: 'failed',
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          failureCode: 'permanent_error',
        },
      })
      await tx.workflowTaskEvent.create({
        data: {
          taskId: earlyFailureTask.task.id,
          ownerUserId: ownerA,
          version: 2,
          eventType: 'task_attempts_exhausted',
          fromStatus: 'running',
          toStatus: 'failed',
          actorType: 'worker',
          actorRef: 'ci-early-failure-worker',
        },
      })
    }), /Attempts-exhausted evidence requires the maximum attempt count/)
    assert.equal(await settleTask({
      taskId: earlyFailureTask.task.id,
      leaseToken: earlyFailureLease.leaseToken,
      workerRef: 'ci-early-failure-worker',
      outcome: 'failed',
      failureCode: 'permanent_error',
      now: earlyFailureClock,
    }), true, 'a worker may report a genuine permanent failure before exhausting retries')

    // An expired worker cannot hold a cancellation open indefinitely.
    const expiringCancel = await createTask(ownerA, {
      taskType: fixtureTaskType('test_cancel_expiry'),
      idempotencyKey: fixtureId('cancel_expiry'),
      payload: { action: 'cancel_after_expiry' },
    })
    const cancelClaimTime = new Date(Date.now() + 5_000)
    const cancelLease = await claimNextTask({
      workerRef: 'ci-cancel-worker',
      taskTypes: [fixtureTaskType('test_cancel_expiry')],
      leaseMs: 10_000,
      now: cancelClaimTime,
    })
    assert.ok(cancelLease)
    assert.equal(cancelLease.task.id, expiringCancel.task.id)
    assert.equal((await requestTaskCancellation(ownerA, expiringCancel.task.id))?.status, 'cancel_requested')
    const cancelRecovery = await recoverExpiredTasks({
      now: new Date(cancelClaimTime.getTime() + 11_000),
      taskTypes: [fixtureTaskType('test_cancel_expiry')],
    })
    assert.equal(cancelRecovery.cancelled, 1)
    assert.equal((await getTask(ownerA, expiringCancel.task.id))?.status, 'cancelled')

    // A row-lock delay proves live worker lease expiry is checked by the
    // database at write time, not only against a JavaScript timestamp sampled
    // before the UPDATE reaches the row.
    const writeClockRenewTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_write_clock_renew'),
      idempotencyKey: fixtureId('write_clock_renew'),
      payload: { action: 'renew_after_expiry' },
      maxAttempts: 1,
    })
    const writeClockRenewToken = await claimWithShortLease(ownerA, writeClockRenewTask.task.id, 'ci-write-clock-renew')
    const renewStartedAt = Date.now()
    const renewedAfterExpiry = await withSlowTaskWrite(() => renewTaskLease({
      taskId: writeClockRenewTask.task.id,
      leaseToken: writeClockRenewToken,
      workerRef: 'ci-write-clock-renew',
      leaseMs: 10_000,
    }))
    assert.equal(renewedAfterExpiry, false)
    assert.ok(Date.now() - renewStartedAt >= 2_500, 'the write-delay trigger must run before the lease check')
    const renewExpiryRecovery = await recoverExpiredTasks({ now: new Date(), taskTypes: [fixtureTaskType('test_write_clock_renew')] })
    assert.equal(renewExpiryRecovery.failed, 1)
    assert.equal((await getTask(ownerA, writeClockRenewTask.task.id))?.status, 'failed')

    const writeClockSettleTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_write_clock_settle'),
      idempotencyKey: fixtureId('write_clock_settle'),
      payload: { action: 'settle_after_expiry' },
      maxAttempts: 1,
    })
    const writeClockSettleToken = await claimWithShortLease(ownerA, writeClockSettleTask.task.id, 'ci-write-clock-settle')
    const settleStartedAt = Date.now()
    const settledAfterExpiry = await withSlowTaskWrite(() => settleTask({
      taskId: writeClockSettleTask.task.id,
      leaseToken: writeClockSettleToken,
      workerRef: 'ci-write-clock-settle',
      outcome: 'succeeded',
      result: { shouldNotCommit: true },
    }))
    assert.equal(settledAfterExpiry, false)
    assert.ok(Date.now() - settleStartedAt >= 2_500, 'the write-delay trigger must run before the lease check')
    const settleExpiryRecovery = await recoverExpiredTasks({ now: new Date(), taskTypes: [fixtureTaskType('test_write_clock_settle')] })
    assert.equal(settleExpiryRecovery.failed, 1)
    assert.equal((await getTask(ownerA, writeClockSettleTask.task.id))?.status, 'failed')

    // Claims also check the lease against the database clock after any row-lock
    // wait. A deliberately slow UPDATE must not return an already-expired lease.
    const writeClockClaimTask = await withDueTaskInsert('test_write_clock_claim', () => createTask(ownerA, {
      taskType: 'test_write_clock_claim',
      idempotencyKey: fixtureId('write_clock_claim'),
      payload: { action: 'claim_after_expiry' },
      maxAttempts: 1,
    }))
    // The fixture trigger makes the task due without a wall-clock sleep.
    // Leave two seconds of lease time before the three-second write delay.
    const claimDatabaseNow = (await db.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS "now"`)[0]!.now
    const claimClock = new Date(claimDatabaseNow.getTime() - 8_000)
    assert.ok(claimClock >= writeClockClaimTask.task.availableAt, 'the queued task is due under the controlled clock')
    await assert.rejects(withSlowTaskWrite(() => claimNextTask({
      workerRef: 'ci-write-clock-claim',
      taskTypes: ['test_write_clock_claim'],
      leaseMs: 10_000,
      now: claimClock,
    }), 3), /live lease/i)
    const unclaimedAfterDelay = await getTask(ownerA, writeClockClaimTask.task.id)
    assert.equal(unclaimedAfterDelay?.status, 'queued')
    assert.equal(unclaimedAfterDelay?.attemptCount, 0)

    // The row update sees a live lease, but the AFTER trigger delays commit
    // until expiry. The deferred constraint must roll back task and event.
    const commitClockTask = await withDueTaskInsert('test_write_clock_commit', () => createTask(ownerA, {
      taskType: 'test_write_clock_commit',
      idempotencyKey: fixtureId('write_clock_commit'),
      payload: { action: 'commit_after_expiry' },
      maxAttempts: 1,
    }))
    const commitDatabaseNow = (await db.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS "now"`)[0]!.now
    const commitClock = new Date(commitDatabaseNow.getTime() - 8_000)
    assert.ok(commitClock >= commitClockTask.task.availableAt)
    await assert.rejects(withSlowTaskWrite(() => claimNextTask({
      workerRef: 'ci-write-clock-commit',
      taskTypes: ['test_write_clock_commit'],
      leaseMs: 10_000,
      now: commitClock,
    }), 3, 'AFTER'), /workflow_task_claim_lease_expired_at_commit|commit/i)
    assert.equal((await getTask(ownerA, commitClockTask.task.id))?.status, 'queued')
    assert.equal((await getTask(ownerA, commitClockTask.task.id))?.attemptCount, 0)

    const recoveredClaim = await claimNextTask({
      workerRef: 'ci-write-clock-claim',
      taskTypes: ['test_write_clock_claim'],
      leaseMs: 10_000,
    })
    assert.ok(recoveredClaim, 'a later worker can claim the unchanged queued task')
    assert.equal(recoveredClaim.task.id, writeClockClaimTask.task.id)
    assert.equal(await settleTask({
      taskId: writeClockClaimTask.task.id,
      leaseToken: recoveredClaim.leaseToken,
      workerRef: 'ci-write-clock-claim',
      outcome: 'failed',
      failureCode: 'claim_delay_guard_test_complete',
    }), true)

    // Account deletion removes private coordination rows and their event rows
    // via FK cascade; the immutable-event trigger does not block account purge.
    const privateTask = await createTask(ownerDelete, {
      taskType: fixtureTaskType('test_account_deletion'),
      idempotencyKey: fixtureId('account_deletion'),
      payload: { action: 'delete_owner' },
    })
    const privateEvents = await getTaskEvents(ownerDelete, privateTask.task.id)
    assert.equal(privateEvents.length, 1)
    await db.user.delete({ where: { id: ownerDelete } })
    const remnants = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM public."WorkflowTask" WHERE "ownerUserId" = ${ownerDelete}
    `
    const eventRemnants = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM public."WorkflowTaskEvent" WHERE "taskId" = ${privateTask.task.id}
    `
    assert.equal(Number(remnants[0]?.count ?? -1), 0)
    assert.equal(Number(eventRemnants[0]?.count ?? -1), 0)

    console.log('Tenant-safe workflow task lifecycle checks passed.')
  })
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
,
    'BEGIN',
    "  IF left(NEW.\"ownerUserId\", length('" + runPrefix + "')) = '" + runPrefix + "' AND NEW.\"taskType\" = '" + taskType + "' THEN",
    "    NEW.\"availableAt\" := timezone('UTC', clock_timestamp()) - interval '10 seconds';",
    '  END IF;',
    '  RETURN NEW;',
    'END',
    '$task_test
  if (!Number.isSafeInteger(sleepSeconds) || sleepSeconds < 1 || sleepSeconds > 15) {
    throw new RangeError('Slow-write test delay must be between 1 and 15 seconds')
  }
  const suffix = runPrefix.slice('task_test_'.length, -1)
  const functionName = `task_test_${suffix}_delay_fn`
  const triggerName = `AAA_task_test_${suffix}_delay`
  await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON public."WorkflowTask"`)
  await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
  const functionSql = `CREATE FUNCTION public."${functionName}"() RETURNS trigger
    LANGUAGE plpgsql SET search_path = ''
    AS $task_test$
    BEGIN
      IF left(OLD."ownerUserId", length('${runPrefix}')) = '${runPrefix}' THEN
        PERFORM pg_sleep(${sleepSeconds});
      END IF;
      RETURN NEW;
    END
    $task_test$`
  await db.$executeRawUnsafe(functionSql)
  await db.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" ${timing} UPDATE ON public."WorkflowTask"
    FOR EACH ROW EXECUTE FUNCTION public."${functionName}"()`)
  try {
    return await callback()
  } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON public."WorkflowTask"`)
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
  }
}

async function main(): Promise<void> {
  await withRequestDb(async () => {
    // Unique run prefixes isolate concurrent invocations. Remove only stale
    // fixtures from interrupted runs; never delete another live run's users.
    const staleFixtureCutoff = new Date(Date.now() - 60 * 60 * 1000)
    await db.user.deleteMany({
      where: { id: { startsWith: 'task_test_' }, createdAt: { lt: staleFixtureCutoff } },
    })
    const ownerA = await createOwner('owner_a')
    const ownerB = await createOwner('owner_b')
    const ownerDelete = await createOwner('owner_delete')

    // Duplicate and concurrent submissions converge on one owner-bound task.
    const createInput = {
      taskType: fixtureTaskType('test_idempotency'),
      idempotencyKey: fixtureId('idempotency'),
      payload: { kind: 'read_only_probe', count: 1 },
      maxAttempts: 2,
    } as const
    const [first, concurrentReplay] = await Promise.all([
      createTask(ownerA, createInput),
      createTask(ownerA, createInput),
    ])
    assert.equal(first.task.id, concurrentReplay.task.id)
    assert.equal(Number(first.created) + Number(concurrentReplay.created), 1)

    const replay = await createTask(ownerA, createInput)
    assert.equal(replay.task.id, first.task.id)
    assert.equal(replay.created, false)

    const mutablePayload = { kind: 'snapshot', nested: { count: 1 } }
    const pendingSnapshot = createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_snapshot'),
      idempotencyKey: fixtureId('payload_snapshot'),
      payload: mutablePayload,
    })
    mutablePayload.nested.count = 2
    const payloadSnapshot = await pendingSnapshot
    assert.deepEqual(payloadSnapshot.task.payload, { kind: 'snapshot', nested: { count: 1 } })

    let deeplyNestedPayload: unknown = { leaf: 'x' }
    for (let depth = 0; depth < 10_000; depth += 1) deeplyNestedPayload = [deeplyNestedPayload]
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_depth'),
      idempotencyKey: fixtureId('payload_depth'),
      payload: deeplyNestedPayload as never,
    }), /maximum nesting depth/)
    const widePayload = Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`key_${index}`, 0]))
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_width'),
      idempotencyKey: fixtureId('payload_width'),
      payload: widePayload as never,
    }), /64 KiB/)

    let repeatedPayload: unknown = { leaf: 'x'.repeat(32) }
    for (let depth = 0; depth < 22; depth += 1) repeatedPayload = [repeatedPayload, repeatedPayload]
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_limit'),
      idempotencyKey: fixtureId('payload_limit'),
      payload: repeatedPayload as never,
    }), RangeError)

    await assert.rejects(
      createTask(ownerA, {
        ...createInput,
        payload: { kind: 'different_payload', count: 1 },
      }),
      (error: unknown) => error instanceof TaskIdempotencyConflictError,
    )
    await assert.rejects(
      createTask(ownerA, {
        ...createInput,
        maxAttempts: 3,
      }),
      TaskIdempotencyConflictError,
      'idempotency also binds the retry policy',
    )

    await assert.rejects(
      createTask(ownerA, {
        taskType: fixtureTaskType('test_payload_limit'),
        idempotencyKey: fixtureId('oversized_payload'),
        payload: { data: 'x'.repeat(65 * 1024) },
      }),
      /64 KiB/,
    )

    const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"ordinary":1}')
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_proto_payload'),
      idempotencyKey: fixtureId('proto_payload'),
      payload: protoPayload,
    }), /reserved __proto__ key/)
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_large_string'),
      idempotencyKey: fixtureId('large_string'),
      payload: { data: '\u0000'.repeat(8 * 1024 * 1024) },
    }), /64 KiB/)

    // Owner scope is enforced by both the Prisma predicate and task-table RLS.
    assert.equal((await getTask(ownerA, first.task.id))?.id, first.task.id)
    assert.equal(await getTask(ownerB, first.task.id), null)
    assert.deepEqual(await getTaskEvents(ownerB, first.task.id), [])
    assert.equal(await requestTaskCancellation(ownerB, first.task.id), null)

    const rlsRows = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${ownerB}, true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
      return tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM public."WorkflowTask" WHERE "id" = ${first.task.id}
      `
    })
    assert.deepEqual(rlsRows, [], 'task table RLS hides foreign-owner records even without application predicates')

    const immutableEvent = (await getTaskEvents(ownerA, first.task.id))[0]
    assert.ok(immutableEvent)
    await assert.rejects(
      db.$executeRaw`UPDATE public."WorkflowTaskEvent" SET "eventType" = 'tampered' WHERE "id" = ${immutableEvent.id}`,
      /append-only/,
    )
    await assert.rejects(
      db.$executeRaw`UPDATE public."WorkflowTask" SET "submittedByUserId" = ${ownerB} WHERE "id" = ${first.task.id}`,
      /immutable/,
    )

    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
        await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${ownerA}, true)`
        await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
        await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
        await tx.workflowTask.update({
          where: { id: first.task.id },
          data: { status: 'succeeded', version: { increment: 1 } },
        })
      }),
      /Invalid WorkflowTask state transition/,
    )

    // Two simultaneous workers cannot claim one queued task. The first claim
    // creates a token+expiry atomically; only the hash is stored.
    const claimable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_claim'),
      idempotencyKey: fixtureId('claim'),
      payload: { action: 'claim_once' },
    })
    const claimTime = new Date(Date.now() + 5_000)
    const [claimOne, claimTwo] = await Promise.all([
      claimNextTask({ workerRef: 'ci-worker-a', taskTypes: [fixtureTaskType('test_claim')], leaseMs: 10_000, now: claimTime }),
      claimNextTask({ workerRef: 'ci-worker-b', taskTypes: [fixtureTaskType('test_claim')], leaseMs: 10_000, now: claimTime }),
    ])
    assert.equal(Number(Boolean(claimOne)) + Number(Boolean(claimTwo)), 1)
    const claimed = claimOne ?? claimTwo
    assert.ok(claimed)
    assert.equal(claimed.task.id, claimable.task.id)
    assert.equal('leaseTokenHash' in claimed.task, false)
    const storedTokenRows = await db.$queryRaw<Array<{ leaseTokenHash: string }>>`
      SELECT "leaseTokenHash" FROM public."WorkflowTask" WHERE "id" = ${claimed.task.id}
    `
    assert.equal(storedTokenRows.length, 1)
    assert.notEqual(storedTokenRows[0]?.leaseTokenHash, claimed.leaseToken)
    let deeplyNestedResult: unknown = { leaf: 'x' }
    for (let depth = 0; depth < 10_000; depth += 1) deeplyNestedResult = [deeplyNestedResult]
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: deeplyNestedResult as never,
      now: claimTime,
    }), /maximum nesting depth/)
    const protoResult = JSON.parse('{"__proto__":{"polluted":true},"ordinary":1}')
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: protoResult as never,
      now: claimTime,
    }), /reserved __proto__ key/)
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      leaseMs: 10_000,
      now: claimTime,
    }), false, 'a renewal must strictly extend the existing lease')
    const renewedAt = new Date(claimTime.getTime() + 1_000)
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      leaseMs: 10_000,
      now: renewedAt,
    }), true, 'only a current lease can be extended')

    // Owners can request cancellation while a worker has a live lease.
    const cancellation = await requestTaskCancellation(ownerA, claimed.task.id)
    assert.equal(cancellation?.status, 'cancel_requested')
    assert.equal(await settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: { shouldNotCommit: true },
      now: new Date(renewedAt.getTime() + 1_000),
    }), false, 'a worker cannot complete after cancellation was requested')
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      now: new Date(renewedAt.getTime() + 1_000),
    }), false, 'a worker cannot extend a cancellation request indefinitely')
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'cancelled',
      failureCode: 'worker_stopped',
      now: new Date(renewedAt.getTime() + 1_000),
    }), /Failure codes are only valid for failed outcomes/)
    assert.equal(await settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'cancelled',
      now: new Date(renewedAt.getTime() + 1_000),
    }), true)
    assert.equal((await getTask(ownerA, claimed.task.id))?.status, 'cancelled')

    // Expired leases are fenced before requeue. A stale token cannot renew or
    // commit an outcome; the next claim receives a different lease token.
    const recoverable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_recovery'),
      idempotencyKey: fixtureId('recoverable'),
      payload: { action: 'recover_expired_lease' },
      maxAttempts: 2,
    })
    const recoveryClaimTime = new Date(Date.now() + 5_000)
    const firstLease = await claimNextTask({
      workerRef: 'ci-recovery-worker',
      taskTypes: [fixtureTaskType('test_recovery')],
      leaseMs: 10_000,
      now: recoveryClaimTime,
    })
    assert.ok(firstLease)
    assert.equal(firstLease.task.id, recoverable.task.id)
    const expiredAt = new Date(recoveryClaimTime.getTime() + 11_000)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: expiredAt,
    }), false, 'an expired lease cannot settle before recovery')
    assert.equal(await renewTaskLease({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      now: expiredAt,
    }), false, 'an expired lease cannot renew before recovery')
    const recovery = await recoverExpiredTasks({ now: expiredAt, taskTypes: [fixtureTaskType('test_recovery')] })
    assert.equal(recovery.requeued, 1)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: expiredAt,
    }), false)
    assert.equal(await renewTaskLease({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      now: expiredAt,
    }), false)

    const secondClaimTime = new Date(expiredAt.getTime() + 61_000)
    const secondLease = await claimNextTask({
      workerRef: 'ci-recovery-worker',
      taskTypes: [fixtureTaskType('test_recovery')],
      leaseMs: 10_000,
      now: secondClaimTime,
    })
    assert.ok(secondLease)
    assert.equal(secondLease.task.id, recoverable.task.id)
    assert.notEqual(secondLease.leaseToken, firstLease.leaseToken)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: secondClaimTime,
    }), false, 'the previous token remains fenced after a replacement claim')
    const mutableResult = { recovered: true }
    const pendingSettlement = settleTask({
      taskId: recoverable.task.id,
      leaseToken: secondLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: mutableResult,
      now: secondClaimTime,
    })
    mutableResult.recovered = false
    assert.equal(await pendingSettlement, true)
    const recoveredTask = await getTask(ownerA, recoverable.task.id)
    assert.equal(recoveredTask?.status, 'succeeded')
    assert.deepEqual(recoveredTask?.result, { recovered: true })

    // Each recovered task starts its own retry delay. The delayed row trigger
    // makes the second recovery transaction begin three seconds after the first.
    const slowRecoveryType = fixtureTaskType('test_per_task_recovery_delay')
    const slowRecoveryA = await createTask(ownerA, {
      taskType: slowRecoveryType,
      idempotencyKey: fixtureId('slow_recovery_a'),
      payload: { action: 'recover_a' },
      maxAttempts: 2,
    })
    const slowRecoveryB = await createTask(ownerA, {
      taskType: slowRecoveryType,
      idempotencyKey: fixtureId('slow_recovery_b'),
      payload: { action: 'recover_b' },
      maxAttempts: 2,
    })
    await claimWithShortLease(ownerA, slowRecoveryA.task.id, 'ci-slow-recovery-worker')
    await claimWithShortLease(ownerA, slowRecoveryB.task.id, 'ci-slow-recovery-worker')
    await new Promise((resolve) => setTimeout(resolve, 2_300))
    const slowRecoveryTotals = await withSlowTaskWrite(
      () => recoverExpiredTasks({ limit: 2, taskTypes: [slowRecoveryType] }),
      3,
    )
    assert.equal(slowRecoveryTotals.requeued, 2)
    const slowRecoveryAState = await getTask(ownerA, slowRecoveryA.task.id)
    const slowRecoveryBState = await getTask(ownerA, slowRecoveryB.task.id)
    assert.equal(slowRecoveryAState?.status, 'queued')
    assert.equal(slowRecoveryBState?.status, 'queued')
    assert.ok(
      slowRecoveryBState!.availableAt.getTime() - slowRecoveryAState!.availableAt.getTime() >= 2_500,
      'second recovery task receives a fresh retry-delay start',
    )

    // Worker-reported transient failures are retried with bounded attempts.
    const retryable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_retryable_failure'),
      idempotencyKey: fixtureId('retryable'),
      payload: { action: 'retry_transient' },
      maxAttempts: 2,
    })
    const retryFirstAt = new Date(Date.now() + 5_000)
    const retryFirstLease = await claimNextTask({
      workerRef: 'ci-retry-worker',
      taskTypes: [fixtureTaskType('test_retryable_failure')],
      leaseMs: 10_000,
      now: retryFirstAt,
    })
    assert.ok(retryFirstLease)
    assert.equal(retryFirstLease.task.id, retryable.task.id)
    assert.equal(await settleTask({
      taskId: retryable.task.id,
      leaseToken: retryFirstLease.leaseToken,
      workerRef: 'ci-retry-worker',
      outcome: 'retryable_failure',
      failureCode: 'temporary_provider_unavailable',
      now: retryFirstAt,
    }), true)
    assert.equal((await getTask(ownerA, retryable.task.id))?.status, 'queued')
    const retrySecondAt = new Date(retryFirstAt.getTime() + 61_000)
    const retrySecondLease = await claimNextTask({
      workerRef: 'ci-retry-worker',
      taskTypes: [fixtureTaskType('test_retryable_failure')],
      leaseMs: 10_000,
      now: retrySecondAt,
    })
    assert.ok(retrySecondLease)
    assert.equal(retrySecondLease.task.id, retryable.task.id)
    assert.equal(await settleTask({
      taskId: retryable.task.id,
      leaseToken: retrySecondLease.leaseToken,
      workerRef: 'ci-retry-worker',
      outcome: 'retryable_failure',
      failureCode: 'temporary_provider_unavailable',
      now: retrySecondAt,
    }), true)
    assert.equal((await getTask(ownerA, retryable.task.id))?.status, 'failed')

    // Settlement snapshots the submitted outcome before the first async wait.
    const mutableOutcomeTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_mutable_outcome'),
      idempotencyKey: fixtureId('mutable_outcome'),
      payload: { action: 'snapshot_outcome' },
      maxAttempts: 3,
    })
    const mutableOutcomeClock = new Date(Date.now() + 5_000)
    const mutableOutcomeLease = await claimNextTask({
      workerRef: 'ci-mutable-outcome-worker',
      taskTypes: [fixtureTaskType('test_mutable_outcome')],
      leaseMs: 10_000,
      now: mutableOutcomeClock,
    })
    assert.ok(mutableOutcomeLease)
    assert.equal(mutableOutcomeLease.task.id, mutableOutcomeTask.task.id)
    const mutableSettlementInput: Parameters<typeof settleTask>[0] = {
      taskId: mutableOutcomeTask.task.id,
      leaseToken: mutableOutcomeLease.leaseToken,
      workerRef: 'ci-mutable-outcome-worker',
      outcome: 'failed',
      failureCode: 'submitted_failure',
      now: mutableOutcomeClock,
    }
    const pendingOutcomeSettlement = settleTask(mutableSettlementInput)
    mutableSettlementInput.outcome = 'succeeded'
    assert.equal(await pendingOutcomeSettlement, true)
    const mutableOutcomeSaved = await getTask(ownerA, mutableOutcomeTask.task.id)
    assert.equal(mutableOutcomeSaved?.status, 'failed')
    assert.equal(mutableOutcomeSaved?.failureCode, 'submitted_failure')

    // Exhaustion becomes an observable failure, never a permanently stuck row.
    const exhausted = await createTask(ownerA, {
      taskType: fixtureTaskType('test_exhaustion'),
      idempotencyKey: fixtureId('exhausted'),
      payload: { action: 'max_attempts' },
      maxAttempts: 1,
    })
    const exhaustedClaimTime = new Date(Date.now() + 5_000)
    const exhaustedLease = await claimNextTask({
      workerRef: 'ci-exhaustion-worker',
      taskTypes: [fixtureTaskType('test_exhaustion')],
      leaseMs: 10_000,
      now: exhaustedClaimTime,
    })
    assert.ok(exhaustedLease)
    assert.equal(exhaustedLease.task.id, exhausted.task.id)
    const exhaustedRecovery = await recoverExpiredTasks({
      now: new Date(exhaustedClaimTime.getTime() + 11_000),
      taskTypes: [fixtureTaskType('test_exhaustion')],
    })
    assert.equal(exhaustedRecovery.failed, 1)
    assert.equal((await getTask(ownerA, exhausted.task.id))?.status, 'failed')

    // Filtered recovery accepts the same 100-character task type contract as
    // task creation and claiming.
    const longTaskType = 'a'.repeat(65)
    const longTypeTask = await createTask(ownerA, {
      taskType: longTaskType,
      idempotencyKey: fixtureId('long_task_type'),
      payload: { action: 'recover_long_task_type' },
      maxAttempts: 1,
    })
    const longTypeClaimTime = new Date(Date.now() + 5_000)
    const longTypeClaim = await claimNextTask({
      workerRef: 'ci-long-task-type-worker',
      taskTypes: [longTaskType],
      leaseMs: 10_000,
      now: longTypeClaimTime,
    })
    assert.ok(longTypeClaim)
    assert.equal(longTypeClaim.task.id, longTypeTask.task.id)
    const longTypeRecovery = await recoverExpiredTasks({
      now: new Date(longTypeClaimTime.getTime() + 11_000),
      taskTypes: [longTaskType],
    })
    assert.equal(longTypeRecovery.failed, 1)

    // The database does not allow recovery to mark work failed while attempts
    // remain, nor can a worker forge "attempts exhausted" evidence early.
    const earlyFailureTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_early_failure'),
      idempotencyKey: fixtureId('early_failure'),
      payload: { action: 'permanent_failure_before_limit' },
      maxAttempts: 2,
    })
    const earlyFailureClock = new Date(Date.now() + 5_000)
    const earlyFailureLease = await claimNextTask({
      workerRef: 'ci-early-failure-worker',
      taskTypes: [fixtureTaskType('test_early_failure')],
      leaseMs: 10_000,
      now: earlyFailureClock,
    })
    assert.ok(earlyFailureLease)
    assert.equal(earlyFailureLease.task.id, earlyFailureTask.task.id)
    const earlyFailureExpiry = new Date(earlyFailureClock.getTime() + 11_000)
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
      // Recovery uses the internal worker role plus its dedicated recovery flag.
      // Without worker scope, RLS hides the row before the trigger is exercised.
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${earlyFailureExpiry.toISOString()}, true)`
      await tx.workflowTask.updateMany({
        where: { id: earlyFailureTask.task.id, status: 'running', version: 1 },
        data: {
          status: 'failed',
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          failureCode: 'forged_early_recovery_failure',
        },
      })
    }), /outcome requires its live lease or expired-lease recovery/)

    const earlyFailureTokenHash = createHash('sha256').update(earlyFailureLease.leaseToken).digest('hex')
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', ${earlyFailureTokenHash}, true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${earlyFailureClock.toISOString()}, true)`
      await tx.workflowTask.updateMany({
        where: { id: earlyFailureTask.task.id, status: 'running', version: 1, leaseTokenHash: earlyFailureTokenHash },
        data: {
          status: 'failed',
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          failureCode: 'permanent_error',
        },
      })
      await tx.workflowTaskEvent.create({
        data: {
          taskId: earlyFailureTask.task.id,
          ownerUserId: ownerA,
          version: 2,
          eventType: 'task_attempts_exhausted',
          fromStatus: 'running',
          toStatus: 'failed',
          actorType: 'worker',
          actorRef: 'ci-early-failure-worker',
        },
      })
    }), /Attempts-exhausted evidence requires the maximum attempt count/)
    assert.equal(await settleTask({
      taskId: earlyFailureTask.task.id,
      leaseToken: earlyFailureLease.leaseToken,
      workerRef: 'ci-early-failure-worker',
      outcome: 'failed',
      failureCode: 'permanent_error',
      now: earlyFailureClock,
    }), true, 'a worker may report a genuine permanent failure before exhausting retries')

    // An expired worker cannot hold a cancellation open indefinitely.
    const expiringCancel = await createTask(ownerA, {
      taskType: fixtureTaskType('test_cancel_expiry'),
      idempotencyKey: fixtureId('cancel_expiry'),
      payload: { action: 'cancel_after_expiry' },
    })
    const cancelClaimTime = new Date(Date.now() + 5_000)
    const cancelLease = await claimNextTask({
      workerRef: 'ci-cancel-worker',
      taskTypes: [fixtureTaskType('test_cancel_expiry')],
      leaseMs: 10_000,
      now: cancelClaimTime,
    })
    assert.ok(cancelLease)
    assert.equal(cancelLease.task.id, expiringCancel.task.id)
    assert.equal((await requestTaskCancellation(ownerA, expiringCancel.task.id))?.status, 'cancel_requested')
    const cancelRecovery = await recoverExpiredTasks({
      now: new Date(cancelClaimTime.getTime() + 11_000),
      taskTypes: [fixtureTaskType('test_cancel_expiry')],
    })
    assert.equal(cancelRecovery.cancelled, 1)
    assert.equal((await getTask(ownerA, expiringCancel.task.id))?.status, 'cancelled')

    // A row-lock delay proves live worker lease expiry is checked by the
    // database at write time, not only against a JavaScript timestamp sampled
    // before the UPDATE reaches the row.
    const writeClockRenewTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_write_clock_renew'),
      idempotencyKey: fixtureId('write_clock_renew'),
      payload: { action: 'renew_after_expiry' },
      maxAttempts: 1,
    })
    const writeClockRenewToken = await claimWithShortLease(ownerA, writeClockRenewTask.task.id, 'ci-write-clock-renew')
    const renewStartedAt = Date.now()
    const renewedAfterExpiry = await withSlowTaskWrite(() => renewTaskLease({
      taskId: writeClockRenewTask.task.id,
      leaseToken: writeClockRenewToken,
      workerRef: 'ci-write-clock-renew',
      leaseMs: 10_000,
    }))
    assert.equal(renewedAfterExpiry, false)
    assert.ok(Date.now() - renewStartedAt >= 2_500, 'the write-delay trigger must run before the lease check')
    const renewExpiryRecovery = await recoverExpiredTasks({ now: new Date(), taskTypes: [fixtureTaskType('test_write_clock_renew')] })
    assert.equal(renewExpiryRecovery.failed, 1)
    assert.equal((await getTask(ownerA, writeClockRenewTask.task.id))?.status, 'failed')

    const writeClockSettleTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_write_clock_settle'),
      idempotencyKey: fixtureId('write_clock_settle'),
      payload: { action: 'settle_after_expiry' },
      maxAttempts: 1,
    })
    const writeClockSettleToken = await claimWithShortLease(ownerA, writeClockSettleTask.task.id, 'ci-write-clock-settle')
    const settleStartedAt = Date.now()
    const settledAfterExpiry = await withSlowTaskWrite(() => settleTask({
      taskId: writeClockSettleTask.task.id,
      leaseToken: writeClockSettleToken,
      workerRef: 'ci-write-clock-settle',
      outcome: 'succeeded',
      result: { shouldNotCommit: true },
    }))
    assert.equal(settledAfterExpiry, false)
    assert.ok(Date.now() - settleStartedAt >= 2_500, 'the write-delay trigger must run before the lease check')
    const settleExpiryRecovery = await recoverExpiredTasks({ now: new Date(), taskTypes: [fixtureTaskType('test_write_clock_settle')] })
    assert.equal(settleExpiryRecovery.failed, 1)
    assert.equal((await getTask(ownerA, writeClockSettleTask.task.id))?.status, 'failed')

    // Claims also check the lease against the database clock after any row-lock
    // wait. A deliberately slow UPDATE must not return an already-expired lease.
    const writeClockClaimTask = await createTask(ownerA, {
      taskType: 'test_write_clock_claim',
      idempotencyKey: fixtureId('write_clock_claim'),
      payload: { action: 'claim_after_expiry' },
      maxAttempts: 1,
    })
    // Give this deterministic test clock exactly two seconds of lease time
    // before the delayed UPDATE reaches PostgreSQL.
    await new Promise((resolve) => setTimeout(resolve, 9_000))
    const claimClock = new Date(Date.now() - 8_000)
    assert.ok(claimClock >= writeClockClaimTask.task.availableAt, 'the queued task is due under the controlled clock')
    await assert.rejects(withSlowTaskWrite(() => claimNextTask({
      workerRef: 'ci-write-clock-claim',
      taskTypes: ['test_write_clock_claim'],
      leaseMs: 10_000,
      now: claimClock,
    }), 3), /live lease/i)
    const unclaimedAfterDelay = await getTask(ownerA, writeClockClaimTask.task.id)
    assert.equal(unclaimedAfterDelay?.status, 'queued')
    assert.equal(unclaimedAfterDelay?.attemptCount, 0)

    // The row update sees a live lease, but the AFTER trigger delays commit
    // until expiry. The deferred constraint must roll back task and event.
    const commitClockTask = await createTask(ownerA, {
      taskType: 'test_write_clock_commit',
      idempotencyKey: fixtureId('write_clock_commit'),
      payload: { action: 'commit_after_expiry' },
      maxAttempts: 1,
    })
    await new Promise((resolve) => setTimeout(resolve, 9_000))
    const commitClock = new Date(Date.now() - 8_000)
    assert.ok(commitClock >= commitClockTask.task.availableAt)
    await assert.rejects(withSlowTaskWrite(() => claimNextTask({
      workerRef: 'ci-write-clock-commit',
      taskTypes: ['test_write_clock_commit'],
      leaseMs: 10_000,
      now: commitClock,
    }), 3, 'AFTER'), /workflow_task_claim_lease_expired_at_commit|commit/i)
    assert.equal((await getTask(ownerA, commitClockTask.task.id))?.status, 'queued')
    assert.equal((await getTask(ownerA, commitClockTask.task.id))?.attemptCount, 0)

    const recoveredClaim = await claimNextTask({
      workerRef: 'ci-write-clock-claim',
      taskTypes: ['test_write_clock_claim'],
      leaseMs: 10_000,
    })
    assert.ok(recoveredClaim, 'a later worker can claim the unchanged queued task')
    assert.equal(recoveredClaim.task.id, writeClockClaimTask.task.id)
    assert.equal(await settleTask({
      taskId: writeClockClaimTask.task.id,
      leaseToken: recoveredClaim.leaseToken,
      workerRef: 'ci-write-clock-claim',
      outcome: 'failed',
      failureCode: 'claim_delay_guard_test_complete',
    }), true)

    // Account deletion removes private coordination rows and their event rows
    // via FK cascade; the immutable-event trigger does not block account purge.
    const privateTask = await createTask(ownerDelete, {
      taskType: fixtureTaskType('test_account_deletion'),
      idempotencyKey: fixtureId('account_deletion'),
      payload: { action: 'delete_owner' },
    })
    const privateEvents = await getTaskEvents(ownerDelete, privateTask.task.id)
    assert.equal(privateEvents.length, 1)
    await db.user.delete({ where: { id: ownerDelete } })
    const remnants = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM public."WorkflowTask" WHERE "ownerUserId" = ${ownerDelete}
    `
    const eventRemnants = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM public."WorkflowTaskEvent" WHERE "taskId" = ${privateTask.task.id}
    `
    assert.equal(Number(remnants[0]?.count ?? -1), 0)
    assert.equal(Number(eventRemnants[0]?.count ?? -1), 0)

    console.log('Tenant-safe workflow task lifecycle checks passed.')
  })
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
,
  ].join('\n')
  await db.$executeRawUnsafe(functionSql)
  await db.$executeRawUnsafe('CREATE TRIGGER "' + triggerName + '" BEFORE INSERT ON public."WorkflowTask" FOR EACH ROW EXECUTE FUNCTION public."' + functionName + '"()')
  try {
    return await callback()
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS "' + triggerName + '" ON public."WorkflowTask"')
    await db.$executeRawUnsafe('DROP FUNCTION IF EXISTS public."' + functionName + '"()')
  }
}

async function withSlowTaskWrite<T>(callback: () => Promise<T>, sleepSeconds = 3, timing: 'BEFORE' | 'AFTER' = 'BEFORE'): Promise<T> {
  if (!Number.isSafeInteger(sleepSeconds) || sleepSeconds < 1 || sleepSeconds > 15) {
    throw new RangeError('Slow-write test delay must be between 1 and 15 seconds')
  }
  const suffix = runPrefix.slice('task_test_'.length, -1)
  const functionName = `task_test_${suffix}_delay_fn`
  const triggerName = `AAA_task_test_${suffix}_delay`
  await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON public."WorkflowTask"`)
  await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
  const functionSql = `CREATE FUNCTION public."${functionName}"() RETURNS trigger
    LANGUAGE plpgsql SET search_path = ''
    AS $task_test$
    BEGIN
      IF left(OLD."ownerUserId", length('${runPrefix}')) = '${runPrefix}' THEN
        PERFORM pg_sleep(${sleepSeconds});
      END IF;
      RETURN NEW;
    END
    $task_test$`
  await db.$executeRawUnsafe(functionSql)
  await db.$executeRawUnsafe(`CREATE TRIGGER "${triggerName}" ${timing} UPDATE ON public."WorkflowTask"
    FOR EACH ROW EXECUTE FUNCTION public."${functionName}"()`)
  try {
    return await callback()
  } finally {
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${triggerName}" ON public."WorkflowTask"`)
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
  }
}

async function main(): Promise<void> {
  await withRequestDb(async () => {
    // Unique run prefixes isolate concurrent invocations. Remove only stale
    // fixtures from interrupted runs; never delete another live run's users.
    const staleFixtureCutoff = new Date(Date.now() - 60 * 60 * 1000)
    await db.user.deleteMany({
      where: { id: { startsWith: 'task_test_' }, createdAt: { lt: staleFixtureCutoff } },
    })
    const ownerA = await createOwner('owner_a')
    const ownerB = await createOwner('owner_b')
    const ownerDelete = await createOwner('owner_delete')

    // Duplicate and concurrent submissions converge on one owner-bound task.
    const createInput = {
      taskType: fixtureTaskType('test_idempotency'),
      idempotencyKey: fixtureId('idempotency'),
      payload: { kind: 'read_only_probe', count: 1 },
      maxAttempts: 2,
    } as const
    const [first, concurrentReplay] = await Promise.all([
      createTask(ownerA, createInput),
      createTask(ownerA, createInput),
    ])
    assert.equal(first.task.id, concurrentReplay.task.id)
    assert.equal(Number(first.created) + Number(concurrentReplay.created), 1)

    const replay = await createTask(ownerA, createInput)
    assert.equal(replay.task.id, first.task.id)
    assert.equal(replay.created, false)

    const mutablePayload = { kind: 'snapshot', nested: { count: 1 } }
    const pendingSnapshot = createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_snapshot'),
      idempotencyKey: fixtureId('payload_snapshot'),
      payload: mutablePayload,
    })
    mutablePayload.nested.count = 2
    const payloadSnapshot = await pendingSnapshot
    assert.deepEqual(payloadSnapshot.task.payload, { kind: 'snapshot', nested: { count: 1 } })

    let deeplyNestedPayload: unknown = { leaf: 'x' }
    for (let depth = 0; depth < 10_000; depth += 1) deeplyNestedPayload = [deeplyNestedPayload]
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_depth'),
      idempotencyKey: fixtureId('payload_depth'),
      payload: deeplyNestedPayload as never,
    }), /maximum nesting depth/)
    const widePayload = Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`key_${index}`, 0]))
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_width'),
      idempotencyKey: fixtureId('payload_width'),
      payload: widePayload as never,
    }), /64 KiB/)

    let repeatedPayload: unknown = { leaf: 'x'.repeat(32) }
    for (let depth = 0; depth < 22; depth += 1) repeatedPayload = [repeatedPayload, repeatedPayload]
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_payload_limit'),
      idempotencyKey: fixtureId('payload_limit'),
      payload: repeatedPayload as never,
    }), RangeError)

    await assert.rejects(
      createTask(ownerA, {
        ...createInput,
        payload: { kind: 'different_payload', count: 1 },
      }),
      (error: unknown) => error instanceof TaskIdempotencyConflictError,
    )
    await assert.rejects(
      createTask(ownerA, {
        ...createInput,
        maxAttempts: 3,
      }),
      TaskIdempotencyConflictError,
      'idempotency also binds the retry policy',
    )

    await assert.rejects(
      createTask(ownerA, {
        taskType: fixtureTaskType('test_payload_limit'),
        idempotencyKey: fixtureId('oversized_payload'),
        payload: { data: 'x'.repeat(65 * 1024) },
      }),
      /64 KiB/,
    )

    const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"ordinary":1}')
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_proto_payload'),
      idempotencyKey: fixtureId('proto_payload'),
      payload: protoPayload,
    }), /reserved __proto__ key/)
    await assert.rejects(createTask(ownerA, {
      taskType: fixtureTaskType('test_large_string'),
      idempotencyKey: fixtureId('large_string'),
      payload: { data: '\u0000'.repeat(8 * 1024 * 1024) },
    }), /64 KiB/)

    // Owner scope is enforced by both the Prisma predicate and task-table RLS.
    assert.equal((await getTask(ownerA, first.task.id))?.id, first.task.id)
    assert.equal(await getTask(ownerB, first.task.id), null)
    assert.deepEqual(await getTaskEvents(ownerB, first.task.id), [])
    assert.equal(await requestTaskCancellation(ownerB, first.task.id), null)

    const rlsRows = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${ownerB}, true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
      return tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM public."WorkflowTask" WHERE "id" = ${first.task.id}
      `
    })
    assert.deepEqual(rlsRows, [], 'task table RLS hides foreign-owner records even without application predicates')

    const immutableEvent = (await getTaskEvents(ownerA, first.task.id))[0]
    assert.ok(immutableEvent)
    await assert.rejects(
      db.$executeRaw`UPDATE public."WorkflowTaskEvent" SET "eventType" = 'tampered' WHERE "id" = ${immutableEvent.id}`,
      /append-only/,
    )
    await assert.rejects(
      db.$executeRaw`UPDATE public."WorkflowTask" SET "submittedByUserId" = ${ownerB} WHERE "id" = ${first.task.id}`,
      /immutable/,
    )

    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
        await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${ownerA}, true)`
        await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
        await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
        await tx.workflowTask.update({
          where: { id: first.task.id },
          data: { status: 'succeeded', version: { increment: 1 } },
        })
      }),
      /Invalid WorkflowTask state transition/,
    )

    // Two simultaneous workers cannot claim one queued task. The first claim
    // creates a token+expiry atomically; only the hash is stored.
    const claimable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_claim'),
      idempotencyKey: fixtureId('claim'),
      payload: { action: 'claim_once' },
    })
    const claimTime = new Date(Date.now() + 5_000)
    const [claimOne, claimTwo] = await Promise.all([
      claimNextTask({ workerRef: 'ci-worker-a', taskTypes: [fixtureTaskType('test_claim')], leaseMs: 10_000, now: claimTime }),
      claimNextTask({ workerRef: 'ci-worker-b', taskTypes: [fixtureTaskType('test_claim')], leaseMs: 10_000, now: claimTime }),
    ])
    assert.equal(Number(Boolean(claimOne)) + Number(Boolean(claimTwo)), 1)
    const claimed = claimOne ?? claimTwo
    assert.ok(claimed)
    assert.equal(claimed.task.id, claimable.task.id)
    assert.equal('leaseTokenHash' in claimed.task, false)
    const storedTokenRows = await db.$queryRaw<Array<{ leaseTokenHash: string }>>`
      SELECT "leaseTokenHash" FROM public."WorkflowTask" WHERE "id" = ${claimed.task.id}
    `
    assert.equal(storedTokenRows.length, 1)
    assert.notEqual(storedTokenRows[0]?.leaseTokenHash, claimed.leaseToken)
    let deeplyNestedResult: unknown = { leaf: 'x' }
    for (let depth = 0; depth < 10_000; depth += 1) deeplyNestedResult = [deeplyNestedResult]
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: deeplyNestedResult as never,
      now: claimTime,
    }), /maximum nesting depth/)
    const protoResult = JSON.parse('{"__proto__":{"polluted":true},"ordinary":1}')
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: protoResult as never,
      now: claimTime,
    }), /reserved __proto__ key/)
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      leaseMs: 10_000,
      now: claimTime,
    }), false, 'a renewal must strictly extend the existing lease')
    const renewedAt = new Date(claimTime.getTime() + 1_000)
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      leaseMs: 10_000,
      now: renewedAt,
    }), true, 'only a current lease can be extended')

    // Owners can request cancellation while a worker has a live lease.
    const cancellation = await requestTaskCancellation(ownerA, claimed.task.id)
    assert.equal(cancellation?.status, 'cancel_requested')
    assert.equal(await settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'succeeded',
      result: { shouldNotCommit: true },
      now: new Date(renewedAt.getTime() + 1_000),
    }), false, 'a worker cannot complete after cancellation was requested')
    assert.equal(await renewTaskLease({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      now: new Date(renewedAt.getTime() + 1_000),
    }), false, 'a worker cannot extend a cancellation request indefinitely')
    await assert.rejects(settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'cancelled',
      failureCode: 'worker_stopped',
      now: new Date(renewedAt.getTime() + 1_000),
    }), /Failure codes are only valid for failed outcomes/)
    assert.equal(await settleTask({
      taskId: claimed.task.id,
      leaseToken: claimed.leaseToken,
      workerRef: 'ci-worker-a',
      outcome: 'cancelled',
      now: new Date(renewedAt.getTime() + 1_000),
    }), true)
    assert.equal((await getTask(ownerA, claimed.task.id))?.status, 'cancelled')

    // Expired leases are fenced before requeue. A stale token cannot renew or
    // commit an outcome; the next claim receives a different lease token.
    const recoverable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_recovery'),
      idempotencyKey: fixtureId('recoverable'),
      payload: { action: 'recover_expired_lease' },
      maxAttempts: 2,
    })
    const recoveryClaimTime = new Date(Date.now() + 5_000)
    const firstLease = await claimNextTask({
      workerRef: 'ci-recovery-worker',
      taskTypes: [fixtureTaskType('test_recovery')],
      leaseMs: 10_000,
      now: recoveryClaimTime,
    })
    assert.ok(firstLease)
    assert.equal(firstLease.task.id, recoverable.task.id)
    const expiredAt = new Date(recoveryClaimTime.getTime() + 11_000)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: expiredAt,
    }), false, 'an expired lease cannot settle before recovery')
    assert.equal(await renewTaskLease({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      now: expiredAt,
    }), false, 'an expired lease cannot renew before recovery')
    const recovery = await recoverExpiredTasks({ now: expiredAt, taskTypes: [fixtureTaskType('test_recovery')] })
    assert.equal(recovery.requeued, 1)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: expiredAt,
    }), false)
    assert.equal(await renewTaskLease({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      now: expiredAt,
    }), false)

    const secondClaimTime = new Date(expiredAt.getTime() + 61_000)
    const secondLease = await claimNextTask({
      workerRef: 'ci-recovery-worker',
      taskTypes: [fixtureTaskType('test_recovery')],
      leaseMs: 10_000,
      now: secondClaimTime,
    })
    assert.ok(secondLease)
    assert.equal(secondLease.task.id, recoverable.task.id)
    assert.notEqual(secondLease.leaseToken, firstLease.leaseToken)
    assert.equal(await settleTask({
      taskId: recoverable.task.id,
      leaseToken: firstLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: { stale: true },
      now: secondClaimTime,
    }), false, 'the previous token remains fenced after a replacement claim')
    const mutableResult = { recovered: true }
    const pendingSettlement = settleTask({
      taskId: recoverable.task.id,
      leaseToken: secondLease.leaseToken,
      workerRef: 'ci-recovery-worker',
      outcome: 'succeeded',
      result: mutableResult,
      now: secondClaimTime,
    })
    mutableResult.recovered = false
    assert.equal(await pendingSettlement, true)
    const recoveredTask = await getTask(ownerA, recoverable.task.id)
    assert.equal(recoveredTask?.status, 'succeeded')
    assert.deepEqual(recoveredTask?.result, { recovered: true })

    // Each recovered task starts its own retry delay. The delayed row trigger
    // makes the second recovery transaction begin three seconds after the first.
    const slowRecoveryType = fixtureTaskType('test_per_task_recovery_delay')
    const slowRecoveryA = await createTask(ownerA, {
      taskType: slowRecoveryType,
      idempotencyKey: fixtureId('slow_recovery_a'),
      payload: { action: 'recover_a' },
      maxAttempts: 2,
    })
    const slowRecoveryB = await createTask(ownerA, {
      taskType: slowRecoveryType,
      idempotencyKey: fixtureId('slow_recovery_b'),
      payload: { action: 'recover_b' },
      maxAttempts: 2,
    })
    await claimWithShortLease(ownerA, slowRecoveryA.task.id, 'ci-slow-recovery-worker')
    await claimWithShortLease(ownerA, slowRecoveryB.task.id, 'ci-slow-recovery-worker')
    await new Promise((resolve) => setTimeout(resolve, 2_300))
    const slowRecoveryTotals = await withSlowTaskWrite(
      () => recoverExpiredTasks({ limit: 2, taskTypes: [slowRecoveryType] }),
      3,
    )
    assert.equal(slowRecoveryTotals.requeued, 2)
    const slowRecoveryAState = await getTask(ownerA, slowRecoveryA.task.id)
    const slowRecoveryBState = await getTask(ownerA, slowRecoveryB.task.id)
    assert.equal(slowRecoveryAState?.status, 'queued')
    assert.equal(slowRecoveryBState?.status, 'queued')
    assert.ok(
      slowRecoveryBState!.availableAt.getTime() - slowRecoveryAState!.availableAt.getTime() >= 2_500,
      'second recovery task receives a fresh retry-delay start',
    )

    // Worker-reported transient failures are retried with bounded attempts.
    const retryable = await createTask(ownerA, {
      taskType: fixtureTaskType('test_retryable_failure'),
      idempotencyKey: fixtureId('retryable'),
      payload: { action: 'retry_transient' },
      maxAttempts: 2,
    })
    const retryFirstAt = new Date(Date.now() + 5_000)
    const retryFirstLease = await claimNextTask({
      workerRef: 'ci-retry-worker',
      taskTypes: [fixtureTaskType('test_retryable_failure')],
      leaseMs: 10_000,
      now: retryFirstAt,
    })
    assert.ok(retryFirstLease)
    assert.equal(retryFirstLease.task.id, retryable.task.id)
    assert.equal(await settleTask({
      taskId: retryable.task.id,
      leaseToken: retryFirstLease.leaseToken,
      workerRef: 'ci-retry-worker',
      outcome: 'retryable_failure',
      failureCode: 'temporary_provider_unavailable',
      now: retryFirstAt,
    }), true)
    assert.equal((await getTask(ownerA, retryable.task.id))?.status, 'queued')
    const retrySecondAt = new Date(retryFirstAt.getTime() + 61_000)
    const retrySecondLease = await claimNextTask({
      workerRef: 'ci-retry-worker',
      taskTypes: [fixtureTaskType('test_retryable_failure')],
      leaseMs: 10_000,
      now: retrySecondAt,
    })
    assert.ok(retrySecondLease)
    assert.equal(retrySecondLease.task.id, retryable.task.id)
    assert.equal(await settleTask({
      taskId: retryable.task.id,
      leaseToken: retrySecondLease.leaseToken,
      workerRef: 'ci-retry-worker',
      outcome: 'retryable_failure',
      failureCode: 'temporary_provider_unavailable',
      now: retrySecondAt,
    }), true)
    assert.equal((await getTask(ownerA, retryable.task.id))?.status, 'failed')

    // Settlement snapshots the submitted outcome before the first async wait.
    const mutableOutcomeTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_mutable_outcome'),
      idempotencyKey: fixtureId('mutable_outcome'),
      payload: { action: 'snapshot_outcome' },
      maxAttempts: 3,
    })
    const mutableOutcomeClock = new Date(Date.now() + 5_000)
    const mutableOutcomeLease = await claimNextTask({
      workerRef: 'ci-mutable-outcome-worker',
      taskTypes: [fixtureTaskType('test_mutable_outcome')],
      leaseMs: 10_000,
      now: mutableOutcomeClock,
    })
    assert.ok(mutableOutcomeLease)
    assert.equal(mutableOutcomeLease.task.id, mutableOutcomeTask.task.id)
    const mutableSettlementInput: Parameters<typeof settleTask>[0] = {
      taskId: mutableOutcomeTask.task.id,
      leaseToken: mutableOutcomeLease.leaseToken,
      workerRef: 'ci-mutable-outcome-worker',
      outcome: 'failed',
      failureCode: 'submitted_failure',
      now: mutableOutcomeClock,
    }
    const pendingOutcomeSettlement = settleTask(mutableSettlementInput)
    mutableSettlementInput.outcome = 'succeeded'
    assert.equal(await pendingOutcomeSettlement, true)
    const mutableOutcomeSaved = await getTask(ownerA, mutableOutcomeTask.task.id)
    assert.equal(mutableOutcomeSaved?.status, 'failed')
    assert.equal(mutableOutcomeSaved?.failureCode, 'submitted_failure')

    // Exhaustion becomes an observable failure, never a permanently stuck row.
    const exhausted = await createTask(ownerA, {
      taskType: fixtureTaskType('test_exhaustion'),
      idempotencyKey: fixtureId('exhausted'),
      payload: { action: 'max_attempts' },
      maxAttempts: 1,
    })
    const exhaustedClaimTime = new Date(Date.now() + 5_000)
    const exhaustedLease = await claimNextTask({
      workerRef: 'ci-exhaustion-worker',
      taskTypes: [fixtureTaskType('test_exhaustion')],
      leaseMs: 10_000,
      now: exhaustedClaimTime,
    })
    assert.ok(exhaustedLease)
    assert.equal(exhaustedLease.task.id, exhausted.task.id)
    const exhaustedRecovery = await recoverExpiredTasks({
      now: new Date(exhaustedClaimTime.getTime() + 11_000),
      taskTypes: [fixtureTaskType('test_exhaustion')],
    })
    assert.equal(exhaustedRecovery.failed, 1)
    assert.equal((await getTask(ownerA, exhausted.task.id))?.status, 'failed')

    // Filtered recovery accepts the same 100-character task type contract as
    // task creation and claiming.
    const longTaskType = 'a'.repeat(65)
    const longTypeTask = await createTask(ownerA, {
      taskType: longTaskType,
      idempotencyKey: fixtureId('long_task_type'),
      payload: { action: 'recover_long_task_type' },
      maxAttempts: 1,
    })
    const longTypeClaimTime = new Date(Date.now() + 5_000)
    const longTypeClaim = await claimNextTask({
      workerRef: 'ci-long-task-type-worker',
      taskTypes: [longTaskType],
      leaseMs: 10_000,
      now: longTypeClaimTime,
    })
    assert.ok(longTypeClaim)
    assert.equal(longTypeClaim.task.id, longTypeTask.task.id)
    const longTypeRecovery = await recoverExpiredTasks({
      now: new Date(longTypeClaimTime.getTime() + 11_000),
      taskTypes: [longTaskType],
    })
    assert.equal(longTypeRecovery.failed, 1)

    // The database does not allow recovery to mark work failed while attempts
    // remain, nor can a worker forge "attempts exhausted" evidence early.
    const earlyFailureTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_early_failure'),
      idempotencyKey: fixtureId('early_failure'),
      payload: { action: 'permanent_failure_before_limit' },
      maxAttempts: 2,
    })
    const earlyFailureClock = new Date(Date.now() + 5_000)
    const earlyFailureLease = await claimNextTask({
      workerRef: 'ci-early-failure-worker',
      taskTypes: [fixtureTaskType('test_early_failure')],
      leaseMs: 10_000,
      now: earlyFailureClock,
    })
    assert.ok(earlyFailureLease)
    assert.equal(earlyFailureLease.task.id, earlyFailureTask.task.id)
    const earlyFailureExpiry = new Date(earlyFailureClock.getTime() + 11_000)
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
      // Recovery uses the internal worker role plus its dedicated recovery flag.
      // Without worker scope, RLS hides the row before the trigger is exercised.
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${earlyFailureExpiry.toISOString()}, true)`
      await tx.workflowTask.updateMany({
        where: { id: earlyFailureTask.task.id, status: 'running', version: 1 },
        data: {
          status: 'failed',
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          failureCode: 'forged_early_recovery_failure',
        },
      })
    }), /outcome requires its live lease or expired-lease recovery/)

    const earlyFailureTokenHash = createHash('sha256').update(earlyFailureLease.leaseToken).digest('hex')
    await assert.rejects(db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
      await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', ${earlyFailureTokenHash}, true)`
      await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${earlyFailureClock.toISOString()}, true)`
      await tx.workflowTask.updateMany({
        where: { id: earlyFailureTask.task.id, status: 'running', version: 1, leaseTokenHash: earlyFailureTokenHash },
        data: {
          status: 'failed',
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          failureCode: 'permanent_error',
        },
      })
      await tx.workflowTaskEvent.create({
        data: {
          taskId: earlyFailureTask.task.id,
          ownerUserId: ownerA,
          version: 2,
          eventType: 'task_attempts_exhausted',
          fromStatus: 'running',
          toStatus: 'failed',
          actorType: 'worker',
          actorRef: 'ci-early-failure-worker',
        },
      })
    }), /Attempts-exhausted evidence requires the maximum attempt count/)
    assert.equal(await settleTask({
      taskId: earlyFailureTask.task.id,
      leaseToken: earlyFailureLease.leaseToken,
      workerRef: 'ci-early-failure-worker',
      outcome: 'failed',
      failureCode: 'permanent_error',
      now: earlyFailureClock,
    }), true, 'a worker may report a genuine permanent failure before exhausting retries')

    // An expired worker cannot hold a cancellation open indefinitely.
    const expiringCancel = await createTask(ownerA, {
      taskType: fixtureTaskType('test_cancel_expiry'),
      idempotencyKey: fixtureId('cancel_expiry'),
      payload: { action: 'cancel_after_expiry' },
    })
    const cancelClaimTime = new Date(Date.now() + 5_000)
    const cancelLease = await claimNextTask({
      workerRef: 'ci-cancel-worker',
      taskTypes: [fixtureTaskType('test_cancel_expiry')],
      leaseMs: 10_000,
      now: cancelClaimTime,
    })
    assert.ok(cancelLease)
    assert.equal(cancelLease.task.id, expiringCancel.task.id)
    assert.equal((await requestTaskCancellation(ownerA, expiringCancel.task.id))?.status, 'cancel_requested')
    const cancelRecovery = await recoverExpiredTasks({
      now: new Date(cancelClaimTime.getTime() + 11_000),
      taskTypes: [fixtureTaskType('test_cancel_expiry')],
    })
    assert.equal(cancelRecovery.cancelled, 1)
    assert.equal((await getTask(ownerA, expiringCancel.task.id))?.status, 'cancelled')

    // A row-lock delay proves live worker lease expiry is checked by the
    // database at write time, not only against a JavaScript timestamp sampled
    // before the UPDATE reaches the row.
    const writeClockRenewTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_write_clock_renew'),
      idempotencyKey: fixtureId('write_clock_renew'),
      payload: { action: 'renew_after_expiry' },
      maxAttempts: 1,
    })
    const writeClockRenewToken = await claimWithShortLease(ownerA, writeClockRenewTask.task.id, 'ci-write-clock-renew')
    const renewStartedAt = Date.now()
    const renewedAfterExpiry = await withSlowTaskWrite(() => renewTaskLease({
      taskId: writeClockRenewTask.task.id,
      leaseToken: writeClockRenewToken,
      workerRef: 'ci-write-clock-renew',
      leaseMs: 10_000,
    }))
    assert.equal(renewedAfterExpiry, false)
    assert.ok(Date.now() - renewStartedAt >= 2_500, 'the write-delay trigger must run before the lease check')
    const renewExpiryRecovery = await recoverExpiredTasks({ now: new Date(), taskTypes: [fixtureTaskType('test_write_clock_renew')] })
    assert.equal(renewExpiryRecovery.failed, 1)
    assert.equal((await getTask(ownerA, writeClockRenewTask.task.id))?.status, 'failed')

    const writeClockSettleTask = await createTask(ownerA, {
      taskType: fixtureTaskType('test_write_clock_settle'),
      idempotencyKey: fixtureId('write_clock_settle'),
      payload: { action: 'settle_after_expiry' },
      maxAttempts: 1,
    })
    const writeClockSettleToken = await claimWithShortLease(ownerA, writeClockSettleTask.task.id, 'ci-write-clock-settle')
    const settleStartedAt = Date.now()
    const settledAfterExpiry = await withSlowTaskWrite(() => settleTask({
      taskId: writeClockSettleTask.task.id,
      leaseToken: writeClockSettleToken,
      workerRef: 'ci-write-clock-settle',
      outcome: 'succeeded',
      result: { shouldNotCommit: true },
    }))
    assert.equal(settledAfterExpiry, false)
    assert.ok(Date.now() - settleStartedAt >= 2_500, 'the write-delay trigger must run before the lease check')
    const settleExpiryRecovery = await recoverExpiredTasks({ now: new Date(), taskTypes: [fixtureTaskType('test_write_clock_settle')] })
    assert.equal(settleExpiryRecovery.failed, 1)
    assert.equal((await getTask(ownerA, writeClockSettleTask.task.id))?.status, 'failed')

    // Claims also check the lease against the database clock after any row-lock
    // wait. A deliberately slow UPDATE must not return an already-expired lease.
    const writeClockClaimTask = await createTask(ownerA, {
      taskType: 'test_write_clock_claim',
      idempotencyKey: fixtureId('write_clock_claim'),
      payload: { action: 'claim_after_expiry' },
      maxAttempts: 1,
    })
    // Give this deterministic test clock exactly two seconds of lease time
    // before the delayed UPDATE reaches PostgreSQL.
    await new Promise((resolve) => setTimeout(resolve, 9_000))
    const claimClock = new Date(Date.now() - 8_000)
    assert.ok(claimClock >= writeClockClaimTask.task.availableAt, 'the queued task is due under the controlled clock')
    await assert.rejects(withSlowTaskWrite(() => claimNextTask({
      workerRef: 'ci-write-clock-claim',
      taskTypes: ['test_write_clock_claim'],
      leaseMs: 10_000,
      now: claimClock,
    }), 3), /live lease/i)
    const unclaimedAfterDelay = await getTask(ownerA, writeClockClaimTask.task.id)
    assert.equal(unclaimedAfterDelay?.status, 'queued')
    assert.equal(unclaimedAfterDelay?.attemptCount, 0)

    // The row update sees a live lease, but the AFTER trigger delays commit
    // until expiry. The deferred constraint must roll back task and event.
    const commitClockTask = await createTask(ownerA, {
      taskType: 'test_write_clock_commit',
      idempotencyKey: fixtureId('write_clock_commit'),
      payload: { action: 'commit_after_expiry' },
      maxAttempts: 1,
    })
    await new Promise((resolve) => setTimeout(resolve, 9_000))
    const commitClock = new Date(Date.now() - 8_000)
    assert.ok(commitClock >= commitClockTask.task.availableAt)
    await assert.rejects(withSlowTaskWrite(() => claimNextTask({
      workerRef: 'ci-write-clock-commit',
      taskTypes: ['test_write_clock_commit'],
      leaseMs: 10_000,
      now: commitClock,
    }), 3, 'AFTER'), /workflow_task_claim_lease_expired_at_commit|commit/i)
    assert.equal((await getTask(ownerA, commitClockTask.task.id))?.status, 'queued')
    assert.equal((await getTask(ownerA, commitClockTask.task.id))?.attemptCount, 0)

    const recoveredClaim = await claimNextTask({
      workerRef: 'ci-write-clock-claim',
      taskTypes: ['test_write_clock_claim'],
      leaseMs: 10_000,
    })
    assert.ok(recoveredClaim, 'a later worker can claim the unchanged queued task')
    assert.equal(recoveredClaim.task.id, writeClockClaimTask.task.id)
    assert.equal(await settleTask({
      taskId: writeClockClaimTask.task.id,
      leaseToken: recoveredClaim.leaseToken,
      workerRef: 'ci-write-clock-claim',
      outcome: 'failed',
      failureCode: 'claim_delay_guard_test_complete',
    }), true)

    // Account deletion removes private coordination rows and their event rows
    // via FK cascade; the immutable-event trigger does not block account purge.
    const privateTask = await createTask(ownerDelete, {
      taskType: fixtureTaskType('test_account_deletion'),
      idempotencyKey: fixtureId('account_deletion'),
      payload: { action: 'delete_owner' },
    })
    const privateEvents = await getTaskEvents(ownerDelete, privateTask.task.id)
    assert.equal(privateEvents.length, 1)
    await db.user.delete({ where: { id: ownerDelete } })
    const remnants = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM public."WorkflowTask" WHERE "ownerUserId" = ${ownerDelete}
    `
    const eventRemnants = await db.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM public."WorkflowTaskEvent" WHERE "taskId" = ${privateTask.task.id}
    `
    assert.equal(Number(remnants[0]?.count ?? -1), 0)
    assert.equal(Number(eventRemnants[0]?.count ?? -1), 0)

    console.log('Tenant-safe workflow task lifecycle checks passed.')
  })
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
