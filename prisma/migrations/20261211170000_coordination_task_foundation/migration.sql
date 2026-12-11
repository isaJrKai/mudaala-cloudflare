-- Owner-scoped durable task coordination.
-- The application must set app.mudaala_owner_id transaction-locally before
-- any task, attempt or event query. This is not a service-role bypass.
BEGIN;

DO $roles$
DECLARE runtime_is_safe BOOLEAN;
BEGIN
  SELECT NOT rolsuper AND NOT rolbypassrls
    INTO runtime_is_safe
    FROM pg_roles
    WHERE rolname = 'mudaala_runtime';
  IF NOT FOUND OR runtime_is_safe IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'A non-superuser, NOBYPASSRLS mudaala_runtime role is required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    RAISE EXCEPTION 'Supabase anon and authenticated roles must exist';
  END IF;
END
$roles$;

CREATE TABLE public."CoordinationTask" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "submittedByUserId" TEXT NOT NULL,
  "taskType" VARCHAR(80) NOT NULL,
  "contractVersion" INTEGER NOT NULL DEFAULT 1,
  "payload" JSONB,
  "payloadHash" VARCHAR(64) NOT NULL,
  "idempotencyKey" VARCHAR(128) NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'QUEUED',
  "version" INTEGER NOT NULL DEFAULT 0,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "leaseTokenHash" VARCHAR(64),
  "leaseExpiresAt" TIMESTAMPTZ,
  "cancelRequestedAt" TIMESTAMPTZ,
  "result" JSONB,
  "resultHash" VARCHAR(64),
  "failureCode" VARCHAR(80),
  "failureMessage" VARCHAR(500),
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMPTZ,
  CONSTRAINT "CoordinationTask_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTask_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES public."User"("id") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTask_submittedByUserId_fkey"
    FOREIGN KEY ("submittedByUserId") REFERENCES public."User"("id") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTask_submitter_owner_check"
    CHECK ("submittedByUserId" = "ownerId"),
  CONSTRAINT "CoordinationTask_ownerId_idempotencyKey_key" UNIQUE ("ownerId", "idempotencyKey"),
  CONSTRAINT "CoordinationTask_id_ownerId_key" UNIQUE ("id", "ownerId"),
  CONSTRAINT "CoordinationTask_status_check"
    CHECK ("status" IN ('QUEUED', 'RUNNING', 'CANCEL_REQUESTED', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
  CONSTRAINT "CoordinationTask_version_check" CHECK ("version" >= 0),
  CONSTRAINT "CoordinationTask_attempts_check"
    CHECK ("maxAttempts" BETWEEN 1 AND 10 AND "attemptCount" BETWEEN 0 AND "maxAttempts"),
  CONSTRAINT "CoordinationTask_lease_check"
    CHECK (
      ("status" IN ('RUNNING', 'CANCEL_REQUESTED') AND "leaseTokenHash" IS NOT NULL AND "leaseExpiresAt" IS NOT NULL)
      OR ("status" NOT IN ('RUNNING', 'CANCEL_REQUESTED') AND "leaseTokenHash" IS NULL AND "leaseExpiresAt" IS NULL)
    ),
  CONSTRAINT "CoordinationTask_terminal_check"
    CHECK (("status" IN ('SUCCEEDED', 'FAILED', 'CANCELLED')) = ("completedAt" IS NOT NULL)),
  CONSTRAINT "CoordinationTask_failureCode_check" CHECK ("failureCode" IS NULL OR "failureCode" ~ '^[A-Z][A-Z0-9_.-]{0,79}
);

CREATE INDEX "CoordinationTask_ownerId_status_createdAt_idx"
  ON public."CoordinationTask" ("ownerId", "status", "createdAt");
CREATE INDEX "CoordinationTask_status_leaseExpiresAt_idx"
  ON public."CoordinationTask" ("status", "leaseExpiresAt");

CREATE TABLE public."CoordinationTaskAttempt" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "leaseTokenHash" VARCHAR(64) NOT NULL,
  "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ,
  "outcome" VARCHAR(32),
  "failureCode" VARCHAR(80),
  CONSTRAINT "CoordinationTaskAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskAttempt_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskAttempt_taskId_attemptNumber_key"
    UNIQUE ("taskId", "attemptNumber"),
  CONSTRAINT "CoordinationTaskAttempt_leaseTokenHash_key" UNIQUE ("leaseTokenHash"),
  CONSTRAINT "CoordinationTaskAttempt_outcome_check"
    CHECK (
      ("finishedAt" IS NULL AND "outcome" IS NULL)
      OR ("finishedAt" IS NOT NULL AND "outcome" IN (
        'SUCCEEDED', 'RETRYABLE_FAILURE', 'PERMANENT_FAILURE',
        'UNKNOWN_FAILURE', 'CANCELLED', 'LEASE_EXPIRED'
      ))
    ),
  CONSTRAINT "CoordinationTaskAttempt_failureCode_check" CHECK ("failureCode" IS NULL OR "failureCode" ~ '^[A-Z][A-Z0-9_.-]{0,79}
);

CREATE INDEX "CoordinationTaskAttempt_ownerId_taskId_startedAt_idx"
  ON public."CoordinationTaskAttempt" ("ownerId", "taskId", "startedAt");

CREATE TABLE public."CoordinationTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "eventType" VARCHAR(40) NOT NULL,
  "actorType" VARCHAR(16) NOT NULL DEFAULT 'SYSTEM',
  "fromStatus" VARCHAR(24),
  "toStatus" VARCHAR(24) NOT NULL,
  "version" INTEGER NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CoordinationTaskEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskEvent_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskEvent_actorType_check" CHECK ("actorType" IN ('OWNER', 'WORKER', 'SYSTEM')),
  CONSTRAINT "CoordinationTaskEvent_taskId_version_key" UNIQUE ("taskId", "version")
);

CREATE INDEX "CoordinationTaskEvent_ownerId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("ownerId", "createdAt");
CREATE INDEX "CoordinationTaskEvent_taskId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("taskId", "createdAt");

CREATE OR REPLACE FUNCTION public."mudaala_coordination_task_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."submittedByUserId" IS DISTINCT FROM OLD."submittedByUserId"
     OR NEW."taskType" IS DISTINCT FROM OLD."taskType"
     OR NEW."contractVersion" IS DISTINCT FROM OLD."contractVersion"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."payloadHash" IS DISTINCT FROM OLD."payloadHash"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."maxAttempts" IS DISTINCT FROM OLD."maxAttempts"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Coordination task ownership and request identity are immutable'
      USING ERRCODE = '55000';
  END IF;

  IF NEW."status" = OLD."status" THEN
    IF NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."attemptCount" IS DISTINCT FROM OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage"
       OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
      RAISE EXCEPTION 'Coordination task fields may change only through a state transition'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'Coordination task version must advance exactly once per transition'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."status" = 'QUEUED' AND NEW."status" = 'RUNNING' THEN
    IF NEW."attemptCount" <> OLD."attemptCount" + 1
       OR NEW."leaseTokenHash" IS NULL OR NEW."leaseExpiresAt" IS NULL
       OR NEW."completedAt" IS NOT NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid QUEUED to RUNNING claim'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'QUEUED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash" THEN
      RAISE EXCEPTION 'Invalid QUEUED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'SUCCEEDED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."resultHash" IS NULL
       OR NEW."failureCode" IS NOT NULL OR NEW."failureMessage" IS NOT NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to SUCCEEDED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'QUEUED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NOT NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to QUEUED retry transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'FAILED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to FAILED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'CANCEL_REQUESTED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."completedAt" IS NOT NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid RUNNING to CANCEL_REQUESTED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'CANCEL_REQUESTED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid CANCEL_REQUESTED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid coordination task state transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTask_guard"
BEFORE UPDATE ON public."CoordinationTask"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_task_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_attempt_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."taskId" IS DISTINCT FROM OLD."taskId"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."attemptNumber" IS DISTINCT FROM OLD."attemptNumber"
     OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
     OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt" THEN
    RAISE EXCEPTION 'Coordination task attempt identity is immutable'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."finishedAt" IS NOT NULL OR NEW."finishedAt" IS NULL OR NEW."outcome" IS NULL THEN
    RAISE EXCEPTION 'A task attempt may be finalised exactly once'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTaskAttempt_guard"
BEFORE UPDATE ON public."CoordinationTaskAttempt"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_attempt_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_event_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Coordination task events cannot be updated'
    USING ERRCODE = '55000';
END
$function$;

CREATE TRIGGER "CoordinationTaskEvent_reject_update"
BEFORE UPDATE ON public."CoordinationTaskEvent"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_event_guard"();

DO $rls$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'CoordinationTask',
    'CoordinationTaskAttempt',
    'CoordinationTaskEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);

    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_owner_scope ON public.%I FOR ALL TO mudaala_runtime USING ("ownerId" = current_setting(''app.mudaala_owner_id'', true)) WITH CHECK ("ownerId" = current_setting(''app.mudaala_owner_id'', true))',
      table_name
    );

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END
$rls$;

GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTask" TO mudaala_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTaskAttempt" TO mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."CoordinationTaskEvent" TO mudaala_runtime;

-- Existing default privileges grant CRUD on future tables; remove mutation
-- rights that are not needed by the lifecycle service.
REVOKE DELETE ON TABLE public."CoordinationTask" FROM mudaala_runtime;
REVOKE DELETE ON TABLE public."CoordinationTaskAttempt" FROM mudaala_runtime;
REVOKE UPDATE, DELETE ON TABLE public."CoordinationTaskEvent" FROM mudaala_runtime;

REVOKE ALL ON FUNCTION public."mudaala_coordination_task_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_attempt_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_event_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;

COMMENT ON TABLE public."CoordinationTask" IS
  'Owner-scoped durable work envelope. Not a source of truth for any commerce domain.';
COMMENT ON TABLE public."CoordinationTaskAttempt" IS
  'Immutable attempt identity with one-time outcome finalisation; lease credentials are stored only as hashes.';
COMMENT ON TABLE public."CoordinationTaskEvent" IS
  'Owner-scoped task lifecycle evidence. Updates are prohibited; user account deletion cascades task records.';

COMMIT;
)
);

CREATE INDEX "CoordinationTask_ownerId_status_createdAt_idx"
  ON public."CoordinationTask" ("ownerId", "status", "createdAt");
CREATE INDEX "CoordinationTask_status_leaseExpiresAt_idx"
  ON public."CoordinationTask" ("status", "leaseExpiresAt");

CREATE TABLE public."CoordinationTaskAttempt" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "leaseTokenHash" VARCHAR(64) NOT NULL,
  "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ,
  "outcome" VARCHAR(32),
  "failureCode" VARCHAR(80),
  CONSTRAINT "CoordinationTaskAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskAttempt_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskAttempt_taskId_attemptNumber_key"
    UNIQUE ("taskId", "attemptNumber"),
  CONSTRAINT "CoordinationTaskAttempt_leaseTokenHash_key" UNIQUE ("leaseTokenHash"),
  CONSTRAINT "CoordinationTaskAttempt_outcome_check"
    CHECK (
      ("finishedAt" IS NULL AND "outcome" IS NULL)
      OR ("finishedAt" IS NOT NULL AND "outcome" IN (
        'SUCCEEDED', 'RETRYABLE_FAILURE', 'PERMANENT_FAILURE',
        'UNKNOWN_FAILURE', 'CANCELLED', 'LEASE_EXPIRED'
      ))
    )
);

CREATE INDEX "CoordinationTaskAttempt_ownerId_taskId_startedAt_idx"
  ON public."CoordinationTaskAttempt" ("ownerId", "taskId", "startedAt");

CREATE TABLE public."CoordinationTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "eventType" VARCHAR(40) NOT NULL,
  "actorType" VARCHAR(16) NOT NULL DEFAULT 'SYSTEM',
  "fromStatus" VARCHAR(24),
  "toStatus" VARCHAR(24) NOT NULL,
  "version" INTEGER NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CoordinationTaskEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskEvent_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskEvent_actorType_check" CHECK ("actorType" IN ('OWNER', 'WORKER', 'SYSTEM')),
  CONSTRAINT "CoordinationTaskEvent_taskId_version_key" UNIQUE ("taskId", "version")
);

CREATE INDEX "CoordinationTaskEvent_ownerId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("ownerId", "createdAt");
CREATE INDEX "CoordinationTaskEvent_taskId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("taskId", "createdAt");

CREATE OR REPLACE FUNCTION public."mudaala_coordination_task_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."submittedByUserId" IS DISTINCT FROM OLD."submittedByUserId"
     OR NEW."taskType" IS DISTINCT FROM OLD."taskType"
     OR NEW."contractVersion" IS DISTINCT FROM OLD."contractVersion"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."payloadHash" IS DISTINCT FROM OLD."payloadHash"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."maxAttempts" IS DISTINCT FROM OLD."maxAttempts"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Coordination task ownership and request identity are immutable'
      USING ERRCODE = '55000';
  END IF;

  IF NEW."status" = OLD."status" THEN
    IF NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."attemptCount" IS DISTINCT FROM OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage"
       OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
      RAISE EXCEPTION 'Coordination task fields may change only through a state transition'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'Coordination task version must advance exactly once per transition'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."status" = 'QUEUED' AND NEW."status" = 'RUNNING' THEN
    IF NEW."attemptCount" <> OLD."attemptCount" + 1
       OR NEW."leaseTokenHash" IS NULL OR NEW."leaseExpiresAt" IS NULL
       OR NEW."completedAt" IS NOT NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid QUEUED to RUNNING claim'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'QUEUED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash" THEN
      RAISE EXCEPTION 'Invalid QUEUED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'SUCCEEDED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."resultHash" IS NULL
       OR NEW."failureCode" IS NOT NULL OR NEW."failureMessage" IS NOT NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to SUCCEEDED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'QUEUED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NOT NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to QUEUED retry transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'FAILED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to FAILED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'CANCEL_REQUESTED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."completedAt" IS NOT NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid RUNNING to CANCEL_REQUESTED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'CANCEL_REQUESTED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid CANCEL_REQUESTED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid coordination task state transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTask_guard"
BEFORE UPDATE ON public."CoordinationTask"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_task_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_attempt_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."taskId" IS DISTINCT FROM OLD."taskId"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."attemptNumber" IS DISTINCT FROM OLD."attemptNumber"
     OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
     OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt" THEN
    RAISE EXCEPTION 'Coordination task attempt identity is immutable'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."finishedAt" IS NOT NULL OR NEW."finishedAt" IS NULL OR NEW."outcome" IS NULL THEN
    RAISE EXCEPTION 'A task attempt may be finalised exactly once'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTaskAttempt_guard"
BEFORE UPDATE ON public."CoordinationTaskAttempt"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_attempt_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_event_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Coordination task events cannot be updated'
    USING ERRCODE = '55000';
END
$function$;

CREATE TRIGGER "CoordinationTaskEvent_reject_update"
BEFORE UPDATE ON public."CoordinationTaskEvent"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_event_guard"();

DO $rls$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'CoordinationTask',
    'CoordinationTaskAttempt',
    'CoordinationTaskEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);

    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_owner_scope ON public.%I FOR ALL TO mudaala_runtime USING ("ownerId" = current_setting(''app.mudaala_owner_id'', true)) WITH CHECK ("ownerId" = current_setting(''app.mudaala_owner_id'', true))',
      table_name
    );

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END
$rls$;

GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTask" TO mudaala_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTaskAttempt" TO mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."CoordinationTaskEvent" TO mudaala_runtime;

-- Existing default privileges grant CRUD on future tables; remove mutation
-- rights that are not needed by the lifecycle service.
REVOKE DELETE ON TABLE public."CoordinationTask" FROM mudaala_runtime;
REVOKE DELETE ON TABLE public."CoordinationTaskAttempt" FROM mudaala_runtime;
REVOKE UPDATE, DELETE ON TABLE public."CoordinationTaskEvent" FROM mudaala_runtime;

REVOKE ALL ON FUNCTION public."mudaala_coordination_task_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_attempt_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_event_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;

COMMENT ON TABLE public."CoordinationTask" IS
  'Owner-scoped durable work envelope. Not a source of truth for any commerce domain.';
COMMENT ON TABLE public."CoordinationTaskAttempt" IS
  'Immutable attempt identity with one-time outcome finalisation; lease credentials are stored only as hashes.';
COMMENT ON TABLE public."CoordinationTaskEvent" IS
  'Owner-scoped task lifecycle evidence. Updates are prohibited; user account deletion cascades task records.';

COMMIT;
)
);

CREATE INDEX "CoordinationTaskAttempt_ownerId_taskId_startedAt_idx"
  ON public."CoordinationTaskAttempt" ("ownerId", "taskId", "startedAt");

CREATE TABLE public."CoordinationTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "eventType" VARCHAR(40) NOT NULL,
  "actorType" VARCHAR(16) NOT NULL DEFAULT 'SYSTEM',
  "fromStatus" VARCHAR(24),
  "toStatus" VARCHAR(24) NOT NULL,
  "version" INTEGER NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CoordinationTaskEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskEvent_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskEvent_actorType_check" CHECK ("actorType" IN ('OWNER', 'WORKER', 'SYSTEM')),
  CONSTRAINT "CoordinationTaskEvent_taskId_version_key" UNIQUE ("taskId", "version")
);

CREATE INDEX "CoordinationTaskEvent_ownerId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("ownerId", "createdAt");
CREATE INDEX "CoordinationTaskEvent_taskId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("taskId", "createdAt");

CREATE OR REPLACE FUNCTION public."mudaala_coordination_task_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."submittedByUserId" IS DISTINCT FROM OLD."submittedByUserId"
     OR NEW."taskType" IS DISTINCT FROM OLD."taskType"
     OR NEW."contractVersion" IS DISTINCT FROM OLD."contractVersion"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."payloadHash" IS DISTINCT FROM OLD."payloadHash"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."maxAttempts" IS DISTINCT FROM OLD."maxAttempts"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Coordination task ownership and request identity are immutable'
      USING ERRCODE = '55000';
  END IF;

  IF NEW."status" = OLD."status" THEN
    IF NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."attemptCount" IS DISTINCT FROM OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage"
       OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
      RAISE EXCEPTION 'Coordination task fields may change only through a state transition'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'Coordination task version must advance exactly once per transition'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."status" = 'QUEUED' AND NEW."status" = 'RUNNING' THEN
    IF NEW."attemptCount" <> OLD."attemptCount" + 1
       OR NEW."leaseTokenHash" IS NULL OR NEW."leaseExpiresAt" IS NULL
       OR NEW."completedAt" IS NOT NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid QUEUED to RUNNING claim'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'QUEUED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash" THEN
      RAISE EXCEPTION 'Invalid QUEUED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'SUCCEEDED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."resultHash" IS NULL
       OR NEW."failureCode" IS NOT NULL OR NEW."failureMessage" IS NOT NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to SUCCEEDED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'QUEUED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NOT NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to QUEUED retry transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'FAILED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to FAILED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'CANCEL_REQUESTED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."completedAt" IS NOT NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid RUNNING to CANCEL_REQUESTED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'CANCEL_REQUESTED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid CANCEL_REQUESTED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid coordination task state transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTask_guard"
BEFORE UPDATE ON public."CoordinationTask"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_task_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_attempt_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."taskId" IS DISTINCT FROM OLD."taskId"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."attemptNumber" IS DISTINCT FROM OLD."attemptNumber"
     OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
     OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt" THEN
    RAISE EXCEPTION 'Coordination task attempt identity is immutable'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."finishedAt" IS NOT NULL OR NEW."finishedAt" IS NULL OR NEW."outcome" IS NULL THEN
    RAISE EXCEPTION 'A task attempt may be finalised exactly once'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTaskAttempt_guard"
BEFORE UPDATE ON public."CoordinationTaskAttempt"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_attempt_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_event_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Coordination task events cannot be updated'
    USING ERRCODE = '55000';
END
$function$;

CREATE TRIGGER "CoordinationTaskEvent_reject_update"
BEFORE UPDATE ON public."CoordinationTaskEvent"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_event_guard"();

DO $rls$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'CoordinationTask',
    'CoordinationTaskAttempt',
    'CoordinationTaskEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);

    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_owner_scope ON public.%I FOR ALL TO mudaala_runtime USING ("ownerId" = current_setting(''app.mudaala_owner_id'', true)) WITH CHECK ("ownerId" = current_setting(''app.mudaala_owner_id'', true))',
      table_name
    );

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END
$rls$;

GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTask" TO mudaala_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTaskAttempt" TO mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."CoordinationTaskEvent" TO mudaala_runtime;

-- Existing default privileges grant CRUD on future tables; remove mutation
-- rights that are not needed by the lifecycle service.
REVOKE DELETE ON TABLE public."CoordinationTask" FROM mudaala_runtime;
REVOKE DELETE ON TABLE public."CoordinationTaskAttempt" FROM mudaala_runtime;
REVOKE UPDATE, DELETE ON TABLE public."CoordinationTaskEvent" FROM mudaala_runtime;

REVOKE ALL ON FUNCTION public."mudaala_coordination_task_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_attempt_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_event_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;

COMMENT ON TABLE public."CoordinationTask" IS
  'Owner-scoped durable work envelope. Not a source of truth for any commerce domain.';
COMMENT ON TABLE public."CoordinationTaskAttempt" IS
  'Immutable attempt identity with one-time outcome finalisation; lease credentials are stored only as hashes.';
COMMENT ON TABLE public."CoordinationTaskEvent" IS
  'Owner-scoped task lifecycle evidence. Updates are prohibited; user account deletion cascades task records.';

COMMIT;
)
);

CREATE INDEX "CoordinationTask_ownerId_status_createdAt_idx"
  ON public."CoordinationTask" ("ownerId", "status", "createdAt");
CREATE INDEX "CoordinationTask_status_leaseExpiresAt_idx"
  ON public."CoordinationTask" ("status", "leaseExpiresAt");

CREATE TABLE public."CoordinationTaskAttempt" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "leaseTokenHash" VARCHAR(64) NOT NULL,
  "startedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMPTZ,
  "outcome" VARCHAR(32),
  "failureCode" VARCHAR(80),
  CONSTRAINT "CoordinationTaskAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskAttempt_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskAttempt_taskId_attemptNumber_key"
    UNIQUE ("taskId", "attemptNumber"),
  CONSTRAINT "CoordinationTaskAttempt_leaseTokenHash_key" UNIQUE ("leaseTokenHash"),
  CONSTRAINT "CoordinationTaskAttempt_outcome_check"
    CHECK (
      ("finishedAt" IS NULL AND "outcome" IS NULL)
      OR ("finishedAt" IS NOT NULL AND "outcome" IN (
        'SUCCEEDED', 'RETRYABLE_FAILURE', 'PERMANENT_FAILURE',
        'UNKNOWN_FAILURE', 'CANCELLED', 'LEASE_EXPIRED'
      ))
    )
);

CREATE INDEX "CoordinationTaskAttempt_ownerId_taskId_startedAt_idx"
  ON public."CoordinationTaskAttempt" ("ownerId", "taskId", "startedAt");

CREATE TABLE public."CoordinationTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "eventType" VARCHAR(40) NOT NULL,
  "actorType" VARCHAR(16) NOT NULL DEFAULT 'SYSTEM',
  "fromStatus" VARCHAR(24),
  "toStatus" VARCHAR(24) NOT NULL,
  "version" INTEGER NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CoordinationTaskEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoordinationTaskEvent_task_owner_fkey"
    FOREIGN KEY ("taskId", "ownerId")
    REFERENCES public."CoordinationTask"("id", "ownerId") ON DELETE CASCADE,
  CONSTRAINT "CoordinationTaskEvent_actorType_check" CHECK ("actorType" IN ('OWNER', 'WORKER', 'SYSTEM')),
  CONSTRAINT "CoordinationTaskEvent_taskId_version_key" UNIQUE ("taskId", "version")
);

CREATE INDEX "CoordinationTaskEvent_ownerId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("ownerId", "createdAt");
CREATE INDEX "CoordinationTaskEvent_taskId_createdAt_idx"
  ON public."CoordinationTaskEvent" ("taskId", "createdAt");

CREATE OR REPLACE FUNCTION public."mudaala_coordination_task_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."submittedByUserId" IS DISTINCT FROM OLD."submittedByUserId"
     OR NEW."taskType" IS DISTINCT FROM OLD."taskType"
     OR NEW."contractVersion" IS DISTINCT FROM OLD."contractVersion"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."payloadHash" IS DISTINCT FROM OLD."payloadHash"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."maxAttempts" IS DISTINCT FROM OLD."maxAttempts"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Coordination task ownership and request identity are immutable'
      USING ERRCODE = '55000';
  END IF;

  IF NEW."status" = OLD."status" THEN
    IF NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."attemptCount" IS DISTINCT FROM OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage"
       OR NEW."completedAt" IS DISTINCT FROM OLD."completedAt" THEN
      RAISE EXCEPTION 'Coordination task fields may change only through a state transition'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'Coordination task version must advance exactly once per transition'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."status" = 'QUEUED' AND NEW."status" = 'RUNNING' THEN
    IF NEW."attemptCount" <> OLD."attemptCount" + 1
       OR NEW."leaseTokenHash" IS NULL OR NEW."leaseExpiresAt" IS NULL
       OR NEW."completedAt" IS NOT NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid QUEUED to RUNNING claim'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'QUEUED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash" THEN
      RAISE EXCEPTION 'Invalid QUEUED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'SUCCEEDED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."resultHash" IS NULL
       OR NEW."failureCode" IS NOT NULL OR NEW."failureMessage" IS NOT NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to SUCCEEDED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'QUEUED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NOT NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to QUEUED retry transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'FAILED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL OR NEW."failureCode" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'Invalid RUNNING to FAILED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'RUNNING' AND NEW."status" = 'CANCEL_REQUESTED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."completedAt" IS NOT NULL OR NEW."cancelRequestedAt" IS NULL
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid RUNNING to CANCEL_REQUESTED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'CANCEL_REQUESTED' AND NEW."status" = 'CANCELLED' THEN
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."completedAt" IS NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."resultHash" IS DISTINCT FROM OLD."resultHash"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode"
       OR NEW."failureMessage" IS DISTINCT FROM OLD."failureMessage" THEN
      RAISE EXCEPTION 'Invalid CANCEL_REQUESTED to CANCELLED transition'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid coordination task state transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTask_guard"
BEFORE UPDATE ON public."CoordinationTask"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_task_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_attempt_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW."taskId" IS DISTINCT FROM OLD."taskId"
     OR NEW."ownerId" IS DISTINCT FROM OLD."ownerId"
     OR NEW."attemptNumber" IS DISTINCT FROM OLD."attemptNumber"
     OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
     OR NEW."startedAt" IS DISTINCT FROM OLD."startedAt" THEN
    RAISE EXCEPTION 'Coordination task attempt identity is immutable'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."finishedAt" IS NOT NULL OR NEW."finishedAt" IS NULL OR NEW."outcome" IS NULL THEN
    RAISE EXCEPTION 'A task attempt may be finalised exactly once'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER "CoordinationTaskAttempt_guard"
BEFORE UPDATE ON public."CoordinationTaskAttempt"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_attempt_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_coordination_event_guard"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Coordination task events cannot be updated'
    USING ERRCODE = '55000';
END
$function$;

CREATE TRIGGER "CoordinationTaskEvent_reject_update"
BEFORE UPDATE ON public."CoordinationTaskEvent"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_coordination_event_guard"();

DO $rls$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'CoordinationTask',
    'CoordinationTaskAttempt',
    'CoordinationTaskEvent'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);

    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_owner_scope ON public.%I FOR ALL TO mudaala_runtime USING ("ownerId" = current_setting(''app.mudaala_owner_id'', true)) WITH CHECK ("ownerId" = current_setting(''app.mudaala_owner_id'', true))',
      table_name
    );

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END
$rls$;

GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTask" TO mudaala_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public."CoordinationTaskAttempt" TO mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."CoordinationTaskEvent" TO mudaala_runtime;

-- Existing default privileges grant CRUD on future tables; remove mutation
-- rights that are not needed by the lifecycle service.
REVOKE DELETE ON TABLE public."CoordinationTask" FROM mudaala_runtime;
REVOKE DELETE ON TABLE public."CoordinationTaskAttempt" FROM mudaala_runtime;
REVOKE UPDATE, DELETE ON TABLE public."CoordinationTaskEvent" FROM mudaala_runtime;

REVOKE ALL ON FUNCTION public."mudaala_coordination_task_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_attempt_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON FUNCTION public."mudaala_coordination_event_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;

COMMENT ON TABLE public."CoordinationTask" IS
  'Owner-scoped durable work envelope. Not a source of truth for any commerce domain.';
COMMENT ON TABLE public."CoordinationTaskAttempt" IS
  'Immutable attempt identity with one-time outcome finalisation; lease credentials are stored only as hashes.';
COMMENT ON TABLE public."CoordinationTaskEvent" IS
  'Owner-scoped task lifecycle evidence. Updates are prohibited; user account deletion cascades task records.';

COMMIT;
