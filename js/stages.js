/* پیوند مرحله‌ها: نوار مرحله‌ها در همه‌ی صفحه‌ها و فهرست بیماران */
(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Voice = window.Voice;
  const Files = window.Files;
  const { h, has } = window.UI;

  const STAGES = [
    { view: 'day', title: 'دفتر جراحی' },
    { view: 'patient', title: 'پرونده‌ی بیمار' },
    { view: 'report', title: 'گزارش عمل' },
    { view: 'followup', title: 'پیگیری' },
  ];
  const PATIENT_STAGES = STAGES.slice(1);

  // آیا در این مرحله چیزی ثبت شده است؟ (فایل‌های پرونده جداگانه بررسی می‌شوند)
  const RECORDED = {
    patient: (c) => [...Object.values(c.brief || {}), ...Object.values(c.notes || {})].some((v) => String(v).trim()),
    report: (c) => Object.values(c.report?.values || {}).some(has),
    followup: (c) => Boolean(c.followup?.visits?.length) || Object.values(c.followup?.discharge || {}).some(has),
  };

  function mark(button, done) {
    button.classList.toggle('done', done);
    if (done) button.title = 'ثبت شده';
  }

  // دکمه‌ی یک مرحله برای یک بیمار، با نشان «✓» اگر چیزی در آن ثبت شده باشد
  function stageButton(stage, item, props, ...children) {
    const button = h('button', { type: 'button', ...props }, children);
    if (item && RECORDED[stage.view]) {
      mark(button, RECORDED[stage.view](item));
      if (stage.view === 'patient') Files.pages(item.id).then((pages) => { if (pages.length) mark(button, true); }, () => {});
    }
    return button;
  }

  // current: نام نمای مرحله‌ی جاری؛ item: بیماری که صفحه‌اش باز است (یا تهی)
  function bar(container, current, item, onSelect) {
    container.replaceChildren(...STAGES.map((stage, i) => stageButton(stage, item,
      { 'aria-current': stage.view === current ? 'step' : null, onclick: () => onSelect(stage.view) },
      h('span', { class: 'stage-num' }, J.faDigits(i + 1)),
      h('span', { class: 'stage-title' }, stage.title))));
  }

  const plain = (text) => J.latinDigits(Voice.normalize(text || '')).replace(/[‌\s]/g, '').toLowerCase();

  // فهرست همه‌ی بیماران؛ pick: مرحله‌ای که کاربر دنبالش است
  function patients({ query, pick, onQuery, onOpen }) {
    const list = h('ul', { class: 'patient-list' });
    const all = Store.all().sort((a, b) => b.date.localeCompare(a.date));

    function fill(text) {
      const wanted = plain(text);
      const found = all.filter((c) => !wanted
        || [c.name, c.phone, c.disease, c.type, J.formatShort(c.date)].some((v) => plain(v).includes(wanted)));
      list.replaceChildren(...found.map((c) => h('li', {},
        h('div', { class: 'who' },
          h('strong', {}, c.name, c.cancelled && h('span', { class: 'chip off' }, 'لغو شد')),
          h('span', {}, [c.disease, c.type, J.formatShort(c.date)].filter(Boolean).join(' · '))),
        h('div', { class: 'stage-links' }, PATIENT_STAGES.map((stage) => stageButton(stage, c,
          { class: stage.view === pick ? 'primary' : null, onclick: () => onOpen(stage.view, c.id) },
          stage.title))))));
      if (!found.length) list.replaceChildren(h('li', { class: 'empty' }, all.length ? 'بیماری پیدا نشد' : 'هنوز بیماری ثبت نشده است'));
    }

    fill(query);
    const chosen = PATIENT_STAGES.find((s) => s.view === pick);
    return h('section', {},
      h('div', { class: 'page-head' },
        h('div', {},
          h('h2', {}, chosen ? `بیمار را برای «${chosen.title}» انتخاب کنید` : 'بیماران'),
          h('p', {}, '✓ یعنی در آن مرحله چیزی ثبت شده است'))),
      h('input', {
        type: 'search', class: 'search', value: query, placeholder: 'جست‌وجو: نام، شماره، بیماری، عمل یا تاریخ',
        'aria-label': 'جست‌وجوی بیمار', oninput: (e) => { onQuery(e.target.value); fill(e.target.value); },
      }),
      list);
  }

  window.Stages = { bar, patients };
})();
