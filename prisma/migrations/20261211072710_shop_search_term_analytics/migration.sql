-- Privacy-preserving, per-shop daily word counts for the public "Search this shop" control.
-- Store words and aggregate counters only: never raw query strings, buyer IDs, IPs or sessions.
CREATE TABLE "ShopSearchTermDaily" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "term" VARCHAR(32) NOT NULL,
  "searches" INTEGER NOT NULL DEFAULT 0,
  "zeroResultSearches" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShopSearchTermDaily_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ShopSearchTermDaily_day_format_check" CHECK ("day" ~ '^\\d{4}-\\d{2}-\\d{2}$'),
  CONSTRAINT "ShopSearchTermDaily_term_check" CHECK (
    length("term") BETWEEN 2 AND 32 AND "term" = lower("term")
  ),
  CONSTRAINT "ShopSearchTermDaily_counts_nonnegative_check" CHECK (
    "searches" >= 0 AND "zeroResultSearches" >= 0 AND "zeroResultSearches" <= "searches"
  )
);

CREATE UNIQUE INDEX "ShopSearchTermDaily_ownerId_day_term_key"
  ON "ShopSearchTermDaily"("ownerId", "day", "term");
CREATE INDEX "ShopSearchTermDaily_ownerId_day_idx"
  ON "ShopSearchTermDaily"("ownerId", "day");
CREATE INDEX "ShopSearchTermDaily_ownerId_term_day_idx"
  ON "ShopSearchTermDaily"("ownerId", "term", "day");

ALTER TABLE "ShopSearchTermDaily" ADD CONSTRAINT "ShopSearchTermDaily_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE public."ShopSearchTermDaily" ENABLE ROW LEVEL SECURITY;
CREATE POLICY deny_direct_api_clients ON public."ShopSearchTermDaily"
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."ShopSearchTermDaily" TO mudaala_runtime;
CREATE POLICY mudaala_runtime_access ON public."ShopSearchTermDaily"
  FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
