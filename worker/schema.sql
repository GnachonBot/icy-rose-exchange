-- Midnight Order RP — D1 SQLite schema. Run in Cloudflare D1 > Console.
-- All data is self-reported. No login or password is required.
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('production','withdrawal','payment')),
  product TEXT NOT NULL CHECK(product IN ('meth','weed','molly')),
  actor TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 0,
  movement INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'na',
  related_id TEXT,
  amount_paid_cents INTEGER,
  details_json TEXT NOT NULL,
  discord_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_reports_created ON reports(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_product ON reports(product, type);
CREATE INDEX IF NOT EXISTS idx_reports_payment ON reports(type,action,payment_status);
CREATE INDEX IF NOT EXISTS idx_reports_related ON reports(related_id);

-- MIDNIGHT ORDER V2: additive finance and stock ledger.
-- SAFE: retains all original `reports` and all other existing D1 tables.
CREATE TABLE IF NOT EXISTS mo_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('production','supplies','molly_buy','withdrawal','payment','bank','stock')),
  product TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL DEFAULT 0,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  bank_delta_cents INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'na' CHECK(payment_status IN ('na','pending','unpaid','paid')),
  related_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  discord_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_mo_events_date ON mo_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mo_events_related ON mo_events(related_id);
CREATE INDEX IF NOT EXISTS idx_mo_events_kind_status ON mo_events(kind,payment_status);

CREATE TABLE IF NOT EXISTS mo_stock_moves (
  event_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  delta REAL NOT NULL,
  PRIMARY KEY(event_id,sku),
  FOREIGN KEY(event_id) REFERENCES mo_events(id)
);
CREATE INDEX IF NOT EXISTS idx_mo_stock_sku ON mo_stock_moves(sku);

-- D collection check-ins and one-shot five-hour Discord reminder.
-- Independent table; does not change or delete existing stock / bank records.
CREATE TABLE IF NOT EXISTS mo_d_collections (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  collected_at TEXT NOT NULL,
  due_at TEXT NOT NULL,
  reminded_at TEXT,
  reminder_claimed_at TEXT,
  discord_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS idx_mo_d_collections_recent ON mo_d_collections(collected_at DESC, id DESC);
