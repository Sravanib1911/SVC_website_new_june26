/* ============ SVC Buildathon 2026 — admin dashboard ============ */
(function () {
  'use strict';

  var API = '/api/buildathon-admin';
  var STATUS_LABEL = { submitted: 'Submitted', under_review: 'Under Review', shortlisted: 'Shortlisted', rejected: 'Rejected' };
  var $ = function (id) { return document.getElementById(id); };
  var all = [];
  var current = null; // submission open in the detail modal

  /* ------------------------------ helpers ------------------------------ */

  function api(action, method, body, params) {
    var url = API + '?action=' + action + (params || '');
    var headers = { 'X-SVC-Admin': '1' };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(url, { method: method || 'GET', headers: headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' })
      .catch(function () { throw new Error('Connection problem. Please check your internet and try again.'); })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (res.status === 401 && action !== 'login') { showLogin(); }
          if (!res.ok) { var e = new Error(data.error || 'Request failed.'); e.status = res.status; throw e; }
          return data;
        });
      });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function safeUrl(u) {
    try { var x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch (e) { return null; }
  }
  function extLink(url, label) {
    var href = safeUrl(url);
    if (!href) return el('span', 'text-ink/35', '—');
    var a = el('a', 'link-btn', label || url);
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  }
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function badge(status) { return el('span', 'badge st-' + status, STATUS_LABEL[status] || status); }

  /* ------------------------------- views ------------------------------- */

  function showLogin() {
    $('loginView').classList.remove('hidden');
    $('dashView').classList.add('hidden');
    $('topActions').classList.add('hidden');
    closeModals();
  }
  function showDash(email) {
    $('loginView').classList.add('hidden');
    $('dashView').classList.remove('hidden');
    $('topActions').classList.remove('hidden');
    $('whoami').textContent = email;
    $('whoami').classList.remove('hidden');
    load();
    loadPortalLine();
  }

  function load() {
    $('refreshBtn').textContent = 'Loading…';
    return api('list').then(function (d) {
      all = d.submissions || [];
      renderStats(d.stats);
      renderRows();
    }).catch(function (e) { if (e.status !== 401) alert(e.message); })
      .finally(function () { $('refreshBtn').textContent = '↻ Refresh'; });
  }

  function loadPortalLine() {
    api('settings').then(function (d) {
      var s = d.settings;
      var line = s.acceptingNow ? 'Portal is OPEN' : 'Portal is CLOSED';
      line += s.deadline ? ' · deadline ' + fmtDate(s.deadline) : ' · no deadline set';
      line += s.allowUpdates ? ' · updates allowed' : ' · updates disabled';
      $('portalLine').textContent = line;
    }).catch(function () {});
  }

  function renderStats(st) {
    var box = $('stats');
    box.innerHTML = '';
    [
      ['Total submissions', st.total],
      ['PS01 · Education', st.byProblem.PS01 || 0],
      ['PS02 · Business', st.byProblem.PS02 || 0],
      ['Under review', st.byStatus.under_review || 0],
      ['Shortlisted', st.byStatus.shortlisted || 0],
      ['Rejected', st.byStatus.rejected || 0],
    ].forEach(function (p) {
      var c = el('div', 'stat');
      c.appendChild(el('div', 'k', p[0]));
      c.appendChild(el('div', 'v', String(p[1])));
      box.appendChild(c);
    });
  }

  function filtered() {
    var q = $('q').value.trim().toLowerCase();
    var ps = $('fPs').value, st = $('fStatus').value;
    return all.filter(function (s) {
      if (ps && s.problemStatement !== ps) return false;
      if (st && s.status !== st) return false;
      if (q && s.teamId.toLowerCase().indexOf(q) === -1 && s.teamName.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function renderRows() {
    var list = filtered();
    var tb = $('rows');
    tb.innerHTML = '';
    list.forEach(function (s) {
      var tr = el('tr');
      var td = function (child) { var c = el('td'); if (typeof child === 'string') c.textContent = child; else if (child) c.appendChild(child); tr.appendChild(c); return c; };
      var when = td(fmtDate(s.createdAt)); when.className = 'whitespace-nowrap text-ink/70';
      if (s.updateCount) when.appendChild(el('div', 'text-[11.5px] text-ink/45', 'updated ' + s.updateCount + '×'));
      td(el('span', 'font-semibold', s.teamId));
      var team = td(s.teamName); team.appendChild(el('div', 'text-[12px] text-ink/50', s.leaderName));
      td(s.problemStatement);
      var proj = td(s.projectTitle); proj.className = 'max-w-[260px]';
      var links = el('div', 'flex flex-col gap-1 whitespace-nowrap');
      links.appendChild(extLink(s.githubUrl, 'GitHub ↗'));
      if (s.liveUrl) links.appendChild(extLink(s.liveUrl, 'Live ↗'));
      td(links);
      td(badge(s.status));
      var view = el('button', 'btn btn-outline text-[13px] px-3 py-1.5 rounded-lg', 'View');
      view.type = 'button';
      view.addEventListener('click', function () { openDetail(s.id); });
      td(view);
      tb.appendChild(tr);
    });
    $('emptyState').classList.toggle('hidden', list.length > 0);
    $('countLine').textContent = list.length + ' of ' + all.length + ' shown · newest first';
  }

  /* ------------------------------ detail ------------------------------- */

  function row(dl, label, value) {
    dl.appendChild(el('dt', 'text-ink/50', label));
    var dd = el('dd', 'text-ink whitespace-pre-wrap break-words');
    if (value instanceof Node) dd.appendChild(value); else dd.textContent = value || '—';
    dl.appendChild(dd);
  }

  function openDetail(id) {
    var modal = $('detailModal');
    $('dTitle').textContent = 'Loading…';
    $('dRef').textContent = ''; $('dSub').textContent = '';
    $('dBody').innerHTML = '';
    $('dSaved').classList.add('hidden');
    modal.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    api('detail', 'GET', null, '&id=' + encodeURIComponent(id)).then(function (d) {
      var s = current = d.submission;
      $('dRef').textContent = s.referenceId + ' · ' + s.teamId;
      $('dTitle').textContent = s.projectTitle;
      $('dSub').textContent = s.teamName + ' · submitted ' + fmtDate(s.createdAt) + (s.updateCount ? ' · last updated ' + fmtDate(s.updatedAt) : '');
      $('dStatus').value = s.status;
      $('dNotes').value = s.adminNotes || '';

      var body = $('dBody');
      var sec = function (title) {
        var w = el('section');
        w.appendChild(el('h3', 'font-display font-semibold text-ink text-[15px] mb-2', title));
        var dl = el('dl', 'rv-grid');
        w.appendChild(dl);
        body.appendChild(w);
        return dl;
      };
      var t = sec('Team');
      row(t, 'Team leader', s.leaderName);
      var mail = el('a', 'link-btn', s.leaderEmail); mail.href = 'mailto:' + s.leaderEmail; row(t, 'Email', mail);
      var tel = el('a', 'link-btn', s.leaderPhone); tel.href = 'tel:' + s.leaderPhone.replace(/[^\d+]/g, ''); row(t, 'Phone', tel);
      row(t, 'College / Organization', s.organization);
      row(t, 'No. of members', s.memberCount ? String(s.memberCount) : '');
      row(t, 'Members', s.members);

      var p = sec('Project');
      row(p, 'Problem statement', s.problemStatement + ' – ' + s.problemTitle);
      row(p, 'Focus area', s.focusArea);
      row(p, 'Description', s.description);
      row(p, 'Technologies', s.technologies);
      row(p, 'AI/ML models / APIs', s.aiModels);

      var l = sec('Links');
      row(l, 'GitHub', extLink(s.githubUrl));
      row(l, 'Live project', s.liveUrl ? extLink(s.liveUrl) : '');
      row(l, 'Demo video', s.demoVideoUrl ? extLink(s.demoVideoUrl) : '');

      var fw = el('section');
      fw.appendChild(el('h3', 'font-display font-semibold text-ink text-[15px] mb-2', 'Files'));
      fw.appendChild(el('p', 'text-[12px] text-ink/45 mb-2', 'Links are private and expire in 10 minutes. Reopen this panel for fresh links.'));
      var ul = el('div', 'space-y-2');
      s.files.forEach(function (f) {
        var r = el('div', 'dz-file');
        var nm = el('span', 'nm'); nm.appendChild(el('b', 'font-semibold', f.kindLabel + ': ')); nm.appendChild(document.createTextNode(f.name));
        nm.title = f.name;
        r.appendChild(nm);
        r.appendChild(el('span', 'sz', fmtSize(f.size)));
        if (f.previewUrl) { var pv = el('a', 'link-btn text-[13px]', 'Preview'); pv.href = f.previewUrl; pv.target = '_blank'; pv.rel = 'noopener'; r.appendChild(pv); }
        var dlA = el('a', 'link-btn text-[13px]', 'Download'); dlA.href = f.downloadUrl; dlA.rel = 'noopener'; r.appendChild(dlA);
        ul.appendChild(r);
      });
      if (!s.files.length) ul.appendChild(el('p', 'text-ink/45', 'No files.'));
      fw.appendChild(ul);
      body.appendChild(fw);
    }).catch(function (e) { $('dTitle').textContent = e.message; });
  }

  function saveStatus() {
    if (!current) return;
    var btn = $('dSave');
    btn.disabled = true; btn.textContent = 'Saving…';
    api('status', 'POST', { id: current.id, status: $('dStatus').value, notes: $('dNotes').value })
      .then(function (d) {
        $('dSaved').classList.remove('hidden');
        all = all.map(function (s) { return s.id === d.submission.id ? d.submission : s; });
        renderRows();
        load();
      })
      .catch(function (e) { alert(e.message); })
      .finally(function () { btn.disabled = false; btn.textContent = 'Save status'; });
  }

  function downloadAll() {
    if (!current) return;
    current.files.forEach(function (f, i) {
      setTimeout(function () {
        var a = document.createElement('a');
        a.href = f.downloadUrl; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
      }, i * 700);
    });
  }

  /* ----------------------------- settings ------------------------------ */

  function toLocalInput(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var off = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - off).toISOString().slice(0, 16);
  }

  function openSettings() {
    $('settingsModal').classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    $('sError').classList.add('hidden'); $('sSaved').classList.add('hidden');
    $('sTz').textContent = 'Time zone: ' + (Intl.DateTimeFormat().resolvedOptions().timeZone || 'local');
    api('settings').then(function (d) {
      var s = d.settings;
      $('sOpen').checked = s.submissionsOpen;
      $('sUpdates').checked = s.allowUpdates;
      $('sDeadline').value = toLocalInput(s.deadline);
      $('sMeta').textContent = s.updatedBy ? 'Last changed by ' + s.updatedBy + ' on ' + fmtDate(s.updatedAt) : '';
    }).catch(function (e) { $('sError').textContent = e.message; $('sError').classList.remove('hidden'); });
  }

  function saveSettings(e) {
    e.preventDefault();
    var v = $('sDeadline').value;
    var btn = $('sSave');
    btn.disabled = true;
    api('settings', 'POST', {
      submissionsOpen: $('sOpen').checked,
      allowUpdates: $('sUpdates').checked,
      deadline: v ? new Date(v).toISOString() : null,
    }).then(function (d) {
      var s = d.settings || {};
      if (s.updatedBy) $('sMeta').textContent = 'Last changed by ' + s.updatedBy + ' on ' + fmtDate(s.updatedAt);
      $('sSaved').classList.remove('hidden');
      loadPortalLine();
    }).catch(function (err) { $('sError').textContent = err.message; $('sError').classList.remove('hidden'); })
      .finally(function () { btn.disabled = false; });
  }

  function closeModals() {
    ['detailModal', 'settingsModal'].forEach(function (id) { $(id).classList.add('hidden'); });
    document.body.classList.remove('overflow-hidden');
    current = null;
  }

  /* ------------------------------- init -------------------------------- */

  function init() {
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = $('loginBtn'), err = $('loginError');
      err.classList.add('hidden');
      btn.disabled = true; btn.textContent = 'Signing in…';
      api('login', 'POST', { email: $('email').value, password: $('password').value })
        .then(function (d) { $('password').value = ''; showDash(d.email); })
        .catch(function (e2) { err.textContent = e2.message; err.classList.remove('hidden'); })
        .finally(function () { btn.disabled = false; btn.textContent = 'Sign in'; });
    });
    $('logoutBtn').addEventListener('click', function () { api('logout', 'POST').finally(showLogin); });
    $('refreshBtn').addEventListener('click', load);
    $('exportBtn').addEventListener('click', function () { window.location.href = API + '?action=export'; });
    $('settingsBtn').addEventListener('click', openSettings);
    $('settingsForm').addEventListener('submit', saveSettings);
    $('sClear').addEventListener('click', function () { $('sDeadline').value = ''; });
    $('dSave').addEventListener('click', saveStatus);
    $('dDownloadAll').addEventListener('click', downloadAll);
    ['q', 'fPs', 'fStatus'].forEach(function (id) { $(id).addEventListener('input', renderRows); });
    document.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', closeModals); });
    document.querySelectorAll('.modal-back').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m) closeModals(); });
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModals(); });

    api('me').then(function (d) { showDash(d.email); }).catch(showLogin);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
