import { useState } from "preact/hooks";
import { openDemoStep } from "../../lib/demo_flow.jsx";
import { Icon, toast } from "../../components/ui.jsx";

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

export function DemoHub() {
  const [busy, setBusy] = useState(0);

  const run = async (step) => {
    if (busy) return;
    setBusy(step);
    try { await openDemoStep(step); }
    catch (e) { toast(e.message || "تعذّر فتح المحطة", true); }
    finally { setBusy(0); }
  };

  return (
    <div class="body">
      <div class="demo-head">
        <div class="row" style="gap:10px">
          <h2>العرض</h2>
          <span class="tag p">4 محطات</span>
        </div>
        <button
          type="button"
          class="btn g sm"
          disabled={busy > 0}
          onClick={() => run(1)}
          data-act="start-tour"
        >
          {busy === 1 ? <span class="spin" aria-hidden="true" /> : <Icon n="play" s={15} />}
          ابدأ من الخطوة 1
        </button>
      </div>

      <div class="demo-grid" role="list" aria-label="محطات العرض">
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
                class={`btn sm ${st.step === 1 ? "g" : "p"} demo-card-btn`}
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
    </div>
  );
}
