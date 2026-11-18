# عقد تطوير ودمج اللعبة التربوية الموجَّهة — مشروع «نبرة» (ADC 2026)

> **تاريخ التسليم الملزم لنسخة قابلة للدمج (فريق اللعبة):** 26 نوفمبر 2026  
> **تسليم المسابقة النهائي:** 1 ديسمبر 2026  
> **روابط المنصة الحية:** `https://nabrah.pages.dev` | `https://dyslexia-ar.pages.dev`  
> **خادم التحليل والتدريب الحي (Modal):** `https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run`

---

## الملخص التنفيذي وحدود المسابقة (للمصمم والتربوي والمبرمج)

تعمل منصة «نبرة» ضمن حلقة مقفلة من **4 خطوات ثابتة**: (1) يقرأ الطفل نصاً عربياً بصوت مسموع، (2) يسمع المعلم مواضع التعثّر ويؤكدها أو يرفضها بنقرة (مع تنبيه خاص للنطق اللهجي الكويتي/الخليجي لحماية الطفل من الإنذار الكاذب)، (3) يلعب الطفل **تدريباً موجَّهاً قصيراً (60–120 ثانية)** مولَّداً **حصرياً من كلماته المتعثّر فيها**، (4) يعيد الطفل قراءة الجملة نفسها لقياس انتقال الأثر وتحسّن الكلمات.  
اللعبة هي **«تدريب موجَّه مبني على الأدلة»** وليست أداة تشخيص طبي أو علاجاً سريرياً؛ ويُحظر أي نص أو شاشة داخلها توحي بالتشخيص أو الشفاء الطبي.  
لأن حقوق المشروع الفائز تنتقل إلى الجهة المنظمة (الجمعية الكويتية للدسلكسيا)، يجب أن تكون **كل أصول اللعبة** (رسوم، أيقونات، خطوط، مؤثرات صوتية، شيفرة) مملوكة بالكامل للفريق أو بترخيص حر متوافق (`CC0` / `MIT` / `OFL`) مع توثيقها في ملف `static/game/LICENSES.md`.

### مسرد مصغر للمصطلحات المستخدمة في هذا العقد
- **`BKT` و`p_known`:** نموذج تتبع المعرفة البايزي في الخادم الذي يحسب احتمال إتقان الطفل لكل مهارة (`0.0` إلى `1.0`) بناءً على الأخطاء المؤكدة ونتائج اللعبة (`trials`).
- **`WCPM`:** عدد الكلمات الصحيحة المقروءة في الدقيقة (يقاس في الخطوة 1 والخطوة 4 لقياس انتقال الأثر).
- **`confusion` و`error_type`:** تصنيف الخطأ لكل كلمة متعثّر فيها من بين **6 مهارات عربية موثقة علمياً** (`phonetic_emphatics`, `vowel_diacritics`, `visual_dots`, `morphological_structure`, `omission_tracking`, `fluency_hesitation`)؛ وبحسبهما تختار اللعبة آلية اللعب.
- **`NABRAH_PRACTICE_DONE`:** رسالة `postMessage` الرسمية التي ترسلها اللعبة للمنصة الأم لحفظ المحاولات عبر `POST /api/drill/submit` والانتقال للخطوة 4. (الإشارة القديمة `practice:done` لا ترسل النتائج للخادم ولا يجب الاكتفاء بها).

---

## القسم الأول: الدليل التربوي والتصميمي والآليات الإبداعية

### 1. الأساس العلمي والقواعد التربوية الذهبية (غير قابلة للتفاوض)

بُنيت آليات اللعب في هذا العقد على **مبادئ القراءة المهيكلة الموثقة بالأدلة (Structured Literacy)** وأبحاث عسر القراءة في اللغة العربية (أبو ربيعة وطه 2004/2006؛ فريدمَن وحداد-حنا 2012/2014؛ صايغ-حداد وطه 2016/2017؛ يسين وزملاؤها 2020؛ وأبحاث الكويت CCET):
- الدسلكسيا ليست مجرّد «خلط نقطي» أو «عكس بصري للحروف»؛ بل تتركز أخطاء الأطفال العرب فعلياً في **الأصوات والمخارج الفصحى، ضبط الحركات القصيرة والمدود والتنوين، البنية الصرفية (الجذر والزوائد)، قلب موضع الحروف الوسطى، الحذف عند نهاية الكلمة، ثم التباس النقاط**.
- التدريب المعزول على الحرف وحده لا ينتقل تلقائياً للقراءة (`McTigue et al., 2020`: $g = -0.02$)، ولذلك تربط كل بطاقة في اللعبة الكلمةَ بسياق جملتها (`phrase_context` و`sentence`) تمهيداً لإعادة القراءة الجهرية.

> [!CAUTION]
> **ممنوع منعاً باتاً عرض كلمات عربية محرّفة إملائياً للطفل (مثل: `كثاب` أو `كباب` بدل `كتاب`، أو `المضرسة` بدل `المدرسة`).**  
> تعريض المتعلّم لصورة كلمة خاطئة يرسّخ تداخلاً بصرياً يضر بتمثيله الإملائي (*Orthographic Interference*).  
> **تحديث (18 نوفمبر):** حُذفت الحقول القديمة `options` و`distractors` و`trials` من `GET /api/practice/{session_id}` نهائياً لأنها كانت تحمل كلمات محرّفة. الاستجابة تحوي الآن `status`: `ready` (بعد تأكيد المعلم) أو `awaiting_teacher` (`items` فارغة، لا تعرض شيئاً للطفل). الجلسة المجهولة ترجع 404 (فتعمل اللعبة ببياناتها المحلية)، ومعرّفات `demo*` و`test*` فقط ترجع جلسة بالغ تجريبية موسومة `demo: true`.

> [!WARNING]
> **خطر خلط صوت تعثّر الطفل (`child_audio_url`) بالنطق المرجعي:**  
> الحقول `play_start` و`play_end` و`child_audio_url` تشير إلى **تسجيل صوت الطفل نفسه وهو يتعثّر أو يخطئ** (وهو مخصّص لمراجعة المعلم في الخطوة 2). **يُمنع تشغيل `child_audio_url` داخل تدريب الطفل**، لأن ذلك يُسمِع الطفل خطأه كنموذج للنطق الصحيح!

| الممنوع تربوياً أو تصميمياً | البديل العلمي المعتمد |
|---|---|
| عرض كلمات محرّفة (`كثاب`، `المدرصة`) بين الخيارات | إبقاء الكلمة متصلة بالتشكيل الكامل (`كِـ[؟]ـابَ`) مع اختيار **حرف** أو **حركة/مد** أو **نقاط**، أو اختيار **كلمة عربية حقيقية** من `real_context_options` |
| تشغيل `child_audio_url` في تمرين الطفل | استخدام النطق المرجعي الصافي (انظر بند مصدر الصوت أدناه)، وحصر `child_audio_url` في شاشة المعلم فقط |
| تقطيع الكلمة العربية إلى مربعات حروف منفصلة | الحفاظ على اتصال الرسم العربي الطبيعي؛ وعند تفكيك المقاطع تُلوَّن spans متصلة داخل عنصر نصي واحد |
| اختبار حرف عشوائي عند التردد (`معه`) أو فتح صانع النقاط لغير أخطاء النقاط | حصر `Dot-Constructor` في أخطاء النقاط الفعلية فقط، وتوجيه التردد والطلاقة إلى المقاطع والعبارات دون CloZe مضلل |
| مؤقت عدّ تنازلي مرئي أو شاشة «خسرت» أو وميض أحمر حاد | إيقاع ذاتي هادئ (حساب `rt_ms` في الخلفية بصمت) + اهتزاز كهرماني لطيف وإعادة الصوت مع تلميح واضح عند الخطأ |

---

### 2. قواعد الطباعة العربية والإتاحة لذوي الدسلكسيا (BDA + Arabic Typography)

تنطبق هذه القواعد على CSS في ألعاب الويب وعلى TextMeshPro / Canvas في Unity/Godot/Phaser:

1. **منع تباعد الحروف (`letter-spacing: 0` / `normal`):**
   - زيادة تباعد الحروف **تكسر الوصل الإلزامي بين الحروف العربية**. اضبط تباعد الحروف على `0` دوماً، واستعمل تباعد الكلمات (`word-spacing: 0.2em` إلى `0.3em`) فقط.
2. **ارتفاع السطر (`line-height >= 1.7`، والموصى به `1.8 – 2.2`):**
   - يمنع تصادم النقاط العلوية والسفلية وحركات التشكيل (`َ ُ ِ ّ ً`) بين الأسطر (*Visual Crowding*).
3. **حزم الخطوط المضمّنة دون إنترنت (`OFL`):**
   - استخدم خط نسخ مبسّط حديث مفتوح العيون مثل **`IBM Plex Sans Arabic`** أو **`Noto Sans Arabic`**.
   - **إلزامي:** ضمّن ملفات الخطوط (`.woff2` أو `.ttf`) محلياً داخل `static/game/fonts/` بدلاً من الاعتماد على Google Fonts CDN.
4. **الخلفية والتباين والمحاذاة:**
   - تجنّب الأبيض الناصع (`#FFFFFF`)؛ استخدم خلفية ورقية مطفأة دافئة (`#FBF8F1` على `#F6F2E8`) وحبراً داكناً غير حاد (`#18202C`).
   - محاذاة لليمين في الجمل متعددة الأسطر دون `justify`؛ ومنع التسطير (`underline`) والمائل (`italic`)؛ وأزرار خيارات لا تقل عن `64–82 px` ارتفاعاً تعمل بالنقر المباشر دائماً (والسحب ميزة إضافية).

---

### 3. سلسلة الصوت المرجعي والبديل الصامت (Auditory-First)

يُنطق `target_display || target` وفق هذا الترتيب الحتمي:
1. إذا وُجد حقل مستقبلي `reference_audio_url` غير فارغ، يُشغَّل أولاً.
2. وإلا استخدم نطق المتصفح `window.speechSynthesis` (`lang = "ar-SA"`, `rate = 0.85`) مع فحص `getVoices()` لوجود صوت `/^ar/i` وتغليف الاستدعاء بـ `onerror`.
3. **الوضع الصامت والـ `iframe`:** اجعل زر **«سماع الكلمة»** واضحاً ويعمل عند النقر (فيُفعّل الصوت مباشرة داخل الـ `iframe`)، وإذا تعذّر الصوت أو كان الجهاز صامتاً أظهر شارة التلميح اللطيفة غير المحرّفة تلقائياً (دون الاعتماد على `speechSynthesis.onboundary`).

---

### 4. حلقة التمرين الثلاثية (60–120 ثانية) والآليات الست المبنية على الأدلة

يمر كل بند في `items[]` (بحد عملي مريح حتى 6 كلمات في الجلسة) بثلاث خطوات سريعة داخل الكلمة الواحدة:
1. **الخطوة (أ) — الاستماع والتفكيك الهادئ:** يُنطق الهدف المرجعي، وتُعرض الكلمة بالآلية المخصصة حسب `item.practice_mode` و`item.confusion`.
2. **الخطوة (ب) — التمييز الآمن حتى 3 محاولات لطيفة:** عند الخطأ يُعطَّل الخيار الخاطئ، يهتز بلون كهرماني لطيف، يُعاد نطق الكلمة، ويظهر تلميح واضح؛ وبعد **3 محاولات خاطئة** تُبرز الإجابة الصحيحة بلطف وتنتقل للخطوة (ج).
3. **الخطوة (ج) — التثبيت بالتشكيل الكامل داخل الجملة:** تقفل أزرار الخيارات فوراً عند الإصابة، وتُعرض الكلمة مشكولة كاملةً (`target_display`) داخل جملتها (`sentence` في موضع `sentence_word_index`) مع إبراز لوني هادئ لمدة `1200ms` مع توفر زر **«التالي»** للانتقال الفوري.

---

#### المواصفات الكاملة للمهارات الست وأوضاع اللعب (`practice_mode`)

| المهارة (`confusion`) | وضع اللعب (`practice_mode`) | الآلية المطلوبة في اللعبة (صفر قرارات مبهمة) |
|---|---|---|
| **`phonetic_emphatics`** *(المخارج والأصوات الفصحى)* | `"letter_cloze"` | **صوت الكلمة الناقص:** يسمع الطفل الكلمة المرجعية، ويرى `prefix_display + [؟] + suffix_display` (مشكولة كاملة)، ويختار الحرف الصحيح من `letter_options`. في الوضع الصامت يظهر تلميح المخرج («صوت مفخّم قوي» لـ `ص/ض/ط/ظ/ق` مقابل «مرقّق لطيف» لـ `س/د/ت/ذ/ك`). |
| **`vowel_diacritics`** *(الحركات القصيرة والمدود والتنوين — الأولوية العلمية الكبرى)* | `"vowel_contrast"` | **ميزان الحركة والمد:** تُعرض الكلمة مع خانة الصائت من `vowel_contrast.prefix_display + [؟] + vowel_contrast.suffix_display`، ويسمع الطفل الكلمة المرجعية ويميز بين المد الطويل والحركة القصيرة أو الشدة من `vowel_contrast.options` (مثل `["تَا", "تَ"]` في `كِـ[؟]بَ` أو `["مَّ", "مَ"]`). يسجّل في `trials[].chosen` الخيار المختار (`"تَا"`). |
| **`visual_dots`** *(عند `error_type == "visual_dot_substitution"` و`dot_info.dots > 0`)* | `"letter_cloze"` | **صانع النقاط التفاعلي (Dot-Constructor):** يُفعَّل **فقط** عند خطأ النقاط الفعلي! يركّب الطفل النقاط (`1/2/3`) وموضعها (`above`/`middle`/`below`) وفق جدول التحويل أدناه. وإذا كان `dot_info == null` أو `dots == 0` يعرض الإكمال المتصل `letter_cloze` مباشرة. |
| **`visual_dots`** *(عند `error_type == "letter_transposition"` — قلب ترتيب الحروف `LPD`)* | `"position_match"` | **مثبّت موضع الحرف (دون صانع النقاط):** تُعرض الكلمة متصلة مع إبراز موضع الحرف الأسبق بـ `prefix_display + [؟] + suffix_display`، ويختار الطفل الحرف الأسبق ترتيباً من `letter_options` (مثل `["ل", "م"]` في `يَعْـ[؟]ـمُونَ`)، أو يختار الكلمة الصحيحة من `real_context_options` إذا `letter_options.length < 2`. |
| **`morphological_structure`** *(البنية الصرفية: الجذر والزوائد)* | `"morph_pick"` | **بناء الجذر والزوائد:** تُعرض الكلمة متصلة بتلوين أجزاء `morph_segments` (`prefix` بلون هادئ + المقاطع الجذرية + `suffix`) لتوضيح الزوائد والجذر دون كسر الوصل العربي، ثم يختار الطفل الكلمة الصحيحة المطابقة للسياق من `real_context_options` داخل الجملة. |
| **`omission_tracking`** *(منع حذف الكلمة أو طرفها الأيسر)* | `"context_word_pick"` | **المتتبع الهادئ وإكمال الجملة:** يمر مؤشر ضوئي عبر كلمات `sentence` بمعدل `~220ms/word` (دون حجب النقر المبكر) ويتوقف عند `[ ... ]` ليختار الطفل الكلمة من `real_context_options`. وعند `left_end_focus === true` (حذف نهاية الكلمة مثل `بابا←باب`)، يبرز الجانب الأيسر من الكلمة بلون دافئ عند الكشف. |
| **`fluency_hesitation`** *(التردد والطلاقة القرائية)* | `"syllable_chunk"` *(أو `"context_word_pick"` للتخمين)* | **المقاطع المضيئة والعبارة (Galexia / Phrase Drill):** ينقر الطفل مقاطع `morph_segments` المتصلة بالتسلسل من اليمين لليسار على إيقاع بصري هادئ ← ثم يقرأ الكلمة مدمجة داخل عبارتها **`phrase_context`** (2–3 كلمات مثل `"وحمل معه كتاب"`) ويؤكدها من `real_context_options`. **(لا تُستخدم أي `letter_options` هنا).** |

---

#### جدول صانع النقاط الموضعي (خاص بـ `error_type === "visual_dot_substitution"` فقط)

- تُعرض الكلمة متصلة في الخلفية عبر `prefix_display + [خانة النقاط] + suffix_display`، ويُعرض رسم الحرف داخل مسرح النقاط كمتجه SVG نظيف يطابق `dot_info.form` (`"initial" | "medial" | "final" | "isolated"`) و`dot_info.rasm_positional` (مع تفادي وضع محارف `ٮ ں ڡ ٯ` داخل `<span>` يكسر الاتصال).
- **تحويل التركيب إلى حرف عربي (`trials[].chosen`):**

| العائلة / الرسم الأساسي (`rasm`) | التركيب: `(dots, pos)` ← الحرف الناتج لـ `trials[].chosen` | الشكل الموضعي عند البدء/الوسط (`form`) |
|---|---|---|
| عائلة الباء (`ٮ` / `ں` / `ى`) | `(1, below) ← ب` \| `(2, above) ← ت` \| `(3, above) ← ث` \| `(1, above) ← ن` \| `(2, below) ← ي` | جميعها سنّ واحدة (`ٮ`) في أول ووسط الكلمة؛ وفي الآخر/المفرد `ن←ں` و`ي←ى` |
| عائلة الجيم (`ح`) | `(0, none) ← ح` \| `(1, middle) ← ج` \| `(1, above) ← خ` | متطابقة في أول ووسط الكلمة، وببطن مفتوح في الآخر/المفرد |
| عائلة الدال / الراء / السين / الصاد / الطاء / العين | `(1, above)` على `د ← ذ` \| `ر ← ز` \| `س (3, above) ← ش` \| `ص ← ض` \| `ط ← ظ` \| `ع ← غ` | نفس رسم الأساس دون تغيير موضعي |
| عائلة الفاء والقاف (`ڡ` / `ٯ`) | `(1, above) ← ف` \| `(2, above) ← ق` | في أول/وسط الكلمة رأس مستدير واحد (`ڡـ / ـڡـ`)؛ وفي الآخر/المفرد `ق` أعمق ذيلاً من `ف` |
| عائلة الهاء (`ه`) | `(0, none) ← ه` \| `(2, above) ← ة` | متاحة فقط في الموضع النهائي/المفرد |

- إذا ركّب الطفل مزيجاً غير موجود في الجدول (مثل `3 نقاط تحت`)، **لا ترسل تركيباً وهمياً في `trials`**؛ أظهر تلميحاً لطيفاً وأعد النطق.

---

## القسم الثاني: عقد البيانات التقني (لمبرمج اللعبة)

### 1. الحقول الدنيا للبدء السريع (Quick-Start Minimum Contract)

- **على مستوى الجلسة:** `session_id`, `student_id`, `skill_id`, `title_ar`, `strategy_ar`, `items[]`
- **على مستوى كل عنصر في `items[]`:**
  - `item_id`, `confusion`, `error_type`, `practice_mode`
  - `target`, `target_display`, `letters`, `focus_index`, `target_letter`, `confused_with`
  - `prefix_display`, `suffix_display`, `masked_display` (وبديلها المجرد `prefix`, `suffix`, `masked_word`)
  - `vowel_contrast`: كائن `{target_option, options, prefix_display, suffix_display}` لوضع `"vowel_contrast"` أو `null`
  - `morph_segments`, `syllable_chunks`, `phrase_context`, `left_end_focus`
  - `dot_info`: (`{rasm, dots, pos, form, rasm_positional}` أو `null`)
  - `letter_options`, `real_context_options`, `sentence`, `sentence_word_index`

---

### 2. المخرجات الحقيقية الفعلية من الخادم (`GET /api/practice/{session_id}`)

المثال التالي هو المخرج الفعلي اليوم لعينة `reading_01_errors` (3 عناصر: `phonetic_emphatics`, `omission_tracking`, `visual_dots`) متبوعاً بعناصر حقيقية للمهارات الثلاث الأخرى (`vowel_diacritics`, `morphological_structure`, `fluency_hesitation`):

```json
{
  "session_id": "fresh_demo_2026",
  "student_id": "c1",
  "skill_id": "phonetic_emphatics",
  "title_ar": "التمييز الصوتي ومخارج الحروف الفصحى",
  "strategy_ar": "تدريب سمعي-بصري على المخارج المتقاربة والتفخيم والترقيق (س/ص، ت/ط، د/ض، ح/ه) مع مراعاة الفروق اللهجية.",
  "items": [
    {
      "item_id": "i1",
      "practice_mode": "letter_cloze",
      "target": "المدرسة",
      "target_display": "الْمَدْرَسَةِ",
      "letters": ["ا", "ل", "م", "د", "ر", "س", "ة"],
      "focus_index": 3,
      "target_letter": "د",
      "confused_with": "ض",
      "dot_info": {"rasm": "د", "dots": 0, "pos": "none", "form": "final", "rasm_positional": "د"},
      "prefix_display": "الْمَـ",
      "suffix_display": "رَسَةِ",
      "morph_segments": [
        {"text": "الْ", "display_chip": "الْـ", "bare": "ال", "role": "prefix", "start": 0, "end": 2},
        {"text": "مَدْ", "display_chip": "ـمَدْ", "bare": "مد", "role": "syllable", "start": 2, "end": 4},
        {"text": "رَ", "display_chip": "رَ", "bare": "ر", "role": "syllable", "start": 4, "end": 5},
        {"text": "سَ", "display_chip": "سَـ", "bare": "س", "role": "syllable", "start": 5, "end": 6},
        {"text": "ةِ", "display_chip": "ـةِ", "bare": "ة", "role": "suffix", "start": 6, "end": 7}
      ],
      "syllable_chunks": ["الْـ", "ـمَدْ", "رَ", "سَـ", "ـةِ"],
      "phrase_context": "إلى المدرسة صباحا",
      "left_end_focus": false,
      "vowel_contrast": null,
      "letter_options": ["ذ", "ض", "د"],
      "real_context_options": ["ذهب", "سالم", "المدرسة"],
      "confusion": "phonetic_emphatics",
      "error_type": "phonetic_substitution",
      "sentence": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      "sentence_word_index": 3,
      "play_start": 2.76,
      "play_end": 3.32,
      "child_audio_url": "/api/cases/reading_01_errors/audio#t=2.76,3.32"
    },
    {
      "item_id": "i2",
      "practice_mode": "context_word_pick",
      "target": "صباحا",
      "target_display": "صَبَاحًا",
      "letters": ["ص", "ب", "ا", "ح", "ا"],
      "focus_index": 0,
      "target_letter": "ص",
      "confused_with": "",
      "dot_info": {"rasm": "ص", "dots": 0, "pos": "none", "form": "initial", "rasm_positional": "ص"},
      "prefix_display": "",
      "suffix_display": "ـبَاحًا",
      "morph_segments": [
        {"text": "صَ", "display_chip": "صَـ", "bare": "ص", "role": "syllable", "start": 0, "end": 1},
        {"text": "بَا", "display_chip": "ـبَا", "bare": "با", "role": "syllable", "start": 1, "end": 3},
        {"text": "حًا", "display_chip": "حًا", "bare": "حا", "role": "syllable", "start": 3, "end": 5}
      ],
      "syllable_chunks": ["صَـ", "ـبَا", "حًا"],
      "phrase_context": "المدرسة صباحا وحمل",
      "left_end_focus": false,
      "vowel_contrast": null,
      "letter_options": [],
      "real_context_options": ["ذهب", "سالم", "صباحا"],
      "confusion": "omission_tracking",
      "error_type": "omission",
      "sentence": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      "sentence_word_index": 4,
      "play_start": 3.34,
      "play_end": 3.6,
      "child_audio_url": "/api/cases/reading_01_errors/audio#t=3.34,3.60"
    },
    {
      "item_id": "i3",
      "practice_mode": "letter_cloze",
      "target": "كتاب",
      "target_display": "كِتَابَ",
      "letters": ["ك", "ت", "ا", "ب"],
      "focus_index": 1,
      "target_letter": "ت",
      "confused_with": "ب",
      "dot_info": {"rasm": "ٮ", "dots": 2, "pos": "above", "form": "medial", "rasm_positional": "ٮ"},
      "prefix_display": "كِـ",
      "suffix_display": "ـابَ",
      "morph_segments": [
        {"text": "كِ", "display_chip": "كِـ", "bare": "ك", "role": "syllable", "start": 0, "end": 1},
        {"text": "تَا", "display_chip": "ـتَا", "bare": "تا", "role": "syllable", "start": 1, "end": 3},
        {"text": "بَ", "display_chip": "بَ", "bare": "ب", "role": "syllable", "start": 3, "end": 4}
      ],
      "syllable_chunks": ["كِـ", "ـتَا", "بَ"],
      "phrase_context": "معه كتاب العلوم",
      "left_end_focus": false,
      "vowel_contrast": null,
      "letter_options": ["ب", "ث", "ت"],
      "real_context_options": ["ذهب", "سالم", "كتاب"],
      "confusion": "visual_dots",
      "error_type": "visual_dot_substitution",
      "sentence": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      "sentence_word_index": 7,
      "play_start": 4.79,
      "play_end": 5.74,
      "child_audio_url": "/api/cases/reading_01_errors/audio#t=4.79,5.74"
    }
  ]
}
```

**أمثلة حقيقية للأنماط الثلاثة الأخرى (`vowel_diacritics`, `morphological_structure`, `fluency_hesitation`):**

```json
[
  {
    "item_id": "v1",
    "practice_mode": "vowel_contrast",
    "confusion": "vowel_diacritics",
    "error_type": "vowel_length_or_diacritic",
    "target": "كتاب",
    "target_display": "كِتَابَ",
    "vowel_contrast": {"target_option": "تَا", "options": ["تَ", "تَا"], "prefix_display": "كِـ", "suffix_display": "بَ"},
    "letter_options": [],
    "real_context_options": ["كتاب", "ذهب", "سالم"],
    "phrase_context": "معه كتاب العلوم",
    "sentence": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
    "sentence_word_index": 7
  },
  {
    "item_id": "m1",
    "practice_mode": "morph_pick",
    "confusion": "morphological_structure",
    "error_type": "morphological_substitution",
    "target": "المدرسة",
    "target_display": "الْمَدْرَسَةِ",
    "morph_segments": [
      {"text": "الْ", "display_chip": "الْـ", "bare": "ال", "role": "prefix", "start": 0, "end": 2},
      {"text": "مَدْ", "display_chip": "ـمَدْ", "bare": "مد", "role": "syllable", "start": 2, "end": 4},
      {"text": "رَ", "display_chip": "رَ", "bare": "ر", "role": "syllable", "start": 4, "end": 5},
      {"text": "سَ", "display_chip": "سَـ", "bare": "س", "role": "syllable", "start": 5, "end": 6},
      {"text": "ةِ", "display_chip": "ـةِ", "bare": "ة", "role": "suffix", "start": 6, "end": 7}
    ],
    "letter_options": [],
    "real_context_options": ["المدرسة", "ذهب", "سالم"],
    "phrase_context": "إلى المدرسة صباحا",
    "sentence": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
    "sentence_word_index": 3
  },
  {
    "item_id": "f1",
    "practice_mode": "syllable_chunk",
    "confusion": "fluency_hesitation",
    "error_type": "hesitation_or_self_correction",
    "target": "معه",
    "target_display": "مَعَهُ",
    "morph_segments": [
      {"text": "مَ", "display_chip": "مَـ", "bare": "م", "role": "syllable", "start": 0, "end": 1},
      {"text": "عَ", "display_chip": "ـعَـ", "bare": "ع", "role": "syllable", "start": 1, "end": 2},
      {"text": "هُ", "display_chip": "ـهُ", "bare": "ه", "role": "syllable", "start": 2, "end": 3}
    ],
    "syllable_chunks": ["مَـ", "ـعَـ", "ـهُ"],
    "phrase_context": "وحمل معه كتاب",
    "letter_options": [],
    "real_context_options": ["معه", "ذهب", "سالم"],
    "sentence": "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
    "sentence_word_index": 6
  }
]
```

#### شجرة المعالجة الحتمية للحالات الحدية (Edge Cases)
1. **إذا كانت `items.length === 0`:** اعرض رسالة هادئة «لا توجد كلمات تحتاج تدريباً» مع زر **«متابعة لإعادة القراءة»** يرسل `{ type: "NABRAH_PRACTICE_DONE", session_id, trials: [] }`.
2. **قد تخلط الجلسة الواحدة مهارات متعددة:** اختر آلية اللعب وسجّل `trial.skill_id` بناءً على `item.confusion` لكل بطاقة، **لا** على `session.skill_id` الجذري.
3. **إذا كانت `letter_options.length < 2` في `letter_cloze` أو `position_match`:** انتقل تلقائياً إلى `context_word_pick` باستخدام `real_context_options`.
4. **إذا كانت `vowel_contrast == null` في `vowel_contrast`:** انتقل تلقائياً إلى `context_word_pick`.
5. **إذا كانت `real_context_options.length < 2`:** أكمل القائمة حتى خيارين من كلمات الجملة أو كلمات آمنة (`["اليوم", "هنا", "جميل"]`) دون تكرار الهدف.
6. **إذا كان `sentence_word_index < 0`:** ابحث في `sentence` بعد تطبيع التشكيل والترقيم (`[،.؟!؛:"'()\-]`) عن أول مطابقة لـ `item.target`؛ وإذا تعذر، اعرض `target_display` مستقلاً في الخطوة (ج).
7. **الحقول الموروثة `options` و`distractors` و`trials` لم تعد موجودة.** إن ظهرت في نسخة قديمة فهي ممنوعة العرض على الطفل.
8. **`status: "awaiting_teacher"` أو `items` فارغة:** اعرض «لا توجد كلمات تحتاج تدريباً» ولا تفتح أي تمرين.

---

### 3. الاختبار المستقل خارج المنصة (`Standalone Mode`) والبيانات المضمّنة

```javascript
const DEFAULT_MODAL_API = "https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run";

const LOCAL_MOCK_PRACTICE_DATA = {
  session_id: "local_mock_s1",
  student_id: "c1",
  skill_id: "phonetic_emphatics",
  title_ar: "تدريب القراءة الموجَّه",
  items: [
    {
      item_id: "m1",
      practice_mode: "letter_cloze",
      confusion: "phonetic_emphatics",
      error_type: "phonetic_substitution",
      target: "المدرسة",
      target_display: "الْمَدْرَسَةِ",
      focus_index: 3,
      target_letter: "د",
      confused_with: "ض",
      dot_info: { rasm: "د", dots: 0, pos: "none", form: "final", rasm_positional: "د" },
      prefix_display: "الْمَـ",
      suffix_display: "رَسَةِ",
      phrase_context: "إلى المدرسة صباحا",
      letter_options: ["د", "ض", "ذ"],
      real_context_options: ["المدرسة", "ذهب", "سالم"],
      sentence: "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      sentence_word_index: 3,
    },
    {
      item_id: "m2",
      practice_mode: "vowel_contrast",
      confusion: "vowel_diacritics",
      error_type: "vowel_length_or_diacritic",
      target: "كتاب",
      target_display: "كِتَابَ",
      vowel_contrast: { target_option: "تَا", options: ["تَ", "تَا"], prefix_display: "كِـ", suffix_display: "بَ" },
      phrase_context: "معه كتاب العلوم",
      letter_options: [],
      real_context_options: ["كتاب", "ذهب", "سالم"],
      sentence: "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      sentence_word_index: 7,
    },
    {
      item_id: "m3",
      practice_mode: "letter_cloze",
      confusion: "visual_dots",
      error_type: "visual_dot_substitution",
      target: "كتاب",
      target_display: "كِتَابَ",
      focus_index: 1,
      target_letter: "ت",
      confused_with: "ب",
      dot_info: { rasm: "ٮ", dots: 2, pos: "above", form: "medial", rasm_positional: "ٮ" },
      prefix_display: "كِـ",
      suffix_display: "ـابَ",
      phrase_context: "معه كتاب العلوم",
      letter_options: ["ت", "ب", "ث"],
      real_context_options: ["كتاب", "ذهب", "سالم"],
      sentence: "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      sentence_word_index: 7,
    },
    {
      item_id: "m4",
      practice_mode: "morph_pick",
      confusion: "morphological_structure",
      error_type: "morphological_substitution",
      target: "المدرسة",
      target_display: "الْمَدْرَسَةِ",
      morph_segments: [
        { text: "الْ", display_chip: "الْـ", bare: "ال", role: "prefix", start: 0, end: 2 },
        { text: "مَدْ", display_chip: "ـمَدْ", bare: "مد", role: "syllable", start: 2, end: 4 },
        { text: "رَ", display_chip: "رَ", bare: "ر", role: "syllable", start: 4, end: 5 },
        { text: "سَ", display_chip: "سَـ", bare: "س", role: "syllable", start: 5, end: 6 },
        { text: "ةِ", display_chip: "ـةِ", bare: "ة", role: "suffix", start: 6, end: 7 },
      ],
      phrase_context: "إلى المدرسة صباحا",
      letter_options: [],
      real_context_options: ["المدرسة", "ذهب", "سالم"],
      sentence: "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      sentence_word_index: 3,
    },
    {
      item_id: "m5",
      practice_mode: "context_word_pick",
      confusion: "omission_tracking",
      error_type: "intra_word_omission",
      target: "صباحا",
      target_display: "صَبَاحًا",
      left_end_focus: true,
      phrase_context: "المدرسة صباحا وحمل",
      letter_options: [],
      real_context_options: ["صباحا", "ذهب", "سالم"],
      sentence: "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      sentence_word_index: 4,
    },
    {
      item_id: "m6",
      practice_mode: "syllable_chunk",
      confusion: "fluency_hesitation",
      error_type: "hesitation_or_self_correction",
      target: "معه",
      target_display: "مَعَهُ",
      morph_segments: [
        { text: "مَ", display_chip: "مَـ", bare: "م", role: "syllable", start: 0, end: 1 },
        { text: "عَ", display_chip: "ـعَـ", bare: "ع", role: "syllable", start: 1, end: 2 },
        { text: "هُ", display_chip: "ـهُ", bare: "ه", role: "syllable", start: 2, end: 3 },
      ],
      syllable_chunks: ["مَـ", "ـعَـ", "ـهُ"],
      phrase_context: "وحمل معه كتاب",
      letter_options: [],
      real_context_options: ["معه", "ذهب", "سالم"],
      sentence: "ذهب سالم إلى المدرسة صباحا وحمل معه كتاب العلوم وقلما أزرق",
      sentence_word_index: 6,
    },
  ],
};

async function loadNabrahPracticeData() {
  try {
    if (window.parent && window.parent !== window && window.parent.NABRAH_PRACTICE_DATA) {
      return window.parent.NABRAH_PRACTICE_DATA;
    }
  } catch (_) {}

  const params = new URLSearchParams(window.location.search);
  const explicitApi = (params.get("api") || "").replace(/\/$/, "");
  const isPages = window.location.hostname.endsWith(".pages.dev");
  const apiBase = explicitApi || (isPages ? DEFAULT_MODAL_API : "");
  const sessionId = params.get("session_id") || "demo_s1";
  const studentId = params.get("student_id") || "c1";

  if (apiBase || window.location.protocol.startsWith("http")) {
    try {
      const url = `${apiBase}/api/practice/${encodeURIComponent(sessionId)}?student_id=${encodeURIComponent(studentId)}`;
      const res = await fetch(url);
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("application/json")) {
        return await res.json();
      }
    } catch (_) {}
  }

  return LOCAL_MOCK_PRACTICE_DATA;
}
```

---

### 4. طريقة الربط بالمنصة وحاوية الـ `iframe` وإنهاء الجلسة

1. **مسار التسليم:** ضع ملفات اللعبة المبنية داخل **`static/game/index.html`** بمسارات أصول نسبية فقط (`./assets/...`, `./fonts/...`)، وبحجم حزمة ويب خفيف (`<= 15 MB`)، مع إقرار التراخيص في `static/game/LICENSES.md`.
2. **التكامل التلقائي جاهز في المنصة:** تتحقق `static/app.js` تلقائياً من `/static/game/index.html` وتضمّنه داخل `#externalGameFrame` (`width: 100%`, `min-height: 460px` — ويدعم `{ type: "NABRAH_PRACTICE_RESIZE", height }`)، وترسل `{ type: "NABRAH_PRACTICE_INIT", payload: practicePayload }` مع تعيين `window.NABRAH_PRACTICE_DATA`.
3. **إنهاء الجلسة وقفل الواجهة:** عند إكمال العناصر، تعرض اللعبة رسالة «أحسنت! جاري حفظ تدريبك...» وتقفل جميع الأزرار لمنع الإرسال المكرر، ثم ترسل:

```javascript
window.parent.postMessage({
  type: "NABRAH_PRACTICE_DONE",
  session_id: practiceData.session_id,
  trials: [
    { target: "المدرسة", chosen: "د", correct: true, rt_ms: 1420, item_id: "i1", skill_id: "phonetic_emphatics" },
    { target: "كتاب", chosen: "تَا", correct: true, rt_ms: 1380, item_id: "v1", skill_id: "vowel_diacritics" },
    { target: "كتاب", chosen: "ت", correct: true, rt_ms: 1120, item_id: "i3", skill_id: "visual_dots" },
    { target: "معه", chosen: "معه", correct: true, rt_ms: 1310, item_id: "f1", skill_id: "fluency_hesitation" }
  ]
}, "*");
```

- `rt_ms`: عدد صحيح موجب (`Math.max(1, Math.round(now - attemptStartMs))`) يُصفَّر بعد كل محاولة. وفي الوضع المستقل (`window.parent === window`)، تعرض شاشة إنهاء لطيفة مع زر **«أعد اللعب»**.

---

## القسم الثالث: قائمة تحقق ما قبل التسليم وخطة القبول (26 نوفمبر 2026)

| الفئة | بند التحقق الإلزامي | الحالة |
|---|---|---|
| **الملكية والتراخيص** | كل الرسوم والأصوات والخطوط مملوكة للفريق أو بترخيص `CC0 / MIT / OFL` وموثقة في `static/game/LICENSES.md` | [ ] |
| **السلامة التربوية** | صفر كلمات محرّفة في الشاشة؛ تجاهل `GET.options` و`GET.distractors` و`GET.trials` كلياً | [ ] |
| **سلامة الصوت** | عدم تشغيل `child_audio_url` في تمرين الطفل، ووجود زر سماع + بديل بصري صامت عند غياب الصوت العربي | [ ] |
| **الخطوط العربية وBDA** | `letter-spacing: 0` دائماً، `line-height >= 1.7`، خطوط `OFL` محلية في `static/game/fonts/`، خلفية `#FBF8F1` | [ ] |
| **المهارات الست كلها** | دعم مختبر لجميع أوضاع اللعب: `letter_cloze`، `vowel_contrast`، `position_match`، `morph_pick`، `context_word_pick`، `syllable_chunk` | [ ] |
| **حصر صانع النقاط** | `Dot-Constructor` يفتح **فقط** لـ `error_type === "visual_dot_substitution"` وعند `dot_info.dots > 0` | [ ] |
| **الحالات الحدية** | معالجة `items: []`، `letter_options < 2`، `real_context_options < 2`، و`sentence_word_index === -1` بلا تعطل | [ ] |
| **اللمس والاستجابة** | أزرار خيارات `>= 64px`، عرض متجاوب من `360px` دون تمرير أفقي، وقفل الأزرار بعد الإرسال | [ ] |
| **الربط والأداء** | الحزمة `<= 15 MB` في `static/game/index.html` بأصول نسبية، وإرسال `NABRAH_PRACTICE_DONE` بـ `rt_ms` صحيح موجب | [ ] |
| **خلوّها من الادعاءات الطبية** | لا عبارات «تشخيص»، «علاج»، أو «اضطراب مرضي»؛ الوصف المعتمد: «تدريب قرائي موجَّه» | [ ] |

### خطة اختبارات القبول قبل الدمج
1. **اختبار `test1` (`?session_id=test1`):** مرور العناصر الثلاثة وصولاً إلى `NABRAH_PRACTICE_DONE` دون أخطاء `HTTP 422`.
2. **اختبار الأوضاع الجديدة (`LOCAL_MOCK_PRACTICE_DATA`):** التحقق من `vowel_contrast` (`تَا/تَ`) و`morph_pick` و`syllable_chunk` بعبارة `phrase_context` و`intra_word_omission` (`left_end_focus`).
3. **اختبار `items: []`:** إرسال `trials: []` بسلاسة للخطوة 4.
4. **اختبار الوضع الصامت ودون إنترنت** + **شاشة ضيقة `360×640`** + **الربط الحي على `nabrah.pages.dev`**.
