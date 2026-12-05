-- Semantic image roles allow each grammar to select the right photograph.
-- Existing photos remain in their current JSON array; all start unclassified.
ALTER TABLE public."Listing"
  ADD COLUMN IF NOT EXISTS "imageRoles" JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public."Listing"."imageRoles" IS
  'Seller-assigned semantic roles for existing listing photo URLs: MODEL, PACKSHOT, SCENE, TECHNICAL, DETAIL. Unknown photos remain unclassified.';
