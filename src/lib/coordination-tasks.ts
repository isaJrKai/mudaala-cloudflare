import { createHash, randomBytes } from 'node:crypto'
import type { CoordinationTask, Prisma } from '@prisma/client'
import { db } from '@/lib/db'

const MAX_PAYLOAD_BYTES = 32 * 1024
const DEFAULT_LEASE_MS = 30_000
const MAX_LEASE_MS = 5 * 60_000

export type CoordinationFailureKind = 'TRANSIENT' | 'PERMANENT' | 'UNKNOWN'

export class CoordinationTaskError extends Error {
  constructor(
    message: string,
    readonly code: 'INVALID_INPUT' | 'IDEMPOTENCY_CONFLICT' | 'LEASE_CONFLICT' | 'TASK_CONFLICT',
  ) {
    super(message)
    this.name = 'CoordinationTaskError'
  }
}

export interface CreateCoordinationTaskInput {
  /** Must come from the authenticated Mudaala session, never request JSON or model output. */
  ownerId: string
  taskType: string
  contractVersion?: number
  idempotencyKey: string
  payload: unknown
  maxAttempts?: number
}

export interface ClaimCoordinationTaskInput {
  /** Must be derived from the trusted owner-scoped execution context. */
  ownerId: string
  taskId: string
  leaseMs?: number
  now?: Date
}

export interface LeasedCoordinationTask {
  task: CoordinationTask
  /** Raw token is returned once to the claimant. Only its SHA-256 digest is persisted. */
  leaseToken: string
}

function requireNonEmpty(value: string, field: string, maxLength: number): string {
  const normalized = value.trim()
  if (!normalized || normalized.length > maxLength) {
    throw new CoordinationTaskError(field + ' is invalid', 'INVALID_INPUT')
  }
  return normalized
}

function canonicalJson(value: unknown, depth = 0): unknown {
  if (depth > 16) throw new CoordinationTaskError('Task JSON is too deeply nested', 'INVALID_INPUT')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new CoordinationTaskError('Task JSON numbers must be finite', 'INVALID_INPUT')
    return value
  }
  if (Array.isArray(value)) return value.map((item) => canonicalJson(item, depth + 1))
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const output: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new CoordinationTaskError('Task JSON contains a reserved key', 'INVALID_INPUT')
      }
      if (/(password|secret|token|credential|authorization|cookie|session|bearer|api.?key|private.?key)/i.test(key)) {
        throw new CoordinationTaskError('Task JSON must not contain credentials or bearer material', 'INVALID_INPUT')
      }
      output[key] = canonicalJson((value as Record<string, unknown>)[key], depth + 1)
    }
    return output
  }
  throw new CoordinationTaskError('Task payload must contain JSON values only', 'INVALID_INPUT')
}

function canonicalJsonObject(value: unknown): Prisma.InputJsonValue {
  const normalized = canonicalJson(value)
  if (!normalized || typeof normalized !== 'object' || Array.isArray(normalized)) {
    throw new CoordinationTaskError('Task payload and result must be JSON objects', 'INVALID_INPUT')
  }
  return normalized as Prisma.InputJsonValue
}

function serializedJson(value: unknown): string {
  const serialized = JSON.stringify(value)
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new CoordinationTaskError('Task payload exceeds 32 KB', 'INVALID_INPUT')
  }
  return serialized
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function leaseTokenHash(token: string): string {
  return sha256(token)
}

function validateOwnerId(ownerId: string): string {
  return requireNonEmpty(ownerId, 'ownerId', 128)
}

function validateTaskType(taskType: string): string {
  const value = requireNonEmpty(taskType, 'taskType', 80)
  if (!/^[A-Z][A-Z0-9_]*$/.test(value)) {
    throw new CoordinationTaskError('taskType must be an uppercase domain capability name', 'INVALID_INPUT')
  }
  return value
}

function validateLeaseMs(leaseMs: number | undefined): number {
  const value = leaseMs ?? DEFAULT_LEASE_MS
  if (!Number.isInteger(value) || value < 5_000 || value > MAX_LEASE_MS) {
    throw new CoordinationTaskError('Lease must be between 5 seconds and 5 minutes', 'INVALID_INPUT')
  }
  return value
}

async function withOwnerTransaction<T>(
  ownerIdInput: string,
  handler: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const ownerId = validateOwnerId(ownerIdInput)
  return db.$transaction(async (tx) => {
    // Transaction-local scope cannot leak when Hyperdrive reuses the connection.
    await tx.$queryRawUnsafe<Array<{ set_config: string }>>(
      "SELECT set_config('app.mudaala_owner_id', $1, true)",
      ownerId,
    )
    return handler(tx)
  })
}

async function findTaskForOwner(
  tx: Prisma.TransactionClient,
  ownerId: string,
  taskId: string,
): Promise<CoordinationTask | null> {
  return tx.coordinationTask.findFirst({ where: { id: taskId, ownerId } })
}

async function findTaskByIdempotencyKey(
  ownerId: string,
  idempotencyKey: string,
): Promise<CoordinationTask | null> {
  return withOwnerTransaction(ownerId, (tx) =>
    tx.coordinationTask.findUnique({ where: { ownerId_idempotencyKey: { ownerId, idempotencyKey } } }),
  )
}

function assertSameIdempotentRequest(
  task: CoordinationTask,
  taskType: string,
  contractVersion: number,
  payloadHash: string,
): CoordinationTask {
  if (task.taskType !== taskType || task.contractVersion !== contractVersion || task.payloadHash !== payloadHash) {
    throw new CoordinationTaskError(
      'This idempotency key was already used for a different task request',
      'IDEMPOTENCY_CONFLICT',
    )
  }
  return task
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error as { code?: string }).code === 'P2002'
}

export async function createCoordinationTask(input: CreateCoordinationTaskInput): Promise<CoordinationTask> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskType = validateTaskType(input.taskType)
  const contractVersion = input.contractVersion ?? 1
  const maxAttempts = input.maxAttempts ?? 3
  const idempotencyKey = requireNonEmpty(input.idempotencyKey, 'idempotencyKey', 128)

  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
    throw new CoordinationTaskError('idempotencyKey must be 8–128 safe characters', 'INVALID_INPUT')
  }
  if (!Number.isInteger(contractVersion) || contractVersion < 1 || contractVersion > 1000) {
    throw new CoordinationTaskError('contractVersion is invalid', 'INVALID_INPUT')
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    throw new CoordinationTaskError('maxAttempts must be between 1 and 10', 'INVALID_INPUT')
  }

  const payload = canonicalJsonObject(input.payload ?? {})
  const payloadString = serializedJson(payload)
  const payloadHash = sha256(taskType + '\n' + contractVersion + '\n' + maxAttempts + '\n' + payloadString)
  const existing = await findTaskByIdempotencyKey(ownerId, idempotencyKey)
  if (existing) return assertSameIdempotentRequest(existing, taskType, contractVersion, payloadHash)

  try {
    return await withOwnerTransaction(ownerId, async (tx) => {
      const task = await tx.coordinationTask.create({
        data: {
          ownerId,
          submittedByUserId: ownerId,
          taskType,
          contractVersion,
          payload,
          payloadHash,
          idempotencyKey,
          maxAttempts,
        },
      })
      await tx.coordinationTaskEvent.create({
        data: {
          taskId: task.id,
          ownerId,
          eventType: 'CREATED',
          actorType: 'OWNER',
          toStatus: 'QUEUED',
          version: 0,
          details: { taskType, contractVersion },
        },
      })
      return task
    })
  } catch (error) {
    // Concurrent identical requests can race on the owner-scoped unique key.
    if (!isUniqueViolation(error)) throw error
    const winner = await findTaskByIdempotencyKey(ownerId, idempotencyKey)
    if (!winner) throw error
    return assertSameIdempotentRequest(winner, taskType, contractVersion, payloadHash)
  }
}

export async function claimCoordinationTask(input: ClaimCoordinationTaskInput): Promise<LeasedCoordinationTask | null> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskId = requireNonEmpty(input.taskId, 'taskId', 128)
  const leaseMs = validateLeaseMs(input.leaseMs)
  const now = input.now ?? new Date()
  const token = randomBytes(32).toString('hex')
  const tokenHash = leaseTokenHash(token)
  const leaseExpiresAt = new Date(now.getTime() + leaseMs)

  const task = await withOwnerTransaction(ownerId, async (tx) => {
    const queued = await findTaskForOwner(tx, ownerId, taskId)
    if (!queued || queued.status !== 'QUEUED' || queued.attemptCount >= queued.maxAttempts) return null

    const claimed = await tx.coordinationTask.updateMany({
      where: {
        id: taskId,
        ownerId,
        status: 'QUEUED',
        version: queued.version,
        attemptCount: queued.attemptCount,
      },
      data: {
        status: 'RUNNING',
        version: { increment: 1 },
        attemptCount: { increment: 1 },
        leaseTokenHash: tokenHash,
        leaseExpiresAt,
      },
    })
    if (claimed.count !== 1) return null

    const attemptNumber = queued.attemptCount + 1
    await tx.coordinationTaskAttempt.create({
      data: { taskId, ownerId, attemptNumber, leaseTokenHash: tokenHash, startedAt: now },
    })
    await tx.coordinationTaskEvent.create({
      data: {
        taskId,
        ownerId,
        eventType: 'CLAIMED',
        actorType: 'WORKER',
        fromStatus: 'QUEUED',
        toStatus: 'RUNNING',
        version: queued.version + 1,
        details: { attemptNumber, leaseExpiresAt: leaseExpiresAt.toISOString() },
        createdAt: now,
      },
    })
    return findTaskForOwner(tx, ownerId, taskId)
  })

  return task ? { task, leaseToken: token } : null
}

export async function completeCoordinationTask(input: {
  ownerId: string
  taskId: string
  leaseToken: string
  result: unknown
  now?: Date
}): Promise<CoordinationTask> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskId = requireNonEmpty(input.taskId, 'taskId', 128)
  const tokenHash = leaseTokenHash(requireNonEmpty(input.leaseToken, 'leaseToken', 256))
  const now = input.now ?? new Date()
  const result = canonicalJsonObject(input.result ?? {})
  const resultHash = sha256(serializedJson(result))

  return withOwnerTransaction(ownerId, async (tx) => {
    const task = await findTaskForOwner(tx, ownerId, taskId)
    if (!task || task.status !== 'RUNNING' || task.leaseTokenHash !== tokenHash ||
      !task.leaseExpiresAt || task.leaseExpiresAt.getTime() <= now.getTime()) {
      throw new CoordinationTaskError('Task lease is no longer valid', 'LEASE_CONFLICT')
    }

    const changed = await tx.coordinationTask.updateMany({
      where: {
        id: taskId, ownerId, status: 'RUNNING', version: task.version,
        leaseTokenHash: tokenHash, leaseExpiresAt: { gt: now },
      },
      data: {
        status: 'SUCCEEDED',
        version: { increment: 1 },
        result,
        resultHash,
        leaseTokenHash: null,
        leaseExpiresAt: null,
        completedAt: now,
        failureCode: null,
        failureMessage: null,
      },
    })
    if (changed.count !== 1) throw new CoordinationTaskError('Task changed before completion', 'TASK_CONFLICT')

    const attempt = await tx.coordinationTaskAttempt.updateMany({
      where: { taskId, ownerId, attemptNumber: task.attemptCount, leaseTokenHash: tokenHash, finishedAt: null },
      data: { finishedAt: now, outcome: 'SUCCEEDED' },
    })
    if (attempt.count !== 1) throw new CoordinationTaskError('Task attempt could not be finalised', 'TASK_CONFLICT')

    await tx.coordinationTaskEvent.create({
      data: {
        taskId, ownerId, eventType: 'SUCCEEDED', actorType: 'WORKER', fromStatus: 'RUNNING',
        toStatus: 'SUCCEEDED', version: task.version + 1, createdAt: now,
      },
    })
    const completed = await findTaskForOwner(tx, ownerId, taskId)
    if (!completed) throw new CoordinationTaskError('Completed task could not be reloaded', 'TASK_CONFLICT')
    return completed
  })
}

export async function failCoordinationTask(input: {
  ownerId: string
  taskId: string
  leaseToken: string
  kind: CoordinationFailureKind
  failureCode: string
  now?: Date
}): Promise<CoordinationTask> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskId = requireNonEmpty(input.taskId, 'taskId', 128)
  const tokenHash = leaseTokenHash(requireNonEmpty(input.leaseToken, 'leaseToken', 256))
  const candidateFailureCode = requireNonEmpty(input.failureCode, 'failureCode', 80).toUpperCase()\n  const failureCode = /^[A-Z][A-Z0-9_.-]{0,79}$/.test(candidateFailureCode) ? candidateFailureCode : 'UNKNOWN_FAILURE'
  const now = input.now ?? new Date()

  return withOwnerTransaction(ownerId, async (tx) => {
    const task = await findTaskForOwner(tx, ownerId, taskId)
    if (!task || task.status !== 'RUNNING' || task.leaseTokenHash !== tokenHash ||
      !task.leaseExpiresAt || task.leaseExpiresAt.getTime() <= now.getTime()) {
      throw new CoordinationTaskError('Task lease is no longer valid', 'LEASE_CONFLICT')
    }

    const retry = input.kind === 'TRANSIENT' && task.attemptCount < task.maxAttempts
    const status = retry ? 'QUEUED' : 'FAILED'
    const outcome = input.kind === 'TRANSIENT' ? 'RETRYABLE_FAILURE'
      : input.kind === 'PERMANENT' ? 'PERMANENT_FAILURE' : 'UNKNOWN_FAILURE'
    const changed = await tx.coordinationTask.updateMany({
      where: {
        id: taskId, ownerId, status: 'RUNNING', version: task.version,
        leaseTokenHash: tokenHash, leaseExpiresAt: { gt: now },
      },
      data: {
        status,
        version: { increment: 1 },
        leaseTokenHash: null,
        leaseExpiresAt: null,
        completedAt: retry ? null : now,
        failureCode,
        failureMessage: null,
      },
    })
    if (changed.count !== 1) throw new CoordinationTaskError('Task changed before failure was recorded', 'TASK_CONFLICT')

    const attempt = await tx.coordinationTaskAttempt.updateMany({
      where: { taskId, ownerId, attemptNumber: task.attemptCount, leaseTokenHash: tokenHash, finishedAt: null },
      data: { finishedAt: now, outcome, failureCode },
    })
    if (attempt.count !== 1) throw new CoordinationTaskError('Task attempt could not be finalised', 'TASK_CONFLICT')

    await tx.coordinationTaskEvent.create({
      data: {
        taskId, ownerId, eventType: retry ? 'RETRY_SCHEDULED' : 'FAILED', actorType: 'WORKER',
        fromStatus: 'RUNNING', toStatus: status, version: task.version + 1,
        details: { failureCode, outcome }, createdAt: now,
      },
    })
    const updated = await findTaskForOwner(tx, ownerId, taskId)
    if (!updated) throw new CoordinationTaskError('Task could not be reloaded', 'TASK_CONFLICT')
    return updated
  })
}

export async function cancelCoordinationTask(input: {
  ownerId: string
  taskId: string
  now?: Date
}): Promise<CoordinationTask> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskId = requireNonEmpty(input.taskId, 'taskId', 128)
  const now = input.now ?? new Date()

  return withOwnerTransaction(ownerId, async (tx) => {
    const task = await findTaskForOwner(tx, ownerId, taskId)
    if (!task) throw new CoordinationTaskError('Task was not found', 'TASK_CONFLICT')
    if (task.status === 'CANCEL_REQUESTED' || ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(task.status)) return task

    const status = task.status === 'QUEUED' ? 'CANCELLED' : 'CANCEL_REQUESTED'
    const changed = await tx.coordinationTask.updateMany({
      where: { id: taskId, ownerId, status: task.status, version: task.version },
      data: {
        status,
        version: { increment: 1 },
        cancelRequestedAt: now,
        completedAt: status === 'CANCELLED' ? now : null,
        ...(status === 'CANCELLED' ? { leaseTokenHash: null, leaseExpiresAt: null } : {}),
      },
    })
    if (changed.count !== 1) throw new CoordinationTaskError('Task changed before cancellation was recorded', 'TASK_CONFLICT')

    await tx.coordinationTaskEvent.create({
      data: {
        taskId, ownerId,
        eventType: status === 'CANCELLED' ? 'CANCELLED' : 'CANCEL_REQUESTED',
        actorType: 'OWNER',
        fromStatus: task.status, toStatus: status, version: task.version + 1, createdAt: now,
      },
    })
    const updated = await findTaskForOwner(tx, ownerId, taskId)
    if (!updated) throw new CoordinationTaskError('Task could not be reloaded', 'TASK_CONFLICT')
    return updated
  })
}

export async function acknowledgeCoordinationTaskCancellation(input: {
  ownerId: string
  taskId: string
  leaseToken: string
  now?: Date
}): Promise<CoordinationTask> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskId = requireNonEmpty(input.taskId, 'taskId', 128)
  const tokenHash = leaseTokenHash(requireNonEmpty(input.leaseToken, 'leaseToken', 256))
  const now = input.now ?? new Date()

  return withOwnerTransaction(ownerId, async (tx) => {
    const task = await findTaskForOwner(tx, ownerId, taskId)
    if (!task || task.status !== 'CANCEL_REQUESTED' || task.leaseTokenHash !== tokenHash ||
      !task.leaseExpiresAt || task.leaseExpiresAt.getTime() <= now.getTime()) {
      throw new CoordinationTaskError('Cancellation lease is no longer valid', 'LEASE_CONFLICT')
    }

    const changed = await tx.coordinationTask.updateMany({
      where: {
        id: taskId, ownerId, status: 'CANCEL_REQUESTED', version: task.version,
        leaseTokenHash: tokenHash, leaseExpiresAt: { gt: now },
      },
      data: {
        status: 'CANCELLED', version: { increment: 1 },
        leaseTokenHash: null, leaseExpiresAt: null, completedAt: now,
      },
    })
    if (changed.count !== 1) throw new CoordinationTaskError('Task changed before cancellation acknowledgement', 'TASK_CONFLICT')

    const attempt = await tx.coordinationTaskAttempt.updateMany({
      where: { taskId, ownerId, attemptNumber: task.attemptCount, leaseTokenHash: tokenHash, finishedAt: null },
      data: { finishedAt: now, outcome: 'CANCELLED' },
    })
    if (attempt.count !== 1) throw new CoordinationTaskError('Task attempt could not be finalised', 'TASK_CONFLICT')

    await tx.coordinationTaskEvent.create({
      data: {
        taskId, ownerId, eventType: 'CANCELLED', actorType: 'WORKER',
        fromStatus: 'CANCEL_REQUESTED', toStatus: 'CANCELLED',
        version: task.version + 1, createdAt: now,
      },
    })
    const updated = await findTaskForOwner(tx, ownerId, taskId)
    if (!updated) throw new CoordinationTaskError('Task could not be reloaded', 'TASK_CONFLICT')
    return updated
  })
}

export async function recoverExpiredCoordinationTask(input: {
  ownerId: string
  taskId: string
  now?: Date
}): Promise<CoordinationTask | null> {
  const ownerId = validateOwnerId(input.ownerId)
  const taskId = requireNonEmpty(input.taskId, 'taskId', 128)
  const now = input.now ?? new Date()

  return withOwnerTransaction(ownerId, async (tx) => {
    const task = await findTaskForOwner(tx, ownerId, taskId)
    if (!task || !['RUNNING', 'CANCEL_REQUESTED'].includes(task.status) ||
      !task.leaseExpiresAt || task.leaseExpiresAt.getTime() > now.getTime() || !task.leaseTokenHash) {
      return null
    }

    const cancelled = task.status === 'CANCEL_REQUESTED'
    const retry = !cancelled && task.attemptCount < task.maxAttempts
    const status = cancelled ? 'CANCELLED' : retry ? 'QUEUED' : 'FAILED'
    const outcome = cancelled ? 'CANCELLED' : 'LEASE_EXPIRED'
    const failureCode = cancelled ? null : 'WORKER_LEASE_EXPIRED'

    const changed = await tx.coordinationTask.updateMany({
      where: {
        id: taskId, ownerId, status: task.status, version: task.version,
        leaseTokenHash: task.leaseTokenHash, leaseExpiresAt: { lte: now },
      },
      data: {
        status,
        version: { increment: 1 },
        leaseTokenHash: null,
        leaseExpiresAt: null,
        completedAt: status === 'FAILED' || status === 'CANCELLED' ? now : null,
        failureCode,
        failureMessage: failureCode ? 'The worker lease expired before an outcome was recorded.' : null,
      },
    })
    if (changed.count !== 1) return null

    const attempt = await tx.coordinationTaskAttempt.updateMany({
      where: {
        taskId, ownerId, attemptNumber: task.attemptCount,
        leaseTokenHash: task.leaseTokenHash, finishedAt: null,
      },
      data: { finishedAt: now, outcome, failureCode },
    })
    if (attempt.count !== 1) throw new CoordinationTaskError('Expired task attempt could not be finalised', 'TASK_CONFLICT')

    await tx.coordinationTaskEvent.create({
      data: {
        taskId, ownerId,
        eventType: cancelled ? 'CANCELLED_AFTER_LEASE_EXPIRY' : retry ? 'LEASE_EXPIRED_RETRY' : 'FAILED_AFTER_LEASE_EXPIRY',
        actorType: 'SYSTEM',
        fromStatus: task.status,
        toStatus: status,
        version: task.version + 1,
        details: { outcome, attemptNumber: task.attemptCount },
        createdAt: now,
      },
    })
    return findTaskForOwner(tx, ownerId, taskId)
  })
}
