-- PakClip Local Product Images Migration (SQLite / Cloudflare D1 compatible)
-- Stores user-uploaded/cropped on-device product images locally (zero external scraping/hotlinking).
-- Zero destructive changes: preserves all existing products, variants, saved items, and projects intact.

CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  product_pk TEXT,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  rights_confirmed INTEGER NOT NULL DEFAULT 1,
  rights_type TEXT NOT NULL DEFAULT 'user_cropped',
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_images_ws_product
  ON product_images(workspace_id, product_pk);

ALTER TABLE products ADD COLUMN image_media_id TEXT;
ALTER TABLE products ADD COLUMN image_rights_note TEXT;
