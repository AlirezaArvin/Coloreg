/* گزارش عمل: هر بار یک بخش، ضبط کل گزارش یا یک بخش، و مرور پیش از تأیید */
(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Voice = window.Voice;
  const Parse = window.ReportParse;
  const SCHEMA = window.REPORT_SCHEMA;
  const { h, has, answerText } = window.UI;

  const REVIEW = 'review';
  // { root, id, tab, fresh: Set, undo, voice: {}, onBack, toast }
  let ctx = null;

  const item = () => Store.get(ctx.id);
  const editable = () => Store.can('report_edit');
  const valuesOf = (caseId) => Store.get(caseId)?.report?.values || {};

  function visible(field, values) {
    if (field.showIf) return values[field.showIf[0]] === field.showIf[1] || has(values[field.key]);
    if (field.rectal) {
      const site = values[Parse.keys.site] || [];
      return has(values[field.key]) || site.includes('Rectal Tumor Location') || site.includes('Rectosigmoid J.');
    }
    return true;
  }

  function write(caseId, values) {
    // محل درن بدون درن معنا ندارد
    if (values[Parse.keys.drain] === 'No drain') delete values[Parse.keys.drainAt];
    try {
      Store.update(caseId, { report: { values, updatedAt: new Date().toISOString() } });
      return true;
    } catch (e) {
      ctx?.toast('ذخیره نشد. فضای مرورگر را بررسی کنید.');
      return false;
    }
  }

  function set(key, value, redraw = true) {
    const values = { ...valuesOf(ctx.id), [key]: value };
    if (!has(value)) delete values[key];
    ctx.fresh.delete(key);
    write(ctx.id, values);
    if (redraw) draw();
  }

  // فقط پاسخ‌هایی که از آخرین ضبط آمده و دستی عوض نشده‌اند برمی‌گردند
  function undoLast() {
    const values = { ...valuesOf(ctx.id) };
    const keys = [...ctx.fresh];
    if (ctx.fresh.has(Parse.keys.drain) && !has(values[Parse.keys.drainAt])) keys.push(Parse.keys.drainAt);
    for (const key of keys) {
      if (has(ctx.undo[key])) values[key] = ctx.undo[key];
      else delete values[key];
    }
    if (!write(ctx.id, values)) return;
    ctx.undo = null;
    ctx.fresh = new Set();
    draw();
  }

  /* ---------- صدا ---------- */

  // ضبط کل گزارش (section تهی) یا یک بخش
  function voiceControl(section) {
    const id = section ? section.id : 'all';
    if (ctx.voice[id]) return ctx.voice[id];
    const caseId = ctx.id;
    const label = section ? '🎤 ضبط این بخش' : '🎤 ضبط کل گزارش';
    const status = h('p', { class: 'voice-status', 'aria-live': 'polite' });
    const button = h('button', {
      type: 'button', class: section ? 'record' : 'record big', 'aria-pressed': 'false', 'data-idle': label, 'data-busy': '⏹ پایان ضبط',
      onclick: () => Voice.record({ button, status, onText: (text) => heard(caseId, section, text, status) }),
    }, label);
    ctx.voice[id] = { button, status };
    return ctx.voice[id];
  }

  function heard(caseId, section, text, status) {
    const before = valuesOf(caseId);
    const only = section && section.fields.flatMap((f) => (f.comment ? [f.key, f.comment] : [f.key]));
    const { changes, negated, leftover } = Parse.parse(text, before, only);
    const changed = Object.keys(changes);
    if (changed.length && !write(caseId, { ...before, ...changes })) return;
    if (!ctx || ctx.id !== caseId) return;

    status.textContent = [
      `شنیده شد: «${text}».`,
      changed.length ? `${J.faDigits(changed.length)} پاسخ پر شد؛ بررسی کنید.` : 'پاسخی از این گفته برداشت نشد.',
      negated.length && `چون نفی شده بود ثبت نشد: «${negated.join('»، «')}».`,
      leftover && `در پاسخی ننشست: «${leftover}».`,
    ].filter(Boolean).join(' ');
    if (changed.length) {
      ctx.fresh = new Set(changed);
      ctx.undo = before;
    }
    // پس از ضبط کل گزارش، همه‌ی پاسخ‌ها یک‌جا مرور می‌شوند
    if (!section && changed.length) ctx.tab = REVIEW;
    draw();
  }

  /* ---------- پرسش‌ها ---------- */

  const question = (field, values) => window.UI.question(field, values, editable() && set,
    ctx.fresh.has(field.key) || ctx.fresh.has(field.comment));

  function sectionView(section, index) {
    const values = valuesOf(ctx.id);
    const voice = voiceControl(section);
    return h('div', {},
      h('div', { class: 'note-head section-head' }, h('h2', {}, section.title), voice.button),
      voice.status,
      section.fields.filter((f) => visible(f, values)).map((f) => question(f, values)),
      h('div', { class: 'pager' },
        h('button', { type: 'button', class: 'turn', disabled: index === 0, onclick: () => go(SCHEMA[index - 1].id) }, '→ قبلی'),
        h('button', { type: 'button', class: 'turn primary', onclick: () => go(index === SCHEMA.length - 1 ? REVIEW : SCHEMA[index + 1].id) },
          index === SCHEMA.length - 1 ? 'مرور گزارش' : 'بعدی ←')));
  }

  function reviewView() {
    const values = valuesOf(ctx.id);
    return h('div', {}, SCHEMA.map((section) => h('div', { class: 'review-box' },
      h('h2', {}, section.title),
      section.fields.filter((f) => visible(f, values)).map((f) => {
        const text = [answerText(f, values[f.key]), values[f.comment]].filter(Boolean).join(' — ');
        const fresh = ctx.fresh.has(f.key) || ctx.fresh.has(f.comment);
        return h('button', {
          type: 'button', class: `review-row${fresh ? ' fresh' : ''}${text ? '' : ' blank'}`,
          onclick: () => {
            go(section.id);
            ctx.root.querySelector(`[data-key="${f.key}"]`)?.scrollIntoView({ block: 'center' });
          },
        }, h('span', {}, f.q), h('strong', {}, text || 'پاسخ داده نشده'));
      }))),
    h('div', { class: 'export-box' },
      h('button', { type: 'button', class: 'primary export', onclick: exportReport }, '⬇ خروجی گزارش (PDF و Word)')));
  }

  function exportReport() {
    if (ctx.root.querySelector('.record[aria-pressed="true"]')) {
      ctx.toast('ابتدا ضبط صدا را پایان دهید.');
      return;
    }
    window.ReportExport.open(ctx.id, ctx.toast);
  }

  /* ---------- صفحه ---------- */

  function go(tab) {
    Voice.finish();
    ctx.tab = tab;
    draw();
    window.scrollTo(0, 0);
  }

  function tabButton(id, title, progress) {
    return h('button', { type: 'button', 'aria-current': ctx.tab === id ? 'page' : null, onclick: () => go(id) },
      h('span', {}, title),
      progress && h('small', {}, progress));
  }

  function draw() {
    const data = item();
    if (!data) { ctx.onBack(); return; }
    const values = valuesOf(ctx.id);
    const all = voiceControl(null);
    const index = SCHEMA.findIndex((s) => s.id === ctx.tab);
    const scroll = window.scrollY;

    ctx.root.replaceChildren(h('section', { class: editable() ? 'file' : 'file view-only' },
      h('div', { class: 'file-bar' },
        h('button', { type: 'button', onclick: () => ctx.onBack() }, '→ بازگشت'),
        ctx.undo && ctx.fresh.size > 0 && h('button', { type: 'button', onclick: undoLast }, 'برگرداندن آخرین ضبط')),
      h('div', { class: 'file-head' },
        h('h2', {}, `گزارش عمل — ${data.name}`),
        h('p', { class: 'muted' }, `${data.disease} · ${J.formatLong(data.date)}`)),
      data.brief?.alerts?.trim() && h('div', { class: 'alert-strip', role: 'note' }, `⚠ ${data.brief.alerts}`),
      h('div', { class: 'voice-box' },
        all.button,
        h('p', { class: 'hint' }, 'مثلاً: «الکتیو، لاپاروسکوپی، سیگموئیدکتومی، شریان مزانتریک تحتانی، آناستوموز کولورکتال با استپلر، بدون استومی، خون‌ریزی صد سی‌سی»'),
        all.status),
      h('nav', { class: 'sections report-tabs', 'aria-label': 'بخش‌های گزارش' },
        SCHEMA.map((s) => {
          const shown = s.fields.filter((f) => visible(f, values));
          const answered = shown.filter((f) => has(values[f.key])).length;
          return tabButton(s.id, s.title, `${J.faDigits(answered)} از ${J.faDigits(shown.length)}`);
        }),
        tabButton(REVIEW, 'مرور گزارش', null)),
      index >= 0 ? sectionView(SCHEMA[index], index) : reviewView()));
    window.scrollTo(0, scroll);
  }

  function open(root, id, { onBack, toast }) {
    ctx = { root, id, tab: SCHEMA[0].id, fresh: new Set(), undo: null, voice: {}, onBack, toast };
    draw();
  }

  function close() {
    if (!ctx) return;
    Voice.finish();
    ctx = null;
  }

  function refresh() {
    if (!ctx || ctx.root.querySelector('.record[aria-pressed="true"]') || ['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName)) return;
    draw();
  }

  window.Report = { open, close, refresh, isOpen: (id) => Boolean(ctx && ctx.id === id), visible, answerText };
})();
