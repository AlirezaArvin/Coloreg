/* ذخیره‌سازی محلی (در همین مرورگر). همه‌ی دسترسی به داده از این‌جا می‌گذرد
   تا بعداً بتوان آن را با سرور بیمارستان جایگزین کرد. */
(function () {
  'use strict';

  const KEY = 'surgeryNotebook.v1';
  let cases = [];

  const isCase = (c) => c && typeof c.id === 'string' && typeof c.name === 'string'
    && typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.date);

  function load() {
    const raw = localStorage.getItem(KEY);
    if (!raw) { cases = []; return; }
    try {
      cases = JSON.parse(raw).cases.filter(isCase);
    } catch (e) {
      // داده‌ی خراب را دور نمی‌ریزیم
      localStorage.setItem(`${KEY}.damaged.${Date.now()}`, raw);
      cases = [];
    }
  }

  // اگر ذخیره نشود خطا پرتاب می‌شود و فهرست دست نمی‌خورد
  function commit(next) {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, cases: next }));
    cases = next;
  }

  const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  load();

  window.Store = {
    reload: load,
    all: () => cases.slice(),
    get: (id) => cases.find((c) => c.id === id),
    onDate: (iso) => cases.filter((c) => c.date === iso),
    add(data) {
      const item = { id: newId(), cancelled: false, calledAt: null, admittedAt: null, createdAt: new Date().toISOString(), ...data };
      commit([...cases, item]);
      return item;
    },
    update(id, changes) {
      commit(cases.map((c) => (c.id === id ? { ...c, ...changes } : c)));
    },
    remove(id) {
      commit(cases.filter((c) => c.id !== id));
    },
    exportJson: () => JSON.stringify({ version: 1, cases }, null, 2),
    // موارد فایل پشتیبان افزوده می‌شوند؛ مورد هم‌شناسه‌ی موجود دست نمی‌خورد
    importJson(text) {
      const incoming = JSON.parse(text).cases.filter(isCase);
      const known = new Set(cases.map((c) => c.id));
      const added = incoming.filter((c) => !known.has(c.id));
      commit([...cases, ...added]);
      return added.length;
    },
  };
})();
