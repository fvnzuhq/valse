import { orderStmts, updateOrder } from './db.js';
import { qvsp } from './qvsp.js';

// Maps a QVSP order object (poll shape) onto our order record.
export function applyQvspOrder(token, o) {
  const patch = { status: o.status };
  if (o.status === 'completed') {
    patch.credentials = o.credentials || null;
    patch.account_username = o.account_username || o.credentials?.username || null;
    patch.completed_at = o.completed_at || new Date().toISOString();
  }
  return updateOrder(token, patch);
}

let running = false;

export async function sweepOnce() {
  if (running) return;
  running = true;
  try {
    const pending = orderStmts.pendingToPoll.all();
    for (const row of pending) {
      // give up on stale unpaid holds
      if (row.expires_at && Date.parse(row.expires_at) < Date.now() - 5 * 60 * 1000 && row.status === 'pending_payment') {
        // let QVSP be the source of truth first, but fall back to expired if it disagrees
      }
      try {
        const o = await qvsp.getOrder(row.qvsp_order_id);
        if (o.status && o.status !== row.status) {
          applyQvspOrder(row.token, o);
        } else if (o.status === 'completed' && !row.credentials) {
          applyQvspOrder(row.token, o);
        }
      } catch (err) {
        // 404/unknown order or transient — leave it, next sweep retries
      }
    }
  } finally {
    running = false;
  }
}

export function startPoller(intervalMs = 20000) {
  setInterval(() => { sweepOnce().catch(() => {}); }, intervalMs);
}
