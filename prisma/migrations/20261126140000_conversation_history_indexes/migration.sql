-- Keyset history pages read by parent and a stable descending timestamp/id pair.
-- Replace the shorter prefix indexes so the database can satisfy both filters
-- and deterministic ordering without a per-request in-memory sort.
DROP INDEX IF EXISTS public."EnquiryMessage_enquiryId_createdAt_idx";
CREATE INDEX IF NOT EXISTS "EnquiryMessage_enquiryId_createdAt_id_idx"
  ON public."EnquiryMessage" ("enquiryId", "createdAt", "id");

DROP INDEX IF EXISTS public."RetailerApplicationEvent_applicationId_createdAt_idx";
CREATE INDEX IF NOT EXISTS "RetailerApplicationEvent_applicationId_createdAt_id_idx"
  ON public."RetailerApplicationEvent" ("applicationId", "createdAt", "id");
