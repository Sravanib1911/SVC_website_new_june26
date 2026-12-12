/* ============ SVC Buildathon 2026 — project submission portal ============ */
(function () {
  'use strict';

  var API = '/api/buildathon';
  var MAX_MEMBERS = 5;
  var FIELDS = ['leaderName', 'leaderEmail', 'leaderPhone', 'city', 'state', 'problemStatement', 'projectTitle', 'githubUrl'];

  var $ = function (id) { return document.getElementById(id); };
  var form, cfg = null;
  var state = {
    mode: 'new',
    files: {},          // kind -> [File]
    existing: [],       // update mode: [{kind,name,size}]
    removeKinds: {},    // update mode: optional kinds to delete
    creds: null,        // update mode: {referenceId, email}
    busy: false,
    dirty: false,
    done: false,
  };

  /* ------------------------------ helpers ------------------------------ */

  function fmtSize(b) {
    if (b >= 1048576) { var mb = b / 1048576; return (mb % 1 === 0 || mb >= 10 ? Math.round(mb) : mb.toFixed(1)) + ' MB'; }
    return Math.max(1, Math.round(b / 1024)) + ' KB';
  }
  function fmtDate(iso) {
    try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)); }
    catch (e) { return iso; }
  }
  function extOf(name) { var m = /\.([a-z0-9]+)$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function val(name) {
    var f = form.elements[name];
    if (!f) return '';
    if (f instanceof RadioNodeList) return f.value || '';
    return (f.value || '').trim();
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function api(action, method, body) {
    return fetch(API + '?action=' + action, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
      .catch(function () {
        var e = new Error('Connection problem: we could not reach our server. Please check your internet and try again.');
        e.network = true;
        throw e;
      })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var e = new Error(data.error || 'Something went wrong. Please try again.');
            e.status = res.status; e.data = data;
            throw e;
          }
          return data;
        });
      });
  }

  /* ------------------------------ errors ------------------------------- */

  function fieldBox(name) { return form.querySelector('[data-field="' + name + '"]'); }

  function setFieldError(name, msg) {
    var box = fieldBox(name);
    if (!box) return false;
    box.classList.add('has-error');
    var p = box.querySelector(':scope > .field-error');
    if (!p) { p = el('p', { class: 'field-error' }); box.appendChild(p); }
    p.textContent = msg;
    return true;
  }
  function clearFieldError(name) {
    var box = fieldBox(name);
    if (!box) return;
    box.classList.remove('has-error');
    var p = box.querySelector(':scope > .field-error');
    if (p) p.remove();
  }
  function clearAllErrors() {
    form.querySelectorAll('.has-error').forEach(function (b) { b.classList.remove('has-error'); });
    form.querySelectorAll('[data-field] > .field-error').forEach(function (p) { p.remove(); });
    hideFormError();
  }
  function showFormError(msg, actionLabel, action) {
    var box = $('formError');
    box.textContent = msg;
    if (actionLabel) {
      var b = el('button', { type: 'button', class: 'ml-1 font-semibold underline' }, actionLabel);
      b.addEventListener('click', action);
      box.appendChild(document.createTextNode(' '));
      box.appendChild(b);
    }
    box.classList.remove('hidden');
  }
  function hideFormError() { $('formError').classList.add('hidden'); }

  function focusFirstError() {
    var box = form.querySelector('.has-error') || (!$('formError').classList.contains('hidden') && $('formError'));
    if (!box) return;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var input = box.querySelector && box.querySelector('input:not([type=radio]):not([type=checkbox]), select, textarea');
    if (input) setTimeout(function () { input.focus({ preventScroll: true }); }, 350);
  }

  /* ----------------------------- validation ---------------------------- */

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function phoneOk(v) { var d = v.replace(/\D/g, ''); return /^\+?[\d\s()-]+$/.test(v) && d.length >= 10 && d.length <= 15; }
  function githubOk(v) {
    try {
      var u = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v);
      return /^(www\.)?github\.com$/i.test(u.hostname) && u.pathname.split('/').filter(Boolean).length >= 2;
    } catch (e) { return false; }
  }

  function validate() {
    clearAllErrors();
    var ok = true;
    function bad(name, msg) { setFieldError(name, msg); ok = false; }
    if (!val('leaderName')) bad('leaderName', 'Your name is required.');
    if (!EMAIL_RE.test(val('leaderEmail'))) bad('leaderEmail', 'Enter a valid email address.');
    if (!phoneOk(val('leaderPhone'))) bad('leaderPhone', 'Enter a valid phone number (10–15 digits).');
    if (!val('city')) bad('city', 'City is required.');
    if (!val('state')) bad('state', 'Select your state.');
    var seen = [val('leaderEmail').toLowerCase()];
    readMembers().forEach(function (m, i) {
      if (!m.name) bad('members.' + i + '.name', 'Name is required.');
      if (!EMAIL_RE.test(m.email)) bad('members.' + i + '.email', 'Enter a valid email.');
      else if (seen.indexOf(m.email.toLowerCase()) > -1) bad('members.' + i + '.email', 'Each person needs their own email.');
      if (!phoneOk(m.phone)) bad('members.' + i + '.phone', 'Enter a valid phone number.');
      seen.push(m.email.toLowerCase());
    });
    if (!val('problemStatement')) bad('problemStatement', 'Select a problem statement.');
    if (!val('projectTitle')) bad('projectTitle', 'Project title is required.');
    if (!githubOk(val('githubUrl'))) bad('githubUrl', 'Enter your GitHub repository link, e.g. https://github.com/your-team/your-project');
    var missing = Object.keys(cfg.fileRules).filter(function (k) { return cfg.fileRules[k].required && !currentCount(k); });
    if (missing.length) {
      ok = false;
      showFormError('Please add: ' + missing.map(function (k) { return cfg.fileRules[k].label.toLowerCase(); }).join(' and ') + '.');
    }
    if (!$('confirmBox').checked) bad('confirm', 'Please confirm before submitting.');
    if (!ok) focusFirstError();
    return ok;
  }

  /* ------------------------------ members ------------------------------ */

  function memberCards() { return Array.prototype.slice.call($('membersList').children); }

  function readMembers() {
    return memberCards().map(function (c) {
      return {
        name: c.querySelector('[data-k=name]').value.trim(),
        email: c.querySelector('[data-k=email]').value.trim(),
        phone: c.querySelector('[data-k=phone]').value.trim(),
      };
    });
  }

  function renumberMembers() {
    memberCards().forEach(function (c, i) {
      c.querySelector('.member-head b').textContent = 'Team member ' + (i + 1);
      ['name', 'email', 'phone'].forEach(function (k) {
        var box = c.querySelector('[data-k=' + k + ']').closest('[data-field]');
        box.setAttribute('data-field', 'members.' + i + '.' + k);
        var input = box.querySelector('input');
        input.id = 'm' + i + k;
        box.querySelector('label').setAttribute('for', input.id);
      });
    });
    $('addMember').classList.toggle('hidden', memberCards().length >= MAX_MEMBERS);
  }

  function addMember(m, focus) {
    if (memberCards().length >= MAX_MEMBERS) return;
    m = m || {};
    var card = el('div', { class: 'member-card' });
    var head = el('div', { class: 'member-head' });
    head.appendChild(el('b'));
    var rm = el('button', { type: 'button', class: 'link-btn text-[13px]' }, 'Remove');
    rm.addEventListener('click', function () { card.remove(); state.dirty = true; renumberMembers(); });
    head.appendChild(rm);
    card.appendChild(head);
    var grid = el('div', { class: 'grid sm:grid-cols-3 gap-3' });
    [['name', 'Full name', 'text', 'name', 120], ['email', 'Email', 'email', 'email', 160], ['phone', 'Phone', 'tel', 'tel', 20]].forEach(function (f) {
      var box = el('div', { 'data-field': '' });
      var lab = el('label', { class: 'f-label' }, f[1]);
      lab.appendChild(el('span', { class: 'req' }, '*'));
      box.appendChild(lab);
      var input = el('input', { class: 'f-input', type: f[2], 'data-k': f[0], maxlength: String(f[4]), autocomplete: 'off' });
      if (f[0] === 'email') input.setAttribute('inputmode', 'email');
      if (f[0] === 'phone') input.setAttribute('inputmode', 'tel');
      input.value = m[f[0]] || '';
      box.appendChild(input);
      grid.appendChild(box);
    });
    card.appendChild(grid);
    $('membersList').appendChild(card);
    renumberMembers();
    if (focus) card.querySelector('input').focus();
  }

  /* ------------------------------- files ------------------------------- */

  function currentCount(kind) {
    var n = (state.files[kind] || []).length;
    if (n) return n;
    if (state.mode === 'update' && !state.removeKinds[kind]) {
      return state.existing.filter(function (f) { return f.kind === kind; }).length;
    }
    return 0;
  }

  function renderDropzones() {
    var wrap = $('dropzones');
    wrap.innerHTML = '';
    Object.keys(cfg.fileRules).forEach(function (kind) {
      var r = cfg.fileRules[kind];
      var zone = el('div', { class: 'dropzone', tabindex: '0', role: 'button', 'data-field': 'file-' + kind,
        'aria-label': r.label + ': drop files or press Enter to browse' });
      var input = el('input', { type: 'file', class: 'hidden', accept: r.exts.map(function (e) { return '.' + e; }).join(',') });
      if (r.maxFiles > 1) input.multiple = true;

      var head = el('div', { class: 'dz-head' });
      var txt = el('div');
      var title = el('div', { class: 'dz-title' }, r.label);
      if (r.required) title.appendChild(el('span', { class: 'req' }, '*'));
      txt.appendChild(title);
      txt.appendChild(el('div', { class: 'dz-meta' },
        r.exts.filter(function (e) { return e !== 'jpeg'; }).map(function (e) { return e.toUpperCase(); }).join(', ') +
        ' · max ' + fmtSize(r.maxBytes) + (r.maxFiles > 1 ? ' each · up to ' + r.maxFiles + ' files' : '')));
      head.appendChild(txt);
      head.appendChild(el('span', { class: 'dz-cta' }, r.maxFiles > 1 ? 'Add files' : 'Choose file'));
      zone.appendChild(head);
      zone.appendChild(input);

      var list = el('div', { class: 'dz-files' });
      if (state.mode === 'update' && !(state.files[kind] || []).length && !state.removeKinds[kind]) {
        state.existing.filter(function (f) { return f.kind === kind; }).forEach(function (f) {
          list.appendChild(fileRow(f.name, f.size, 'Current', 'tag-current', null));
        });
      }
      (state.files[kind] || []).forEach(function (f, i) {
        list.appendChild(fileRow(f.name, f.size, state.mode === 'update' ? 'New' : '', 'tag-new', function () {
          state.files[kind].splice(i, 1); renderDropzones();
        }));
      });
      if (state.mode === 'update' && (state.files[kind] || []).length && state.existing.some(function (f) { return f.kind === kind; })) {
        list.appendChild(el('div', { class: 'text-[12.5px] text-ink/55' }, 'These will replace your current ' + r.label.toLowerCase() + '.'));
      }
      zone.appendChild(list);
      zone.appendChild(el('p', { class: 'field-error hidden' }));

      function pick() { input.click(); }
      zone.addEventListener('click', function (e) { if (!e.target.closest('.dz-remove')) pick(); });
      zone.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      input.addEventListener('change', function () { addFiles(kind, input.files); input.value = ''; });
      ['dragenter', 'dragover'].forEach(function (t) {
        zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('is-over'); });
      });
      ['dragleave', 'drop'].forEach(function (t) {
        zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.remove('is-over'); });
      });
      zone.addEventListener('drop', function (e) { addFiles(kind, e.dataTransfer.files); });
      wrap.appendChild(zone);
    });
  }

  function fileRow(name, size, tagText, tagClass, onRemove) {
    var row = el('div', { class: 'dz-file' });
    row.insertAdjacentHTML('beforeend', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" stroke="#1D4EA2" stroke-width="1.6"/><path d="M14 3v5h5" stroke="#1D4EA2" stroke-width="1.6"/></svg>');
    row.appendChild(el('span', { class: 'nm', title: name }, name));
    row.appendChild(el('span', { class: 'sz' }, fmtSize(size)));
    if (tagText) row.appendChild(el('span', { class: 'tag ' + tagClass }, tagText));
    if (onRemove) {
      var b = el('button', { type: 'button', class: 'dz-remove', 'aria-label': 'Remove ' + name });
      b.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      b.addEventListener('click', function (e) { e.stopPropagation(); onRemove(); });
      row.appendChild(b);
    }
    return row;
  }

  function addFiles(kind, fileList) {
    var r = cfg.fileRules[kind];
    var list = state.files[kind] = state.files[kind] || [];
    var problems = [];
    Array.prototype.forEach.call(fileList, function (f) {
      if (r.exts.indexOf(extOf(f.name)) === -1) { problems.push('"' + f.name + '" is not an accepted type.'); return; }
      if (f.size > r.maxBytes) { problems.push('"' + f.name + '" is larger than ' + fmtSize(r.maxBytes) + '.'); return; }
      if (f.size === 0) { problems.push('"' + f.name + '" is empty.'); return; }
      if (r.maxFiles === 1) { list.length = 0; list.push(f); return; }
      if (list.length >= r.maxFiles) { problems.push('Only ' + r.maxFiles + ' files allowed here.'); return; }
      list.push(f);
    });
    state.dirty = true;
    renderDropzones();
    if (problems.length) {
      var p = $('dropzones').querySelector('[data-field="file-' + kind + '"] .field-error');
      if (p) { p.textContent = problems.join(' '); p.classList.remove('hidden'); }
    }
    hideFormError();
  }

  /* ------------------------------ submit ------------------------------- */

  function collectForm() {
    var o = {};
    FIELDS.forEach(function (k) { o[k] = val(k); });
    o.members = readMembers();
    return o;
  }

  function readBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)); };
      r.onerror = function () { reject(new Error('Could not read the file from your device.')); };
      r.readAsDataURL(blob);
    });
  }

  /* Send one file in pieces to Google Drive (via our server); resumes after dropped connections. */
  function uploadOne(uploadId, index, file, chunkSize, onProgress) {
    var offset = 0, failures = 0;
    function next() {
      if (offset >= file.size) return Promise.resolve();
      var end = Math.min(file.size, offset + chunkSize);
      return readBase64(file.slice(offset, end))
        .then(function (data) { return api('chunk', 'POST', { uploadId: uploadId, index: index, offset: offset, data: data }); })
        .then(function (r) {
          failures = 0;
          offset = r.done ? file.size : r.received;
          onProgress(offset);
          return next();
        }, function (err) {
          var retryable = err.network || !err.status || err.status >= 500;
          if (!retryable || ++failures > 4) throw err;
          return wait(1500 * failures).then(next);
        });
    }
    return next();
  }

  function setBusy(on, label) {
    state.busy = on;
    $('submitBtn').disabled = on;
    $('submitBtn').textContent = on ? (label || 'Submitting…') : (state.mode === 'update' ? 'Save Changes' : 'Submit Project');
  }

  function submit(e) {
    e.preventDefault();
    if (state.busy || !validate()) return;

    var payloadForm = collectForm();
    var picked = [];
    Object.keys(state.files).forEach(function (kind) {
      state.files[kind].forEach(function (f) { picked.push({ kind: kind, file: f }); });
    });
    var base = { mode: state.mode, form: payloadForm };
    if (state.mode === 'update') { base.referenceId = state.creds.referenceId; base.email = state.creds.email; }

    setBusy(true, 'Checking details…');
    api('start', 'POST', Object.assign({}, base, {
      files: picked.map(function (p) { return { kind: p.kind, name: p.file.name, size: p.file.size }; }),
    }))
      .then(function (start) {
        if (!start.files.length) return start;
        setBusy(true, 'Uploading…');
        var total = picked.reduce(function (s, p) { return s + p.file.size; }, 0);
        var loaded = picked.map(function () { return 0; });
        $('progressBox').classList.remove('hidden');
        $('progressLabel').textContent = 'Uploading files…';
        var listEl = $('progressList');
        listEl.innerHTML = '';
        var rows = picked.map(function (p) {
          var li = el('li', { class: 'flex justify-between gap-3' });
          li.appendChild(el('span', { class: 'truncate' }, p.file.name));
          var st = el('span', { class: 'flex-none text-ink/45' }, 'waiting');
          li.appendChild(st);
          listEl.appendChild(li);
          return st;
        });
        function paint() {
          var sum = loaded.reduce(function (a, b) { return a + b; }, 0);
          var pct = Math.min(100, Math.round((sum / total) * 100));
          $('progressBar').style.width = pct + '%';
          $('progressPct').textContent = pct + '%';
        }
        var chain = Promise.resolve();
        start.files.forEach(function (u, i) {
          chain = chain.then(function () {
            rows[i].textContent = 'uploading…';
            return uploadOne(start.uploadId, u.index, picked[i].file, start.chunkSize, function (b) {
              loaded[i] = b; paint();
              rows[i].textContent = Math.round((b / picked[i].file.size) * 100) + '%';
            }).then(function () { rows[i].textContent = '✓ uploaded'; rows[i].className = 'flex-none text-[#0f8f74] font-semibold'; });
          });
        });
        return chain.then(function () { $('progressLabel').textContent = 'Saving to Google Drive…'; return start; });
      })
      .then(function (start) {
        setBusy(true, 'Saving…');
        return api('finalize', 'POST', Object.assign({}, base, {
          uploadId: start.uploadId,
          removeKinds: Object.keys(state.removeKinds),
        }));
      })
      .then(showSuccess)
      .catch(function (err) {
        setBusy(false);
        $('progressBox').classList.add('hidden');
        var fields = err.data && err.data.fields;
        if (fields && Object.keys(fields).length) {
          Object.keys(fields).forEach(function (k) { setFieldError(k, fields[k]); });
          showFormError(err.message);
        } else if (err.data && err.data.duplicate) {
          showFormError(err.message, 'Update existing submission →', function () {
            var email = val('leaderEmail');
            switchMode('update');
            $('luEmail').value = email;
          });
        } else {
          showFormError(err.message || 'Something went wrong. Please try again.');
        }
        focusFirstError();
      });
  }

  function showSuccess(r) {
    state.done = true;
    state.dirty = false;
    state.busy = false;
    form.classList.add('hidden');
    $('modeTabs').classList.add('hidden');
    $('lookupForm').classList.add('hidden');
    $('successTitle').textContent = r.mode === 'update' ? 'Submission updated!' : 'Project submitted!';
    $('successText').textContent = r.mode === 'update'
      ? 'Your changes to "' + r.projectTitle + '" have been saved.'
      : 'Thank you, ' + r.leaderName + '. Your project "' + r.projectTitle + '" has been received by SVC.';
    $('successRef').textContent = r.referenceId;
    var dl = $('successSummary');
    dl.innerHTML = '';
    [['Submitted by', r.leaderName], ['Project', r.projectTitle], ['Team size', String(r.memberCount)],
      [r.mode === 'update' ? 'Updated' : 'Submitted', fmtDate(r.mode === 'update' ? r.updatedAt : r.submittedAt)]].forEach(function (p) {
      dl.appendChild(el('dt', { class: 'text-ink/50' }, p[0]));
      dl.appendChild(el('dd', { class: 'text-ink font-medium' }, p[1]));
    });
    var box = $('successBox');
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    box.focus({ preventScroll: true });
  }

  /* ------------------------------- modes ------------------------------- */

  function resetForm() {
    form.reset();
    state.files = {}; state.existing = []; state.removeKinds = {}; state.creds = null; state.dirty = false;
    $('leaderEmail').readOnly = false;
    $('updateBanner').classList.add('hidden');
    $('membersList').innerHTML = '';
    renumberMembers();
    clearAllErrors();
    $('progressBox').classList.add('hidden');
    renderDropzones();
    setBusy(false);
  }

  function switchMode(mode) {
    if (state.busy || !cfg || !cfg.open) return;
    if (state.done) {
      state.done = false;
      $('successBox').classList.add('hidden');
      $('modeTabs').classList.remove('hidden');
    }
    state.mode = mode;
    document.querySelectorAll('.mode-tab').forEach(function (t) {
      var on = t.dataset.mode === mode;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    resetForm();
    $('lookupForm').classList.toggle('hidden', mode !== 'update');
    form.classList.toggle('hidden', mode === 'update');
    $('lookupError').classList.add('hidden');
    if (mode === 'update') setTimeout(function () { $('luRef').focus(); }, 50);
  }

  function lookup(e) {
    e.preventDefault();
    var lf = $('lookupForm');
    var body = { referenceId: lf.referenceId.value.trim().toUpperCase(), email: lf.email.value.trim().toLowerCase() };
    var err = $('lookupError');
    err.classList.add('hidden');
    if (!body.referenceId || !body.email) { err.textContent = 'Please enter your reference ID and email.'; err.classList.remove('hidden'); return; }
    var btn = $('lookupBtn');
    btn.disabled = true; btn.textContent = 'Loading…';
    api('lookup', 'POST', body)
      .then(function (r) {
        var s = r.submission;
        resetForm();
        state.mode = 'update';
        state.creds = body;
        state.existing = s.files || [];
        ['leaderName', 'leaderEmail', 'leaderPhone', 'city', 'projectTitle', 'githubUrl'].forEach(function (k) { form.elements[k].value = s[k] || ''; });
        form.elements.state.value = s.state || '';
        var ps = form.querySelector('input[name=problemStatement][value="' + s.problemStatement + '"]');
        if (ps) ps.checked = true;
        (s.members || []).forEach(function (m) { addMember(m); });
        $('leaderEmail').readOnly = true;
        var banner = $('updateBanner');
        banner.textContent = '';
        banner.appendChild(el('b', {}, 'Editing submission ' + s.referenceId));
        banner.appendChild(document.createTextNode(' · submitted ' + fmtDate(s.submittedAt) +
          (s.updateCount ? ' · updated ' + s.updateCount + ' time(s)' : '') + '. Change anything, add new files to replace the current ones, then save.'));
        banner.classList.remove('hidden');
        lf.classList.add('hidden');
        form.classList.remove('hidden');
        renderDropzones();
        setBusy(false);
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
      .catch(function (e2) { err.textContent = e2.message; err.classList.remove('hidden'); })
      .finally(function () { btn.disabled = false; btn.textContent = 'Load my submission'; });
  }

  /* ------------------------------- config ------------------------------ */

  function renderStatus() {
    var pill = $('portalStatus');
    var dot = '<span class="w-2 h-2 rounded-full ' + (cfg.open ? 'bg-mint pulse-dot' : 'bg-amber-400') + '"></span> ';
    var text;
    if (cfg.open) text = cfg.deadline ? 'Submissions open · closes ' + fmtDate(cfg.deadline) : 'Submissions are open';
    else if (cfg.deadline && new Date(cfg.deadline) < new Date()) text = 'Submissions closed on ' + fmtDate(cfg.deadline);
    else text = 'Submissions are currently closed';
    pill.innerHTML = dot;
    pill.appendChild(document.createTextNode(text));

    if (!cfg.open) {
      var closed = $('closedBox');
      closed.textContent = text + '. If you believe this is a mistake, please contact contact@svctechai.com.';
      closed.classList.remove('hidden');
      $('modeTabs').classList.add('hidden');
      form.classList.add('hidden');
    }
    if (!cfg.allowUpdates) {
      var upd = document.querySelector('.mode-tab[data-mode="update"]');
      if (upd) upd.classList.add('hidden');
    }
  }

  function renderLimits() {
    var ul = $('limitsList');
    ul.innerHTML = '';
    Object.keys(cfg.fileRules).forEach(function (k) {
      var r = cfg.fileRules[k];
      var li = el('li', { class: 'flex flex-col' });
      li.appendChild(el('span', { class: 'font-medium text-ink' }, r.label + (r.required ? ' *' : '')));
      li.appendChild(el('span', { class: 'text-ink/55 text-[12.5px]' },
        r.exts.filter(function (e) { return e !== 'jpeg'; }).map(function (e) { return e.toUpperCase(); }).join('/') + ' · ' + fmtSize(r.maxBytes) +
        (r.maxFiles > 1 ? ' each · up to ' + r.maxFiles : '')));
      ul.appendChild(li);
    });
  }

  /* -------------------------------- init ------------------------------- */

  function init() {
    form = $('subForm');
    if (!form) return;

    form.addEventListener('submit', submit);
    form.addEventListener('input', function (e) {
      state.dirty = true;
      var box = e.target.closest('[data-field]');
      if (box) clearFieldError(box.dataset.field);
    });
    form.addEventListener('change', function (e) {
      state.dirty = true;
      if (e.target.name === 'problemStatement') clearFieldError('problemStatement');
      if (e.target.id === 'confirmBox') clearFieldError('confirm');
      if (e.target.id === 'state') clearFieldError('state');
    });
    form.querySelectorAll('[data-autoscheme]').forEach(function (i) {
      i.addEventListener('blur', function () {
        var v = i.value.trim();
        if (v && !/^https?:\/\//i.test(v)) i.value = 'https://' + v;
      });
    });
    $('addMember').addEventListener('click', function () { addMember(null, true); });
    document.querySelectorAll('.mode-tab').forEach(function (t) {
      t.addEventListener('click', function () { switchMode(t.dataset.mode); });
    });
    document.querySelectorAll('[data-open-update]').forEach(function (a) {
      a.addEventListener('click', function () { switchMode('update'); });
    });
    $('lookupForm').addEventListener('submit', lookup);
    $('copyRef').addEventListener('click', function () {
      var ref = $('successRef').textContent;
      (navigator.clipboard ? navigator.clipboard.writeText(ref) : Promise.reject()).then(function () {
        $('copyRef').textContent = 'Copied ✓';
      }).catch(function () { $('copyRef').textContent = 'Select and copy the ID above'; });
    });
    window.addEventListener('beforeunload', function (e) {
      if ((state.dirty || state.busy) && !state.done) { e.preventDefault(); e.returnValue = ''; }
    });

    api('config', 'GET')
      .then(function (c) {
        cfg = c;
        renderStatus();
        renderLimits();
        renderDropzones();
        renumberMembers();
        if (location.hash === '#update' && cfg.open && cfg.allowUpdates) switchMode('update');
      })
      .catch(function (err) {
        $('portalStatus').textContent = 'Could not load the submission portal.';
        var closed = $('closedBox');
        closed.textContent = (err.status === 503 ? 'The submission portal is not available yet. ' : err.message + ' ') + 'Please refresh the page in a minute.';
        closed.classList.remove('hidden');
        $('modeTabs').classList.add('hidden');
        form.classList.add('hidden');
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
