/* پرسش‌های گزارش عمل. کلیدها و مقدارها همان‌های رجیستری‌اند (برای همخوانی داده)،
   و برچسب‌ها فارسی. بدنه باید JSON خالص بماند. */
window.REPORT_SCHEMA = [
  {"id": "team", "title": "مشخصات عمل", "fields": [
    {"key": "demographics_information.physician", "q": "جراح", "type": "text"},
    {"key": "demographics_information.residents", "q": "دستیاران", "type": "text"},
    {"key": "operation_data_operation.condition", "q": "عمل الکتیو بود یا اورژانس؟", "type": "one", "options": [["Elective", "الکتیو"], ["Emergency", "اورژانس"]]},
    {"key": "operation_data_operation.intent", "q": "هدف عمل؟", "type": "one", "options": [["Curative", "درمانی"], ["Palliative", "تسکینی"]]},
    {"key": "operation_data_operation.type", "q": "روش جراحی؟", "type": "one", "options": [["Open", "باز"], ["Laparoscopy", "لاپاروسکوپی"], ["Convert to Open", "تبدیل به باز"]]},
    {"key": "intestinal_preparation.type_of_preparation", "q": "آمادگی روده؟", "type": "one", "comment": "intestinal_preparation.intestinal_preparation_comment", "options": [["No preparation", "بدون آمادگی"], ["PEG", "PEG"], ["Sodium Phosphate", "سدیم فسفات"], ["Castor Oil", "روغن کرچک"], ["Liquid", "مایعات"], ["Other", "سایر"]]},
    {"key": "blood_loss_transfusion.reservation_of_packed_cell", "q": "پک‌سل رزرو شده بود؟", "type": "one", "options": [["Yes", "بله"], ["No", "خیر"]]}
  ]},
  {"id": "findings", "title": "یافته‌ها", "fields": [
    {"key": "operational_tumor_location.colon_tumor_location", "q": "تومور کجا بود؟", "type": "many", "options": [["Ileum", "ایلئوم"], ["Appendix", "آپاندیس"], ["Cecum", "سکوم"], ["Ascending C.", "کولون صعودی"], ["Hepatic F.", "خم کبدی"], ["Transverse C.", "کولون عرضی"], ["Splenic F.", "خم طحالی"], ["Descending C.", "کولون نزولی"], ["Sigmoid C.", "سیگموئید"], ["Rectosigmoid J.", "رکتوسیگموئید"], ["Rectal Tumor Location", "رکتوم"]]},
    {"key": "operational_tumor_location.rectal_tumor_distance_anal_canal", "q": "فاصله‌ی تومور رکتوم از کانال آنال؟", "type": "one", "rectal": true, "options": [["<6 cm", "کمتر از ۶ سانتی‌متر"], [">6,<12 cm", "۶ تا ۱۲ سانتی‌متر"], [">12 cm", "بیش از ۱۲ سانتی‌متر"], ["Anal canal", "داخل کانال آنال"], ["No lesion seen gross", "ضایعه‌ای دیده نشد"]]},
    {"key": "tumor_situation_rectum.tumor_situation", "q": "وضعیت تومور در جدار رکتوم؟", "type": "one", "rectal": true, "options": [["Anterior", "قدامی"], ["Posterior", "خلفی"], ["Rt. Lateral", "لترال راست"], ["Lt. Lateral", "لترال چپ"], ["Semi Circumferential", "نیمه‌حلقوی"], ["Circumferential", "حلقوی"], ["Not palpable", "لمس نشد"]]},
    {"key": "metastasis_location.metastasis_location", "q": "متاستاز دیده شد؟ کجا؟", "type": "many", "exclusive": "No metastasis", "options": [["No metastasis", "متاستاز نداشت"], ["Liver", "کبد"], ["Peritoneum", "پریتوئن"], ["Omentum", "امنتوم"], ["Ascites", "آسیت"], ["Lung", "ریه"], ["Other", "سایر"]]},
    {"key": "adhesion_to_other_organs.adhesion", "q": "چسبندگی به اعضای دیگر؟", "type": "many", "exclusive": "No adhesion", "options": [["No adhesion", "چسبندگی نداشت"], ["Small intestine", "روده‌ی باریک"], ["Peritoneum", "پریتوئن"], ["Omentum", "امنتوم"], ["Abdominal wall", "جدار شکم"], ["Other", "سایر"]]}
  ]},
  {"id": "resection", "title": "رزکشن و عروق", "fields": [
    {"key": "type_of_operation_incision.type_of_operation", "q": "چه عملی انجام شد؟", "type": "many", "options": [["R. hemicolectomy", "همی‌کولکتومی راست"], ["Extended R.H.C", "همی‌کولکتومی راست وسیع"], ["L. hemicolectomy", "همی‌کولکتومی چپ"], ["Sigmoidectomy", "سیگموئیدکتومی"], ["Segmental resection", "رزکشن سگمنتال"], ["Anterior resection", "رزکشن قدامی (AR)"], ["Low A.R.", "رزکشن قدامی تحتانی (LAR)"], ["Very L.A.R", "رزکشن قدامی بسیار تحتانی (VLAR)"], ["A.P.R", "رزکشن ابدومینوپرینئال (APR)"], ["Total colectomy", "کولکتومی توتال"], ["T.C. + Total proctectomy", "کولکتومی توتال + پروکتکتومی کامل"], ["T.C. + Partial proctectomy", "کولکتومی توتال + پروکتکتومی ناکامل"]]},
    {"key": "arterial_ligation.arterial_ligation", "q": "کدام شریان‌ها بسته شد؟", "type": "many", "options": [["Ileocolic A.", "ایلئوکولیک"], ["Right Colic A.", "کولیک راست"], ["Middle Colic A.", "کولیک میانی"], ["Left Colic A.", "کولیک چپ"], ["Sigmoidal A.", "سیگموئیدال"], ["Superior Rectal A.", "رکتال فوقانی"], ["Inferior Mesenteric A.", "مزانتریک تحتانی (IMA)"]]},
    {"key": "venous_ligation.venous_ligation", "q": "کدام وریدها بسته شد؟", "type": "many", "options": [["Ileocolic v.", "ایلئوکولیک"], ["Right colic v.", "کولیک راست"], ["Middle colic v.", "کولیک میانی"], ["Left colic v.", "کولیک چپ"], ["Sigmoidal v.", "سیگموئیدال"], ["Superior rectal v.", "رکتال فوقانی"], ["Inferior mesenteric v.", "مزانتریک تحتانی (IMV)"]]},
    {"key": "margin_size.margin_size_proximal", "q": "مارجین پروگزیمال؟", "type": "one", "options": [["<5 cm", "کمتر از ۵ سانتی‌متر"], ["5-10 cm", "۵ تا ۱۰ سانتی‌متر"], [">10 cm", "بیش از ۱۰ سانتی‌متر"]]},
    {"key": "margin_size.margin_size_distal", "q": "مارجین دیستال؟", "type": "one", "options": [["1-2 cm", "۱ تا ۲ سانتی‌متر"], ["2-5 cm", "۲ تا ۵ سانتی‌متر"], [">5 cm", "بیش از ۵ سانتی‌متر"]]},
    {"key": "type_of_operation_incision.length_of_abdominal_incision", "q": "طول برش شکم؟", "type": "number", "unit": "سانتی‌متر"},
    {"key": "synchronous_operation.synchronous_operation", "q": "عمل هم‌زمان دیگری انجام شد؟", "type": "many", "comment": "synchronous_operation.synchronous_operation_comment", "options": [["Liver metastasectomy", "متاستازکتومی کبد"], ["Splenectomy", "اسپلنکتومی"], ["Omentectomy", "امنتکتومی"], ["Cholecystectomy", "کله‌سیستکتومی"], ["Hysteroophorectomy", "هیسترواوفورکتومی"], ["Other", "سایر"]]}
  ]},
  {"id": "anastomosis", "title": "آناستوموز و استومی", "fields": [
    {"key": "anastomosis.anastomosis_site", "q": "آناستوموز کجا زده شد؟", "type": "one", "options": [["No anastomosis", "بدون آناستوموز"], ["Ileo-colic", "ایلئوکولیک"], ["Colo-Colostomy", "کولوکولوستومی"], ["Colo-Proctostomy", "کولورکتال"], ["Colo-Anal", "کولوآنال"], ["Ileo-Rectal", "ایلئورکتال"], ["IPAA", "IPAA"], ["IPRA", "IPRA"], ["Trans anal (Pull through)", "ترانس‌آنال (Pull through)"]]},
    {"key": "anastomosis.type_of_anastomosis", "q": "آناستوموز با چه روشی؟", "type": "one", "comment": "anastomosis.anastomosis_comment", "options": [["Stapler", "استپلر"], ["Hand one layer", "دستی یک‌لایه"], ["Hand two layers", "دستی دولایه"], ["None", "بدون آناستوموز"]]},
    {"key": "ostomy.type_of_ostomy", "q": "استومی؟", "type": "one", "options": [["No ostomy", "بدون استومی"], ["Protective ileostomy - Loop", "ایلئوستومی محافظ، لوپ"], ["Protective ileostomy - End", "ایلئوستومی محافظ، انتهایی"], ["Protective colostomy - Loop", "کولوستومی محافظ، لوپ"], ["Protective colostomy - End", "کولوستومی محافظ، انتهایی"], ["Hartmann", "هارتمن"], ["Ghost ileostomy", "ایلئوستومی Ghost"], ["Permanent colostomy", "کولوستومی دائم"], ["Permanent ileostomy", "ایلئوستومی دائم"], ["Other", "سایر"]]}
  ]},
  {"id": "drain", "title": "درن و خون‌ریزی", "fields": [
    {"key": "drain.drain", "q": "درن گذاشته شد؟", "type": "one", "options": [["Yes", "بله"], ["No drain", "خیر"]]},
    {"key": "drain.drain_location", "q": "درن کجاست؟", "type": "many", "showIf": ["drain.drain", "Yes"], "options": [["Pelvic closed", "لگن، بسته"], ["Pelvic opened", "لگن، باز"], ["Presacral closed", "پره‌ساکرال، بسته"], ["Presacral opened", "پره‌ساکرال، باز"], ["abdominal", "شکمی"], ["trans-anal", "ترانس‌آنال"]]},
    {"key": "drain.transabdominal", "q": "خروج از راه جدار شکم (ترانس‌ابدومینال)؟", "type": "one", "comment": "drain.transabdominal_comment", "options": [["Yes", "بله"], ["No", "خیر"]]},
    {"key": "drain.transrectal", "q": "خروج از راه رکتوم (ترانس‌رکتال)؟", "type": "one", "comment": "drain.transrectal_comment", "options": [["Yes", "بله"], ["No", "خیر"]]},
    {"key": "blood_loss_transfusion.estimated_blood_loss_cc", "q": "خون‌ریزی تخمینی؟", "type": "number", "unit": "سی‌سی"},
    {"key": "blood_loss_transfusion.transfusion", "q": "خون تزریق شد؟", "type": "one", "comment": "blood_loss_transfusion.blood_loss_comment", "options": [["Yes", "بله"], ["No", "خیر"]]}
  ]},
  {"id": "notes", "title": "نکات ویژه", "fields": [
    {"key": "special_comments.special_comments", "q": "نکته یا رویداد ویژه‌ی حین عمل", "type": "long"}
  ]}
];
