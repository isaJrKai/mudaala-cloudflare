-- Immutable audit history with detached actor identity.
-- actorId is accepted as a compatibility-only INSERT field during rolling deploys;
-- the trigger maps it to AuditActor and clears it before persistence.
CREATE TABLE IF NOT EXISTS public."AuditActor" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditActor_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES public."User"("id") ON DELETE SET NULL
);
ALTER TABLE public."AuditLog" ADD COLUMN IF NOT EXISTS "actorRef" TEXT;

-- actorId is compatibility-only input, not a live identity relation. Remove
-- any legacy FK so account deletion can never mutate immutable audit events.
DO $legacy_actor_fk$
DECLARE constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint AS c
    JOIN pg_attribute AS a
      ON a.attrelid = c.conrelid
     AND a.attname = 'actorId'
     AND NOT a.attisdropped
    WHERE c.conrelid = 'public."AuditLog"'::regclass
      AND c.contype = 'f'
      AND a.attnum = ANY(c.conkey)
  LOOP
    EXECUTE format('ALTER TABLE public."AuditLog" DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END
$legacy_actor_fk$;

-- An event's opaque actor reference must never be rewritten by deleting a
-- mapping row. Account deletion detaches AuditActor.userId; it does not delete
-- the mapping row or mutate AuditLog.actorRef.
ALTER TABLE public."AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_actorRef_fkey";
ALTER TABLE public."AuditLog" ADD CONSTRAINT "AuditLog_actorRef_fkey"
  FOREIGN KEY ("actorRef") REFERENCES public."AuditActor"("id") ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS "AuditActor_userId_key" ON public."AuditActor"("userId");
CREATE INDEX IF NOT EXISTS "AuditLog_actorRef_createdAt_idx" ON public."AuditLog"("actorRef","createdAt");

INSERT INTO public."AuditActor" ("id","userId","createdAt")
SELECT 'actor_' || gen_random_uuid()::text, actors."actorId", CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "actorId" FROM public."AuditLog" WHERE "actorId" IS NOT NULL) AS actors
JOIN public."User" AS u ON u."id"=actors."actorId"
ON CONFLICT ("userId") DO NOTHING;
UPDATE public."AuditLog" AS event
SET "actorRef"=actor."id"
FROM public."AuditActor" AS actor
WHERE event."actorId"=actor."userId" AND event."actorRef" IS NULL;
UPDATE public."AuditLog"
SET "actorId"=NULL,
    "metadata"=CASE WHEN "metadata" IS NULL THEN NULL ELSE "metadata" - 'accountName' END
WHERE "actorId" IS NOT NULL OR ("metadata" IS NOT NULL AND "metadata" ? 'accountName');

ALTER TABLE public."AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AuditActor" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."AuditLog";
CREATE POLICY "mudaala_runtime_access" ON public."AuditLog" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."AuditActor";
CREATE POLICY "mudaala_runtime_access" ON public."AuditActor" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public."AuditLog" FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE ON TABLE public."AuditLog" FROM mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."AuditLog" TO mudaala_runtime;
REVOKE ALL ON TABLE public."AuditActor" FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE ON TABLE public."AuditActor" FROM mudaala_runtime;
GRANT SELECT, INSERT ON TABLE public."AuditActor" TO mudaala_runtime;

CREATE OR REPLACE FUNCTION public."mudaala_audit_normalize_actor"()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE resolved_actor_ref TEXT;
BEGIN
  IF NEW."actorId" IS NOT NULL THEN
    INSERT INTO public."AuditActor" ("id","userId","createdAt")
    SELECT 'actor_' || gen_random_uuid()::text,u."id",CURRENT_TIMESTAMP
    FROM public."User" AS u WHERE u."id"=NEW."actorId"
    ON CONFLICT ("userId") DO NOTHING;
    SELECT actor."id" INTO resolved_actor_ref
    FROM public."AuditActor" AS actor
    WHERE actor."userId"=NEW."actorId";
    IF resolved_actor_ref IS NOT NULL THEN
      IF NEW."actorRef" IS NOT NULL AND NEW."actorRef"<>resolved_actor_ref THEN
        RAISE EXCEPTION 'Audit actor identity does not match actor reference';
      END IF;
      NEW."actorRef":=resolved_actor_ref;
    END IF;
  END IF;
  NEW."actorId":=NULL;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public."mudaala_audit_normalize_actor"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
DROP TRIGGER IF EXISTS "AuditLog_normalize_actor" ON public."AuditLog";
CREATE TRIGGER "AuditLog_normalize_actor" BEFORE INSERT ON public."AuditLog"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_audit_normalize_actor"();

CREATE OR REPLACE FUNCTION public."mudaala_audit_reject_mutation"()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only; UPDATE and DELETE are prohibited' USING ERRCODE='55000';
END
$function$;
REVOKE ALL ON FUNCTION public."mudaala_audit_reject_mutation"() FROM PUBLIC, anon, authenticated, mudaala_runtime;
DROP TRIGGER IF EXISTS "AuditLog_reject_mutation" ON public."AuditLog";
CREATE TRIGGER "AuditLog_reject_mutation" BEFORE UPDATE OR DELETE ON public."AuditLog"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_audit_reject_mutation"();

COMMENT ON TABLE public."AuditActor" IS 'Pseudonymous actor identity mapping. User deletion detaches identity while audit events remain immutable.';
COMMENT ON TABLE public."AuditLog" IS 'Append-only audit events. actorId is compatibility-only input; actorRef stores opaque attribution.';
COMMENT ON COLUMN public."AuditLog"."actorId" IS 'Deprecated ingestion-only compatibility input. The INSERT trigger clears this field before persistence.';
