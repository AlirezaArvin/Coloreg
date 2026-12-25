/* کادر یک پرسش (گزینه‌ها، عدد، متن)؛ مشترک میان گزارش عمل و پیگیری */
(function () {
  'use strict';

  const J = window.Jalali;
  const { h } = window.UI;

  const has = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '');

  const labelOf = (field, value) => (field.options?.find(([v]) => v === value) || [null, value])[1];

  function answerText(field, value) {
    if (!has(value)) return '';
    if (Array.isArray(value)) return value.map((v) => labelOf(field, v)).join('، ');
    if (field.type === 'number') return `${J.faDigits(value)} ${field.unit || ''}`;
    return field.options ? labelOf(field, value) : value;
  }

  // set(key, value, redraw)؛ بدون set فقط نمایش داده می‌شود
  function question(field, values, set, fresh) {
    const value = values[field.key];
    let control;
    if (field.options) {
      control = h('div', { class: 'choices', role: 'group', 'aria-label': field.label || field.q }, field.options.map(([option, label]) => {
        const on = Array.isArray(value) ? value.includes(option) : value === option;
        return h('button', {
          type: 'button', class: 'choice', disabled: !set, 'aria-pressed': String(on),
          onclick: () => {
            if (field.type === 'one') { set(field.key, on ? '' : option); return; }
            const list = on ? value.filter((v) => v !== option)
              : option === field.exclusive ? [option]
                : [...(value || []).filter((v) => v !== field.exclusive), option];
            set(field.key, list);
          },
        }, label);
      }));
    } else if (field.type === 'long') {
      control = h('textarea', { rows: 4, readonly: !set, 'aria-label': field.q, oninput: (e) => set(field.key, e.target.value, false) }, value || '');
    } else {
      const numeric = field.type === 'number';
      control = h('div', { class: 'answer-row' },
        h('input', {
          type: 'text', readonly: !set, class: numeric ? 'short' : '', inputmode: numeric ? 'decimal' : null, 'aria-label': field.q,
          value: numeric ? J.faDigits(value || '') : value || '',
          onchange: (e) => set(field.key, numeric ? J.latinDigits(e.target.value).replace(/[^\d.]/g, '') : e.target.value.trim(), false),
        }),
        field.unit && h('span', {}, field.unit));
    }

    // commentIf: کادر توضیح فقط وقتی لازم است
    const wantsComment = field.comment && (!field.commentIf || value === field.commentIf || has(values[field.comment]));
    const note = wantsComment && h('input', {
      type: 'text', class: 'comment', readonly: !set, placeholder: set ? 'توضیح (اختیاری)' : null, 'aria-label': `توضیح: ${field.q}`,
      value: values[field.comment] || '',
      onchange: (e) => set(field.comment, e.target.value.trim(), false),
    });
    return h('div', { class: ['question', field.inline && 'inline', fresh && 'fresh'].filter(Boolean).join(' '), 'data-key': field.key },
      h('h3', {}, field.q, fresh && h('span', { class: 'chip ok' }, 'از صدا')),
      control,
      note);
  }

  Object.assign(window.UI, { has, answerText, question });
})();
