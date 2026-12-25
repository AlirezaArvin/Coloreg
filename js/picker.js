/* تقویم خورشیدی برای انتخاب تاریخ */
(function () {
  'use strict';

  const J = window.Jalali;

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'class') el.className = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  const SURGERIES = { on: (iso) => window.Store.onDate(iso).filter((c) => !c.cancelled).length, noun: 'جراحی' };

  // counted: آنچه روزهای پر را نشان می‌دهد
  function renderPicker(container, selected, onPick, counted = SURGERIES) {
    let { jy, jm } = J.toJalali(selected || J.today());

    function shift(months) {
      const index = jy * 12 + (jm - 1) + months;
      jy = Math.floor(index / 12);
      jm = (index % 12) + 1;
      draw();
    }

    const nav = (label, title, months) => h('button', { type: 'button', class: 'nav', title, 'aria-label': title, onclick: () => shift(months) }, label);

    function draw() {
      const first = J.fromJalali(jy, jm, 1);
      const cells = [];
      for (let i = 0; i < J.weekdayIndex(first); i++) cells.push(h('span', {}));
      for (let d = 1; d <= J.monthLength(jy, jm); d++) {
        const iso = J.fromJalali(jy, jm, d);
        const count = counted.on(iso);
        cells.push(h('button', {
          type: 'button',
          class: ['day', iso === selected && 'selected', iso === J.today() && 'today', count && 'busy'].filter(Boolean).join(' '),
          'data-date': iso,
          title: count ? `${J.faDigits(count)} ${counted.noun}` : null,
          'aria-label': J.formatLong(iso),
          onclick: () => onPick(iso),
        }, J.faDigits(d)));
      }

      container.replaceChildren(h('div', { class: 'picker' },
        h('div', { class: 'picker-head' },
          nav('»', 'سال قبل', -12),
          nav('›', 'ماه قبل', -1),
          h('strong', {}, `${J.MONTHS[jm - 1]} ${J.faDigits(jy)}`),
          nav('‹', 'ماه بعد', 1),
          nav('«', 'سال بعد', 12)),
        h('div', { class: 'picker-grid' },
          ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((w) => h('span', { class: 'wd' }, w)),
          cells),
        h('button', { type: 'button', class: 'link', onclick: () => onPick(J.today()) }, 'برو به امروز')));
    }

    draw();
  }

  window.UI = { h, renderPicker };
})();
