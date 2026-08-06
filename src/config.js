import 'dotenv/config';
import path from 'node:path';

function req(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`[config] Missing required env var: ${name}`);
    process.exit(1);
  }
  return v;
}

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');

export const config = {
  port: Number(process.env.PORT) || 3000,

  // QVSP Reseller API
  qvsp: {
    baseUrl: process.env.QVSP_BASE_URL || 'https://nfa.qvsp.net/partner/v1',
    apiKey: req('QVSP_API_KEY'),
  },

  // Public URL of THIS app, e.g. https://myshop.up.railway.app
  // Used to register the QVSP webhook and build return/cancel URLs.
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),

  // Admin panel
  admin: {
    password: req('ADMIN_PASSWORD'),
    // Used to sign the admin session cookie. Any long random string.
    sessionSecret: process.env.SESSION_SECRET || req('ADMIN_PASSWORD') + ':qvsp-shop',
  },

  // Storefront identity (matches the uploaded SellAuth theme look)
  shop: {
    name: process.env.SHOP_NAME || 'NFA Store',
    tagline: process.env.SHOP_TAGLINE || 'Instant Valorant accounts. Reserved on purchase, delivered on payment.',
    currency: 'USD',
    supportUrl: process.env.SUPPORT_URL || '',
  },

  dataDir,
  dbPath: process.env.DB_PATH || path.join(dataDir, 'shop.sqlite'),

  // Default markup applied on top of QVSP cost. Editable live in the admin panel.
  defaultMarkup: {
    mode: 'percent', // 'percent' | 'fixed'
    value: 30, // 30% by default
    round99: true, // round final price up to the nearest .99
  },

  // 'checkout' (QVSP collects payment, recommended for a public site)
  // 'wallet'   (you pay QVSP from your balance; only if you collect money yourself)
  defaultDeliveryMode: 'checkout',
};

export function isProd() {
  return process.env.NODE_ENV === 'production';
}
