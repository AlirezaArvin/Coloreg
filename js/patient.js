/* پرونده‌ی بیمار: خلاصه، بخش‌ها و نمایش یک صفحه در هر بار (برای اتاق عمل) */
(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Files = window.Files;
  const Voice = window.Voice;
  const { h } = window.UI;

  const SECTIONS = [
    { id: 'history', title: 'شرح حال' },
    { id: 'ct', title: 'سی‌تی‌اسکن' },
    { id: 'mri', title: 'ام‌آر‌آی' },
    { id: 'scope', title: 'کولونوسکوپی' },
    { id: 'patho', title: 'پاتولوژی' },
    { id: 'lab', title: 'آزمایش' },
    { id: 'other', title: 'سایر' },
  ];
  // فایلی که یک‌جا بارگذاری می‌شود (شناسه‌ی «unsorted» برای داده‌های قبلی مانده است)
  const WHOLE = { id: 'unsorted', title: 'کل پرونده' };

  // کادرهای خلاصه؛ keys واژه‌هایی است که در ضبط، متن را به این کادر می‌برد
  const BRIEF = [
    { id: 'alerts', title: 'هشدار و حساسیت', keys: ['حساسیت', 'آلرژی', 'هشدار'], drop: ['هشدار'] },
    { id: 'diagnosis', title: 'تشخیص و مرحله', keys: ['تشخیص', 'مرحله'], drop: ['تشخیص'] },
    { id: 'findings', title: 'یافته‌های مهم', keys: ['یافته'], drop: ['یافته', 'یافتهها', 'یافتههای'] },
    { id: 'background', title: 'بیماری‌های زمینه‌ای و داروها', keys: ['سابقه', 'زمینه', 'دارو'], drop: [] },
    { id: 'plan', title: 'برنامه‌ی جراحی', keys: ['برنامه'], drop: ['برنامه'] },
  ];

  let ctx = null; // { root, id, tab, pages, indexes, editing, undo, onBack, onEdit, toast }
  let renderToken = 0;

  const item = () => Store.get(ctx.id);
  const editable = () => Store.can('file_edit');
  const pagesIn = (section) => ctx.pages.filter((p) => p.section === section);

  function save(changes) {
    try {
      Store.update(ctx.id, changes);
      return true;
    } catch (e) {
      ctx.toast('ذخیره نشد. فضای مرورگر را بررسی کنید.');
      return false;
    }
  }

  // ذخیره برای بیماری که ضبط برای او آغاز شده، حتی اگر صفحه عوض شده باشد
  function appendText(caseId, group, key, text) {
    const current = Store.get(caseId);
    if (!current) return;
    const values = current[group] || {};
    Store.update(caseId, { [group]: { ...values, [key]: values[key] ? `${values[key]}\n${text}` : text } });
  }

  function splitBrief(text) {
    const words = Voice.normalize(text).replace(/[،,؛.]/g, ' ').split(' ').filter(Boolean);
    const plain = (w) => (w || '').replace(/‌/g, '');
    const boxFor = (w) => BRIEF.find((b) => b.keys.some((k) => plain(w).startsWith(k)));
    const parts = {};
    let current = 'findings';
    for (let i = 0; i < words.length; i++) {
      // «بیماری زمینه‌ای» از همان «بیماری» آغاز می‌شود
      const lead = plain(words[i]) === 'بیماری' && plain(words[i + 1]).startsWith('زمینه');
      const box = boxFor(lead ? words[i + 1] : words[i]);
      if (box) {
        current = box.id;
        if (box.drop.includes(plain(words[i]))) {
          while (['مهم', 'جراحی'].includes(plain(words[i + 1]))) i++;
          continue;
        }
      }
      parts[current] = parts[current] ? `${parts[current]} ${words[i]}` : words[i];
      if (lead) parts[current] += ` ${words[++i]}`;
    }
    return parts;
  }

  function recordButton(onText, label = '🎤 ضبط صدا') {
    const status = h('p', { class: 'voice-status', 'aria-live': 'polite' });
    const button = h('button', {
      type: 'button', class: 'record big', 'aria-pressed': 'false', 'data-idle': label, 'data-busy': '⏹ پایان ضبط',
      onclick: () => Voice.record({ button, status, onText }),
    }, label);
    return { button, status };
  }

  /* ---------- خلاصه ---------- */

  function briefView() {
    const data = item();
    const brief = data.brief || {};
    const caseId = data.id;

    const { button, status } = recordButton((text) => {
      const before = Store.get(caseId)?.brief || {};
      const parts = splitBrief(text);
      try {
        for (const [key, value] of Object.entries(parts)) appendText(caseId, 'brief', key, value);
      } catch (e) {
        ctx?.toast('ذخیره نشد.');
        return;
      }
      if (!ctx || ctx.id !== caseId) return;
      ctx.undo = { brief: before };
      draw();
      const names = BRIEF.filter((b) => parts[b.id]).map((b) => b.title).join('، ');
      ctx.toast(`به «${names}» افزوده شد؛ بررسی کنید`);
    });

    const boxes = BRIEF.map((b) => h('div', { class: `brief-box ${b.id}${brief[b.id] ? '' : ' blank'}` },
      h('h3', {}, b.title),
      ctx.editing
        ? h('textarea', {
          rows: 3, 'aria-label': b.title,
          oninput: (event) => save({ brief: { ...(item().brief || {}), [b.id]: event.target.value } }),
        }, brief[b.id] || '')
        : h('p', {}, brief[b.id] || '—')));

    const notes = data.notes || {};
    const summaries = SECTIONS.filter((s) => notes[s.id]?.trim()).map((s) => h('button', { type: 'button', class: 'summary-row', onclick: () => go(s.id) },
      h('strong', {}, s.title),
      h('span', {}, notes[s.id])));

    return h('div', {},
      editable() && h('div', { class: 'brief-actions' },
        button,
        h('button', { type: 'button', 'aria-pressed': String(ctx.editing), onclick: () => { ctx.editing = !ctx.editing; draw(); } }, ctx.editing ? '✓ پایان ویرایش' : 'ویرایش متن'),
        ctx.undo && h('button', {
          type: 'button',
          onclick: () => { if (save({ brief: ctx.undo.brief })) { ctx.undo = null; draw(); } },
        }, 'برگرداندن آخرین ضبط')),
      editable() && h('p', { class: 'hint center' }, 'مثلاً: «تشخیص … حساسیت … سابقه … دارو … یافته … برنامه …»'),
      status,
      h('div', { class: 'brief-grid' }, boxes),
      summaries.length > 0 && h('div', { class: 'summaries' }, h('h3', {}, 'یافته‌های هر بخش'), summaries));
  }

  /* ---------- نمایش صفحه ---------- */

  async function paint(holder, page, zoom = 1) {
    const token = ++renderToken;
    holder.replaceChildren(h('p', { class: 'loading' }, 'در حال باز کردن…'));
    const width = Math.min(3200, Math.round((holder.clientWidth || 800) * zoom * (window.devicePixelRatio || 1)));
    try {
      const canvas = await Files.draw(page, width);
      if (token !== renderToken) return;
      // در حالت عادی کل صفحه در دید است؛ با بزرگ‌نمایی از کادر بیرون می‌زند
      if (zoom > 1) Object.assign(canvas.style, { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' });
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `${page.name} ، صفحه‌ی ${page.number}`);
      holder.replaceChildren(canvas);
    } catch (e) {
      if (token === renderToken) holder.replaceChildren(h('p', { class: 'loading' }, 'این صفحه باز نشد.'));
    }
  }

  function viewer(section) {
    const list = pagesIn(section);
    const index = Math.min(ctx.indexes[section] || 0, list.length - 1);
    const page = list[index];
    const holder = h('div', { class: 'page-holder', title: 'برای بزرگ‌نمایی بزنید', onclick: () => fullscreen(section) });
    const turn = (step) => { ctx.indexes[section] = index + step; draw(); };
    requestAnimationFrame(() => paint(holder, page));

    return h('div', { class: 'viewer' },
      h('div', { class: 'pager' },
        h('button', { type: 'button', class: 'turn', disabled: index === 0, onclick: () => turn(-1) }, '→ قبلی'),
        h('strong', {}, `صفحه‌ی ${J.faDigits(index + 1)} از ${J.faDigits(list.length)}`),
        h('button', { type: 'button', class: 'turn', disabled: index === list.length - 1, onclick: () => turn(1) }, 'بعدی ←')),
      holder,
      h('div', { class: 'page-tools' },
        h('button', { type: 'button', onclick: () => fullscreen(section) }, '⛶ تمام‌صفحه'),
        editable() && h('button', { type: 'button', onclick: () => change(() => Files.update(page, { rotation: (page.rotation + 90) % 360 })) }, '↻ چرخاندن'),
        editable() && h('button', {
          type: 'button', class: 'danger',
          onclick: async () => { if ((await window.Platform.confirm('این صفحه برای همیشه حذف شود؟', 'حذف')) && ctx) change(() => Files.remove(page)); },
        }, 'حذف صفحه')));
  }

  function fullscreen(section) {
    const list = pagesIn(section);
    let index = Math.min(ctx.indexes[section] || 0, list.length - 1);
    let zoom = 1;
    const holder = h('div', { class: 'full-holder' });
    const counter = h('strong', {});
    const show = () => {
      counter.textContent = `${J.faDigits(index + 1)} از ${J.faDigits(list.length)}`;
      paint(holder, list[index], zoom);
    };
    const turn = (step) => {
      const next = index + step;
      if (next < 0 || next >= list.length) return;
      index = next;
      zoom = 1;
      show();
    };
    const scale = (factor) => { zoom = Math.min(4, Math.max(1, zoom * factor)); show(); };

    const dialog = h('dialog', { class: 'full', 'aria-label': 'نمایش تمام‌صفحه' },
      h('div', { class: 'full-bar' },
        h('button', { type: 'button', onclick: () => turn(-1) }, '→ قبلی'),
        counter,
        h('button', { type: 'button', onclick: () => turn(1) }, 'بعدی ←'),
        h('button', { type: 'button', 'aria-label': 'بزرگ‌تر', onclick: () => scale(1.5) }, '＋'),
        h('button', { type: 'button', 'aria-label': 'کوچک‌تر', onclick: () => scale(1 / 1.5) }, '－'),
        h('button', { type: 'button', class: 'primary', onclick: () => dialog.close() }, 'بستن')),
      holder);
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') turn(1);
      if (event.key === 'ArrowRight') turn(-1);
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (ctx) { ctx.indexes[section] = index; draw(); }
    });
    document.body.append(dialog);
    dialog.showModal();
    show();
  }

  /* ---------- بارگذاری ---------- */

  function uploader(section, label, className = 'upload', accept = 'application/pdf,image/*') {
    const input = h('input', {
      type: 'file', accept, multiple: true, hidden: true,
      onchange: (event) => {
        const files = [...event.target.files];
        event.target.value = '';
        upload(files, section);
      },
    });
    return h('span', {}, h('button', { type: 'button', class: className, onclick: () => input.click() }, label), input);
  }

  async function upload(files, section) {
    const caseId = ctx.id;
    let added = 0;
    const failed = [];
    ctx.toast('در حال بارگذاری…');
    for (const file of files) {
      try {
        added += await Files.add(caseId, file, section);
      } catch (e) {
        failed.push(file.name);
      }
    }
    if (!ctx || ctx.id !== caseId) return;
    await load();
    if (section === WHOLE.id && added) ctx.tab = WHOLE.id;
    draw();
    ctx.toast(failed.length ? `باز نشد: ${failed.join('، ')}` : `${J.faDigits(added)} صفحه افزوده شد`);
  }

  async function change(action) {
    try {
      await action();
    } catch (e) {
      ctx.toast('انجام نشد. دوباره امتحان کنید.');
    }
    if (!ctx) return;
    await load();
    draw();
  }

  /* ---------- بخش‌ها ---------- */

  function sectionView(section) {
    const caseId = ctx.id;
    const list = pagesIn(section.id);
    if (section.id === WHOLE.id) return viewer(section.id);

    const textarea = h('textarea', {
      id: 'section-note', rows: 3, readonly: !editable(), placeholder: editable() ? 'خلاصه‌ی کوتاه بنویسید یا ضبط کنید' : null,
      oninput: (event) => save({ notes: { ...(item().notes || {}), [section.id]: event.target.value } }),
    }, item().notes?.[section.id] || '');
    const { button, status } = recordButton((text) => {
      try {
        appendText(caseId, 'notes', section.id, text);
      } catch (e) {
        ctx?.toast('ذخیره نشد.');
        return;
      }
      if (ctx && ctx.id === caseId) textarea.value = item().notes[section.id];
      status.textContent = 'افزوده شد؛ متن را بررسی کنید.';
    });

    return h('div', {},
      h('div', { class: 'note-box' },
        h('div', { class: 'note-head' },
          h('label', { for: 'section-note' }, `یافته‌های مهم ${section.title}`),
          button),
        textarea,
        status),
      list.length ? viewer(section.id) : h('p', { class: 'empty-pages' }, 'برای این بخش هنوز صفحه‌ای نیست.'),
      editable() && h('div', { class: 'upload-row' },
        uploader(section.id, '🖼 افزودن عکس', 'upload', 'image/*'),
        uploader(section.id, '📄 افزودن PDF', 'upload', 'application/pdf')));
  }

  function body() {
    if (ctx.tab === 'brief') return briefView();
    return sectionView([...SECTIONS, WHOLE].find((s) => s.id === ctx.tab));
  }

  /* ---------- صفحه ---------- */

  function go(tab) {
    Voice.finish();
    ctx.tab = tab;
    ctx.editing = false;
    draw();
  }

  function tabButton(id, title, count, hasNote) {
    return h('button', { type: 'button', 'aria-current': ctx.tab === id ? 'page' : null, onclick: () => go(id) },
      title,
      count > 0 && h('span', { class: 'badge' }, J.faDigits(count)),
      hasNote && h('span', { class: 'dot', title: 'خلاصه دارد' }, '●'));
  }

  function draw() {
    const data = item();
    if (!data) { ctx.onBack(); return; }
    renderToken++;
    const whole = pagesIn(WHOLE.id).length;
    if (ctx.tab === WHOLE.id && !whole) ctx.tab = 'brief';
    const alerts = data.brief?.alerts?.trim();

    ctx.root.replaceChildren(h('section', { class: editable() ? 'file' : 'file view-only' },
      h('div', { class: 'file-bar' },
        h('button', { type: 'button', onclick: () => ctx.onBack() }, '→ بازگشت'),
        h('div', { class: 'head-actions' },
          editable() && uploader(WHOLE.id, '⬆ بارگذاری پرونده‌ی کامل', 'primary'),
          Store.can('register') && h('button', { type: 'button', onclick: () => ctx.onEdit(data) }, 'ویرایش بیمار'))),
      h('div', { class: 'file-head' },
        h('h2', {}, data.name),
        h('p', {}, h('strong', {}, data.type), ` · ${data.disease}`),
        h('p', { class: 'muted' }, J.formatLong(data.date), data.cancelled ? ' · لغو شد' : '')),
      alerts && h('div', { class: 'alert-strip', role: 'note' }, `⚠ ${alerts}`),
      h('nav', { class: 'sections', 'aria-label': 'بخش‌های پرونده' },
        tabButton('brief', 'خلاصه', 0, false),
        whole > 0 && tabButton(WHOLE.id, WHOLE.title, whole, false),
        SECTIONS.map((s) => tabButton(s.id, s.title, pagesIn(s.id).length, Boolean(data.notes?.[s.id]?.trim())))),
      body()));
  }

  async function load() {
    const id = ctx.id;
    let pages = [];
    try {
      pages = await Files.pages(id);
    } catch (e) {
      ctx.toast('فایل‌ها خوانده نشدند.');
    }
    if (ctx && ctx.id === id) ctx.pages = pages;
  }

  async function open(root, id, { onBack, onEdit, toast }) {
    ctx = { root, id, tab: 'brief', pages: [], indexes: {}, editing: false, undo: null, onBack, onEdit, toast };
    draw();
    await load();
    if (ctx && ctx.id === id) draw();
  }

  function close() {
    if (!ctx) return;
    Voice.finish();
    renderToken++;
    ctx = null;
  }

  // پس از تغییر از بیرون؛ هنگام تایپ یا ضبط دست نمی‌زند
  function refresh() {
    if (!ctx) return;
    if (ctx.root.querySelector('[aria-pressed="true"].record') || document.activeElement?.tagName === 'TEXTAREA' || document.querySelector('dialog.full')) return;
    draw();
  }

  window.PatientFile = { open, close, refresh, splitBrief, isOpen: (id) => Boolean(ctx && ctx.id === id) };
})();
