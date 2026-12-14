/* تقویم خورشیدی. تاریخ‌ها در همه‌جا به شکل ISO میلادی (YYYY-MM-DD) ذخیره می‌شوند
   و فقط برای نمایش و ورود به خورشیدی تبدیل می‌شوند. */
(function () {
  'use strict';

  const DAY = 86400000;
  const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
    1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];

  const div = (a, b) => Math.trunc(a / b);
  const mod = (a, b) => a - Math.trunc(a / b) * b;

  // الگوریتم jalaali: روز اول فروردین و کبیسه بودن سال
  function yearInfo(jy) {
    const gy = jy + 621;
    let leapJ = -14, jp = BREAKS[0], jump = 0;
    for (let i = 1; i < BREAKS.length; i++) {
      const jm = BREAKS[i];
      jump = jm - jp;
      if (jy < jm) break;
      leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
      jp = jm;
    }
    let n = jy - jp;
    leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    const march = 20 + leapJ - leapG;
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    let leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { isLeap: leap === 0, newYear: Date.UTC(gy, 2, march) };
  }

  const toTime = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const toIso = (time) => new Date(time).toISOString().slice(0, 10);

  const monthLength = (jy, jm) => (jm <= 6 ? 31 : jm <= 11 ? 30 : yearInfo(jy).isLeap ? 30 : 29);

  function fromJalali(jy, jm, jd) {
    const offset = (jm <= 7 ? (jm - 1) * 31 : (jm - 1) * 30 + 6) + jd - 1;
    return toIso(yearInfo(jy).newYear + offset * DAY);
  }

  function toJalali(iso) {
    const time = toTime(iso);
    let jy = new Date(time).getUTCFullYear() - 621;
    if (time < yearInfo(jy).newYear) jy -= 1;
    let k = Math.round((time - yearInfo(jy).newYear) / DAY);
    if (k < 186) return { jy, jm: 1 + Math.floor(k / 31), jd: (k % 31) + 1 };
    k -= 186;
    return { jy, jm: 7 + Math.floor(k / 30), jd: (k % 30) + 1 };
  }

  const addDays = (iso, n) => toIso(toTime(iso) + n * DAY);
  const diffDays = (a, b) => Math.round((toTime(a) - toTime(b)) / DAY);
  // شنبه = ۰
  const weekdayIndex = (iso) => (new Date(toTime(iso)).getUTCDay() + 1) % 7;

  function today() {
    const now = new Date();
    return toIso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }

  const faDigits = (value) => String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const latinDigits = (value) => String(value)
    .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x06F0)
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x0660);

  const pad = (n) => String(n).padStart(2, '0');

  function formatShort(iso) {
    const { jy, jm, jd } = toJalali(iso);
    return faDigits(`${jy}/${pad(jm)}/${pad(jd)}`);
  }

  function formatLong(iso) {
    const { jy, jm, jd } = toJalali(iso);
    return `${WEEKDAYS[weekdayIndex(iso)]} ${faDigits(jd)} ${MONTHS[jm - 1]} ${faDigits(jy)}`;
  }

  // ورودی تایپی: ۱۴۰۵/۹/۲۳ ، 1405-09-23 ، 14050923
  function parse(text) {
    const s = latinDigits(text).replace(/[‎‏]/g, '').trim();
    const m = s.match(/^(\d{4})\s*[/\-. ]\s*(\d{1,2})\s*[/\-. ]\s*(\d{1,2})$/) || s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return null;
    const [jy, jm, jd] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > monthLength(jy, jm)) return null;
    return fromJalali(jy, jm, jd);
  }

  window.Jalali = {
    MONTHS, WEEKDAYS, toJalali, fromJalali, monthLength, addDays, diffDays,
    weekdayIndex, today, faDigits, latinDigits, formatShort, formatLong, parse,
  };
})();
