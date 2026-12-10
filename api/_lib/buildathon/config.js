/**
 * SVC Buildathon 2026 — shared configuration (server side).
 * Files under api/_lib are helpers, not Vercel functions (underscore prefix).
 */

export const BUCKET = 'buildathon-submissions';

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
 * by extension, so Windows' odd ZIP types don't matter); `magic` is checked
 * against the first bytes of the stored file.
 */
export const TYPES = {
  pdf:  { mime: 'application/pdf', magic: 'pdf' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: 'zip' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', magic: 'zip' },
  zip:  { mime: 'application/zip', magic: 'zip' },
  png:  { mime: 'image/png', magic: 'png' },
  jpg:  { mime: 'image/jpeg', magic: 'jpg' },
  jpeg: { mime: 'image/jpeg', magic: 'jpg' },
};

export const FILE_RULES = {
  documentation: { label: 'Project Documentation', exts: ['pdf', 'docx'], maxBytes: 10 * MB, maxFiles: 1, required: true },
  project_zip:   { label: 'Complete Project Folder (ZIP)', exts: ['zip'], maxBytes: 50 * MB, maxFiles: 1, required: true },
  screenshots:   { label: 'Application Screenshots', exts: ['png', 'jpg', 'jpeg'], maxBytes: 5 * MB, maxFiles: 8, required: false },
  architecture:  { label: 'Architecture Diagram', exts: ['png', 'jpg', 'jpeg', 'pdf'], maxBytes: 10 * MB, maxFiles: 1, required: false },
  supporting:    { label: 'Additional Supporting Documents', exts: ['pdf', 'docx', 'pptx', 'png', 'jpg', 'jpeg'], maxBytes: 10 * MB, maxFiles: 5, required: false },
};

export const STATUSES = ['submitted', 'under_review', 'shortlisted', 'rejected'];

/** How long a signed upload session stays valid. */
export const UPLOAD_SESSION_MINUTES = 120;

/** Admin session length. */
export const ADMIN_SESSION_HOURS = 8;

/** Public view of the rules, sent to the browser. */
export function publicFileRules() {
  const out = {};
  for (const [kind, r] of Object.entries(FILE_RULES)) {
    out[kind] = { label: r.label, exts: r.exts, maxBytes: r.maxBytes, maxFiles: r.maxFiles, required: r.required };
  }
  return out;
}
