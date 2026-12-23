-- PakClip Free 4-Systems Upgrade Migration (SQLite / Cloudflare D1 compatible)
-- Zero destructive changes: preserves all existing products, variants, saved items,
-- creative projects, connections, tokens, and media assets intact.
-- Note: products already has observed_at, rating, review_count, max_commission_bps
-- and variants already has observed_at from 0001_init.sql.

-- 1. New tables for unified imports, drafts, mapping presets, price history, and calculator scenarios

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  import_method TEXT NOT NULL,
  file_name TEXT,
  revision_hash TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  added_products INTEGER NOT NULL DEFAULT 0,
  updated_products INTEGER NOT NULL DEFAULT 0,
  added_skus INTEGER NOT NULL DEFAULT 0,
  updated_skus INTEGER NOT NULL DEFAULT 0,
  skipped_identical INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'committed',
  error_summary_json TEXT,
  observed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_drafts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  title TEXT,
  revision TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_mapping_presets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  name TEXT NOT NULL,
  mapping_json TEXT NOT NULL,
  unit_mode TEXT NOT NULL DEFAULT 'percent',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_price_history (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_pk TEXT,
  batch_id TEXT,
  field_name TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  import_method TEXT NOT NULL,
  observed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calculator_scenarios (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_pk TEXT,
  name TEXT NOT NULL,
  inputs_json TEXT NOT NULL,
  assumptions_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. New columns on existing tables (only columns not already present in 0001_init.sql)

ALTER TABLE products ADD COLUMN import_method TEXT;
ALTER TABLE products ADD COLUMN source_url TEXT;
ALTER TABLE products ADD COLUMN affiliate_url TEXT;
ALTER TABLE products ADD COLUMN provenance_json TEXT;
ALTER TABLE products ADD COLUMN sales_count_text TEXT;
ALTER TABLE products ADD COLUMN min_commission_satang INTEGER;
ALTER TABLE products ADD COLUMN max_commission_satang INTEGER;

ALTER TABLE variants ADD COLUMN provenance_json TEXT;
ALTER TABLE variants ADD COLUMN is_product_level INTEGER NOT NULL DEFAULT 0;

ALTER TABLE creative_projects ADD COLUMN fixed_cost_satang INTEGER;
ALTER TABLE creative_projects ADD COLUMN variable_cost_satang INTEGER;
ALTER TABLE creative_projects ADD COLUMN target_orders INTEGER;
ALTER TABLE creative_projects ADD COLUMN selected_sku_id TEXT;
ALTER TABLE creative_projects ADD COLUMN price_changed_notice TEXT;

-- 3. Targeted indexes for scoped lookups, same-SKU filtering, batches, history, and scenarios

CREATE INDEX IF NOT EXISTS idx_products_scope_acct_ext
  ON products(workspace_id, platform, account_id, external_product_id);
CREATE INDEX IF NOT EXISTS idx_products_scope_acct_src_ext
  ON products(workspace_id, platform, account_id, source, external_product_id);
CREATE INDEX IF NOT EXISTS idx_products_scope_updated
  ON products(workspace_id, platform, account_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_scope_platform_comm
  ON products(workspace_id, platform, max_est_commission_satang DESC);

CREATE INDEX IF NOT EXISTS idx_variants_product_filter
  ON variants(product_pk, can_attach, stock, list_price_satang, commission_bps);
CREATE INDEX IF NOT EXISTS idx_variants_scope_acct_sku
  ON variants(workspace_id, platform, account_id, sku_id);

CREATE INDEX IF NOT EXISTS idx_import_batches_ws_platform
  ON import_batches(workspace_id, platform, account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_batches_rev
  ON import_batches(workspace_id, platform, account_id, revision_hash);

CREATE INDEX IF NOT EXISTS idx_import_drafts_ws_platform
  ON import_drafts(workspace_id, platform, account_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_import_presets_ws_platform
  ON import_mapping_presets(workspace_id, platform, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_history_product
  ON product_price_history(workspace_id, product_pk, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_batch
  ON product_price_history(batch_id);

CREATE INDEX IF NOT EXISTS idx_calc_scenarios_ws_product
  ON calculator_scenarios(workspace_id, product_pk, account_id, updated_at DESC);
