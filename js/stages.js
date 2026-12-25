/* منوی اصلی، صفحه‌های هر بیمار (پرونده، گزارش عمل، پیگیری) و لیست بیماران */
(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Voice = window.Voice;
  const Files = window.Files;
  const { h, has } = window.UI;

  const STAGES = [
    { view: 'patient', need: 'file', title: 'پرونده‌ی بیمار' },
    { view: 'report', need: 'report', title: 'گزارش عمل' },
    { view: 'followup', need: 'followup', title: 'پیگیری' },
  ];
  const patientStages = () => STAGES.filter((s) => Store.can(s.need));

  // لیست بیماران برای کسی است که دست‌کم یکی از صفحه‌های بیمار را می‌بیند
  const menu = () => [
    Store.can('book') && { view: 'day', title: 'دفتر جراحی' },
    patientStages().length > 0 && { view: 'patients', title: 'لیست بیماران' },
    Store.can('admit') && { view: 'admit', title: 'پذیرش' },
  ].filter(Boolean);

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
      if (stage.view === 'patient') Files.hasPages(item.id).then((yes) => { if (yes) mark(button, true); }, () => {});
    }
    return button;
  }

  // pending: شمار بیمارانی که در پذیرش منتظرند
  function bar(container, current, onSelect, pending) {
    container.replaceChildren(...menu().map((item, i) => h('button',
      { type: 'button', 'aria-current': item.view === current ? 'page' : null, onclick: () => onSelect(item.view) },
      h('span', { class: 'stage-num' }, J.faDigits(i + 1)),
      h('span', { class: 'stage-title' }, item.title),
      item.view === 'admit' && pending > 0 && h('span', { class: 'badge', title: 'هنوز بستری نشده‌اند' }, J.faDigits(pending)))));
  }

  // صفحه‌های بیماری که باز است؛ item تهی یعنی بیماری باز نیست
  function pages(container, current, item, onSelect) {
    container.hidden = !item;
    container.replaceChildren(...(item ? patientStages() : []).map((stage) => stageButton(stage, item,
      { 'aria-current': stage.view === current ? 'page' : null, onclick: () => onSelect(stage.view) }, stage.title)));
  }

  const plain = (text) => J.latinDigits(Voice.normalize(text || '')).replace(/[‌\s]/g, '').toLowerCase();

  function patients({ query, onQuery, onOpen }) {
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
        h('div', { class: 'stage-links' }, patientStages().map((stage) => stageButton(stage, c,
          { onclick: () => onOpen(stage.view, c.id) }, stage.title))))));
      if (!found.length) list.replaceChildren(h('li', { class: 'empty' }, all.length ? 'بیماری پیدا نشد' : 'هنوز بیماری ثبت نشده است'));
    }

    fill(query);
    return h('section', {},
      h('div', { class: 'page-head' },
        h('div', {},
          h('h2', {}, `${J.faDigits(all.length)} بیمار`),
          h('p', {}, '✓ یعنی در آن صفحه چیزی ثبت شده است'))),
      h('input', {
        type: 'search', class: 'search', value: query, placeholder: 'جست‌وجو: نام، شماره، بیماری، عمل یا تاریخ',
        'aria-label': 'جست‌وجوی بیمار', oninput: (e) => { onQuery(e.target.value); fill(e.target.value); },
      }),
      list);
  }

  window.Stages = { bar, pages, patients, views: () => patientStages().map((s) => s.view) };
})();
