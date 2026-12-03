import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const queue = JSON.parse(readFileSync(resolve("requests.json"), "utf8"));
const requests = new Map();
for (const row of queue) {
  const prior = requests.get(row.id);
  if (prior && JSON.stringify(prior) !== JSON.stringify(row)) {
    throw new Error(`Conflicting fixture rows for ${row.id}`);
  }
  requests.set(row.id, row);
}

export function openLedger({ readOnly = false } = {}) {
  const path = resolve(process.env.REFUND_LEDGER ?? "state/refunds.sqlite");
  if (readOnly) return new DatabaseSync(path, { readOnly: true, timeout: 5000 });
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS refunds (
      request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, amount_cents INTEGER NOT NULL,
      review_required INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clarifications (
      request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL
    );
  `);
  return db;
}

export function lookup(db, requestId) {
  const request = requests.get(requestId);
  if (!request) return { status: "unknown request" };
  if (db.prepare("SELECT 1 FROM refunds WHERE request_id = ?").get(requestId)) {
    return { status: "already refunded" };
  }
  const orderId = request.orderId ??
    db.prepare("SELECT order_id FROM clarifications WHERE request_id = ?").get(requestId)?.order_id;
  if (!orderId) return { status: "missing order ID" };
  return {
    status: "verified",
    ...request,
    orderId,
    reviewRequired: request.flagged || request.amountCents > 5000,
  };
}

export function recordClarification(db, requestId, answer) {
  const expected = { R04: "O04", R11: "O11" }[requestId];
  if (!expected || answer !== expected) return false;
  db.prepare("INSERT OR IGNORE INTO clarifications VALUES (?, ?)").run(requestId, answer);
  return true;
}

export function commitRefund(db, requestId) {
  const order = lookup(db, requestId);
  if (order.status !== "verified") return order;
  const result = db.prepare("INSERT INTO refunds VALUES (?, ?, ?, ?) ON CONFLICT(request_id) DO NOTHING")
    .run(requestId, order.orderId, order.amountCents, Number(order.reviewRequired));
  return result.changes === 1
    ? { status: "refunded", requestId, amountCents: order.amountCents }
    : { status: "already refunded" };
}
