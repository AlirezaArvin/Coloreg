/* سازگاری با محل انتشار. روی سرور معمولی، میکروفون و دانلود خود مرورگر به کار می‌رود.
   در پیوند آزمایشی Claude این دو بسته‌اند و فقط اگر سکو اجازه دهد فعال می‌شوند. */
(function () {
  'use strict';

  const hosted = typeof window.claude?.use === 'function';
  let dictation = null;
  let downloads = null;
  let notice = null;

  /* ---------- تأیید (به‌جای window.confirm که در پیوند آزمایشی کار نمی‌کند) ---------- */

  function confirm(message, yes = 'بله') {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'confirm';
      const text = document.createElement('p');
      text.textContent = message;
      const bar = document.createElement('div');
      for (const [label, value, primary] of [[yes, 'yes', true], ['انصراف', '', false]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        if (primary) button.className = 'primary';
        button.addEventListener('click', () => dialog.close(value));
        bar.append(button);
      }
      dialog.append(text, bar);
      dialog.addEventListener('close', () => { dialog.remove(); resolve(dialog.returnValue === 'yes'); });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  /* ---------- گفتار به متن ---------- */

  const DICTATION_ERRORS = { not_granted: 'not-allowed', unavailable: 'service-not-allowed', upstream_error: 'network' };

  // تبدیل گفتار سکو با همان ظاهر SpeechRecognition مرورگر
  class Dictated {
    start() {
      const api = dictation;
      let text = '';
      let began = false;
      this.done = false;
      const emit = (value) => { if (value.trim()) this.onresult?.({ results: [[{ transcript: value.trim() }]] }); };
      const end = (reason) => {
        if (this.done) return;
        this.detach();
        const error = reason && !['stopped', 'viewer_stopped', 'hidden', 'time_limit'].includes(reason);
        if (error) this.onerror?.({ error: DICTATION_ERRORS[reason] || reason });
        this.onend?.();
      };
      this.off = [
        api.onPartial((e) => emit(`${text} ${e.text}`)),
        api.onFinal((e) => { text += e.text; emit(text); }),
        api.onState(({ state, reason }) => {
          if (state === 'starting' || state === 'listening') began = true;
          else if (state === 'idle' && began) end(reason);
        }),
      ];
      api.start({ language: 'fa' }).catch((e) => end(e?.code || 'upstream_error'));
    }

    detach() {
      this.done = true;
      this.off.forEach((off) => off());
    }

    stop() {
      dictation.stop().catch(() => {});
    }

    abort() {
      this.detach();
      dictation.stop().catch(() => {});
    }
  }

  const recognition = () => {
    if (!hosted) return window.SpeechRecognition || window.webkitSpeechRecognition || null;
    return dictation ? Dictated : null;
  };

  /* ---------- ذخیره‌ی فایل ---------- */

  async function save(blob, filename) {
    if (hosted) {
      if (!downloads) throw new Error('unavailable');
      await downloads.save({ filename, data: blob });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /* ---------- یادداشت نسخه‌ی آزمایشی ---------- */

  function update() {
    document.body.classList.toggle('no-voice', !recognition());
    document.body.classList.toggle('no-save', !downloads);
    const off = [!dictation && 'ضبط صدا', !downloads && 'دریافت فایل PDF و Word'].filter(Boolean);
    notice.textContent = [
      'نسخه‌ی آزمایشی: فقط بیمار ساختگی وارد کنید. آنچه می‌نویسید فقط در مرورگر خودتان می‌ماند.',
      off.length && `در این پیوند ${off.join(' و ')} فعال نیست.`,
    ].filter(Boolean).join(' ');
  }

  if (hosted) {
    notice = document.createElement('p');
    notice.className = 'trial-note';
    document.body.prepend(notice);
    update();
    window.claude.use('dictation').then((api) => { dictation = api; update(); }, () => {});
    window.claude.use('downloads').then((api) => { downloads = api; update(); }, () => {});
  }

  window.Platform = { hosted, confirm, recognition, save };
})();
