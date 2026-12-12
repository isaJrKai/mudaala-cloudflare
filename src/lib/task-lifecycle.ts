import { createHash, randomBytes } from 'node:crypto'
import { Prisma, type WorkflowTask } from '@prisma/client'
import { db } from '@/lib/db'

const DEFAULT_MAX_ATTEMPTS = 3
const MAX_ATTEMPTS = 10
const DEFAULT_LEASE_MS = 60_000
const MIN_LEASE_MS = 10_000
const MAX_LEASE_MS = 5 * 60_000
const CLAIM_SCAN_LIMIT = 8
const MAX_PAYLOAD_BYTES = 64 * 1024
const MAX_RESULT_BYTES = 64 * 1024
const MAX_JSON_DEPTH = 64

export type TaskStatus = 'queued' | 'running' | 'cancel_requested' | 'succeeded' | 'failed' | 'cancelled'
export type TaskActorType = 'user' | 'worker' | 'system'
export type TaskPayload = Prisma.InputJsonObject
export type TaskResult = Prisma.InputJsonObject

export class TaskIdempotencyConflictError extends Error {
  constructor() {
    super('The idempotency key is already bound to a different task payload')
    this.name = 'TaskIdempotencyConflictError'
  }
}

export class TaskStateConflictError extends Error {
  constructor(message = 'The task changed before the requested transition could be committed') {
    super(message)
    this.name = 'TaskStateConflictError'
  }
}

export interface CreateTaskInput {
  taskType: string
  idempotencyKey: string
  payload: TaskPayload
  contractVersion?: number
  maxAttempts?: number
}

export type OwnerVisibleTask = Omit<WorkflowTask, 'leaseTokenHash'> & { leaseTokenHash?: never }

export interface ClaimedTask {
  task: OwnerVisibleTask
  leaseToken: string
}

export interface ClaimOptions {
  workerRef: string
  taskTypes?: readonly string[]
  leaseMs?: number
  now?: Date
}

export interface SettleTaskInput {
  taskId: string
  leaseToken: string
  workerRef: string
  outcome: 'succeeded' | 'failed' | 'retryable_failure' | 'cancelled'
  result?: TaskResult
  failureCode?: string
  now?: Date
}

function assertNonEmpty(value: string, label: string, max: number): string {
  const normalized = value.trim()
  if (!normalized || normalized.length > max) throw new TypeError(`${label} must contain 1-${max} characters`)
  return normalized
}

function canonicalJson(value: unknown, maxBytes: number, label = 'Task JSON'): string {
  let bytes = 0
  const emit = (part: string): string => {
    bytes += Buffer.byteLength(part, 'utf8')
    if (bytes > maxBytes) throw new RangeError(`${label} exceeds 64 KiB`)
    return part
  }
  const emitString = (value: string): string => {
    // Reject clearly oversized strings before JSON.stringify allocates their escaped representation.
    if (value.length + 2 > maxBytes - bytes) throw new RangeError(`${label} exceeds 64 KiB`)
    return emit(JSON.stringify(value))
  }
  const visit = (item: unknown, depth = 0): string => {
    if (depth > MAX_JSON_DEPTH) throw new RangeError(`${label} exceeds maximum nesting depth of ${MAX_JSON_DEPTH}`)
    if (item === null || typeof item === 'boolean') return emit(JSON.stringify(item))
    if (typeof item === 'string') return emitString(item)
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) throw new TypeError('Task payload numbers must be finite')
      return emit(JSON.stringify(item))
    }
    if (Array.isArray(item)) {
      const parts = [emit('[')]
      for (let i = 0; i < item.length; i += 1) {
        if (i) parts.push(emit(','))
        parts.push(visit(item[i], depth + 1))
      }
      parts.push(emit(']'))
      return parts.join('')
    }
    if (typeof item === 'object' && item !== null) {
      const prototype = Object.getPrototypeOf(item)
      if (prototype !== Object.prototype && prototype !== null) {
        throw new TypeError('Task payload must contain only plain JSON objects')
      }
      const record = item as Record<string, unknown>
      const keys = Object.keys(record)
      if (bytes + Math.max(2, keys.length * 5 + 1) > maxBytes) {
        throw new RangeError(`${label} exceeds 64 KiB`)
      }
      keys.sort()
      const parts = [emit('{')]
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i]
        if (key === '__proto__') throw new TypeError('Task JSON cannot contain the reserved __proto__ key')
        if (record[key] === undefined) throw new TypeError('Task payload cannot contain undefined values')
        if (i) parts.push(emit(','))
        parts.push(emitString(key), emit(':'), visit(record[key], depth + 1))
      }
      parts.push(emit('}'))
      return parts.join('')
    }
    throw new TypeError('Task payload must be JSON-serializable')
  }
  return visit(value, 0)
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function hashLeaseToken(token: string): string {
  return sha256(token)
}

function leaseDuration(value: number | undefined): number {
  const duration = value ?? DEFAULT_LEASE_MS
  if (!Number.isSafeInteger(duration) || duration < MIN_LEASE_MS || duration > MAX_LEASE_MS) {
    throw new RangeError(`Task lease must be between 10000 and ${MAX_LEASE_MS} milliseconds`)
  }
  return duration
}

function retryDelayMs(attemptCount: number): number {
  return Math.min(60_000 * (2 ** Math.max(0, attemptCount - 1)), 60 * 60_000)
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

function ownerVisible(task: WorkflowTask): OwnerVisibleTask {
  const { leaseTokenHash: _leaseTokenHash, ...visible } = task
  void _leaseTokenHash
  return visible
}

function terminal(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

// Internal persistence boundary only: callers must derive ownerUserId from
// the authenticated server-side session, never from request payloads. This
// module does not authenticate a caller or establish business membership.
async function inOwnerScope<T>(ownerUserId: string, callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const owner = assertNonEmpty(ownerUserId, 'Authenticated owner', 128)
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
    await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', ${owner}, true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_worker', '', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', '', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', '', true)`
    return callback(tx)
  })
}

async function inWorkerScope<T>(
  callback: (tx: Prisma.TransactionClient, scopeNow: Date) => Promise<T>,
  now?: Date,
  recovery = false,
  useDatabaseClockForLiveLease = false,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE mudaala_runtime`
    await tx.$queryRaw`SELECT set_config('mudaala.actor_user_id', '', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_worker', 'true', true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_recovery', ${recovery ? 'true' : ''}, true)`
    await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', '', true)`
    const databaseClock = useDatabaseClockForLiveLease && !now
      ? (await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS "now"`)[0]?.now
      : undefined
    const scopeNow = now ?? databaseClock ?? new Date()
    const taskNow = useDatabaseClockForLiveLease && !now ? '' : scopeNow.toISOString()
    await tx.$queryRaw`SELECT set_config('mudaala.task_now', ${taskNow}, true)`
    return callback(tx, scopeNow)
  })
}

function isLeaseExpiredAtWrite(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const metadata = (error as Error & { meta?: { code?: string; message?: string } }).meta
  return error.message.includes('workflow_task_lease_expired_at_write')
    || metadata?.message?.includes('workflow_task_lease_expired_at_write') === true
    || metadata?.code === 'P0001'
}

async function appendEvent(
  tx: Prisma.TransactionClient,
  input: {
    taskId: string
    ownerUserId: string
    version: number
    eventType: string
    fromStatus: string | null
    toStatus: string
    actorType: TaskActorType
    actorRef: string | null
    reasonCode?: string
    details?: Prisma.InputJsonObject
  },
): Promise<void> {
  await tx.workflowTaskEvent.create({
    data: {
      ...input,
      reasonCode: input.reasonCode,
      details: input.details,
    },
  })
}

/** Owner and submitter are derived from the verified server-side actor, never the request body. */
export async function createTask(actorUserId: string, input: CreateTaskInput): Promise<{ task: OwnerVisibleTask; created: boolean }> {
  const actor = assertNonEmpty(actorUserId, 'Authenticated actor', 128)
  const taskType = assertNonEmpty(input.taskType, 'Task type', 100)
  if (!/^[a-z][a-z0-9_]{0,99}$/.test(taskType)) throw new TypeError('Task type must be a lowercase identifier')
  const idempotencyKey = assertNonEmpty(input.idempotencyKey, 'Idempotency key', 160)
  const contractVersion = input.contractVersion ?? 1
  const maxAttempts = input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS
  if (!Number.isSafeInteger(contractVersion) || contractVersion < 1 || contractVersion > 100) {
    throw new RangeError('Task contract version must be an integer between 1 and 100')
  }
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ATTEMPTS) {
    throw new RangeError(`Task maxAttempts must be between 1 and ${MAX_ATTEMPTS}`)
  }

  const canonicalPayload = canonicalJson(input.payload, MAX_PAYLOAD_BYTES, 'Task payload')
  const payloadSnapshot = JSON.parse(canonicalPayload) as TaskPayload
  const payloadHash = sha256(canonicalPayload)
  try {
    return await inOwnerScope(actor, async (tx) => {
    const existing = await tx.workflowTask.findUnique({
      where: { ownerUserId_taskType_idempotencyKey: { ownerUserId: actor, taskType, idempotencyKey } },
    })
    if (existing) {
      if (existing.payloadHash !== payloadHash || existing.contractVersion !== contractVersion || existing.maxAttempts !== maxAttempts) {
        throw new TaskIdempotencyConflictError()
      }
      return { task: ownerVisible(existing), created: false }
    }

    const task = await tx.workflowTask.create({
      data: {
        ownerUserId: actor,
        submittedByUserId: actor,
        taskType,
        contractVersion,
        payload: payloadSnapshot,
        payloadHash,
        idempotencyKey,
        maxAttempts,
        status: 'queued',
        version: 0,
      },
    })
    await appendEvent(tx, {
      taskId: task.id,
      ownerUserId: actor,
      version: 0,
      eventType: 'task_created',
      fromStatus: null,
      toStatus: 'queued',
      actorType: 'user',
      actorRef: actor,
    })
      return { task: ownerVisible(task), created: true }
    })
  } catch (error) {
    // Concurrent identical submissions can both miss the initial lookup. The
    // unique owner/type/key index chooses one winner; the loser re-reads and
    // returns that same task only when the payload binding matches.
    if (!isUniqueConstraintError(error)) throw error
    const replay = await inOwnerScope(actor, (tx) => tx.workflowTask.findUnique({
      where: { ownerUserId_taskType_idempotencyKey: { ownerUserId: actor, taskType, idempotencyKey } },
    }))
    if (!replay) throw error
    if (replay.payloadHash !== payloadHash || replay.contractVersion !== contractVersion || replay.maxAttempts !== maxAttempts) {
      throw new TaskIdempotencyConflictError()
    }
    return { task: ownerVisible(replay), created: false }
  }
}

/** Foreign-owner IDs intentionally resolve as not-found. */
export async function getTask(actorUserId: string, taskId: string): Promise<OwnerVisibleTask | null> {
  const owner = assertNonEmpty(actorUserId, 'Authenticated owner', 128)
  return inOwnerScope(owner, async (tx) => {
    const task = await tx.workflowTask.findFirst({ where: { id: taskId, ownerUserId: owner } })
    return task ? ownerVisible(task) : null
  })
}

/** List a bounded page of one owner's tasks for a known internal task type. */
export async function listOwnerTasks(
  actorUserId: string,
  taskType: string,
  limit = 10,
): Promise<OwnerVisibleTask[]> {
  const owner = assertNonEmpty(actorUserId, 'Authenticated owner', 128)
  const type = assertNonEmpty(taskType, 'Task type', 100)
  if (!/^[a-z][a-z0-9_]{0,99}$/.test(type)) throw new TypeError('Task type must be a lowercase identifier')
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    throw new RangeError('Task list limit must be between 1 and 50')
  }
  return inOwnerScope(owner, async (tx) => {
    const tasks = await tx.workflowTask.findMany({
      where: { ownerUserId: owner, taskType: type },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    })
    return tasks.map(ownerVisible)
  })
}

/** Owner-visible transition history. Foreign task IDs intentionally return an empty list. */
export async function getTaskEvents(actorUserId: string, taskId: string) {
  const owner = assertNonEmpty(actorUserId, 'Authenticated owner', 128)
  return inOwnerScope(owner, async (tx) => {
    const task = await tx.workflowTask.findFirst({
      where: { id: taskId, ownerUserId: owner },
      select: { id: true },
    })
    if (!task) return []
    return tx.workflowTaskEvent.findMany({
      where: { taskId, ownerUserId: owner },
      orderBy: { version: 'asc' },
    })
  })
}

/** An owner may cancel queued work immediately or request cancellation during a live lease. */
export async function requestTaskCancellation(actorUserId: string, taskId: string): Promise<OwnerVisibleTask | null> {
  const owner = assertNonEmpty(actorUserId, 'Authenticated owner', 128)
  return inOwnerScope(owner, async (tx) => {
    const current = await tx.workflowTask.findFirst({ where: { id: taskId, ownerUserId: owner } })
    if (!current) return null
    if (terminal(current.status) || current.status === 'cancel_requested') return ownerVisible(current)
    if (current.status !== 'queued' && current.status !== 'running') return ownerVisible(current)

    const nextStatus = current.status === 'queued' ? 'cancelled' : 'cancel_requested'
    const changed = await tx.workflowTask.updateMany({
      where: { id: current.id, ownerUserId: owner, status: current.status, version: current.version },
      data: {
        status: nextStatus,
        version: { increment: 1 },
        cancelRequestedAt: new Date(),
      },
    })
    if (changed.count !== 1) {
      const latest = await tx.workflowTask.findFirst({ where: { id: taskId, ownerUserId: owner } })
      if (latest && (latest.status === 'cancel_requested' || latest.status === 'cancelled')) return ownerVisible(latest)
      throw new TaskStateConflictError()
    }
    const updated = await tx.workflowTask.findUniqueOrThrow({ where: { id: current.id } })
    await appendEvent(tx, {
      taskId: updated.id,
      ownerUserId: owner,
      version: updated.version,
      eventType: nextStatus === 'cancelled' ? 'task_cancelled_before_claim' : 'cancellation_requested',
      fromStatus: current.status,
      toStatus: updated.status,
      actorType: 'user',
      actorRef: owner,
    })
    return ownerVisible(updated)
  })
}

/** Claims start after connection acquisition; the 10 s minimum exceeds Prisma's 5 s interactive-transaction timeout. */
export async function claimNextTask(options: ClaimOptions): Promise<ClaimedTask | null> {
  const workerRef = assertNonEmpty(options.workerRef, 'Worker reference', 160)
  if (options.taskTypes && options.taskTypes.length === 0) return null
  const taskTypes = options.taskTypes?.map((value) => assertNonEmpty(value, 'Task type', 100))
  const duration = leaseDuration(options.leaseMs)

  return inWorkerScope(async (tx, now) => {
    const expiresAt = new Date(now.getTime() + duration)
    for (let scan = 0; scan < CLAIM_SCAN_LIMIT; scan += 1) {
      const candidates = await tx.workflowTask.findMany({
        where: {
          status: 'queued',
          availableAt: { lte: now },
          attemptCount: { lt: MAX_ATTEMPTS },
          ...(taskTypes ? { taskType: { in: taskTypes } } : {}),
        },
        orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: CLAIM_SCAN_LIMIT,
      })
      const candidate = candidates.find((task) => task.attemptCount < task.maxAttempts)
      if (!candidate) return null

      const leaseToken = randomBytes(32).toString('hex')
      const changed = await tx.workflowTask.updateMany({
        where: {
          id: candidate.id,
          status: 'queued',
          version: candidate.version,
          availableAt: { lte: now },
          attemptCount: { lt: candidate.maxAttempts },
        },
        data: {
          status: 'running',
          version: { increment: 1 },
          attemptCount: { increment: 1 },
          failureCode: null,
          leaseTokenHash: hashLeaseToken(leaseToken),
          leaseExpiresAt: expiresAt,
        },
      })
      if (changed.count !== 1) continue

      const task = await tx.workflowTask.findUniqueOrThrow({ where: { id: candidate.id } })
      await appendEvent(tx, {
        taskId: task.id,
        ownerUserId: task.ownerUserId,
        version: task.version,
        eventType: 'task_claimed',
        fromStatus: 'queued',
        toStatus: 'running',
        actorType: 'worker',
        actorRef: workerRef,
        details: { attemptCount: task.attemptCount },
      })
      return { task: ownerVisible(task), leaseToken }
    }
    return null
  }, options.now)
}

/** Only the current, unexpired lease can renew. Every renewal is versioned evidence. */
export async function renewTaskLease(input: {
  taskId: string
  leaseToken: string
  workerRef: string
  leaseMs?: number
  now?: Date
}): Promise<boolean> {
  const workerRef = assertNonEmpty(input.workerRef, 'Worker reference', 160)
  const duration = leaseDuration(input.leaseMs)
  const tokenHash = hashLeaseToken(assertNonEmpty(input.leaseToken, 'Lease token', 128))

  try {
    return await inWorkerScope(async (tx, now) => {
      const expiresAt = new Date(now.getTime() + duration)
      const current = await tx.workflowTask.findUnique({ where: { id: input.taskId } })
      if (!current || current.status !== 'running') return false
      if (current.leaseTokenHash !== tokenHash || !current.leaseExpiresAt || current.leaseExpiresAt <= now) return false
      if (expiresAt <= current.leaseExpiresAt) return false
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', ${tokenHash}, true)`

      const changed = await tx.workflowTask.updateMany({
        where: {
          id: current.id,
          status: current.status,
          version: current.version,
          leaseTokenHash: tokenHash,
          leaseExpiresAt: { gt: now },
        },
        data: { leaseExpiresAt: expiresAt, version: { increment: 1 } },
      })
      if (changed.count !== 1) return false
      const updated = await tx.workflowTask.findUniqueOrThrow({ where: { id: current.id } })
      await appendEvent(tx, {
        taskId: updated.id,
        ownerUserId: updated.ownerUserId,
        version: updated.version,
        eventType: 'lease_renewed',
        fromStatus: current.status,
        toStatus: updated.status,
        actorType: 'worker',
        actorRef: workerRef,
      })
      return true
    }, input.now, false, true)
  } catch (error) {
    if (isLeaseExpiredAtWrite(error)) return false
    throw error
  }
}

/** Commit one worker outcome, or schedule a bounded transient retry. */
export async function settleTask(input: SettleTaskInput): Promise<boolean> {
  const outcome = input.outcome
  const taskId = assertNonEmpty(input.taskId, 'Task ID', 128)
  const workerRef = assertNonEmpty(input.workerRef, 'Worker reference', 160)
  const tokenHash = hashLeaseToken(assertNonEmpty(input.leaseToken, 'Lease token', 128))
  const failureCode = input.failureCode ? assertNonEmpty(input.failureCode, 'Failure code', 80) : undefined
  if (failureCode && outcome !== 'failed' && outcome !== 'retryable_failure') {
    throw new TypeError('Failure codes are only valid for failed outcomes')
  }
  const resultSnapshot = input.result === undefined
    ? undefined
    : JSON.parse(canonicalJson(input.result, MAX_RESULT_BYTES, 'Task result')) as TaskResult

  try {
    return await inWorkerScope(async (tx, now) => {
      const current = await tx.workflowTask.findUnique({ where: { id: taskId } })
      if (!current || (current.status !== 'running' && current.status !== 'cancel_requested')) return false
      if (current.leaseTokenHash !== tokenHash || !current.leaseExpiresAt || current.leaseExpiresAt <= now) return false
      if (current.status === 'cancel_requested' && outcome !== 'cancelled') return false
      if (outcome === 'cancelled' && current.status !== 'cancel_requested') return false
      await tx.$queryRaw`SELECT set_config('mudaala.task_lease_token_hash', ${tokenHash}, true)`
      if ((outcome === 'failed' || outcome === 'retryable_failure') && !failureCode) {
        throw new TypeError('A classified failure code is required for failed outcomes')
      }

      let nextStatus: TaskStatus
      let eventType: string
      let availableAt: Date | undefined
      if (outcome === 'succeeded') {
        nextStatus = 'succeeded'
        eventType = 'task_succeeded'
      } else if (outcome === 'cancelled') {
        nextStatus = 'cancelled'
        eventType = 'task_cancelled'
      } else if (outcome === 'failed') {
        nextStatus = 'failed'
        eventType = 'task_failed'
      } else if (current.attemptCount < current.maxAttempts) {
        nextStatus = 'queued'
        eventType = 'task_retry_scheduled'
        availableAt = new Date(now.getTime() + retryDelayMs(current.attemptCount))
      } else {
        nextStatus = 'failed'
        eventType = 'task_attempts_exhausted'
      }

      const changed = await tx.workflowTask.updateMany({
        where: {
          id: current.id,
          status: current.status,
          version: current.version,
          leaseTokenHash: tokenHash,
          leaseExpiresAt: { gt: now },
        },
        data: {
          status: nextStatus,
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          ...(availableAt ? { availableAt } : {}),
          ...(outcome === 'succeeded' && resultSnapshot !== undefined ? { result: resultSnapshot } : {}),
          ...((outcome === 'failed' || outcome === 'retryable_failure') && failureCode ? { failureCode } : {}),
        },
      })
      if (changed.count !== 1) return false
      const updated = await tx.workflowTask.findUniqueOrThrow({ where: { id: current.id } })
      await appendEvent(tx, {
        taskId: updated.id,
        ownerUserId: updated.ownerUserId,
        version: updated.version,
        eventType,
        fromStatus: current.status,
        toStatus: updated.status,
        actorType: 'worker',
        actorRef: workerRef,
        reasonCode: failureCode,
        details: {
          attemptCount: updated.attemptCount,
          ...(availableAt ? { retryAt: availableAt.toISOString() } : {}),
        },
      })
      return true
    }, input.now, false, true)
  } catch (error) {
    if (isLeaseExpiredAtWrite(error)) return false
    throw error
  }
}

/** Recover expired leases one task per transaction so batches cannot exceed the interactive-transaction deadline. */
export async function recoverExpiredTasks(input: { limit?: number; now?: Date; taskTypes?: string[] } = {}): Promise<{
  requeued: number
  cancelled: number
  failed: number
}> {
  const limit = input.limit ?? 50
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Recovery limit must be between 1 and 100')
  const taskTypes = input.taskTypes?.map((taskType) => {
    const normalized = assertNonEmpty(taskType, 'Task type', 100)
    if (!/^[a-z][a-z0-9_]{0,99}$/.test(normalized)) throw new TypeError('Task type must be a lowercase identifier')
    return normalized
  })
  if (taskTypes && taskTypes.length === 0) throw new TypeError('Recovery task types cannot be empty')
  const sweepStart = input.now ?? await inWorkerScope(async (_tx, databaseNow) => databaseNow, undefined, true, true)
  const totals = { requeued: 0, cancelled: 0, failed: 0 }

  for (let scanned = 0; scanned < limit; scanned += 1) {
    const outcome = await inWorkerScope(async (tx, taskNow) => {
      const current = await tx.workflowTask.findFirst({
        where: {
          status: { in: ['running', 'cancel_requested'] },
          ...(taskTypes ? { taskType: { in: taskTypes } } : {}),
          leaseExpiresAt: { lte: sweepStart },
        },
        orderBy: [{ leaseExpiresAt: 'asc' }, { id: 'asc' }],
      })
      if (!current) return null

      const nextStatus: TaskStatus = current.status === 'cancel_requested'
        ? 'cancelled'
        : current.attemptCount >= current.maxAttempts
          ? 'failed'
          : 'queued'
      // Each task's retry delay starts from its own recovery transaction.
      const retryStart = input.now
        ?? (await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS "now"`)[0]?.now
        ?? taskNow
      const availableAt = nextStatus === 'queued'
        ? new Date(retryStart.getTime() + retryDelayMs(current.attemptCount))
        : undefined
      const changed = await tx.workflowTask.updateMany({
        where: {
          id: current.id,
          status: current.status,
          version: current.version,
          ...(taskTypes ? { taskType: { in: taskTypes } } : {}),
          leaseExpiresAt: { lte: sweepStart },
        },
        data: {
          status: nextStatus,
          version: { increment: 1 },
          leaseTokenHash: null,
          leaseExpiresAt: null,
          ...(availableAt ? { availableAt } : {}),
          ...(nextStatus === 'failed' ? { failureCode: 'lease_expired_attempts_exhausted' } : nextStatus === 'queued' ? { failureCode: 'lease_expired_recovered' } : {}),
        },
      })
      if (changed.count !== 1) return 'skipped' as const
      const updated = await tx.workflowTask.findUniqueOrThrow({ where: { id: current.id } })
      await appendEvent(tx, {
        taskId: updated.id,
        ownerUserId: updated.ownerUserId,
        version: updated.version,
        eventType: nextStatus === 'queued' ? 'lease_expired_recovered' : nextStatus === 'cancelled' ? 'expired_cancel_completed' : 'lease_expired_failed',
        fromStatus: current.status,
        toStatus: updated.status,
        actorType: 'system',
        actorRef: 'lease-recovery',
        reasonCode: updated.failureCode ?? undefined,
        details: { attemptCount: updated.attemptCount },
      })
      return nextStatus
    }, sweepStart, true)

    if (outcome === null) break
    if (outcome === 'queued') totals.requeued += 1
    else if (outcome === 'cancelled') totals.cancelled += 1
    else if (outcome === 'failed') totals.failed += 1
  }
  return totals
}
