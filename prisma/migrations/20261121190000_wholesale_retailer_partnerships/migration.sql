-- Wholesaler-defined retailer programmes and private applications.
CREATE TABLE "WholesaleProgramme" (
  "id" TEXT NOT NULL,
  "wholesalerId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "requirements" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "benefits" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "termsText" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleProgramme_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleProgramme_wholesalerId_fkey" FOREIGN KEY ("wholesalerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WholesaleProgramme_wholesalerId_key" ON "WholesaleProgramme"("wholesalerId");
CREATE INDEX "WholesaleProgramme_status_updatedAt_idx" ON "WholesaleProgramme"("status", "updatedAt");

CREATE TABLE "WholesaleApplication" (
  "id" TEXT NOT NULL,
  "programmeId" TEXT NOT NULL,
  "retailerId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "businessNameSnapshot" TEXT NOT NULL,
  "profileSnapshot" JSONB NOT NULL,
  "answers" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "evidence" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "applicantMessage" TEXT,
  "reviewMessage" TEXT,
  "reviewerId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleApplication_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleApplication_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "WholesaleProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleApplication_retailerId_fkey" FOREIGN KEY ("retailerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "WholesaleApplication_programmeId_retailerId_key" ON "WholesaleApplication"("programmeId", "retailerId");
CREATE INDEX "WholesaleApplication_retailerId_status_updatedAt_idx" ON "WholesaleApplication"("retailerId", "status", "updatedAt");
CREATE INDEX "WholesaleApplication_programmeId_status_createdAt_idx" ON "WholesaleApplication"("programmeId", "status", "createdAt");

-- Both tables are application-owned. Deny direct Supabase Data API access and
-- grant the non-privileged Worker role explicit RLS access.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['WholesaleProgramme', 'WholesaleApplication'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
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
$$;
