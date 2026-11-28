-- Premium media entitlement. No entitlements are granted by default.
CREATE TABLE "MerchantMediaEntitlement" (
 "id" TEXT NOT NULL,
 "userId" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'INACTIVE',
 "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "endsAt" TIMESTAMP(3),
 "grantedAt" TIMESTAMP(3),
 "grantedBy" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "MerchantMediaEntitlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MerchantMediaEntitlement_userId_key" ON "MerchantMediaEntitlement"("userId");
CREATE INDEX "MerchantMediaEntitlement_status_startsAt_endsAt_idx" ON "MerchantMediaEntitlement"("status","startsAt","endsAt");
ALTER TABLE "MerchantMediaEntitlement" ADD CONSTRAINT "MerchantMediaEntitlement_userId_fkey"
 FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MerchantMediaEntitlement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "MerchantMediaEntitlement" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "MerchantMediaEntitlement" TO mudaala_runtime;
CREATE POLICY deny_direct_api_clients ON "MerchantMediaEntitlement" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY mudaala_runtime_access ON "MerchantMediaEntitlement" FOR ALL TO mudaala_runtime USING (true) WITH CHECK (true);
