-- Keep the exact product/quantity list attached to the buyer's enquiry message.
-- EnquiryMessage already has participant-scoped RLS; the snapshot remains private
-- to the same buyer and merchant through the existing conversation API.
ALTER TABLE "EnquiryMessage"
  ADD COLUMN "basketSnapshot" JSONB;

ALTER TABLE "EnquiryMessage"
  ADD CONSTRAINT "EnquiryMessage_basketSnapshot_array_check"
  CHECK (
    "basketSnapshot" IS NULL
    OR CASE
      WHEN jsonb_typeof("basketSnapshot") = 'array'
        THEN jsonb_array_length("basketSnapshot") BETWEEN 1 AND 20
      ELSE FALSE
    END
  );
