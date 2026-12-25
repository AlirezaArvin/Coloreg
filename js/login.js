/* صفحه‌ی ورود. سرور بدون ورود هیچ اطلاعاتی نمی‌دهد؛ این صفحه فقط راه ورود است. */
(function () {
  'use strict';

  const { h } = window.UI;
  const MESSAGES = {
    401: 'نام کاربری یا رمز درست نیست.',
    429: 'تلاش‌های ناموفق زیاد بود. چند دقیقه‌ی دیگر دوباره امتحان کنید.',
  };
  let dialog = null;

  // onDone پس از ورود موفق اجرا می‌شود؛ صفحه‌ی زیرین تا آن زمان پنهان است
  function show(onDone, about = 'برای دیدن اطلاعات بیماران وارد شوید') {
    if (dialog) return;
    let passed = false;
    const name = h('input', { id: 'login-name', dir: 'ltr', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
    const password = h('input', { id: 'login-password', type: 'password', dir: 'ltr', autocomplete: 'current-password', required: true });
    const error = h('p', { class: 'error', role: 'alert' });
    const button = h('button', { type: 'submit', class: 'primary' }, 'ورود');

    async function submit(event) {
      event.preventDefault();
      if (button.disabled) return;
      const missing = [name, password].find((input) => !input.value.trim());
      if (missing) {
        error.textContent = 'نام کاربری و رمز را بنویسید.';
        missing.focus();
        return;
      }
      button.disabled = true;
      error.textContent = '';
      try {
        await window.Store.login(name.value, password.value);
      } catch (e) {
        error.textContent = MESSAGES[e.status] || 'ارتباط با سرور برقرار نشد. دوباره امتحان کنید.';
        button.disabled = false;
        if (e.status === 401) { password.value = ''; password.focus(); }
        return;
      }
      passed = true;
      document.body.classList.remove('locked');
      dialog.close();
      dialog.remove();
      dialog = null;
      onDone();
    }

    dialog = h('dialog', { class: 'login', 'aria-labelledby': 'login-title' },
      h('form', { novalidate: true, onsubmit: submit },
        h('h1', { id: 'login-title' }, 'دفتر جراحی'),
        h('p', { class: 'muted' }, about),
        h('label', { for: 'login-name' }, 'نام کاربری'), name,
        h('label', { for: 'login-password' }, 'رمز عبور'), password,
        error,
        button));
    const current = dialog;
    dialog.addEventListener('cancel', (event) => event.preventDefault());
    dialog.addEventListener('close', () => { if (!passed) current.showModal(); });
    document.body.classList.add('locked');
    document.body.append(dialog);
    dialog.showModal();
    name.focus();
  }

  window.Login = { show };
})();
