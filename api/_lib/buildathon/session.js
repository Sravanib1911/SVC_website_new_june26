/**
 * Admin sessions: an HMAC-signed, HttpOnly cookie scoped to the admin API.
 * Every request also re-checks the admin allow-list, so removing an email
 * from buildathon_admins revokes access immediately.
 */
import crypto from 'node:crypto';
import { ADMIN_SESSION_HOURS } from './config.js';
import { readCookie } from './http.js';
import { dbSelect, eq, ConfigError } from './supabase.js';

export const COOKIE = 'svc_ba_admin';
const COOKIE_PATH = '/api/buildathon-admin';

function secret() {
  const s = process.env.BUILDATHON_SESSION_SECRET || '';
  if (s.length < 32) throw new ConfigError('BUILDATHON_SESSION_SECRET must be set (at least 32 characters).');
  return s;
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload) {
  return b64url(crypto.createHmac('sha256', secret()).update(payload).digest());
}

export function createSessionCookie(email) {
  const exp = Date.now() + ADMIN_SESSION_HOURS * 3600 * 1000;
  const payload = b64url(JSON.stringify({ e: email, x: exp }));
  const token = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${token}; Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict; Max-Age=${ADMIN_SESSION_HOURS * 3600}`;
}

export function clearSessionCookie() {
  return `${COOKIE}=; Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function readSession(req) {
  const token = readCookie(req, COOKIE);
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = sign(payload);
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.e || !data.x || Date.now() > data.x) return null;
    return { email: String(data.e) };
  } catch {
    return null;
  }
}

export async function isAdminEmail(email) {
  const rows = await dbSelect('buildathon_admins', `email=${eq(String(email).toLowerCase())}&select=email`);
  return Array.isArray(rows) && rows.length > 0;
}

/** Returns { email } for a valid, still-authorised admin, otherwise null. */
export async function requireAdmin(req) {
  const s = readSession(req);
  if (!s) return null;
  return (await isAdminEmail(s.email)) ? s : null;
}
