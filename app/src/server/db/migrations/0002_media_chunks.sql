-- Free-Plan fallback binary chunk store (only used when R2 object storage is not enabled, capped at <= 2 MB per test asset)
CREATE TABLE IF NOT EXISTS media_chunks (
  asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (asset_id, chunk_index)
);
