/**
 * SVC Buildathon 2026 — admin API (Vercel serverless function).
 *
 * Auth: Supabase Auth email/password + allow-list table `buildathon_admins`,
 * then an HMAC-signed HttpOnly cookie (path-scoped to this API, SameSite=Strict).
 * Mutating requests also require the `X-SVC-Admin: 1` header (blocks CSRF).
 *
 *   POST ?action=login      {email, password}
 *   POST ?action=logout
 *   GET  ?action=me
 *   GET  ?action=list       all submissions + stats
 *   GET  ?action=detail&id= one submission + short-lived signed file URLs
 *   POST ?action=status     {id, status, notes}
 *   GET  ?action=settings
 *   POST ?action=settings   {submissionsOpen, deadline, allowUpdates}
 *   GET  ?action=export     CSV of all submissions (opens in Excel)
 */
import { FILE_RULES, PROBLEM_STATEMENTS, STATUSES } from './_lib/buildathon/config.js';
import { send, query, getSettings, acceptingAt } from './_lib/buildathon/http.js';
import { ConfigError, dbSelect, dbUpdate, dbUpsert, eq, signDownload, verifyPassword } from './_lib/buildathon/supabase.js';
import { createSessionCookie, clearSessionCookie, requireAdmin, isAdminEmail } from './_lib/buildathon/session.js';

const PREVIEWABLE = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const psTitle = (id) => (PROBLEM_STATEMENTS.find((p) => p.id === id) || {}).title || id;

function summary(row) {
  return {
    id: row.id,
    referenceId: row.reference_id,
    teamId: row.team_id,
    teamName: row.team_name,
    leaderName: row.leader_name,
    leaderEmail: row.leader_email,
    leaderPhone: row.leader_phone,
    organization: row.organization,
    problemStatement: row.problem_statement,
    projectTitle: row.project_title,
    githubUrl: row.github_url,
    liveUrl: row.live_url,
    status: row.status,
    fileCount: (row.files || []).length,
    updateCount: row.update_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function login(req, res) {
  const { email, password } = req.body || {};
  const e = String(email || '').trim().toLowerCase();
  const p = String(password || '');
  if (!e || !p) return send(res, 400, { error: 'Enter your email and password.' });
  const verified = await verifyPassword(e, p);
  if (!verified || !(await isAdminEmail(verified))) {
    return send(res, 401, { error: 'Incorrect email or password, or this account is not an SVC admin.' });
  }
  return send(res, 200, { email: verified }, { 'Set-Cookie': createSessionCookie(verified) });
}

async function list(res) {
  const rows = (await dbSelect('buildathon_submissions', 'select=*&order=created_at.desc')) || [];
  const stats = {
    total: rows.length,
    byProblem: Object.fromEntries(PROBLEM_STATEMENTS.map((p) => [p.id, rows.filter((r) => r.problem_statement === p.id).length])),
    byStatus: Object.fromEntries(STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])),
  };
  return send(res, 200, { stats, submissions: rows.map(summary), problemStatements: PROBLEM_STATEMENTS });
}

async function detail(id, res) {
  const rows = await dbSelect('buildathon_submissions', `id=${eq(id)}&select=*`);
  const row = rows && rows[0];
  if (!row) return send(res, 404, { error: 'Submission not found.' });
  const files = await Promise.all((row.files || []).map(async (f) => ({
    kind: f.kind,
    kindLabel: (FILE_RULES[f.kind] || {}).label || f.kind,
    name: f.name,
    size: f.size,
    mime: f.mime,
    previewUrl: PREVIEWABLE.has(f.mime) ? await signDownload(f.path, 600) : null,
    downloadUrl: await signDownload(f.path, 600, f.name),
  })));
  return send(res, 200, {
    submission: {
      ...summary(row),
      memberCount: row.member_count,
      members: row.members,
      focusArea: row.focus_area,
      problemTitle: psTitle(row.problem_statement),
      description: row.description,
      technologies: row.technologies,
      aiModels: row.ai_models,
      demoVideoUrl: row.demo_video_url,
      adminNotes: row.admin_notes,
      files,
    },
    linksExpireInSeconds: 600,
  });
}

async function setStatus(req, res, admin) {
  const { id, status, notes } = req.body || {};
  if (!STATUSES.includes(status)) return send(res, 400, { error: 'Invalid status.' });
  const patch = { status };
  if (notes !== undefined) patch.admin_notes = String(notes).slice(0, 4000);
  const rows = await dbUpdate('buildathon_submissions', `id=${eq(String(id || ''))}`, patch);
  if (!rows || !rows.length) return send(res, 404, { error: 'Submission not found.' });
  console.log(`[buildathon-admin] ${admin.email} set ${rows[0].team_id} → ${status}`);
  return send(res, 200, { success: true, submission: summary(rows[0]) });
}

async function settingsGet(res) {
  const s = await getSettings();
  return send(res, 200, { settings: { ...s, acceptingNow: acceptingAt(s) } });
}

async function settingsSave(req, res, admin) {
  const b = req.body || {};
  let deadline = null;
  if (b.deadline) {
    const d = new Date(b.deadline);
    if (Number.isNaN(d.getTime())) return send(res, 400, { error: 'Invalid deadline.' });
    deadline = d.toISOString();
  }
  const row = await dbUpsert('buildathon_settings', {
    id: 1,
    submissions_open: !!b.submissionsOpen,
    deadline,
    allow_updates: !!b.allowUpdates,
    updated_at: new Date().toISOString(),
    updated_by: admin.email,
  });
  console.log(`[buildathon-admin] ${admin.email} updated settings`, row);
  return settingsGet(res);
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formulas (CSV injection)
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function exportCsv(res) {
  const rows = (await dbSelect('buildathon_submissions', 'select=*&order=created_at.asc')) || [];
  const cols = [
    ['Reference ID', (r) => r.reference_id],
    ['Team ID', (r) => r.team_id],
    ['Team Name', (r) => r.team_name],
    ['Team Leader', (r) => r.leader_name],
    ['Leader Email', (r) => r.leader_email],
    ['Leader Phone', (r) => r.leader_phone],
    ['College / Organization', (r) => r.organization],
    ['No. of Members', (r) => r.member_count],
    ['Team Members', (r) => r.members],
    ['Problem Statement', (r) => `${r.problem_statement} – ${psTitle(r.problem_statement)}`],
    ['Focus Area', (r) => r.focus_area],
    ['Project Title', (r) => r.project_title],
    ['Description', (r) => r.description],
    ['Technologies', (r) => r.technologies],
    ['AI/ML Models / APIs', (r) => r.ai_models],
    ['GitHub URL', (r) => r.github_url],
    ['Live URL', (r) => r.live_url],
    ['Demo Video URL', (r) => r.demo_video_url],
    ['Files', (r) => (r.files || []).map((f) => `${(FILE_RULES[f.kind] || {}).label || f.kind}: ${f.name}`).join(' | ')],
    ['Status', (r) => r.status],
    ['Admin Notes', (r) => r.admin_notes],
    ['Times Updated', (r) => r.update_count],
    ['Submitted At (UTC)', (r) => r.created_at],
    ['Last Updated (UTC)', (r) => r.updated_at],
  ];
  const lines = [cols.map(([h]) => csvCell(h)).join(',')];
  for (const r of rows) lines.push(cols.map(([, get]) => csvCell(get(r))).join(','));
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="svc-buildathon-submissions-${stamp}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send('﻿' + lines.join('\r\n'));
}

export default async function handler(req, res) {
  const action = query(req, 'action');
  try {
    if (req.method === 'POST' && req.headers['x-svc-admin'] !== '1') {
      return send(res, 403, { error: 'Forbidden' });
    }
    if (action === 'login' && req.method === 'POST') return await login(req, res);
    if (action === 'logout' && req.method === 'POST') return send(res, 200, { success: true }, { 'Set-Cookie': clearSessionCookie() });

    const admin = await requireAdmin(req);
    if (!admin) return send(res, 401, { error: 'Please sign in.' });

    if (req.method === 'GET') {
      if (action === 'me') return send(res, 200, { email: admin.email });
      if (action === 'list') return await list(res);
      if (action === 'detail') return await detail(query(req, 'id'), res);
      if (action === 'settings') return await settingsGet(res);
      if (action === 'export') return await exportCsv(res);
    }
    if (req.method === 'POST') {
      if (action === 'status') return await setStatus(req, res, admin);
      if (action === 'settings') return await settingsSave(req, res, admin);
    }
    return send(res, 404, { error: 'Unknown action' });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error('[buildathon-admin] config:', err.message);
      return send(res, 503, { error: err.message });
    }
    console.error('[buildathon-admin]', action, err);
    return send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}
