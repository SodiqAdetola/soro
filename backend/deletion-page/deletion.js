// The deletion page's two steps (T099, R-17). It talks only to the `web-deletion` function:
//   {email}        → a code is emailed if the address has an account (the answer is the same
//                    either way, so the page never reveals whether an account exists);
//   {email, code}  → the account is deleted.
// Errors follow contracts/backend-api.md: {error: {code, retryAfterSeconds?}}.
/* global document */
'use strict';

(function () {
  const endpoint = document.querySelector('meta[name="soro-deletion-endpoint"]').content;
  const emailStep = document.getElementById('email-step');
  const codeStep = document.getElementById('code-step');
  const emailInput = document.getElementById('email');
  const codeInput = document.getElementById('code');
  const status = document.getElementById('status');
  const codeIntro = document.getElementById('code-intro');
  let email = '';
  let busy = false;

  const say = (text) => {
    status.textContent = text;
  };

  function waitText(seconds) {
    if (!seconds) return 'Too many tries with that code. Please ask for a new one.';
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return `Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`;
  }

  async function call(body) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      return { ok: false, code: 'NETWORK' };
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data };
    const error = (data && data.error) || {};
    return {
      ok: false,
      code: error.code || 'NETWORK',
      retryAfterSeconds: error.retryAfterSeconds,
      invalidCode:
        Array.isArray(error.details) && error.details.some((d) => d.code === 'invalid_code'),
    };
  }

  function failure(r) {
    if (r.code === 'RATE_LIMITED') return waitText(r.retryAfterSeconds);
    if (r.invalidCode) return "That code isn't right, or it has expired.";
    if (r.code === 'VALIDATION') return 'Please check what you entered and try again.';
    if (r.code === 'NETWORK') return 'Could not reach Soro. Check your connection and try again.';
    return 'Something went wrong. Please try again.';
  }

  async function guarded(task) {
    if (busy) return;
    busy = true;
    try {
      await task();
    } finally {
      busy = false;
    }
  }

  emailStep.addEventListener('submit', (e) => {
    e.preventDefault();
    void guarded(async () => {
      const value = emailInput.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || value.length > 254) {
        say('Please enter a valid email address.');
        return;
      }
      say('Sending…');
      const r = await call({ email: value });
      if (!r.ok) return say(failure(r));
      email = value;
      codeIntro.textContent =
        `If ${email} has a Soro account, we've sent it a code. ` +
        'It works once and expires in 10 minutes.';
      emailStep.hidden = true;
      codeStep.hidden = false;
      say('');
      codeInput.focus();
    });
  });

  codeStep.addEventListener('submit', (e) => {
    e.preventDefault();
    void guarded(async () => {
      const code = codeInput.value.replace(/\s+/g, '');
      if (!/^\d{6,10}$/.test(code)) return say("That code isn't right, or it has expired.");
      say('Deleting…');
      const r = await call({ email, code });
      if (!r.ok) return say(failure(r));
      codeStep.hidden = true;
      say('Your Soro account and its data have been deleted.');
    });
  });

  document.getElementById('restart').addEventListener('click', () => {
    codeStep.hidden = true;
    emailStep.hidden = false;
    codeInput.value = '';
    say('');
    emailInput.focus();
  });
})();
