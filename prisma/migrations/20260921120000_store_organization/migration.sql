-- Slice 2+3: Store.organizationId + Legacy org backfill.
-- Deterministic Legacy Organization id for existing single-tenant data.

-- AlterTable: nullable first
ALTER TABLE "Store" ADD COLUMN "organizationId" TEXT;

-- Drop global store code uniqueness (becomes per-organization)
DROP INDEX IF EXISTS "Store_code_key";

-- Legacy / Demo organization (fixed id)
INSERT INTO "Organization" ("id", "name", "status", "createdAt", "updatedAt")
VALUES (
  'org_legacy_bkg_demo',
  'Legacy / Demo',
  'active',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Subscription" (
  "id",
  "organizationId",
  "plan",
  "status",
  "createdAt",
  "updatedAt"
) VALUES (
  'sub_legacy_bkg_demo',
  'org_legacy_bkg_demo',
  'business',
  'active',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

-- Attach every existing store
UPDATE "Store"
SET "organizationId" = 'org_legacy_bkg_demo'
WHERE "organizationId" IS NULL;

-- Fail closed if any store still unassigned
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Store" WHERE "organizationId" IS NULL) THEN
    RAISE EXCEPTION 'Store.organizationId backfill incomplete';
  END IF;
END $$;

-- Require organizationId
ALTER TABLE "Store" ALTER COLUMN "organizationId" SET NOT NULL;

-- FK + indexes
CREATE INDEX "Store_organizationId_idx" ON "Store"("organizationId");

CREATE UNIQUE INDEX "Store_organizationId_code_key" ON "Store"("organizationId", "code");

ALTER TABLE "Store"
  ADD CONSTRAINT "Store_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Organization members: everyone who created a store or has StoreMember in Legacy
INSERT INTO "OrganizationMember" (
  "id",
  "organizationId",
  "userId",
  "role",
  "status",
  "createdAt",
  "updatedAt"
)
SELECT
  'om_' || u."id",
  'org_legacy_bkg_demo',
  u."id",
  CASE
    WHEN u."role" = 'admin' THEN 'OWNER'::"OrganizationMemberRole"
    ELSE 'OPERATOR'::"OrganizationMemberRole"
  END,
  'active'::"OrganizationMemberStatus",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "User" u
WHERE EXISTS (
  SELECT 1 FROM "Store" s WHERE s."createdById" = u."id"
)
OR EXISTS (
  SELECT 1 FROM "StoreMember" sm
  INNER JOIN "Store" s ON s."id" = sm."storeId"
  WHERE sm."userId" = u."id" AND s."organizationId" = 'org_legacy_bkg_demo'
)
ON CONFLICT ("organizationId", "userId") DO NOTHING;

-- Platform admin for seed-style admin accounts (email convention)
UPDATE "User"
SET "platformRole" = 'PLATFORM_ADMIN'
WHERE "email" = 'admin@bkg.local' AND "platformRole" IS NULL;
