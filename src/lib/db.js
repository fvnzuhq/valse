import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  token           TEXT PRIMARY KEY,      -- our public order id (in the buyer URL)
  qvsp_order_id   INTEGER,               -- QVSP order_id
  idempotency_key TEXT UNIQUE,
  kind            TEXT,                  -- skinned | ranked
  region          TEXT,
  fingerprint     TEXT,
  owner_price     REAL,                  -- our cost (QVSP price)
  sale_price      REAL,                  -- what the buyer pays
  status          TEXT,                  -- creating|pending_payment|paid|completed|expired|cancelled|paid_late|error
  buyer_email     TEXT,
  checkout_url    TEXT,
  crypto_checkout_url TEXT,
  credentials     TEXT,                  -- JSON, set when completed
  account_username TEXT,
  error           TEXT,
  created_at      TEXT DEFAULT (datetime('now')),
  completed_at    TEXT,
  expires_at      TEXT
);

CREATE TABLE IF NOT EXISTS deliveries (
  delivery_id TEXT PRIMARY KEY,          -- X-QVSP-Delivery, for webhook dedupe
  seen_at     TEXT DEFAULT (datetime('now'))
);
`);

// ---- settings helpers ----
const getSettingStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSettingStmt = db.prepare(
  'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
);

export function getSetting(key, fallback = null) {
  const row = getSettingStmt.get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return row.value; }
}

export function setSetting(key, value) {
  setSettingStmt.run(key, JSON.stringify(value));
}

// ---- order helpers ----
export const orderStmts = {
  insert: db.prepare(`INSERT INTO orders
    (token, idempotency_key, kind, region, fingerprint, owner_price, sale_price, status, buyer_email, expires_at)
    VALUES (@token, @idempotency_key, @kind, @region, @fingerprint, @owner_price, @sale_price, @status, @buyer_email, @expires_at)`),
  byToken: db.prepare('SELECT * FROM orders WHERE token = ?'),
  byQvspId: db.prepare('SELECT * FROM orders WHERE qvsp_order_id = ?'),
  recent: db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT ?'),
  pendingToPoll: db.prepare(
    `SELECT * FROM orders WHERE status IN ('pending_payment','paid') AND qvsp_order_id IS NOT NULL`
  ),
  update: db.prepare(`UPDATE orders SET
      qvsp_order_id = @qvsp_order_id,
      status = @status,
      checkout_url = @checkout_url,
      crypto_checkout_url = @crypto_checkout_url,
      owner_price = @owner_price,
      sale_price = @sale_price,
      credentials = @credentials,
      account_username = @account_username,
      error = @error,
      completed_at = @completed_at,
      expires_at = @expires_at
    WHERE token = @token`),
};

export function updateOrder(token, patch) {
  const current = orderStmts.byToken.get(token);
  if (!current) return null;
  const merged = {
    ...current,
    ...patch,
    token,
    credentials:
      patch.credentials !== undefined
        ? (patch.credentials == null ? null : JSON.stringify(patch.credentials))
        : current.credentials,
  };
  orderStmts.update.run({
    token: merged.token,
    qvsp_order_id: merged.qvsp_order_id ?? null,
    status: merged.status ?? null,
    checkout_url: merged.checkout_url ?? null,
    crypto_checkout_url: merged.crypto_checkout_url ?? null,
    owner_price: merged.owner_price ?? null,
    sale_price: merged.sale_price ?? null,
    credentials: merged.credentials ?? null,
    account_username: merged.account_username ?? null,
    error: merged.error ?? null,
    completed_at: merged.completed_at ?? null,
    expires_at: merged.expires_at ?? null,
  });
  return orderStmts.byToken.get(token);
}

// ---- delivery dedupe ----
const insertDelivery = db.prepare('INSERT OR IGNORE INTO deliveries (delivery_id) VALUES (?)');
export function markDeliverySeen(id) {
  if (!id) return false; // no id -> can't dedupe, treat as new
  const res = insertDelivery.run(id);
  return res.changes === 0; // true => already seen
}
