# HANDOFF (محدّث 16 نوفمبر 2026)

المرجع الدائم المضغوط هو [AGENTS.md](file:///d:/Projects/دسلكسيا/AGENTS.md) — اقرأه أولاً وحدّثه بالاستبدال (حد أقصى 90 سطراً).

## الروابط الحية المنشورة والمختبرة
- **الواجهة الحية (Cloudflare Pages — مربوطة بـ `origin/main`):**
  1. `https://nabrah.pages.dev`
  2. `https://dyslexia-ar.pages.dev`
- **خادم التحليل الصوتي الحي (Modal Serverless — منشور ومربوط افتراضياً بالواجهة والخادم المحلي):**
  `https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run`
- **مستودع GitHub (خاص):**
  `https://github.com/anasashqar/dyslexia-arabic-reading`

## المتبقي لإغلاق تسليم 1 ديسمبر (أولويات 17–30 نوفمبر)
1. **جمع تسجيلات الأطفال الأربعة (`c1..c4`)** بموافقة الأهل المكتوبة وفق [recording_protocol.md](file:///d:/Projects/دسلكسيا/dyslexia/tests/recording_protocol.md)، ثم تشغيل:
   `python tests/ingest_children.py --audio-dir tests/children_audio`
2. **مراجعة مختص الدسلكسيا لجدول المهارات في `core/skills.py`.**
3. **دمج لعبة الفريق المتطوع قبل 26 نوفمبر** (أو اعتماد التدريب التفاعلي المدمج الحالي)، وتوقيع إقرار الملكية الفكرية، وتصوير فيديو العرض (2–3 دقائق)، وإغلاق [submission_draft.md](file:///d:/Projects/دسلكسيا/dyslexia/submission_draft.md).
