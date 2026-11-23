-- The former CONFIRMED event described a merchant-recorded sale, not a
-- buyer-confirmed trade. Preserve history while correcting the event meaning.
UPDATE public."AffiliateConversionEvent"
SET "eventType" = 'SALE_RECORDED'
WHERE "eventType" = 'CONFIRMED';
