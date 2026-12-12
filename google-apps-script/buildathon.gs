/**
 * SVC Buildathon 2026 — project submissions → Google Sheet + Google Drive.
 *
 * Paste this whole file into Extensions → Apps Script of the
 * "SVC Buildathon 2026 Submissions" Google Sheet. Then:
 *   1. Services (+) → add "Drive API" (lets the script upload files in pieces).
 *   2. Run  setup  once and allow access. It creates the tabs and the Drive folder,
 *      tests an upload, and prints the SECRET TOKEN in the execution log.
 *   3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 *      (After editing this file later: Deploy → Manage deployments → Edit → New version.)
 *   4. In Vercel set BUILDATHON_SCRIPT_URL (the /exec URL) and
 *      BUILDATHON_SCRIPT_TOKEN (the token), then redeploy.
 *
 * Tabs:
 *   Submissions  — one row per team (Status dropdown + Notes for judges)
 *   Participants — one row per person (leader + every member) for certificates and leads
 *   Settings     — accept submissions, deadline, allow updates
 */

var SHEET_NAME = 'Submissions';
var PEOPLE_SHEET = 'Participants';
var SETTINGS_SHEET = 'Settings';
var ROOT_FOLDER_NAME = 'SVC Buildathon 2026 Submissions';
var UPLOAD_HOURS = 6;            // an upload must be finished within this time
var CHUNK_UNIT = 256 * 1024;     // Drive requires chunks in multiples of 256 KB

var HEADERS = [
  'Submitted At', 'Reference ID', 'Team Leader', 'Leader Email', 'Leader Phone', 'City', 'State',
  'Team Size', 'Team Members', 'Problem Statement', 'Project Title', 'GitHub Repository', 'Drive Folder',
  'Project Documentation', 'Screenshots', 'Status', 'Notes', 'Last Updated', 'Update Count', '_data'
];
var PEOPLE_HEADERS = ['Reference ID', 'Role', 'Name', 'Email', 'Phone', 'City', 'State', 'Project Title', 'Problem Statement', 'Submitted At'];
var COL = {};
HEADERS.forEach(function (h, i) { COL[h] = i + 1; });
var FILE_COLUMNS = { documentation: 'Project Documentation', screenshots: 'Screenshots' };
var REQUIRED_KINDS = ['documentation', 'screenshots'];
var KIND_LABELS = { documentation: 'Project documentation', screenshots: 'At least one screenshot' };
var PS_TITLES = {
  PS01: 'AI-Powered Education & Career Intelligence Platform',
  PS02: 'AI-Powered Business Growth & Marketing Automation Platform'
};
var STATUSES = ['Submitted', 'Under Review', 'Shortlisted', 'Rejected'];

/* ============================== web app ============================== */

function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var token = PropertiesService.getScriptProperties().getProperty('BUILDATHON_TOKEN');
    if (!token || req.token !== token) throw fail(401, 'Not authorised.');
    var fn = ACTIONS[req.action];
    if (!fn) throw fail(400, 'Unknown action.');
    out = fn(req);
    out.ok = true;
  } catch (err) {
    if (err && err.isFail) out = { ok: false, status: err.status, error: err.message, fields: err.fields, duplicate: err.duplicate };
    else out = { ok: false, status: 500, error: 'Server error: ' + (err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('SVC Buildathon submissions service is running.');
}

var ACTIONS = {
  config: function () {
    var s = getSettings();
    return { submissionsOpen: s.open, deadline: s.deadline, allowUpdates: s.allowUpdates, open: accepting(s, new Date()) };
  },
  lookup: lookupAction,
  start: startAction,
  chunk: chunkAction,
  finalize: finalizeAction
};

function fail(status, message, extra) {
  var e = new Error(message);
  e.isFail = true; e.status = status;
  if (extra) for (var k in extra) e[k] = extra[k];
  return e;
}

/* ============================== settings ============================== */

function getSettings() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET);
  var s = { open: true, deadline: null, allowUpdates: true };
  if (!sh) return s;
  var v = sh.getRange(2, 2, 3, 1).getValues();
  s.open = v[0][0] !== false && String(v[0][0]).toUpperCase() !== 'FALSE';
  var d = v[1][0];
  if (d instanceof Date && !isNaN(d.getTime())) s.deadline = d.toISOString();
  else if (d && !isNaN(new Date(d).getTime())) s.deadline = new Date(d).toISOString();
  s.allowUpdates = v[2][0] !== false && String(v[2][0]).toUpperCase() !== 'FALSE';
  return s;
}

function accepting(s, at) {
  if (!s.open) return false;
  if (s.deadline && at.getTime() > new Date(s.deadline).getTime()) return false;
  return true;
}

function requireAccepting(mode, at) {
  var s = getSettings();
  if (!accepting(s, at)) throw fail(403, s.deadline && at.getTime() > new Date(s.deadline).getTime()
    ? 'The submission deadline has passed.' : 'Submissions are currently closed.');
  if (mode === 'update' && !s.allowUpdates) throw fail(403, 'Updating submissions is currently disabled.');
  return s;
}

/* =============================== sheet ================================ */

function sheet(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name || SHEET_NAME);
  if (!sh) throw fail(500, 'The "' + (name || SHEET_NAME) + '" tab is missing. Run setup again.');
  return sh;
}

/** Row number (1-based) of the submission made with this leader email, or 0. */
function findByEmail(sh, email) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var v = sh.getRange(2, COL['Leader Email'], last - 1, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]).trim().toLowerCase() === email) return i + 2;
  return 0;
}

function readRow(sh, row) {
  var v = sh.getRange(row, 1, 1, HEADERS.length).getValues()[0];
  var o = {};
  HEADERS.forEach(function (h, i) { o[h] = v[i]; });
  return o;
}

/** Stop user text being run as a spreadsheet formula. */
function safe(v) {
  var s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

/** Undo safe() when reading values back (Sheets normally hides the apostrophe itself). */
function unsafe(s) {
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

function fileLinks(files, kind) {
  return files.filter(function (f) { return f.kind === kind; })
    .map(function (f) { return f.name + ' — https://drive.google.com/file/d/' + f.id + '/view'; }).join('\n');
}

function authorise(rec, referenceId, email) {
  var ref = String(referenceId || '').toUpperCase().replace(/\s+/g, '');
  var em = String(email || '').trim().toLowerCase();
  return ref && em && String(rec['Reference ID']).toUpperCase() === ref && String(rec['Leader Email']).toLowerCase() === em;
}

function parseData(rec) {
  try { var d = JSON.parse(rec['_data'] || '{}'); return { files: d.files || [], members: d.members || [] }; }
  catch (e) { return { files: [], members: [] }; }
}

function toIso(v) {
  if (v instanceof Date) return v.toISOString();
  var d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

/* ============================== lookup ================================ */

function lookupAction(req) {
  var s = getSettings();
  if (!s.allowUpdates) throw fail(403, 'Updating submissions is currently disabled.');
  var sh = sheet();
  var email = String(req.email || '').trim().toLowerCase();
  var row = findByEmail(sh, email);
  var rec = row ? readRow(sh, row) : null;
  if (!rec || !authorise(rec, req.referenceId, email)) {
    throw fail(403, 'No submission matches this reference ID and email.');
  }
  for (var k in rec) if (typeof rec[k] === 'string') rec[k] = unsafe(rec[k]);
  var d = parseData(rec);
  return {
    submission: {
      referenceId: rec['Reference ID'], leaderName: rec['Team Leader'], leaderEmail: rec['Leader Email'],
      leaderPhone: String(rec['Leader Phone']), city: rec['City'], state: rec['State'], members: d.members,
      problemStatement: String(rec['Problem Statement']).slice(0, 4), projectTitle: rec['Project Title'],
      githubUrl: rec['GitHub Repository'], submittedAt: toIso(rec['Submitted At']), updateCount: Number(rec['Update Count']) || 0,
      files: d.files.map(function (f) { return { kind: f.kind, name: f.name, size: f.size }; })
    }
  };
}

/* ============================== uploads =============================== */

function folders() {
  var p = PropertiesService.getScriptProperties();
  var rootId = p.getProperty('ROOT_FOLDER_ID'), incomingId = p.getProperty('INCOMING_FOLDER_ID');
  if (!rootId || !incomingId) throw fail(500, 'Drive folders are not set up. Run setup again.');
  return { root: DriveApp.getFolderById(rootId), incomingId: incomingId };
}

/** Start a resumable Drive upload; returns the session URL (kept server-side). */
function createSession(name, mime, size, parentId) {
  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    payload: JSON.stringify({ name: name, parents: [parentId], mimeType: mime }),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) },
    muteHttpExceptions: true
  });
  var h = res.getHeaders();
  var loc = h.Location || h.location;
  if (res.getResponseCode() !== 200 || !loc) {
    throw fail(502, 'Google Drive refused the upload (' + res.getResponseCode() + '). ' + res.getContentText().slice(0, 200));
  }
  return loc;
}

function newId() {
  return Utilities.getUuid().replace(/-/g, '');
}

function cache() { return CacheService.getScriptCache(); }
function getUpload(id) {
  var raw = id && cache().get('up:' + id);
  if (!raw) throw fail(400, 'Your upload session expired. Please submit again.');
  return JSON.parse(raw);
}
function putUpload(id, rec) { cache().put('up:' + id, JSON.stringify(rec), UPLOAD_HOURS * 3600); }
function getProgress(id, i) {
  var raw = cache().get('up:' + id + ':' + i);
  return raw ? JSON.parse(raw) : { received: 0, fileId: null, bad: false };
}
function putProgress(id, i, p) { cache().put('up:' + id + ':' + i, JSON.stringify(p), UPLOAD_HOURS * 3600); }

/**
 * req: { mode, row (validated by the website), files: [{kind, name, safeName, size, mime, ext}],
 *        referenceId?, email? }
 */
function startAction(req) {
  var now = new Date();
  requireAccepting(req.mode, now);
  var row = req.row || {};
  var email = String(row.leader_email || '').toLowerCase();
  if (!email) throw fail(400, 'Email is required.');
  var sh = sheet();
  var existing = findByEmail(sh, email);
  if (req.mode === 'new' && existing) {
    throw fail(409, 'A project has already been submitted with ' + email + '. Use "Update existing submission" with your reference ID to make changes.', { duplicate: true });
  }
  if (req.mode === 'update') {
    if (!existing || !authorise(readRow(sh, existing), req.referenceId, req.email) || email !== String(req.email).toLowerCase()) {
      throw fail(403, 'No submission matches this reference ID and email.');
    }
  }
  var files = req.files || [];
  var f = files.length ? folders() : null;
  var id = newId();
  var rec = { key: email, mode: req.mode, startedAt: now.toISOString(), files: [] };
  for (var i = 0; i < files.length; i++) {
    var x = files[i];
    rec.files.push({
      kind: x.kind, name: String(x.name).slice(0, 200), ext: x.ext, size: Number(x.size), mime: x.mime,
      session: createSession(x.safeName, x.mime, Number(x.size), f.incomingId)
    });
  }
  putUpload(id, rec);
  return {
    uploadId: id, chunkSize: 10 * CHUNK_UNIT,
    files: rec.files.map(function (r, i) { return { index: i, kind: r.kind, name: r.name, size: r.size }; })
  };
}

function magicOk(bytes, ext) {
  function b(i) { return bytes[i] & 0xff; }
  if (!bytes || bytes.length < 4) return false;
  if (ext === 'pdf') return b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46;
  if (ext === 'zip' || ext === 'docx' || ext === 'pptx') return b(0) === 0x50 && b(1) === 0x4b && (b(2) === 3 || b(2) === 5) && (b(3) === 4 || b(3) === 6);
  if (ext === 'png') return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47;
  if (ext === 'jpg' || ext === 'jpeg') return b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff;
  return false;
}

var TYPE_NAMES = { pdf: 'PDF', zip: 'ZIP', docx: 'Word (DOCX)', pptx: 'PowerPoint (PPTX)', png: 'PNG image', jpg: 'JPG image', jpeg: 'JPG image' };

/** req: { uploadId, index, offset, data (base64) } → { received, done } */
function chunkAction(req) {
  var rec = getUpload(req.uploadId);
  var i = Number(req.index);
  var file = rec.files[i];
  if (!file) throw fail(400, 'Unknown file.');
  var p = getProgress(req.uploadId, i);
  if (p.bad) throw fail(400, '"' + file.name + '" was rejected. Please choose the correct file and submit again.');
  if (p.fileId) return { received: file.size, done: true };
  var offset = Number(req.offset);
  if (offset !== p.received) return { received: p.received, done: false, resync: true };

  var bytes = Utilities.base64Decode(String(req.data || ''));
  var len = bytes.length;
  if (!len || offset + len > file.size) throw fail(400, 'Upload of "' + file.name + '" does not match its size.');
  var last = offset + len === file.size;
  if (!last && len % CHUNK_UNIT !== 0) throw fail(400, 'Invalid upload chunk.');
  if (offset === 0 && !magicOk(bytes, file.ext)) {
    p.bad = true; putProgress(req.uploadId, i, p);
    UrlFetchApp.fetch(file.session, { method: 'delete', muteHttpExceptions: true });
    throw fail(400, '"' + file.name + '" is not a valid ' + (TYPE_NAMES[file.ext] || file.ext.toUpperCase()) + ' file.');
  }

  var res = UrlFetchApp.fetch(file.session, {
    method: 'put',
    payload: bytes,
    contentType: file.mime,
    headers: { 'Content-Range': 'bytes ' + offset + '-' + (offset + len - 1) + '/' + file.size },
    muteHttpExceptions: true,
    followRedirects: false
  });
  var code = res.getResponseCode();
  if (code === 200 || code === 201) {
    p.received = file.size;
    p.fileId = JSON.parse(res.getContentText()).id;
  } else if (code === 308) {
    var range = res.getHeaders().Range || res.getHeaders().range || '';
    var m = /bytes=0-(\d+)/.exec(range);
    p.received = m ? Number(m[1]) + 1 : 0;
  } else {
    throw fail(502, 'Google Drive upload failed (' + code + '). Please try again.');
  }
  putProgress(req.uploadId, i, p);
  return { received: p.received, done: !!p.fileId };
}

/* ============================== finalize ============================== */

/** req: { mode, uploadId, row, referenceId?, email?, removeKinds? } */
function finalizeAction(req) {
  var rec = getUpload(req.uploadId);
  var row = req.row || {};
  if (rec.key !== String(row.leader_email || '').toLowerCase() || rec.mode !== req.mode) throw fail(400, 'This upload belongs to a different submission.');
  if (rec.used) throw fail(400, 'This submission was already saved.');
  requireAccepting(req.mode, new Date(rec.startedAt));

  var uploaded = rec.files.map(function (f, i) {
    var p = getProgress(req.uploadId, i);
    if (!p.fileId) throw fail(400, '"' + f.name + '" did not finish uploading. Please submit again.');
    return { kind: f.kind, name: f.name, size: f.size, id: p.fileId };
  });

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet();
    var existing = findByEmail(sh, rec.key);
    var f = folders();
    var now = new Date();
    var result;

    if (req.mode === 'new') {
      if (existing) throw fail(409, 'A project has already been submitted with ' + rec.key + '.', { duplicate: true });
      requireKinds(uploaded);
      var ref = newReference(sh);
      var teamFolder = f.root.createFolder(folderName(ref, row));
      uploaded.forEach(function (x) { DriveApp.getFileById(x.id).moveTo(teamFolder); });
      var values = rowValues(row, uploaded, teamFolder.getUrl());
      values[COL['Submitted At'] - 1] = now;
      values[COL['Reference ID'] - 1] = ref;
      values[COL['Status'] - 1] = 'Submitted';
      values[COL['Last Updated'] - 1] = now;
      values[COL['Update Count'] - 1] = 0;
      sh.getRange(sh.getLastRow() + 1, 1, 1, HEADERS.length).setValues([values]);
      writePeople(ref, row, now);
      result = { referenceId: ref, submittedAt: now.toISOString(), updatedAt: now.toISOString() };
    } else {
      if (!existing) throw fail(403, 'No submission matches this reference ID and email.');
      var old = readRow(sh, existing);
      if (!authorise(old, req.referenceId, req.email)) throw fail(403, 'No submission matches this reference ID and email.');
      var oldFiles = parseData(old).files;
      var newKinds = uploaded.map(function (x) { return x.kind; });
      var remove = (req.removeKinds || []).filter(function (k) { return REQUIRED_KINDS.indexOf(k) === -1; });
      var keep = [], dropped = [];
      oldFiles.forEach(function (x) {
        if (newKinds.indexOf(x.kind) > -1 || remove.indexOf(x.kind) > -1) dropped.push(x); else keep.push(x);
      });
      var merged = keep.concat(uploaded);
      requireKinds(merged);
      var folder = folderFromUrl(String(old['Drive Folder'])) || f.root.createFolder(folderName(old['Reference ID'], row));
      uploaded.forEach(function (x) { DriveApp.getFileById(x.id).moveTo(folder); });
      if (dropped.length) {
        var prev = subfolder(folder, 'Previous versions');
        dropped.forEach(function (x) { try { DriveApp.getFileById(x.id).moveTo(prev); } catch (e) { /* already gone */ } });
      }
      var vals = rowValues(row, merged, folder.getUrl());
      vals[COL['Submitted At'] - 1] = old['Submitted At'];
      vals[COL['Reference ID'] - 1] = old['Reference ID'];
      vals[COL['Status'] - 1] = old['Status'];
      vals[COL['Notes'] - 1] = old['Notes'];
      vals[COL['Last Updated'] - 1] = now;
      vals[COL['Update Count'] - 1] = (Number(old['Update Count']) || 0) + 1;
      sh.getRange(existing, 1, 1, HEADERS.length).setValues([vals]);
      writePeople(old['Reference ID'], row, old['Submitted At']);
      result = { referenceId: old['Reference ID'], submittedAt: toIso(old['Submitted At']), updatedAt: now.toISOString() };
    }
    rec.used = true;
    putUpload(req.uploadId, rec);
    result.mode = req.mode;
    result.leaderName = row.leader_name;
    result.projectTitle = row.project_title;
    result.memberCount = (row.members || []).length + 1;
    return result;
  } finally {
    lock.releaseLock();
  }
}

function requireKinds(files) {
  var kinds = files.map(function (x) { return x.kind; });
  REQUIRED_KINDS.forEach(function (k) { if (kinds.indexOf(k) === -1) throw fail(400, KIND_LABELS[k] + ' is required.'); });
}

function folderName(ref, row) {
  return ref + ' — ' + String(row.project_title || '').slice(0, 60) + ' (' + String(row.leader_name || '').slice(0, 40) + ')';
}

function memberLines(members) {
  return (members || []).map(function (m) { return m.name + ' — ' + m.email + ' — ' + m.phone; }).join('\n');
}

function rowValues(row, files, folderUrl) {
  var v = new Array(HEADERS.length);
  for (var i = 0; i < v.length; i++) v[i] = '';
  function set(h, val) { v[COL[h] - 1] = safe(val); }
  set('Team Leader', row.leader_name);
  set('Leader Email', row.leader_email);
  set('Leader Phone', row.leader_phone);
  set('City', row.city);
  set('State', row.state);
  v[COL['Team Size'] - 1] = (row.members || []).length + 1;
  set('Team Members', memberLines(row.members));
  set('Problem Statement', row.problem_statement + ' – ' + (PS_TITLES[row.problem_statement] || ''));
  set('Project Title', row.project_title);
  set('GitHub Repository', row.github_url);
  v[COL['Drive Folder'] - 1] = folderUrl;
  for (var kind in FILE_COLUMNS) v[COL[FILE_COLUMNS[kind]] - 1] = safe(fileLinks(files, kind));
  v[COL['_data'] - 1] = JSON.stringify({ files: files, members: row.members || [] });
  return v;
}

/** Participants tab: replace this team's people with the current list (leader first). */
function writePeople(ref, row, submittedAt) {
  var ps = sheet(PEOPLE_SHEET);
  var last = ps.getLastRow();
  if (last > 1) {
    var refs = ps.getRange(2, 1, last - 1, 1).getValues();
    for (var i = refs.length - 1; i >= 0; i--) if (refs[i][0] === ref) ps.deleteRow(i + 2);
  }
  var psText = row.problem_statement + ' – ' + (PS_TITLES[row.problem_statement] || '');
  var people = [['Team Leader', row.leader_name, row.leader_email, row.leader_phone]]
    .concat((row.members || []).map(function (m) { return ['Member', m.name, m.email, m.phone]; }));
  var values = people.map(function (p) {
    return [ref, p[0], safe(p[1]), safe(p[2]), safe(p[3]), safe(row.city), safe(row.state), safe(row.project_title), psText, submittedAt];
  });
  ps.getRange(ps.getLastRow() + 1, 1, values.length, PEOPLE_HEADERS.length).setValues(values);
}

function folderFromUrl(url) {
  var m = /folders\/([\w-]+)/.exec(url || '');
  if (!m) return null;
  try { return DriveApp.getFolderById(m[1]); } catch (e) { return null; }
}

function subfolder(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function newReference(sh) {
  var alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  var last = sh.getLastRow();
  var used = last > 1 ? sh.getRange(2, COL['Reference ID'], last - 1, 1).getValues().map(function (r) { return r[0]; }) : [];
  for (var attempt = 0; attempt < 10; attempt++) {
    var hex = Utilities.getUuid().replace(/-/g, '');
    var s = '';
    for (var i = 0; i < 8; i++) s += alphabet[parseInt(hex.substr(i * 2, 2), 16) % alphabet.length];
    var ref = 'BA26-' + s.slice(0, 4) + '-' + s.slice(4);
    if (used.indexOf(ref) === -1) return ref;
  }
  throw fail(500, 'Could not create a reference ID. Please try again.');
}

/* =============================== setup ================================ */

/** Create a tab with these headers; if a tab with that name has different headers, keep it as "<name> (old)". */
function ensureTab(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (sh) {
    var current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
    var same = headers.every(function (h, i) { return current[i] === h; });
    if (!same && sh.getLastRow() > 0) { sh.setName(name + ' (old)'); sh = null; }
  }
  sh = sh || ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#0B3291').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  return sh;
}

/** Run once from the editor. Safe to run again (it keeps existing data). */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var props = PropertiesService.getScriptProperties();

  var sh = ensureTab(ss, SHEET_NAME, HEADERS);
  sh.getRange(2, COL['Leader Phone'], sh.getMaxRows() - 1, 1).setNumberFormat('@');
  sh.getRange(2, COL['Status'], sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).setAllowInvalid(false).build());
  sh.hideColumns(COL['_data']);

  var ps = ensureTab(ss, PEOPLE_SHEET, PEOPLE_HEADERS);
  ps.getRange(2, 5, ps.getMaxRows() - 1, 1).setNumberFormat('@');

  var st = ss.getSheetByName(SETTINGS_SHEET) || ss.insertSheet(SETTINGS_SHEET);
  if (!st.getRange(1, 1).getValue()) {
    st.getRange(1, 1, 4, 3).setValues([
      ['Setting', 'Value', 'Notes'],
      ['Accept submissions', true, 'Untick to close the portal immediately.'],
      ['Deadline', '', 'Date and time (sheet time zone, see File → Settings). Leave empty for no deadline.'],
      ['Allow updates', true, 'Teams can edit their submission with their reference ID.']
    ]);
    st.getRange(1, 1, 1, 3).setFontWeight('bold');
    st.getRange(2, 2).insertCheckboxes();
    st.getRange(4, 2).insertCheckboxes();
    st.getRange(3, 2).setNumberFormat('dd mmm yyyy, hh:mm am/pm');
  }

  var root = props.getProperty('ROOT_FOLDER_ID');
  try { if (root) DriveApp.getFolderById(root); } catch (e) { root = null; }
  if (!root) {
    var folder = DriveApp.createFolder(ROOT_FOLDER_NAME);
    props.setProperty('ROOT_FOLDER_ID', folder.getId());
    props.setProperty('INCOMING_FOLDER_ID', folder.createFolder('_Incoming uploads (in progress)').getId());
  }
  var newToken = !props.getProperty('BUILDATHON_TOKEN');
  if (newToken) props.setProperty('BUILDATHON_TOKEN', newId() + newId());

  // Self-test: upload a tiny file in one piece through the same path the website uses.
  var test = createSession('setup-test.pdf', 'application/pdf', 5, props.getProperty('INCOMING_FOLDER_ID'));
  var put = UrlFetchApp.fetch(test, { method: 'put', payload: Utilities.newBlob('%PDF-').getBytes(), contentType: 'application/pdf',
    headers: { 'Content-Range': 'bytes 0-4/5' }, muteHttpExceptions: true, followRedirects: false });
  if (put.getResponseCode() !== 200 && put.getResponseCode() !== 201) throw new Error('Drive upload test failed: ' + put.getContentText());
  DriveApp.getFileById(JSON.parse(put.getContentText()).id).setTrashed(true);

  Logger.log('✅ Setup complete. Upload test passed.');
  Logger.log('Drive folder: ' + DriveApp.getFolderById(props.getProperty('ROOT_FOLDER_ID')).getUrl());
  if (newToken) Logger.log('BUILDATHON_SCRIPT_TOKEN (put this in Vercel): ' + props.getProperty('BUILDATHON_TOKEN'));
  else Logger.log('Token unchanged, so Vercel needs no change.');
}
