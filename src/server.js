import express from 'express';
import nunjucks from 'nunjucks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { qvsp } from './lib/qvsp.js';
import { getSetting, setSetting } from './lib/db.js';
import { startPoller } from './lib/poller.js';
import { shopRouter } from './routes/shop.js';
import { orderRouter } from './routes/order.js';
import { webhookRouter } from './routes/webhook.js';
import { adminRouter } from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

nunjucks.configure(path.join(__dirname, 'views'), {
  autoescape: true,
  express: app,
  noCache: process.env.NODE_ENV !== 'production',
});
app.set('view engine', 'njk');

// static assets
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

// health check for Railway
app.get('/healthz', (req, res) => res.json({ ok: true }));

// webhook FIRST (needs raw body, self-contained parser)
app.use(webhookRouter);

// body parsers for everything else
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// app routes
app.use('/admin', adminRouter);
app.use(orderRouter);
app.use(shopRouter);

// 404
app.use((req, res) => res.status(404).send('Not found'));

async function boot() {
  // validate key
  try {
    const p = await qvsp.ping();
    console.log(`[qvsp] connected as "${p.partner}" — products: ${(p.products || []).join(', ')}`);
  } catch (err) {
    console.warn(`[qvsp] ping failed: ${err.message} (check QVSP_API_KEY)`);
  }

  // register delivery webhook so buyers get instant delivery (checkout flow)
  if (config.publicUrl) {
    try {
      const r = await qvsp.setWebhook(`${config.publicUrl}/qvsp/webhook`);
      if (r.secret) setSetting('qvsp_webhook_secret', r.secret);
      console.log(`[qvsp] webhook registered -> ${config.publicUrl}/qvsp/webhook`);
    } catch (err) {
      console.warn(`[qvsp] webhook registration failed: ${err.message}`);
    }
  } else {
    console.warn('[qvsp] PUBLIC_URL not set — buyers will rely on polling instead of instant webhook delivery');
  }

  startPoller(20000);

  app.listen(config.port, () => {
    console.log(`[shop] ${config.shop.name} listening on :${config.port}`);
    console.log(`[shop] storefront  /`);
    console.log(`[shop] admin panel /admin`);
  });
}

boot();
