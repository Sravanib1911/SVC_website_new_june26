/**
 * SVC internships — applications → "Internship Applications" tab + resumes in Google Drive.
 *
 * Add this as a NEW script file in the same Apps Script project as the Buildathon
 * (Files ＋ → Script → name it "internships"). Keep it BELOW the main Code file in the list.
 * Then: Deploy → Manage deployments → ✏️ → Version: New version → Deploy.
 *
 * There is nothing else to run: the tab, the Drive folder "SVC Internship Resumes" and the
 * "Accept internship applications" tick box in Settings are created by the first visit or application.
 * It uses the same web app URL and token, so Vercel needs no change.
 */

var INTERN_SHEET = 'Internship Applications';
var INTERN_FOLDER_NAME = 'SVC Internship Resumes';
var INTERN_SETTING = 'Accept internship applications';
var INTERN_HEADERS = [
  'Applied At', 'Application ID', 'Name', 'Email', 'Phone', 'City', 'College', 'Course', 'Graduation Year',
  'App Skills', 'GitHub / Portfolio', 'Resume', 'Status', 'Fee Paid', 'Notes'
];
var INTERN_STATUSES = ['New', 'Shortlisted', 'Selected', 'Not selected', 'Joined', 'Completed'];

if (typeof ACTIONS === 'object' && ACTIONS) {
  ACTIONS.internConfig = internConfigAction;
  ACTIONS.internApply = internApplyAction;
}

function internConfigAction() {
  return { open: internOpen() };
}

/** Reads the tick box in the Settings tab; adds it (ticked) the first time. */
function internOpen() {
  var st = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET);
  if (!st) return true;
  var row = internSettingRow(st);
  if (!row) {
    return internLocked(function () {
      if (!internSettingRow(st)) {
        var r = st.getLastRow() + 2;
        st.getRange(r, 1, 1, 3).setValues([[INTERN_SETTING, true, 'Untick to stop taking internship applications.']]);
        st.getRange(r, 2).insertCheckboxes();
        SpreadsheetApp.flush();
      }
      return true;
    });
  }
  return String(st.getRange(row, 2).getValue()).toUpperCase() !== 'FALSE';
}

function internSettingRow(st) {
  var last = st.getLastRow();
  if (!last) return 0;
  var v = st.getRange(1, 1, last, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]).trim() === INTERN_SETTING) return i + 1;
  return 0;
}

function internLocked(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw fail(503, 'We are receiving many applications right now. Please try again in a minute.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function internSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(INTERN_SHEET);
  if (sh) return sh;
  sh = ensureTab(ss, INTERN_SHEET, INTERN_HEADERS);
  var rows = sh.getMaxRows() - 1;
  sh.getRange(2, INTERN_HEADERS.indexOf('Phone') + 1, rows, 1).setNumberFormat('@');
  sh.getRange(2, INTERN_HEADERS.indexOf('Status') + 1, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(INTERN_STATUSES, true).setAllowInvalid(false).build());
  sh.getRange(2, INTERN_HEADERS.indexOf('Fee Paid') + 1, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['No', 'Yes'], true).setAllowInvalid(false).build());
  return sh;
}

function internFolder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('INTERN_FOLDER_ID');
  if (id) {
    try {
      var f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (e) { /* deleted: make a new one */ }
  }
  var folder = DriveApp.createFolder(INTERN_FOLDER_NAME);
  props.setProperty('INTERN_FOLDER_ID', folder.getId());
  return folder;
}

function internApplied(sh, email) {
  var last = sh.getLastRow();
  if (last < 2) return false;
  return sh.getRange(2, INTERN_HEADERS.indexOf('Email') + 1, last - 1, 1).getValues()
    .some(function (r) { return String(r[0]).trim().toLowerCase() === email; });
}

/** req: { row (validated by the website), resume: { safeName, ext, mime, data (base64) } } */
function internApplyAction(req) {
  if (!internOpen()) throw fail(403, 'Internship applications are closed right now.');
  var row = req.row || {};
  var resume = req.resume || {};
  var email = String(row.email || '').trim().toLowerCase();
  if (!email) throw fail(400, 'Email is required.');
  var bytes = Utilities.base64Decode(String(resume.data || ''));
  if (['pdf', 'docx'].indexOf(resume.ext) === -1 || !magicOk(bytes, resume.ext)) {
    throw fail(400, 'Your resume must be a PDF or Word (DOCX) file.', { fields: { resume: 'Choose a PDF or Word (DOCX) file.' } });
  }

  return internLocked(function () {
    var sh = internSheet();
    if (internApplied(sh, email)) throw fail(409, 'You have already applied with ' + email + '.', { duplicate: true });
    var now = new Date();
    var id = 'INT-' + newId().slice(0, 8).toUpperCase();
    var file = internFolder().createFile(Utilities.newBlob(bytes, resume.mime, id + '__' + resume.safeName));
    var values = [
      now, id, safe(row.name), safe(email), safe(row.phone), safe(row.city), safe(row.college), safe(row.course),
      safe(row.grad_year), safe(row.skills), safe(row.portfolio), file.getUrl(), 'New', 'No', ''
    ];
    try {
      sh.getRange(sh.getLastRow() + 1, 1, 1, values.length).setValues([values]);
      SpreadsheetApp.flush();
    } catch (e) {
      file.setTrashed(true); // never keep a resume that has no row in the Sheet
      throw e;
    }
    return { applicationId: id };
  });
}
