-- Add indexes for foreign-key columns not covered by an existing leading index.
-- These support joins and prevent full child-table scans during parent updates/deletes.
CREATE INDEX "AffiliateConversion_listingId_idx" ON "AffiliateConversion"("listingId");
CREATE INDEX "AffiliateConversion_offerId_idx" ON "AffiliateConversion"("offerId");
CREATE INDEX "AffiliateConversion_partnershipId_idx" ON "AffiliateConversion"("partnershipId");
CREATE INDEX "EnquiryMessage_senderUserId_idx" ON "EnquiryMessage"("senderUserId");
