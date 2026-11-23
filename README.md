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

التفصيل المعماري الكامل في [`docs/architecture.md`](docs/architecture.md).

| المسار | الدور |
|---|---|
| `core/` | النواة التحليلية والتربوية (Python): محاذاة الصوت والفونيمات والتنقيح (`aligner.py`، `phonetics.py`، `refine.py`)، تصنيف الأخطاء والحروف (`skills.py`، `letters.py`)، التشكيل والمنهج والتدريب (`adapter.py`، `curriculum.py`، `practice.py`)، التتبّع والتقييم (`tracker.py`، `classifier.py`، `evaluation.py`، `summary.py`، `intake.py`)، والتخزين والمصادقة والمزامنة (`storage.py`، `auth.py`، `hf_sync.py`). |
| `server/` | خادم FastAPI (`app.py`) ونقطة دخول Hugging Face Docker Space (`hf_entry.py`). |
| `web/` | واجهة الويب بـ Preact + Vite: `src/pages/` (الدخول، المعلم، الطفل، الإدارة)، `src/components/`، `src/lib/`، `src/styles/`، `src/game/` (لعبة «جسر نبرة»)، `public/art/`، واختبارات المتصفح `e2e/`. |
| `static/` | مخرجات بناء Vite الجاهزة للنشر على Cloudflare Pages وخادم FastAPI (`/static`)، إضافةً إلى أصول اللعبة (`art/game/`) والخطوط المضمّنة (`IBM Plex Sans Arabic`، `Baloo Bhaijaan 2`). |
| `scripts/` | تجميع حزمة النشر لـ Hugging Face Space (`build_space.py` و`space_template/`)، مشغّل الاختبارات الموحّد (`run_tests.py`)، وأدوات سطر الأوامر الميدانية (`tools/`). |
| `tests/` | الاختبارات الآلية الشاملة للوحدة والخادم والتقييم الصوتي والمزامنة (`test_*.py`)، وعينات الاختبار الثابتة (`fixtures/`). |
| `docs/` | الوثائق الحية: الإطار العلمي (`framework.md`)، مفهوم المنتج (`system_concept.md`)، المعمارية (`architecture.md`)، بروتوكول التسجيل (`recording_protocol.md`)، وأرشيف المراحل التصميمية (`archive/`). |
| `submission/` | ملفات التقديم الرسمية لجائزة الابتكار ADC 2026 (`submission_draft.md`، قائمة التحقق، والعرض التقديمي). |
| `notebooks/` | دفاتر تجارب بحثية لتقييم وتكييف النماذج الصوتية على GPU (غير مطلوبة لتشغيل التطبيق). |
| الجذر | ملفات التهيئة القياسية: `requirements.txt`، `pyproject.toml`، `.env.example`، `HANDOFF.md`، و`README.md`. |

---

## التشغيل المحلي (Local Development)

### 1. الخادم الخلفي (FastAPI)

انسخ `.env.example` للاطلاع على جميع المتغيرات المدعومة، ثم شغّل من جذر المشروع `dyslexia/` (على Windows PowerShell):

```powershell
$env:PYTHONUTF8='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:OMP_NUM_THREADS='1'
.\.venv\Scripts\python.exe -m uvicorn server.app:app --host 127.0.0.1 --port 8000
```

### 2. الواجهة الأمامية (Preact + Vite)

```powershell
cd web
npm install
npm run dev       # تطوير محلي على http://localhost:5173 (يوجّه /api إلى :8000)
npm run build     # يبني الحزمة إلى ../static
```

---

## الاختبارات (Test Suite)

### تشغيل جميع اختبارات Python بأمر واحد

```powershell
.\.venv\Scripts\python.exe scripts/run_tests.py
```

أو شاملة اختبار المتصفح الحقيقي (Edge / Playwright):

```powershell
.\.venv\Scripts\python.exe scripts/run_tests.py --e2e
```

### أوامر الواجهة والمتصفح مباشرةً

```powershell
cd web
npm run build
npm run test:e2e
npm run test:live -- https://nabrah.pages.dev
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

## التقنيات والنماذج المستخدمة

- **التشغيل الحي (الذكاء الاصطناعي والصوت):** `ctc-forced-aligner` (`MMS-300M`)، `Silero VAD`، `MostafaMaroof/wav2vec2-arabic-phoneme-asr` المكيَّف في `anasashqar/nabrah-ph-kids`، `arabic-diacritizer`، `ffmpeg`، و`PyTorch` / `Transformers`.
- **المنصة والاستضافة والخطوط:** `FastAPI` / `Uvicorn` (`SQLite`)، `Preact` (`Vite`)، خطوط `IBM Plex Sans Arabic` و`Baloo Bhaijaan 2` (مع `Noto Sans Arabic`)، والاستضافة عبر `Cloudflare Pages` و`Hugging Face Spaces`.
- **النطق المرجعي (العرض التجريبي):** `edge-tts` بصوت `ar-KW-NouraNeural` (مفصول عبر `voice_map.json` للاستبدال بـ Azure AI Speech المرخّص تجارياً أو تسجيلات بشرية قبل نقل الملكية).
- **مبني داخل المشروع:** نموذج تتبع المعرفة البايزي `BKT` (`core/tracker.py`، وفق Corbett & Anderson 1994).
- **بيانات واختبارات فقط (غير مستخدمة في التشغيل الحي):** بيانات `ASMDD` (`CC0`) و`Abjad-Kids` (`MIT`) للمعايرة والتكييف، و`Whisper` و`wav2vec2` الحر لاختبارات المقارنة الأولية فقط.
