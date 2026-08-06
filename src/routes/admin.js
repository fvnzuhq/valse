import express from 'express';
import { config } from '../config.js';
import { qvsp } from '../lib/qvsp.js';
import { db, getSetting, setSetting, orderStmts } from '../lib/db.js';
import { getMarkup, getDeliveryMode, salePriceFor, publicItem } from '../lib/pricing.js';
import { issueSession, clearSession, requireAdmin, checkPassword } from '../lib/auth.js';

export const adminRouter = express.Router();
const shop = config.shop;

// ---- auth ----
adminRouter.get('/login', (req, res) => res.render('admin/login.njk', { shop }));
adminRouter.post('/login', (req, res) => {
  if (!checkPassword(req.body?.password)) {
    return res.status(401).render('admin/login.njk', { shop, error: 'Wrong password.' });
  }
  issueSession(res);
  res.redirect('/admin');
});
adminRouter.post('/logout', (req, res) => { clearSession(res); res.redirect('/admin/login'); });

// everything below requires admin
adminRouter.use(requireAdmin);

async function safe(fn, fallback) {
  try { return await fn(); } catch (err) { return { __error: err.message, ...fallback }; }
}

// ---- dashboard ----
adminRouter.get('/', async (req, res) => {
  const [earnings, balance, webhook] = await Promise.all([
    safe(() => qvsp.earnings(), {}),
    safe(() => qvsp.balance(), {}),
    safe(() => qvsp.getWebhook(), {}),
  ]);
  const total = db.prepare('SELECT COUNT(*) n FROM orders').get().n;
  const completed = db.prepare("SELECT COUNT(*) n FROM orders WHERE status='completed'").get().n;
  const orders = orderStmts.recent.all(8);

  res.render('admin/dashboard.njk', {
    shop, active: 'Dashboard', orders,
    earnings, balance,
    counts: { total, completed },
    webhook: normalizeWebhook(webhook),
    apiError: earnings.__error || balance.__error,
  });
});

// ---- orders ----
adminRouter.get('/orders', (req, res) => {
  res.render('admin/orders.njk', { shop, active: 'Orders', orders: orderStmts.recent.all(200) });
});

// ---- live stock ----
adminRouter.get('/stock', async (req, res) => {
  const kind = req.query.kind === 'ranked' ? 'ranked' : 'skinned';
  const data = await safe(() => qvsp.stock(kind), { items: [] });
  const items = (data.items || []).map((it) => {
    const sale = salePriceFor(it.price);
    return { ...it, sale, margin: Math.round((sale - it.price) * 100) / 100 };
  });
  res.render('admin/stock.njk', { shop, active: 'Live stock', kind, items, apiError: data.__error });
});

// ---- settings ----
adminRouter.get('/settings', async (req, res) => {
  const webhook = await safe(() => qvsp.getWebhook(), {});
  res.render('admin/settings.njk', {
    shop, active: 'Settings',
    markup: getMarkup(), delivery_mode: getDeliveryMode(),
    webhook: normalizeWebhook(webhook),
    example: salePriceFor(12.60).toFixed(2),
    flash: req.query.flash,
  });
});

adminRouter.post('/settings/markup', (req, res) => {
  setSetting('markup', {
    mode: req.body.mode === 'fixed' ? 'fixed' : 'percent',
    value: Number(req.body.value) || 0,
    round99: req.body.round99 === 'on',
  });
  res.redirect('/admin/settings?flash=Pricing+saved');
});

adminRouter.post('/settings/mode', (req, res) => {
  setSetting('delivery_mode', req.body.delivery_mode === 'wallet' ? 'wallet' : 'checkout');
  res.redirect('/admin/settings?flash=Delivery+mode+saved');
});

adminRouter.post('/settings/webhook', async (req, res) => {
  const action = req.body.action;
  if (!config.publicUrl) return res.redirect('/admin/settings?flash=Set+PUBLIC_URL+first');
  try {
    if (action === 'register') {
      const r = await qvsp.setWebhook(`${config.publicUrl}/qvsp/webhook`);
      if (r.secret) setSetting('qvsp_webhook_secret', r.secret);
      return res.redirect('/admin/settings?flash=Webhook+registered');
    }
    if (action === 'test') {
      const r = await qvsp.testWebhook();
      const ok = r?.result?.delivered;
      return res.redirect('/admin/settings?flash=' + encodeURIComponent(ok ? 'Test delivered OK' : 'Test failed — check logs'));
    }
  } catch (err) {
    return res.redirect('/admin/settings?flash=' + encodeURIComponent('Webhook error: ' + err.message));
  }
  res.redirect('/admin/settings');
});

// ---- replacements ----
adminRouter.get('/replacements', async (req, res) => {
  let ticket = null;
  if (req.query.ticket) {
    const r = await safe(() => qvsp.getReplace(req.query.ticket), {});
    if (!r.__error) ticket = { ...(r.ticket || {}), resolution: r.resolution, refund_amount: r.refund_amount, credited_to: r.credited_to };
  }
  res.render('admin/replacements.njk', { shop, active: 'Replacements', ticket, flash: req.query.flash });
});

adminRouter.post('/replacements', async (req, res) => {
  try {
    const r = await qvsp.replace({
      account_username: req.body.account_username,
      category: req.body.category || 'login',
      reason: req.body.reason || '',
    });
    res.redirect('/admin/replacements?flash=' + encodeURIComponent(`Filed. Ticket #${r.ticket_id} (${r.status})`));
  } catch (err) {
    res.redirect('/admin/replacements?flash=' + encodeURIComponent('Error: ' + err.message));
  }
});

function normalizeWebhook(w) {
  if (!w || w.__error || !w.webhook_url && !w.url) return { set: false };
  return {
    set: true,
    url: w.webhook_url || w.url,
    delivered: w.delivered, pending: w.pending, failed: w.failed,
  };
}
