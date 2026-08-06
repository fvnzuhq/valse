import crypto from 'node:crypto';
import { getSetting } from './db.js';
import { config } from '../config.js';

export function getMarkup() {
  return getSetting('markup', config.defaultMarkup);
}

export function getDeliveryMode() {
  return getSetting('delivery_mode', config.defaultDeliveryMode);
}

// Compute the buyer-facing price from our cost. Never below cost.
export function salePriceFor(cost) {
  const m = getMarkup();
  let price = m.mode === 'fixed' ? cost + Number(m.value) : cost * (1 + Number(m.value) / 100);
  if (m.round99) {
    price = Math.max(Math.floor(price) + 0.99, price);
    // if flooring dropped us below cost, bump a whole unit
    if (price < cost) price = Math.floor(cost) + 0.99;
    if (price < cost) price = Math.ceil(cost) + 0.99;
  } else {
    price = Math.round(price * 100) / 100;
  }
  if (price < cost) price = Math.round((cost + 0.01) * 100) / 100;
  return Math.round(price * 100) / 100;
}

// A stable-ish handle for an account, since QVSP ids churn on restart.
export function fingerprint(item) {
  const parts = [
    item.kind,
    item.region,
    item.level,
    item.rank,
    item.peak,
    item.vp ?? '',
    item.skin_count ?? '',
    (item.skins || []).slice().sort().join(','),
  ];
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

// Public-facing stock item: strip our cost, expose sale price + fingerprint.
export function publicItem(item) {
  const fp = fingerprint(item);
  const out = {
    fp,
    kind: item.kind,
    region: item.region,
    level: item.level,
    rank: item.rank,
    peak: item.peak,
    price: salePriceFor(item.price),
  };
  if (item.kind === 'skinned') {
    out.vp = item.vp;
    out.skin_count = item.skin_count;
    out.skins = item.skins || [];
    out.last_played = item.last_played;
  }
  return out;
}
