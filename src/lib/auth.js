import crypto from 'node:crypto';
import { config } from '../config.js';

const COOKIE = 'qvsp_admin';
const MAX_AGE = 1000 * 60 * 60 * 12; // 12h

function sign(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', config.admin.sessionSecret).update(data).digest('base64url');
  return `${data}.${mac}`;
}

function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [data, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', config.admin.sessionSecret).update(data).digest('base64url');
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function issueSession(res) {
  const token = sign({ admin: true, exp: Date.now() + MAX_AGE });
  res.setHeader('Set-Cookie',
    `${COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${Math.floor(MAX_AGE / 1000)}; SameSite=Lax${config.publicUrl.startsWith('https') ? '; Secure' : ''}`
  );
}

export function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function requireAdmin(req, res, next) {
  const session = verify(readCookie(req, COOKIE));
  if (!session) return res.redirect('/admin/login');
  req.admin = session;
  next();
}

// constant-time password check
export function checkPassword(input) {
  const a = Buffer.from(String(input || ''));
  const b = Buffer.from(config.admin.password);
  if (a.length !== b.length) {
    // still spend time to avoid trivial length oracle
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}
