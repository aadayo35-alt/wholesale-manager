-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "balance" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "allocatedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Supplier" ADD COLUMN     "balance" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "saleId" TEXT,
    "purchaseId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_saleId_idx" ON "PaymentAllocation"("saleId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_purchaseId_idx" ON "PaymentAllocation"("purchaseId");

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill -------------------------------------------------------------------
-- A payment that was recorded against an invoice settled that invoice, so the
-- money is written down as an allocation as well. A reversed payment settled
-- nothing, because the invoice it paid for was cancelled.

INSERT INTO "PaymentAllocation" (id, "paymentId", "saleId", "purchaseId", amount, "createdAt")
SELECT md5(p.id::text || '-sale'), p.id, p."saleId", NULL, p.amount, p."paidAt"
FROM "Payment" p
WHERE p."reversedAt" IS NULL AND p."saleId" IS NOT NULL;

INSERT INTO "PaymentAllocation" (id, "paymentId", "saleId", "purchaseId", amount, "createdAt")
SELECT md5(p.id::text || '-purchase'), p.id, NULL, p."purchaseId", p.amount, p."paidAt"
FROM "Payment" p
WHERE p."reversedAt" IS NULL AND p."purchaseId" IS NOT NULL;

UPDATE "Payment" p
SET "allocatedAmount" = p.amount
WHERE p."reversedAt" IS NULL
  AND (CASE WHEN p."saleId" IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN p."purchaseId" IS NOT NULL THEN 1 ELSE 0 END) = 1;

-- The closing balance of the khata is the opening balance plus the balances
-- that are still open on the invoices of the party.

UPDATE "Customer" c
SET balance = COALESCE(c."openingBalance", 0) + COALESCE((
  SELECT SUM(s.balance) FROM "Sale" s WHERE s."customerId" = c.id
), 0);

UPDATE "Supplier" s
SET balance = COALESCE(s."openingBalance", 0) + COALESCE((
  SELECT SUM(p.balance) FROM "Purchase" p WHERE p."supplierId" = s.id
), 0);
