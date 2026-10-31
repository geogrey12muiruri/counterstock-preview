-- Slice 2: Per-user session version for JWT invalidation.
-- Additive. Existing users default to 0 so pre-migration JWTs (no sv claim)
-- continue to work until sessionVersion is bumped.

ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
