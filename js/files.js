/* فایل‌های بیمار (PDF و عکس) در IndexedDB همین مرورگر.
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

  async function pages(caseId) {
    const list = await done((await read('pages')).index('caseId').getAll(caseId));
    return list.sort((a, b) => a.order - b.order);
  }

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
      const loading = read('files').then((s) => done(s.get(fileId))).then((f) => openPdf(f.blob));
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
    navigator.storage?.persist?.().catch(() => {});

    const fileId = newId('f');
    const start = Date.now();
    await write((files, pageStore) => {
      files.put({ id: fileId, caseId, name: file.name, pdf: isPdf(file), blob: file });
      for (let i = 0; i < count; i++) {
        pageStore.put({ id: newId('p'), caseId, fileId, number: i + 1, pdf: isPdf(file), name: file.name, section, rotation: 0, order: start + i / 10000 });
      }
    });
    return count;
  }

  const update = (page, changes) => write((files, pageStore) => pageStore.put({ ...page, ...changes }));

  // اگر آخرین صفحه‌ی یک فایل حذف شود، خود فایل هم حذف می‌شود
  async function remove(page) {
    const rest = (await pages(page.caseId)).filter((p) => p.fileId === page.fileId && p.id !== page.id);
    await write((files, pageStore) => {
      pageStore.delete(page.id);
      if (!rest.length) files.delete(page.fileId);
    });
    if (!rest.length) documents.delete(page.fileId);
  }

  async function removeCase(caseId) {
    const pageKeys = await done((await read('pages')).index('caseId').getAllKeys(caseId));
    const fileKeys = await done((await read('files')).index('caseId').getAllKeys(caseId));
    await write((files, pageStore) => {
      pageKeys.forEach((k) => pageStore.delete(k));
      fileKeys.forEach((k) => files.delete(k));
    });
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
      const file = await done((await read('files')).get(page.fileId));
      const bitmap = await createImageBitmap(file.blob);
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

  window.Files = { pages, add, update, remove, removeCase, draw, isPdf };
})();
