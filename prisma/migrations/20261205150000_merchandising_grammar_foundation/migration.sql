-- Additive typed merchandising data and category-level showroom grammar bindings.
-- Legacy Listing.attributes JSON and existing showroom templates remain intact.
CREATE TABLE IF NOT EXISTS public."ListingAttribute" (
"id" TEXT PRIMARY KEY,"listingId" TEXT NOT NULL,"key" TEXT NOT NULL,"label" TEXT NOT NULL,
"valueType" TEXT NOT NULL,"textValue" TEXT,"numericValue" DECIMAL(18,6),"booleanValue" BOOLEAN,"unit" TEXT,
"displayOrder" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
CONSTRAINT "ListingAttribute_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES public."Listing"("id") ON DELETE CASCADE,
CONSTRAINT "ListingAttribute_valueType_check" CHECK ("valueType" IN ('TEXT','NUMBER','BOOLEAN','MEASUREMENT')),
CONSTRAINT "ListingAttribute_value_shape_check" CHECK (
("valueType"='TEXT' AND "textValue" IS NOT NULL AND "numericValue" IS NULL AND "booleanValue" IS NULL AND "unit" IS NULL)
OR ("valueType"='NUMBER' AND "textValue" IS NULL AND "numericValue" IS NOT NULL AND "booleanValue" IS NULL AND "unit" IS NULL)
OR ("valueType"='BOOLEAN' AND "textValue" IS NULL AND "numericValue" IS NULL AND "booleanValue" IS NOT NULL AND "unit" IS NULL)
OR ("valueType"='MEASUREMENT' AND "textValue" IS NULL AND "numericValue" IS NOT NULL AND "booleanValue" IS NULL AND "unit" IS NOT NULL AND length(trim("unit")) > 0)
),
CONSTRAINT "ListingAttribute_displayOrder_check" CHECK ("displayOrder">=0),
CONSTRAINT "ListingAttribute_listingId_key_key" UNIQUE ("listingId","key"));
CREATE INDEX IF NOT EXISTS "ListingAttribute_listingId_displayOrder_idx" ON public."ListingAttribute"("listingId","displayOrder");
CREATE INDEX IF NOT EXISTS "ListingAttribute_key_valueType_numericValue_idx" ON public."ListingAttribute"("key","valueType","numericValue");

CREATE TABLE IF NOT EXISTS public."ShowroomCategoryGrammar" (
"id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL,"categoryKey" TEXT NOT NULL,"grammarId" TEXT NOT NULL,
"source" TEXT NOT NULL DEFAULT 'PLATFORM_DEFAULT',"confirmedAt" TIMESTAMP(3),"createdByUserId" TEXT,
"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
CONSTRAINT "ShowroomCategoryGrammar_userId_fkey" FOREIGN KEY ("userId") REFERENCES public."User"("id") ON DELETE CASCADE,
CONSTRAINT "ShowroomCategoryGrammar_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES public."User"("id") ON DELETE SET NULL,
CONSTRAINT "ShowroomCategoryGrammar_grammarId_check" CHECK ("grammarId" IN ('EDITORIAL','AISLE','SPECIFICATION','ROOM')),
CONSTRAINT "ShowroomCategoryGrammar_source_check" CHECK ("source" IN ('PLATFORM_DEFAULT','MERCHANT_CONFIRMED')),
CONSTRAINT "ShowroomCategoryGrammar_userId_categoryKey_key" UNIQUE ("userId","categoryKey"));
CREATE INDEX IF NOT EXISTS "ShowroomCategoryGrammar_userId_grammarId_idx" ON public."ShowroomCategoryGrammar"("userId","grammarId");

CREATE TABLE IF NOT EXISTS public."ShowroomGrammarAudit" (
"id" TEXT PRIMARY KEY,"ownerId" TEXT NOT NULL,"actorUserId" TEXT,"categoryKey" TEXT NOT NULL,
"previousGrammarId" TEXT,"grammarId" TEXT NOT NULL,"action" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
CONSTRAINT "ShowroomGrammarAudit_grammarId_check" CHECK ("grammarId" IN ('EDITORIAL','AISLE','SPECIFICATION','ROOM')),
CONSTRAINT "ShowroomGrammarAudit_previousGrammarId_check" CHECK ("previousGrammarId" IS NULL OR "previousGrammarId" IN ('EDITORIAL','AISLE','SPECIFICATION','ROOM')),
CONSTRAINT "ShowroomGrammarAudit_action_check" CHECK ("action" IN ('CREATED','MERCHANT_CONFIRMED','CHANGED','RESET')));
CREATE INDEX IF NOT EXISTS "ShowroomGrammarAudit_ownerId_categoryKey_createdAt_idx" ON public."ShowroomGrammarAudit"("ownerId","categoryKey","createdAt");
CREATE INDEX IF NOT EXISTS "ShowroomGrammarAudit_actorUserId_createdAt_idx" ON public."ShowroomGrammarAudit"("actorUserId","createdAt");

ALTER TABLE public."ListingAttribute" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ShowroomCategoryGrammar" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ShowroomGrammarAudit" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."ListingAttribute";
CREATE POLICY "mudaala_runtime_access" ON public."ListingAttribute" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."ShowroomCategoryGrammar";
CREATE POLICY "mudaala_runtime_access" ON public."ShowroomCategoryGrammar" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "mudaala_runtime_access" ON public."ShowroomGrammarAudit";
CREATE POLICY "mudaala_runtime_access" ON public."ShowroomGrammarAudit" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public."ListingAttribute" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public."ListingAttribute" TO mudaala_runtime;
REVOKE ALL ON TABLE public."ShowroomCategoryGrammar" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public."ShowroomCategoryGrammar" TO mudaala_runtime;
REVOKE ALL ON TABLE public."ShowroomGrammarAudit" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON TABLE public."ShowroomGrammarAudit" TO mudaala_runtime;
REVOKE UPDATE,DELETE ON TABLE public."ShowroomGrammarAudit" FROM mudaala_runtime;

CREATE OR REPLACE FUNCTION public."mudaala_showroom_grammar_audit_reject_mutation"()
RETURNS trigger LANGUAGE plpgsql SET search_path=''
AS $function$ BEGIN
RAISE EXCEPTION 'ShowroomGrammarAudit is append-only; UPDATE and DELETE are prohibited' USING ERRCODE='55000';
END $function$;
REVOKE ALL ON FUNCTION public."mudaala_showroom_grammar_audit_reject_mutation"() FROM PUBLIC,anon,authenticated,mudaala_runtime;
DROP TRIGGER IF EXISTS "ShowroomGrammarAudit_reject_mutation" ON public."ShowroomGrammarAudit";
CREATE TRIGGER "ShowroomGrammarAudit_reject_mutation" BEFORE UPDATE OR DELETE ON public."ShowroomGrammarAudit"
FOR EACH ROW EXECUTE FUNCTION public."mudaala_showroom_grammar_audit_reject_mutation"();

COMMENT ON TABLE public."ListingAttribute" IS 'Typed product attributes for grammar-aware search, filtering and merchandising; legacy JSON remains during migration.';
COMMENT ON TABLE public."ShowroomCategoryGrammar" IS 'Merchant-owned category-to-merchandising-grammar assignments.';
COMMENT ON TABLE public."ShowroomGrammarAudit" IS 'Append-only history of category grammar assignments and merchant confirmations.';
