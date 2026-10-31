-- CreateTable
CREATE TABLE "CatalogueImportMappingProfile" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogueImportMappingProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CatalogueImportMappingProfile_storeId_idx" ON "CatalogueImportMappingProfile"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogueImportMappingProfile_storeId_name_key" ON "CatalogueImportMappingProfile"("storeId", "name");

-- AddForeignKey
ALTER TABLE "CatalogueImportMappingProfile" ADD CONSTRAINT "CatalogueImportMappingProfile_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
