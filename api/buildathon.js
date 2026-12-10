/**
 * SVC Buildathon 2026 — public submission API (Vercel serverless function).
 *
 *   GET  /api/buildathon?action=config    portal status, deadline, rules
 *   POST /api/buildathon?action=lookup    load an existing submission (Team ID + reference ID + leader email)
 *   POST /api/buildathon?action=start     validate details, get one-time signed upload URLs
 *   POST /api/buildathon?action=finalize  verify uploaded files, save / update the submission
 *
 * Files never pass through this function (Vercel's 4.5 MB body limit): the
 * browser uploads them straight to a PRIVATE Supabase bucket using signed
 * URLs issued here, then `finalize` checks every stored file's size, type and
 * real content before the record is saved.
 */
import crypto from 'node:crypto';
import { FILE_RULES, PROBLEM_STATEMENTS, TYPES, UPLOAD_SESSION_MINUTES, publicFileRules } from './_lib/buildathon/config.js';
import { send, query, getSettings, acceptingAt } from './_lib/buildathon/http.js';
import {
  ConfigError, dbSelect, dbInsert, dbUpdate, eq, signUpload, objectInfo, objectHead, removeObjects,
} from './_lib/buildathon/supabase.js';
import {
  ValidationError, validateForm, validateFileList, sanitizeFilename, extOf, magicMatches,
  newReferenceId, normalizeReferenceId, normalizeTeamId,
} from './_lib/buildathon/validate.js';

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra || {};
  }
}

const CLOSED_MSG = 'Submissions are currently closed.';

async function findByTeam(teamId) {
  const rows = await dbSelect('buildathon_submissions', `team_id=${eq(teamId)}&select=*`);
  return (rows && rows[0]) || null;
}

/** Existing submission that the caller has proven they own. */
async function authorisedExisting(body) {
  const teamId = normalizeTeamId(body.teamId || (body.form && body.form.teamId));
  const ref = normalizeReferenceId(body.referenceId);
  const email = String(body.email || '').trim().toLowerCase();
  const row = teamId ? await findByTeam(teamId) : null;
  const ok = row && ref && email && row.reference_id === ref && row.leader_email === email;
  if (!ok) throw new HttpError(403, 'No submission matches this Team ID, reference ID and leader email.');
  return row;
}

function publicSubmission(row) {
  return {
    referenceId: row.reference_id,
    teamId: row.team_id,
    teamName: row.team_name,
    leaderName: row.leader_name,
    leaderEmail: row.leader_email,
    leaderPhone: row.leader_phone,
    organization: row.organization,
    memberCount: row.member_count,
    members: row.members,
    problemStatement: row.problem_statement,
    focusArea: row.focus_area,
    projectTitle: row.project_title,
    description: row.description,
    technologies: row.technologies,
    aiModels: row.ai_models,
    githubUrl: row.github_url,
    liveUrl: row.live_url,
    demoVideoUrl: row.demo_video_url,
    files: (row.files || []).map((f) => ({ kind: f.kind, name: f.name, size: f.size })),
    submittedAt: row.created_at,
    updatedAt: row.updated_at,
    updateCount: row.update_count,
  };
}

/* ------------------------------- actions ------------------------------ */

async function config(res) {
  const s = await getSettings();
  return send(res, 200, {
    open: acceptingAt(s),
    submissionsOpen: s.submissionsOpen,
    deadline: s.deadline,
    allowUpdates: s.allowUpdates,
    serverTime: new Date().toISOString(),
    problemStatements: PROBLEM_STATEMENTS,
    fileRules: publicFileRules(),
  });
}

async function lookup(body, res) {
  const row = await authorisedExisting(body);
  return send(res, 200, { submission: publicSubmission(row) });
}

async function start(body, res) {
  const mode = body.mode === 'update' ? 'update' : 'new';
  const settings = await getSettings();
  if (!acceptingAt(settings)) throw new HttpError(403, CLOSED_MSG);
  if (mode === 'update' && !settings.allowUpdates) throw new HttpError(403, 'Updates to submissions are currently disabled.');

  const form = validateForm(body.form);
  let existing = null;
  if (mode === 'new') {
    if (await findByTeam(form.team_id)) {
      throw new HttpError(409, `Team ID ${form.team_id} has already submitted. Use "Update an existing submission" with your reference ID to make changes.`, { duplicate: true });
    }
  } else {
    existing = await authorisedExisting({ ...body, teamId: form.team_id });
  }

  const files = Array.isArray(body.files) ? body.files : [];
  const keptKinds = mode === 'update' ? [...new Set((existing.files || []).map((f) => f.kind))] : [];
  validateFileList(files, mode, keptKinds);
  if (!files.length) return send(res, 200, { uploadId: null, uploads: [] });

  const uploadId = crypto.randomUUID();
  const planned = files.map((f, i) => {
    const ext = extOf(f.name);
    return {
      kind: f.kind,
      name: String(f.name).slice(0, 200),
      size: Number(f.size),
      ext,
      mime: TYPES[ext].mime,
      path: `${form.team_id}/${uploadId}/${f.kind}-${i + 1}-${sanitizeFilename(f.name)}`,
    };
  });

  const urls = await Promise.all(planned.map((p) => signUpload(p.path)));
  await dbInsert('buildathon_upload_sessions', { id: uploadId, team_id: form.team_id, mode, files: planned });

  return send(res, 200, {
    uploadId,
    uploads: planned.map((p, i) => ({ kind: p.kind, name: p.name, contentType: p.mime, signedUrl: urls[i] })),
  });
}

/** Check every uploaded file really is what it claims. Returns stored descriptors. */
async function verifyUploads(planned) {
  const problems = [];
  const checked = await Promise.all(planned.map(async (p) => {
    const rule = FILE_RULES[p.kind];
    const info = await objectInfo(p.path);
    if (!info) { problems.push(`"${p.name}" was not uploaded completely.`); return null; }
    if (info.size <= 0 || info.size > rule.maxBytes) { problems.push(`"${p.name}" is empty or too large.`); return null; }
    const head = await objectHead(p.path, 16);
    if (!magicMatches(head, p.ext)) { problems.push(`"${p.name}" is not a valid ${p.ext.toUpperCase()} file.`); return null; }
    return { kind: p.kind, path: p.path, name: p.name, size: info.size, mime: TYPES[p.ext].mime };
  }));
  return { problems, files: checked.filter(Boolean) };
}

async function finalize(body, res) {
  const mode = body.mode === 'update' ? 'update' : 'new';
  const form = validateForm(body.form);
  const settings = await getSettings();

  // Upload session (if files were sent)
  let session = null;
  if (body.uploadId) {
    const rows = await dbSelect('buildathon_upload_sessions', `id=${eq(String(body.uploadId))}&select=*`);
    session = rows && rows[0];
    const fresh = session && Date.now() - new Date(session.created_at).getTime() < UPLOAD_SESSION_MINUTES * 60000;
    if (!session || session.used || !fresh || session.team_id !== form.team_id || session.mode !== mode) {
      throw new HttpError(400, 'Your upload session has expired. Please submit again.');
    }
  }

  // A team that started uploading before the deadline may finish.
  const startedAt = session ? new Date(session.created_at) : new Date();
  if (!acceptingAt(settings, startedAt)) throw new HttpError(403, CLOSED_MSG);
  if (mode === 'update' && !settings.allowUpdates) throw new HttpError(403, 'Updates to submissions are currently disabled.');

  let existing = null;
  if (mode === 'new') {
    if (await findByTeam(form.team_id)) {
      throw new HttpError(409, `Team ID ${form.team_id} has already submitted. Use "Update an existing submission" to make changes.`, { duplicate: true });
    }
  } else {
    existing = await authorisedExisting({ ...body, teamId: form.team_id });
  }

  const planned = session ? session.files || [] : [];
  const { problems, files: uploaded } = await verifyUploads(planned);
  if (problems.length) {
    await removeObjects(planned.map((p) => p.path)).catch(() => {});
    if (session) await dbUpdate('buildathon_upload_sessions', `id=${eq(session.id)}`, { used: true }).catch(() => {});
    throw new HttpError(400, `Upload check failed: ${problems.join(' ')}`);
  }

  // Final file set
  const newKinds = new Set(uploaded.map((f) => f.kind));
  const removeKinds = new Set(
    (Array.isArray(body.removeKinds) ? body.removeKinds : []).filter((k) => FILE_RULES[k] && !FILE_RULES[k].required),
  );
  const previous = existing ? existing.files || [] : [];
  const kept = previous.filter((f) => !newKinds.has(f.kind) && !removeKinds.has(f.kind));
  const dropped = previous.filter((f) => !kept.includes(f));
  const finalFiles = [...kept, ...uploaded];

  for (const [kind, rule] of Object.entries(FILE_RULES)) {
    if (rule.required && !finalFiles.some((f) => f.kind === kind)) throw new HttpError(400, `${rule.label} is required.`);
  }

  let row;
  if (mode === 'new') {
    for (let attempt = 0; attempt < 3 && !row; attempt++) {
      try {
        row = await dbInsert('buildathon_submissions', { ...form, reference_id: newReferenceId(), files: finalFiles });
      } catch (err) {
        if (err.code !== '23505') throw err;
        if (await findByTeam(form.team_id)) {
          await removeObjects(uploaded.map((f) => f.path)).catch(() => {});
          throw new HttpError(409, `Team ID ${form.team_id} has already submitted.`, { duplicate: true });
        }
        // otherwise a reference-ID collision: try again with a new one
      }
    }
    if (!row) throw new Error('Could not create a reference ID. Please try again.');
  } else {
    const patch = { ...form, files: finalFiles, update_count: (existing.update_count || 0) + 1 };
    delete patch.team_id; // Team ID cannot change
    const rows = await dbUpdate('buildathon_submissions', `id=${eq(existing.id)}`, patch);
    row = rows && rows[0];
  }

  if (session) await dbUpdate('buildathon_upload_sessions', `id=${eq(session.id)}`, { used: true }).catch(() => {});
  if (dropped.length) await removeObjects(dropped.map((f) => f.path)).catch(() => {});

  return send(res, 200, {
    success: true,
    mode,
    referenceId: row.reference_id,
    teamId: row.team_id,
    teamName: row.team_name,
    projectTitle: row.project_title,
    submittedAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

/* ------------------------------- handler ------------------------------ */

export default async function handler(req, res) {
  const action = query(req, 'action');
  try {
    if (req.method === 'GET' && action === 'config') return await config(res);
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (action === 'lookup') return await lookup(body, res);
    if (action === 'start') return await start(body, res);
    if (action === 'finalize') return await finalize(body, res);
    return send(res, 404, { error: 'Unknown action' });
  } catch (err) {
    if (err instanceof ValidationError) return send(res, 400, { error: err.message, fields: err.fields });
    if (err instanceof HttpError) return send(res, err.status, { error: err.message, ...err.extra });
    if (err instanceof ConfigError) {
      console.error('[buildathon] config:', err.message);
      return send(res, 503, { error: 'The submission portal is not configured yet. Please contact SVC.' });
    }
    console.error('[buildathon]', action, err);
    return send(res, 500, { error: 'Something went wrong on our side. Please try again in a minute.' });
  }
}
