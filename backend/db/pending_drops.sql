-- Read by sqlc only (sqlc.yaml), never run: columns that still exist, but that this version must not name any more,
-- because the next release drops them. How to drop a column: docs/DEPLOY.md.
ALTER TABLE vendors DROP COLUMN ups_enabled; -- plan T, dropped by migration 00020
