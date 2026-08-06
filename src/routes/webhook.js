import express from 'express';
import crypto from 'node:crypto';
import { getSetting, orderStmts, updateOrder, markDeliverySeen } from '../lib/db.js';
import { applyQvspOrder } from '../lib/poller.js';

export const webhookRouter = express.Router();

// Raw body required: signature is over the exact bytes received.
webhookRouter.post('/qvsp/webhook', express.raw({ type: '*/*' }), (req, res) => {
  const secret = getSetting('qvsp_webhook_secret');
  if (!secret) return res.sendStatus(200); // not configured yet; ack so QVSP doesn't hammer

  const ts = req.get('X-QVSP-Timestamp') || '';
  const got = (req.get('X-QVSP-Signature') || '').replace('sha256=', '');
  const raw = req.body instanceof Buffer ? req.body.toString('utf8') : String(req.body || '');

  const want = crypto.createHmac('sha256', secret).update(ts + '.' + raw).digest('hex');
  if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
    return res.sendStatus(401);
  }
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.sendStatus(401);

  // Acknowledge FAST, then process. Duplicate-safe via delivery id.
  const deliveryId = req.get('X-QVSP-Delivery');
  const alreadySeen = markDeliverySeen(deliveryId);
  res.sendStatus(200);
  if (alreadySeen) return;

  let evt;
  try { evt = JSON.parse(raw); } catch { return; }
  if (evt.event === 'webhook.test' || !evt.order) return;

  const o = evt.order;
  const local = orderStmts.byQvspId.get(o.order_id);
  if (!local) return; // not one of ours (or lost DB) — poller/GET can still recover it

  if (o.status === 'completed') {
    applyQvspOrder(local.token, o);
  } else if (['expired', 'paid_late', 'cancelled'].includes(o.status)) {
    updateOrder(local.token, { status: o.status });
  }
});
