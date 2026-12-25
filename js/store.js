/* داده‌ی بیماران. روی سرور نگه‌داری می‌شود؛ در پیوند آزمایشی فقط در همین مرورگر.
   خواندن و نوشتن برای بقیه‌ی برنامه همزمان است: هر تغییر اول در صفی روی همین دستگاه
   می‌نشیند و سپس به سرور می‌رود، پس با قطع ارتباط چیزی از دست نمی‌رود. */
(function () {
  'use strict';

  const KEY = 'surgeryNotebook.v1';
  const MOVED = 'surgeryNotebook.movedToServer';
  const QUEUE = 'surgeryNotebook.queue.';
  const REJECTED = 'surgeryNotebook.rejected.';
  const POLL_MS = 10000;
  const remote = !window.Platform.hosted;

  let cases = [];
  let listeners = { onChange() {}, onSync() {}, onRejected() {}, onLogin() {} };

  const isCase = (c) => c && typeof c.id === 'string' && typeof c.name === 'string'
    && typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.date);
  const random = () => Math.random().toString(36).slice(2, 8);
  const newId = () => `c${Date.now().toString(36)}${random()}`;
  const newCase = (data) => ({ id: newId(), cancelled: false, calledAt: null, admittedAt: null, createdAt: new Date().toISOString(), ...data });

  /* ---------- نگه‌داری در مرورگر ---------- */

  function readLocal() {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    try {
      return JSON.parse(raw).cases.filter(isCase);
    } catch (e) {
      // داده‌ی خراب را دور نمی‌ریزیم
      localStorage.setItem(`${KEY}.damaged.${Date.now()}`, raw);
      return [];
    }
  }

  // اگر ذخیره نشود خطا پرتاب می‌شود و فهرست دست نمی‌خورد
  function commitLocal(next) {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, cases: next }));
    cases = next;
  }

  /* ---------- تغییرهای کوچک ---------- */

  // فقط مقدارهای عوض‌شده فرستاده می‌شوند تا دو نفر که روی یک بیمار کار می‌کنند کار هم را پاک نکنند
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isItems = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => isObject(x) && typeof x.id === 'string');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function diff(before, after, path = []) {
    if (after === undefined) return before === undefined ? [] : [{ path, delete: true }];
    if (same(before, after)) return [];
    if (isObject(after) && Object.keys(after).length && (isObject(before) || before === undefined)) {
      const old = before || {};
      return [...new Set([...Object.keys(old), ...Object.keys(after)])].flatMap((k) => diff(old[k], after[k], [...path, k]));
    }
    const lists = [before, after].every((v) => v === undefined || isItems(v) || (Array.isArray(v) && !v.length));
    if (lists && (isItems(before) || isItems(after))) {
      const find = (list, id) => (list || []).find((x) => x.id === id);
      const ids = new Set([...(before || []), ...after].map((x) => x.id));
      return [...ids].flatMap((id) => {
        const [a, b] = [find(before, id), find(after, id)];
        return a ? diff(a, b, [...path, { id }]) : [{ path: [...path, { id }], value: b }];
      });
    }
    return [{ path, value: after }];
  }

  // همان کاری که سرور می‌کند (apply_change در server/db.py)
  function applyChange(doc, { path, value, delete: gone }) {
    let node = doc;
    for (let i = 0; i < path.length; i++) {
      const step = path[i];
      const last = i === path.length - 1;
      if (isObject(step)) {
        const at = node.findIndex((x) => x.id === step.id);
        if (last) {
          if (gone) { if (at >= 0) node.splice(at, 1); } else if (at < 0) node.push(value);
          else node[at] = value;
          return;
        }
        if (at < 0) return;
        node = node[at];
      } else {
        if (last) {
          if (gone) delete node[step];
          else node[step] = value;
          return;
        }
        const list = isObject(path[i + 1]);
        if (list ? !Array.isArray(node[step]) : !isObject(node[step])) {
          if (gone) return;
          node[step] = list ? [] : {};
        }
        node = node[step];
      }
    }
  }

  /* ---------- صف ---------- */

  const server = new Map(); // آخرین نسخه‌ی رسیده از سرور
  let withFiles = new Set();
  let rev = 0;
  let epoch = 0;
  let user = '';
  let role = '';
  let access = []; // کارهایی که این کاربر اجازه دارد؛ سرور هم جداگانه بررسی می‌کند
  let offline = false;
  let lastStamp = 0;
  let started = false;
  let saves = 0; // شمار پاسخ‌های ثبت
  let flushing = null;
  let polling = null;
  let sending = null;
  let timer = null;

  // هر مورد صف کلید جدایی دارد تا زبانه‌های مرورگر صف هم را خراب نکنند
  function queue() {
    return Object.keys(localStorage).filter((k) => k.startsWith(QUEUE)).sort()
      .map((key) => ({ key, op: JSON.parse(localStorage.getItem(key) || 'null') }))
      // روی دستگاه مشترک، تغییرهای نفرستاده‌ی هر کس تا ورود خودش می‌ماند
      .filter((x) => x.op && (!x.op.by || !user || x.op.by === user));
  }

  function rebuild() {
    const next = new Map([...server].map(([id, doc]) => [id, structuredClone(doc)]));
    for (const { op } of queue()) {
      if (op.kind === 'delete') next.delete(op.caseId);
      else if (op.kind === 'create') { if (!next.has(op.caseId)) next.set(op.caseId, structuredClone(op.data)); }
      else if (next.has(op.caseId)) op.changes.forEach((c) => applyChange(next.get(op.caseId), structuredClone(c)));
    }
    cases = [...next.values()];
  }

  function enqueue(op) {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    const id = `${String(lastStamp).padStart(15, '0')}-${random()}`;
    const last = queue().at(-1);
    // نوشتن پیاپی در یک کادر یک تغییر است
    const merge = last && op.kind === 'update' && last.op.kind === 'update' && last.op.caseId === op.caseId && last.key !== sending
      && same(last.op.changes.map((c) => c.path), op.changes.map((c) => c.path));
    localStorage.setItem(QUEUE + id, JSON.stringify({ ...op, id, by: user || undefined }));
    if (merge) localStorage.removeItem(last.key);
    rebuild();
    announce();
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch(() => {}), 400);
  }

  const announce = () => listeners.onSync({ pending: queue().length, offline });

  async function request(path, options = {}) {
    let response;
    try {
      response = await fetch(`api/${path}`, {
        cache: 'no-store', signal: AbortSignal.timeout(path.startsWith('files/') ? 15 * 60000 : 30000), ...options, headers: { 'X-Coloreg': '1' },
      });
    } catch (e) {
      offline = true;
      announce();
      throw e;
    }
    if (response.status === 401 && path !== 'login') listeners.onLogin();
    if (!response.ok) {
      const reason = await response.json().then((x) => x.error, () => '');
      throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status, reason, denied: reason === 'no access' });
    }
    return response;
  }

  function flush() {
    flushing = flushing || drain().finally(() => { flushing = null; });
    return flushing;
  }

  async function drain() {
    clearTimeout(timer);
    try {
      for (let next = queue()[0]; next; next = queue()[0]) {
        sending = next.key;
        try {
          const { case: doc } = await (await request('ops', { method: 'POST', body: JSON.stringify(next.op) })).json();
          if (doc) server.set(next.op.caseId, doc);
          else server.delete(next.op.caseId);
          saves++;
        } catch (e) {
          if (![400, 410, 413].includes(e.status) && !e.denied) throw e;
          // سرور هرگز این را نمی‌پذیرد؛ کنار گذاشته می‌شود تا راه بقیه باز بماند
          if (e.status === 410) server.delete(next.op.caseId);
          localStorage.setItem(REJECTED + next.op.id, JSON.stringify(next.op));
          localStorage.removeItem(next.key);
          rebuild();
          listeners.onRejected(next.op, e);
          listeners.onChange();
          continue;
        }
        localStorage.removeItem(next.key);
        offline = false;
      }
    } catch (e) {
      offline = e.status !== 401;
      throw e;
    } finally {
      sending = null;
      rebuild();
      announce();
    }
  }

  function poll() {
    polling = polling || pull().finally(() => { polling = null; });
    return polling;
  }

  async function pull() {
    let data;
    try {
      let seen;
      do { // پاسخی که پیش از یک ثبت خوانده شده کهنه است
        seen = saves;
        data = await (await request(`state?since=${rev}&epoch=${epoch}`)).json();
      } while (seen !== saves);
      if (!Array.isArray(data.cases)) throw new Error('bad state');
    } catch (e) {
      offline = e.status !== 401;
      announce();
      throw e;
    }
    offline = false;
    // دسترسی عوض شده یا کس دیگری وارد شده است: چیزی از پیش در صفحه نماند
    if (started && (data.user !== user || !same(data.access, access))) { location.reload(); return; }
    const before = JSON.stringify([cases, [...withFiles]]);
    if (data.full) server.clear();
    data.cases.forEach((c) => server.set(c.id, c));
    data.deleted.forEach((id) => server.delete(id));
    withFiles = new Set(data.withFiles);
    ({ rev, epoch, user, role, access } = data);
    rebuild();
    announce();
    if (JSON.stringify([cases, [...withFiles]]) !== before) listeners.onChange();
  }

  // تا سرور پاسخ ندهد فهرستی نشان داده نمی‌شود، تا «خالی» با «قطع» اشتباه نشود
  async function ready() {
    if (!remote) { cases = readLocal(); return; }
    await poll();
    if (started) return;
    started = true;
    flush().catch(() => {});
    const tick = () => { if (!document.hidden) flush().then(poll).catch(() => {}); };
    setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('online', tick);
  }

  /* ---------- رابط برنامه ---------- */

  function add(item) {
    if (remote) enqueue({ kind: 'create', caseId: item.id, data: item });
    else commitLocal([...cases, item]);
  }

  function addMissing(incoming) {
    const known = new Set(cases.map((c) => c.id));
    const added = incoming.filter((c) => !known.has(c.id));
    if (remote) added.forEach(add);
    else commitLocal([...cases, ...added]);
    return added.length;
  }

  window.Store = {
    remote,
    ready,
    request,
    flush,
    poll: () => poll().catch(() => {}),
    listen: (handlers) => { listeners = { ...listeners, ...handlers }; },
    async login(name, password) {
      const next = await (await request('login', { method: 'POST', body: JSON.stringify({ name, password }) })).json();
      // صفحه‌ی نفر قبلی برای نفر تازه باز نمی‌ماند
      if (user && next.user !== user) { location.reload(); await new Promise(() => {}); }
    },
    // تغییرهای مانده اول به سرور می‌روند؛ اگر نشود خطا می‌دهد و کاربر خارج نمی‌شود
    async logout() {
      await flush();
      await request('logout', { method: 'POST', body: '{}' });
    },
    user: () => user,
    role: () => role,
    can: (permission) => !remote || access.includes(permission),
    hasFiles: (id) => withFiles.has(id),
    reload() {
      if (remote) poll().catch(() => {});
      else cases = readLocal();
    },
    all: () => cases.slice(),
    get: (id) => cases.find((c) => c.id === id),
    onDate: (iso) => cases.filter((c) => c.date === iso),
    add(data) {
      const item = newCase(data);
      add(item);
      return item;
    },
    update(id, changes) {
      if (!remote) { commitLocal(cases.map((c) => (c.id === id ? { ...c, ...changes } : c))); return; }
      const current = cases.find((c) => c.id === id);
      const list = current ? diff(current, JSON.parse(JSON.stringify({ ...current, ...changes }))) : [];
      if (list.length) enqueue({ kind: 'update', caseId: id, changes: list });
    },
    remove(id) {
      if (remote) enqueue({ kind: 'delete', caseId: id });
      else commitLocal(cases.filter((c) => c.id !== id));
    },
    exportJson: () => JSON.stringify({ version: 1, cases }, null, 2),
    // موارد فایل پشتیبان افزوده می‌شوند؛ مورد هم‌شناسه‌ی موجود دست نمی‌خورد
    importJson: (text) => addMissing(JSON.parse(text).cases.filter(isCase)),

    // داده‌های قدیمی این مرورگر؛ پس از انتقال هم از مرورگر پاک نمی‌شوند
    localCount: () => (remote && !localStorage.getItem(MOVED) ? readLocal().length : 0),
    async moveLocal(moveFiles) {
      const list = readLocal();
      addMissing(list);
      await flush();
      for (const c of list) await moveFiles(c.id);
      localStorage.setItem(MOVED, new Date().toISOString());
    },
  };
})();
