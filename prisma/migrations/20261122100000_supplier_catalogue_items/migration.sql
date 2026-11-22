-- Private supplier catalogue items and optional supplier-only retail storefronts.
-- Supplier items are never consumer Listings and remain behind the Worker API boundary.

ALTER TABLE public."BusinessProfile"
  ADD COLUMN "retailStorefrontEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE public."SupplierCatalogueItem" (
  "id" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL,
  "photos" TEXT NOT NULL DEFAULT '[]',
  "unit" TEXT,
  "availabilityStatus" TEXT NOT NULL DEFAULT 'AVAILABLE_ON_ORDER',
  "isPublicPreview" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SupplierCatalogueItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupplierCatalogueItem_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupplierCatalogueItem_availability_check"
    CHECK ("availabilityStatus" IN ('IN_STOCK','AVAILABLE_ON_ORDER','OUT_OF_STOCK')),
  CONSTRAINT "SupplierCatalogueItem_title_check"
    CHECK (char_length(trim("title")) BETWEEN 2 AND 120),
  CONSTRAINT "SupplierCatalogueItem_category_check"
    CHECK (char_length(trim("category")) BETWEEN 1 AND 80)
);
CREATE INDEX "SupplierCatalogueItem_supplierId_isActive_updatedAt_idx"
  ON public."SupplierCatalogueItem"("supplierId","isActive","updatedAt");

ALTER TABLE public."WholesaleProgrammeProduct"
  ALTER COLUMN "listingId" DROP NOT NULL,
  ADD COLUMN "supplierCatalogueItemId" TEXT,
  ADD COLUMN "unit" TEXT;

ALTER TABLE public."WholesaleProgrammeProduct"
  ADD CONSTRAINT "WholesaleProgrammeProduct_supplierCatalogueItemId_fkey"
    FOREIGN KEY ("supplierCatalogueItemId") REFERENCES public."SupplierCatalogueItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WholesaleProgrammeProduct_one_source_check"
    CHECK ((("listingId" IS NOT NULL)::integer + ("supplierCatalogueItemId" IS NOT NULL)::integer) = 1);

CREATE UNIQUE INDEX "WholesaleProgrammeProduct_programmeId_supplierCatalogueItemId_key"
  ON public."WholesaleProgrammeProduct"("programmeId","supplierCatalogueItemId");
CREATE INDEX "WholesaleProgrammeProduct_supplierCatalogueItemId_idx"
  ON public."WholesaleProgrammeProduct"("supplierCatalogueItemId");

-- The relationship now grants access to either kind of product, not only public Listings.
ALTER TABLE public."WholesalePartnership"
  RENAME COLUMN "allowedListingIds" TO "allowedProductIds";

ALTER TABLE public."SupplierCatalogueItem" ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_direct_api_clients
  ON public."SupplierCatalogueItem"
  FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public."SupplierCatalogueItem" TO mudaala_runtime;
CREATE POLICY mudaala_runtime_access
  ON public."SupplierCatalogueItem"
  FOR ALL TO mudaala_runtime
  USING (true) WITH CHECK (true);
