-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "avgCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN     "packSize" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "packUnit" TEXT;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT;

-- AlterTable
ALTER TABLE "PurchaseItem" ADD COLUMN     "pieceQuantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unitLabel" TEXT NOT NULL DEFAULT 'PIECE';

-- AlterTable
ALTER TABLE "PurchaseReturnItem" ADD COLUMN     "pieceQuantity" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT;

-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN     "pieceQuantity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unitCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
ADD COLUMN     "unitLabel" TEXT NOT NULL DEFAULT 'PIECE';

-- AlterTable
ALTER TABLE "SaleReturnItem" ADD COLUMN     "pieceQuantity" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockAdjustment" ADD COLUMN     "unitCost" DECIMAL(14,4) NOT NULL DEFAULT 0;

-- The stock was always kept in pieces, so the old rows already hold the piece
-- quantity in "quantity". Copy it over, otherwise the first sale after the
-- update would leave the stock untouched.
UPDATE "SaleItem" SET "pieceQuantity" = "quantity" WHERE "pieceQuantity" = 0;
UPDATE "PurchaseItem" SET "pieceQuantity" = "quantity" WHERE "pieceQuantity" = 0;
UPDATE "SaleReturnItem" SET "pieceQuantity" = "quantity" WHERE "pieceQuantity" = 0;
UPDATE "PurchaseReturnItem" SET "pieceQuantity" = "quantity" WHERE "pieceQuantity" = 0;

-- The average cost starts as the last known purchase price, so the value of
-- the existing stock does not change with this update.
UPDATE "Product" SET "avgCost" = "purchasePrice" WHERE "avgCost" = 0;
