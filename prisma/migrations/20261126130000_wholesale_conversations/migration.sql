-- Unified wholesale conversations: one durable thread per retailer application.
-- The application and partnership remain the commercial source of truth.
-- Message rows contain only participant-authored text; PUBLIC workflow events
-- remain in RetailerApplicationEvent and INTERNAL events are never copied.
CREATE TABLE "WholesaleConversation" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WholesaleConversation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleConversation_applicationId_fkey"
    FOREIGN KEY ("applicationId") REFERENCES "RetailerApplication"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "WholesaleConversation_applicationId_key"
  ON "WholesaleConversation"("applicationId");
CREATE INDEX "WholesaleConversation_lastMessageAt_id_idx"
  ON "WholesaleConversation"("lastMessageAt", "id");

CREATE TABLE "WholesaleConversationMessage" (
  "id" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "senderUserId" TEXT NOT NULL,
  "clientMessageId" UUID NOT NULL,
  "body" VARCHAR(1200) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WholesaleConversationMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WholesaleConversationMessage_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "WholesaleConversation"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleConversationMessage_senderUserId_fkey"
    FOREIGN KEY ("senderUserId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WholesaleConversationMessage_body_check"
    CHECK (char_length(btrim("body")) BETWEEN 1 AND 1200)
);

CREATE UNIQUE INDEX "WholesaleConversationMessage_conversationId_senderUserId_clientMessageId_key"
  ON "WholesaleConversationMessage"("conversationId", "senderUserId", "clientMessageId");
CREATE INDEX "WholesaleConversationMessage_conversationId_createdAt_id_idx"
  ON "WholesaleConversationMessage"("conversationId", "createdAt", "id");
CREATE INDEX "WholesaleConversationMessage_senderUserId_createdAt_idx"
  ON "WholesaleConversationMessage"("senderUserId", "createdAt");

-- Backfill every historical application once. Only PUBLIC workflow activity
-- contributes to the conversation's visible activity timestamp. The fallback is
-- submittedAt, never updatedAt: an internal note can update the application row.
INSERT INTO "WholesaleConversation" ("id", "applicationId", "lastMessageAt", "createdAt", "updatedAt")
SELECT
  'wholesale-conv-' || md5(a."id"),
  a."id",
  COALESCE(
    (SELECT MAX(e."createdAt")
     FROM "RetailerApplicationEvent" e
     WHERE e."applicationId" = a."id" AND e."visibility" = 'PUBLIC'),
    a."submittedAt",
    a."createdAt"
  ),
  a."createdAt",
  a."updatedAt"
FROM "RetailerApplication" a
ON CONFLICT ("applicationId") DO NOTHING;

-- As with every application table, the restricted Worker role is the only
-- database role used by the application; per-user authorization lives in APIs.
DO $$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'WholesaleConversation',
    'WholesaleConversationMessage'
  ] LOOP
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
