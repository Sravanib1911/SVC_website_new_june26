/**
 * SVC Tech AI — Contact form + Hackathon registration → Google Sheets (multi-tab)
 *
 * One spreadsheet, five tabs: Contact | Apps | Services | Education | Hackathon
 * Submissions are routed by the "source" field from the website.
 * Hackathon registrations (source = "hackathon") use their own columns.
 *
 * Setup:
 * 1. Create a Google Sheet in Google Drive.
 * 2. (Optional) Rename tabs to Contact, Apps, Services, Education — or let this script create them.
 * 3. Extensions → Apps Script → paste this file → Save.
 * 4. Deploy → New deployment → Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web app URL into Vercel env var GOOGLE_SCRIPT_URL.
 */

var SHEET_MAP = {
  apps: 'Apps',
  services: 'Services',
  education: 'Education',
  contact: 'Contact',
};

var HEADERS = [
  'Timestamp',
  'Source',
  'Full Name',
  'Work Email',
  'Company',
  'Phone',
  'Areas of Interest',
  'Project Brief',
  'Budget Range',
  'Timeline',
];

var HACKATHON_SHEET = 'Hackathon';

var HACKATHON_HEADERS = [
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

function joinList_(v) {
  return Array.isArray(v) ? v.join(', ') : (v || '');
}

function getOrCreateSheet_(source) {
  var key = String(source || 'contact').toLowerCase();
  var sheetName = SHEET_MAP[key] || SHEET_MAP.contact;
  return getOrCreateNamedSheet_(sheetName, HEADERS);
}

function getOrCreateNamedSheet_(sheetName, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ success: false, error: 'Missing request body' });
    }

    var data = JSON.parse(e.postData.contents);
    var source = String(data.source || 'contact').toLowerCase();

    if (source === 'hackathon') {
      var hSheet = getOrCreateNamedSheet_(HACKATHON_SHEET, HACKATHON_HEADERS);
      hSheet.appendRow([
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
      return jsonResponse_({ success: true, sheet: hSheet.getName() });
    }

    var sheet = getOrCreateSheet_(source);

    sheet.appendRow([
      new Date(),
      source,
      data.fullName || '',
      data.email || '',
      data.company || '',
      data.phone || '',
      Array.isArray(data.interests) ? data.interests.join(', ') : (data.interests || ''),
      data.brief || '',
      data.budget || '',
      data.timeline || '',
    ]);

    return jsonResponse_({ success: true, sheet: sheet.getName() });
  } catch (err) {
    return jsonResponse_({ success: false, error: String(err.message || err) });
  }
}

function doGet() {
  return jsonResponse_({
    success: true,
    message: 'SVC contact form endpoint is active.',
    sheets: Object.keys(SHEET_MAP).map(function (k) { return SHEET_MAP[k]; }).concat([HACKATHON_SHEET]),
  });
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
