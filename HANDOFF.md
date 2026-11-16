# HANDOFF (محدّث 16 نوفمبر 2026)

المرجع الدائم المضغوط هو [AGENTS.md](file:///d:/Projects/دسلكسيا/AGENTS.md) — اقرأه أولاً وحدّثه بالاستبدال (حد أقصى 90 سطراً).

## الحالة الراهنة (`d:\Projects\دسلكسيا\dyslexia`)
- **مستودع GitHub (خاص، مرفوع ومربوط بـ `origin/main`):**
  `https://github.com/anasashqar/dyslexia-arabic-reading`
- **Cloudflare Pages جاهز للنشر المباشر من GitHub:**
  - مجلد البناء/النشر: `static` (يضم `_redirects` و`demo/demo_cases.json` و`demo/reading_01..03.wav` ومحرك عمل كامل داخل المتصفح + ربط مباشر بـ `Modal GPU`).
- **Modal GPU (`server/modal_aligner.py`):**
  - حزمة `modal 1.6.4` مثبّتة في `.venv`، والملف يدعم تحويل الصوت عبر `ffmpeg` داخل الحاوية والاتصال المباشر من كلٍّ من `FastAPI` و`Cloudflare Pages`.

## خطوتان فقط لتفعيل الروابط الحية (بانتظار تسجيل دخولك في المتصفح)
1. **تفعيل ونشر Modal GPU:**
   ```powershell
   cd d:\Projects\دسلكسيا\dyslexia
   .\.venv\Scripts\python.exe -m modal setup
   .\.venv\Scripts\python.exe -m modal deploy server/modal_aligner.py
   ```
   ثم انسخ الرابط الناتج (`https://...modal.run`) والصقه في نافذة **`الأدوات` ← `خادم الصوت الحي (Modal GPU)`** داخل الواجهة.
2. **نشر Cloudflare Pages:**
   من لوحة Cloudflare ← **Workers & Pages** ← **Create** ← **Pages** ← **Connect to Git** ← اختر المستودع `anasashqar/dyslexia-arabic-reading` ← ضع **Build output directory** = `static` ← اضغط **Save and Deploy**.
