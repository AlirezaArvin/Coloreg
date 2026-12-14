(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Voice = window.Voice;
  const Files = window.Files;
  const PatientFile = window.PatientFile;
  const Report = window.Report;
  const Followup = window.Followup;
  const Stages = window.Stages;
  const { h, renderPicker } = window.UI;
  const $ = (id) => document.getElementById(id);

  // فهرست پذیرش: جراحی‌های سه روز پیش رو
  const ADMIT_DAYS = [[1, 'فردا'], [2, 'پس‌فردا'], [3, 'سه روز دیگر']];

  const SURGERY_TYPES = [
    'همی‌کولکتومی راست', 'همی‌کولکتومی چپ', 'سیگموئیدکتومی', 'رزکشن قدامی تحتانی (LAR)',
    'رزکشن ابدومینوپرینئال (APR)', 'کولکتومی توتال', 'پروکتوکولکتومی با پاوچ (IPAA)', 'عمل هارتمن', 'بستن استومی',
  ];
  const DISEASES = [
    'سرطان کولون', 'سرطان رکتوم', 'کولیت اولسراتیو', 'بیماری کرون', 'دیورتیکولیت',
    'پولیپوز آدنوماتوز فامیلی (FAP)', 'پرولاپس رکتوم', 'ولولوس',
  ];

  const state = { view: 'day', date: J.today(), today: J.today(), pickerOpen: false, editing: null, home: 'day', pick: null, query: '' };

  const activeOn = (iso) => Store.onDate(iso).filter((c) => !c.cancelled);

  const notAdmitted = () => ADMIT_DAYS.flatMap(([n]) => activeOn(J.addDays(state.today, n))).filter((c) => !c.admittedAt);

  /* ---------- عملیات ---------- */

  function toast(message) {
    const box = $('toast');
    box.textContent = message;
    box.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => box.classList.remove('show'), 3500);
  }

  function safely(action, message) {
    try {
      action();
    } catch (e) {
      toast('ذخیره نشد. فضای مرورگر یا تنظیمات آن را بررسی کنید.');
      return false;
    }
    if (message) toast(message);
    render();
    return true;
  }

  /* صفحه‌های دفتر (روزانه، هفتگی، پذیرش، بیماران) و سه مرحله‌ی هر بیمار */
  const PATIENT_VIEWS = ['patient', 'report', 'followup'];

  // صفحه‌ی بیمار تمام صفحه را می‌گیرد تا چیز دیگری حواس را پرت نکند؛ «بازگشت» به دفتر برمی‌گردد
  function openStage(view, id) {
    if (!PATIENT_VIEWS.includes(state.view)) state.home = state.view;
    state.patientId = id;
    state.view = view;
    state.pick = null;
    render();
    window.scrollTo(0, 0);
  }

  const openFile = (id) => openStage('patient', id);
  const openReport = (id) => openStage('report', id);
  const openFollowup = (id) => openStage('followup', id);

  function goHome() {
    state.view = state.home;
    render();
  }

  // نوار مرحله‌ها: در صفحه‌ی بیمار به همان بیمار می‌رود، در دفتر اول بیمار انتخاب می‌شود
  function selectStage(view) {
    const open = PATIENT_VIEWS.includes(state.view) && Store.get(state.patientId);
    if (view === 'day') {
      if (open) goToDate(open.date);
      else goToDate(state.date);
    } else if (open) {
      openStage(view, open.id);
    } else {
      state.view = 'patients';
      state.pick = view;
      render();
    }
    window.scrollTo(0, 0);
  }

  function goToDate(iso) {
    state.date = iso;
    state.view = 'day';
    state.pickerOpen = false;
    render();
  }

  /* ---------- اجزای مشترک ---------- */

  const phoneLink = (phone) => h('a', { class: 'phone', href: `tel:${phone.replace(/[^\d+]/g, '')}`, dir: 'ltr' }, J.faDigits(phone));

  const countText = (n) => (n ? `${J.faDigits(n)} جراحی` : 'بدون جراحی');

  const arrow = (label, title, onclick) => h('button', { type: 'button', class: 'arrow', title, 'aria-label': title, onclick }, label);

  const pageHead = (title, subtitle, ...actions) => h('div', { class: 'page-head' },
    h('div', {}, h('h2', {}, title), h('p', {}, subtitle)),
    h('div', { class: 'head-actions' }, actions));

  /* ---------- روزانه ---------- */

  function weekStrip() {
    const start = J.addDays(state.date, -J.weekdayIndex(state.date));
    const boxes = Array.from({ length: 7 }, (_, i) => {
      const iso = J.addDays(start, i);
      const count = activeOn(iso).length;
      const { jm, jd } = J.toJalali(iso);
      return h('button', {
        type: 'button',
        class: ['daybox', iso === state.date && 'selected', iso === state.today && 'today'].filter(Boolean).join(' '),
        'aria-pressed': String(iso === state.date),
        'aria-label': `${J.formatLong(iso)}، ${countText(count)}`,
        onclick: () => goToDate(iso),
      },
        h('span', { class: 'daybox-name' }, iso === state.today ? 'امروز' : J.WEEKDAYS[i]),
        h('span', { class: 'daybox-short' }, ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'][i]),
        h('span', { class: 'daybox-num' }, J.faDigits(jd)),
        h('span', { class: 'daybox-month' }, J.MONTHS[jm - 1]),
        h('span', { class: count ? 'daybox-count' : 'daybox-count none' }, count ? `${J.faDigits(count)} عمل` : '—'));
    });

    return h('div', { class: 'strip-row' },
      arrow('›', 'هفته‌ی قبل', () => goToDate(J.addDays(state.date, -7))),
      h('div', { class: 'strip' }, boxes),
      arrow('‹', 'هفته‌ی بعد', () => goToDate(J.addDays(state.date, 7))));
  }

  function patientBox(c, number) {
    return h('article', { class: c.cancelled ? 'patient cancelled' : 'patient' },
      h('div', { class: 'patient-top' },
        h('span', { class: 'num' }, J.faDigits(number)),
        h('h3', {}, c.name),
        c.cancelled && h('span', { class: 'chip off' }, 'لغو شد'),
        !c.cancelled && c.admittedAt && h('span', { class: 'chip ok' }, '✓ بستری شد')),
      h('p', { class: 'surgery' }, c.type),
      h('p', { class: 'disease' }, c.disease),
      phoneLink(c.phone),
      h('button', { type: 'button', class: 'open-file', onclick: () => openFile(c.id) }, '📂 پرونده‌ی بیمار'),
      h('button', { type: 'button', class: 'open-file', onclick: () => openReport(c.id) }, '📝 گزارش عمل'),
      h('button', { type: 'button', class: 'open-file', onclick: () => openFollowup(c.id) }, '🗓 پیگیری'),
      h('div', { class: 'patient-tools' },
        h('button', { type: 'button', onclick: () => openForm(c) }, 'ویرایش'),
        h('button', {
          type: 'button',
          onclick: () => safely(() => Store.update(c.id, { cancelled: !c.cancelled }), c.cancelled ? 'جراحی بازگردانده شد' : 'جراحی لغو شد'),
        }, c.cancelled ? 'بازگرداندن' : 'لغو جراحی')));
  }

  function dayView() {
    const list = Store.onDate(state.date);
    const picker = h('div', {});
    if (state.pickerOpen) renderPicker(picker, state.date, goToDate);

    return h('section', {},
      h('button', {
        type: 'button', class: 'voice-bar',
        onclick: () => { openForm(null, state.date); record(); },
      },
        h('span', { class: 'voice-icon', 'aria-hidden': 'true' }, '🎤'),
        h('span', { class: 'voice-text' },
          h('strong', {}, 'ثبت بیمار با صدا'),
          h('span', {}, `برای ${J.formatLong(state.date)}`))),
      weekStrip(),
      pageHead(J.formatLong(state.date), countText(activeOn(state.date).length),
        state.date !== state.today && h('button', { type: 'button', onclick: () => goToDate(state.today) }, 'امروز'),
        h('button', { type: 'button', 'aria-expanded': String(state.pickerOpen), onclick: () => { state.pickerOpen = !state.pickerOpen; render(); } }, '📅 تقویم')),
      picker,
      h('div', { class: 'grid' },
        list.map((c, i) => patientBox(c, i + 1)),
        h('button', { type: 'button', class: 'add-box', onclick: () => openForm(null, state.date) },
          h('span', { class: 'plus' }, '＋'),
          h('span', {}, 'افزودن بیمار در این روز'))));
  }

  /* ---------- هفتگی ---------- */

  function weekColumn(iso) {
    const list = Store.onDate(iso);
    return h('div', { class: iso === state.today ? 'week-day is-today' : 'week-day' },
      h('div', { class: 'week-day-head' },
        h('button', { type: 'button', class: 'plain title', onclick: () => goToDate(iso) },
          h('strong', {}, J.WEEKDAYS[J.weekdayIndex(iso)]),
          h('span', {}, J.formatShort(iso))),
        h('button', { type: 'button', class: 'add', title: 'بیمار جدید در این روز', 'aria-label': `بیمار جدید در ${J.formatLong(iso)}`, onclick: () => openForm(null, iso) }, '＋')),
      list.map((c) => h('button', { type: 'button', class: c.cancelled ? 'week-item cancelled' : 'week-item', onclick: () => openFile(c.id) },
        h('strong', {}, c.name),
        h('span', {}, c.type))));
  }

  function weekView() {
    const start = J.addDays(state.date, -J.weekdayIndex(state.date));
    const days = Array.from({ length: 7 }, (_, i) => J.addDays(start, i));
    const total = days.reduce((sum, d) => sum + activeOn(d).length, 0);
    const move = (n) => { state.date = J.addDays(state.date, n); render(); };

    return h('section', {},
      pageHead(`${J.formatShort(days[0])} تا ${J.formatShort(days[6])}`, countText(total),
        arrow('›', 'هفته‌ی قبل', () => move(-7)),
        !days.includes(state.today) && h('button', { type: 'button', onclick: () => { state.date = state.today; render(); } }, 'هفته‌ی جاری'),
        arrow('‹', 'هفته‌ی بعد', () => move(7))),
      h('div', { class: 'week-grid' }, days.map(weekColumn)));
  }

  /* ---------- پذیرش ---------- */

  function admitRow(c) {
    const admitted = Boolean(c.admittedAt);
    return h('li', { class: admitted ? 'admit-row admitted' : 'admit-row' },
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: admitted, 'data-id': c.id,
          onchange: (event) => {
            const value = event.target.checked ? new Date().toISOString() : null;
            safely(() => Store.update(c.id, { admittedAt: value }), value ? `${c.name}: بستری شد` : null);
            document.querySelector(`input[data-id="${c.id}"]`)?.focus();
          },
        }),
        h('span', {}, 'بستری شد')),
      h('button', { type: 'button', class: 'plain who', onclick: () => openFile(c.id) },
        h('strong', {}, c.name),
        h('span', {}, [c.type, c.disease].filter(Boolean).join(' — '))),
      phoneLink(c.phone));
  }

  function admitSection([offset, label]) {
    const iso = J.addDays(state.today, offset);
    const list = activeOn(iso);
    const done = list.filter((c) => c.admittedAt).length;
    return h('div', { class: 'admit-box' },
      h('div', { class: 'admit-head' },
        h('div', {}, h('h3', {}, label), h('p', {}, J.formatLong(iso))),
        list.length > 0 && h('span', { class: done === list.length ? 'chip ok' : 'chip' },
          `${J.faDigits(done)} از ${J.faDigits(list.length)} بستری`)),
      list.length
        ? h('ul', {}, list.map(admitRow))
        : h('p', { class: 'empty' }, 'جراحی ثبت نشده است'));
  }

  function admitView() {
    return h('section', {},
      pageHead('پذیرش', 'بیماران سه روز آینده'),
      ADMIT_DAYS.map(admitSection));
  }

  const patientsView = () => Stages.patients({
    query: state.query,
    pick: state.pick,
    onQuery: (text) => { state.query = text; },
    onOpen: openStage,
  });

  /* ---------- رسم ---------- */

  function render() {
    const pending = notAdmitted().length;

    $('today-label').textContent = `امروز: ${J.formatLong(state.today)}`;
    $('badge').hidden = !pending;
    $('badge').textContent = J.faDigits(pending);

    const inFile = PATIENT_VIEWS.includes(state.view);
    document.body.classList.toggle('in-file', inFile);
    const current = inFile ? state.view : (state.view === 'patients' && state.pick) || 'day';
    Stages.bar($('stages'), current, inFile ? Store.get(state.patientId) : null, selectStage);

    $('alert').replaceChildren(...(pending && !inFile && state.view !== 'admit' ? [h('div', { class: 'alert' },
      h('span', {}, `🔔 ${J.faDigits(pending)} بیمار در سه روز آینده هنوز بستری نشده‌اند`),
      h('button', { type: 'button', onclick: () => { state.view = 'admit'; render(); } }, 'دیدن فهرست'))] : []));

    document.querySelectorAll('.tabs button').forEach((b) => {
      if (b.dataset.view === state.view) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });

    if (state.view === 'followup') {
      PatientFile.close();
      Report.close();
      if (Followup.isOpen(state.patientId)) Followup.refresh();
      else Followup.open($('view'), state.patientId, { onBack: goHome, toast });
      return;
    }
    Followup.close();
    if (state.view === 'report') {
      PatientFile.close();
      if (Report.isOpen(state.patientId)) Report.refresh();
      else Report.open($('view'), state.patientId, { onBack: goHome, toast });
      return;
    }
    Report.close();
    if (state.view === 'patient') {
      if (PatientFile.isOpen(state.patientId)) PatientFile.refresh();
      else PatientFile.open($('view'), state.patientId, { onBack: goHome, onEdit: (c) => openForm(c), toast });
      return;
    }
    PatientFile.close();
    $('view').replaceChildren({ day: dayView, week: weekView, admit: admitView, patients: patientsView }[state.view]());
  }

  /* ---------- فرم بیمار ---------- */

  const dialog = $('patient-dialog');
  const form = $('patient-form');
  const fields = form.elements;

  function fillList(id, defaults, key) {
    const used = Store.all().map((c) => c[key]).filter(Boolean);
    $(id).replaceChildren(...[...new Set([...used, ...defaults])].map((v) => h('option', { value: v })));
  }

  function dateHint() {
    const iso = J.parse(fields.date.value);
    const hint = $('f-date-hint');
    if (!fields.date.value.trim()) hint.textContent = '';
    else if (!iso) hint.textContent = 'تاریخ را به شکل سال/ماه/روز بنویسید';
    else {
      const count = activeOn(iso).filter((c) => c.id !== state.editing).length;
      hint.textContent = [J.formatLong(iso), iso < state.today && 'تاریخ گذشته است',
        count && `${J.faDigits(count)} جراحی دیگر در این روز`].filter(Boolean).join(' · ');
    }
  }

  function closePicker() {
    $('f-picker').replaceChildren();
    $('f-date-toggle').setAttribute('aria-expanded', 'false');
  }

  function openPicker() {
    renderPicker($('f-picker'), J.parse(fields.date.value), (iso) => {
      fields.date.value = J.formatShort(iso);
      closePicker();
      dateHint();
    });
    $('f-date-toggle').setAttribute('aria-expanded', 'true');
  }

  const optionsOf = (id) => [...$(id).options].map((o) => o.value);

  // فقط کادرهایی که در گفته پیدا شده‌اند پر می‌شوند
  function fillFromSpeech(text) {
    const said = Voice.parsePatient(text, { types: optionsOf('type-list'), diseases: optionsOf('disease-list') });
    const leftover = [said.rest];
    if (said.name && said.nameGuessed && fields.name.value.trim()) {
      leftover.unshift(said.name);
      said.name = '';
    }
    for (const key of ['name', 'phone', 'type', 'disease']) if (said[key]) fields[key].value = said[key];
    if (said.date) fields.date.value = J.formatShort(said.date);
    closePicker();
    dateHint();

    const empty = [['name', 'نام'], ['phone', 'شماره تماس'], ['date', 'تاریخ'], ['type', 'نوع جراحی'], ['disease', 'بیماری']]
      .filter(([key]) => !fields[key].value.trim()).map(([, label]) => label);
    const unused = leftover.filter(Boolean).join(' ');
    $('voice-status').textContent = [
      `شنیده شد: «${text}».`,
      empty.length && `هنوز خالی: ${empty.join('، ')}.`,
      unused && `در کادری ننشست: «${unused}».`,
      'پیش از ثبت بررسی کنید.',
    ].filter(Boolean).join(' ');
  }

  function record() {
    Voice.record({ button: $('f-record'), status: $('voice-status'), onText: fillFromSpeech });
  }

  function openForm(item, date) {
    state.editing = item ? item.id : null;
    Voice.stop();
    form.reset();
    $('voice-status').textContent = '';
    closePicker();
    $('form-error').textContent = '';
    $('form-title').textContent = item ? 'ویرایش بیمار' : 'بیمار جدید';
    $('f-delete').hidden = !item;
    if (item) {
      for (const key of ['name', 'phone', 'type', 'disease']) fields[key].value = item[key] || '';
      fields.date.value = J.formatShort(item.date);
    } else if (date) {
      fields.date.value = J.formatShort(date);
    }
    fillList('type-list', SURGERY_TYPES, 'type');
    fillList('disease-list', DISEASES, 'disease');
    dateHint();
    dialog.showModal();
    fields.name.focus();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = {
      name: fields.name.value.trim(),
      phone: J.latinDigits(fields.phone.value).trim(),
      date: J.parse(fields.date.value),
      type: fields.type.value.trim(),
      disease: fields.disease.value.trim(),
    };
    const problems = [
      [!data.name, 'name', 'نام بیمار را بنویسید.'],
      [data.phone.replace(/\D/g, '').length < 6 || /[^\d+\-() ]/.test(data.phone), 'phone', 'شماره تماس را درست وارد کنید.'],
      [!data.date, 'date', 'تاریخ جراحی را درست وارد کنید.'],
      [!data.type, 'type', 'نوع جراحی را بنویسید.'],
      [!data.disease, 'disease', 'بیماری را بنویسید.'],
    ].filter(([bad]) => bad);
    if (problems.length) {
      $('form-error').textContent = problems[0][2];
      fields[problems[0][1]].focus();
      return;
    }

    const previous = state.editing && Store.get(state.editing);
    // با جابه‌جایی تاریخ، بستری قبلی دیگر معتبر نیست
    if (previous && previous.date !== data.date) data.admittedAt = null;
    const saved = safely(() => {
      if (previous) Store.update(previous.id, data);
      else Store.add(data);
    }, `${data.name} برای ${J.formatLong(data.date)} ثبت شد`);
    if (!saved) return;
    dialog.close();
    if (state.view !== 'admit' && state.view !== 'patient') {
      state.date = data.date;
      render();
    }
  });

  $('f-record').addEventListener('click', record);
  dialog.addEventListener('close', () => Voice.stop());
  fields.date.addEventListener('input', () => { closePicker(); dateHint(); });
  $('f-date-toggle').addEventListener('click', () => ($('f-picker').childElementCount ? closePicker() : openPicker()));
  $('f-close').addEventListener('click', () => dialog.close());
  $('f-delete').addEventListener('click', async () => {
    const item = Store.get(state.editing);
    if (!item || !(await window.Platform.confirm(`«${item.name}» برای همیشه حذف شود؟\nبرای لغو جراحی از «لغو جراحی» استفاده کنید.`, 'حذف'))) return;
    if (PATIENT_VIEWS.includes(state.view)) state.view = state.home;
    if (safely(() => Store.remove(item.id), 'حذف شد')) {
      Files.removeCase(item.id).catch(() => toast('فایل‌های این بیمار پاک نشدند.'));
      dialog.close();
    }
  });

  /* ---------- سرآیند، زبانه‌ها، پشتیبان ---------- */

  $('new-patient').addEventListener('click', () => openForm(null, state.view === 'day' && state.date >= state.today ? state.date : null));

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    state.view = b.dataset.view;
    state.pickerOpen = false;
    state.pick = null;
    render();
  }));

  $('export').addEventListener('click', () => {
    const name = `surgery-notebook-${J.latinDigits(J.formatShort(state.today)).replace(/\//g, '-')}.json`;
    window.Platform.save(new Blob([Store.exportJson()], { type: 'application/json' }), name)
      .catch((e) => { if (e?.code !== 'declined') toast('ساخت فایل انجام نشد.'); });
  });

  $('import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const added = Store.importJson(await file.text());
      toast(`${J.faDigits(added)} مورد بازیابی شد`);
      render();
    } catch (e) {
      toast('این فایل پشتیبان خوانده نشد.');
    }
  });

  // تغییر در زبانه‌ی دیگر مرورگر، و عوض شدن روز
  window.addEventListener('storage', () => { Store.reload(); render(); });
  setInterval(() => {
    const now = J.today();
    if (now === state.today) return;
    if (state.date === state.today) state.date = now;
    state.today = now;
    render();
  }, 60000);

  render();
})();
