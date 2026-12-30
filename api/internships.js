/**
 * SVC internships — application API (Vercel serverless function).
 *
 *   GET   → { open }
 *   POST  { form, resume: { name, data(base64) }, website(honeypot) } → { success, applicationId, emailSent }
 *
 * Saves to the "Internship Applications" tab and a private Drive folder through
 * google-apps-script/internships.gs, using the same Apps Script web app as the Buildathon.
 * Env: BUILDATHON_SCRIPT_URL, BUILDATHON_SCRIPT_TOKEN (server-side only).
 */
import { TYPES } from './_lib/buildathon/config.js';
import { ConfigError, HttpError, callScript, send } from './_lib/buildathon/http.js';
import { ValidationError, extOf, sanitizeFilename } from './_lib/buildathon/validate.js';

export const config = { maxDuration: 60 };

const MAX_RESUME = 3 * 1024 * 1024; // base64 of this still fits Vercel's 4.5 MB request limit
const RESUME_EXTS = ['pdf', 'docx'];
const SKILLS = ['Just starting out', 'Flutter', 'React Native', 'Android (Kotlin / Java)', 'iOS (Swift)', 'Other'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const str = (v, max) => (v === undefined || v === null ? '' : String(v)).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

function cleanUrl(v) {
  if (!v) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}

function validate(form) {
  const f = form && typeof form === 'object' ? form : {};
  const errors = {};
  const row = {
    name: str(f.name, 120),
    email: str(f.email, 160).toLowerCase(),
    phone: str(f.phone, 20),
    city: str(f.city, 80),
    college: str(f.college, 160),
    course: str(f.course, 120),
    grad_year: str(f.gradYear, 4),
    skills: str(f.skills, 60),
    portfolio: cleanUrl(str(f.portfolio, 300)),
  };
  const digits = row.phone.replace(/\D/g, '');
  const year = Number(row.grad_year);
  const thisYear = new Date().getFullYear();
  if (!row.name) errors.name = 'Enter your full name.';
  if (!EMAIL_RE.test(row.email)) errors.email = 'Enter a valid email address.';
  if (!/^\+?[\d\s()-]+$/.test(row.phone) || digits.length < 10 || digits.length > 15) errors.phone = 'Enter a valid phone number (10–15 digits).';
  if (!row.city) errors.city = 'Enter your city.';
  if (!row.college) errors.college = 'Enter your college name.';
  if (!row.course) errors.course = 'Enter your course.';
  if (!/^\d{4}$/.test(row.grad_year) || year < thisYear - 15 || year > thisYear + 8) errors.gradYear = 'Enter a year, for example 2027.';
  if (!SKILLS.includes(row.skills)) errors.skills = 'Choose an option.';
  if (row.portfolio === null) errors.portfolio = 'Enter a full link, for example https://github.com/yourname';
  if (f.agree !== true) errors.agree = 'Please confirm to continue.';
  return { row, errors };
}

function validateResume(resume) {
  const r = resume && typeof resume === 'object' ? resume : {};
  const ext = extOf(r.name);
  const data = typeof r.data === 'string' ? r.data : '';
  if (!data) return { error: 'Upload your resume.' };
  if (!RESUME_EXTS.includes(ext)) return { error: 'Choose a PDF or Word (DOCX) file.' };
  if (data.length > Math.ceil(MAX_RESUME / 3) * 4) return { error: 'Your resume must be 3 MB or smaller.' };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { error: 'This file could not be read. Please choose it again.' };
  const head = Buffer.from(data.slice(0, 16), 'base64');
  const ok = ext === 'pdf' ? head.subarray(0, 4).toString('latin1') === '%PDF' : head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
  if (!ok) return { error: `This is not a valid ${ext === 'pdf' ? 'PDF' : 'Word (DOCX)'} file.` };
  return { file: { ext, mime: TYPES[ext].mime, data, name: r.name } };
}

async function apply(body) {
  const { row, errors } = validate(body.form);
  const { file, error } = validateResume(body.resume);
  if (error) errors.resume = error;
  if (Object.keys(errors).length) throw new ValidationError('Please fix the highlighted fields.', errors);
  const who = sanitizeFilename(row.name).replace(/\.[^.]*$/, '').slice(0, 40);
  const r = await callScript('internApply', {
    row,
    resume: { safeName: `${who}__${sanitizeFilename(file.name)}`, ext: file.ext, mime: file.mime, data: file.data },
  });
  return { success: true, applicationId: r.applicationId, emailSent: r.emailSent === true };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') return send(res, 200, { open: (await callScript('internConfig')).open });
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.website) return send(res, 400, { error: 'Your application could not be sent.' }); // honeypot
    return send(res, 200, await apply(body));
  } catch (err) {
    if (err instanceof ValidationError) return send(res, 400, { error: err.message, fields: err.fields });
    // "Unknown action" means internships.gs has not been added to (or deployed with) the Apps Script yet.
    if (err instanceof ConfigError || (err instanceof HttpError && err.message === 'Unknown action.')) {
      console.error('[internships] config:', err.message);
      return send(res, 503, { error: 'Applications are not available yet. Please email your resume to contact@svctechai.com.' });
    }
    if (err instanceof HttpError && err.status < 500) {
      return send(res, err.status, { error: err.message, fields: err.fields, duplicate: err.duplicate });
    }
    console.error('[internships]', err);
    return send(res, 502, { error: 'Something went wrong and your application may not have been saved. Please try again.' });
  }
}
