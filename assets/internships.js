/* ============ SVC internships — application form ============ */
(function () {
  var MAX = 3 * 1024 * 1024;
  var form = document.getElementById('internForm');
  if (!form) return;
  var $ = function (id) { return document.getElementById(id); };
  var fileInput = $('resume'), zone = $('resumeZone'), submit = $('internSubmit'), errorBox = $('internError');
  var file = null, busy = false;
  var submitHtml = submit.innerHTML;

  function setError(name, message) {
    var field = form.querySelector('[data-field="' + name + '"]');
    if (!field) return;
    field.classList.toggle('has-error', !!message);
    var p = field.querySelector('.field-error');
    p.textContent = message || '';
    p.classList.toggle('hidden', !message);
    var input = field.querySelector('input, select');
    if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function showErrors(fields) {
    Object.keys(fields).forEach(function (k) { setError(k, fields[k]); });
    var first = form.querySelector('.has-error input, .has-error select');
    if (first) { first.focus({ preventScroll: true }); first.closest('[data-field]').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }

  function showBox(message) {
    errorBox.textContent = message || '';
    errorBox.classList.toggle('hidden', !message);
  }

  /* ---- resume ---- */
  function pick(f) {
    if (!f || busy) return;
    var problem = '';
    if (!/\.(pdf|docx)$/i.test(f.name)) problem = 'Choose a PDF or Word (DOCX) file.';
    else if (f.size > MAX) problem = 'Your resume must be 3 MB or smaller.';
    else if (!f.size) problem = 'This file is empty.';
    file = problem ? null : f;
    setError('resume', problem);
    $('resumeName').textContent = file ? file.name : 'Upload your resume';
    $('resumeMeta').textContent = file ? (file.size / 1048576).toFixed(2) + ' MB' : 'PDF or Word (DOCX), up to 3 MB';
    $('resumeCta').textContent = file ? 'Change' : 'Browse';
  }
  fileInput.addEventListener('change', function () { pick(fileInput.files[0]); fileInput.value = ''; });
  ['dragover', 'dragenter'].forEach(function (t) {
    zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('is-over'); });
  });
  zone.addEventListener('dragleave', function () { zone.classList.remove('is-over'); });
  zone.addEventListener('drop', function (e) {
    e.preventDefault(); zone.classList.remove('is-over'); pick(e.dataTransfer.files[0]);
  });

  function readBase64(f) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(new Error('We could not read your resume. Please choose it again.')); };
      r.readAsDataURL(f);
    });
  }

  /* ---- form ---- */
  function values() {
    var o = {};
    ['name', 'email', 'phone', 'city', 'college', 'course', 'gradYear', 'skills', 'portfolio'].forEach(function (k) {
      o[k] = form.elements[k].value.trim();
    });
    o.agree = form.elements.agree.checked;
    return o;
  }

  function check(v) {
    var e = {};
    if (!v.name) e.name = 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) e.email = 'Enter a valid email address.';
    var digits = v.phone.replace(/\D/g, '').length;
    if (digits < 10 || digits > 15) e.phone = 'Enter a valid phone number (10–15 digits).';
    if (!v.city) e.city = 'Enter your city.';
    if (!v.college) e.college = 'Enter your college name.';
    if (!v.course) e.course = 'Enter your course.';
    if (!/^\d{4}$/.test(v.gradYear)) e.gradYear = 'Enter a year, for example 2027.';
    if (!v.skills) e.skills = 'Choose an option.';
    if (!file) e.resume = 'Upload your resume.';
    if (!v.agree) e.agree = 'Please confirm to continue.';
    return e;
  }

  function clear(e) {
    var field = e.target.closest('[data-field]');
    if (field && field.dataset.field !== 'resume') setError(field.dataset.field, '');
  }
  form.addEventListener('input', clear);
  form.addEventListener('change', clear);

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (busy) return;
    showBox('');
    form.querySelectorAll('[data-field]').forEach(function (f) { setError(f.dataset.field, ''); });
    var v = values(), errors = check(v);
    if (Object.keys(errors).length) return showErrors(errors);

    busy = true;
    submit.disabled = true;
    submit.textContent = 'Sending your application…';
    try {
      var data = await readBase64(file);
      var res, out;
      try {
        res = await fetch('/api/internships', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ form: v, resume: { name: file.name, data: data }, website: form.elements.website.value }),
        });
      } catch (err) {
        throw new Error('We could not reach the server. Check your internet connection and try again.');
      }
      out = await res.json().catch(function () { return {}; });
      if (!res.ok || !out.success) {
        if (out.fields) showErrors(out.fields);
        throw new Error(out.duplicate
          ? out.error + ' You don\'t need to apply again. To change something, email contact@svctechai.com.'
          : out.error || 'Something went wrong. Please try again.');
      }
      $('applicationId').textContent = out.applicationId;
      $('emailNote').textContent = out.emailSent
        ? 'We\'ve sent a confirmation to ' + v.email + '. Check your spam folder if you don\'t see it.'
        : 'Take a screenshot or write it down.';
      form.classList.add('hidden');
      $('internThanks').classList.remove('hidden');
      $('internThanks').focus({ preventScroll: true });
      $('apply').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      showBox(err.message);
    } finally {
      busy = false;
      submit.disabled = false;
      submit.innerHTML = submitHtml;
    }
  });

  /* ---- open / closed (tick box in the Sheet's Settings tab) ---- */
  fetch('/api/internships').then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
    if (!c || c.open !== false) return;
    form.classList.add('hidden');
    $('internClosed').classList.remove('hidden');
    $('statusText').textContent = 'Applications closed';
    document.querySelectorAll('[data-apply]').forEach(function (a) { a.classList.add('hidden'); });
  }).catch(function () { /* keep the form: submitting shows a clear message if something is wrong */ });
})();
