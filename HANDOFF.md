# HANDOFF (محدّث 22 نوفمبر 2026)

اقرأ بالترتيب: `../AGENTS.md`، ثم هذا الملف، ثم `README.md`، ثم `docs/architecture.md`، ثم `docs/system_concept.md` (تصميم المنتج)، ثم `docs/framework.md` (الإطار العلمي).

## 1. الوضع الآن: المنصة الكاملة (v2.5) جاهزة ومنشورة ومنظَّمة الهيكلة
- **الواجهة الحية (Cloudflare Pages):** `https://nabrah.pages.dev` و`https://dyslexia-ar.pages.dev` (نشر تلقائي من فرع `main` عبر مجلد `static/` مع `_redirects`).
- **الخادم الحي (Hugging Face Docker Space):** `https://anasashqar-nabrah-api.hf.space` (كود خاص في `anasashqar/nabrah-code` وبيانات في `anasashqar/nabrah-data`).
- **تحديث الخادم:** `python scripts/build_space.py` ثم رفع `build/code` إلى `anasashqar/nabrah-code` و`build/space` إلى `anasashqar/nabrah-api` باستخدام `HF_TOKEN` من البيئة.
- **معلومة أمان:** Modal متوقف نهائياً وحُذف كوده الميت من المستودع.

## 2. ما أُنجز حديثاً (21–22 نوفمبر 2026)
- **مكتبة نصوص مدرسية متدرجة (`core/curriculum.py`):** 18 نصاً أصلياً مشكولاً يدوياً (`الصف الأول..الرابع` + بطاقتا كلمات مخترعة `EGRA Nonwords`) مع سؤالَي فهم حرفي (EGRA) لكل نص سردي/معلوماتي (`16×2`) و**36 كلمة بصرية عالية التكرار**، مع فلاتر صفوف وتصفية تلقائية حسب صف الطالب.
- **لعبة «جسر نبرة» (`web/src/game/`):** 10 ألواح عربية متخصصة مبنية على الأدبيات + تتبع بالإصبع (HVAM) + `201/201` مفردة مصوَّرة.
- **حزمة النطق المرجعي العربي (`static/art/game/voice/` + `static/art/game/data/voice_map.json`):** مقاطع MP3 موحّدة المستوى (`-16 LUFS`) بصوت `ar-KW-NouraNeural` (مفصَح عنها بالكامل في `LICENSES.md` و`/api/disclosure` وقابلة للاستبدال الفوري بتسجيلات معلم كويتي دون تعديل الكود).
- **تكييف نموذج أصوات الأطفال والمعايرة (`core/phonetics.py`، `core/refine.py`، `core/evaluation.py`، `web/src/pages/admin/admin2.jsx`):** دمج النموذج المكيَّف `anasashqar/nabrah-ph-kids` مع استثناء لام التعريف وهمزة الوصل، وتوحيد لوحة الإعدادات لمعايرة عتبة جودة الحروف (`gop`) من تأكيدات المعلم، وتوثيق التقييم الكامل في `docs/evaluation_speech.md`.
- **إعادة تنظيم هيكلة المستودع (22 نوفمبر 2026):**
  - تقسيم `web/src/` إلى `pages/{auth,teacher,child,admin}` و`components/` و`lib/` و`styles/` و`game/`، ونقل اختبارات المتصفح إلى `web/e2e/`.
  - فصل `docs/` إلى وثائق حية (`framework.md`، `system_concept.md`، `architecture.md`، `recording_protocol.md`، `evaluation_speech.md`) وأرشيف تاريخي (`docs/archive/`)، وإخراج صور الإلهام المرجعية من تتبّع Git.
  - إنشاء مجلد `submission/` لمسودة التقديم والعرض التقديمي وملفات المسابقة.
  - فصل عينات الاختبار في `tests/fixtures/`، ونقل الأدوات الميدانية إلى `scripts/tools/`، ودمج `colab/` داخل `notebooks/`، وإضافة مشغّل الاختبارات الموحّد `scripts/run_tests.py`.
  - إضافة ملفات الجذر القياسية (`requirements.txt`، `pyproject.toml`، `.env.example`)، وحذف `static/demo/` المكرر، ونقل مرجع `areta/` غير المستخدم خارج المستودع إلى `../_external_archive/areta`.

## 3. الاختبارات المتحقَّقة
- مشغّل موحّد: `.\.venv\Scripts\python.exe scripts/run_tests.py --e2e`
- يغطي: `tests/test_core_local.py`، `tests/test_phonetics.py`، `tests/test_refine.py`، `tests/test_evaluation.py`، `tests/test_hf_sync.py`، `tests/test_server_e2e.py`، و`web/e2e/ui_flow.mjs` (اختبار متصفح Edge حقيقي).

## 4. ما يزال مطلوباً قبل 1 ديسمبر 2026
1. استكمال ملفات التقديم والعرض التقديمي داخل `submission/`.
2. استكمال تسجيلات الأطفال الحقيقيين وفق `docs/recording_protocol.md` بموافقة ولي الأمر (ما زالت الأرقام الميدانية معلّقة حتى وصولها).
3. مراجعة مختص نطق/تربية خاصة لقواعد التصنيف و`docs/framework.md`.
4. تفعيل معرّف Google OAuth للحسابات الحقيقية وتحديث `submission/submission_draft.md` قبل التقديم النهائي.
