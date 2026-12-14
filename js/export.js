/* خروجی A4 گزارش عمل. PDF و Word هر دو از یک ساختار ساخته می‌شوند و
   در همین مرورگر تولید می‌شوند؛ چیزی به جایی فرستاده نمی‌شود. */
(function () {
  'use strict';

  const J = window.Jalali;
  const Store = window.Store;
  const Report = window.Report;
  const SCHEMA = window.REPORT_SCHEMA;
  const { h } = window.UI;

  const TITLE = 'گزارش عمل جراحی';
  const SURGEON = 'demographics_information.physician';
  const RESIDENTS = 'demographics_information.residents';
  const NOTES = 'special_comments.special_comments';

  // عنوان کوتاه هر پاسخ در برگه (به‌جای متن پرسش)
  const LABELS = {
    'operation_data_operation.condition': 'فوریت عمل',
    'operation_data_operation.intent': 'هدف عمل',
    'operation_data_operation.type': 'روش جراحی',
    'intestinal_preparation.type_of_preparation': 'آمادگی روده',
    'blood_loss_transfusion.reservation_of_packed_cell': 'رزرو پک‌سل',
    'operational_tumor_location.colon_tumor_location': 'محل تومور',
    'operational_tumor_location.rectal_tumor_distance_anal_canal': 'فاصله از کانال آنال',
    'tumor_situation_rectum.tumor_situation': 'وضعیت در جدار رکتوم',
    'metastasis_location.metastasis_location': 'متاستاز',
    'adhesion_to_other_organs.adhesion': 'چسبندگی',
    'type_of_operation_incision.type_of_operation': 'عمل انجام‌شده',
    'arterial_ligation.arterial_ligation': 'بستن شریان‌ها',
    'venous_ligation.venous_ligation': 'بستن وریدها',
    'margin_size.margin_size_proximal': 'مارجین پروگزیمال',
    'margin_size.margin_size_distal': 'مارجین دیستال',
    'type_of_operation_incision.length_of_abdominal_incision': 'طول برش شکم',
    'synchronous_operation.synchronous_operation': 'عمل هم‌زمان',
    'anastomosis.anastomosis_site': 'محل آناستوموز',
    'anastomosis.type_of_anastomosis': 'روش آناستوموز',
    'ostomy.type_of_ostomy': 'استومی',
    'drain.drain': 'درن',
    'drain.drain_location': 'محل درن',
    'drain.transabdominal': 'ترانس‌ابدومینال',
    'drain.transrectal': 'ترانس‌رکتال',
    'blood_loss_transfusion.estimated_blood_loss_cc': 'خون‌ریزی تخمینی',
    'blood_loss_transfusion.transfusion': 'تزریق خون',
  };

  /* ---------- ساختار مشترک ---------- */

  // دو پاسخ کوتاه در یک ردیف؛ پاسخ بلند یک ردیف کامل
  function pair(cells) {
    const rows = [];
    let open = null;
    for (const c of cells) {
      if (c.value.length > 26 || c.value.includes('\n')) { rows.push([c]); open = null; continue; }
      if (open) { open.push(c); open = null; } else { open = [c]; rows.push(open); }
    }
    return rows;
  }

  function model(caseId) {
    const data = Store.get(caseId);
    const values = data.report?.values || {};
    const cell = (label, value) => ({ label, value: String(value || '').trim() || '—' });

    const sections = SCHEMA.filter((s) => s.id !== 'notes').map((section) => ({
      title: section.title,
      rows: pair(section.fields
        .filter((f) => f.key !== SURGEON && f.key !== RESIDENTS && Report.visible(f, values))
        .map((f) => cell(LABELS[f.key] || f.q, [Report.answerText(f, values[f.key]), values[f.comment]].filter(Boolean).join(' — ')))),
    }));

    sections.push({ title: 'نکات ویژه', text: (values[NOTES] || '').trim() || '—' });

    return {
      title: TITLE,
      meta: pair([
        cell('نام بیمار', data.name), cell('تاریخ عمل', J.formatLong(data.date)),
        cell('تشخیص', data.disease), cell('عمل برنامه‌ریزی‌شده', data.type),
        cell('جراح', values[SURGEON]), cell('دستیاران', values[RESIDENTS]),
      ]),
      sections,
      signature: `نام و امضای جراح: ${values[SURGEON] || ''}`,
      fileName: `گزارش عمل - ${data.name} - ${J.formatShort(data.date)}`,
    };
  }

  /* ---------- برگه‌ی A4 روی canvas (برای پیش‌نمایش و PDF) ---------- */

  const PAGE_W = 1654; // A4 با دقت ۲۰۰ نقطه در اینچ
  const PAGE_H = 2339;
  const mm = (v) => (v * PAGE_W) / 210;
  const pt = (v) => mm(v * 0.3528);
  const MARGIN = mm(14);
  const WIDTH = PAGE_W - 2 * MARGIN;
  const RIGHT = PAGE_W - MARGIN;
  const PAD = mm(2);
  const LABEL_W = mm(35);
  const COLORS = { ink: '#1f2a3d', muted: '#5b6580', line: '#c9d1e0', band: '#ecf0fd', accent: '#3556c8' };

  function draftPages(doc) {
    const family = getComputedStyle(document.body).fontFamily;
    const measure = document.createElement('canvas').getContext('2d');
    const font = (size, bold) => `${bold ? 700 : 400} ${pt(size)}px ${family}`;

    function wrap(text, width, size, bold) {
      measure.font = font(size, bold);
      measure.direction = 'rtl';
      const lines = [];
      for (const paragraph of String(text).split('\n')) {
        let line = '';
        for (let word of paragraph.split(/\s+/).filter(Boolean)) {
          const joined = line ? `${line} ${word}` : word;
          if (measure.measureText(joined).width <= width) { line = joined; continue; }
          if (line) lines.push(line);
          while (word.length > 1 && measure.measureText(word).width > width) {
            let cut = word.length - 1;
            while (cut > 1 && measure.measureText(word.slice(0, cut)).width > width) cut--;
            lines.push(word.slice(0, cut));
            word = word.slice(cut);
          }
          line = word;
        }
        lines.push(line);
      }
      return lines;
    }

    function write(ctx, text, x, y, size, { bold = false, color = COLORS.ink, align = 'right' } = {}) {
      ctx.font = font(size, bold);
      ctx.fillStyle = color;
      ctx.direction = 'rtl';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y);
    }

    function box(ctx, x, y, w, height, fill) {
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, height); }
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = mm(0.25);
      ctx.strokeRect(x, y, w, height);
    }

    const LINE = pt(10) * 1.75;

    function rowBlock(cells) {
      const width = cells.length === 2 || cells[0].half ? WIDTH / 2 : WIDTH;
      const parts = cells.map((c) => ({ ...c, lines: wrap(c.value, width - LABEL_W - 2 * PAD, 10) }));
      const height = Math.max(...parts.map((p) => p.lines.length)) * LINE + PAD;
      return {
        height,
        draw(ctx, y) {
          parts.forEach((p, i) => {
            const right = RIGHT - i * width;
            box(ctx, right - width, y, width, height);
            box(ctx, right - LABEL_W, y, LABEL_W, height, '#f6f8fc');
            write(ctx, p.label, right - PAD, y + PAD / 2 + LINE / 2, 9, { color: COLORS.muted });
            p.lines.forEach((line, n) => write(ctx, line, right - LABEL_W - PAD, y + PAD / 2 + LINE * (n + 0.5), 10, { bold: true }));
          });
          // نیمه‌ی خالی ردیف تک‌خانه‌ای
          if (parts.length === 1 && width < WIDTH) box(ctx, MARGIN, y, width, height);
        },
      };
    }

    const rows = (list) => list.map((r) => rowBlock(r.length === 1 && r[0].value.length <= 26 && !r[0].value.includes('\n') ? [{ ...r[0], half: true }] : r));

    const band = (title) => ({
      height: mm(10),
      keep: true,
      draw(ctx, y) {
        box(ctx, MARGIN, y + mm(2.5), WIDTH, mm(7.5), COLORS.band);
        write(ctx, title, RIGHT - PAD, y + mm(6.25), 11, { bold: true, color: COLORS.accent });
      },
    });

    const textBlocks = (text) => wrap(text, WIDTH - 2 * PAD, 10).map((line, n, all) => ({
      height: LINE,
      draw(ctx, y) {
        ctx.strokeStyle = COLORS.line;
        ctx.lineWidth = mm(0.25);
        ctx.beginPath();
        ctx.moveTo(MARGIN, y); ctx.lineTo(MARGIN, y + LINE);
        ctx.moveTo(RIGHT, y); ctx.lineTo(RIGHT, y + LINE);
        if (n === all.length - 1) { ctx.moveTo(MARGIN, y + LINE); ctx.lineTo(RIGHT, y + LINE); }
        ctx.stroke();
        write(ctx, line, RIGHT - PAD, y + LINE / 2, 10);
      },
    }));

    // عنوان هر مراجعه در خروجی پیگیری
    const heading = (title) => ({
      height: mm(12),
      keep: true,
      draw(ctx, y) {
        write(ctx, title, RIGHT, y + mm(7), 12.5, { bold: true });
        ctx.fillStyle = COLORS.accent;
        ctx.fillRect(MARGIN, y + mm(10.8), WIDTH, mm(0.4));
      },
    });

    const blocks = [
      {
        height: mm(13),
        draw(ctx, y) {
          write(ctx, doc.title, PAGE_W / 2, y + mm(4), 16, { bold: true, align: 'center' });
          ctx.fillStyle = COLORS.accent;
          ctx.fillRect(MARGIN, y + mm(10), WIDTH, mm(0.6));
        },
      },
      { height: mm(2), draw() {} },
      ...rows(doc.meta),
      ...doc.sections.flatMap((s, i) => {
        if (s.heading) return [heading(s.heading)];
        const body = s.rows ? rows(s.rows) : textBlocks(s.text);
        // هر بخش یک‌جا می‌ماند و بخش آخر از امضا جدا نمی‌شود
        body.forEach((block, n) => { block.keep = n < body.length - 1 || i === doc.sections.length - 1; });
        return [band(s.title), ...body];
      }),
      {
        height: mm(20),
        draw(ctx, y) {
          write(ctx, doc.signature, RIGHT, y + mm(12), 10, { bold: true });
          write(ctx, 'تاریخ و ساعت:', MARGIN + mm(55), y + mm(12), 10, { bold: true });
        },
      },
    ];

    // چیدن در صفحه‌ها؛ عنوان بخش از ردیف اولش جدا نمی‌شود
    const bottom = PAGE_H - MARGIN - mm(6);
    const pages = [[]];
    let y = MARGIN;
    blocks.forEach((block, i) => {
      // زنجیره‌ی عنوان‌ها با نخستین ردیف زیرشان یک‌جا می‌ماند
      let need = block.height;
      for (let j = i; blocks[j].keep && blocks[j + 1]; j++) need += blocks[j + 1].height;
      // گروهی که در یک صفحه جا نمی‌شود شکسته می‌شود
      if (need > bottom - MARGIN) need = block.height + (block.keep ? blocks[i + 1]?.height || 0 : 0);
      if (y + need > bottom && pages[pages.length - 1].length) { pages.push([]); y = MARGIN; }
      pages[pages.length - 1].push({ block, y });
      y += block.height;
    });

    return pages.map((placed, index) => {
      const canvas = h('canvas', { width: PAGE_W, height: PAGE_H });
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, PAGE_W, PAGE_H);
      placed.forEach(({ block, y: top }) => block.draw(ctx, top));
      if (pages.length > 1) {
        write(ctx, `صفحه ${J.faDigits(index + 1)} از ${J.faDigits(pages.length)}`, PAGE_W / 2, PAGE_H - MARGIN, 8, { color: COLORS.muted, align: 'center' });
      }
      return canvas;
    });
  }

  /* ---------- PDF: هر صفحه یک تصویر A4 ---------- */

  const utf8 = (s) => new TextEncoder().encode(s);

  function join(chunks) {
    const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }

  function pdf(canvases) {
    const chunks = [];
    const offsets = [];
    let length = 0;
    const push = (part) => {
      const bytes = typeof part === 'string' ? utf8(part) : part;
      chunks.push(bytes);
      length += bytes.length;
    };
    const object = (number, ...parts) => {
      offsets[number] = length;
      push(`${number} 0 obj\n`);
      parts.forEach(push);
      push('\nendobj\n');
    };

    push('%PDF-1.4\n%âãÏÓ\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, `<< /Type /Pages /Count ${canvases.length} /Kids [${canvases.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
    canvases.forEach((canvas, i) => {
      const page = 3 + i * 3;
      const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]), (c) => c.charCodeAt(0));
      const content = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents ${page + 1} 0 R /Resources << /XObject << /Im0 ${page + 2} 0 R >> >> >>`);
      object(page + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      object(page + 2, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
    });
    const xref = length;
    push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (let n = 1; n < offsets.length; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob([join(chunks)], { type: 'application/pdf' });
  }

  /* ---------- Word (docx): متن قابل ویرایش ---------- */

  const CRC = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (bytes) => (bytes.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

  // فایل zip بدون فشرده‌سازی
  function zip(files) {
    const record = (size, fields) => {
      const view = new DataView(new ArrayBuffer(size));
      for (const [at, value, bytes] of fields) (bytes === 4 ? view.setUint32 : view.setUint16).call(view, at, value, true);
      return new Uint8Array(view.buffer);
    };
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const body = [], directory = [];
    let offset = 0;
    for (const [name, text] of files) {
      const id = utf8(name), data = utf8(text), crc = crc32(data);
      const local = record(30, [[0, 0x04034b50, 4], [4, 20], [6, 0x0800], [10, time], [12, date], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, id.length]]);
      directory.push(record(46, [[0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x0800], [12, time], [14, date], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, id.length], [42, offset, 4]]), id);
      body.push(local, id, data);
      offset += local.length + id.length + data.length;
    }
    const size = directory.reduce((n, c) => n + c.length, 0);
    const end = record(22, [[0, 0x06054b50, 4], [8, files.length], [10, files.length], [12, size, 4], [16, offset, 4]]);
    return join([...body, ...directory, end]);
  }

  const xml = (s) => s.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // واژه‌های لاتین جدا می‌شوند تا ترتیب راست‌به‌چپ به‌هم نریزد
  function runs(text, { bold = false, color = '1F2A3D', size = 10 } = {}) {
    return String(text).split(/([A-Za-z][A-Za-z0-9.+\- ]*[A-Za-z0-9.]|[A-Za-z])/).filter(Boolean).map((part) => {
      const latin = /^[A-Za-z]/.test(part);
      return '<w:r><w:rPr><w:rFonts w:ascii="Tahoma" w:hAnsi="Tahoma" w:cs="Tahoma"/>'
        + (bold ? '<w:b/><w:bCs/>' : '')
        + `<w:color w:val="${color}"/><w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/>`
        + (latin ? '' : '<w:rtl/>')
        + `<w:lang w:bidi="fa-IR"/></w:rPr><w:t xml:space="preserve">${xml(part)}</w:t></w:r>`;
    }).join('');
  }

  const paragraph = (text, { keep = false, center = false, before = 0, ...style } = {}) => '<w:p><w:pPr>'
    + (keep ? '<w:keepNext/>' : '')
    + `<w:bidi/><w:spacing w:before="${before}" w:after="0"/>`
    + (center ? '<w:jc w:val="center"/>' : '')
    + `</w:pPr>${runs(text, style)}</w:p>`;

  const COLS = [1900, 3203, 1900, 3203]; // جمع: پهنای متن A4
  const tc = (column, span, content, fill) => '<w:tc><w:tcPr>'
    + `<w:tcW w:w="${COLS.slice(column, column + span).reduce((a, b) => a + b)}" w:type="dxa"/>`
    + (span > 1 ? `<w:gridSpan w:val="${span}"/>` : '')
    + (fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '')
    + `</w:tcPr>${content}</w:tc>`;
  const tr = (cells) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;

  const lines = (text, style) => String(text).split('\n').map((line) => paragraph(line, style)).join('');

  function tableRow(cells, keep = false) {
    const half = cells.length === 1 && cells[0].value.length <= 26 && !cells[0].value.includes('\n');
    const label = (c, column) => tc(column, 1, paragraph(c.label, { keep, color: '5B6580', size: 9 }), 'F6F8FC');
    const value = (c, column, span) => tc(column, span, lines(c.value, { keep, bold: true }));
    if (cells.length === 2) return tr(label(cells[0], 0) + value(cells[0], 1, 1) + label(cells[1], 2) + value(cells[1], 3, 1));
    if (half) return tr(label(cells[0], 0) + value(cells[0], 1, 1) + tc(2, 2, paragraph('')));
    return tr(label(cells[0], 0) + value(cells[0], 1, 3));
  }

  function docx(doc) {
    const band = (title) => tr(tc(0, 4, paragraph(title, { keep: true, bold: true, color: '3556C8', size: 11 }), 'ECF0FD'));
    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="C9D1E0"/>`).join('');
    const table = '<w:tbl><w:tblPr><w:bidiVisual/>'
      + `<w:tblW w:w="${COLS.reduce((a, b) => a + b)}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/>`
      + '<w:tblCellMar><w:top w:w="45" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="45" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>'
      + `<w:tblGrid>${COLS.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
      + doc.meta.map((r) => tableRow(r)).join('')
      + doc.sections.map((s, i) => {
        if (s.heading) return tr(tc(0, 4, paragraph(s.heading, { keep: true, bold: true, size: 13, before: 120 })));
        const last = i === doc.sections.length - 1;
        return band(s.title) + (s.rows
          ? s.rows.map((r, n) => tableRow(r, last || n < s.rows.length - 1)).join('')
          : tr(tc(0, 4, lines(s.text, { keep: last }))));
      }).join('')
      + '</w:tbl>';
    const body = paragraph(doc.title, { center: true, bold: true, size: 16 })
      + paragraph('', { size: 4 })
      + table
      + paragraph(doc.signature, { keep: true, bold: true, before: 480 })
      + paragraph('تاریخ و ساعت:', { bold: true, before: 240 });
    const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
      + body
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="794" w:right="850" w:bottom="794" w:left="850" w:header="397" w:footer="397" w:gutter="0"/><w:bidi/></w:sectPr>'
      + '</w:body></w:document>';
    const bytes = zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/document.xml', document],
    ]);
    return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  /* ---------- پنجره‌ی خروجی ---------- */

  function show(doc, toast) {
    const pages = draftPages(doc);
    const fileName = doc.fileName.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-');
    const save = async (extension, build) => {
      try {
        await window.Platform.save(build(), `${fileName}.${extension}`);
        toast(`فایل ${extension === 'pdf' ? 'PDF' : 'Word'} آماده شد.`);
      } catch (e) {
        if (e?.code !== 'declined') toast('ساخت فایل انجام نشد.');
      }
    };
    const dialog = h('dialog', { class: 'export-dialog', 'aria-label': `خروجی: ${doc.title}` },
      h('div', { class: 'export-bar' },
        h('button', { type: 'button', class: 'primary', onclick: () => save('pdf', () => pdf(pages)) }, '📄 دریافت PDF'),
        h('button', { type: 'button', class: 'primary', onclick: () => save('docx', () => docx(doc)) }, '📝 دریافت Word'),
        h('button', { type: 'button', onclick: () => dialog.close() }, 'بستن')),
      h('p', { class: 'save-off' }, 'در این پیوند آزمایشی دریافت PDF و Word فعال نیست؛ پیش‌نمایش برگه را ببینید.'),
      h('p', { class: 'hint' }, `پیش‌نمایش برگه‌ی A4 (${J.faDigits(pages.length)} صفحه). «—» یعنی پاسخ داده نشده است.`),
      pages);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  const open = (caseId, toast) => show(model(caseId), toast);

  window.ReportExport = { open, show, model, pair, pages: draftPages, pdf, docx };
})();
