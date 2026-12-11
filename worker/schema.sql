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
