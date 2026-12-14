/* موتور تبدیل گفته به پاسخ؛ مشترک میان گزارش عمل و پیگیری. */
window.createAnswerParser = function (SCHEMA, TRIGGERS, OPTIONS, NUMBER_TO_OPTION, K) {
  'use strict';

  const J = window.Jalali;
  const Voice = window.Voice;

  const words = (s) => new Set(s.split(' '));
  const NEGATIONS = words('ندارد نداشت نداشتیم نداشته نداشتند ندارم نیست نشد نشده نبود نبوده نکرد نکردیم ندیدیم منفی');
  const PRE_NEGATIONS = words('بدون عدم فاقد');
  // پس از این‌ها نفیِ بعدی به موضوع قبلی برنمی‌گردد
  const AFFIRMATIONS = words('داشت دارد داشته داشتند بود شد هست ولی اما که');
  const FILLERS = words('و بود شد است هست دارد داشت انجام گرفت شده گذاشته بسته شدند سانت سانتی سانتیمتر متر سی‌سی سی سیسی عمل بیمار با از به در را که هم برای سمت کردیم زده تعبیه حدود تقریبا دیده');

  const fields = new Map(SCHEMA.flatMap((s) => s.fields.flatMap((f) => [
    [f.key, f],
    ...(f.comment ? [[f.comment, { key: f.comment, q: `توضیح: ${f.q}`, type: 'text' }]] : []),
  ])));

  const norm = (s) => s.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ئ/g, 'ی').replace(/[أإآ]/g, 'ا').replace(/[‌ٔ\s]/g, '').toLowerCase();
  // «سی سی» واحد حجم است، نه عدد سی
  const tokenize = (text) => J.latinDigits(Voice.wordsToDigits(text.replace(/[،,؛:!؟?]|\.(?!\d)/g, ' ').replace(/(^|\s)سی\s+سی(?=\s|$)/g, '$1سیسی'))).split(' ').filter(Boolean);
  // این‌ها نباید «درمانی» (هدف عمل) شمرده شوند
  const IGNORED = ['شیمی درمانی', 'پرتو درمانی', 'رادیو درمانی'];
  const phrases = (list) => list.split('|').filter(Boolean).map((p) => norm(tokenize(p).join(' ')));

  // focused: ضبط یک بخش؛ عبارتی که در آن بخش فقط یک معنا دارد، بدون واژه‌ی راهنما هم شناخته می‌شود
  function lexicon(allowed, focused) {
    const inContext = new Map(), anywhere = new Map(), triggers = new Map();
    const push = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);
    for (const [field, value, say, any] of OPTIONS) {
      if (!allowed.has(field)) continue;
      for (const p of phrases(`${say}|${any}`)) push(inContext, p, { field, value });
      for (const p of phrases(any)) push(anywhere, p, { field, value });
    }
    if (focused) {
      for (const [p, list] of inContext) {
        if (!anywhere.has(p) && new Set(list.map((o) => o.field)).size === 1) anywhere.set(p, list);
      }
    }
    for (const [list, targets] of TRIGGERS) {
      const usable = targets.filter((t) => allowed.has(t));
      if (usable.length) for (const p of phrases(list)) triggers.set(p, usable);
    }
    return { inContext, anywhere, triggers, lexiconFields: allowed };
  }

  // جمله را به «واژه‌ی راهنما»، «گزینه» و «واژه‌ی عادی» می‌شکند
  function scan(tokens, { inContext, anywhere, triggers, lexiconFields }) {
    const items = [];
    let context = [];
    let afterTrigger = false;
    const ignored = IGNORED.map(norm);
    for (let i = 0; i < tokens.length;) {
      if (ignored.includes(norm(tokens.slice(i, i + 2).join(' ')))) {
        items.push({ kind: 'word', text: tokens[i], context }, { kind: 'word', text: tokens[i + 1], context });
        i += 2;
        continue;
      }
      let hit = null;
      for (let size = Math.min(7, tokens.length - i); size > 0 && !hit; size--) {
        const part = tokens.slice(i, i + size);
        const key = norm(part.join(' '));
        const here = (inContext.get(key) || []).filter((o) => context.includes(o.field));
        if (here.length) hit = { kind: 'option', list: here, size, text: part.join(' ') };
        else if (triggers.has(key)) hit = { kind: 'trigger', targets: triggers.get(key), size };
        else if (anywhere.has(key)) hit = { kind: 'option', list: anywhere.get(key), size, text: part.join(' '), own: true };
      }
      if (!hit) {
        items.push({ kind: 'word', text: tokens[i], context });
        if (tokens[i] !== 'و') afterTrigger = false;
        i++;
        continue;
      }
      if (hit.kind === 'trigger') {
        // «شریان و ورید …» هر دو را در زمینه نگه می‌دارد
        context = afterTrigger ? [...new Set([...context, ...hit.targets])] : hit.targets;
        afterTrigger = true;
        hit.context = context;
      } else {
        if (hit.own) context = hit.list.map((o) => o.field);
        // پس از «درن دارد» یا «آبسه»، جزئیاتش (محل، درمان) هم گفته می‌شود
        const children = [...fields.values()].filter((f) => f.showIf
          && hit.list.some((o) => o.field === f.showIf[0] && o.value === f.showIf[1]) && lexiconFields.has(f.key));
        if (children.length) context = [...new Set([...context, ...children.map((f) => f.key)])];
        afterTrigger = false;
      }
      items.push(hit);
      i += hit.size;
      if (hit.kind === 'trigger' && hit.targets.includes(K.notes)) {
        items.push({ kind: 'rest', text: tokens.slice(i).join(' ') });
        break;
      }
    }
    return items;
  }

  const yesNo = (key) => fields.get(key).options?.length === 2 && fields.get(key).options.some(([v]) => v === 'No');

  function isNegated(items, index) {
    if (items[index].text.split(' ').some((w) => NEGATIONS.has(w) || PRE_NEGATIONS.has(w))) return false;
    // دو گزینه هم‌فهرست‌اند اگر از یک پرسش باشند یا هر دو پرسش بله/خیر
    const sibling = (other) => other?.kind === 'option'
      && other.list.some((o) => items[index].list.some((mine) => mine.field === o.field || (yesNo(mine.field) && yesNo(o.field))));

    // «بدون آبسه و لیک»
    let start = index;
    if (!AFFIRMATIONS.has(items[index + 1]?.text)) {
      while (items[start - 1]?.text === 'و' && sibling(items[start - 2])) start -= 2;
    }
    if (PRE_NEGATIONS.has(items[start - 1]?.text)) return true;

    // «کبد و ریه ندارد»، «آبسه و لیک نداشت»: نفی به همه‌ی فهرست برمی‌گردد
    let next = index + 1;
    for (;;) {
      if (items[next]?.text === 'و' && sibling(items[next + 1])) next += 2;
      else if (sibling(items[next])) next += 1;
      else break;
    }
    for (let i = next, seen = 0; i < items.length && seen < 6 && items[i].kind === 'word'; i++, seen++) {
      if (NEGATIONS.has(items[i].text)) return true;
      if (AFFIRMATIONS.has(items[i].text)) break;
    }
    return false;
  }

  function withChoice(current, field, value) {
    const spec = fields.get(field);
    if (spec.type !== 'many') return value;
    if (value === spec.exclusive) return [value];
    return [...new Set([...(current || []).filter((v) => v !== spec.exclusive), value])];
  }

  const trimFillers = (list) => {
    const out = list.slice();
    while (out.length && FILLERS.has(out[0])) out.shift();
    while (out.length && FILLERS.has(out[out.length - 1])) out.pop();
    return out.join(' ');
  };

  // only: کلیدهای همین بخش (برای ضبط یک بخش)
  function parse(text, existing, only) {
    const allowed = new Set(only || fields.keys());
    // ضبط بخشی که فقط یک متن بلند دارد (نکات، آزمایش‌ها) عیناً نوشته می‌شود
    const single = allowed.size === 1 && fields.get([...allowed][0]);
    if (single && single.type === 'long') {
      const old = existing[single.key];
      return { changes: { [single.key]: old ? `${old}\n${text}` : text }, negated: [], leftover: '' };
    }

    const items = scan(tokenize(text), lexicon(allowed, Boolean(only)));
    const changes = {}, texts = {}, negated = [], leftover = [];
    const current = (field) => (field in changes ? changes[field] : existing[field]);
    const used = new Set();

    items.forEach((item, index) => {
      if (item.kind === 'option') {
        const no = isNegated(items, index);
        for (const { field, value } of item.list) {
          if (!no) changes[field] = withChoice(current(field), field, value);
          else if (value === 'Yes' && fields.get(field).options.some(([v]) => v === 'No')) changes[field] = 'No';
          else negated.push(item.text);
          const parent = fields.get(field).showIf;
          if (!no && parent) changes[parent[0]] = parent[1];
        }
        return;
      }
      if (item.kind === 'rest') {
        if (item.text) changes[K.notes] = [current(K.notes), J.faDigits(item.text)].filter(Boolean).join('\n');
        return;
      }
      if (item.kind !== 'word') return;

      const specs = item.context.map((key) => fields.get(key));
      const written = specs.find((s) => s.type === 'text' || s.type === 'long');
      if (written) {
        (texts[written.key] = texts[written.key] || []).push(item.text);
        return;
      }
      if (/^\d+(\.\d+)?$/.test(item.text)) {
        const next = items[index + 1]?.text || '';
        const target = specs.find((s) => (s.type === 'number' || NUMBER_TO_OPTION[s.key]) && !used.has(s.key));
        if (target) {
          const n = Number(item.text) / (/^میلی/.test(next) ? 10 : 1);
          const value = target.type === 'number' ? String(n) : NUMBER_TO_OPTION[target.key](n);
          if (value !== null) {
            changes[target.key] = value;
            used.add(target.key);
            return;
          }
        }
      }
      if (![FILLERS, NEGATIONS, PRE_NEGATIONS].some((set) => set.has(item.text)) && item.text !== 'روز') leftover.push(item.text);
    });

    for (const [field, list] of Object.entries(texts)) {
      const value = trimFillers(list);
      if (value) changes[field] = J.faDigits(value);
    }
    return { changes, negated: [...new Set(negated)], leftover: J.faDigits(leftover.join(' ')) };
  }

  return { parse, fields, keys: K, options: OPTIONS };
};
