import { useState } from "preact/hooks";
import { api, clearApiCache } from "../../lib/api.js";
import { clearDemoFlow, openDemoStep } from "../../lib/demo_flow.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";
import { Art, ConfirmBtn, Icon, ok, toast } from "../../components/ui.jsx";

const STATIONS = [
  {
    step: 1,
    num: "01",
    title: "قراءة الطالب",
    tag: "تركيز على السطر وتشكيل يتكيّف حسب الطالب",
    cta: "اقرأ النص",
    img: "/static/art/landing/stage-read.webp",
    tone: "purple",
  },
  {
    step: 2,
    num: "02",
    title: "تأكيد المعلم",
    tag: "استماع مباشر للمقطع أو الكلمة المشتبه بها",
    cta: "راجِع القراءة",
    img: "/static/art/landing/stage-confirm.webp",
    tone: "olive",
  },
  {
    step: 3,
    num: "03",
    title: "تمارين نبرة",
    tag: "تمارين تفاعلية مبنية على أخطاء الطالب المنطوقة",
    cta: "ابدأ التدريب",
    img: "/static/art/landing/stage-bridge.webp",
    tone: "plum",
  },
  {
    step: 4,
    num: "04",
    title: "قياس الأثر",
    tag: "إعادة قراءة مواضع الخطأ مع كلمات تدريب جديدة",
    cta: "اعرض التقرير",
    img: "/static/art/landing/stage-impact.webp",
    tone: "forest",
  },
];

export function DemoHub({ onSignOut, onReset }) {
  const [busy, setBusy] = useState(0);

  const run = async (step) => {
    if (busy) return;
    setBusy(step);
    try { await openDemoStep(step); }
    catch (e) { toast(e.message || "تعذّر فتح المحطة", true); }
    finally { setBusy(0); }
  };

  const resetAll = async () => {
    try {
      await api("/api/reset", { method: "POST", body: {} });
      clearDemoFlow();
      clearApiCache();
      ok("أُعيد ضبط العرض");
      if (onReset) onReset();
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="demo-shell">
      <header class="demo-top">
        <div class="demo-top-in">
          <a class="side-brand" href="#/landing" title="صفحة التعريف">
            <span class="side-logo"><Art n="logo-mark" w={32} /></span>
            <span>نبرة</span>
          </a>
          <span class="tag a">نموذج أولي</span>
          <div class="demo-top-acts sp">
            <ReadingA11y compact />
            <a class="btn sm" href="#/disclosure"><Icon n="info" s={15} /> التقنيات والنماذج</a>
            <button type="button" class="btn sm" onClick={onSignOut} aria-label="خروج" title="خروج">
              <Icon n="out" s={15} /> خروج
            </button>
          </div>
        </div>
      </header>

      <main class="demo-main">
        <div class="demo-head">
          <div class="row" style="gap:10px">
            <h2>رحلة العرض التفاعلي</h2>
            <span class="tag p">4 محطات</span>
          </div>
          <div class="row" style="gap:8px">
            <ConfirmBtn class="btn sm" confirmLabel="تأكيد الضبط؟" onConfirm={resetAll}>إعادة ضبط</ConfirmBtn>
            <button
              type="button"
              class="btn g"
              disabled={busy > 0}
              onClick={() => run(1)}
              data-act="start-tour"
            >
              {busy === 1 ? <span class="spin" aria-hidden="true" /> : <Icon n="play" s={17} />}
              ابدأ من الخطوة 1
            </button>
          </div>
        </div>

        <div class="demo-grid" role="list" aria-label="محطات رحلة نبرة">
          {STATIONS.map((st) => (
            <article class={`demo-card tone-${st.tone}`} key={st.step} role="listitem" data-step={st.step}>
              <div class="demo-card-shot" onClick={() => run(st.step)}>
                <span class="demo-card-num" dir="ltr">{st.num}</span>
                <img src={st.img} alt={st.title} width="600" height="338" loading="eager" decoding="async" />
              </div>
              <div class="demo-card-body">
                <h3>{st.title}</h3>
                <span class="muted demo-card-tag">{st.tag}</span>
                <button
                  type="button"
                  class={`btn ${st.step === 1 ? "g" : "p"} demo-card-btn`}
                  disabled={busy > 0}
                  onClick={() => run(st.step)}
                >
                  {busy === st.step && <span class="spin" aria-hidden="true" />}
                  {st.cta}
                </button>
              </div>
            </article>
          ))}
        </div>

        <footer class="demo-scale-bar" aria-label="المنصة المدرسية">
          <span class="muted demo-scale-lbl">المنصة المدرسية</span>
          <div class="demo-scale-links">
            <a class="btn sm" href="#/home"><Icon n="home" s={15} /> لوحة المعلم</a>
            <a class="btn sm" href="#/students"><Icon n="user" s={15} /> الطلاب</a>
            <a class="btn sm" href="#/student/c3">ملف مهارات طالب</a>
            <a class="btn sm" href="#/texts"><Icon n="book" s={15} /> النصوص (18)</a>
          </div>
        </footer>
      </main>
    </div>
  );
}
