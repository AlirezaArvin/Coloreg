/* پیگیری پس از عمل: صفحه‌ی ترخیص و یک صفحه‌ی تاریخ‌دار برای هر مراجعه؛ هر بار یک صفحه */
(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Voice = window.Voice;
  const Parsers = window.FollowParse;
  const SCHEMA = window.FOLLOWUP_SCHEMA;
  const { h, has, answerText, question, renderPicker } = window.UI;

  const DISCHARGE = 'discharge';
  const K = Parsers.keys;
  // «عارضه‌ای نداشت» و مانند آن: همه‌ی عوارضِ پاسخ‌داده‌نشده «خیر»
  const NO_COMPLICATION = /(?:بدون (?:هیچ )?(?:عارضه|عوارض)|(?:عارضه|عوارض)(?:‌?ا?ی)? (?:خاصی )?(?:ندارد|نداشت|نداشته است|نداشته))(?!\s*(?:قلبی|ریوی|دیگر|بستن))/;

  // { root, id, page, fresh: Set, undo: {page, values}, voice: {}, picking, onBack, toast }
  let ctx = null;

  const item = () => Store.get(ctx.id);
  const editable = () => Store.can('followup_edit');
  const record = (caseId) => {
    const saved = Store.get(caseId)?.followup;
    return { discharge: saved?.discharge || {}, visits: (saved?.visits || []).slice().sort((a, b) => a.date.localeCompare(b.date)) };
  };
  const valuesOf = (caseId, page) => (page === DISCHARGE ? record(caseId).discharge : record(caseId).visits.find((v) => v.id === page)?.values) || {};
  const kindOf = (page) => (page === DISCHARGE ? DISCHARGE : 'visit');
  const fieldsOf = (page) => SCHEMA[kindOf(page)].flatMap((s) => s.fields);
  const visible = (field, values) => !field.showIf || values[field.showIf[0]] === field.showIf[1] || has(values[field.key]);
  const complications = () => SCHEMA.visit[0].fields.filter((f) => f.inline);

  function save(caseId, data) {
    try {
      Store.update(caseId, { followup: data });
      return true;
    } catch (e) {
      ctx?.toast('ذخیره نشد. فضای مرورگر را بررسی کنید.');
      return false;
    }
  }

  function write(caseId, page, values) {
    // درمانِ عارضه‌ای که «خیر» است معنا ندارد
    for (const f of fieldsOf(page)) {
      if (f.showIf && values[f.showIf[0]] === 'No') delete values[f.key];
    }
    const data = record(caseId);
    if (page === DISCHARGE) data.discharge = values;
    else data.visits = data.visits.map((v) => (v.id === page ? { ...v, values } : v));
    return save(caseId, data);
  }

  function set(key, value, redraw = true) {
    const values = { ...valuesOf(ctx.id, ctx.page), [key]: value };
    if (!has(value)) delete values[key];
    ctx.fresh.delete(key);
    write(ctx.id, ctx.page, values);
    if (redraw) draw();
  }

  /* ---------- مراجعه‌ها ---------- */

  const visitTitle = (visits, id) => `پیگیری ${J.faDigits(visits.findIndex((v) => v.id === id) + 1)}`;

  function sinceSurgery(date, data = item()) {
    const days = J.diffDays(date, data.date);
    if (days === 0) return 'روز عمل';
    return `${J.faDigits(Math.abs(days))} روز ${days > 0 ? 'پس از' : 'پیش از'} عمل`;
  }

  function addVisit() {
    const data = record(ctx.id);
    const visit = { id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, date: J.today(), values: {} };
    data.visits.push(visit);
    if (save(ctx.id, data)) go(visit.id);
  }

  async function removeVisit(id) {
    const caseId = ctx.id;
    const title = visitTitle(record(caseId).visits, id);
    if (!(await window.Platform.confirm(`«${title}» و همه‌ی پاسخ‌هایش حذف شود؟`, 'حذف'))) return;
    if (!ctx || ctx.id !== caseId) return;
    Voice.stop();
    const data = record(caseId);
    data.visits = data.visits.filter((v) => v.id !== id);
    if (save(ctx.id, data)) go(data.visits.length ? data.visits[data.visits.length - 1].id : DISCHARGE);
  }

  function setDate(id, iso) {
    const data = record(ctx.id);
    data.visits = data.visits.map((v) => (v.id === id ? { ...v, date: iso } : v));
    if (!save(ctx.id, data)) return;
    ctx.picking = false;
    draw();
  }

  function dateBar(visit) {
    const picker = ctx.picking && h('div', { class: 'picker' });
    if (picker) renderPicker(picker, visit.date, (iso) => setDate(visit.id, iso));
    return h('div', { class: 'visit-date' },
      h('div', { class: 'answer-row' },
        h('label', { for: 'visit-date' }, 'تاریخ مراجعه'),
        h('input', {
          id: 'visit-date', type: 'text', readonly: !editable(), inputmode: 'numeric', dir: 'ltr', value: J.formatShort(visit.date),
          onchange: (e) => {
            const iso = J.parse(e.target.value);
            if (iso) setDate(visit.id, iso);
            else { ctx.toast('تاریخ را مانند ۱۴۰۵/۱۰/۱۴ بنویسید.'); e.target.value = J.formatShort(visit.date); }
          },
        }),
        editable() && h('button', { type: 'button', 'aria-expanded': String(ctx.picking), onclick: () => { ctx.picking = !ctx.picking; draw(); } }, '📅 تقویم')),
      h('p', { class: 'muted' }, `${J.formatLong(visit.date)} · ${sinceSurgery(visit.date)}`),
      picker);
  }

  /* ---------- صدا ---------- */

  // ضبط کل صفحه (section تهی) یا یک بخش
  function voiceControl(section) {
    const page = ctx.page;
    const id = `${page}:${section ? section.id : 'all'}`;
    if (ctx.voice[id]) return ctx.voice[id];
    const caseId = ctx.id;
    const label = section ? '🎤 ضبط این بخش' : '🎤 ضبط کل این صفحه';
    const status = h('p', { class: 'voice-status', 'aria-live': 'polite' });
    const button = h('button', {
      type: 'button', class: section ? 'record' : 'record big', 'aria-pressed': 'false', 'data-idle': label, 'data-busy': '⏹ پایان ضبط',
      onclick: () => Voice.record({ button, status, onText: (text) => heard(caseId, page, section, text, status) }),
    }, label);
    ctx.voice[id] = { button, status };
    return ctx.voice[id];
  }

  function heard(caseId, page, section, text, status) {
    // صفحه ممکن است در این فاصله حذف شده باشد
    if (page !== DISCHARGE && !record(caseId).visits.some((v) => v.id === page)) return;
    const before = valuesOf(caseId, page);
    const sections = section ? [section] : SCHEMA[kindOf(page)];
    const only = section && section.fields.flatMap((f) => (f.comment ? [f.key, f.comment] : [f.key]));

    const asksNone = sections.some((s) => s.id === 'complications');
    const none = asksNone && NO_COMPLICATION.test(text);
    const rest = none ? text.replace(NO_COMPLICATION, ' ').trim() : text;
    const { changes, negated, leftover } = rest
      ? Parsers[kindOf(page)].parse(rest, before, only)
      : { changes: {}, negated: [], leftover: '' };
    if (none) {
      for (const f of complications()) {
        if (!has(changes[f.key]) && !has(before[f.key])) changes[f.key] = 'No';
      }
    }

    const changed = Object.keys(changes);
    if (changed.length && !write(caseId, page, { ...before, ...changes })) return;
    if (!ctx || ctx.id !== caseId) return;

    status.textContent = [
      `شنیده شد: «${text}».`,
      changed.length ? `${J.faDigits(changed.length)} پاسخ پر شد؛ بررسی کنید.` : 'پاسخی از این گفته برداشت نشد.',
      negated.length && `چون نفی شده بود ثبت نشد: «${negated.join('»، «')}».`,
      leftover && `در پاسخی ننشست: «${leftover}».`,
    ].filter(Boolean).join(' ');
    if (changed.length) {
      ctx.fresh = new Set(changed);
      ctx.undo = { page, values: before };
    }
    draw();
  }

  // فقط پاسخ‌هایی که از آخرین ضبط آمده و دستی عوض نشده‌اند برمی‌گردند
  function undoLast() {
    const { page, values: before } = ctx.undo;
    const values = { ...valuesOf(ctx.id, page) };
    const keys = [...ctx.fresh];
    // درمانی که با «خیر» شدنِ عارضه پاک شده بود
    for (const f of fieldsOf(page)) {
      if (f.showIf && ctx.fresh.has(f.showIf[0]) && !has(values[f.key])) keys.push(f.key);
    }
    for (const key of keys) {
      if (has(before[key])) values[key] = before[key];
      else delete values[key];
    }
    if (!write(ctx.id, page, values)) return;
    ctx.undo = null;
    ctx.fresh = new Set();
    draw();
  }

  /* ---------- خروجی ---------- */

  const reportAnswer = (values, key) => {
    const field = window.REPORT_SCHEMA.flatMap((s) => s.fields).find((f) => f.key === key);
    return answerText(field, values[key]);
  };

  // خلاصه‌ی عمل از گزارش عمل، برای بالای صفحه و خروجی
  function operationSummary(data = item()) {
    const values = data.report?.values || {};
    return {
      surgeon: values['demographics_information.physician'] || '',
      operation: reportAnswer(values, 'type_of_operation_incision.type_of_operation') || data.type,
      anastomosis: reportAnswer(values, 'anastomosis.anastomosis_site'),
      ostomy: reportAnswer(values, 'ostomy.type_of_ostomy'),
    };
  }

  // درمان و توضیح هر عارضه در همان خانه‌ی خودش می‌آید
  function exportSections(sections, values, data) {
    const out = [];
    for (const section of sections) {
      const fields = section.fields;
      if (fields.length === 1 && fields[0].type === 'long') {
        if (has(values[fields[0].key])) out.push({ title: section.title, text: values[fields[0].key] });
        continue;
      }
      if (section.stoma && !showStoma(values, data)) continue;
      const cells = fields.filter((f) => !f.showIf).map((f) => {
        const care = fields.find((c) => c.showIf?.[0] === f.key);
        const parts = [
          answerText(f, values[f.key]),
          care && has(values[care.key]) && `درمان: ${answerText(care, values[care.key])}`,
          f.comment && values[f.comment],
        ];
        return { label: f.label, value: parts.filter(Boolean).join(' — ') || '—' };
      });
      out.push({ title: section.title, rows: window.ReportExport.pair(cells) });
    }
    return out;
  }

  function model(caseId) {
    const data = Store.get(caseId);
    const { discharge, visits } = record(caseId);
    const op = operationSummary(data);
    const cell = (label, value) => ({ label, value: value || '—' });
    const answered = (values) => Object.values(values).some(has);
    const sections = [];
    if (answered(discharge)) {
      sections.push({ heading: 'دوره‌ی بستری و ترخیص' }, ...exportSections(SCHEMA.discharge, discharge, data));
    }
    for (const visit of visits) {
      sections.push(
        { heading: `${visitTitle(visits, visit.id)} — ${J.formatLong(visit.date)} (${sinceSurgery(visit.date, data)})` },
        ...exportSections(SCHEMA.visit, visit.values, data),
      );
    }
    return {
      title: 'گزارش پیگیری پس از عمل',
      meta: window.ReportExport.pair([
        cell('نام بیمار', data.name), cell('تاریخ عمل', J.formatLong(data.date)),
        cell('تشخیص', data.disease), cell('عمل انجام‌شده', op.operation),
        cell('آناستوموز', op.anastomosis), cell('استومی', op.ostomy),
      ]),
      sections,
      signature: `نام و امضای پزشک: ${op.surgeon}`,
      fileName: `پیگیری - ${data.name} - ${J.formatShort(data.date)}`,
    };
  }

  function exportAll() {
    if (ctx.root.querySelector('.record[aria-pressed="true"]')) {
      ctx.toast('ابتدا ضبط صدا را پایان دهید.');
      return;
    }
    const doc = model(ctx.id);
    if (!doc.sections.length) {
      ctx.toast('هنوز چیزی برای خروجی ثبت نشده است.');
      return;
    }
    window.ReportExport.show(doc, ctx.toast);
  }

  /* ---------- صفحه ---------- */

  // استومی ندارد (طبق گزارش عمل): بخش بستن استومی پنهان، مگر چیزی در آن ثبت شده باشد
  function showStoma(values, data = item()) {
    if (data.report?.values?.['ostomy.type_of_ostomy'] !== 'No ostomy') return true;
    return [K.interval, K.closure, `${K.closure}_comment`].some((key) => has(values[key]));
  }

  function sectionView(section, values) {
    const voice = voiceControl(section);
    const unanswered = section.id === 'complications' && complications().filter((f) => !has(values[f.key]));
    return h('div', { class: 'follow-section', 'data-section': section.id },
      h('div', { class: 'note-head section-head' },
        h('h2', {}, section.title),
        editable() && unanswered && unanswered.length > 0 && h('button', {
          type: 'button',
          onclick: () => {
            const next = { ...valuesOf(ctx.id, ctx.page) };
            unanswered.forEach((f) => { next[f.key] = 'No'; });
            ctx.fresh = new Set();
            if (write(ctx.id, ctx.page, next)) draw();
          },
        }, unanswered.length === complications().length ? '✓ هیچ عارضه‌ای نداشت' : '✓ بقیه: خیر'),
        voice.button),
      voice.status,
      section.fields.filter((f) => visible(f, values)).map((f) => question(f, values, editable() && set, ctx.fresh.has(f.key) || ctx.fresh.has(f.comment))));
  }

  function go(page) {
    Voice.finish();
    ctx.page = page;
    ctx.picking = false;
    ctx.fresh = new Set();
    ctx.undo = null;
    draw();
    window.scrollTo(0, 0);
  }

  function draw() {
    const data = item();
    if (!data) { ctx.onBack(); return; }
    const { visits } = record(ctx.id);
    const visit = visits.find((v) => v.id === ctx.page);
    if (!visit) ctx.page = DISCHARGE;
    const values = valuesOf(ctx.id, ctx.page);
    const op = operationSummary();
    const all = voiceControl(null);
    const scroll = window.scrollY;
    const tab = (page, title, sub) => h('button', { type: 'button', 'aria-current': ctx.page === page ? 'page' : null, onclick: () => go(page) },
      h('span', {}, title), h('small', {}, sub));

    ctx.root.replaceChildren(h('section', { class: editable() ? 'file' : 'file view-only' },
      h('div', { class: 'file-bar' },
        h('button', { type: 'button', onclick: () => ctx.onBack() }, '→ بازگشت'),
        ctx.undo && ctx.fresh.size > 0 && h('button', { type: 'button', onclick: undoLast }, 'برگرداندن آخرین ضبط')),
      h('div', { class: 'file-head' },
        h('h2', {}, `پیگیری — ${data.name}`),
        h('p', { class: 'muted' }, `${data.disease} · عمل: ${J.formatLong(data.date)}`)),
      h('p', { class: 'op-strip' }, [op.operation, op.anastomosis && `آناستوموز: ${op.anastomosis}`, op.ostomy && `استومی: ${op.ostomy}`].filter(Boolean).join(' · ')),
      h('nav', { class: 'sections report-tabs', 'aria-label': 'صفحه‌های پیگیری' },
        tab(DISCHARGE, 'ترخیص', 'دوره‌ی بستری'),
        visits.map((v) => tab(v.id, visitTitle(visits, v.id), J.formatShort(v.date))),
        editable() && h('button', { type: 'button', class: 'add-visit', onclick: addVisit }, '＋ مراجعه‌ی جدید')),
      visit && dateBar(visit),
      h('div', { class: 'voice-box' },
        all.button,
        h('p', { class: 'hint' }, visit
          ? 'مثلاً: «عارضه‌ای نداشت. یادداشت: درد ندارد، زخم تمیز است»'
          : 'مثلاً: «تغذیه روز دوم، ترخیص روز پنجم، عفونت زخم داشت، آنتی‌بیوتیک، لیک نداشت»'),
        all.status),
      SCHEMA[kindOf(ctx.page)].filter((s) => !s.stoma || showStoma(values)).map((s) => sectionView(s, values)),
      h('div', { class: 'export-box' },
        h('button', { type: 'button', class: 'primary export', onclick: exportAll }, '⬇ خروجی همه‌ی پیگیری‌ها (PDF و Word)'),
        editable() && visit && h('p', {}, h('button', { type: 'button', class: 'remove-visit', onclick: () => removeVisit(visit.id) }, 'حذف این مراجعه')))));
    window.scrollTo(0, scroll);
  }

  function open(root, id, { onBack, toast }) {
    ctx = { root, id, page: DISCHARGE, fresh: new Set(), undo: null, voice: {}, picking: false, onBack, toast };
    const { visits } = record(id);
    if (visits.length) ctx.page = visits[visits.length - 1].id;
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

  window.Followup = { open, close, refresh, isOpen: (id) => Boolean(ctx && ctx.id === id), model };
})();
