/**
 * SVC Tech AI — AIML Hackathon registration → its own Google Sheet
 *
 * Every registration from hackathon.html becomes one row in the
 * "Registrations" tab (created automatically, with headers, on first use).
 *
 * Setup:
 * 1. Create a new Google Sheet in Google Drive, e.g. "SVC AIML Hackathon Registrations".
 * 2. Extensions → Apps Script → delete the default code → paste this file → Save.
 * 3. Deploy → New deployment → Select type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    → Deploy → authorise → copy the Web app URL (ends in /exec).
 * 4. In Vercel: Project → Settings → Environment Variables → add
 *    HACKATHON_SCRIPT_URL = <the Web app URL>, then redeploy the site.
 *
 * After editing this script later: Deploy → Manage deployments → ✏️ Edit →
 * Version: New version → Deploy (keeps the same URL).
 */

var SHEET_NAME = 'Registrations';

var HEADERS = [
  'Timestamp',
  'Full Name',
  'Email Address',
  'WhatsApp / Contact Number',
  'City',
  'What best describes you?',
  'College / University',
  'Course / Degree / Highest Qualification',
  'Year of Study / Graduation Year',
  'Company Name',
  'Designation / Job Role',
  'Technologies Known',
  'Experience Level',
  'Worked on AI/ML Projects?',
  'GitHub Profile',
  'LinkedIn Profile',
  'Participation',
  'Team Name',
  'Team Members',
  'Interested in Building',
  'Heard About Us Via',
  'Interested in SVC Programs',
  'Agreed to Participate',
  'Marketing Consent',
];

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function joinList_(v) {
  return Array.isArray(v) ? v.join(', ') : (v || '');
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ success: false, error: 'Missing request body' });
    }
    var data = JSON.parse(e.postData.contents);

    lock.waitLock(10000);
    var sheet = getSheet_();
    sheet.appendRow([
      new Date(),
      data.fullName || '',
      data.email || '',
      data.phone ? "'" + data.phone : '', // keep leading + / 0 as text
      data.city || '',
      data.role || '',
      data.college || '',
      data.qualification || '',
      data.year || '',
      data.company || '',
      data.designation || '',
      joinList_(data.technologies),
      data.experience || '',
      data.aiProjects || '',
      data.github || '',
      data.linkedin || '',
      data.participation || '',
      data.teamName || '',
      data.teamMembers || '',
      data.buildInterest || '',
      data.heardFrom || '',
      joinList_(data.programs),
      data.agreeTerms || '',
      data.marketingConsent || '',
    ]);

    return jsonResponse_({ success: true, sheet: sheet.getName() });
  } catch (err) {
    return jsonResponse_({ success: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function doGet() {
  return jsonResponse_({ success: true, message: 'SVC hackathon registration endpoint is active.' });
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
