-- Walk-in buyer confirmation via an explicit, single-use QR capability.
-- READY means a seller has a short-lived token to show the buyer; it is not
-- a claim that SMS, Telegram or an in-app notification was delivered.
ALTER TABLE "SaleConfirmation"
  DROP CONSTRAINT "SaleConfirmation_channel_check";
ALTER TABLE "SaleConfirmation"
  ADD CONSTRAINT "SaleConfirmation_channel_check"
  CHECK ("channel" IN ('TELEGRAM', 'SMS', 'WEB', 'QR'));

ALTER TABLE "SaleConfirmation"
  DROP CONSTRAINT "SaleConfirmation_deliveryStatus_check";
ALTER TABLE "SaleConfirmation"
  ADD CONSTRAINT "SaleConfirmation_deliveryStatus_check"
  CHECK ("deliveryStatus" IN ('PENDING', 'SENT', 'FAILED', 'READY'));

ALTER TABLE "Sale"
  DROP CONSTRAINT "Sale_buyerConfirmationChannel_check";
ALTER TABLE "Sale"
  ADD CONSTRAINT "Sale_buyerConfirmationChannel_check"
  CHECK ("buyerConfirmationChannel" IS NULL OR "buyerConfirmationChannel" IN ('TELEGRAM', 'SMS', 'WEB', 'QR'));
