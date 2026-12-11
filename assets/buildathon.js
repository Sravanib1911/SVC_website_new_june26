/* ============ SVC Buildathon 2026 — project submission portal ============ */
(function () {
  'use strict';

  var API = '/api/buildathon';
  var STEPS = 5;
  var STEP_FIELDS = {
    1: ['teamId', 'teamName', 'leaderName', 'leaderEmail', 'leaderPhone', 'organization', 'memberCount', 'members'],
    2: ['problemStatement', 'focusArea', 'projectTitle', 'description', 'technologies', 'aiModels'],
    3: ['githubUrl', 'liveUrl', 'demoVideoUrl'],
    4: ['files'],
    5: ['confirm'],
  };
  var LABELS = {
    teamId: 'Team ID', teamName: 'Team Name', leaderName: 'Team Leader', leaderEmail: 'Leader Email', leaderPhone: 'Leader Phone',
    organization: 'College / Organization', memberCount: 'No. of Members', members: 'Team Members',
    problemStatement: 'Problem Statement', focusArea: 'Focus Area', projectTitle: 'Project Title', description: 'Description',
    technologies: 'Technologies', aiModels: 'AI/ML Models / APIs', githubUrl: 'GitHub Repository', liveUrl: 'Live Project URL',
    demoVideoUrl: 'Demo Video URL',
  };

  var $ = function (id) { return document.getElementById(id); };
  var form, cfg = null;
  var state = {
    mode: 'new',
    step: 1,
    files: {},          // kind -> [File]
    existing: [],       // update mode: [{kind,name,size}]
    removeKinds: {},    // update mode: optional kinds to delete
    creds: null,        // update mode: {referenceId, email}
    original: null,     // update mode: loaded submission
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
    try {
      return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
    } catch (e) { return iso; }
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
    if (!box) return;
    box.classList.add('has-error');
    var p = box.querySelector('.field-error');
    if (!p) { p = el('p', { class: 'field-error' }); box.appendChild(p); }
    p.textContent = msg;
  }
  function clearFieldError(name) {
    var box = fieldBox(name);
    if (!box) return;
    box.classList.remove('has-error');
    var p = box.querySelector('.field-error');
    if (p) p.remove();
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
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function hideFormError() { $('formError').classList.add('hidden'); }

  /* ----------------------------- validation ---------------------------- */

  function isUrl(v) {
    try { var u = new URL(v); return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.indexOf('.') > -1; } catch (e) { return false; }
  }
  function isGithub(v) {
    try { var u = new URL(v); return /^(www\.)?github\.com$/i.test(u.hostname) && u.pathname.split('/').filter(Boolean).length >= 2; } catch (e) { return false; }
  }

  var CHECKS = {
    teamId: function (v) { return /^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(v.toUpperCase().replace(/\s+/g, '')) ? '' : 'Enter your Team ID (letters, numbers, - or _).'; },
    teamName: function (v) { return v ? '' : 'Team name is required.'; },
    leaderName: function (v) { return v ? '' : 'Team leader name is required.'; },
    leaderEmail: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? '' : 'Enter a valid email address.'; },
    leaderPhone: function (v) { var d = v.replace(/\D/g, ''); return /^\+?[\d\s()-]+$/.test(v) && d.length >= 10 && d.length <= 15 ? '' : 'Enter a valid phone number (10–15 digits).'; },
    problemStatement: function (v) { return v ? '' : 'Select a problem statement.'; },
    projectTitle: function (v) { return v ? '' : 'Project title is required.'; },
    description: function (v) { return v.length >= 30 ? '' : 'Describe your project in at least 30 characters.'; },
    githubUrl: function (v) { return isGithub(v) ? '' : 'Enter a GitHub repository URL, e.g. https://github.com/team/project'; },
    liveUrl: function (v) { return !v || isUrl(v) ? '' : 'Enter a valid URL starting with https://'; },
    demoVideoUrl: function (v) { return !v || isUrl(v) ? '' : 'Enter a valid URL starting with https://'; },
    files: function () {
      var missing = Object.keys(cfg.fileRules).filter(function (k) {
        return cfg.fileRules[k].required && !currentCount(k);
      });
      return missing.length ? 'Please add: ' + missing.map(function (k) { return cfg.fileRules[k].label; }).join(', ') + '.' : '';
    },
    confirm: function () { return $('confirmBox').checked ? '' : 'Please confirm before submitting.'; },
  };

  function validateStep(n) {
    var firstBad = null;
    STEP_FIELDS[n].forEach(function (name) {
      clearFieldError(name);
      var check = CHECKS[name];
      if (!check) return;
      var msg = check(val(name));
      if (msg) {
        if (name === 'files') showFormError(msg);
        else setFieldError(name, msg);
        if (!firstBad) firstBad = name;
      }
    });
    if (firstBad && firstBad !== 'files') {
      var box = fieldBox(firstBad);
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var input = box.querySelector('input:not([type=radio]):not([type=checkbox]), textarea, select');
      if (input) setTimeout(function () { input.focus({ preventScroll: true }); }, 300);
    }
    return !firstBad;
  }

  /* ------------------------------- steps ------------------------------- */

  function showStep(n) {
    state.step = n;
    form.querySelectorAll('.step').forEach(function (s) { s.classList.toggle('hidden', Number(s.dataset.step) !== n); });
    form.querySelectorAll('[data-step-dot]').forEach(function (d) {
      var i = Number(d.dataset.stepDot);
      d.classList.toggle('is-current', i === n);
      d.classList.toggle('is-done', i < n);
    });
    $('prevBtn').classList.toggle('invisible', n === 1);
    $('nextBtn').classList.toggle('hidden', n === STEPS);
    $('submitBtn').classList.toggle('hidden', n !== STEPS);
    $('submitBtn').textContent = state.mode === 'update' ? 'Save Changes' : 'Submit Project';
    $('stepCount').textContent = 'Step ' + n + ' of ' + STEPS;
    hideFormError();
    if (n === STEPS) renderReview();
    var top = $('submit').getBoundingClientRect().top + window.scrollY - 70;
    if (window.scrollY > top) window.scrollTo({ top: top, behavior: 'smooth' });
  }

  /* ---------------------------- problem areas -------------------------- */

  function updateFocusAreas() {
    var ps = (cfg.problemStatements || []).filter(function (p) { return p.id === val('problemStatement'); })[0];
    var sel = $('focusArea');
    var current = sel.value;
    sel.innerHTML = '';
    if (!ps) { sel.appendChild(el('option', { value: '' }, 'Choose a problem statement first')); sel.disabled = true; return; }
    sel.disabled = false;
    sel.appendChild(el('option', { value: '' }, 'Select a focus area'));
    ps.areas.forEach(function (a) { sel.appendChild(el('option', { value: a }, a)); });
    if (ps.areas.indexOf(current) > -1) sel.value = current;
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
      else title.appendChild(el('span', { class: 'opt-hint' }, ' (optional)'));
      txt.appendChild(title);
      txt.appendChild(el('div', { class: 'dz-meta' },
        r.exts.filter(function (e) { return e !== 'jpeg'; }).map(function (e) { return e.toUpperCase(); }).join(', ') +
        ' · max ' + fmtSize(r.maxBytes) + (r.maxFiles > 1 ? ' each · up to ' + r.maxFiles + ' files' : '')));
      head.appendChild(txt);
      head.appendChild(el('span', { class: 'dz-cta' }, r.maxFiles > 1 ? 'Add files' : 'Choose file'));
      zone.appendChild(head);
      zone.appendChild(input);

      var list = el('div', { class: 'dz-files' });
      // Existing (update mode)
      if (state.mode === 'update' && !(state.files[kind] || []).length && !state.removeKinds[kind]) {
        state.existing.filter(function (f) { return f.kind === kind; }).forEach(function (f) {
          list.appendChild(fileRow(f.name, f.size, 'Current', 'tag-current', r.required ? null : function () {
            state.removeKinds[kind] = true; state.dirty = true; renderDropzones();
          }));
        });
      }
      (state.files[kind] || []).forEach(function (f, i) {
        list.appendChild(fileRow(f.name, f.size, state.mode === 'update' ? 'New' : '', 'tag-new', function () {
          state.files[kind].splice(i, 1); renderDropzones();
        }));
      });
      if (state.mode === 'update' && state.removeKinds[kind] && !(state.files[kind] || []).length) {
        var undo = el('div', { class: 'text-[12.5px] text-ink/55' }, 'Current file(s) will be removed. ');
        var ub = el('button', { type: 'button', class: 'link-btn' }, 'Undo');
        ub.addEventListener('click', function (e) { e.stopPropagation(); delete state.removeKinds[kind]; renderDropzones(); });
        undo.appendChild(ub);
        list.appendChild(undo);
      }
      if (state.mode === 'update' && (state.files[kind] || []).length && state.existing.some(function (f) { return f.kind === kind; })) {
        list.appendChild(el('div', { class: 'text-[12.5px] text-ink/55' }, 'The new file(s) will replace your current ' + r.label.toLowerCase() + '.'));
      }
      zone.appendChild(list);
      var err = el('p', { class: 'field-error hidden' });
      zone.appendChild(err);

      function pick() { input.click(); }
      zone.addEventListener('click', function (e) { if (!e.target.closest('.dz-remove, .link-btn')) pick(); });
      zone.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      input.addEventListener('change', function () { addFiles(kind, input.files, err); input.value = ''; });
      ['dragenter', 'dragover'].forEach(function (t) {
        zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('is-over'); });
      });
      ['dragleave', 'drop'].forEach(function (t) {
        zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.remove('is-over'); });
      });
      zone.addEventListener('drop', function (e) { addFiles(kind, e.dataTransfer.files, err); });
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

  function addFiles(kind, fileList, errEl) {
    var r = cfg.fileRules[kind];
    var list = state.files[kind] = state.files[kind] || [];
    var problems = [];
    Array.prototype.forEach.call(fileList, function (f) {
      var ext = extOf(f.name);
      if (r.exts.indexOf(ext) === -1) { problems.push('"' + f.name + '" is not an accepted type.'); return; }
      if (f.size > r.maxBytes) { problems.push('"' + f.name + '" is larger than ' + fmtSize(r.maxBytes) + '.'); return; }
      if (f.size === 0) { problems.push('"' + f.name + '" is empty.'); return; }
      if (r.maxFiles === 1) { list.length = 0; list.push(f); return; }
      if (list.length >= r.maxFiles) { problems.push('Only ' + r.maxFiles + ' files allowed here.'); return; }
      list.push(f);
    });
    if (list.length) delete state.removeKinds[kind];
    state.dirty = true;
    renderDropzones();
    if (problems.length) {
      var zone = $('dropzones').querySelector('[data-field="file-' + kind + '"] .field-error');
      if (zone) { zone.textContent = problems.join(' '); zone.classList.remove('hidden'); }
    }
    hideFormError();
  }

  /* ------------------------------- review ------------------------------ */

  function renderReview() {
    var box = $('reviewBox');
    box.innerHTML = '';
    var psObj = (cfg.problemStatements || []).filter(function (p) { return p.id === val('problemStatement'); })[0];
    var sections = [
      { title: 'Team information', step: 1, keys: STEP_FIELDS[1] },
      { title: 'Project information', step: 2, keys: STEP_FIELDS[2] },
      { title: 'Project links', step: 3, keys: STEP_FIELDS[3] },
    ];
    sections.forEach(function (s) {
      var card = el('div', { class: 'rv-card' });
      var head = el('div', { class: 'rv-head' });
      head.appendChild(el('h3', {}, s.title));
      var edit = el('button', { type: 'button', class: 'rv-edit' }, 'Edit');
      edit.addEventListener('click', function () { showStep(s.step); });
      head.appendChild(edit);
      card.appendChild(head);
      var dl = el('dl', { class: 'rv-grid' });
      s.keys.forEach(function (k) {
        var v = val(k);
        if (k === 'teamId') v = v.toUpperCase();
        if (k === 'problemStatement' && psObj) v = psObj.id + ' – ' + psObj.title;
        dl.appendChild(el('dt', {}, LABELS[k]));
        dl.appendChild(el('dd', {}, v || '—'));
      });
      card.appendChild(dl);
      box.appendChild(card);
    });
    var fc = el('div', { class: 'rv-card' });
    var fh = el('div', { class: 'rv-head' });
    fh.appendChild(el('h3', {}, 'Files'));
    var fe = el('button', { type: 'button', class: 'rv-edit' }, 'Edit');
    fe.addEventListener('click', function () { showStep(4); });
    fh.appendChild(fe);
    fc.appendChild(fh);
    var fdl = el('dl', { class: 'rv-grid' });
    Object.keys(cfg.fileRules).forEach(function (kind) {
      var names = (state.files[kind] || []).map(function (f) { return f.name + ' (' + fmtSize(f.size) + ')' + (state.mode === 'update' ? ' · new' : ''); });
      if (!names.length && state.mode === 'update' && !state.removeKinds[kind]) {
        names = state.existing.filter(function (f) { return f.kind === kind; }).map(function (f) { return f.name + ' · unchanged'; });
      }
      fdl.appendChild(el('dt', {}, cfg.fileRules[kind].label));
      fdl.appendChild(el('dd', {}, names.join('\n') || '—'));
    });
    fc.appendChild(fdl);
    box.appendChild(fc);
  }

  /* ------------------------------ submit ------------------------------- */

  function collectForm() {
    var o = {};
    [1, 2, 3].forEach(function (n) { STEP_FIELDS[n].forEach(function (k) { o[k] = val(k); }); });
    o.teamId = o.teamId.toUpperCase().replace(/\s+/g, '');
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
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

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
    ['submitBtn', 'prevBtn'].forEach(function (id) { $(id).disabled = on; });
    $('submitBtn').textContent = on ? (label || 'Submitting…') : (state.mode === 'update' ? 'Save Changes' : 'Submit Project');
  }

  function submit(e) {
    e.preventDefault();
    if (state.busy || state.step !== STEPS) return;
    if (!validateStep(5)) return;
    for (var n = 1; n <= 4; n++) { if (!validateStep(n)) { showStep(n); validateStep(n); return; } }
    hideFormError();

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
        var box = $('progressBox'), listEl = $('progressList');
        box.classList.remove('hidden');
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
          var target = null;
          Object.keys(fields).forEach(function (k) {
            setFieldError(k, fields[k]);
            for (var s = 1; s <= 3 && !target; s++) if (STEP_FIELDS[s].indexOf(k) > -1) target = s;
          });
          if (target) { showStep(target); Object.keys(fields).forEach(function (k) { setFieldError(k, fields[k]); }); }
          showFormError(err.message);
          return;
        }
        if (err.data && err.data.duplicate) {
          showFormError(err.message, 'Update existing submission →', function () { switchMode('update'); $('luTeamId').value = val('teamId').toUpperCase(); });
          return;
        }
        showFormError(err.message || 'Something went wrong. Please try again.');
      });
  }

  function showSuccess(r) {
    state.done = true;
    state.dirty = false;
    form.classList.add('hidden');
    $('modeTabs').classList.add('hidden');
    $('lookupForm').classList.add('hidden');
    var box = $('successBox');
    $('successTitle').textContent = r.mode === 'update' ? 'Submission updated!' : 'Project submitted!';
    $('successText').textContent = r.mode === 'update'
      ? 'Your changes to "' + r.projectTitle + '" have been saved.'
      : 'Thank you, ' + r.teamName + '. Your project "' + r.projectTitle + '" has been received by SVC.';
    $('successRef').textContent = r.referenceId;
    var dl = $('successSummary');
    dl.innerHTML = '';
    [['Team ID', r.teamId], ['Team', r.teamName], ['Project', r.projectTitle],
      [r.mode === 'update' ? 'Updated' : 'Submitted', fmtDate(r.mode === 'update' ? r.updatedAt : r.submittedAt)]].forEach(function (p) {
      dl.appendChild(el('dt', { class: 'text-ink/50' }, p[0]));
      dl.appendChild(el('dd', { class: 'text-ink font-medium' }, p[1]));
    });
    box.classList.remove('hidden');
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    box.focus({ preventScroll: true });
  }

  /* ------------------------------- modes ------------------------------- */

  function resetForm() {
    form.reset();
    state.files = {}; state.existing = []; state.removeKinds = {}; state.creds = null; state.original = null; state.dirty = false;
    $('teamId').readOnly = false;
    $('updateBanner').classList.add('hidden');
    form.querySelectorAll('.has-error').forEach(function (b) { b.classList.remove('has-error'); });
    form.querySelectorAll('.field-error').forEach(function (p) { p.remove(); });
    updateFocusAreas();
    $('descCount').textContent = '0';
    renderDropzones();
    showStep(1);
  }

  function switchMode(mode) {
    if (state.busy || !cfg || !cfg.open) return;
    if (state.done) {
      state.done = false;
      $('successBox').classList.add('hidden');
      $('modeTabs').classList.remove('hidden');
      $('progressBox').classList.add('hidden');
    }
    state.mode = mode;
    document.querySelectorAll('.mode-tab').forEach(function (t) {
      var on = t.dataset.mode === mode;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    resetForm();
    state.mode = mode;
    $('lookupForm').classList.toggle('hidden', mode !== 'update');
    form.classList.toggle('hidden', mode === 'update');
    $('lookupError').classList.add('hidden');
    if (mode === 'update') setTimeout(function () { $('luTeamId').focus(); }, 50);
  }

  function lookup(e) {
    e.preventDefault();
    var lf = $('lookupForm');
    var body = { teamId: lf.teamId.value.trim().toUpperCase(), referenceId: lf.referenceId.value.trim().toUpperCase(), email: lf.email.value.trim().toLowerCase() };
    var err = $('lookupError');
    err.classList.add('hidden');
    if (!body.teamId || !body.referenceId || !body.email) { err.textContent = 'Please fill in all three fields.'; err.classList.remove('hidden'); return; }
    var btn = $('lookupBtn');
    btn.disabled = true; btn.textContent = 'Loading…';
    api('lookup', 'POST', body)
      .then(function (r) {
        var s = r.submission;
        state.mode = 'update';
        state.creds = { referenceId: body.referenceId, email: body.email };
        state.original = s;
        state.existing = s.files || [];
        state.removeKinds = {};
        state.files = {};
        ['teamId', 'teamName', 'leaderName', 'leaderEmail', 'leaderPhone', 'organization', 'members', 'projectTitle', 'description',
          'technologies', 'aiModels', 'githubUrl', 'liveUrl', 'demoVideoUrl'].forEach(function (k) { if (form.elements[k]) form.elements[k].value = s[k] || ''; });
        form.elements.memberCount.value = s.memberCount ? String(s.memberCount) : '';
        var ps = form.querySelector('input[name=problemStatement][value="' + s.problemStatement + '"]');
        if (ps) ps.checked = true;
        updateFocusAreas();
        $('focusArea').value = s.focusArea || '';
        $('descCount').textContent = String((s.description || '').length);
        $('teamId').readOnly = true;
        var banner = $('updateBanner');
        banner.textContent = '';
        banner.appendChild(el('b', {}, 'Editing submission ' + s.referenceId));
        banner.appendChild(document.createTextNode(' · submitted ' + fmtDate(s.submittedAt) +
          (s.updateCount ? ' · updated ' + s.updateCount + ' time(s)' : '') + '. Change anything, add new files to replace old ones, then save.'));
        banner.classList.remove('hidden');
        lf.classList.add('hidden');
        form.classList.remove('hidden');
        renderDropzones();
        showStep(1);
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

    var closed = $('closedBox');
    if (!cfg.open) {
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
        r.exts.filter(function (e) { return e !== 'jpeg'; }).map(function (e) { return e.toUpperCase(); }).join('/') + ' · ' + fmtSize(r.maxBytes)));
      ul.appendChild(li);
    });
  }

  /* -------------------------------- init ------------------------------- */

  function init() {
    form = $('subForm');
    if (!form) return;

    $('nextBtn').addEventListener('click', function () {
      if (validateStep(state.step)) showStep(Math.min(STEPS, state.step + 1));
    });
    $('prevBtn').addEventListener('click', function () { if (!state.busy) showStep(Math.max(1, state.step - 1)); });
    form.addEventListener('submit', submit);
    form.addEventListener('input', function (e) {
      state.dirty = true;
      var box = e.target.closest('[data-field]');
      if (box) clearFieldError(box.dataset.field);
      if (e.target.id === 'description') $('descCount').textContent = String(e.target.value.length);
    });
    form.addEventListener('change', function (e) {
      state.dirty = true;
      if (e.target.name === 'problemStatement') { updateFocusAreas(); clearFieldError('problemStatement'); }
      if (e.target.id === 'confirmBox') clearFieldError('confirm');
    });
    // Enter in a text field moves to the next step instead of submitting early
    form.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && state.step < STEPS) { e.preventDefault(); $('nextBtn').click(); }
    });
    form.querySelectorAll('[data-autoscheme]').forEach(function (i) {
      i.addEventListener('blur', function () {
        var v = i.value.trim();
        if (v && !/^https?:\/\//i.test(v)) i.value = 'https://' + v;
      });
    });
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
        updateFocusAreas();
        showStep(1);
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
