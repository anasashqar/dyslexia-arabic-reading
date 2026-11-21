# نبرة (Nabrah) — منصة دعم القراءة العربية الجهرية

> أداة تعليمية مساعِدة لرصد مواضع التعثّر في القراءة العربية الجهرية وتوليد تدريب قرائي موجَّه بإشراف المعلم وقياس انتقال الأثر عبر إعادة القراءة.  
> **تنبيه علمي:** نبرة **ليست** أداة تشخيص طبي أو علاجاً سريرياً؛ جميع الترجيحات الصوتية تخضع لمراجعة المعلم واعتماده قبل بناء التدريب أو تحديث تتبّع المهارات.

---

## الحلقة الأساسية (Closed-Loop Architecture)

```text
قراءة الطفل الجهرية (نص أو حروف)
   ↓
تحليل صوتي ثلاثي المراحل (Silero VAD + CTC Forced Alignment + Arabic Phoneme ASR / GOP)
   ↓
مراجعة المعلم بنقرة (تأكيد «خطأ» أو «سليم» مع تنبيه الفروق اللهجية + حفظ وسم التدريب)
   ↓
تحديث إتقان المهارات (BKT) وتوليد تدريب قرائي شخصي من كلمات الطفل المؤكَّدة فقط
   ↓
إعادة القراءة وقياس تحسّن الكلمات المدرَّبة وانتقال الأثر لكلمات غير مرئية
```

---

## بنية المستودع (Repository Structure)

| المسار | الدور |
|---|---|
| `core/` | النواة التحليلية والتربوية (Python): محاذاة الصوت وكشف الوقفات (`aligner.py`)، تحليل الفونيمات والـ G2P/GOP (`phonetics.py`)، تنقيح النمط الثابت للمتحدث (`refine.py`)، تصنيف الأخطاء والرموز الثمانية (`skills.py`)، شبكة الحروف (`letters.py`)، التشكيل والتكييف النصي (`adapter.py`)، مولّد التدريب وكلمات الانتقال (`practice.py`)، المنهج والفهم القرائي (`curriculum.py`)، تتبّع الإتقان البايزي BKT (`tracker.py`)، المصنّف المدمج (`classifier.py`)، التقييم الدقيق (`evaluation.py`)، التلخيص والأولوية (`summary.py`، `intake.py`)، التخزين المعزول بـ SQLite (`storage.py`)، المصادقة (`auth.py`)، والمزامنة السحابية (`hf_sync.py`). |
| `server/` | خادم FastAPI (`app.py`) ونقطة دخول Hugging Face Docker Space (`hf_entry.py`). |
| `web/` | واجهة الويب المبنية بـ Preact + Vite (`src/` للمعلم والطفل والإدارة، `src/game/` للعبة التدريب المدمجة، `public/art/` للأصول الثابتة المنسوخة عند البناء، واختبارات المتصفح `ui_flow.mjs` / `live_check.mjs`). |
| `static/` | مخرجات بناء Vite الجاهزة للنشر على Cloudflare Pages وخادم FastAPI (`/static`)، إضافةً إلى أصول اللعبة والخطوط المضمّنة (`IBM Plex Sans Arabic`، `Baloo Bhaijaan 2`) وعينات العرض التجريبي (`demo/`). |
| `scripts/` | أداة تجميع حزمة النشر لـ Hugging Face Space (`build_space.py`) وقالب الحاوية (`space_template/Dockerfile`، `bake_models.py`). |
| `tests/` | الاختبارات الآلية الشاملة للوحدة والخادم والتقييم الصوتي، وبروتوكول التسجيل (`recording_protocol.md`) وعينات اختبار البالغ التجريبية (`reading_01..03.wav`). |
| `docs/` | الإطار العلمي (`framework.md`)، مفهوم المنتج (`system_concept.md`)، ومواد التصميم المرجعية (`phase0/`). |
| `colab/` و`notebooks/` | دفاتر تجارب بحثية لتقييم وتكييف النماذج الصوتية على GPU (غير مطلوبة لتشغيل التطبيق). |

---

## التشغيل المحلي (Local Development)

### 1. الخادم الخلفي (FastAPI)

من جذر المشروع `dyslexia/` (على Windows PowerShell):

```powershell
$env:PYTHONUTF8='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:OMP_NUM_THREADS='1'
.\.venv\Scripts\python.exe -m uvicorn server.app:app --host 127.0.0.1 --port 8000
```

- متغيرات بيئة اختيارية:
  - `ENABLE_LOCAL_ALIGNER=1`: تفعيل التحليل الصوتي محلياً (يحمّل نماذج PyTorch/Transformers).
  - `DYSLEXIA_DATA_DIR`: مسار حفظ قواعد بيانات SQLite والتسجيلات (`real/` و`demo/`).
  - `NABRAH_DEV_AUTH=1`: تفعيل الدخول التجريبي المحلي للاختبارات فقط.
  - `NABRAH_GOOGLE_CLIENT_ID`، `NABRAH_ADMIN_EMAILS`، `NABRAH_SECRET`: إعدادات المصادقة في الإنتاج.

### 2. الواجهة الأمامية (Preact + Vite)

```powershell
cd web
npm install
npm run dev      # تطوير محلي على http://localhost:5173 (يوجّه /api إلى :8000)
npm run build    # يبني الحزمة إلى ../static
```

---

## الاختبارات (Test Suite)

### اختبارات Python (النواة والخادم والتقييم والمزامنة)

```powershell
$env:PYTHONUTF8='1'; $env:OPENBLAS_NUM_THREADS='1'; $env:OMP_NUM_THREADS='1'
.\.venv\Scripts\python.exe tests/test_core_local.py
.\.venv\Scripts\python.exe tests/test_phonetics.py
.\.venv\Scripts\python.exe tests/test_refine.py
.\.venv\Scripts\python.exe tests/test_evaluation.py
.\.venv\Scripts\python.exe tests/test_hf_sync.py
.\.venv\Scripts\python.exe tests/test_server_e2e.py
```

### التحقق من بناء الواجهة ومسار المتصفح

```powershell
cd web
npx vite build --outDir $env:TEMP\nabrah-build-check
node ui_flow.mjs
```

---

## مسار النشر (Deployment Pipeline)

1. **الواجهة الأمامية (Cloudflare Pages):** تُبنى من `web/` إلى `static/` وتُنشر تلقائياً من فرع `main` على `https://nabrah.pages.dev` (مع توجيه SPA عبر `static/_redirects`).
2. **خادم التحليل والتخزين (Hugging Face Docker Space — `anasashqar/nabrah-api`):**
   - تجميع حزمتي `build/space` (العامة: `Dockerfile` + `bake_models.py`) و`build/code` (للمستودع الخاص `anasashqar/nabrah-code`):
     ```powershell
     .\.venv\Scripts\python.exe scripts/build_space.py
     ```
   - يعمل الخادم عبر `python -m server.hf_entry`: يستعيد البيانات عند التشغيل من الداتاسِت الخاص `anasashqar/nabrah-data`، يحمّل النماذج الصوتية مرة واحدة قبل فتح المنفذ `7860`، ويجدول نسخاً احتياطياً آلياً بعد كل عملية حفظ عبر `core/hf_sync.py`.
   - أسرار الـ Space المطلوبة: `HF_TOKEN`، `NABRAH_SECRET` (وإعدادات Google Sign-In عند التفعيل).

---

## الإفصاح عن النماذج والمكتبات الخارجية

- **الصوت والمحاذاة:** `ctc-forced-aligner` (MMS-300M)، `Silero VAD`، `MostafaMaroof/wav2vec2-arabic-phoneme-asr`، و`ffmpeg`.
- **اللغة العربية والتتبّع:** `arabic-diacritizer`، `CAMeL Tools` / `ARETA` (المرجع اللغوي)، ونموذج تتبّع المعرفة البايزي `BKT` (Corbett & Anderson, 1994).
- **الواجهة والنطق المرجعي:** `FastAPI` / `Uvicorn`، `Preact` / `Vite`، خطوط `IBM Plex Sans Arabic` و`Baloo Bhaijaan 2` المضمّنة محلياً، وحزمة نطق عربي مرجعي (`ar-KW-NouraNeural`) قابلة للاستبدال بتسجيلات بشرية دون تعديل الشيفرة.
