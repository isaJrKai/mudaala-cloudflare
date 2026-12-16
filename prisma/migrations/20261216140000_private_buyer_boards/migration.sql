-- Private buyer boards group existing SavedProduct rows. The board item
-- foreign keys carry ownerId on both sides so a row cannot join one buyer's
-- board to another buyer's shortlist, even if identifiers are guessed.
BEGIN;

CREATE UNIQUE INDEX "SavedProduct_id_userId_key"
  ON public."SavedProduct" ("id", "userId");

CREATE TABLE public."ProductBoard" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "name" VARCHAR(48) NOT NULL,
  "nameKey" VARCHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductBoard_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductBoard_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES public."User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductBoard_id_ownerId_key" UNIQUE ("id", "ownerId"),
  CONSTRAINT "ProductBoard_ownerId_nameKey_key" UNIQUE ("ownerId", "nameKey")
);

CREATE INDEX "ProductBoard_ownerId_updatedAt_idx"
  ON public."ProductBoard" ("ownerId", "updatedAt");

CREATE TABLE public."ProductBoardItem" (
  "id" TEXT NOT NULL,
  "boardId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "savedProductId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductBoardItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductBoardItem_boardId_ownerId_fkey"
    FOREIGN KEY ("boardId", "ownerId")
    REFERENCES public."ProductBoard"("id", "ownerId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductBoardItem_savedProductId_ownerId_fkey"
    FOREIGN KEY ("savedProductId", "ownerId")
    REFERENCES public."SavedProduct"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ProductBoardItem_boardId_savedProductId_key"
    UNIQUE ("boardId", "savedProductId")
);

CREATE INDEX "ProductBoardItem_ownerId_boardId_createdAt_idx"
  ON public."ProductBoardItem" ("ownerId", "boardId", "createdAt");

DO $boards$
DECLARE
  table_name TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mudaala_runtime') THEN
    RAISE EXCEPTION 'mudaala_runtime role is required';
  END IF;
  FOREACH table_name IN ARRAY ARRAY['ProductBoard', 'ProductBoardItem'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY deny_direct_api_clients ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      table_name
    );
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mudaala_runtime',
      table_name
    );
    EXECUTE format(
      'CREATE POLICY mudaala_runtime_access ON public.%I FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END
$boards$;

COMMIT;
