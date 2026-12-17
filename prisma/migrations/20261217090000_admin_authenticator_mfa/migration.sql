-- Mandatory authenticator MFA for administrator sessions.
ALTER TABLE "Session"
  ADD COLUMN "mfaVerifiedAt" TIMESTAMP(3);

CREATE TABLE "AdminMfa" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "secretEncrypted" TEXT NOT NULL,
  "enabledAt" TIMESTAMP(3),
  "lastTotpCounter" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdminMfa_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdminMfa_userId_key" ON "AdminMfa"("userId");

CREATE TABLE "AdminMfaRecoveryCode" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "usedAt" TIMESTAMP(3),
  CONSTRAINT "AdminMfaRecoveryCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AdminMfaRecoveryCode_codeHash_key" ON "AdminMfaRecoveryCode"("codeHash");
CREATE INDEX "AdminMfaRecoveryCode_userId_usedAt_idx" ON "AdminMfaRecoveryCode"("userId", "usedAt");

CREATE TABLE "AdminMfaChallenge" (
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminMfaChallenge_pkey" PRIMARY KEY ("tokenHash")
);

CREATE INDEX "AdminMfaChallenge_userId_expiresAt_idx" ON "AdminMfaChallenge"("userId", "expiresAt");

ALTER TABLE "AdminMfa"
  ADD CONSTRAINT "AdminMfa_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AdminMfaRecoveryCode"
  ADD CONSTRAINT "AdminMfaRecoveryCode_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AdminMfaChallenge"
  ADD CONSTRAINT "AdminMfaChallenge_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
