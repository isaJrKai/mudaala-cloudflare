-- Make a client retry key identify one logical message from one sender,
-- regardless of which enquiry thread contains it. Legacy rows have NULL keys
-- and remain untouched. This also applies to initial enquiry submissions,
-- whose thread identifier may not have reached the browser.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public."EnquiryMessage"
    WHERE "clientMessageId" IS NOT NULL
      AND "senderUserId" IS NOT NULL
    GROUP BY "senderUserId", "clientMessageId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot globalize EnquiryMessage idempotency: duplicate sender/clientMessageId pairs exist';
  END IF;
END
$$;

ALTER TABLE public."EnquiryMessage"
  ADD COLUMN "requestFingerprint" TEXT;

DROP INDEX IF EXISTS "EnquiryMessage_enquiryId_senderUserId_clientMessageId_key";

CREATE UNIQUE INDEX "EnquiryMessage_senderUserId_clientMessageId_key"
  ON public."EnquiryMessage"("senderUserId", "clientMessageId");
