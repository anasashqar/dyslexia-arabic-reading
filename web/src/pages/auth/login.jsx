import { useEffect, useRef, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { Art, Btn, Icon, toast } from "../../components/ui.jsx";
import { ReadingA11y } from "../../components/a11y.jsx";

// Authoritative, concise Product-as-Hero landing portal (Noon-School inspired):
// Short, crisp labels — zero explanatory clutter, zero emojis.
export default function Login({ onDone, signedIn = false }) {
  const slot = useRef(null);
  const [cfg, setCfg] = useState(null);

  const finish = (r) => { session.set(r); onDone(); };
  const google = async (credential) => {
    try { finish(await api("/api/login/google", { method: "POST", body: { credential } })); }
    catch (e) { toast(e.message, true); }
  };
  const demo = async () => {
    try { finish(await api("/api/login/demo", { method: "POST", body: {} })); }
    catch (e) { toast(e.message, true); }
  };

  useEffect(() => { if (!signedIn) api("/api/config").then(setCfg).catch(() => setCfg({ login_enabled: false })); }, [signedIn]);
  useEffect(() => {
    if (signedIn || !cfg || !cfg.google_client_id) return;
    const init = () => {
      window.google.accounts.id.initialize({ client_id: cfg.google_client_id, callback: (r) => google(r.credential) });
      window.google.accounts.id.renderButton(slot.current, { theme: "outline", size: "large", text: "signin_with", locale: "ar", width: 260 });
    };
    if (window.google && window.google.accounts) return init();
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.onload = init;
    document.head.appendChild(sc);
  }, [cfg]);

  const scrollToId = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const hasGoogle = !!(cfg && cfg.google_client_id);

  return (
    <div class="land">
      <header class="land-top">
        <div class="land-top-in">
          <a class="land-brand" href="#/landing" aria-label="نبرة — دعم القراءة العربية والدسلكسيا">
            <Art n="logo-mark" w={38} cls="land-logo-img" />
            <span class="land-brand-txt">
              <b>نبرة</b>
              <small>دعم القراءة العربية</small>
            </span>
          </a>

          <nav class="land-nav" aria-label="أقسام البوابة">
            <button type="button" class="land-nav-link" onClick={() => scrollToId("land-roles")}>الأدوار</button>
            <button type="button" class="land-nav-link" onClick={() => scrollToId("land-steps")}>آلية العمل</button>
            <a class="land-nav-link" href="#/disclosure">التقنيات والنماذج</a>
          </nav>

          <div class="land-top-acts">
            <ReadingA11y />
            {signedIn ? (
              <a class="btn g sm" href="#/home"><Icon n="home" s={16} /> لوحة المعلم</a>
            ) : (
              <Btn class="g sm land-top-enter" onClick={demo}>دخول المنصة</Btn>
            )}
          </div>
        </div>
      </header>

      <main class="land-wrap">
        {/* Split Product-as-Hero Showcase */}
        <section class="land-hero" aria-label="تعريف منصة نبرة">
          <div class="land-hero-grid">
            <div class="land-hero-copy">
              <div class="land-award-pill">
                <i class="land-award-dot" aria-hidden="true" />
                <span>جائزة الابتكار لخدمة ذوي الدسلكسيا · ADC 2026</span>
              </div>

              <h1>
                من صوت الطالب إلى <em>تدريب مخصّص وقياس أثر</em>
              </h1>

              <p class="land-lead">
                تحليل صوتي للقراءة العربية، تأكيد المعلم، وتدريب من كلمات الطالب.
              </p>

              <div class="land-cta-row">
                {signedIn ? (
                  <a class="btn land-btn-sun lg" href="#/home"><Icon n="home" s={20} /> لوحة المعلم</a>
                ) : (
                  <>
                    <Btn class="land-btn-sun lg" onClick={demo}>
                      <Icon n="play" s={20} /> ابدأ تجربة المعلم
                    </Btn>
                    {hasGoogle && <div class="land-google-slot" ref={slot} />}
                  </>
                )}
                <button type="button" class="btn land-btn-ghost lg" onClick={() => scrollToId("land-steps")}>
                  آلية العمل
                </button>
              </div>

              <div class="land-proof-row">
                <span><Icon n="mic" s={15} /> تحليل أصوات أطفال</span>
                <span><Icon n="grid" s={15} /> 10 ألواح عربية</span>
                <span><Icon n="book" s={15} /> 18 نصاً متدرجاً</span>
              </div>
            </div>

            {/* Live animated UI mockup scene */}
            <div class="land-scene" aria-hidden="true">
              <div class="mock-win">
                <div class="mock-tb">
                  <span class="mock-tb-brand">
                    <Art n="logo-mark" w={18} />
                    <b>نبرة · مراجعة القراءة</b>
                  </span>
                  <span class="mock-tb-meta">سلمى · 54 ك/د</span>
                </div>

                <div class="mock-body">
                  <div class="mock-chips">
                    <span class="mc">ذَهَبَ</span>
                    <span class="mc">سَالِمٌ</span>
                    <span class="mc">إِلَى</span>
                    <span class="mc flag sel">الْمَدْرَسَةِ</span>
                    <span class="mc flag">صَبَاحًا</span>
                    <span class="mc">وَحَمَلَ</span>
                    <span class="mc flag">كِتَابَ</span>
                  </div>

                  <div class="mock-review-box">
                    <div class="mock-review-head">
                      <b>الْمَدْرَسَة</b>
                      <span class="mock-tag a">إبدال صوتي</span>
                      <span class="mock-heard">سمع النظام: <em>لمضر</em></span>
                    </div>

                    <div class="mock-wave-row">
                      <span class="mock-play"><Icon n="play" s={13} /> اسمع</span>
                      <span class="mock-bars">
                        <i style="--h:36%" /><i style="--h:72%" /><i style="--h:94%" /><i style="--h:58%" />
                        <i style="--h:88%" /><i style="--h:44%" /><i style="--h:78%" /><i style="--h:62%" />
                        <i style="--h:34%" /><i style="--h:82%" /><i style="--h:54%" /><i style="--h:28%" />
                      </span>
                      <span class="mock-dur" dir="ltr">0.42s</span>
                    </div>

                    <div class="mock-verdicts">
                      <span class="mock-btn err"><Icon n="x" s={13} /> خطأ</span>
                      <span class="mock-btn ok"><Icon n="chk" s={13} /> سليم</span>
                    </div>
                  </div>
                </div>
              </div>

              <div class="mock-child">
                <div class="mock-child-bar">
                  <span>جسر نبرة</span>
                  <b>5/5</b>
                </div>
                <div class="mock-child-body">
                  <div class="mock-child-prompt">ضع النقاط</div>
                  <div class="mock-child-word">
                    <span>كِ</span><span class="mock-slot">ت</span><span>اب</span>
                  </div>
                  <div class="mock-child-opts">
                    <span>ب</span>
                    <span class="win-opt">ت</span>
                    <span>ث</span>
                  </div>
                </div>
              </div>

              <div class="land-chip c-top">
                <i><Icon n="chk" s={14} /></i>
                <span>تأكيد المعلم بنقرة</span>
              </div>
              <div class="land-chip c-bot">
                <i><Icon n="lines" s={14} /></i>
                <span>قبل 2 ← بعد 0 متعثرة</span>
              </div>
            </div>
          </div>
        </section>

        {/* Section: Four Roles */}
        <section class="land-sec" id="land-roles" aria-labelledby="land-roles-h">
          <div class="land-sec-head">
            <h2 id="land-roles-h">لكل طرف شاشته</h2>
          </div>

          <div class="land-roles-grid">
            <article class="land-role-card">
              <div class="role-vis v-teacher" aria-hidden="true">
                <div class="mini-ui">
                  <div class="mini-h"><b>مستويات الدعم</b><span class="mtag g">الثاني أ</span></div>
                  <div class="mini-tiles">
                    <span class="mt p"><b>2</b><small>أولوية</small></span>
                    <span class="mt a"><b>1</b><small>دعم صفي</small></span>
                    <span class="mt g"><b>1</b><small>عادي</small></span>
                  </div>
                  <div class="mini-row"><i class="mdot a" /><span>سلمى · القراءة</span><b class="mtag a">3</b></div>
                </div>
              </div>
              <h3>المعلم</h3>
              <p>مراجعة صوتية ومتابعة صفّية</p>
            </article>

            <article class="land-role-card">
              <div class="role-vis v-child" aria-hidden="true">
                <div class="mini-ui">
                  <div class="mini-h p-bar"><b>جسر نبرة</b><span class="mtag w">تشكيل تكيّفي</span></div>
                  <div class="mini-read">ذَهَبَ سَالِمٌ إِلَى الْمَدْرَسَةِ</div>
                  <div class="mini-pills"><span>شمسية وقمرية</span><span>فكّ الشدّة</span><span>تتبع</span></div>
                </div>
              </div>
              <h3>الطالب</h3>
              <p>قراءة هادئة وجسر نبرة</p>
            </article>

            <article class="land-role-card">
              <div class="role-vis v-parent" aria-hidden="true">
                <div class="mini-ui">
                  <div class="mini-h"><b>تقرير الأهل</b><span class="mtag g">82%</span></div>
                  <div class="mini-kpi"><span>إعادة الجملة</span><b>2 ← 1</b></div>
                  <div class="mini-row"><i class="mdot g" /><span>المدرسة</span><b class="mtag g">سليمة</b></div>
                </div>
              </div>
              <h3>ولي الأمر</h3>
              <p>تقرير واضح واستماع منزلي</p>
            </article>

            <article class="land-role-card">
              <div class="role-vis v-admin" aria-hidden="true">
                <div class="mini-ui">
                  <div class="mini-h s-bar"><b>الإدارة</b><span class="mtag w">معايرة gop</span></div>
                  <div class="mini-slider"><span>عتبة الكلمة</span><b dir="ltr">-3.2</b></div>
                  <div class="mini-bar"><i /></div>
                </div>
              </div>
              <h3>الإدارة والبحث</h3>
              <p>معايرة الدقة وحوكمة البيانات</p>
            </article>
          </div>
        </section>

        {/* Section: 4-Step Loop */}
        <section class="land-sec" id="land-steps" aria-labelledby="land-steps-h">
          <div class="land-sec-head">
            <h2 id="land-steps-h">دورة التدخل</h2>
          </div>

          <div class="land-steps-grid">
            <div class="land-step">
              <span class="step-n">1</span>
              <h3>قراءة صوتية</h3>
              <p>محاذاة زمنية وتحليل أصوات الأطفال.</p>
            </div>
            <div class="land-step">
              <span class="step-n">2</span>
              <h3>تأكيد المعلم</h3>
              <p>سماع المقطع وتحديث المهارات بالمؤكَّد.</p>
            </div>
            <div class="land-step">
              <span class="step-n">3</span>
              <h3>جسر نبرة</h3>
              <p>تدريب عربي من كلمات الطالب.</p>
            </div>
            <div class="land-step">
              <span class="step-n">4</span>
              <h3>قياس الأثر</h3>
              <p>كلمات جديدة وإعادة قراءة الجملة.</p>
            </div>
          </div>
        </section>

        {/* Official Competition Footer */}
        <footer class="land-end">
          <div class="land-end-in">
            <div class="land-end-brand">
              <Art n="logo-mark" w={38} />
              <div>
                <b>نبرة · دعم القراءة العربية والدسلكسيا</b>
                <p>جائزة الابتكار بالذكاء الاصطناعي · الجمعية الكويتية للدسلكسيا (ADC 2026)</p>
              </div>
            </div>
            <div class="land-end-acts">
              <a class="btn land-btn-ghost sm" href="#/disclosure">التقنيات والنماذج</a>
              {signedIn ? (
                <a class="btn land-btn-sun sm" href="#/home">لوحة المعلم</a>
              ) : (
                <Btn class="land-btn-sun sm" onClick={demo}>دخول المنصة</Btn>
              )}
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
