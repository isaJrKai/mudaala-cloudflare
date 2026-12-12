-- Durable, owner-scoped workflow task storage.
-- This migration creates no production data and does not provision a worker.
-- The production baseline creates mudaala_runtime. Disposable schema-only test
-- databases may not have run that role migration, so create a least-privilege
-- equivalent there. Never silently accept a privileged pre-existing role.
DO $roles$
DECLARE runtime_role record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mudaala_runtime') THEN
    CREATE ROLE mudaala_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
    INTO runtime_role
  FROM pg_roles WHERE rolname = 'mudaala_runtime';
  IF runtime_role.rolsuper OR runtime_role.rolcreatedb OR runtime_role.rolcreaterole
     OR runtime_role.rolreplication OR runtime_role.rolbypassrls THEN
    RAISE EXCEPTION 'mudaala_runtime has elevated privileges; refusing task storage setup';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$roles$;

GRANT USAGE ON SCHEMA public TO mudaala_runtime;

CREATE TABLE IF NOT EXISTS public."WorkflowTask" (
  "id" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "submittedByUserId" TEXT NOT NULL,
  "taskType" VARCHAR(100) NOT NULL,
  "contractVersion" INTEGER NOT NULL DEFAULT 1,
  "payload" JSONB NOT NULL,
  "payloadHash" CHAR(64) NOT NULL,
  "idempotencyKey" VARCHAR(160) NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'queued',
  "version" INTEGER NOT NULL DEFAULT 0,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  "leaseTokenHash" CHAR(64),
  "leaseExpiresAt" TIMESTAMP(3),
  "cancelRequestedAt" TIMESTAMP(3),
  "result" JSONB,
  "failureCode" VARCHAR(80),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  CONSTRAINT "WorkflowTask_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkflowTask_ownerUserId_fkey"
    FOREIGN KEY ("ownerUserId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkflowTask_submittedByUserId_fkey"
    FOREIGN KEY ("submittedByUserId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkflowTask_status_check"
    CHECK ("status" IN ('queued','running','cancel_requested','succeeded','failed','cancelled')),
  CONSTRAINT "WorkflowTask_attempts_check"
    CHECK ("version" >= 0 AND "attemptCount" >= 0 AND "maxAttempts" BETWEEN 1 AND 10 AND "attemptCount" <= "maxAttempts"),
  CONSTRAINT "WorkflowTask_lease_pair_check"
    CHECK (("leaseTokenHash" IS NULL) = ("leaseExpiresAt" IS NULL)),
  CONSTRAINT "WorkflowTask_live_lease_state_check"
    CHECK (("status" IN ('running','cancel_requested')) = ("leaseTokenHash" IS NOT NULL)),
  CONSTRAINT "WorkflowTask_id_owner_key" UNIQUE ("id","ownerUserId"),
  CONSTRAINT "WorkflowTask_owner_type_idempotency_key"
    UNIQUE ("ownerUserId","taskType","idempotencyKey")
);

ALTER TABLE public."WorkflowTask" ALTER COLUMN "availableAt" SET DEFAULT timezone('UTC', CURRENT_TIMESTAMP);
ALTER TABLE public."WorkflowTask" ALTER COLUMN "createdAt" SET DEFAULT timezone('UTC', CURRENT_TIMESTAMP);
ALTER TABLE public."WorkflowTask" ALTER COLUMN "updatedAt" SET DEFAULT timezone('UTC', CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS public."WorkflowTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "eventType" VARCHAR(64) NOT NULL,
  "fromStatus" VARCHAR(24),
  "toStatus" VARCHAR(24) NOT NULL,
  "actorType" VARCHAR(16) NOT NULL,
  "actorRef" VARCHAR(160),
  "reasonCode" VARCHAR(80),
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC', CURRENT_TIMESTAMP),
  CONSTRAINT "WorkflowTaskEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkflowTaskEvent_actor_type_check" CHECK ("actorType" IN ('user','worker','system')),
  CONSTRAINT "WorkflowTaskEvent_task_owner_fkey"
    FOREIGN KEY ("taskId","ownerUserId") REFERENCES public."WorkflowTask"("id","ownerUserId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkflowTaskEvent_task_version_key" UNIQUE ("taskId","version")
);
ALTER TABLE public."WorkflowTaskEvent" ALTER COLUMN "createdAt" SET DEFAULT timezone('UTC', CURRENT_TIMESTAMP);

-- Prisma db push creates the table shape before the migration test in CI. Add
-- the SQL-only invariants in either that path or a migration-first environment.
DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public."WorkflowTask"'::regclass AND conname = 'WorkflowTask_status_check') THEN
    ALTER TABLE public."WorkflowTask" ADD CONSTRAINT "WorkflowTask_status_check"
      CHECK ("status" IN ('queued','running','cancel_requested','succeeded','failed','cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public."WorkflowTask"'::regclass AND conname = 'WorkflowTask_attempts_check') THEN
    ALTER TABLE public."WorkflowTask" ADD CONSTRAINT "WorkflowTask_attempts_check"
      CHECK ("version" >= 0 AND "attemptCount" >= 0 AND "maxAttempts" BETWEEN 1 AND 10 AND "attemptCount" <= "maxAttempts");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public."WorkflowTask"'::regclass AND conname = 'WorkflowTask_lease_pair_check') THEN
    ALTER TABLE public."WorkflowTask" ADD CONSTRAINT "WorkflowTask_lease_pair_check"
      CHECK (("leaseTokenHash" IS NULL) = ("leaseExpiresAt" IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public."WorkflowTask"'::regclass AND conname = 'WorkflowTask_live_lease_state_check') THEN
    ALTER TABLE public."WorkflowTask" ADD CONSTRAINT "WorkflowTask_live_lease_state_check"
      CHECK (("status" IN ('running','cancel_requested')) = ("leaseTokenHash" IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public."WorkflowTaskEvent"'::regclass AND conname = 'WorkflowTaskEvent_actor_type_check') THEN
    ALTER TABLE public."WorkflowTaskEvent" ADD CONSTRAINT "WorkflowTaskEvent_actor_type_check"
      CHECK ("actorType" IN ('user','worker','system'));
  END IF;
END
$constraints$;

CREATE INDEX IF NOT EXISTS "WorkflowTask_status_availableAt_createdAt_idx"
  ON public."WorkflowTask" ("status","availableAt","createdAt");
CREATE INDEX IF NOT EXISTS "WorkflowTask_ownerUserId_status_createdAt_idx"
  ON public."WorkflowTask" ("ownerUserId","status","createdAt");
CREATE INDEX IF NOT EXISTS "WorkflowTask_leaseExpiresAt_id_idx"
  ON public."WorkflowTask" ("leaseExpiresAt", "id")
  WHERE "status" IN ('running', 'cancel_requested');
CREATE INDEX IF NOT EXISTS "WorkflowTaskEvent_ownerUserId_taskId_createdAt_idx"
  ON public."WorkflowTaskEvent" ("ownerUserId","taskId","createdAt");

-- A claim/worker request cannot choose a tenant. The application sets this
-- transaction-local value from the authenticated owner; it never persists
-- across pooled transactions. Internal workers use a separate code path.
ALTER TABLE public."WorkflowTask" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."WorkflowTaskEvent" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."WorkflowTask";
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."WorkflowTaskEvent";
DROP POLICY IF EXISTS "workflow_task_owner_or_worker" ON public."WorkflowTask";
DROP POLICY IF EXISTS "workflow_task_event_owner_or_worker" ON public."WorkflowTaskEvent";
DROP POLICY IF EXISTS "deny_direct_api_clients" ON public."WorkflowTask";
DROP POLICY IF EXISTS "deny_direct_api_clients" ON public."WorkflowTaskEvent";

CREATE POLICY "workflow_task_owner_or_worker" ON public."WorkflowTask"
  FOR ALL TO mudaala_runtime
  USING (
    "ownerUserId" = NULLIF(current_setting('mudaala.actor_user_id', true), '')
    OR current_setting('mudaala.task_worker', true) = 'true'
  )
  WITH CHECK (
    "ownerUserId" = NULLIF(current_setting('mudaala.actor_user_id', true), '')
    OR current_setting('mudaala.task_worker', true) = 'true'
  );

CREATE POLICY "workflow_task_event_owner_or_worker" ON public."WorkflowTaskEvent"
  FOR ALL TO mudaala_runtime
  USING (
    "ownerUserId" = NULLIF(current_setting('mudaala.actor_user_id', true), '')
    OR current_setting('mudaala.task_worker', true) = 'true'
  )
  WITH CHECK (
    "ownerUserId" = NULLIF(current_setting('mudaala.actor_user_id', true), '')
    OR current_setting('mudaala.task_worker', true) = 'true'
  );

CREATE POLICY "deny_direct_api_clients" ON public."WorkflowTask"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "deny_direct_api_clients" ON public."WorkflowTaskEvent"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON TABLE public."WorkflowTask" FROM PUBLIC, anon, authenticated, mudaala_runtime;
REVOKE ALL ON TABLE public."WorkflowTaskEvent" FROM PUBLIC, anon, authenticated, mudaala_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public."WorkflowTask" TO mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."WorkflowTaskEvent" TO mudaala_runtime;

-- Identity, scope, submitter, payload and idempotency binding never change.
CREATE OR REPLACE FUNCTION public."mudaala_workflow_task_guard"()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  actor_user_id TEXT := NULLIF(current_setting('mudaala.actor_user_id', true), '');
  task_worker BOOLEAN := COALESCE(current_setting('mudaala.task_worker', true) = 'true', false);
  task_recovery BOOLEAN := COALESCE(current_setting('mudaala.task_recovery', true) = 'true', false);
  lease_token_hash TEXT := NULLIF(current_setting('mudaala.task_lease_token_hash', true), '');
  -- Explicit task_now is used for deterministic tests and query/trigger
  -- agreement. Live worker writes otherwise use the database wall clock at
  -- trigger execution, not the transaction-start timestamp.
  transition_now TIMESTAMP := COALESCE(
    NULLIF(current_setting('mudaala.task_now', true), '')::timestamptz AT TIME ZONE 'UTC',
    timezone('UTC', clock_timestamp())
  );
  valid_worker_lease BOOLEAN;
  valid_recovery BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF task_worker OR actor_user_id IS DISTINCT FROM NEW."ownerUserId"
       OR NEW."submittedByUserId" IS DISTINCT FROM NEW."ownerUserId"
       OR NEW."status" <> 'queued' OR NEW."version" <> 0
       OR NEW."attemptCount" <> 0 OR NEW."leaseTokenHash" IS NOT NULL
       OR NEW."leaseExpiresAt" IS NOT NULL OR NEW."cancelRequestedAt" IS NOT NULL
       OR NEW."result" IS NOT NULL OR NEW."failureCode" IS NOT NULL THEN
      RAISE EXCEPTION 'WorkflowTask must be created as an owner-submitted queued record'
        USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."ownerUserId" IS DISTINCT FROM OLD."ownerUserId"
     OR NEW."submittedByUserId" IS DISTINCT FROM OLD."submittedByUserId"
     OR NEW."taskType" IS DISTINCT FROM OLD."taskType"
     OR NEW."contractVersion" IS DISTINCT FROM OLD."contractVersion"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."payloadHash" IS DISTINCT FROM OLD."payloadHash"
     OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
     OR NEW."maxAttempts" IS DISTINCT FROM OLD."maxAttempts"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'WorkflowTask identity, submitter, payload and idempotency binding are immutable'
      USING ERRCODE = '55000';
  END IF;
  IF OLD."status" IN ('succeeded','failed','cancelled') THEN
    RAISE EXCEPTION 'Terminal WorkflowTask records are immutable'
      USING ERRCODE = '55000';
  END IF;
  IF NEW."version" <> OLD."version" + 1 THEN
    RAISE EXCEPTION 'WorkflowTask transitions must increment version exactly once'
      USING ERRCODE = '55000';
  END IF;

  IF OLD."status" = 'queued' AND NEW."status" = 'running' THEN
    IF NOT task_worker OR NEW."attemptCount" <> OLD."attemptCount" + 1
       OR NEW."leaseTokenHash" IS NULL OR NEW."leaseExpiresAt" IS NULL
       OR NEW."leaseExpiresAt" <= timezone('UTC', clock_timestamp())
       OR NEW."cancelRequestedAt" IS NOT NULL
       OR OLD."availableAt" > transition_now
        OR NEW."availableAt" IS DISTINCT FROM OLD."availableAt"
       OR NEW."result" IS DISTINCT FROM OLD."result" OR NEW."failureCode" IS NOT NULL THEN
      RAISE EXCEPTION 'WorkflowTask claim requires a worker-created live lease'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'queued' AND NEW."status" = 'cancelled' THEN
    IF task_worker OR actor_user_id IS DISTINCT FROM OLD."ownerUserId"
       OR NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."cancelRequestedAt" IS NULL
       OR NEW."availableAt" IS DISTINCT FROM OLD."availableAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode" THEN
      RAISE EXCEPTION 'Only the owner may cancel queued work'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'running' AND NEW."status" = 'cancel_requested' THEN
    IF task_worker OR actor_user_id IS DISTINCT FROM OLD."ownerUserId"
       OR NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS DISTINCT FROM OLD."leaseExpiresAt"
       OR NEW."cancelRequestedAt" IS NULL
       OR NEW."availableAt" IS DISTINCT FROM OLD."availableAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode" THEN
      RAISE EXCEPTION 'Only the owner may request cancellation of running work'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'running' AND NEW."status" = 'running' THEN
    IF NOT task_worker OR lease_token_hash IS DISTINCT FROM OLD."leaseTokenHash" THEN
      RAISE EXCEPTION 'Lease renewal requires the current live lease token'
        USING ERRCODE = '55000';
    END IF;
    IF OLD."leaseExpiresAt" IS NULL OR OLD."leaseExpiresAt" <= transition_now THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'workflow_task_lease_expired_at_write';
    END IF;
    IF NEW."leaseTokenHash" IS DISTINCT FROM OLD."leaseTokenHash"
       OR NEW."leaseExpiresAt" IS NULL OR NEW."leaseExpiresAt" <= OLD."leaseExpiresAt"
       OR NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."availableAt" IS DISTINCT FROM OLD."availableAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode" THEN
      RAISE EXCEPTION 'Lease renewal requires the current live lease token'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'running' AND NEW."status" IN ('succeeded','queued','failed') THEN
    IF task_worker AND lease_token_hash IS NOT DISTINCT FROM OLD."leaseTokenHash"
       AND OLD."leaseExpiresAt" IS NOT NULL AND OLD."leaseExpiresAt" <= transition_now THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'workflow_task_lease_expired_at_write';
    END IF;
    valid_worker_lease := task_worker
      AND lease_token_hash IS NOT DISTINCT FROM OLD."leaseTokenHash"
      AND OLD."leaseExpiresAt" IS NOT NULL
      AND OLD."leaseExpiresAt" > transition_now;
    valid_recovery := task_recovery
      AND OLD."leaseExpiresAt" IS NOT NULL
      AND OLD."leaseExpiresAt" <= transition_now
      AND NEW."status" IN ('queued','failed')
      AND (NEW."status" <> 'failed' OR OLD."attemptCount" >= OLD."maxAttempts");
    IF (NOT valid_worker_lease AND NOT valid_recovery)
       OR NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt" THEN
      RAISE EXCEPTION 'WorkflowTask outcome requires its live lease or expired-lease recovery'
        USING ERRCODE = '55000';
    END IF;
    IF NEW."status" = 'queued' AND (
      NEW."availableAt" <= transition_now
      OR NEW."failureCode" IS NULL
      OR NEW."attemptCount" >= NEW."maxAttempts"
    ) THEN
      RAISE EXCEPTION 'Retry scheduling requires a future availability time and failure classification'
        USING ERRCODE = '55000';
    END IF;
    IF NEW."status" = 'failed' AND NEW."failureCode" IS NULL THEN
      RAISE EXCEPTION 'Failed WorkflowTask records require a failure classification'
        USING ERRCODE = '55000';
    END IF;
    IF NEW."status" <> 'succeeded' AND NEW."result" IS DISTINCT FROM OLD."result" THEN
      RAISE EXCEPTION 'Only successful WorkflowTask outcomes may store a result'
        USING ERRCODE = '55000';
    END IF;
  ELSIF OLD."status" = 'cancel_requested' AND NEW."status" = 'cancelled' THEN
    IF task_worker AND lease_token_hash IS NOT DISTINCT FROM OLD."leaseTokenHash"
       AND OLD."leaseExpiresAt" IS NOT NULL AND OLD."leaseExpiresAt" <= transition_now THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'workflow_task_lease_expired_at_write';
    END IF;
    valid_worker_lease := task_worker
      AND lease_token_hash IS NOT DISTINCT FROM OLD."leaseTokenHash"
      AND OLD."leaseExpiresAt" IS NOT NULL
      AND OLD."leaseExpiresAt" > transition_now;
    valid_recovery := task_recovery
      AND OLD."leaseExpiresAt" IS NOT NULL
      AND OLD."leaseExpiresAt" <= transition_now;
    IF NOT valid_worker_lease AND NOT valid_recovery THEN
      RAISE EXCEPTION 'Cancellation completion requires the current lease or expired-lease recovery'
        USING ERRCODE = '55000';
    END IF;
    IF NEW."attemptCount" <> OLD."attemptCount"
       OR NEW."leaseTokenHash" IS NOT NULL OR NEW."leaseExpiresAt" IS NOT NULL
       OR NEW."cancelRequestedAt" IS DISTINCT FROM OLD."cancelRequestedAt"
       OR NEW."availableAt" IS DISTINCT FROM OLD."availableAt"
       OR NEW."result" IS DISTINCT FROM OLD."result"
       OR NEW."failureCode" IS DISTINCT FROM OLD."failureCode" THEN
      RAISE EXCEPTION 'Cancellation completion cannot alter task data'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid WorkflowTask state transition: % -> %', OLD."status", NEW."status"
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public."mudaala_workflow_task_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
DROP TRIGGER IF EXISTS "WorkflowTask_guard" ON public."WorkflowTask";
CREATE TRIGGER "WorkflowTask_guard" BEFORE INSERT OR UPDATE ON public."WorkflowTask"
  FOR EACH ROW EXECUTE FUNCTION public."mudaala_workflow_task_guard"();

CREATE OR REPLACE FUNCTION public."mudaala_workflow_task_event_reject_mutation"()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'WorkflowTaskEvent is append-only; UPDATE is prohibited'
    USING ERRCODE = '55000';
END
$function$;
REVOKE ALL ON FUNCTION public."mudaala_workflow_task_event_reject_mutation"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
DROP TRIGGER IF EXISTS "WorkflowTaskEvent_reject_mutation" ON public."WorkflowTaskEvent";
CREATE TRIGGER "WorkflowTaskEvent_reject_mutation" BEFORE UPDATE ON public."WorkflowTaskEvent"
  FOR EACH ROW EXECUTE FUNCTION public."mudaala_workflow_task_event_reject_mutation"();

-- Every event must describe the current committed task version and an actor
-- admitted by the corresponding owner, worker or recovery transaction scope.
CREATE OR REPLACE FUNCTION public."mudaala_workflow_task_event_guard"()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  task_status TEXT;
  task_version INTEGER;
  task_attempt_count INTEGER;
  task_max_attempts INTEGER;
  previous_status TEXT;
  actor_user_id TEXT := NULLIF(current_setting('mudaala.actor_user_id', true), '');
  task_worker BOOLEAN := COALESCE(current_setting('mudaala.task_worker', true) = 'true', false);
  task_recovery BOOLEAN := COALESCE(current_setting('mudaala.task_recovery', true) = 'true', false);
BEGIN
  SELECT "status", "version", "attemptCount", "maxAttempts"
    INTO task_status, task_version, task_attempt_count, task_max_attempts
  FROM public."WorkflowTask"
  WHERE "id" = NEW."taskId" AND "ownerUserId" = NEW."ownerUserId";

  IF task_version IS NULL OR task_version <> NEW."version" OR task_status <> NEW."toStatus" THEN
    RAISE EXCEPTION 'WorkflowTaskEvent must describe the current task version and status'
      USING ERRCODE = '55000';
  END IF;

  IF NEW."version" = 0 THEN
    IF NEW."fromStatus" IS NOT NULL OR NEW."toStatus" <> 'queued'
       OR NEW."eventType" <> 'task_created' OR NEW."actorType" <> 'user' THEN
      RAISE EXCEPTION 'Initial task evidence must describe owner-created work'
        USING ERRCODE = '55000';
    END IF;
  ELSE
    SELECT "toStatus" INTO previous_status
    FROM public."WorkflowTaskEvent"
    WHERE "taskId" = NEW."taskId" AND "ownerUserId" = NEW."ownerUserId"
      AND "version" = NEW."version" - 1;
    IF previous_status IS NULL OR NEW."fromStatus" IS DISTINCT FROM previous_status THEN
      RAISE EXCEPTION 'WorkflowTaskEvent source status must match the preceding version'
        USING ERRCODE = '55000';
    END IF;
    IF NOT (
      (NEW."fromStatus" = 'queued' AND NEW."toStatus" = 'running' AND NEW."eventType" = 'task_claimed' AND NEW."actorType" = 'worker')
      OR (NEW."fromStatus" = 'queued' AND NEW."toStatus" = 'cancelled' AND NEW."eventType" = 'task_cancelled_before_claim' AND NEW."actorType" = 'user')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'cancel_requested' AND NEW."eventType" = 'cancellation_requested' AND NEW."actorType" = 'user')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'running' AND NEW."eventType" = 'lease_renewed' AND NEW."actorType" = 'worker')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'succeeded' AND NEW."eventType" = 'task_succeeded' AND NEW."actorType" = 'worker')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'queued' AND NEW."eventType" = 'task_retry_scheduled' AND NEW."actorType" = 'worker')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'queued' AND NEW."eventType" = 'lease_expired_recovered' AND NEW."actorType" = 'system')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'failed' AND NEW."eventType" IN ('task_failed','task_attempts_exhausted') AND NEW."actorType" = 'worker')
      OR (NEW."fromStatus" = 'running' AND NEW."toStatus" = 'failed' AND NEW."eventType" = 'lease_expired_failed' AND NEW."actorType" = 'system')
      OR (NEW."fromStatus" = 'cancel_requested' AND NEW."toStatus" = 'cancelled' AND NEW."eventType" = 'task_cancelled' AND NEW."actorType" = 'worker')
      OR (NEW."fromStatus" = 'cancel_requested' AND NEW."toStatus" = 'cancelled' AND NEW."eventType" = 'expired_cancel_completed' AND NEW."actorType" = 'system')
    ) THEN
      RAISE EXCEPTION 'WorkflowTaskEvent type and actor do not match the authorized state transition'
        USING ERRCODE = '55000';
    END IF;
    IF NEW."eventType" IN ('task_attempts_exhausted','lease_expired_failed')
       AND task_attempt_count < task_max_attempts THEN
      RAISE EXCEPTION 'Attempts-exhausted evidence requires the maximum attempt count'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  IF NEW."actorType" = 'user' THEN
    IF task_worker OR actor_user_id IS DISTINCT FROM NEW."actorRef"
       OR actor_user_id IS DISTINCT FROM NEW."ownerUserId" THEN
      RAISE EXCEPTION 'User task events must be attributed to the authenticated owner'
        USING ERRCODE = '55000';
    END IF;
  ELSIF NEW."actorType" = 'worker' THEN
    IF NOT task_worker OR NULLIF(NEW."actorRef", '') IS NULL THEN
      RAISE EXCEPTION 'Worker task events require an internal worker scope and actor reference'
        USING ERRCODE = '55000';
    END IF;
  ELSIF NEW."actorType" = 'system' THEN
    IF NOT task_recovery OR NEW."actorRef" IS DISTINCT FROM 'lease-recovery' THEN
      RAISE EXCEPTION 'System task events are reserved for lease recovery'
        USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public."mudaala_workflow_task_event_guard"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
DROP TRIGGER IF EXISTS "WorkflowTaskEvent_guard" ON public."WorkflowTaskEvent";
CREATE TRIGGER "WorkflowTaskEvent_guard" BEFORE INSERT ON public."WorkflowTaskEvent"
  FOR EACH ROW EXECUTE FUNCTION public."mudaala_workflow_task_event_guard"();

-- A task insert/update cannot commit without matching evidence in the same
-- transaction. The deferred check runs after the helper has appended the event.
CREATE OR REPLACE FUNCTION public."mudaala_workflow_task_require_event"()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  recorded_status TEXT;
BEGIN
  SELECT "toStatus" INTO recorded_status
  FROM public."WorkflowTaskEvent"
  WHERE "taskId" = NEW."id"
    AND "ownerUserId" = NEW."ownerUserId"
    AND "version" = NEW."version";
  IF recorded_status IS DISTINCT FROM NEW."status" THEN
    RAISE EXCEPTION 'WorkflowTask version % must have matching transition evidence', NEW."version"
      USING ERRCODE = '55000';
  END IF;
  -- A claim must still have a live lease at commit, not merely when its row
  -- update ran. This rolls back both the claim and its event if the lease
  -- expires while the transaction is finishing.
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" = 'queued' AND NEW."status" = 'running'
       AND (NEW."leaseExpiresAt" IS NULL
         OR NEW."leaseExpiresAt" <= timezone('UTC', clock_timestamp())) THEN
      RAISE EXCEPTION 'workflow_task_claim_lease_expired_at_commit'
        USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NULL;
END
$function$;
REVOKE ALL ON FUNCTION public."mudaala_workflow_task_require_event"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
DROP TRIGGER IF EXISTS "WorkflowTask_require_event" ON public."WorkflowTask";
CREATE CONSTRAINT TRIGGER "WorkflowTask_require_event"
  AFTER INSERT OR UPDATE ON public."WorkflowTask"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public."mudaala_workflow_task_require_event"();

COMMENT ON TABLE public."WorkflowTask" IS 'Owner-scoped coordination records; not a duplicate of any Mudaala domain record.';
COMMENT ON TABLE public."WorkflowTaskEvent" IS 'Append-only transition evidence for WorkflowTask.';
