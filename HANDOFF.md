# HANDOFF (محدّث 16 نوفمبر 2026)

المرجع الدائم المضغوط هو [AGENTS.md](file:///d:/Projects/دسلكسيا/AGENTS.md) — اقرأه أولاً وحدّثه بالاستبدال (حد أقصى 90 سطراً).

## الحالة الراهنة (`d:\Projects\دسلكسيا\dyslexia`)
- **مبني ومختبر محلياً (اجتاز `test_core_local.py` و`test_server_e2e.py` و`ingest_children.py`):**
  1. **حفظ البيانات الدائم (`core/storage.py` + `server/app.py`):** حفظ تلقائي لحالات `BKT` (`data/student_states.json`) وقرارات المعلم (`data/teacher_labels.json` + `GET /api/labels`).
  2. **تصحيح التشكيل والفلتر الصرفي (`core/adapter.py`):** منع اجتماع السكون والشدة (`_sanitize_marks`) + قاموس `WORD_DIACRITIC_OVERRIDES` لتصحيح أخطاء `arabic-diacritizer` في نصوص البروتوكول (`مُسْرِعَةً`، `وَقَلَمًا`، `أَزْرَقَ`، `الْمَدْرَسِيِّ`، `كُوبًا`).
  3. **أداة استيراد وتقييم تسجيلات الأطفال دفعة واحدة (`tests/ingest_children.py`):** تحوّل ملفات `c1..c4` عبر `ffmpeg` إلى `16kHz mono WAV`، وتربطها بنصوص [recording_protocol.md](file:///d:/Projects/دسلكسيا/dyslexia/tests/recording_protocol.md)، وتشغّل التقييم (`LOCO` + `B1/B2`) وتخرج جدول Markdown جاهزاً لملف التقديم.
  4. **الواجهة (`static/`):** 4 مراحل متجاوبة للهاتف والحاسوب (`القراءة` ← `المراجعة` ← `التدريب` ← `الإعادة`).

## المتبقي بالترتيب (أولويات 17–30 نوفمبر)
1. **جمع تسجيلات الأطفال الأربعة (`c1..c4`)** بموافقة الأهل المكتوبة وفق [recording_protocol.md](file:///d:/Projects/دسلكسيا/dyslexia/tests/recording_protocol.md)، ثم تشغيل `tests/ingest_children.py`.
2. **تثبيت `modal` ونشر `server/modal_aligner.py`** وربط `MODAL_ANALYZE_URL` لتفعيل الميكروفون الحي، ونشر تطبيق الويب على رابط عام للجنة التحكيم.
3. **مراجعة مختص لـ `core/skills.py`، ودمج لعبة الفريق المتطوع قبل 26 نوفمبر، وتصوير فيديو العرض (2–3 دقائق)، وإغلاق [submission_draft.md](file:///d:/Projects/دسلكسيا/dyslexia/submission_draft.md) قبل 1 ديسمبر.**
