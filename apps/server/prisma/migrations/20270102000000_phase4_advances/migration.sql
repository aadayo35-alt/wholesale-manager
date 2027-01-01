-- The money a party holds as an advance.
--
-- The advance of a customer is what the shop has received from the customer
-- and has not used on a bill yet. The advance of a supplier is what the shop
-- has paid the supplier and has not received goods for yet. Both numbers are
-- the balance of the advance account of the general ledger, so the khata and
-- the control account cannot disagree.
ALTER TABLE "Customer" ADD COLUMN "advanceBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "Supplier" ADD COLUMN "advanceBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;
