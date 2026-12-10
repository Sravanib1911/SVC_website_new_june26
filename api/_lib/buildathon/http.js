/**
 * Small HTTP helpers shared by the Buildathon functions.
 */
import { dbSelect } from './supabase.js';

export function send(res, status, data, extraHeaders = {}) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  return res.status(status).json(data);
}

export function readCookie(req, name) {
  if (req.cookies && req.cookies[name] !== undefined) return req.cookies[name];
  const raw = req.headers && req.headers.cookie;
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

export function query(req, name) {
  if (req.query && req.query[name] !== undefined) return String(req.query[name]);
  try {
    return new URL(req.url, 'http://local').searchParams.get(name) || '';
  } catch {
    return '';
  }
}

/** Current portal settings (single row). */
export async function getSettings() {
  const rows = await dbSelect('buildathon_settings', 'id=eq.1&select=*');
  const s = (rows && rows[0]) || {};
  return {
    submissionsOpen: s.submissions_open !== false,
    deadline: s.deadline || null,
    allowUpdates: s.allow_updates !== false,
    updatedAt: s.updated_at || null,
    updatedBy: s.updated_by || '',
  };
}

/** Is the portal accepting submissions at time `at` (default now)? */
export function acceptingAt(settings, at = new Date()) {
  if (!settings.submissionsOpen) return false;
  if (settings.deadline && at.getTime() > new Date(settings.deadline).getTime()) return false;
  return true;
}
