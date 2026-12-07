/**
 * Vercel serverless function — forwards AIML Hackathon registrations to Google Sheets.
 *
 * Uses HACKATHON_SCRIPT_URL: the web app URL of google-apps-script/hackathon-form.gs,
 * deployed from its own "Hackathon Registrations" Google Sheet.
 * Falls back to GOOGLE_SCRIPT_URL (the contact form's sheet, "Hackathon" tab) if unset.
 */
const REQUIRED = {
  fullName: 'Full name',
  email: 'Email address',
  phone: 'WhatsApp / contact number',
  city: 'City',
  role: 'What best describes you',
};

const MAX_LEN = 2000;

function clean(value) {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean).slice(0, 20);
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, MAX_LEN);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body || {};

  // Honeypot: bots fill hidden fields — pretend success, store nothing
  if (body.website) return res.status(200).json({ success: true });

  const scriptUrl = process.env.HACKATHON_SCRIPT_URL || process.env.GOOGLE_SCRIPT_URL;
  if (!scriptUrl) {
    return res.status(500).json({
      error: 'Registration is not configured yet. Please set HACKATHON_SCRIPT_URL in Vercel.',
    });
  }

  const missing = Object.keys(REQUIRED).filter((k) => !clean(body[k]));
  if (missing.length) {
    return res.status(400).json({ error: `Please fill in: ${missing.map((k) => REQUIRED[k]).join(', ')}.` });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(body.email))) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (clean(body.agreeTerms) !== 'Yes') {
    return res.status(400).json({ error: 'Please agree to participate in the hackathon to register.' });
  }

  const payload = {
    source: 'hackathon',
    fullName: clean(body.fullName),
    email: clean(body.email),
    phone: clean(body.phone),
    city: clean(body.city),
    role: clean(body.role),
    college: clean(body.college),
    qualification: clean(body.qualification),
    year: clean(body.year),
    company: clean(body.company),
    designation: clean(body.designation),
    technologies: clean(body.technologies || []),
    experience: clean(body.experience),
    aiProjects: clean(body.aiProjects),
    github: clean(body.github),
    linkedin: clean(body.linkedin),
    participation: clean(body.participation),
    teamName: clean(body.teamName),
    teamMembers: clean(body.teamMembers),
    buildInterest: clean(body.buildInterest),
    heardFrom: clean(body.heardFrom),
    programs: clean(body.programs || []),
    agreeTerms: 'Yes',
    marketingConsent: clean(body.marketingConsent) === 'Yes' ? 'Yes' : 'No',
  };

  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const text = await response.text();
    let result = { success: response.ok };
    try {
      result = JSON.parse(text);
    } catch {
      // Apps Script may return plain text on success
    }

    if (!response.ok || result.success === false) {
      return res.status(500).json({
        error: result.error || 'Could not save your registration. Please try again.',
      });
    }

    return res.status(200).json({ success: true });
  } catch {
    return res.status(500).json({
      error: 'Could not reach the registration service. Please email contact@svctechai.com instead.',
    });
  }
}
