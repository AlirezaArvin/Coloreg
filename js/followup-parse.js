/* تبدیل گفته‌ی پزشک به پاسخ‌های پیگیری، با همان موتور گزارش عمل */
(function () {
  'use strict';

  const SCHEMA = window.FOLLOWUP_SCHEMA;
  const P = 'post_op_period.';
  const STOMA = 'stoma_closure.';

  const K = {
    nausea: `${P}nausea_vomiting`, oral: `${P}day_of_po_pod`, leave: `${P}day_of_discharge_pod`,
    abscess: `${P}abscess`, abscessCare: `${P}abscess_management`,
    wound: `${P}wound_infection`, woundCare: `${P}wound_infection_management`,
    leak: `${P}leak_peritonitis`, leakCare: `${P}leak_management`,
    cardiac: `${P}cardiac_complication`, pulmonary: `${P}pulmonary_complication`,
    other: `${P}other_complication`, reoperation: `${P}reoperation`,
    labs: `${P}post_op_lab_data_notes_file_names`,
    interval: `${STOMA}stoma_closure_interval`, closure: `${STOMA}complication_of_stoma_closure`,
    summary: 'discharge_note.discharge_note', visitNote: 'followup.note',
  };

  const TRIGGERS = [
    ['تغذیه دهانی|شروع تغذیه|تغذیه|پی او', [K.oral]],
    ['ترخیص|مرخص', [K.leave]],
    ['توضیح قلبی|توضیح عارضه قلبی', [`${K.cardiac}_comment`]],
    ['توضیح ریوی|توضیح عارضه ریوی', [`${K.pulmonary}_comment`]],
    ['توضیح عارضه دیگر|توضیح سایر عوارض', [`${K.other}_comment`]],
    ['توضیح عمل مجدد', [`${K.reoperation}_comment`]],
    ['توضیح عارضه بستن استومی', [`${K.closure}_comment`]],
    ['فاصله تا بستن استومی|فاصله بستن استومی|بستن استومی|بسته شدن استومی', [K.interval]],
    ['آزمایش|آزمایشها|آزمایش‌ها|نتایج آزمایش', [K.labs]],
  ];

  const complication = (field, phrases) => [field, 'Yes', '', phrases];
  const OPTIONS = [
    complication(K.nausea, 'تهوع و استفراغ|تهوع|استفراغ'),
    complication(K.abscess, 'آبسه|آبسه داشت'),
    complication(K.wound, 'عفونت زخم|عفونت محل عمل|عفونت محل برش'),
    complication(K.leak, 'لیک|لیکیج|نشت|نشت آناستوموز|پریتونیت'),
    complication(K.cardiac, 'عارضه قلبی|عوارض قلبی|مشکل قلبی'),
    complication(K.pulmonary, 'عارضه ریوی|عوارض ریوی|مشکل ریوی'),
    complication(K.other, 'عارضه دیگر|عوارض دیگر|سایر عوارض'),
    complication(K.reoperation, 'عمل مجدد|جراحی مجدد|دوباره عمل|باز جراحی|ری اپریشن'),
    complication(K.closure, 'عارضه بستن استومی|عارضه بسته شدن استومی'),
    [K.abscessCare, 'AB', 'آنتی بیوتیک|آنتی‌بیوتیک', ''],
    [K.abscessCare, 'Percutaneous drain', 'پرکوتانه|درن پرکوتانه|درن از راه پوست|از راه پوست', ''],
    [K.abscessCare, 'Transrectal drain', 'ترانس رکتال|از راه رکتوم', ''],
    [K.abscessCare, 'Operation', 'جراحی|عمل', ''],
    [K.woundCare, 'AB', 'آنتی بیوتیک|آنتی‌بیوتیک', ''],
    [K.woundCare, 'Open drainage', 'باز کردن|باز شد|تخلیه', ''],
    [K.leakCare, 'Conservation', 'نگهدارنده|کنسرواتیو|محافظه کارانه|درمان نگهدارنده', ''],
    [K.leakCare, 'Operation', 'جراحی|عمل', ''],
  ];

  // هر نوع صفحه یادداشت خودش را دارد؛ پس از «یادداشت» همه‌چیز عیناً نوشته می‌شود
  const parser = (kind, noteKey, noteWords) => window.createAnswerParser(
    SCHEMA[kind],
    [...TRIGGERS, [noteWords, [noteKey]]],
    OPTIONS,
    {},
    { notes: noteKey },
  );

  window.FollowParse = {
    discharge: parser('discharge', K.summary, 'خلاصه ترخیص|یادداشت ترخیص|یادداشت|نکته'),
    visit: parser('visit', K.visitNote, 'یادداشت مراجعه|یادداشت|نکته'),
    keys: K,
  };
})();
