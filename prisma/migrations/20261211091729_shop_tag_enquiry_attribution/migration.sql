-- Link a private buyer enquiry to the active physical shop tag that introduced it.
-- The source is an optional FK; legacy enquiries and non-tag enquiries remain unchanged.
ALTER TABLE "Enquiry"
  ADD COLUMN "sourceTagId" TEXT;

CREATE INDEX "Enquiry_sourceTagId_createdAt_idx"
  ON "Enquiry"("sourceTagId", "createdAt");

ALTER TABLE "Enquiry"
  ADD CONSTRAINT "Enquiry_sourceTagId_fkey"
  FOREIGN KEY ("sourceTagId") REFERENCES "ShopTag"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
