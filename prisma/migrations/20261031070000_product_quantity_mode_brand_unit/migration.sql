-- Phase 2 retail: product quantity mode, unit label, brand (sell unit = stock unit).

CREATE TYPE "QuantityMode" AS ENUM ('discrete', 'measured');

ALTER TABLE "Product"
  ADD COLUMN "brand" TEXT,
  ADD COLUMN "unitLabel" TEXT,
  ADD COLUMN "quantityMode" "QuantityMode" NOT NULL DEFAULT 'discrete';
