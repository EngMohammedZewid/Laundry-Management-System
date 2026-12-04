/**
 * Migration 0008 (catalog cleanup), run once per server process from src/db/index.ts.
 * Must stay identical to migrations/0008_catalog_categories_and_pricing.sql; a unit test
 * compares the two. See that file for what each step does.
 */
export const CATALOG_MIGRATION_SQL = `-- Catalog cleanup: managed item categories, one price per service/item pair,
-- and service/item pairs that are deliberately not offered.
-- Idempotent: safe to run more than once. src/db/catalog-migration.ts holds the
-- same SQL for the startup runner; keep the two copies identical.

SELECT pg_advisory_xact_lock(hashtext('migration-0008-catalog'));

-- 1. Managed categories, named in both languages, unique by name.
CREATE TABLE IF NOT EXISTS item_categories (
  id serial PRIMARY KEY,
  name_ar varchar(100) NOT NULL,
  name_en varchar(100) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS item_categories_name_ar_idx ON item_categories (lower(btrim(name_ar)));
CREATE UNIQUE INDEX IF NOT EXISTS item_categories_name_en_idx ON item_categories (lower(btrim(name_en)));

ALTER TABLE items ADD COLUMN IF NOT EXISTS category_id integer REFERENCES item_categories(id);

-- 2. Existing free-text categories become managed categories (one per name).
INSERT INTO item_categories (name_ar, name_en)
SELECT DISTINCT ON (lower(btrim(COALESCE(NULLIF(btrim(category_ar), ''), category_en))))
  btrim(COALESCE(NULLIF(btrim(category_ar), ''), category_en)),
  btrim(COALESCE(NULLIF(btrim(category_en), ''), category_ar))
FROM items
WHERE category_id IS NULL
  AND COALESCE(NULLIF(btrim(category_ar), ''), NULLIF(btrim(category_en), '')) IS NOT NULL
ON CONFLICT DO NOTHING;

UPDATE items i
SET category_id = c.id
FROM item_categories c
WHERE i.category_id IS NULL
  AND lower(btrim(c.name_ar)) = lower(btrim(COALESCE(NULLIF(btrim(i.category_ar), ''), i.category_en)));

UPDATE items i
SET category_id = c.id
FROM item_categories c
WHERE i.category_id IS NULL
  AND lower(btrim(c.name_en)) = lower(btrim(COALESCE(NULLIF(btrim(i.category_en), ''), i.category_ar)));

-- Keep the text columns in step with the managed category they belong to.
UPDATE items i
SET category_ar = c.name_ar, category_en = c.name_en
FROM item_categories c
WHERE i.category_id = c.id
  AND (i.category_ar IS DISTINCT FROM c.name_ar OR i.category_en IS DISTINCT FROM c.name_en);

-- 3. Pricing: a pair can be marked "not offered" without losing its row.
ALTER TABLE service_pricing ADD COLUMN IF NOT EXISTS is_offered boolean NOT NULL DEFAULT true;

-- One row per pair: keep the most recently updated one before enforcing it.
DELETE FROM service_pricing sp
USING service_pricing newer
WHERE sp.service_id = newer.service_id
  AND sp.item_id = newer.item_id
  AND (newer.updated_at, newer.id) > (sp.updated_at, sp.id);

CREATE UNIQUE INDEX IF NOT EXISTS service_pricing_service_item_idx ON service_pricing (service_id, item_id);

-- A zero or negative price would sell the item for free: treat it as not offered.
UPDATE service_pricing SET is_offered = false WHERE price <= 0 AND is_offered;
`;
