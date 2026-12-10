/**
 * Server-side validation for Buildathon submissions.
 */
import crypto from 'node:crypto';
import { FILE_RULES, PROBLEM_STATEMENTS, TYPES } from './config.js';

export class ValidationError extends Error {
  constructor(message, fields) {
    super(message);
    this.fields = fields || {};
  }
}

const str = (v, max = 500) => (v === undefined || v === null ? '' : String(v)).replace(/\u0000/g, '').trim().slice(0, max);

export function normalizeTeamId(v) {
  return str(v, 40).toUpperCase().replace(/\s+/g, '');
}

const TEAM_ID_RE = /^[A-Z0-9][A-Z0-9_-]{1,29}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isHttpUrl(v) {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname && u.hostname.includes('.');
  } catch {
    return false;
  }
}

function isGithubUrl(v) {
  try {
    const u = new URL(v);
    return /^(www\.)?github\.com$/i.test(u.hostname) && u.pathname.split('/').filter(Boolean).length >= 2;
  } catch {
    return false;
  }
}

/** Validate and clean the text part of a submission. Throws ValidationError. */
export function validateForm(input) {
  const f = input || {};
  const errors = {};
  const out = {
    team_id: normalizeTeamId(f.teamId),
    team_name: str(f.teamName, 120),
    leader_name: str(f.leaderName, 120),
    leader_email: str(f.leaderEmail, 160).toLowerCase(),
    leader_phone: str(f.leaderPhone, 20),
    organization: str(f.organization, 160),
    member_count: f.memberCount === '' || f.memberCount === undefined || f.memberCount === null ? null : Number(f.memberCount),
    members: str(f.members, 2000),
    problem_statement: str(f.problemStatement, 10).toUpperCase(),
    focus_area: str(f.focusArea, 120),
    project_title: str(f.projectTitle, 160),
    description: str(f.description, 5000),
    technologies: str(f.technologies, 1000),
    ai_models: str(f.aiModels, 1000),
    github_url: str(f.githubUrl, 300),
    live_url: str(f.liveUrl, 300),
    demo_video_url: str(f.demoVideoUrl, 300),
  };

  if (!TEAM_ID_RE.test(out.team_id)) errors.teamId = 'Enter your Team ID (letters, numbers, - or _).';
  if (!out.team_name) errors.teamName = 'Team name is required.';
  if (!out.leader_name) errors.leaderName = 'Team leader name is required.';
  if (!EMAIL_RE.test(out.leader_email)) errors.leaderEmail = 'Enter a valid email address.';
  const digits = out.leader_phone.replace(/\D/g, '');
  if (!/^\+?[\d\s()-]+$/.test(out.leader_phone) || digits.length < 10 || digits.length > 15) {
    errors.leaderPhone = 'Enter a valid phone number (10–15 digits).';
  }
  if (out.member_count !== null && (!Number.isInteger(out.member_count) || out.member_count < 1 || out.member_count > 10)) {
    errors.memberCount = 'Number of team members must be between 1 and 10.';
  }
  const ps = PROBLEM_STATEMENTS.find((p) => p.id === out.problem_statement);
  if (!ps) errors.problemStatement = 'Select a problem statement.';
  if (out.focus_area && ps && !ps.areas.includes(out.focus_area)) errors.focusArea = 'Choose a focus area from the list.';
  if (!out.project_title) errors.projectTitle = 'Project title is required.';
  if (out.description.length < 30) errors.description = 'Describe your project in at least 30 characters.';
  if (!isGithubUrl(out.github_url)) errors.githubUrl = 'Enter a GitHub repository URL, e.g. https://github.com/team/project';
  if (out.live_url && !isHttpUrl(out.live_url)) errors.liveUrl = 'Enter a valid URL starting with https://';
  if (out.demo_video_url && !isHttpUrl(out.demo_video_url)) errors.demoVideoUrl = 'Enter a valid URL starting with https://';

  if (Object.keys(errors).length) throw new ValidationError('Please fix the highlighted fields.', errors);
  return out;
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
export function validateFileList(files, mode, keptKinds = []) {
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
      if (rule.required && !counts[kind] && !keptKinds.includes(kind)) {
        throw new ValidationError(`${rule.label} is required.`);
      }
    }
  }
  return counts;
}

/** Compare the stored file's first bytes with what its extension claims. */
export function magicMatches(buf, ext) {
  const t = TYPES[ext];
  if (!t || !buf || buf.length < 4) return false;
  const b = buf;
  switch (t.magic) {
    case 'pdf': return b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;               // %PDF
    case 'zip': return b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05) && (b[3] === 0x04 || b[3] === 0x06); // PK..
    case 'png': return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
    case 'jpg': return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    default: return false;
  }
}

/** Unguessable reference ID, e.g. BA26-7KQ3-M9XD (40 bits of randomness). */
export function newReferenceId() {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/1/I/L/O
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[bytes[i] % alphabet.length];
  return `BA26-${s.slice(0, 4)}-${s.slice(4)}`;
}

export function normalizeReferenceId(v) {
  return str(v, 30).toUpperCase().replace(/\s+/g, '');
}
