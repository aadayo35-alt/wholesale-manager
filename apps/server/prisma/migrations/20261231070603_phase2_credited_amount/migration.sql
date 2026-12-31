-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "creditedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "creditedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;
