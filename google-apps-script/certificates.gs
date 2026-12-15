/**
 * SVC Tech Hackathon 2026 — certificates.
 *
 * Makes a PDF certificate for every person in the Participants tab (team leaders
 * and members), with their name printed on it, and emails it to them one by one.
 *
 * Add this as a SECOND file in the same Apps Script project as buildathon.gs:
 *   Files (+) → Script → name it "certificates" → paste this whole file → Save.
 * Then reload the Sheet: a "🎓 Certificates" menu appears at the top.
 *
 * The certificate design is a Google Slides file. Write {{Name}} where the name
 * should go. You can also use {{Project}}, {{Role}}, {{City}}, {{State}} and {{Date}}.
 *
 * Every certificate that is sent is written to the "Certificates Sent" tab, so
 * nobody gets two, and a run that stops halfway can simply be started again.
 */

var CERT_PEOPLE_SHEET = 'Participants';
var CERT_SETTINGS_SHEET = 'Settings';
var CERT_LOG_SHEET = 'Certificates Sent';
var CERT_LOG_HEADERS = ['Sent At', 'Name', 'Email', 'Role', 'Reference ID', 'Project Title', 'Certificate PDF', 'Result'];
var CERT_SETTINGS = [
  ['Certificate template', '',
    'Link to the Google Slides certificate. Write {{Name}} where the name goes. Also possible: {{Project}}, {{Role}}, {{City}}, {{State}}, {{Date}}.'],
  ['Certificate email subject', 'Your SVC Tech Hackathon 2026 certificate', 'You can use {{Name}} here too.'],
  ['Certificate email message',
    'Hi {{Name}},\n\nThank you for taking part in SVC Tech Hackathon 2026 with your project "{{Project}}". ' +
    'Your certificate of participation is attached.\n\nKeep building!\n\nTeam SVC Tech AI Solutions\nhttps://www.svctechai.com',
    'The email text. {{Name}}, {{Project}} and the others work here too.'],
  ['Send test certificates to', '', 'Your own email. "Send a test certificate" only ever goes here.'],
  ['Certificate date', '', 'Printed where you write {{Date}}. Leave empty to use the day it is sent.']
];
var CERT_TIME_LIMIT_MS = 4.5 * 60 * 1000; // Google stops a script after 6 minutes; stop safely before that
var CERT_SENDER_NAME = 'SVC Tech AI Solutions';
var CERT_PDF_NAME = 'SVC Tech Hackathon 2026 Certificate';
var CERT_MIN_FONT = 16;          // long names shrink to fit their box, but never below this size (pt)
var CERT_CHAR_WIDTH = 0.62;      // average letter width of a bold serif, as a share of the font size

/* ================================ menu ================================= */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🎓 Certificates')
    .addItem('1. Set up certificates', 'certSetup')
    .addItem('2. Send a test certificate to me', 'certSendTest')
    .addSeparator()
    .addItem('3. Send certificates to everyone not sent yet', 'certSendAll')
    .addToUi();
}

/* ================================ setup ================================ */

/** Adds the certificate settings to the Settings tab and creates the "Certificates Sent" tab. Safe to run again. */
function certSetup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var st = ss.getSheetByName(CERT_SETTINGS_SHEET) || ss.insertSheet(CERT_SETTINGS_SHEET);
  if (!certFindSetting(st, CERT_SETTINGS[0][0])) {
    var row = st.getLastRow() + 2;
    st.getRange(row, 1, 1, 3).setValues([['Certificates', '', '']]).setFontWeight('bold');
    CERT_SETTINGS.forEach(function (s, i) {
      var v = s[1];
      if (s[0] === 'Send test certificates to') v = Session.getEffectiveUser().getEmail() || '';
      st.getRange(row + 1 + i, 1, 1, 3).setValues([[s[0], v, s[2]]]);
    });
    st.getRange(row + 1, 2, CERT_SETTINGS.length, 1).setWrap(true);
  }

  var log = ss.getSheetByName(CERT_LOG_SHEET) || ss.insertSheet(CERT_LOG_SHEET);
  log.getRange(1, 1, 1, CERT_LOG_HEADERS.length).setValues([CERT_LOG_HEADERS])
    .setFontWeight('bold').setBackground('#0B3291').setFontColor('#ffffff');
  log.setFrozenRows(1);

  certFolder();
  certAlert('Certificates are set up',
    'Next:\n1. Open the Settings tab and paste the link to your Google Slides certificate next to "Certificate template".\n' +
    '2. Check the email subject and message there.\n3. Use 🎓 Certificates → "Send a test certificate to me".');
}

/* ================================ test ================================= */

function certSendTest() {
  var cfg = certConfig();
  certCheckTemplate(cfg);
  var to = cfg.testEmail;
  if (!to) throw new Error('Fill in "Send test certificates to" in the Settings tab first.');
  var people = certPeople();
  var person = people[0] || { name: 'Test Participant', email: to, role: 'Member', ref: 'BA26-TEST-TEST', project: 'Sample Project', city: 'Hyderabad', state: 'Telangana' };
  var pdf = certMake(person, cfg);
  certEmail(to, person, pdf, cfg, true);
  certAlert('Test sent', 'A test certificate for "' + person.name + '" was sent to ' + to +
    '.\n\nOpen it and check the name position, font and email text. Nobody else received anything.');
}

/* =============================== send all ============================== */

function certSendAll() {
  var ui = SpreadsheetApp.getUi();
  var cfg = certConfig();
  var people = certPeople();
  var sent = certSentEmails();
  var pending = people.filter(function (p) { return !sent[p.email]; });
  if (!people.length) { certAlert('Nobody to send to', 'The Participants tab is empty.'); return; }
  if (!pending.length) { certAlert('All done', 'All ' + people.length + ' people already have their certificate.'); return; }

  certCheckTemplate(cfg);
  var quota = MailApp.getRemainingDailyQuota();
  if (quota < 1) { certAlert('Daily email limit reached', 'Google allows no more emails from this account today. Try again tomorrow; already-sent people will be skipped.'); return; }

  var answer = ui.alert('Send certificates?',
    'This will email a certificate to ' + pending.length + ' people' +
    (people.length > pending.length ? ' (' + (people.length - pending.length) + ' already have theirs and will be skipped)' : '') +
    '.\n\nEmails can\'t be taken back once sent. Did you check a test certificate first?' +
    (pending.length > quota ? '\n\nGoogle allows ' + quota + ' more emails today, so the rest will need another run tomorrow.' : ''),
    ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { certAlert('Already sending', 'Certificates are already being sent. Wait for that to finish.'); return; }
  var started = Date.now(), done = 0, failed = [], inARow = 0;
  try {
    var folder = certFolder();
    var log = certLogSheet();
    for (var i = 0; i < pending.length; i++) {
      if (Date.now() - started > CERT_TIME_LIMIT_MS || MailApp.getRemainingDailyQuota() < 1) break;
      var p = pending[i];
      try {
        var pdf = certMake(p, cfg);
        var file = folder.createFile(pdf);
        certEmail(p.email, p, pdf, cfg, false);
        log.appendRow([new Date(), certSafe(p.name), certSafe(p.email), p.role, p.ref, certSafe(p.project), file.getUrl(), 'Sent']);
        done++;
        inARow = 0;
      } catch (e) {
        inARow++;
        failed.push(p.name + ' (' + p.email + '): ' + (e && e.message ? e.message : e));
        log.appendRow([new Date(), certSafe(p.name), certSafe(p.email), p.role, p.ref, certSafe(p.project), '', 'Failed: ' + (e && e.message ? e.message : e)]);
      }
      SpreadsheetApp.flush(); // record each send immediately, so a crash never causes a second email
      if (inARow >= 3) break;   // something general is wrong (template, Gmail): stop instead of failing everyone
    }
  } finally {
    lock.releaseLock();
  }
  var left = pending.length - done - failed.length;
  certAlert(left > 0 ? 'Paused — run again to continue' : 'Finished',
    'Sent now: ' + done + '\nFailed: ' + failed.length + '\nStill to send: ' + left +
    (left > 0 ? '\n\nGoogle limits how long one run can take. Click 🎓 Certificates → "Send certificates to everyone not sent yet" again to continue. Nobody gets a second copy.' : '') +
    (failed.length ? '\n\nFailed (they will be tried again next run):\n' + failed.slice(0, 10).join('\n') : ''));
}

/* =============================== helpers =============================== */

function certConfig() {
  var st = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CERT_SETTINGS_SHEET);
  if (!st || !certFindSetting(st, CERT_SETTINGS[0][0])) throw new Error('Run 🎓 Certificates → "Set up certificates" first.');
  var link = String(certGet(st, 'Certificate template') || '').trim();
  var m = /\/presentation\/d\/([\w-]+)/.exec(link) || /^([\w-]{25,})$/.exec(link);
  if (!m) throw new Error('Paste the link to your Google Slides certificate next to "Certificate template" in the Settings tab.');
  var date = certGet(st, 'Certificate date');
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return {
    templateId: m[1],
    subject: String(certGet(st, 'Certificate email subject') || 'Your certificate'),
    message: String(certGet(st, 'Certificate email message') || ''),
    testEmail: String(certGet(st, 'Send test certificates to') || '').trim(),
    date: date instanceof Date ? Utilities.formatDate(date, tz, 'd MMMM yyyy')
      : (String(date || '').trim() || Utilities.formatDate(new Date(), tz, 'd MMMM yyyy'))
  };
}

/** The template must be a Google Slides file that contains {{Name}}. */
function certCheckTemplate(cfg) {
  var file;
  try { file = DriveApp.getFileById(cfg.templateId); }
  catch (e) { throw new Error('Can\'t open the certificate template. Check the link next to "Certificate template" in the Settings tab.'); }
  if (file.getMimeType() !== MimeType.GOOGLE_SLIDES) {
    throw new Error('The certificate template must be a Google Slides file. If it is a PowerPoint, open it in Google Drive and use File → Save as Google Slides, then paste that link.');
  }
  var text = SlidesApp.openById(cfg.templateId).getSlides().map(function (sl) {
    return sl.getShapes().map(function (sh) { try { return sh.getText().asString(); } catch (e) { return ''; } }).join(' ');
  }).join(' ');
  if (!/\{\{\s*Name\s*\}\}/.test(text)) {
    throw new Error('The certificate template has no {{Name}}. Add a text box with {{Name}} where the name should be printed.');
  }
}

function certFindSetting(st, label) {
  var last = st.getLastRow();
  if (last < 1) return 0;
  var col = st.getRange(1, 1, last, 1).getValues();
  for (var i = 0; i < col.length; i++) if (String(col[i][0]).trim() === label) return i + 1;
  return 0;
}

function certGet(st, label) {
  var row = certFindSetting(st, label);
  return row ? st.getRange(row, 2).getValue() : '';
}

/** People from the Participants tab, one per email (the first row wins). */
function certPeople() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CERT_PEOPLE_SHEET);
  if (!sh) throw new Error('The Participants tab is missing.');
  var last = sh.getLastRow();
  if (last < 2) return [];
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var c = function (h) { return head.indexOf(h); };
  var rows = sh.getRange(2, 1, last - 1, head.length).getValues();
  var seen = {}, out = [];
  rows.forEach(function (r) {
    var email = certClean(r[c('Email')]).toLowerCase();
    var name = certClean(r[c('Name')]);
    if (!email || !name || seen[email]) return;
    seen[email] = true;
    out.push({
      ref: certClean(r[c('Reference ID')]), role: certClean(r[c('Role')]), name: name, email: email,
      city: certClean(r[c('City')]), state: certClean(r[c('State')]), project: certClean(r[c('Project Title')])
    });
  });
  return out;
}

function certSentEmails() {
  var log = certLogSheet();
  var last = log.getLastRow();
  var out = {};
  if (last < 2) return out;
  log.getRange(2, 1, last - 1, CERT_LOG_HEADERS.length).getValues().forEach(function (r) {
    if (String(r[7]) === 'Sent') out[certClean(r[2]).toLowerCase()] = true;
  });
  return out;
}

function certLogSheet() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CERT_LOG_SHEET);
  if (!sh) throw new Error('Run 🎓 Certificates → "Set up certificates" first.');
  return sh;
}

/** "Certificates" folder inside the Buildathon Drive folder (or My Drive if that isn't set up). */
function certFolder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CERT_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* deleted: make a new one */ } }
  var rootId = props.getProperty('ROOT_FOLDER_ID');
  var parent = null;
  if (rootId) { try { parent = DriveApp.getFolderById(rootId); } catch (e) { parent = null; } }
  var folder = parent ? parent.createFolder('Certificates') : DriveApp.createFolder('SVC Buildathon 2026 Certificates');
  props.setProperty('CERT_FOLDER_ID', folder.getId());
  return folder;
}

function certValues(p, cfg) {
  return { Name: p.name, Project: p.project || '', Role: p.role || '', City: p.city || '', State: p.state || '', Date: cfg.date };
}

function certFill(text, vals) {
  return String(text).replace(/\{\{\s*(\w+)\s*\}\}/g, function (all, k) { return vals.hasOwnProperty(k) ? vals[k] : all; });
}

/** Copy the Slides template, put the person's details in, and return it as a PDF. */
function certMake(p, cfg) {
  var template;
  try { template = DriveApp.getFileById(cfg.templateId); }
  catch (e) { throw new Error('Can\'t open the certificate template. Check the link in the Settings tab.'); }
  var copy = template.makeCopy('temp certificate — ' + p.name, certFolder());
  try {
    var deck = SlidesApp.openById(copy.getId());
    var vals = certValues(p, cfg);
    var nameBoxes = certNameBoxes(deck);
    Object.keys(vals).forEach(function (k) {
      deck.replaceAllText('{{' + k + '}}', vals[k]);
      deck.replaceAllText('{{ ' + k + ' }}', vals[k]);
    });
    certFitNames(nameBoxes, p.name);
    deck.saveAndClose();
    return copy.getAs(MimeType.PDF).setName(CERT_PDF_NAME + ' - ' + p.name.replace(/[\\/:*?"<>|]/g, '') + '.pdf');
  } finally {
    copy.setTrashed(true);
  }
}

/** Text boxes that hold {{Name}}, with their width and font size, read before the name is filled in. */
function certNameBoxes(deck) {
  var boxes = [];
  deck.getSlides().forEach(function (slide) {
    slide.getShapes().forEach(function (shape) {
      var text;
      try { text = shape.getText(); } catch (e) { return; }
      if (!/\{\{\s*Name\s*\}\}/.test(text.asString())) return;
      var size = text.getTextStyle().getFontSize();
      if (size) boxes.push({ shape: shape, width: shape.getWidth(), size: size });
    });
  });
  return boxes;
}

/** Make a long name smaller so it stays on one line inside its box (Slides doesn't do this by itself here). */
function certFitNames(boxes, name) {
  boxes.forEach(function (b) {
    var needed = String(name).length * CERT_CHAR_WIDTH * b.size;
    if (needed <= b.width) return;
    var size = Math.max(CERT_MIN_FONT, Math.floor(b.size * b.width / needed));
    b.shape.getText().getTextStyle().setFontSize(size);
  });
}

function certEmail(to, p, pdf, cfg, isTest) {
  var vals = certValues(p, cfg);
  var subject = certFill(cfg.subject, vals);
  var body = certFill(cfg.message, vals);
  MailApp.sendEmail({
    to: to,
    subject: (isTest ? '[TEST] ' : '') + subject,
    body: body,
    htmlBody: certHtml(body),
    attachments: [pdf],
    name: CERT_SENDER_NAME
  });
}

function certHtml(text) {
  var esc = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0A1430">' +
    esc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>') + '</div>';
}

/** Undo the apostrophe the submission script adds in front of text like "=…". */
function certClean(v) {
  var s = v === null || v === undefined ? '' : String(v).trim();
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}

function certSafe(v) {
  var s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function certAlert(title, msg) {
  SpreadsheetApp.getUi().alert(title, msg, SpreadsheetApp.getUi().ButtonSet.OK);
}
