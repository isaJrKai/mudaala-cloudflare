-- Canonical product identity is separate from each merchant's offer.
-- Identity matching is exact and conservative: title, taxonomy/category, brand,
-- model, unit, country and canonical JSON attributes must all match. Price,
-- stock, location, seller and availability are intentionally excluded.
-- No listing, enquiry, sale or inventory rows are merged or deleted.

CREATE TABLE "CanonicalProduct" (
  "id" TEXT NOT NULL,
  "identityKey" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "taxonomyId" TEXT,
  "brand" TEXT,
  "model" TEXT,
  "attributes" JSONB,
  "country" TEXT NOT NULL DEFAULT 'UG',
  "unit" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CanonicalProduct_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CanonicalProduct_identityKey_key" ON "CanonicalProduct"("identityKey");
CREATE INDEX "CanonicalProduct_taxonomyId_idx" ON "CanonicalProduct"("taxonomyId");
CREATE INDEX "CanonicalProduct_category_idx" ON "CanonicalProduct"("category");

ALTER TABLE "Listing" ADD COLUMN "canonicalProductId" TEXT;
CREATE INDEX "Listing_canonicalProductId_idx" ON "Listing"("canonicalProductId");
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_canonicalProductId_fkey"
  FOREIGN KEY ("canonicalProductId") REFERENCES "CanonicalProduct"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- PostgreSQL JSONB text is deterministic for an equivalent JSON value, making
-- attributes part of an exact identity signature without fuzzy matching.
CREATE OR REPLACE FUNCTION public.canonical_product_identity_key(
  p_country TEXT, p_taxonomy_id TEXT, p_category TEXT, p_brand TEXT,
  p_model TEXT, p_title TEXT, p_unit TEXT, p_attributes JSONB
) RETURNS TEXT
LANGUAGE SQL IMMUTABLE PARALLEL SAFE AS $$
  SELECT md5(
    lower(regexp_replace(btrim(COALESCE(p_country, 'UG')), E'\\s+', ' ', 'g')) || chr(31) ||
    lower(regexp_replace(btrim(COALESCE(NULLIF(p_taxonomy_id, ''), p_category, 'other')), E'\\s+', ' ', 'g')) || chr(31) ||
    lower(regexp_replace(btrim(COALESCE(p_brand, '')), E'\\s+', ' ', 'g')) || chr(31) ||
    lower(regexp_replace(btrim(COALESCE(p_model, '')), E'\\s+', ' ', 'g')) || chr(31) ||
    lower(regexp_replace(btrim(COALESCE(p_title, '')), E'\\s+', ' ', 'g')) || chr(31) ||
    lower(regexp_replace(btrim(COALESCE(p_unit, '')), E'\\s+', ' ', 'g')) || chr(31) ||
    COALESCE(p_attributes::TEXT, '!NULL!')
  );
$$;

-- Backfill every existing offer. Identical offers may point to one canonical
-- product, but their individual Listing rows and commercial history stay intact.
WITH keyed AS (
  SELECT l.*, public.canonical_product_identity_key(
    l."country", l."taxonomyId", l."category", l."brand", l."model",
    l."title", l."unit", l."attributes"
  ) AS identity_key
  FROM "Listing" AS l WHERE l."type" = 'OFFER'
), representatives AS (
  SELECT DISTINCT ON (identity_key)
    identity_key, "title", "category", "taxonomyId", "brand", "model",
    "attributes", "country", "unit"
  FROM keyed ORDER BY identity_key, "createdAt" ASC, id ASC
)
INSERT INTO "CanonicalProduct" (
  "id", "identityKey", "title", "category", "taxonomyId", "brand",
  "model", "attributes", "country", "unit", "createdAt", "updatedAt"
)
SELECT 'cp_' || identity_key, identity_key, "title", "category", "taxonomyId",
       "brand", "model", "attributes", "country", "unit", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM representatives
ON CONFLICT ("identityKey") DO NOTHING;

UPDATE "Listing" AS l
SET "canonicalProductId" = 'cp_' || public.canonical_product_identity_key(
  l."country", l."taxonomyId", l."category", l."brand", l."model",
  l."title", l."unit", l."attributes"
)
WHERE l."type" = 'OFFER';

-- Keep identity assignment in PostgreSQL so every creation path uses one rule.
CREATE OR REPLACE FUNCTION public.assign_listing_canonical_product()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE computed_key TEXT;
BEGIN
  IF NEW."type" <> 'OFFER' THEN
    NEW."canonicalProductId" := NULL;
    RETURN NEW;
  END IF;
  computed_key := public.canonical_product_identity_key(
    NEW."country", NEW."taxonomyId", NEW."category", NEW."brand", NEW."model",
    NEW."title", NEW."unit", NEW."attributes"
  );
  INSERT INTO "CanonicalProduct" (
    "id", "identityKey", "title", "category", "taxonomyId", "brand",
    "model", "attributes", "country", "unit", "createdAt", "updatedAt"
  ) VALUES (
    'cp_' || computed_key, computed_key, NEW."title", NEW."category",
    NEW."taxonomyId", NEW."brand", NEW."model", NEW."attributes",
    NEW."country", NEW."unit", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ) ON CONFLICT ("identityKey") DO NOTHING;
  NEW."canonicalProductId" := 'cp_' || computed_key;
  RETURN NEW;
END;
$$;

CREATE TRIGGER listing_assign_canonical_product
  BEFORE INSERT OR UPDATE OF "type", "title", "category", "taxonomyId", "brand",
    "model", "attributes", "country", "unit"
  ON "Listing" FOR EACH ROW
  EXECUTE FUNCTION public.assign_listing_canonical_product();

-- The application runtime is the only ordinary role allowed to access this
-- private catalogue; direct Supabase Data API roles remain denied.
ALTER TABLE public."CanonicalProduct" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."CanonicalProduct" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."CanonicalProduct" TO mudaala_runtime;
CREATE POLICY deny_direct_api_clients ON public."CanonicalProduct"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY mudaala_runtime_access ON public."CanonicalProduct"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);

REVOKE ALL ON FUNCTION public.canonical_product_identity_key(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.canonical_product_identity_key(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO mudaala_runtime;
REVOKE ALL ON FUNCTION public.assign_listing_canonical_product() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_listing_canonical_product() TO mudaala_runtime;
