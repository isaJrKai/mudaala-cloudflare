-- Preserve the product features a buyer saved so mutable merchant edits
-- cannot rewrite the original preference evidence used by affinity ranking.
ALTER TABLE public."SavedProduct"
  ADD COLUMN "affinitySnapshot" JSONB;

ALTER TABLE public."SavedProduct"
  ADD CONSTRAINT "SavedProduct_affinitySnapshot_object_check"
  CHECK (
    "affinitySnapshot" IS NULL
    OR jsonb_typeof("affinitySnapshot") = 'object'
  );
