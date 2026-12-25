/* پنل مدیر: کاربران، گروه‌ها و دسترسی‌ها. سرور همه‌ی این‌ها را جداگانه بررسی می‌کند. */
(function () {
  'use strict';

  const Store = window.Store;
  const { h } = window.UI;
  const $ = (id) => document.getElementById(id);

  const GROUPS = [['attending', 'اتند'], ['resident', 'رزیدنت'], ['intern', 'اینترن']];
  const ROLES = [...GROUPS, ['admin', 'مدیر']];
  const groupName = (role) => ROLES.find(([id]) => id === role)[1];
  // needs: بدون آن، این دسترسی معنا ندارد (همان NEEDS در server/access.py)
  const PERMISSIONS = [
    { id: 'book', title: 'دیدن دفتر جراحی' },
    { id: 'register', title: 'ثبت و ویرایش بیمار، لغو جراحی و ثبت بستری' },
    { id: 'delete', title: 'حذف کامل بیمار', needs: 'register' },
    { id: 'file', title: 'دیدن پرونده‌ی بیمار' },
    { id: 'file_edit', title: 'تغییر پرونده و بارگذاری فایل', needs: 'file' },
    { id: 'report', title: 'دیدن گزارش عمل' },
    { id: 'report_edit', title: 'نوشتن گزارش عمل', needs: 'report' },
    { id: 'followup', title: 'دیدن پیگیری' },
    { id: 'followup_edit', title: 'نوشتن پیگیری', needs: 'followup' },
    { id: 'admit', title: 'دیدن پذیرش' },
    { id: 'backup', title: 'دریافت و بازیابی فایل پشتیبان' },
  ];
  const ERRORS = {
    'bad name': 'نام کاربری فقط حرف، عدد، نقطه و خط تیره دارد و بدون فاصله است.',
    'bad password': 'رمز دست‌کم ۱۰ نویسه باشد.',
    'name is taken': 'این نام کاربری پیش‌تر ساخته شده است.',
    'not found': 'این کاربر دیگر وجود ندارد.',
  };

  let data = null; // { users, groups, user }
  let open = null; // کاربری که دسترسی‌هایش باز است

  function toast(message) {
    $('toast').textContent = message;
    $('toast').classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $('toast').classList.remove('show'), 3500);
  }

  // هر پاسخ سرور فهرست تازه را دارد
  async function send(method, path, body, message) {
    // تغییر بعدی باید بر پایه‌ی پاسخ همین تغییر باشد، وگرنه آن را پاک می‌کند
    if ($('view').inert) return false;
    $('view').inert = true;
    try {
      data = await (await Store.request(`admin/${path}`, { method, body: body && JSON.stringify(body) })).json();
    } catch (e) {
      if (e.status !== 401) toast(ERRORS[e.reason] || 'انجام نشد. دوباره امتحان کنید.');
      if (data) draw();
      return false;
    } finally {
      $('view').inert = false;
    }
    draw();
    if (message) toast(message);
    return true;
  }

  const userPath = (name) => `users/${encodeURIComponent(name)}`;
  const options = (list, selected) => list.map(([value, label]) => h('option', { value, selected: value === selected }, label));

  /* ---------- کاربران ---------- */

  function newUser() {
    const name = h('input', { dir: 'ltr', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', id: 'new-name' });
    const role = h('select', { id: 'new-role' }, h('option', { value: '' }, 'انتخاب کنید'), options(ROLES));
    const password = h('input', { type: 'password', dir: 'ltr', autocomplete: 'new-password', id: 'new-password' });
    const error = h('p', { class: 'error', role: 'alert' });
    async function submit(event) {
      event.preventDefault();
      const missing = [[name, 'نام کاربری را بنویسید.'], [role, 'گروه را انتخاب کنید.']].find(([field]) => !field.value.trim())
        || (password.value.length < 10 && [password, ERRORS['bad password']]);
      error.textContent = missing ? missing[1] : '';
      if (missing) { missing[0].focus(); return; }
      const body = { name: name.value, role: role.value, password: password.value };
      try {
        data = await (await Store.request('admin/users', { method: 'POST', body: JSON.stringify(body) })).json();
      } catch (e) {
        error.textContent = ERRORS[e.reason] || 'ساخته نشد. دوباره امتحان کنید.';
        return;
      }
      draw();
      toast(`کاربر «${body.name.trim().toLowerCase()}» ساخته شد`);
    }
    return h('section', {},
      h('h2', {}, 'کاربر جدید'),
      h('form', { class: 'new-user', novalidate: true, onsubmit: submit },
        h('label', {}, 'نام کاربری', name),
        h('label', {}, 'گروه', role),
        h('label', {}, 'رمز عبور (دست‌کم ۱۰ نویسه)', password),
        h('button', { type: 'submit', class: 'primary' }, 'ساختن کاربر')),
      error);
  }

  function askPassword(user) {
    const input = h('input', { type: 'password', dir: 'ltr', autocomplete: 'new-password', id: 'reset-password' });
    const error = h('p', { class: 'error', role: 'alert' });
    const dialog = h('dialog', { class: 'confirm password' },
      h('form', {
        novalidate: true,
        onsubmit: async (event) => {
          event.preventDefault();
          if (input.value.length < 10) { error.textContent = ERRORS['bad password']; input.focus(); return; }
          const password = input.value;
          dialog.close();
          await send('PATCH', userPath(user.name), { password }, `رمز «${user.name}» عوض شد`);
        },
      },
        h('label', { for: 'reset-password' }, `رمز تازه برای «${user.name}»`),
        input,
        h('p', { class: 'hint' }, 'این کاربر از همه‌ی دستگاه‌ها خارج می‌شود.'),
        error,
        h('div', {}, h('button', { type: 'submit', class: 'primary' }, 'ثبت رمز'), h('button', { type: 'button', onclick: () => dialog.close() }, 'انصراف'))));
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  function exceptions(user) {
    const group = data.groups[user.role];
    return h('div', { class: 'exceptions' },
      h('p', { class: 'hint' }, `«مانند گروه» یعنی همان دسترسی ${groupName(user.role)}. تغییرها بی‌درنگ اعمال می‌شوند.`),
      PERMISSIONS.map((p) => {
        const own = user.overrides[p.id];
        return h('label', { class: own === undefined ? null : 'changed' }, p.title,
          h('select', {
            'data-permission': p.id,
            onchange: async (event) => {
              const overrides = { ...user.overrides };
              delete overrides[p.id];
              if (event.target.value) overrides[p.id] = event.target.value === 'yes';
              await send('PATCH', userPath(user.name), { overrides }, `دسترسی «${user.name}» ذخیره شد`);
              document.querySelector(`.exceptions [data-permission="${p.id}"]`)?.focus();
            },
          }, options([['', `مانند گروه (${group.includes(p.id) ? 'مجاز' : 'غیرمجاز'})`], ['yes', 'مجاز'], ['no', 'غیرمجاز']],
            own === undefined ? '' : own ? 'yes' : 'no')));
      }));
  }

  function userRow(user) {
    const me = user.name === data.user;
    const own = Object.keys(user.overrides).length > 0;
    return h('div', { class: 'user-row', 'data-user': user.name },
      h('div', { class: 'user-head' },
        h('strong', {}, h('bdi', {}, user.name), me && ' (شما)'),
        own && h('span', { class: 'chip ok' }, 'دسترسی ویژه'),
        h('select', {
          'aria-label': `گروه ${user.name}`, disabled: me,
          onchange: async (event) => {
            const role = event.target.value;
            const warning = [role === 'admin' && 'مدیر می‌تواند همه‌ی کاربران را مدیریت کند ولی بیماران را نمی‌بیند.', own && 'دسترسی‌های ویژه‌ی این کاربر پاک می‌شود.'].filter(Boolean);
            if (warning.length && !(await window.Platform.confirm(`گروه «${user.name}» به «${groupName(role)}» تغییر کند؟\n${warning.join('\n')}`, 'تغییر گروه'))) { draw(); return; }
            send('PATCH', userPath(user.name), { role }, `«${user.name}» اکنون ${groupName(role)} است`);
          },
        }, options(ROLES, user.role)),
        user.role !== 'admin' && h('button', {
          type: 'button', 'aria-expanded': String(open === user.name),
          onclick: () => { open = open === user.name ? null : user.name; draw(); },
        }, 'دسترسی‌ها'),
        h('button', { type: 'button', onclick: () => askPassword(user) }, 'رمز تازه'),
        !me && h('button', {
          type: 'button', class: 'danger',
          onclick: async () => {
            if (await window.Platform.confirm(`حساب «${user.name}» حذف شود؟\nاطلاعات بیماران دست نمی‌خورد.`, 'حذف')) send('DELETE', userPath(user.name), null, 'حساب حذف شد');
          },
        }, 'حذف')),
      open === user.name && user.role !== 'admin' && exceptions(user));
  }

  /* ---------- گروه‌ها ---------- */

  function groupTable() {
    const box = (group, p) => {
      const list = data.groups[group];
      return h('input', {
        type: 'checkbox', checked: list.includes(p.id) && (!p.needs || list.includes(p.needs)), disabled: Boolean(p.needs) && !list.includes(p.needs),
        'data-box': `${group}-${p.id}`, 'aria-label': `${groupName(group)}: ${p.title}`,
        onchange: async (event) => {
          const next = event.target.checked ? [...list, p.id] : list.filter((x) => x !== p.id && PERMISSIONS.find((q) => q.id === x).needs !== p.id);
          await send('PUT', `groups/${group}`, { permissions: next }, `دسترسی گروه ${groupName(group)} ذخیره شد`);
          document.querySelector(`[data-box="${group}-${p.id}"]`)?.focus();
        },
      });
    };
    return h('section', {},
      h('h2', {}, 'دسترسی هر گروه'),
      h('p', { class: 'hint' }, 'برای همه‌ی اعضای گروه است، مگر کسانی که دسترسی ویژه دارند. تغییرها بی‌درنگ اعمال می‌شوند.'),
      h('table', { class: 'access-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'کار'), GROUPS.map(([, title]) => h('th', { scope: 'col' }, title)))),
        h('tbody', {}, PERMISSIONS.map((p) => h('tr', { class: p.needs ? 'sub' : null },
          h('th', { scope: 'row' }, p.title), GROUPS.map(([group]) => h('td', {}, box(group, p))))))));
  }

  /* ---------- صفحه ---------- */

  function draw() {
    $('who').textContent = `مدیر: ${data.user}`;
    $('logout').hidden = false;
    const order = ROLES.map(([id]) => id);
    const users = data.users.slice().sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.name.localeCompare(b.name));
    $('view').replaceChildren(
      h('section', {}, h('h2', {}, 'کاربران'), users.map(userRow)),
      newUser(),
      groupTable());
  }

  async function start() {
    try {
      data = await (await Store.request('admin/users')).json();
      draw();
    } catch (e) {
      if (e.status === 401) return; // صفحه‌ی ورود باز شده است
      $('logout').hidden = e.status !== 403;
      $('view').replaceChildren(h('div', { class: 'alert', role: 'alert' },
        h('span', {}, e.status === 403 ? 'این صفحه فقط برای مدیر است.' : 'ارتباط با سرور برقرار نشد.'),
        e.status === 403 ? h('a', { href: './' }, 'رفتن به دفتر جراحی') : h('button', { type: 'button', onclick: start }, 'تلاش دوباره')));
    }
  }

  Store.listen({ onLogin: () => { $('view').replaceChildren(); window.Login.show(start, 'ورود مدیر'); } });
  $('logout').addEventListener('click', async () => {
    try {
      await Store.request('logout', { method: 'POST', body: '{}' });
    } catch (e) {
      if (e.status !== 401) { toast('خروج انجام نشد؛ ارتباط با سرور را بررسی کنید.'); return; }
    }
    location.reload();
  });
  start();
})();
