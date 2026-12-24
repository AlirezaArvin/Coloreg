/* فایل‌های بیمار (PDF و عکس) روی سرور؛ در پیوند آزمایشی در IndexedDB همین مرورگر.
   هر فایل یک‌بار ذخیره می‌شود و هر صفحه‌ی آن یک رکورد جدا دارد. */
(function () {
  'use strict';

  const DB_NAME = 'surgeryNotebookFiles';
  let opening = null;

  const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  function open() {
    opening = opening || new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('files', { keyPath: 'id' }).createIndex('caseId', 'caseId');
        request.result.createObjectStore('pages', { keyPath: 'id' }).createIndex('caseId', 'caseId');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { opening = null; reject(request.error); };
    });
    return opening;
  }

  const done = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  async function write(work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['files', 'pages'], 'readwrite');
      work(tx.objectStore('files'), tx.objectStore('pages'));
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  const read = async (store) => (await open()).transaction(store).objectStore(store);

  // نگه‌داری در مرورگر: پیوند آزمایشی، و خواندن داده‌های قدیمی برای انتقال به سرور
  const local = {
    async pages(caseId) {
      const list = await done((await read('pages')).index('caseId').getAll(caseId));
      return list.sort((a, b) => a.order - b.order);
    },
    blob: async (fileId) => (await done((await read('files')).get(fileId))).blob,
    hasPages: async (caseId) => (await local.pages(caseId)).length > 0,
    add: (file, pageList, blob) => write((files, pageStore) => {
      files.put({ ...file, blob });
      pageList.forEach((p) => pageStore.put(p));
    }),
    update: (page, changes) => write((files, pageStore) => pageStore.put({ ...page, ...changes })),
    // اگر آخرین صفحه‌ی یک فایل حذف شود، خود فایل هم حذف می‌شود
    async remove(page) {
      const rest = (await local.pages(page.caseId)).filter((p) => p.fileId === page.fileId && p.id !== page.id);
      await write((files, pageStore) => {
        pageStore.delete(page.id);
        if (!rest.length) files.delete(page.fileId);
      });
    },
    async removeCase(caseId) {
      const pageKeys = await done((await read('pages')).index('caseId').getAllKeys(caseId));
      const fileKeys = await done((await read('files')).index('caseId').getAllKeys(caseId));
      await write((files, pageStore) => {
        pageKeys.forEach((k) => pageStore.delete(k));
        fileKeys.forEach((k) => files.delete(k));
      });
    },
  };

  const api = (path, options) => window.Store.request(path, options);
  const recent = new Map(); // چند فایل آخر، تا ورق زدن هر بار دانلود نشود

  const remote = {
    pages: async (caseId) => (await api(`cases/${caseId}/pages`)).json(),
    async blob(fileId) {
      const blob = recent.get(fileId) || await (await api(`files/${fileId}`)).blob();
      recent.delete(fileId);
      recent.set(fileId, blob);
      if (recent.size > 5) recent.delete(recent.keys().next().value);
      return blob;
    },
    hasPages: async (caseId) => window.Store.hasFiles(caseId),
    // خط اول مشخصات است و پس از آن خود فایل می‌آید
    async add(file, pageList, blob) {
      await window.Store.flush(); // بیمار باید پیش از فایلش به سرور رسیده باشد
      await api(`files/${file.id}`, { method: 'PUT', body: new Blob([`${JSON.stringify({ ...file, pages: pageList })}\n`, blob]) });
      window.Store.poll();
    },
    update: (page, changes) => api(`pages/${page.id}`, { method: 'PATCH', body: JSON.stringify(changes) }),
    async remove(page) {
      await api(`pages/${page.id}`, { method: 'DELETE' });
      window.Store.poll();
    },
    removeCase: async () => {}, // سرور با حذف بیمار، فایل‌هایش را هم حذف می‌کند
  };

  const backend = window.Store.remote ? remote : local;

  /* ---------- PDF ---------- */

  let pdfLibrary = null;
  const documents = new Map();

  function pdfjs() {
    // پیوند آزمایشی همان نسخه را از CDN می‌گیرد؛ روی سرور خودتان پوشه‌ی vendor به کار می‌رود
    const base = window.Platform.hosted
      ? 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/'
      : new URL('vendor/pdfjs/', document.baseURI).href;
    pdfLibrary = pdfLibrary || import(`${base}pdf.min.mjs`).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
      return lib;
    }).catch((e) => { pdfLibrary = null; throw e; });
    return pdfLibrary;
  }

  async function openPdf(blob) {
    const lib = await pdfjs();
    return lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  }

  function cachedPdf(fileId) {
    if (!documents.has(fileId)) {
      const loading = backend.blob(fileId).then(openPdf);
      loading.catch(() => documents.delete(fileId));
      documents.set(fileId, loading);
    }
    return documents.get(fileId);
  }

  /* ---------- افزودن ---------- */

  const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  // تعداد صفحه‌ها را برمی‌گرداند؛ فایل ناخوانا خطا می‌دهد
  async function add(caseId, file, section) {
    let count = 1;
    if (isPdf(file)) {
      const doc = await openPdf(file);
      count = doc.numPages;
      doc.destroy?.();
    } else {
      (await createImageBitmap(file)).close();
    }
    if (backend === local) navigator.storage?.persist?.().catch(() => {});

    const fileId = newId('f');
    const start = Date.now();
    const pageList = Array.from({ length: count }, (_, i) => (
      { id: newId('p'), caseId, fileId, number: i + 1, pdf: isPdf(file), name: file.name, section, rotation: 0, order: start + i / 10000 }));
    await backend.add({ id: fileId, caseId, name: file.name, pdf: isPdf(file) }, pageList, file);
    return count;
  }

  async function remove(page) {
    await backend.remove(page);
    if (!(await backend.pages(page.caseId)).some((p) => p.fileId === page.fileId)) documents.delete(page.fileId);
  }

  // فایل‌های یک بیمار را از این مرورگر به سرور می‌برد؛ تکرار آن بی‌خطر است
  async function moveToServer(caseId) {
    const groups = new Map();
    for (const page of await local.pages(caseId)) groups.set(page.fileId, [...(groups.get(page.fileId) || []), page]);
    const known = new Set((await remote.pages(caseId)).map((p) => p.fileId));
    for (const [id, list] of groups) {
      if (!known.has(id)) await remote.add({ id, caseId, name: list[0].name, pdf: list[0].pdf }, list, await local.blob(id));
    }
  }

  /* ---------- نمایش ---------- */

  // یک صفحه را با پهنای خواسته‌شده (به پیکسل) روی canvas می‌کشد
  async function draw(page, width) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (page.pdf) {
      const doc = await cachedPdf(page.fileId);
      const source = await doc.getPage(page.number);
      const rotation = (source.rotate + page.rotation) % 360;
      const base = source.getViewport({ scale: 1, rotation });
      const viewport = source.getViewport({ scale: width / base.width, rotation });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await source.render({ canvas, canvasContext: context, viewport }).promise;
    } else {
      const bitmap = await createImageBitmap(await backend.blob(page.fileId));
      const sideways = page.rotation % 180 !== 0;
      const scale = Math.min(width / (sideways ? bitmap.height : bitmap.width), 2);
      const w = bitmap.width * scale, ht = bitmap.height * scale;
      canvas.width = Math.round(sideways ? ht : w);
      canvas.height = Math.round(sideways ? w : ht);
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((page.rotation * Math.PI) / 180);
      context.drawImage(bitmap, -w / 2, -ht / 2, w, ht);
      bitmap.close();
    }
    return canvas;
  }

  window.Files = { pages: backend.pages, hasPages: backend.hasPages, add, update: backend.update, remove, removeCase: backend.removeCase, draw, isPdf, moveToServer };
})();
