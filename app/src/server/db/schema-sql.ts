// Embedded DDL for automatic local SQLite migration
// Mirrors migrations/0001_init.sql + 0002_media_chunks.sql + 0003_free_4_systems.sql + 0004_product_images.sql.
// Production Cloudflare D1 applies migrations via `wrangler d1 migrations apply`.

export const EMBEDDED_0003_TABLES_SQL = `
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
`;

export const EMBEDDED_0003_INDEXES_SQL = `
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
`;

export const EMBEDDED_0004_TABLES_SQL = `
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
`;

export const EMBEDDED_0004_INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_product_images_ws_product
  ON product_images(workspace_id, product_pk);
`;

export const EMBEDDED_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'th-TH',
  timezone TEXT NOT NULL DEFAULT 'Asia/Bangkok',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL DEFAULT 'THB',
  timezone TEXT NOT NULL DEFAULT 'Asia/Bangkok',
  ai_enabled INTEGER NOT NULL DEFAULT 0,
  ai_daily_budget_satang INTEGER NOT NULL DEFAULT 5000,
  background_jobs_paused INTEGER NOT NULL DEFAULT 0,
  retention_days INTEGER NOT NULL DEFAULT 30,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'creator', 'viewer')),
  created_at TEXT NOT NULL,
  UNIQUE(workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_ws ON memberships(workspace_id);

CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  provider_key TEXT NOT NULL CHECK (provider_key IN ('demo', 'manual_import', 'tiktok_shop_creator', 'shopee_affiliate', 'shopee_video')),
  market TEXT NOT NULL DEFAULT 'TH',
  app_type TEXT NOT NULL,
  account_role TEXT NOT NULL CHECK (account_role IN ('creator', 'affiliate_user', 'seller', 'demo', 'manual')),
  external_account_id TEXT NOT NULL,
  account_display_name TEXT NOT NULL,
  account_avatar_url TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('DEMO', 'MANUAL_IMPORT', 'SANDBOX', 'LIVE')),
  status TEXT NOT NULL CHECK (status IN ('disconnected', 'pending_approval', 'partial', 'active', 'expired', 'revoked')),
  status_reason_th TEXT,
  encrypted_access_token TEXT,
  encrypted_refresh_token TEXT,
  token_expires_at TEXT,
  oauth_state_hash TEXT,
  oauth_state_expires_at TEXT,
  last_synced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_connections_ws_platform ON connections(workspace_id, platform, status);

CREATE TABLE IF NOT EXISTS capability_grants (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  market TEXT NOT NULL DEFAULT 'TH',
  app_type TEXT NOT NULL,
  account_role TEXT NOT NULL,
  capability TEXT NOT NULL CHECK (capability IN (
    'catalog_search', 'showcase_read', 'media_upload', 'product_attach',
    'video_publish', 'status_read', 'performance_read', 'ai_assist', 'export_pack'
  )),
  status TEXT NOT NULL CHECK (status IN ('disconnected', 'pending_approval', 'partial', 'active', 'expired', 'revoked')),
  reason_th TEXT,
  remediation_th TEXT,
  verified_at TEXT,
  expires_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(connection_id, capability)
);
CREATE INDEX IF NOT EXISTS idx_cap_grants_conn ON capability_grants(connection_id, capability);
CREATE INDEX IF NOT EXISTS idx_cap_grants_ws ON capability_grants(workspace_id, platform);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  account_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('DEMO', 'MANUAL_IMPORT', 'SANDBOX', 'LIVE')),
  market TEXT NOT NULL DEFAULT 'TH',
  external_product_id TEXT NOT NULL,
  shop_id TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  title TEXT NOT NULL,
  category_l1 TEXT NOT NULL,
  category_l2 TEXT,
  category_l3 TEXT,
  image_url TEXT,
  image_rights TEXT NOT NULL DEFAULT 'placeholder_only' CHECK (image_rights IN ('placeholder_only', 'permitted_for_video', 'display_only', 'restricted')),
  product_url TEXT,
  rating REAL,
  review_count INTEGER,
  free_sample_available INTEGER,
  listed_at TEXT,
  video_sales_7d INTEGER,
  live_sales_7d INTEGER,
  other_sales_7d INTEGER,
  growth_7d_bps INTEGER,
  promoting_creators_count INTEGER,
  min_price_satang INTEGER,
  max_price_satang INTEGER,
  max_commission_bps INTEGER,
  max_est_commission_satang INTEGER,
  total_stock INTEGER,
  attach_status TEXT NOT NULL DEFAULT 'unknown' CHECK (attach_status IN ('yes', 'no', 'unknown')),
  demo_shot_idea TEXT,
  currency TEXT NOT NULL DEFAULT 'THB',
  observed_at TEXT NOT NULL,
  data_as_of TEXT NOT NULL,
  expires_at TEXT,
  rights_json TEXT NOT NULL DEFAULT '{"display":true,"retention":true,"combine":false,"export":true,"ai":false,"publish":false}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  import_method TEXT,
  source_url TEXT,
  affiliate_url TEXT,
  provenance_json TEXT,
  sales_count_text TEXT,
  min_commission_satang INTEGER,
  max_commission_satang INTEGER,
  image_media_id TEXT,
  image_rights_note TEXT,
  UNIQUE(workspace_id, platform, account_id, source, external_product_id)
);
CREATE INDEX IF NOT EXISTS idx_products_scope_cat ON products(workspace_id, platform, account_id, category_l1);
CREATE INDEX IF NOT EXISTS idx_products_scope_price ON products(workspace_id, platform, account_id, min_price_satang);
CREATE INDEX IF NOT EXISTS idx_products_scope_comm ON products(workspace_id, platform, account_id, max_est_commission_satang DESC);
CREATE INDEX IF NOT EXISTS idx_products_scope_ext ON products(workspace_id, platform, external_product_id);
CREATE INDEX IF NOT EXISTS idx_products_scope_title ON products(workspace_id, platform, title);

CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  account_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('DEMO', 'MANUAL_IMPORT', 'SANDBOX', 'LIVE')),
  sku_id TEXT NOT NULL,
  variant_name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'THB',
  list_price_satang INTEGER,
  eligible_base_satang INTEGER,
  commission_bps INTEGER,
  cap_policy TEXT NOT NULL DEFAULT 'unknown' CHECK (cap_policy IN ('none', 'capped', 'unknown')),
  cap_satang INTEGER,
  stock INTEGER,
  can_attach TEXT NOT NULL DEFAULT 'unknown' CHECK (can_attach IN ('yes', 'no', 'unknown')),
  is_auction_only INTEGER NOT NULL DEFAULT 0,
  observed_at TEXT NOT NULL,
  data_as_of TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  provenance_json TEXT,
  is_product_level INTEGER NOT NULL DEFAULT 0,
  UNIQUE(product_pk, sku_id)
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_pk);
CREATE INDEX IF NOT EXISTS idx_variants_ws_sku ON variants(workspace_id, platform, sku_id);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES variants(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  account_id TEXT NOT NULL,
  offer_type TEXT NOT NULL CHECK (offer_type IN ('open_collaboration', 'targeted_campaign', 'affiliate_offer', 'manual', 'demo')),
  commission_bps INTEGER,
  bonus_bps INTEGER,
  cap_policy TEXT NOT NULL DEFAULT 'unknown' CHECK (cap_policy IN ('none', 'capped', 'unknown')),
  cap_satang INTEGER,
  starts_at TEXT,
  ends_at TEXT,
  terms_note_th TEXT,
  currency TEXT NOT NULL DEFAULT 'THB',
  source TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  data_as_of TEXT NOT NULL,
  expires_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_offers_product ON offers(product_pk, account_id);

CREATE TABLE IF NOT EXISTS permitted_snapshots (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  account_id TEXT NOT NULL,
  snapshot_date TEXT NOT NULL,
  list_price_satang INTEGER,
  eligible_base_satang INTEGER,
  commission_bps INTEGER,
  stock INTEGER,
  video_sales_count INTEGER,
  live_sales_count INTEGER,
  other_sales_count INTEGER,
  currency TEXT NOT NULL DEFAULT 'THB',
  source TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  data_as_of TEXT NOT NULL,
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_snapshots_product_date ON permitted_snapshots(product_pk, snapshot_date);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collections_ws_platform ON collections(workspace_id, platform);

CREATE TABLE IF NOT EXISTS collection_items (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES variants(id) ON DELETE SET NULL,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  stage TEXT NOT NULL DEFAULT 'interested' CHECK (stage IN ('interested', 'waiting_sample', 'ready_to_shoot', 'editing', 'pending_review', 'published')),
  tags_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  has_sample INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  tracked_price_satang INTEGER,
  tracked_commission_bps INTEGER,
  tracked_stock INTEGER,
  tracked_attach_status TEXT,
  last_change_alert_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(collection_id, product_pk)
);
CREATE INDEX IF NOT EXISTS idx_collection_items_ws_stage ON collection_items(workspace_id, platform, stage);

CREATE TABLE IF NOT EXISTS creative_projects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  account_id TEXT NOT NULL,
  product_pk TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES variants(id) ON DELETE SET NULL,
  external_product_id TEXT NOT NULL,
  sku_id TEXT,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT 'conversion',
  audience TEXT NOT NULL DEFAULT 'คนทำงานและผู้ใช้ทั่วไปในไทย',
  spoken_style TEXT NOT NULL DEFAULT 'ภาษาพูดครีเอเตอร์ไทยเป็นธรรมชาติ',
  tone TEXT NOT NULL DEFAULT 'demo' CHECK (tone IN ('honest', 'demo', 'review', 'faceless')),
  duration_sec INTEGER NOT NULL DEFAULT 30 CHECK (duration_sec IN (15, 30, 45, 60)),
  budget_thb INTEGER NOT NULL DEFAULT 500,
  equipment TEXT NOT NULL DEFAULT 'มือถือ 1 เครื่อง + ขาตั้งโต๊ะ',
  hands_on_notes TEXT NOT NULL DEFAULT '',
  selected_evidence_json TEXT NOT NULL DEFAULT '[]',
  product_snapshot_json TEXT NOT NULL,
  active_angle_index INTEGER NOT NULL DEFAULT 0,
  active_script_version_id TEXT,
  active_media_asset_id TEXT,
  stage TEXT NOT NULL DEFAULT 'scripting' CHECK (stage IN ('scripting', 'filming', 'editing', 'review', 'ready', 'published', 'manual_handoff')),
  ai_assisted INTEGER NOT NULL DEFAULT 0,
  ai_disclosure_note TEXT,
  product_anchor_title TEXT NOT NULL DEFAULT '',
  price_stale_flag INTEGER NOT NULL DEFAULT 0,
  stale_diff_json TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  fixed_cost_satang INTEGER,
  variable_cost_satang INTEGER,
  target_orders INTEGER,
  selected_sku_id TEXT,
  price_changed_notice TEXT
);
CREATE INDEX IF NOT EXISTS idx_projects_ws_platform ON creative_projects(workspace_id, platform, updated_at DESC);

CREATE TABLE IF NOT EXISTS script_versions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES creative_projects(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  angle_key TEXT NOT NULL,
  angle_label TEXT NOT NULL,
  generation_mode TEXT NOT NULL CHECK (generation_mode IN ('template', 'ai_server', 'manual_edit')),
  cover_titles_json TEXT NOT NULL DEFAULT '[]',
  caption_short TEXT NOT NULL DEFAULT '',
  caption_long TEXT NOT NULL DEFAULT '',
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  voiceover_text TEXT NOT NULL DEFAULT '',
  product_anchor_title TEXT NOT NULL DEFAULT '',
  compliance_warnings_json TEXT NOT NULL DEFAULT '[]',
  test_questions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  UNIQUE(project_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_script_versions_proj ON script_versions(project_id, version_number DESC);

CREATE TABLE IF NOT EXISTS shots (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  script_version_id TEXT NOT NULL REFERENCES script_versions(id) ON DELETE CASCADE,
  shot_order INTEGER NOT NULL,
  start_sec INTEGER NOT NULL,
  end_sec INTEGER NOT NULL,
  spoken_line TEXT NOT NULL,
  visual_direction TEXT NOT NULL,
  on_screen_text TEXT NOT NULL,
  proof_to_film TEXT NOT NULL,
  cta_text TEXT NOT NULL DEFAULT '',
  evidence_ids_json TEXT NOT NULL DEFAULT '[]',
  is_locked INTEGER NOT NULL DEFAULT 0,
  price_flagged INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_shots_version ON shots(script_version_id, shot_order);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES creative_projects(id) ON DELETE SET NULL,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('video_raw', 'video_rendered', 'cover_image', 'export_zip')),
  rights_type TEXT NOT NULL DEFAULT 'user_owned' CHECK (rights_type IN ('user_owned', 'licensed_stock', 'brand_authorized')),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_key TEXT NOT NULL,
  sha256_checksum TEXT NOT NULL,
  codec TEXT,
  width INTEGER,
  height INTEGER,
  duration_sec REAL,
  cover_time_sec REAL DEFAULT 0,
  subtitles_json TEXT DEFAULT '[]',
  subtitles_burned_in INTEGER NOT NULL DEFAULT 0,
  upload_status TEXT NOT NULL DEFAULT 'completed' CHECK (upload_status IN ('uploading', 'completed', 'aborted', 'failed')),
  uploaded_chunks INTEGER NOT NULL DEFAULT 1,
  total_chunks INTEGER NOT NULL DEFAULT 1,
  upload_strategy TEXT NOT NULL DEFAULT 'direct' CHECK (upload_strategy IN ('direct', 'chunked_large')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_ws_proj ON media_assets(workspace_id, project_id);

CREATE TABLE IF NOT EXISTS media_chunks (
  asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (asset_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS publication_jobs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES creative_projects(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE RESTRICT,
  account_id TEXT NOT NULL,
  external_product_id TEXT NOT NULL,
  sku_id TEXT,
  product_anchor_title TEXT NOT NULL,
  caption_final TEXT NOT NULL,
  cover_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
  project_revision INTEGER NOT NULL,
  approval_payload_hash TEXT NOT NULL,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  approval_invalidated INTEGER NOT NULL DEFAULT 0,
  ai_disclosure_confirmed INTEGER NOT NULL DEFAULT 0,
  aigc_label TEXT,
  scheduled_at TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  publication_status TEXT NOT NULL DEFAULT 'LOCAL_DRAFT' CHECK (publication_status IN (
    'LOCAL_DRAFT', 'UPLOADING', 'PROCESSING', 'NEEDS_REVIEW', 'READY',
    'SUBMITTING', 'UNKNOWN', 'PUBLISHED', 'FAILED', 'MANUAL_HANDOFF'
  )),
  cart_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (cart_status IN (
    'UNVERIFIED', 'VERIFIED', 'MISMATCH', 'REJECTED'
  )),
  cart_attach_granularity TEXT NOT NULL DEFAULT 'product_only' CHECK (cart_attach_granularity IN ('product_only', 'sku_level', 'unknown')),
  external_task_id TEXT,
  external_post_id TEXT,
  external_post_url TEXT,
  external_request_id TEXT,
  verified_product_ids_json TEXT DEFAULT '[]',
  user_reported_post_url TEXT,
  user_reported_at TEXT,
  locked_until TEXT,
  error_code TEXT,
  error_message_th TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pub_jobs_ws_proj ON publication_jobs(workspace_id, project_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pub_jobs_status ON publication_jobs(workspace_id, platform, publication_status);

CREATE TABLE IF NOT EXISTS publication_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  publication_job_id TEXT NOT NULL REFERENCES publication_jobs(id) ON DELETE CASCADE,
  provider_key TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_seq INTEGER NOT NULL DEFAULT 0,
  payload_redacted_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE(provider_key, external_event_id)
);
CREATE INDEX IF NOT EXISTS idx_pub_events_job ON publication_events(publication_job_id, received_at);

CREATE TABLE IF NOT EXISTS calendar_entries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  project_id TEXT REFERENCES creative_projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  scheduled_date TEXT NOT NULL,
  scheduled_time_th TEXT NOT NULL DEFAULT '18:00',
  entry_mode TEXT NOT NULL DEFAULT 'reminder_only' CHECK (entry_mode IN ('reminder_only', 'api_scheduled')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'reminded', 'queued', 'completed', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_ws_date ON calendar_entries(workspace_id, platform, scheduled_date);

CREATE TABLE IF NOT EXISTS performance_reports (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  account_id TEXT NOT NULL,
  project_id TEXT REFERENCES creative_projects(id) ON DELETE SET NULL,
  publication_job_id TEXT REFERENCES publication_jobs(id) ON DELETE SET NULL,
  external_post_id TEXT,
  external_product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  hook_version TEXT NOT NULL DEFAULT 'v1',
  report_date TEXT NOT NULL,
  post_age_days INTEGER NOT NULL DEFAULT 7,
  attribution_window TEXT NOT NULL DEFAULT '7d_video_direct',
  provider_timezone TEXT NOT NULL DEFAULT 'Asia/Bangkok',
  views INTEGER,
  product_clicks INTEGER,
  orders INTEGER,
  cancelled_orders INTEGER,
  gmv_satang INTEGER,
  commission_estimated_satang INTEGER,
  commission_pending_satang INTEGER,
  commission_confirmed_satang INTEGER,
  commission_clawback_satang INTEGER,
  production_cost_satang INTEGER,
  currency TEXT NOT NULL DEFAULT 'THB',
  report_status TEXT NOT NULL DEFAULT 'waiting_report' CHECK (report_status IN ('waiting_report', 'estimated', 'pending_approval', 'confirmed', 'returned')),
  source TEXT NOT NULL CHECK (source IN ('DEMO', 'MANUAL_ENTRY', 'SANDBOX', 'LIVE_API')),
  observed_at TEXT NOT NULL,
  data_as_of TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_perf_ws_platform_date ON performance_reports(workspace_id, platform, report_date DESC);

CREATE TABLE IF NOT EXISTS saved_searches (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('tiktok_shop', 'shopee')),
  name TEXT NOT NULL,
  filters_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_ws ON saved_searches(workspace_id, platform);

CREATE TABLE IF NOT EXISTS consent_records (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type TEXT NOT NULL CHECK (consent_type IN ('ai_data_send', 'tiktok_creator_tos', 'shopee_video_tos', 'csv_rights_attestation')),
  granted INTEGER NOT NULL DEFAULT 0,
  scope_detail TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_consents_ws ON consent_records(workspace_id, consent_type);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  platform TEXT,
  summary_th TEXT NOT NULL,
  metadata_redacted_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_ws_created ON audit_events(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage_metrics (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  metric_date_th TEXT NOT NULL,
  rows_read INTEGER NOT NULL DEFAULT 0,
  rows_written INTEGER NOT NULL DEFAULT 0,
  api_requests INTEGER NOT NULL DEFAULT 0,
  ai_requests INTEGER NOT NULL DEFAULT 0,
  ai_cost_satang INTEGER NOT NULL DEFAULT 0,
  storage_bytes INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, metric_date_th)
);

CREATE TABLE IF NOT EXISTS background_jobs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'dead_letter', 'paused')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_run_at TEXT NOT NULL,
  locked_until TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bg_jobs_status_next ON background_jobs(status, next_run_at);
${EMBEDDED_0003_TABLES_SQL}
${EMBEDDED_0003_INDEXES_SQL}
${EMBEDDED_0004_TABLES_SQL}
${EMBEDDED_0004_INDEXES_SQL}
`;
