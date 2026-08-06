import express from 'express';
import { config } from '../config.js';
import { orderStmts } from '../lib/db.js';
import { qvsp } from '../lib/qvsp.js';
import { applyQvspOrder } from '../lib/poller.js';

export const orderRouter = express.Router();

orderRouter.get('/order/:token', (req, res) => {
  const order = orderStmts.byToken.get(req.params.token);
  if (!order) return res.status(404).render('order.njk', { shop: config.shop, token: req.params.token, year: new Date().getFullYear() });
  res.render('order.njk', { shop: config.shop, token: order.token, year: new Date().getFullYear() });
});

// Buyer polls this. Only exposes what the buyer needs.
orderRouter.get('/api/order/:token', async (req, res) => {
  let order = orderStmts.byToken.get(req.params.token);
  if (!order) return res.status(404).json({ error: 'not_found' });

  // If not yet delivered, do a live refresh so the buyer isn't waiting on the slow poller.
  if (order.qvsp_order_id && ['pending_payment', 'paid'].includes(order.status)) {
    try {
      const o = await qvsp.getOrder(order.qvsp_order_id);
      if (o.status && (o.status !== order.status || (o.status === 'completed' && !order.credentials))) {
        order = applyQvspOrder(order.token, o) || order;
      }
    } catch { /* leave as-is */ }
  }

  res.json({
    status: order.status,
    checkout_url: order.checkout_url,
    crypto_checkout_url: order.crypto_checkout_url,
    credentials: order.credentials ? JSON.parse(order.credentials) : null,
  });
});
