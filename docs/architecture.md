# معمارية مستودع «نبرة» (Architecture & Repository Guide)

توثّق هذه الصفحة البنية التنظيمية المعتمدة لمستودع «نبرة» (الإصدار `v2.5`) والحدود الفاصلة بين طبقات المنصة.

---

## 1. خريطة المستودع

```text
dyslexia/
├── core/                         # النواة التحليلية والتربوية (Python)
│   ├── aligner.py                # محاذاة الصوت الزمنية + Silero VAD + دمج الفونيمات
│   ├── phonetics.py              # تحويل النص المشكول إلى أصوات (G2P) وحكم GOP واللهجة
│   ├── refine.py                 # تنقيح النمط الثابت للمتحدث والعتبات
│   ├── skills.py                 # تصنيف الأخطاء والرموز الثمانية ومنهج المهارات
│   ├── letters.py                # شبكة الحروف (20 حرفاً) وتقييم الاختبار الذاتي
│   ├── adapter.py                # التشكيل والتكييف النصي ومنع تعارض الحركات
│   ├── curriculum.py             # مكتبة النصوص المتدرجة وأسئلة الفهم والكلمات البصرية
│   ├── practice.py               # مولّد التدريب الشخصي وكلمات انتقال الأثر
│   ├── tracker.py                # نموذج تتبّع الإتقان البايزي (BKT)
│   ├── classifier.py             # المصنّف المدمج واستخراج الخصائص
│   ├── evaluation.py             # حساب الدقة والاستدعاء وLOCO وWhat-If
│   ├── summary.py                # تلخيص حالة الطالب والقرارات
│   ├── intake.py                 # بيانات القبول والأولوية واللهجة
│   ├── storage.py                # طبقة التخزين المعزول بـ SQLite (real / demo)
│   ├── auth.py                   # المصادقة (Google OAuth + رموز الأدوار الموقّعة)
│   └── hf_sync.py                # الاستعادة والنسخ الاحتياطي المجدول مع HF Dataset
│
├── server/                       # طبقة API ونقطة التشغيل السحابي
│   ├── app.py                    # تطبيق FastAPI الكامل (نقاط النهاية + خدمة /static)
│   └── hf_entry.py               # نقطة دخول Hugging Face Docker Space
│
├── web/                          # مصدر الواجهة الأمامية (Preact + Vite)
│   ├── index.html
│   ├── package.json              # أوامر dev / build / test:e2e / test:live
│   ├── vite.config.js            # يبني مباشرةً إلى ../static
│   ├── public/art/               # الأصول الثابتة لصفحات المعلم والدخول
│   ├── e2e/                      # اختبارات المتصفح الحقيقي (Edge / Playwright)
│   │   ├── ui_flow.mjs           # اختبار شامل للمسارات الثلاثة محلياً
│   │   ├── live_check.mjs        # فحص حي للنسخة المنشورة
│   │   └── live_debug.mjs        # أداة تشخيص لنسخة منشورة
│   └── src/
│       ├── main.jsx              # نقطة الدخول، التوجيه، وهيكلا المعلم والإدارة
│       ├── styles/styles.css     # الأنماط العامة للواجهة
│       ├── lib/                  # البنية التحتية للعميل (api، player، classrooms_store)
│       ├── components/           # مكونات مشتركة (ui، charts، decisions، intake، measures، rec)
│       ├── pages/
│       │   ├── auth/             # الدخول والصفحة الترحيبية (login)
│       │   ├── teacher/          # شاشات المعلم (home، classrooms، students، profile، assess، result، report، teacher)
│       │   ├── child/            # شاشة الطفل الهادئة (child)
│       │   └── admin/            # شاشات الإدارة والتقييم (admin، admin2، accuracy)
│       └── game/                 # وحدة لعبة «جسر نبرة» المستقلة (10 ألواح عربية + تتبع + صوت)
│
├── static/                       # مخرجات البناء وأصول اللعبة (تُنشر على Cloudflare Pages)
│   ├── index.html, _redirects, manifest.webmanifest, sw.js
│   ├── assets/                   # حزمة Vite المبنية + الخطوط العربية المضمّنة
│   └── art/                      # رسوم الموقع + حزمة أصول اللعبة (art/game/)
│
├── scripts/                      # أدوات التشغيل والبناء والتقييم
│   ├── build_space.py            # تجميع حزمتي build/space وbuild/code لـ Hugging Face
│   ├── run_tests.py              # مشغّل موحّد لجميع اختبارات Python (والمتصفح اختيارياً)
│   ├── space_template/           # قالب الحاوية (Dockerfile، bake_models.py، README.md)
│   └── tools/                    # أدوات سطر أوامر ميدانية قديمة (evaluate_children، ingest_children)
│
├── tests/                        # الاختبارات الآلية وعينات الاختبار الثابتة
│   ├── fixtures/                 # demo_cases.json وتسجيلات البالغ التجريبية reading_01..03.wav
│   └── test_*.py                 # اختبارات الوحدة والصوت والتقييم والمزامنة وE2E
│
├── docs/                         # الوثائق العلمية والتقنية الحية
│   ├── framework.md              # الإطار العلمي والمهارات والمصادر والحدود
│   ├── system_concept.md         # مفهوم المنتج وتدفق العمل
│   ├── architecture.md           # هذه الوثيقة
│   ├── recording_protocol.md     # بروتوكول التسجيل الميداني وموافقة ولي الأمر
│   ├── evaluation_speech.md      # تقارير تقييم النماذج الصوتية
│   └── archive/                  # وثائق المراحل التصميمية المكتملة (phase0، redesign_brief، next_session_prompt)
│
├── submission/                   # ملفات التقديم للمسابقة (ADC 2026) والعرض التقديمي
│   ├── README.md                 # قائمة التحقق للتسليم
│   └── submission_draft.md       # مسودة التقديم الرسمية
│
├── notebooks/                    # دفاتر وتجارب تكييف نماذج الكلام (بحثية — غير مطلوبة للتشغيل)
├── requirements.txt              # اعتماديات Python المتطابقة مع الحاوية الإنتاجية
├── pyproject.toml                # تعريف المشروع وإعدادات أدوات الجودة
├── .env.example                  # نموذج متغيرات البيئة الموثّق بلا أسرار
├── HANDOFF.md                    # ملخص الحالة الحية ونقطة التسليم بين الجلسات
└── README.md                     # الدليل السريع للتشغيل والاختبار والنشر
```

---

## 2. حدود الطبقات وقواعد التبعية

1. **النواة (`core/`) مستقلة عن HTTP:** لا تستورد أي وحدة في `core/` شيئاً من `server/` أو `FastAPI`.
2. **عزل المساحات (`real` مقابل `demo`):** لكل مساحة قاعدة بيانات SQLite ومجلد صوتيات مستقل داخل `DYSLEXIA_DATA_DIR` لمنع أي تداخل بين التجارب والبيانات الحقيقية.
3. **اتجاه تبعيات الواجهة (`web/src/`):**
   - `main.jsx` ← يجمع `pages/` و`components/` و`lib/`.
   - `pages/` ← تستورد من `components/` و`lib/` و`game/`، ولا تستورد من `main.jsx`.
   - `components/` ← تستورد من `lib/` فقط.
   - `lib/` ← طبقة سفلى بلا اعتماد على أي مكونات واجهة.
4. **مسار النشر المزدوج:**
   - **الواجهة:** `web/` يُبنى عبر Vite إلى `static/` ويُنشر تلقائياً عبر Cloudflare Pages.
   - **الخادم:** `scripts/build_space.py` ينسخ `core/` و`server/` و`static/` و`tests/fixtures/` إلى `build/code`، ويجهّز `build/space` لـ Hugging Face Docker Space.

---

## 3. تحسينات معمارية مؤجَّلة لما بعد التسليم (لتجنب المخاطرة قبل 1 ديسمبر)

- تفكيك `server/app.py` (58 نقطة نهاية) إلى وحدات `APIRouter` حسب المجال (`server/routes/{auth,reading,practice,students,letters,admin}.py`) مع حقن حالة النموذج عبر `server/state.py`.
