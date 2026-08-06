import express from 'express';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { qvsp, QvspError } from '../lib/qvsp.js';
import { publicItem, salePriceFor, fingerprint, getDeliveryMode } from '../lib/pricing.js';
import { orderStmts, updateOrder } from '../lib/db.js';

export const shopRouter = express.Router();

const FAQ = [
  { q: 'How fast is delivery?', a: 'Instant. The moment your payment confirms, your login appears on the order page — no waiting on support.' },
  { q: 'Card or crypto?', a: 'Both. You get a card checkout, and a "Pay with crypto" option where available. Prices are about the same either way.' },
  { q: 'What if the account doesn\'t log in?', a: 'Test it within 15 minutes. If the login is dead, banned, or MFA-locked, we sort it out. Rank, region, skins and level are exactly as listed, so those aren\'t replaceable.' },
  { q: 'Are these full-access accounts?', a: 'Accounts are sold as-is (NFA). Everything shown on the card — rank, skins, level — is what you get.' },
];

// GET /
shopRouter.get('/', (req, res) => {
  res.render('shop.njk', { shop: config.shop, faq: FAQ, year: new Date().getFullYear() });
});

// GET /api/regions?kind=skinned
shopRouter.get('/api/regions', async (req, res) => {
  const kind = req.query.kind === 'ranked' ? 'ranked' : 'skinned';
  try {
    const data = await qvsp.regions(kind);
    res.json({ regions: data.regions || [] });
  } catch (err) {
    res.status(502).json({ regions: [], error: err.message });
  }
});

// GET /api/stock?kind=skinned&region=NA  (cost stripped, markup applied)
shopRouter.get('/api/stock', async (req, res) => {
  const kind = req.query.kind === 'ranked' ? 'ranked' : 'skinned';
  const region = req.query.region || undefined;
  try {
    const data = await qvsp.stock(kind, region);
    const items = (data.items || []).map(publicItem);
    res.json({ items });
  } catch (err) {
    res.status(502).json({ items: [], error: err.message });
  }
});

// POST /api/buy  { fp, kind, region, email }
shopRouter.post('/api/buy', async (req, res) => {
  const { fp, email } = req.body || {};
  const kind = req.body?.kind === 'ranked' ? 'ranked' : 'skinned';
  const region = req.body?.region || undefined;

  if (!fp) return res.status(400).json({ ok: false, error: 'Missing item.' });
  if (!email || !String(email).includes('@')) return res.status(400).json({ ok: false, error: 'A valid email is required.' });

  // Re-resolve a LIVE id for this account (QVSP ids churn; we match by fingerprint).
  let item;
  try {
    const data = await qvsp.stock(kind, region);
    item = (data.items || []).find((it) => fingerprint(it) === fp);
  } catch (err) {
    return res.status(502).json({ ok: false, error: 'Stock service is unavailable right now. Try again in a moment.' });
  }
  if (!item) return res.status(409).json({ ok: false, error: 'That account just sold. Please pick another.' });

  const token = crypto.randomUUID();
  const idempotencyKey = 'ord_' + crypto.randomUUID().replace(/-/g, '');
  const salePrice = salePriceFor(item.price);
  const mode = getDeliveryMode();

  orderStmts.insert.run({
    token,
    idempotency_key: idempotencyKey,
    kind,
    region: item.region,
    fingerprint: fp,
    owner_price: item.price,
    sale_price: salePrice,
    status: 'creating',
    buyer_email: email,
    expires_at: null,
  });

  const payload = {
    kind,
    id: item.id,
    idempotency_key: idempotencyKey,
    buyer_email: email,
  };
  if (mode === 'wallet') {
    payload.pay_with = 'wallet';
  } else {
    payload.sale_price = salePrice;
    if (config.publicUrl) {
      payload.return_url = `${config.publicUrl}/order/${token}`;
      payload.cancel_url = `${config.publicUrl}/order/${token}`;
    }
  }

  try {
    const o = await qvsp.createOrder(payload);

    // Wallet order that actually paid from balance -> completed inline with credentials.
    if (o.status === 'completed' && o.credentials) {
      updateOrder(token, {
        qvsp_order_id: o.order_id,
        status: 'completed',
        owner_price: o.owner_price ?? item.price,
        account_username: o.account_username || o.credentials.username,
        credentials: o.credentials,
        completed_at: o.completed_at || new Date().toISOString(),
      });
      return res.json({ ok: true, token });
    }

    // Checkout order, or wallet fallback to checkout (wallet_insufficient).
    updateOrder(token, {
      qvsp_order_id: o.order_id,
      status: o.status || 'pending_payment',
      owner_price: o.owner_price ?? item.price,
      sale_price: o.sale_price ?? salePrice,
      checkout_url: o.checkout_url || null,
      crypto_checkout_url: o.crypto_checkout_url || null,
      expires_at: o.expires_at || null,
    });
    return res.json({ ok: true, token });
  } catch (err) {
    const code = err instanceof QvspError ? err.code : 'error';
    updateOrder(token, { status: 'error', error: `${code}: ${err.message}` });

    const friendly = {
      sold: 'That account just sold. Please pick another.',
      failed_check: 'That account failed our live login check. Please pick another.',
      bad_price: 'Pricing error on this account. Please try another.',
      too_many_pending: 'We\'re holding too many unpaid orders right now. Try again in a few minutes.',
    };
    return res.status(409).json({ ok: false, error: friendly[code] || 'Could not reserve this account. Please try another.' });
  }
});
