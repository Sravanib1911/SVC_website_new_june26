/**
 * Small HTTP helpers shared by the Buildathon function.
 */
export function send(res, status, data) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(status).json(data);
}

export function query(req, name) {
  if (req.query && req.query[name] !== undefined) return String(req.query[name]);
  try {
    return new URL(req.url, 'http://local').searchParams.get(name) || '';
  } catch {
    return '';
  }
}

export class ConfigError extends Error {}
export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    Object.assign(this, extra || {});
  }
}

/**
 * Call the Buildathon Apps Script web app (google-apps-script/buildathon.gs).
 * The URL and token live only in Vercel env vars.
 */
export async function callScript(action, payload = {}) {
  const url = process.env.BUILDATHON_SCRIPT_URL;
  const token = process.env.BUILDATHON_SCRIPT_TOKEN;
  if (!url || !token) throw new ConfigError('BUILDATHON_SCRIPT_URL / BUILDATHON_SCRIPT_TOKEN are not set.');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action, token }),
      redirect: 'follow',
    });
  } catch {
    throw new HttpError(502, 'Could not reach the submission service. Please try again.');
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(502, 'The submission service is not responding correctly. Please try again in a minute.');
  }
  if (!data.ok) {
    if (data.status === 401) throw new ConfigError('Apps Script rejected the token (check BUILDATHON_SCRIPT_TOKEN).');
    throw new HttpError(data.status || 500, data.error || 'Something went wrong.', { fields: data.fields, duplicate: data.duplicate });
  }
  return data;
}
