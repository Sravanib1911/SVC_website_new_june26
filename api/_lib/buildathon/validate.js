/**
 * Server-side validation for Buildathon submissions.
 */
import { FILE_RULES, MAX_MEMBERS, PROBLEM_STATEMENTS } from './config.js';

export class ValidationError extends Error {
  constructor(message, fields) {
    super(message);
    this.fields = fields || {};
  }
}

const str = (v, max = 500) => (v === undefined || v === null ? '' : String(v)).replace(/\u0000/g, '').trim().slice(0, max);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function phoneOk(v) {
  const digits = v.replace(/\D/g, '');
  return /^\+?[\d\s()-]+$/.test(v) && digits.length >= 10 && digits.length <= 15;
}

/** Canonical https://github.com/owner/repo, or '' if the link is not a repository. */
export function normalizeGithub(v) {
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    if (!/^(www\.)?github\.com$/i.test(u.hostname)) return '';
    const [owner, repo] = u.pathname.split('/').filter(Boolean);
    if (!owner || !repo) return '';
    const name = repo.replace(/\.git$/i, '');
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) return '';
    return `https://github.com/${owner}/${name}`;
  } catch {
    return '';
  }
}

/** Validate and clean the text part of a submission. Throws ValidationError. */
export function validateForm(input) {
  const f = input || {};
  const errors = {};
  const out = {
    leader_name: str(f.leaderName, 120),
    leader_email: str(f.leaderEmail, 160).toLowerCase(),
    leader_phone: str(f.leaderPhone, 20),
    city: str(f.city, 80),
    state: str(f.state, 80),
    members: [],
    problem_statement: str(f.problemStatement, 10).toUpperCase(),
    project_title: str(f.projectTitle, 160),
    github_url: normalizeGithub(str(f.githubUrl, 300)),
  };

  if (!out.leader_name) errors.leaderName = 'Your name is required.';
  if (!EMAIL_RE.test(out.leader_email)) errors.leaderEmail = 'Enter a valid email address.';
  if (!phoneOk(out.leader_phone)) errors.leaderPhone = 'Enter a valid phone number (10–15 digits).';
  if (!out.city) errors.city = 'City is required.';
  if (!out.state) errors.state = 'State is required.';

  const raw = Array.isArray(f.members) ? f.members : [];
  if (raw.length > MAX_MEMBERS) errors.members = `You can add up to ${MAX_MEMBERS} team members.`;
  const seen = new Set([out.leader_email]);
  raw.slice(0, MAX_MEMBERS).forEach((m, i) => {
    const mem = { name: str(m && m.name, 120), email: str(m && m.email, 160).toLowerCase(), phone: str(m && m.phone, 20) };
    if (!mem.name) errors[`members.${i}.name`] = 'Name is required.';
    if (!EMAIL_RE.test(mem.email)) errors[`members.${i}.email`] = 'Enter a valid email.';
    else if (seen.has(mem.email)) errors[`members.${i}.email`] = 'Each person needs their own email.';
    if (!phoneOk(mem.phone)) errors[`members.${i}.phone`] = 'Enter a valid phone number.';
    seen.add(mem.email);
    out.members.push(mem);
  });

  if (!PROBLEM_STATEMENTS.some((p) => p.id === out.problem_statement)) errors.problemStatement = 'Select a problem statement.';
  if (!out.project_title) errors.projectTitle = 'Project title is required.';
  if (!out.github_url) errors.githubUrl = 'Enter your GitHub repository link, e.g. https://github.com/your-team/your-project';

  if (Object.keys(errors).length) throw new ValidationError('Please fix the highlighted fields.', errors);
  return out;
}

/** Ask GitHub whether the repository exists and is public. Unclear answers (rate limit, outage) are let through. */
const ghCache = new Map();
function githubError() {
  return new ValidationError('We could not open your GitHub repository.', {
    githubUrl: "We can't open this repository. Check the link and make sure the repository is public.",
  });
}
export async function checkGithubPublic(url) {
  if (process.env.BUILDATHON_SKIP_GITHUB_CHECK === '1') return;
  const hit = ghCache.get(url);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) {
    if (!hit.ok) throw githubError();
    return;
  }
  let ok;
  try {
    const res = await fetch(url.replace('https://github.com/', 'https://api.github.com/repos/'), {
      headers: { 'User-Agent': 'svc-buildathon-portal', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) ok = false;
    else if (res.ok) ok = (await res.json()).private !== true;
    else return; // 403 / 429 / 5xx: don't block the team
  } catch {
    return;
  }
  ghCache.set(url, { ok, at: Date.now() });
  if (!ok) throw githubError();
}

export function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

/** Safe storage filename: keeps letters, digits, dot, dash, underscore; preserves extension. */
export function sanitizeFilename(name) {
  const ext = extOf(name);
  let base = String(name || 'file').replace(/\.[^.]*$/, '');
  base = base.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/[-.]{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return `${base || 'file'}${ext ? '.' + ext : ''}`;
}

/**
 * Validate the list of files the browser wants to upload.
 * `mode` = 'new' requires all mandatory kinds; 'update' allows any subset.
 */
export function validateFileList(files, mode) {
  if (!Array.isArray(files)) throw new ValidationError('Invalid file list.');
  const counts = {};
  for (const f of files) {
    const rule = FILE_RULES[f && f.kind];
    if (!rule) throw new ValidationError('Unknown file category.');
    const ext = extOf(f.name);
    if (!rule.exts.includes(ext)) {
      throw new ValidationError(`${rule.label}: "${str(f.name, 80)}" is not an accepted type (${rule.exts.join(', ').toUpperCase()}).`);
    }
    const size = Number(f.size);
    if (!Number.isFinite(size) || size <= 0) throw new ValidationError(`${rule.label}: "${str(f.name, 80)}" is empty.`);
    if (size > rule.maxBytes) {
      throw new ValidationError(`${rule.label}: "${str(f.name, 80)}" is larger than ${Math.round(rule.maxBytes / 1048576)} MB.`);
    }
    counts[f.kind] = (counts[f.kind] || 0) + 1;
    if (counts[f.kind] > rule.maxFiles) throw new ValidationError(`${rule.label}: at most ${rule.maxFiles} file(s).`);
  }
  if (mode === 'new') {
    for (const [kind, rule] of Object.entries(FILE_RULES)) {
      if (rule.required && !counts[kind]) throw new ValidationError(`${rule.label} is required.`);
    }
  }
  return counts;
}

export function normalizeReferenceId(v) {
  return str(v, 30).toUpperCase().replace(/\s+/g, '');
}
