/* پرسش‌های پیگیری. کلیدها و مقدارها همان‌های رجیستری‌اند (بخش‌های «دوره پس از عمل» و
   «ترخیص و بستن استوما»)؛ تنها followup.note در رجیستری نیست. */
(function () {
  'use strict';

  const YES_NO = [['Yes', 'بله'], ['No', 'خیر']];
  const yesNo = (key, q, label, extra) => ({ key, q, label, type: 'one', options: YES_NO, inline: true, ...extra });
  const withComment = (key, q, label) => yesNo(key, q, label, { comment: `${key}_comment`, commentIf: 'Yes' });
  const management = (key, parent, label, options) => ({
    key, q: 'درمان؟', label, type: 'many', showIf: [parent, 'Yes'], options,
  });

  const complications = {
    id: 'complications',
    title: 'عوارض',
    fields: [
      yesNo('post_op_period.abscess', 'آبسه؟', 'آبسه'),
      management('post_op_period.abscess_management', 'post_op_period.abscess', 'درمان آبسه',
        [['AB', 'آنتی‌بیوتیک'], ['Percutaneous drain', 'درن از راه پوست'], ['Transrectal drain', 'درن ترانس‌رکتال'], ['Operation', 'جراحی']]),
      yesNo('post_op_period.wound_infection', 'عفونت زخم؟', 'عفونت زخم'),
      management('post_op_period.wound_infection_management', 'post_op_period.wound_infection', 'درمان عفونت زخم',
        [['AB', 'آنتی‌بیوتیک'], ['Open drainage', 'باز کردن و تخلیه‌ی زخم']]),
      yesNo('post_op_period.leak_peritonitis', 'نشت آناستوموز یا پریتونیت؟', 'نشت / پریتونیت'),
      management('post_op_period.leak_management', 'post_op_period.leak_peritonitis', 'درمان نشت',
        [['Conservation', 'درمان نگه‌دارنده'], ['Operation', 'جراحی']]),
      withComment('post_op_period.cardiac_complication', 'عارضه‌ی قلبی؟', 'عارضه‌ی قلبی'),
      withComment('post_op_period.pulmonary_complication', 'عارضه‌ی ریوی؟', 'عارضه‌ی ریوی'),
      withComment('post_op_period.other_complication', 'عارضه‌ی دیگر؟', 'عارضه‌ی دیگر'),
      withComment('post_op_period.reoperation', 'عمل مجدد؟', 'عمل مجدد'),
    ],
  };

  const labs = {
    id: 'labs',
    title: 'آزمایش‌ها',
    fields: [{ key: 'post_op_period.post_op_lab_data_notes_file_names', q: 'نتایج آزمایش‌ها', label: 'آزمایش‌ها', type: 'long' }],
  };

  window.FOLLOWUP_SCHEMA = {
    // یک بار: دوره‌ی بستری پس از عمل تا ترخیص
    discharge: [
      {
        id: 'days',
        title: 'روزهای پس از عمل',
        fields: [
          yesNo('post_op_period.nausea_vomiting', 'تهوع و استفراغ؟', 'تهوع و استفراغ'),
          { key: 'post_op_period.day_of_po_pod', q: 'شروع تغذیه‌ی دهانی', label: 'شروع تغذیه‌ی دهانی', type: 'number', unit: 'روز پس از عمل' },
          { key: 'post_op_period.day_of_discharge_pod', q: 'ترخیص', label: 'ترخیص', type: 'number', unit: 'روز پس از عمل' },
        ],
      },
      complications,
      labs,
      {
        id: 'note',
        title: 'خلاصه‌ی ترخیص',
        fields: [{ key: 'discharge_note.discharge_note', q: 'خلاصه‌ی ترخیص', label: 'خلاصه‌ی ترخیص', type: 'long' }],
      },
    ],
    // هر مراجعه‌ی پیگیری
    visit: [
      complications,
      {
        id: 'stoma',
        title: 'بستن استومی',
        stoma: true,
        fields: [
          { key: 'stoma_closure.stoma_closure_interval', q: 'فاصله تا بستن استومی', label: 'فاصله تا بستن استومی', type: 'text' },
          { ...withComment('stoma_closure.complication_of_stoma_closure', 'عارضه‌ی بستن استومی؟', 'عارضه‌ی بستن استومی') },
        ],
      },
      labs,
      {
        id: 'note',
        title: 'یادداشت مراجعه',
        fields: [{ key: 'followup.note', q: 'شکایت، معاینه و برنامه', label: 'یادداشت مراجعه', type: 'long' }],
      },
    ],
  };
})();
