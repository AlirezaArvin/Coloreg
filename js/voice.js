/* ثبت با صدا: یک ضبط، و پخش کردن متن در کادرهای بیمار.
   تبدیل گفتار به متن با سرویس گفتار خود مرورگر انجام می‌شود. */
(function () {
  'use strict';

  const J = window.Jalali;
  const CONSENT = 'surgeryNotebook.voiceConsent';
  const ERRORS = {
    'not-allowed': 'اجازه‌ی استفاده از میکروفون داده نشده است.',
    'service-not-allowed': 'این مرورگر اجازه‌ی تبدیل گفتار را نمی‌دهد.',
    'audio-capture': 'میکروفونی پیدا نشد.',
    'no-speech': 'صدایی شنیده نشد. دوباره بزنید و صحبت کنید.',
    network: 'سرویس تبدیل گفتار در دسترس نیست. اینترنت را بررسی کنید یا مرورگر دیگری را امتحان کنید.',
    'language-not-supported': 'این مرورگر گفتار فارسی را پشتیبانی نمی‌کند.',
  };

  let session = null;

  const normalize = (text) => String(text).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim();
  const plain = (text) => text.replace(/‌/g, '');
  const key = (text) => plain(normalize(text)).replace(/\s/g, '').toLowerCase();

  /* ---------- عددهای گفته‌شده ---------- */

  const NUMBERS = {
    صفر: 0, یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, شیش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10,
    یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15, پونزده: 15, شانزده: 16, شونزده: 16,
    هفده: 17, هیفده: 17, هجده: 18, هیجده: 18, نوزده: 19, بیست: 20, سی: 30, چهل: 40, پنجاه: 50,
    شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90, صد: 100, یکصد: 100, دویست: 200, سیصد: 300,
    چهارصد: 400, پانصد: 500, پونصد: 500, ششصد: 600, هفتصد: 700, هشتصد: 800, نهصد: 900, هزار: 1000,
  };
  const ORDINALS = { اول: 1, سوم: 3, سیام: 30, سیم: 30 };

  function numberOf(word) {
    const w = plain(word);
    if (Object.hasOwn(NUMBERS, w)) return NUMBERS[w];
    if (Object.hasOwn(ORDINALS, w)) return ORDINALS[w];
    const stem = w.replace(/م$/, '');
    return stem !== w && Object.hasOwn(NUMBERS, stem) ? NUMBERS[stem] : null;
  }

  // «بیست و شش» → 26 ، «هزار و چهارصد و پنج» → 1405
  function wordsToDigits(text) {
    const words = normalize(text).split(' ');
    const out = [];
    let total = null, last = 0, joined = false;
    const flush = () => {
      if (total !== null) out.push(String(total));
      if (joined) out.push('و');
      total = null;
      joined = false;
    };
    for (const word of words) {
      const n = numberOf(word);
      if (word === 'و' && total !== null && !joined) {
        joined = true;
      } else if (n === null) {
        flush();
        out.push(word);
      } else if (total !== null && joined && n < last) {
        total += n;
        last = n;
        joined = false;
      } else if (total !== null && !joined && n === 1000) {
        total *= 1000;
        last = 1000;
      } else {
        flush();
        total = n;
        last = n;
      }
    }
    flush();
    return out.join(' ');
  }

  // «فردا» ، «۲۶ آذر» ، «بیست و ششم آذر هزار و چهارصد و پنج»
  function spokenDate(text) {
    const today = J.today();
    const s = plain(J.latinDigits(wordsToDigits(text)));
    if (/(پس ?فردا|پسون ?فردا)/.test(s)) return J.addDays(today, 2);
    if (/فردا/.test(s)) return J.addDays(today, 1);
    if (/امروز/.test(s)) return today;
    const numeric = J.parse(s);
    if (numeric) return numeric;

    const m = s.match(new RegExp(`(\\d{1,2}) ?(?:ام )?(امرداد|${J.MONTHS.join('|')})(?: ماه)?(?: سال)?(?: (\\d{4}))?`));
    if (!m) return null;
    const day = Number(m[1]);
    const month = m[2] === 'امرداد' ? 5 : J.MONTHS.indexOf(m[2]) + 1;
    const build = (year) => J.parse(`${year}/${month}/${day}`);
    if (m[3]) return build(Number(m[3]));
    // بدون سال: نزدیک‌ترین تاریخ پیش رو
    const { jy } = J.toJalali(today);
    const thisYear = build(jy);
    return thisYear && thisYear >= today ? thisYear : build(jy + 1);
  }

  /* ---------- پخش کردن یک جمله در کادرها ---------- */

  const KEYWORDS = [
    ['name', ['نام و نام خانوادگی', 'نام بیمار', 'اسم بیمار', 'بیمار جدید', 'بیمار', 'نام', 'اسم']],
    ['phone', ['شماره تماس', 'شماره تلفن', 'شماره موبایل', 'تلفن', 'موبایل', 'شماره']],
    ['admitDate', ['تاریخ بستری', 'روز بستری', 'بستری']],
    ['date', ['تاریخ جراحی', 'تاریخ عمل', 'تاریخ']],
    ['type', ['نوع جراحی', 'نوع عمل', 'عمل جراحی', 'جراحی', 'عمل']],
    ['difficulty', ['سختی جراحی', 'سختی عمل', 'سختی']],
    ['disease', ['تشخیص بیماری', 'تشخیص', 'بیماری']],
  ].flatMap(([field, phrases]) => phrases.map((p) => ({ field, words: p.split(' ') })))
    .sort((a, b) => b.words.length - a.words.length);

  const FILLERS = new Set(['و', 'است', 'هست', 'دارد', 'داره', 'می‌باشد', 'ایشان', 'برای', 'در', 'روز']);

  const variants = (option) => {
    const inside = option.match(/\(([^)]+)\)/);
    return [option, option.replace(/\([^)]*\)/, ''), inside ? inside[1] : ''].filter(Boolean).map(key);
  };

  // نام‌های آشنای جراحی و بیماری را هر جای جمله باشند پیدا می‌کند
  function markOptions(tokens, lists) {
    const known = new Map();
    for (const [field, options] of Object.entries(lists)) {
      for (const option of options) {
        for (const v of variants(option)) if (v.length > 2 && !known.has(v)) known.set(v, { field, value: option });
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      for (let size = Math.min(8, tokens.length - i); size > 0; size--) {
        const part = tokens.slice(i, i + size);
        const hit = part.every((t) => typeof t === 'string') && known.get(key(part.join(' ')));
        if (hit) {
          tokens.splice(i, size, hit);
          break;
        }
      }
    }
  }

  // تاریخ جراحی و تاریخ بستری: دست بالا دو تاریخ
  function markDates(tokens) {
    let left = 2;
    const word = (i) => (typeof tokens[i] === 'string' ? plain(tokens[i]) : '');
    const replace = (from, to) => {
      const iso = spokenDate(tokens.slice(from, to).join(' '));
      if (iso) tokens.splice(from, to - from, { field: 'date', value: iso });
      return Boolean(iso);
    };
    for (let i = 0; i < tokens.length && left; i++) {
      const w = word(i);
      if ((w === 'پس' || w === 'پسون') && word(i + 1) === 'فردا') { if (replace(i, i + 2)) left -= 1; continue; }
      if (['امروز', 'فردا', 'پسفردا', 'پسونفردا'].includes(w) || J.parse(w)) { if (replace(i, i + 1)) left -= 1; continue; }
      if (w === 'امرداد' || J.MONTHS.includes(w)) {
        let from = i - 1;
        if (word(from) === 'ام') from -= 1;
        if (!/^\d{1,2}$/.test(word(from))) continue;
        let to = i + 1;
        if (word(to) === 'ماه') to += 1;
        if (word(to) === 'سال') to += 1;
        if (/^\d{4}$/.test(word(to))) to += 1;
        if (replace(from, to)) { left -= 1; i = from; }
      }
    }
  }

  // رشته‌ای از عددها با دست‌کم ۶ رقم، شماره تماس است
  function markPhone(tokens) {
    const isPart = (t) => typeof t === 'string' && /^(\+|\+?\d[\d\-()]*|بعلاوه|مثبت|پلاس)$/.test(t);
    for (let i = 0; i < tokens.length; i++) {
      let end = i;
      while (end < tokens.length && isPart(tokens[end])) end++;
      const value = tokens.slice(i, end).join('').replace(/بعلاوه|مثبت|پلاس/g, '+');
      if (value.replace(/\D/g, '').length >= 6) {
        tokens.splice(i, end - i, { field: 'phone', value });
        return;
      }
    }
  }

  const isIso = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);

  function parsePatient(text, lists) {
    const tokens = J.latinDigits(wordsToDigits(text.replace(/[،,؛:]|\.(?!\d)/g, ' '))).split(' ').filter(Boolean);
    markOptions(tokens, { type: lists.types, disease: lists.diseases, difficulty: lists.difficulties });
    markDates(tokens);
    markPhone(tokens);

    const found = { name: [], phone: [], date: [], admitDate: [], type: [], difficulty: [], disease: [], lead: [], rest: [] };
    let current = 'lead';
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (typeof token !== 'string') {
        const field = token.field === 'date' && current === 'admitDate' ? 'admitDate' : token.field;
        const twice = field === token.field && field === 'date' && found.date.some(isIso);
        if (twice) found.rest.push(J.formatShort(token.value));
        else found[field].push(token.value);
        if (current !== field) current = 'rest';
        continue;
      }
      const keyword = KEYWORDS.find((k) => k.words.every((w, j) => tokens[i + j] === w));
      if (keyword) {
        current = keyword.field;
        i += keyword.words.length - 1;
      } else {
        found[current].push(token);
      }
    }

    // درجه‌ی ناشناخته حدس زده نمی‌شود
    const difficulty = found.difficulty.find((v) => lists.difficulties.includes(v)) || '';
    found.rest.push(...found.difficulty.filter((v) => v !== difficulty), ...found.admitDate.filter((v) => !isIso(v) && !FILLERS.has(v)));

    const join = (words) => {
      const list = words.slice();
      while (list.length && FILLERS.has(list[0])) list.shift();
      while (list.length && FILLERS.has(list[list.length - 1])) list.pop();
      return list.join(' ');
    };
    // اگر «بیمار» یا «نام» گفته نشده باشد، آغاز جمله را نام می‌گیریم
    const nameGuessed = !found.name.length;
    return {
      name: J.faDigits(join(nameGuessed ? found.lead : found.name)),
      nameGuessed,
      phone: join(found.phone).replace(/[^\d+]/g, ''),
      date: found.date.find(isIso) || null,
      admitDate: found.admitDate.find(isIso) || null,
      type: J.faDigits(join(found.type)),
      difficulty,
      disease: J.faDigits(join(found.disease)),
      rest: join(nameGuessed ? found.rest : [...found.lead, ...found.rest]),
    };
  }

  /* ---------- ضبط ---------- */

  function show(button, listening) {
    button.setAttribute('aria-pressed', String(listening));
    button.textContent = listening ? button.dataset.busy : button.dataset.idle;
  }

  // دور ریختن ضبط جاری
  function stop() {
    if (!session) return;
    const { recognition, button, status } = session;
    session = null;
    show(button, false);
    status.textContent = '';
    recognition.abort();
  }

  // تنها برای سرویس گفتار مرورگر؛ سکوی پیوند آزمایشی خودش اجازه می‌گیرد
  async function askConsent() {
    const ok = await window.Platform.confirm('برای تبدیل به متن، صدای شما از طریق اینترنت به سرویس گفتار سازنده‌ی مرورگر فرستاده می‌شود و ممکن است شامل اطلاعات بیمار باشد.\nادامه می‌دهید؟', 'ادامه');
    if (ok) localStorage.setItem(CONSENT, new Date().toISOString());
    return ok;
  }

  // پایان ضبط جاری؛ متن شنیده‌شده تحویل داده می‌شود
  function finish() {
    if (session) session.recognition.stop();
  }

  // زدن اول: آغاز ضبط. زدن دوم: پایان ضبط و تحویل متن به onText
  function record(options) {
    const { button, status, onText } = options;
    if (session) {
      session.recognition.stop();
      return;
    }
    const Recognition = window.Platform.recognition();
    if (!Recognition) {
      status.textContent = 'این مرورگر تبدیل گفتار به متن ندارد. از Chrome یا Edge استفاده کنید.';
      return;
    }
    if (!window.Platform.hosted && !localStorage.getItem(CONSENT)) {
      askConsent().then((ok) => { if (ok) record(options); });
      return;
    }

    const recognition = new Recognition();
    const current = { recognition, button, status };
    let heard = '';
    let failure = '';
    recognition.lang = 'fa-IR';
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onresult = (event) => {
      if (session !== current) return;
      heard = normalize(Array.from(event.results).map((r) => r[0].transcript).join(' '));
      status.textContent = `… ${heard}`;
    };
    recognition.onerror = (event) => {
      if (session !== current || event.error === 'aborted') return;
      failure = ERRORS[event.error] || 'تبدیل گفتار انجام نشد.';
    };
    recognition.onend = () => {
      if (session !== current) return;
      session = null;
      show(button, false);
      if (heard) onText(heard);
      else status.textContent = failure || ERRORS['no-speech'];
    };

    session = current;
    show(button, true);
    status.textContent = 'در حال شنیدن… همه‌ی اطلاعات را پشت سر هم بگویید';
    try {
      recognition.start();
    } catch (e) {
      stop();
      status.textContent = 'میکروفون آماده نشد. دوباره امتحان کنید.';
    }
  }

  window.Voice = { record, stop, finish, normalize, parsePatient, spokenDate, wordsToDigits };
})();
