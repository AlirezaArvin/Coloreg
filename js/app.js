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

  // by: دفتر بر پایه‌ی کدام تاریخ چیده شود؛ با هر بار باز شدن برنامه، تاریخ جراحی است
  const state = { view: 'day', by: 'date', date: J.today(), today: J.today(), pickerOpen: false, editing: null, home: 'day', query: '' };

  const activeOn = (iso) => Store.onDate(iso).filter((c) => !c.cancelled);

  // روزانه و هفتگی: بیماران یک روز بر پایه‌ی تاریخ انتخاب‌شده (پذیرش همیشه بر پایه‌ی تاریخ جراحی است)
  const BY = { date: { label: 'تاریخ جراحی', noun: 'جراحی', short: 'عمل' }, admitDate: { label: 'تاریخ بستری', noun: 'بستری', short: 'بستری' } };
  const shownOn = (iso) => Store.all().filter((c) => c[state.by] === iso);
  const countOn = (iso) => shownOn(iso).filter((c) => !c.cancelled).length;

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

  /* دفتر (روزانه، هفتگی)، لیست بیماران، پذیرش، و سه صفحه‌ی هر بیمار */
  const PATIENT_VIEWS = ['patient', 'report', 'followup'];

  // صفحه‌ی بیمار تمام صفحه را می‌گیرد تا چیز دیگری حواس را پرت نکند؛ «بازگشت» به دفتر برمی‌گردد
  function openStage(view, id) {
    if (!PATIENT_VIEWS.includes(state.view)) state.home = state.view;
    state.patientId = id;
    state.view = view;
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

  // از دفتر: اولین صفحه‌ای از بیمار که این کاربر می‌بیند
  function openFirst(id) {
    const [view] = Stages.views();
    if (view) openStage(view, id);
  }

  function selectMenu(view) {
    const open = PATIENT_VIEWS.includes(state.view) && Store.get(state.patientId);
    if (view === 'day') {
      if (open) goToDate(open[state.by] || open.date);
      else goToDate(state.date);
    } else {
      state.view = view;
      render();
    }
    window.scrollTo(0, 0);
  }

  function goToDate(iso) {
    state.date = iso;
    state.view = 'day';
    state.pickerOpen = false;
    strip.date = null;
    render();
  }

  /* ---------- اجزای مشترک ---------- */

  const phoneLink = (phone) => h('a', { class: 'phone', href: `tel:${phone.replace(/[^\d+]/g, '')}`, dir: 'ltr' }, J.faDigits(phone));

  const countText = (n) => (n ? `${J.faDigits(n)} ${BY[state.by].noun}` : `بدون ${BY[state.by].noun}`);

  function bySwitch() {
    const choose = (by) => {
      state.by = by;
      render();
      document.querySelector(`.by-switch [data-by="${by}"]`)?.focus();
    };
    // بیمارانی که تاریخ بستری ندارند در این حالت دیده نمی‌شوند
    const missing = state.by === 'admitDate' ? Store.all().filter((c) => !c.cancelled && !c.admitDate && c.date >= state.today).length : 0;
    return h('div', { class: 'by-row' },
      h('div', { class: 'by-switch', role: 'group', 'aria-label': 'نمایش بر اساس' },
        h('span', {}, 'نمایش بر اساس:'),
        Object.entries(BY).map(([by, { label }]) => h('button', {
          type: 'button', 'data-by': by, 'aria-pressed': String(by === state.by), onclick: () => choose(by),
        }, label))),
      missing > 0 && h('p', { class: 'hint' }, `${J.faDigits(missing)} بیمار با جراحی پیش رو تاریخ بستری ندارد و این‌جا دیده نمی‌شود.`));
  }

  const arrow = (label, title, onclick) => h('button', { type: 'button', class: 'arrow', title, 'aria-label': title, onclick }, label);

  const pageHead = (title, subtitle, ...actions) => h('div', { class: 'page-head' },
    h('div', {}, h('h2', {}, title), h('p', {}, subtitle)),
    h('div', { class: 'head-actions' }, actions));

  /* ---------- روزانه ---------- */

  // نوار روزها پیوسته است و با کشیدن جابه‌جا می‌شود؛ هر بار ۱۰ هفته پیش و پس ساخته می‌شود
  const STRIP_WEEKS = 10;
  const STRIP_DAYS = (2 * STRIP_WEEKS + 1) * 7;
  const weekStart = (iso) => J.addDays(iso, -J.weekdayIndex(iso));
  // from: اولین روز ساخته‌شده؛ pos: شماره‌ی اولین روزِ در دید؛ date: روزی که نوار برایش تنظیم شده
  const strip = { el: null, from: null, pos: 0, date: null, movedAt: 0, dragging: false, timer: null };

  const nearEdge = () => strip.pos < 28 || strip.pos > STRIP_DAYS - 35;
  const stripMoving = () => strip.dragging || Date.now() - strip.movedAt < 300;

  // روز انتخاب‌شده در دید باشد؛ اگر هست، نوار تکان نمی‌خورد
  function aimStrip() {
    const at = strip.from && J.diffDays(state.date, strip.from);
    if (strip.date !== state.date && !(strip.from && at >= strip.pos - 0.1 && at <= strip.pos + 6.1)) {
      const first = weekStart(state.date);
      if (!strip.from) strip.from = J.addDays(first, -7 * STRIP_WEEKS);
      strip.pos = J.diffDays(first, strip.from);
    }
    strip.date = state.date;
    if (nearEdge()) {
      const first = J.addDays(strip.from, Math.round(strip.pos));
      strip.from = J.addDays(weekStart(first), -7 * STRIP_WEEKS);
      strip.pos = J.diffDays(first, strip.from);
    }
  }

  const stripStep = () => Math.abs(strip.el.children[1].getBoundingClientRect().left - strip.el.children[0].getBoundingClientRect().left);

  // در صفحه‌ی راست‌به‌چپ، scrollLeft به سوی روزهای بعد منفی می‌شود
  function placeStrip() {
    if (!strip.el?.isConnected) return;
    strip.el.scrollLeft = -strip.pos * stripStep();
    showTodayButton();
  }

  function showTodayButton() {
    const at = J.diffDays(state.today, strip.from);
    const button = $('go-today');
    if (button) button.hidden = state.date === state.today && at > strip.pos - 0.6 && at < strip.pos + 6.6;
  }

  function stripScrolled() {
    if (!strip.el?.isConnected) return;
    strip.pos = -strip.el.scrollLeft / stripStep();
    strip.movedAt = Date.now();
    showTodayButton();
    clearTimeout(strip.timer);
    strip.timer = setTimeout(stripSettled, 350);
  }

  // نزدیک انتها، روزهای بعدی ساخته می‌شوند تا نوار تمام نشود
  function stripSettled() {
    if (state.view === 'day' && !strip.dragging && nearEdge()) render();
  }

  // لمس و ترک‌پد را خود مرورگر جابه‌جا می‌کند؛ این فقط برای کشیدن با ماوس است
  function dragWithMouse(el) {
    let from = null;
    let speed = 0;
    let last = null;
    let dragged = false;
    el.addEventListener('pointerdown', (event) => {
      dragged = false;
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      from = { x: event.clientX, left: el.scrollLeft };
      last = { x: event.clientX, at: event.timeStamp };
      speed = 0;
    });
    el.addEventListener('pointermove', (event) => {
      if (!from) return;
      const moved = event.clientX - from.x;
      if (!strip.dragging) {
        if (Math.abs(moved) < 6) return; // لرزش دست هنگام کلیک
        strip.dragging = dragged = true;
        el.setPointerCapture(event.pointerId);
        el.classList.add('dragging');
      }
      el.scrollLeft = from.left - moved;
      const time = event.timeStamp - last.at;
      if (time > 0) speed = (event.clientX - last.x) / time;
      last = { x: event.clientX, at: event.timeStamp };
    });
    const end = (event) => {
      if (!from) return;
      from = null;
      if (!strip.dragging) return;
      strip.dragging = false;
      el.classList.remove('dragging');
      if (event.timeStamp - last.at > 80) speed = 0;
      // کمی ادامه‌ی حرکت، و ایستادن روی مرز یک روز
      const step = stripStep();
      const target = Math.round((el.scrollLeft - speed * 200) / step) * step;
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollTo({ left: target, behavior: calm ? 'auto' : 'smooth' });
      strip.movedAt = Date.now();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // رها کردن پس از کشیدن، انتخاب روز نیست
    el.addEventListener('click', (event) => {
      if (dragged) { event.stopPropagation(); event.preventDefault(); }
      dragged = false;
    }, true);
  }

  function weekStrip() {
    aimStrip();
    const counts = new Map();
    for (const c of Store.all()) if (!c.cancelled) counts.set(c[state.by], (counts.get(c[state.by]) || 0) + 1);
    const selectedWeek = weekStart(state.date);
    const boxes = Array.from({ length: STRIP_DAYS }, (_, i) => {
      const iso = J.addDays(strip.from, i);
      const count = counts.get(iso) || 0;
      const { jm, jd } = J.toJalali(iso);
      return h('button', {
        type: 'button',
        class: ['daybox', iso === state.date && 'selected', iso === state.today && 'today'].filter(Boolean).join(' '),
        'data-date': iso,
        // با کلید Tab فقط از هفته‌ی انتخاب‌شده می‌گذریم، نه از یک سال
        tabindex: weekStart(iso) === selectedWeek ? null : '-1',
        'aria-pressed': String(iso === state.date),
        'aria-label': `${J.formatLong(iso)}، ${countText(count)}`,
        onclick: () => goToDate(iso),
      },
        h('span', { class: 'daybox-name' }, iso === state.today ? 'امروز' : J.WEEKDAYS[i % 7]),
        h('span', { class: 'daybox-short' }, ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'][i % 7]),
        h('span', { class: 'daybox-num' }, J.faDigits(jd)),
        h('span', { class: 'daybox-month' }, J.MONTHS[jm - 1]),
        h('span', { class: count ? 'daybox-count' : 'daybox-count none' }, count ? [J.faDigits(count), h('span', { class: state.by === 'date' ? null : 'wide-only' }, ` ${BY[state.by].short}`)] : '—'));
    });
    strip.el = h('div', { class: 'strip', onscroll: stripScrolled, ondragstart: (event) => event.preventDefault() }, boxes);
    dragWithMouse(strip.el);

    return h('div', { class: 'strip-row' },
      arrow('›', 'هفته‌ی قبل', () => goToDate(J.addDays(state.date, -7))),
      strip.el,
      arrow('‹', 'هفته‌ی بعد', () => goToDate(J.addDays(state.date, 7))));
  }

  // رنگ هر درجه‌ی سختی همان رنگ دکمه‌اش در فرم بیمار است
  const levelColor = (c) => [...document.querySelectorAll('.level input')].find((r) => r.value === c.difficulty)?.dataset.color;
  const cardClass = (base, c) => [base, c.cancelled && 'cancelled', levelColor(c) && `leveled ${levelColor(c)}`].filter(Boolean).join(' ');
  const levelChip = (c) => levelColor(c) && h('span', { class: 'level-chip', title: 'سختی جراحی' }, c.difficulty);
  // تاریخی که دفتر بر پایه‌ی آن چیده نشده است
  const otherDate = (c, format) => {
    const other = state.by === 'date' ? 'admitDate' : 'date';
    return c[other] && h('span', { class: 'other-date' }, `${BY[other].noun}: ${format(c[other])}`);
  };

  function patientBox(c, number) {
    return h('article', { class: cardClass('patient', c) },
      h('div', { class: 'patient-top' },
        h('span', { class: 'num' }, J.faDigits(number)),
        h('h3', {}, c.name),
        c.cancelled && h('span', { class: 'chip off' }, 'لغو شد'),
        !c.cancelled && c.admittedAt && h('span', { class: 'chip ok' }, '✓ بستری شد')),
      h('p', { class: 'surgery' }, c.type),
      levelChip(c),
      h('p', { class: 'disease' }, c.disease),
      otherDate(c, J.formatLong),
      phoneLink(c.phone),
      Store.can('file') && h('button', { type: 'button', class: 'open-file', onclick: () => openFile(c.id) }, '📂 پرونده‌ی بیمار'),
      Store.can('report') && h('button', { type: 'button', class: 'open-file', onclick: () => openReport(c.id) }, '📝 گزارش عمل'),
      Store.can('followup') && h('button', { type: 'button', class: 'open-file', onclick: () => openFollowup(c.id) }, '🗓 پیگیری'),
      Store.can('register') && h('div', { class: 'patient-tools' },
        h('button', { type: 'button', onclick: () => openForm(c) }, 'ویرایش'),
        h('button', {
          type: 'button',
          onclick: () => safely(() => Store.update(c.id, { cancelled: !c.cancelled }), c.cancelled ? 'جراحی بازگردانده شد' : 'جراحی لغو شد'),
        }, c.cancelled ? 'بازگرداندن' : 'لغو جراحی')));
  }

  function dayView() {
    const list = shownOn(state.date);
    const picker = h('div', {});
    if (state.pickerOpen) renderPicker(picker, state.date, goToDate, { on: countOn, noun: BY[state.by].noun });

    return h('section', {},
      Store.can('register') && h('button', {
        type: 'button', class: 'voice-bar',
        onclick: () => { openForm(null, state.date); record(); },
      },
        h('span', { class: 'voice-icon', 'aria-hidden': 'true' }, '🎤'),
        h('span', { class: 'voice-text' },
          h('strong', {}, 'ثبت بیمار با صدا'),
          h('span', {}, `${state.by === 'date' ? 'برای' : 'بستری در'} ${J.formatLong(state.date)}`))),
      bySwitch(),
      weekStrip(),
      pageHead(J.formatLong(state.date), countText(countOn(state.date)),
        h('button', { type: 'button', id: 'go-today', onclick: () => goToDate(state.today) }, 'امروز'),
        h('button', { type: 'button', 'aria-expanded': String(state.pickerOpen), onclick: () => { state.pickerOpen = !state.pickerOpen; render(); } }, '📅 تقویم')),
      picker,
      h('div', { class: 'grid' },
        list.map((c, i) => patientBox(c, i + 1)),
        Store.can('register') && h('button', { type: 'button', class: 'add-box', onclick: () => openForm(null, state.date) },
          h('span', { class: 'plus' }, '＋'),
          h('span', {}, 'افزودن بیمار در این روز'))));
  }

  /* ---------- هفتگی ---------- */

  function weekColumn(iso) {
    const list = shownOn(iso);
    return h('div', { class: iso === state.today ? 'week-day is-today' : 'week-day' },
      h('div', { class: 'week-day-head' },
        h('button', { type: 'button', class: 'plain title', onclick: () => goToDate(iso) },
          h('strong', {}, J.WEEKDAYS[J.weekdayIndex(iso)]),
          h('span', {}, J.formatShort(iso))),
        Store.can('register') && h('button', { type: 'button', class: 'add', title: 'بیمار جدید در این روز', 'aria-label': `بیمار جدید در ${J.formatLong(iso)}`, onclick: () => openForm(null, iso) }, '＋')),
      list.map((c) => h('button', { type: 'button', class: cardClass('week-item', c), onclick: () => openFirst(c.id) },
        h('strong', {}, c.name),
        h('span', {}, c.type),
        levelChip(c),
        otherDate(c, J.formatShort))));
  }

  function weekView() {
    const start = J.addDays(state.date, -J.weekdayIndex(state.date));
    const days = Array.from({ length: 7 }, (_, i) => J.addDays(start, i));
    const total = days.reduce((sum, d) => sum + countOn(d), 0);
    const move = (n) => { state.date = J.addDays(state.date, n); render(); };

    return h('section', {},
      bySwitch(),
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
          type: 'checkbox', checked: admitted, disabled: !Store.can('register'), 'data-id': c.id,
          onchange: (event) => {
            const value = event.target.checked ? new Date().toISOString() : null;
            safely(() => Store.update(c.id, { admittedAt: value }), value ? `${c.name}: بستری شد` : null);
            document.querySelector(`input[data-id="${c.id}"]`)?.focus();
          },
        }),
        h('span', {}, 'بستری شد')),
      h('button', { type: 'button', class: 'plain who', onclick: () => openFirst(c.id) },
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
      pageHead('بیماران سه روز آینده', 'بر اساس تاریخ جراحی'),
      ADMIT_DAYS.map(admitSection));
  }

  const patientsView = () => Stages.patients({
    query: state.query,
    onQuery: (text) => { state.query = text; },
    onOpen: openStage,
  });

  /* ---------- رسم ---------- */

  function render() {
    const book = Store.can('book');
    // بدون دفتر جراحی، راه رسیدن به بیمار لیست بیماران است
    const admit = Store.can('admit');
    if (!book && !PATIENT_VIEWS.includes(state.view) && !(admit && state.view === 'admit')) {
      state.view = state.home = Stages.views().length ? 'patients' : 'admit';
    }
    const inBook = ['day', 'week'].includes(state.view);
    $('page-title').textContent = inBook ? 'دفتر جراحی' : state.view === 'admit' ? 'پذیرش' : 'لیست بیماران';
    $('book-tabs').hidden = !inBook;
    $('new-patient').hidden = !Store.can('register');
    for (const id of ['export', 'import']) $(id).hidden = !Store.can('backup');
    $('export').title = 'فایل پشتیبان فقط اطلاعات بیماران را دارد، نه عکس‌ها و PDFها';
    if (!book && !admit && !Stages.views().length) {
      $('stages').replaceChildren();
      $('patient-tabs').hidden = true;
      $('view').replaceChildren(h('p', { class: 'loading' }, 'برای این حساب هنوز دسترسی‌ای تعیین نشده است. از مدیر بخواهید دسترسی شما را تعیین کند.'));
      return;
    }

    const pending = admit ? notAdmitted().length : 0;

    $('today-label').textContent = `امروز: ${J.formatLong(state.today)}`;

    const inFile = PATIENT_VIEWS.includes(state.view);
    document.body.classList.toggle('in-file', inFile);
    Stages.bar($('stages'), inBook ? 'day' : inFile ? 'patients' : state.view, selectMenu, pending);
    Stages.pages($('patient-tabs'), state.view, inFile ? Store.get(state.patientId) : null, (view) => openStage(view, state.patientId));

    $('alert').replaceChildren(...(pending && !inFile && state.view !== 'admit' ? [h('div', { class: 'alert' },
      h('span', {}, `🔔 ${J.faDigits(pending)} بیمار در سه روز آینده هنوز بستری نشده‌اند`),
      h('button', { type: 'button', onclick: () => { state.view = 'admit'; render(); } }, 'دیدن فهرست'))] : []));

    document.querySelectorAll('#book-tabs button').forEach((b) => {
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
    if (state.view === 'day') placeStrip();
    else strip.date = null;
  }

  /* ---------- فرم بیمار ---------- */

  const dialog = $('patient-dialog');
  const form = $('patient-form');
  const fields = form.elements;

  function fillList(id, defaults, key) {
    const used = Store.all().map((c) => c[key]).filter(Boolean);
    $(id).replaceChildren(...[...new Set([...used, ...defaults])].map((v) => h('option', { value: v })));
  }

  const others = (list) => list.filter((c) => !c.cancelled && c.id !== state.editing).length;

  // دو کادر تاریخ با یک رفتار: نوشتن یا انتخاب از تقویم، و یادداشت زیر کادر
  function dateField(name, id, { on, noun, note }) {
    const input = fields[name];
    const [toggle, hint, box] = ['toggle', 'hint', 'picker'].map((part) => $(`${id}-${part}`));

    function showHint() {
      const iso = J.parse(input.value);
      if (!input.value.trim()) hint.textContent = '';
      else if (!iso) hint.textContent = 'تاریخ را به شکل سال/ماه/روز بنویسید';
      else {
        const count = others(on(iso));
        hint.textContent = [J.formatLong(iso), iso < state.today && 'تاریخ گذشته است', note && note(iso),
          count && `${J.faDigits(count)} ${noun} دیگر در این روز`].filter(Boolean).join(' · ');
      }
    }
    function close() {
      box.replaceChildren();
      toggle.setAttribute('aria-expanded', 'false');
    }
    function open() {
      renderPicker(box, J.parse(input.value), (iso) => {
        input.value = J.formatShort(iso);
        close();
        dateHints();
      }, { on: (iso) => on(iso).filter((c) => !c.cancelled).length, noun });
      toggle.setAttribute('aria-expanded', 'true');
    }
    input.addEventListener('input', () => { close(); dateHints(); });
    toggle.addEventListener('click', () => (box.childElementCount ? close() : open()));
    return { showHint, close };
  }

  const dateFields = [
    dateField('date', 'f-date', { on: Store.onDate, noun: 'جراحی' }),
    dateField('admitDate', 'f-admit', {
      on: (iso) => Store.all().filter((c) => c.admitDate === iso),
      noun: 'بستری',
      note: (iso) => { const surgery = J.parse(fields.date.value); return surgery && iso > surgery && 'پس از تاریخ جراحی است'; },
    }),
  ];
  const dateHints = () => dateFields.forEach((f) => f.showHint());
  const closePickers = () => dateFields.forEach((f) => f.close());

  const optionsOf = (id) => [...$(id).options].map((o) => o.value);

  // فقط کادرهایی که در گفته پیدا شده‌اند پر می‌شوند
  function fillFromSpeech(text) {
    const said = Voice.parsePatient(text, { types: optionsOf('type-list'), diseases: optionsOf('disease-list'), difficulties: [...fields.difficulty].map((r) => r.value) });
    const leftover = [said.rest];
    if (said.name && said.nameGuessed && fields.name.value.trim()) {
      leftover.unshift(said.name);
      said.name = '';
    }
    for (const key of ['name', 'phone', 'type', 'difficulty', 'disease']) if (said[key]) fields[key].value = said[key];
    for (const key of ['date', 'admitDate']) if (said[key]) fields[key].value = J.formatShort(said[key]);
    closePickers();
    dateHints();

    const empty = [['name', 'نام'], ['date', 'تاریخ جراحی'], ['admitDate', 'تاریخ بستری'], ['type', 'نوع جراحی'],
      ['difficulty', 'سختی جراحی'], ['disease', 'بیماری'], ['phone', 'شماره تماس']]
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
    closePickers();
    $('form-error').textContent = '';
    $('form-title').textContent = item ? 'ویرایش بیمار' : 'بیمار جدید';
    $('f-delete').hidden = !item || !Store.can('delete');
    if (item) {
      for (const key of ['name', 'phone', 'type', 'difficulty', 'disease']) fields[key].value = item[key] || '';
      fields.date.value = J.formatShort(item.date);
      if (item.admitDate) fields.admitDate.value = J.formatShort(item.admitDate);
    } else if (date) {
      fields[state.by].value = J.formatShort(date);
    }
    fillList('type-list', SURGERY_TYPES, 'type');
    fillList('disease-list', DISEASES, 'disease');
    dateHints();
    dialog.showModal();
    fields.name.focus();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = {
      name: fields.name.value.trim(),
      phone: J.latinDigits(fields.phone.value).trim(),
      date: J.parse(fields.date.value),
      admitDate: J.parse(fields.admitDate.value),
      type: fields.type.value.trim(),
      difficulty: fields.difficulty.value,
      disease: fields.disease.value.trim(),
    };
    const previous = state.editing && Store.get(state.editing);
    // بیمارانی که پیش از این دو کادر ثبت شده‌اند بدون آن‌ها هم ویرایش می‌شوند
    const older = (key) => previous && !previous[key];
    const problems = [
      [!data.name, 'name', 'نام بیمار را بنویسید.'],
      [!data.date, 'date', 'تاریخ جراحی را درست وارد کنید.'],
      [!data.admitDate && !(older('admitDate') && !fields.admitDate.value.trim()), 'admitDate', 'تاریخ بستری را درست وارد کنید.'],
      [!data.type, 'type', 'نوع جراحی را بنویسید.'],
      [!data.difficulty && !older('difficulty'), 'difficulty', 'سختی جراحی را انتخاب کنید.'],
      [!data.disease, 'disease', 'بیماری را بنویسید.'],
      [data.phone.replace(/\D/g, '').length < 6 || /[^\d+\-() ]/.test(data.phone), 'phone', 'شماره تماس را درست وارد کنید.'],
    ].filter(([bad]) => bad);
    if (problems.length) {
      $('form-error').textContent = problems[0][2];
      const field = fields[problems[0][1]];
      (field.length ? field[0] : field).focus();
      return;
    }

    // با جابه‌جایی تاریخ، بستری قبلی دیگر معتبر نیست
    if (previous && previous.date !== data.date) data.admittedAt = null;
    const saved = safely(() => {
      if (previous) Store.update(previous.id, data);
      else Store.add(data);
    }, `${data.name} برای ${J.formatLong(data.date)} ثبت شد`);
    if (!saved) return;
    dialog.close();
    if (state.view !== 'admit' && state.view !== 'patient') {
      state.date = data[state.by] || data.date;
      render();
    }
  });

  $('f-record').addEventListener('click', record);
  dialog.addEventListener('close', () => Voice.stop());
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

  document.querySelectorAll('#book-tabs button').forEach((b) => b.addEventListener('click', () => {
    state.view = b.dataset.view;
    state.pickerOpen = false;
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
  window.addEventListener('storage', () => { Store.reload(); refresh(); });

  // تغییر رسیده از سرور؛ تا وقتی کاربر می‌نویسد یا نوار روزها را می‌کشد، صفحه دوباره کشیده نمی‌شود
  let waiting = false;
  function refresh() {
    const active = document.activeElement;
    const typing = $('view').contains(active) && ['INPUT', 'TEXTAREA'].includes(active.tagName) && active.type !== 'checkbox';
    waiting = typing || (state.view === 'day' && stripMoving());
    if (!waiting) render();
  }
  setInterval(() => { if (waiting) refresh(); }, 2000);
  window.addEventListener('resize', placeStrip);

  setInterval(() => {
    const now = J.today();
    if (now === state.today) return;
    if (state.date === state.today) state.date = now;
    state.today = now;
    render();
  }, 60000);

  /* ---------- سرور ---------- */

  $('storage-note').textContent = Store.remote
    ? 'اطلاعات روی سرور نگه‌داری می‌شود.'
    : 'اطلاعات فقط در همین مرورگر و روی همین دستگاه نگه‌داری می‌شود. عکس‌ها و PDFها در فایل پشتیبان نیستند.';

  function syncNote({ pending, offline }) {
    $('sync').hidden = !pending && !offline;
    $('sync').textContent = !offline ? 'در حال ذخیره روی سرور…'
      : pending ? `⚠ ارتباط با سرور قطع است؛ ${J.faDigits(pending)} تغییر هنوز فقط روی این دستگاه است`
        : '⚠ ارتباط با سرور قطع است؛ اطلاعات ممکن است تازه نباشد';
    $('sync').classList.toggle('bad', offline);
  }

  // داده‌هایی که پیش از آمدن سرور در این مرورگر ثبت شده‌اند
  function offerMove() {
    const count = Store.can('backup') ? Store.localCount() : 0;
    if (!count) return;
    const button = h('button', { type: 'button', onclick: move }, 'انتقال به سرور');
    async function move() {
      button.disabled = true;
      try {
        await Store.moveLocal(Files.moveToServer);
        $('move-local').replaceChildren();
        toast('همه‌ی اطلاعات این مرورگر به سرور منتقل شد');
      } catch (e) {
        button.disabled = false;
        toast('انتقال کامل نشد؛ چیزی از دست نرفته است. دوباره امتحان کنید.');
      }
      render();
    }
    $('move-local').replaceChildren(h('div', { class: 'alert' },
      h('span', {}, `${J.faDigits(count)} بیمار فقط در این مرورگر ثبت شده و هنوز روی سرور نیست`), button));
  }

  function start() {
    if (!document.body.classList.contains('not-ready')) {
      // نشست وسط کار تمام شده بود؛ صفحه‌ی باز و نوشته‌ها سر جایشان می‌مانند
      Store.flush().then(Store.poll).catch(() => {});
      return;
    }
    $('view').replaceChildren(h('p', { class: 'loading' }, 'در حال خواندن اطلاعات…'));
    Store.ready().then(() => {
      if (Store.role() === 'admin') { location.replace('admin.html'); return; }
      document.body.classList.remove('not-ready');
      render();
      offerMove();
      $('logout').hidden = !Store.user(); // وقتی ورود روی سرور خاموش است نامی هم نیست
      $('logout').textContent = `خروج (${Store.user()})`;
    }, (e) => {
      if (e.status === 401) return; // صفحه‌ی ورود باز شده و پس از ورود دوباره به این‌جا می‌آید
      $('view').replaceChildren(h('div', { class: 'alert', role: 'alert' },
        h('span', {}, 'ارتباط با سرور برقرار نشد؛ فهرست بیماران در دسترس نیست.'),
        h('button', { type: 'button', onclick: start }, 'تلاش دوباره')));
    });
  }

  Store.listen({
    onChange: refresh,
    onSync: syncNote,
    onLogin: () => window.Login.show(start),
    onRejected: (op, error) => toast(error.denied ? 'یک تغییر ثبت نشد؛ شما به آن دسترسی ندارید.' : 'یک تغییر ثبت نشد؛ شاید این بیمار روی دستگاه دیگری حذف شده باشد.'),
  });
  $('logout').addEventListener('click', async () => {
    try {
      await Store.logout();
    } catch (e) {
      if (e.status !== 401) toast('خروج انجام نشد؛ ارتباط با سرور را بررسی کنید.');
      return;
    }
    location.reload(); // چیزی از بیماران در حافظه‌ی صفحه نماند
  });
  document.body.classList.add('not-ready');
  start();
})();
