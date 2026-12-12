/**
 * SVC Buildathon 2026 — shared configuration (server side).
 * Files under api/_lib are helpers, not Vercel functions (underscore prefix).
 */

export const PROBLEM_STATEMENTS = [
  {
    id: 'PS01',
    title: 'AI-Powered Education & Career Intelligence Platform',
    areas: [
      'AI Admission Assistant',
      'Smart Student Management',
      'Student Performance Prediction',
      'AI Resume Analyzer',
      'Career Recommendation Engine',
      'Personalized Learning Path Generator',
      'AI Interview Preparation Assistant',
    ],
  },
  {
    id: 'PS02',
    title: 'AI-Powered Business Growth & Marketing Automation Platform',
    areas: [
      'Intelligent Lead Management',
      'AI Lead Scoring',
      'Automated Follow-up Assistant',
      'AI Content Marketing Assistant',
      'Social Media Content Planner',
      'AI Marketing Campaign Generator',
      'Business Analytics Dashboard',
    ],
  },
];

const MB = 1024 * 1024;

/**
 * Accepted file types. `mime` is what the browser is told to send (normalised
 * by extension, so odd browser-reported types don't matter); `magic` is checked
 * against the first bytes of the file (in the Apps Script, on the first chunk).
 */
export const TYPES = {
  pdf:  { mime: 'application/pdf', magic: 'pdf' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: 'zip' },
  png:  { mime: 'image/png', magic: 'png' },
  jpg:  { mime: 'image/jpeg', magic: 'jpg' },
  jpeg: { mime: 'image/jpeg', magic: 'jpg' },
};

export const FILE_RULES = {
  documentation: { label: 'Project Documentation', exts: ['pdf', 'docx'], maxBytes: 10 * MB, maxFiles: 1, required: true },
  screenshots:   { label: 'Project Screenshots', exts: ['png', 'jpg', 'jpeg'], maxBytes: 5 * MB, maxFiles: 8, required: true },
};

/** Team members besides the leader (each gets a certificate, so name + email + phone are required). */
export const MAX_MEMBERS = 5;

/** Upload chunk size (must be a multiple of 256 KB for Google Drive; base64 keeps it under Vercel's 4.5 MB body limit). */
export const CHUNK_SIZE = 10 * 256 * 1024;

/** Public view of the rules, sent to the browser. */
export function publicFileRules() {
  const out = {};
  for (const [kind, r] of Object.entries(FILE_RULES)) {
    out[kind] = { label: r.label, exts: r.exts, maxBytes: r.maxBytes, maxFiles: r.maxFiles, required: r.required };
  }
  return out;
}
