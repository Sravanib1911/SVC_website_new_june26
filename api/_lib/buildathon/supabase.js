/**
 * Minimal, dependency-free Supabase client for the server (PostgREST, Storage, Auth).
 * Uses SUPABASE_SERVICE_ROLE_KEY — never send it to the browser.
 */
import { BUCKET } from './config.js';

export class ConfigError extends Error {}

function env() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) throw new ConfigError('Buildathon portal is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  return { url, key };
}

export function supabaseUrl() {
  return env().url;
}

// Works with both the legacy JWT service_role key and the newer sb_secret_ keys.
// New-style keys go only in `apikey`: the gateway rejects them as a Bearer token.
function headers(extra) {
  const { key } = env();
  const h = { apikey: key };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return { ...h, ...extra };
}

async function parse(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error((data && (data.message || data.error_description || data.error)) || `Supabase error ${res.status}`);
    err.status = res.status;
    err.code = data && data.code;
    throw err;
  }
  return data;
}

const enc = (s) => encodeURIComponent(s);
const encPath = (p) => p.split('/').map(enc).join('/');

/* ------------------------------ Database ------------------------------ */

/** GET /rest/v1/<table>?<query> */
export async function dbSelect(table, query = '') {
  const { url } = env();
  const res = await fetch(`${url}/rest/v1/${table}?${query}`, { headers: headers() });
  return parse(res);
}

export async function dbInsert(table, row) {
  const { url } = env();
  const res = await fetch(`${url}/rest/v1/${table}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
    body: JSON.stringify(row),
  });
  const data = await parse(res);
  return Array.isArray(data) ? data[0] : data;
}

/** PATCH rows matching `filter` (PostgREST filter string, e.g. "id=eq.123"). */
export async function dbUpdate(table, filter, patch) {
  const { url } = env();
  const res = await fetch(`${url}/rest/v1/${table}?${filter}`, {
    method: 'PATCH',
    headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
    body: JSON.stringify(patch),
  });
  return parse(res);
}

export async function dbUpsert(table, row) {
  const { url } = env();
  const res = await fetch(`${url}/rest/v1/${table}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation' }),
    body: JSON.stringify(row),
  });
  const data = await parse(res);
  return Array.isArray(data) ? data[0] : data;
}

export const eq = (v) => `eq.${enc(v)}`;

/* ------------------------------ Storage ------------------------------- */

/** One-time URL the browser can PUT a file to. */
export async function signUpload(path) {
  const { url } = env();
  const res = await fetch(`${url}/storage/v1/object/upload/sign/${BUCKET}/${encPath(path)}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: '{}',
  });
  const data = await parse(res);
  // data.url looks like "/object/upload/sign/<bucket>/<path>?token=..."
  return `${url}/storage/v1${data.url}`;
}

/** Size and content type of a stored object, or null if missing. */
export async function objectInfo(path) {
  const { url } = env();
  const res = await fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${encPath(path)}`, {
    method: 'HEAD',
    headers: headers(),
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Could not inspect uploaded file (${res.status}).`);
  return {
    size: Number(res.headers.get('content-length') || 0),
    mime: (res.headers.get('content-type') || '').split(';')[0].trim(),
  };
}

/** First `n` bytes of a stored object (for magic-byte checks). */
export async function objectHead(path, n = 16) {
  const { url } = env();
  const res = await fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${encPath(path)}`, {
    headers: headers({ Range: `bytes=0-${n - 1}` }),
  });
  if (!res.ok) throw new Error(`Could not read uploaded file (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.subarray(0, n);
}

/** Short-lived signed read URL. `download` = filename to force a download. */
export async function signDownload(path, expiresIn = 600, download) {
  const { url } = env();
  const res = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${encPath(path)}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn }),
  });
  const data = await parse(res);
  let signed = `${url}/storage/v1${data.signedURL || data.signedUrl}`;
  if (download) signed += `${signed.includes('?') ? '&' : '?'}download=${enc(download)}`;
  return signed;
}

export async function removeObjects(paths) {
  if (!paths.length) return;
  const { url } = env();
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}`, {
    method: 'DELETE',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: paths }),
  });
  await parse(res);
}

/* -------------------------------- Auth -------------------------------- */

/** Verify an email/password against Supabase Auth. Returns the user's email or null. */
export async function verifyPassword(email, password) {
  const { url } = env();
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ email, password }),
  });
  if (res.status === 400 || res.status === 401 || res.status === 422) return null;
  const data = await parse(res);
  return (data && data.user && data.user.email) ? String(data.user.email).toLowerCase() : null;
}
