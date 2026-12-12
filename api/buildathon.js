/**
 * SVC Buildathon 2026 — public submission API (Vercel serverless function).
 *
 * Saves submissions to a Google Sheet and files to Google Drive through the
 * Apps Script in google-apps-script/buildathon.gs. No logins: teams just submit.
 *
 *   GET  ?action=config    portal status, deadline, problem statements, file rules
 *   POST ?action=lookup    { referenceId, email } → the team's submission (only when updates are enabled)
 *   POST ?action=start     { mode, form, files[{kind,name,size}], referenceId?, email? }
 *                          → { uploadId, chunkSize, files[{index,kind,name,size}] }
 *   POST ?action=chunk     { uploadId, index, offset, data(base64) } → { received, done }
 *   POST ?action=finalize  { mode, uploadId, form, referenceId?, email?, removeKinds? } → reference ID
 *
 * Env: BUILDATHON_SCRIPT_URL, BUILDATHON_SCRIPT_TOKEN (server-side only).
 */
import { CHUNK_SIZE, FILE_RULES, PROBLEM_STATEMENTS, TYPES, publicFileRules } from './_lib/buildathon/config.js';
import { ConfigError, HttpError, callScript, query, send } from './_lib/buildathon/http.js';
import {
  ValidationError, checkGithubPublic, extOf, normalizeReferenceId, sanitizeFilename, validateFileList, validateForm,
} from './_lib/buildathon/validate.js';

export const config = { maxDuration: 60 };

// Teams submit once per email. Updates are switched off: changes go through contact@svctechai.com.
// (The update code below and in the Apps Script is kept so it can be turned back on by adding 'update'.)
const MODES = ['new'];
const UPDATES_ENABLED = MODES.includes('update');
const KINDS = Object.keys(FILE_RULES);

function creds(body) {
  return {
    referenceId: normalizeReferenceId(body.referenceId),
    email: String(body.email || '').trim().toLowerCase().slice(0, 160),
  };
}

function mode(body) {
  if (!MODES.includes(body.mode)) throw new ValidationError('Invalid submission mode.');
  return body.mode;
}

async function getConfig() {
  const s = await callScript('config');
  return {
    open: s.open,
    submissionsOpen: s.submissionsOpen,
    deadline: s.deadline,
    allowUpdates: s.allowUpdates,
    serverTime: new Date().toISOString(),
    problemStatements: PROBLEM_STATEMENTS,
    fileRules: publicFileRules(),
  };
}

async function lookup(body) {
  if (!UPDATES_ENABLED) throw new HttpError(403, 'Submissions cannot be changed online. Please email contact@svctechai.com.');
  const c = creds(body);
  if (!c.referenceId || !c.email) throw new ValidationError('Please enter your reference ID and email.');
  const r = await callScript('lookup', c);
  return { submission: r.submission };
}

async function start(body) {
  const m = mode(body);
  const row = validateForm(body.form);
  const files = Array.isArray(body.files) ? body.files.slice(0, 20) : [];
  validateFileList(files, m);
  await checkGithubPublic(row.github_url);
  const prefix = sanitizeFilename(row.leader_name).replace(/\.[^.]*$/, '').slice(0, 40);
  const counters = {};
  const planned = files.map((f) => {
    counters[f.kind] = (counters[f.kind] || 0) + 1;
    const ext = extOf(f.name);
    return {
      kind: f.kind,
      name: String(f.name).slice(0, 200),
      safeName: `${prefix}__${f.kind}-${counters[f.kind]}-${sanitizeFilename(f.name)}`,
      size: Number(f.size),
      ext,
      mime: TYPES[ext].mime,
    };
  });
  const payload = { mode: m, row, files: planned };
  if (m === 'update') Object.assign(payload, creds(body));
  const r = await callScript('start', payload);
  return { uploadId: r.uploadId, chunkSize: r.chunkSize, files: r.files };
}

async function chunk(body) {
  const uploadId = String(body.uploadId || '');
  const data = String(body.data || '');
  if (!/^[a-f0-9]{32}$/.test(uploadId)) throw new ValidationError('Invalid upload.');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length > Math.ceil(CHUNK_SIZE / 3) * 4) {
    throw new ValidationError('Invalid upload chunk.');
  }
  const r = await callScript('chunk', {
    uploadId, index: Number(body.index) || 0, offset: Number(body.offset) || 0, data,
  });
  return { received: r.received, done: r.done, resync: !!r.resync };
}

async function finalize(body) {
  const m = mode(body);
  const row = validateForm(body.form);
  const uploadId = String(body.uploadId || '');
  if (!/^[a-f0-9]{32}$/.test(uploadId)) throw new ValidationError('Invalid upload.');
  const payload = {
    mode: m, uploadId, row,
    removeKinds: (Array.isArray(body.removeKinds) ? body.removeKinds : []).filter((k) => KINDS.includes(k)),
  };
  if (m === 'update') Object.assign(payload, creds(body));
  const r = await callScript('finalize', payload);
  return {
    success: true, mode: r.mode, referenceId: r.referenceId, leaderName: r.leaderName,
    projectTitle: r.projectTitle, memberCount: r.memberCount, submittedAt: r.submittedAt, updatedAt: r.updatedAt,
  };
}

export default async function handler(req, res) {
  const action = query(req, 'action');
  try {
    if (req.method === 'GET' && action === 'config') return send(res, 200, await getConfig());
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (action === 'lookup') return send(res, 200, await lookup(body));
    if (action === 'start') return send(res, 200, await start(body));
    if (action === 'chunk') return send(res, 200, await chunk(body));
    if (action === 'finalize') return send(res, 200, await finalize(body));
    return send(res, 400, { error: 'Unknown action.' });
  } catch (err) {
    if (err instanceof ValidationError) return send(res, 400, { error: err.message, fields: err.fields });
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, fields: err.fields, duplicate: err.duplicate });
    if (err instanceof ConfigError) {
      console.error('[buildathon] config:', err.message);
      return send(res, 503, { error: 'The submission portal is not configured yet. Please contact SVC.' });
    }
    console.error('[buildathon]', err);
    return send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}
