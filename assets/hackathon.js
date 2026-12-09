/* ============ SVC Tech AI — AIML Hackathon registration → Google Sheets ============ */
(function () {
  function init() {
    var form = document.getElementById('hackathonForm');
    if (!form) return;

    var thanks = document.getElementById('hackathonThanks');
    var errorEl = document.getElementById('hackathonError');
    var submitBtn = document.getElementById('hackathonSubmit');
    var roleHint = document.getElementById('roleHint');
    var conditionals = Array.prototype.slice.call(form.querySelectorAll('[data-show-if]'));

    function checkedValues(name) {
      return Array.prototype.map.call(
        form.querySelectorAll('input[name="' + name + '"]:checked'),
        function (i) { return i.value; }
      );
    }

    /* ---------- Conditional questions ---------- */
    function updateConditionals() {
      conditionals.forEach(function (block) {
        var selected = checkedValues(block.getAttribute('data-show-if'));
        var allowed = block.getAttribute('data-values').split('|');
        var show = selected.some(function (v) { return allowed.indexOf(v) > -1; });
        var wasHidden = block.classList.contains('hidden');
        block.classList.toggle('hidden', !show);
        // Hidden answers are disabled so they are neither validated nor submitted
        block.querySelectorAll('input, textarea, select').forEach(function (el) {
          el.disabled = !show;
        });
        if (!show && !wasHidden) {
          block.querySelectorAll('input[type="text"], input[type="url"], textarea').forEach(function (el) { el.value = ''; });
        }
      });
      if (roleHint) roleHint.classList.toggle('hidden', checkedValues('role').length > 0);
    }

    /* ---------- "Not Interested Currently" is exclusive ---------- */
    function handleExclusive(changed) {
      if (changed.name !== 'programs' || !changed.checked) return;
      var exclusive = changed.hasAttribute('data-exclusive');
      form.querySelectorAll('input[name="programs"]').forEach(function (el) {
        if (el === changed) return;
        if (exclusive || el.hasAttribute('data-exclusive')) el.checked = false;
      });
    }

    /* ---------- Errors ---------- */
    function fieldOf(el) { return el.closest('[data-field]'); }

    function clearFieldError(el) {
      var f = fieldOf(el);
      if (f) f.classList.remove('has-error');
    }

    function checkPhone() {
      var phone = form.elements.phone;
      if (!phone) return;
      var raw = phone.value.trim();
      var digits = raw.replace(/\D/g, '');
      var ok = !raw || (/^\+?[\d\s()-]+$/.test(raw) && digits.length >= 10 && digits.length <= 15);
      phone.setCustomValidity(ok ? '' : 'Please enter a valid phone number.');
    }

    function validate() {
      var firstBad = null;
      checkPhone();
      form.querySelectorAll('[data-field].has-error').forEach(function (f) { f.classList.remove('has-error'); });
      Array.prototype.forEach.call(form.elements, function (el) {
        if (!el.willValidate || el.checkValidity()) return;
        var f = fieldOf(el);
        if (f) f.classList.add('has-error');
        if (!firstBad) firstBad = el;
      });
      if (firstBad) {
        var target = fieldOf(firstBad) || firstBad;
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (firstBad.type !== 'radio' && firstBad.type !== 'checkbox') {
          setTimeout(function () { firstBad.focus({ preventScroll: true }); }, 350);
        }
        return false;
      }
      return true;
    }

    /* ---------- Accept "github.com/x" by adding https:// ---------- */
    form.querySelectorAll('[data-autoscheme]').forEach(function (input) {
      input.addEventListener('blur', function () {
        var v = input.value.trim();
        if (v && !/^https?:\/\//i.test(v)) input.value = 'https://' + v;
      });
    });

    form.addEventListener('change', function (e) {
      handleExclusive(e.target);
      updateConditionals();
      clearFieldError(e.target);
    });
    form.addEventListener('input', function (e) { clearFieldError(e.target); });

    updateConditionals();

    /* ---------- Submit ---------- */
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (thanks) thanks.classList.add('hidden');
      if (errorEl) errorEl.classList.add('hidden');

      // Normalise URL fields before validating
      form.querySelectorAll('[data-autoscheme]').forEach(function (input) {
        input.dispatchEvent(new Event('blur'));
      });

      if (!validate()) return;

      var fd = new FormData(form);
      function val(name) { return (fd.get(name) || '').toString().trim(); }

      // One "College / Company" box → the sheet's College or Company column
      var role = val('role');
      var org = val('organisation');
      var isStudentLike = ['Student', 'Intern', 'Fresher / Recent Graduate'].indexOf(role) > -1;

      var payload = {
        source: 'hackathon',
        website: val('website'), // honeypot
        fullName: val('fullName'),
        email: val('email'),
        phone: val('phone'),
        city: val('city'),
        role: role,
        college: isStudentLike ? org : '',
        company: isStudentLike ? '' : org,
        participation: val('participation'),
        teamName: val('teamName'),
        teamMembers: val('teamMembers'),
        agreeTerms: val('agreeTerms') === 'Yes' ? 'Yes' : 'No',
        marketingConsent: val('marketingConsent') === 'Yes' ? 'Yes' : 'No',
      };

      var originalHtml = submitBtn ? submitBtn.innerHTML : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Submitting...';
      }

      var NETWORK_MSG = 'Connection problem: we could not reach our server. Please check your internet and tap Submit again. ' +
        'If you opened this link inside WhatsApp or Instagram, open it in Chrome or Safari instead.';

      // One request with a 30 s timeout. Server replies (even errors) resolve; dropped connections reject with .network
      function send() {
        var ctrl = window.AbortController ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : null;
        return fetch('/api/hackathon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: ctrl ? ctrl.signal : undefined,
        })
          .catch(function () {
            var err = new Error(NETWORK_MSG);
            err.network = true;
            throw err;
          })
          .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok) throw new Error(data.error || 'Registration failed. Please try again.');
              return data;
            });
          })
          .finally(function () { if (timer) clearTimeout(timer); });
      }

      // Mobile connections (esp. in-app browsers) sometimes drop: retry once automatically
      send()
        .catch(function (err) {
          if (!err.network) throw err;
          if (submitBtn) submitBtn.textContent = 'Retrying...';
          return new Promise(function (r) { setTimeout(r, 1500); }).then(send);
        })
        .then(function () {
          form.reset();
          updateConditionals();
          if (thanks) {
            thanks.classList.remove('hidden');
            thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
            thanks.focus({ preventScroll: true });
          }
        })
        .catch(function (err) {
          if (errorEl) {
            errorEl.textContent = err.message || 'Something went wrong. Please email contact@svctechai.com instead.';
            errorEl.classList.remove('hidden');
          }
        })
        .finally(function () {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalHtml;
          }
        });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
