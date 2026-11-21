import { useState } from "preact/hooks";
import { api, session } from "./api.js";
import { clearLocalRooms } from "./classrooms_store.js";
import { refreshDecisions } from "./decisions.jsx";
import { Btn, ConfirmBtn, ErrorBox, Fold, Icon, Who, go, nameOf, num, ok, toast, useLoad } from "./ui.jsx";

const Err = ErrorBox;

export function AdminUsers() {
  const [data, , reload] = useLoad(() => api("/api/users"));
  const [email, setEmail] = useState("");
  const add = async () => { try { await api("/api/users", { method: "POST", body: { email } }); setEmail(""); ok("أُضيف المعلم"); reload(); } catch (e) { toast(e.message, true); } };
  const del = async (m) => { try { await api(`/api/users?email=${encodeURIComponent(m)}`, { method: "DELETE" }); ok("أُزيل المعلم"); reload(); } catch (e) { toast(e.message, true); } };
  return (
    <div class="body" style="max-width:560px">
      <h2>الحسابات</h2>
      <div class="row"><input type="email" dir="ltr" placeholder="إيميل المعلم" value={email} onInput={(e) => setEmail(e.target.value)} aria-label="الإيميل" style="flex:1" /><Btn class="g" disabled={!email.includes("@")} onClick={add}>إضافة</Btn></div>
      <div class="card fit">
        {data && data.admins.map((m) => <div class="row" style="padding:4px 0"><span dir="ltr">{m}</span><span class="tag p">مدير</span></div>)}
        {data && data.teachers.map((u) => <div class="row" style="padding:4px 0"><span dir="ltr">{u.email}</span><span class="tag">معلم</span><span class="sp"><ConfirmBtn onConfirm={() => del(u.email)}>حذف</ConfirmBtn></span></div>)}
        {data && data.teachers.length === 0 && <div class="muted">لا معلمين بعد</div>}
      </div>
    </div>
  );
}

export function AdminConsent() {
  const [data, , reload] = useLoad(() => api("/api/students"));
  const revoke = async (c) => { try { await api(`/api/students/${c}/consent`, { method: "DELETE" }); ok("سُحبت الموافقة"); reload(); } catch (e) { toast(e.message, true); } };
  const grant = async (c) => { try { await api(`/api/students/${c}/consent`, { method: "POST", body: { scopes: ["record", "store"] } }); ok("سُجّلت الموافقة"); reload(); } catch (e) { toast(e.message, true); } };
  const SC = { record: "صوت", store: "حفظ", research: "بحث", demo: "تجريبي" };
  return (
    <div class="body">
      <h2>الموافقات</h2>
      <div class="card scroll"><table><thead><tr><th>الطالب</th><th>النطاق</th><th>التاريخ</th><th /></tr></thead><tbody>
        {data && data.students.map((r) => (
          <tr><td><Who code={r.code} name={r.name} size="sm" /></td>
            <td>{r.consent ? r.consent_scopes.map((x) => <span class="tag" style="margin-inline-end:4px">{SC[x] || x}</span>) : <span class="tag a">ناقصة</span>}</td>
            <td>{r.consent_ts ? new Date(r.consent_ts * 1000).toLocaleDateString("ar") : "—"}</td>
            <td>{r.consent ? <ConfirmBtn class="btn sm" onConfirm={() => revoke(r.code)}>سحب</ConfirmBtn> : <button class="btn sm" onClick={() => grant(r.code)}>إكمال</button>}</td></tr>
        ))}
      </tbody></table></div>
    </div>
  );
}

export function AdminData() {
  const [data, , reloadStudents] = useLoad(() => api("/api/students"));
  const [stats, , reloadStats] = useLoad(() => api("/api/admin/stats"));
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState(0);
  const [resetWord, setResetWord] = useState("");
  const demo = (session.get() || {}).ws === "demo";

  const backup = async () => {
    try {
      const r = await api("/api/admin/backup");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "nabrah.db"; a.click();
      ok("نُزّلت النسخة الاحتياطية");
    } catch (e) { toast(e.message, true); }
  };
  const exportDataset = async () => {
    try {
      const r = await api("/api/export");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "nabrah_dataset.json"; a.click();
      ok("نُزّلت بيانات التدريب المجهّلة");
    } catch (e) { toast(e.message, true); }
  };
  const wipe = async () => {
    try { const r = await api(`/api/students/${code}`, { method: "DELETE" }); ok(`حُذف ${r.deleted} (${r.sessions} جلسة، ${r.recordings} تسجيل)`); setStep(0); setCode(""); setTyped(""); reloadStudents(); reloadStats(); }
    catch (e) { toast(e.message, true); }
  };
  const resetWorkspace = async () => {
    try {
      await api("/api/admin/reset-workspace", { method: "POST", body: { confirm: resetWord.trim() } });
      setResetWord("");
      ok(demo ? "أُعيد ضبط التجريبي على نظاف" : "صُفّرت المساحة على نظاف");
      reloadStudents();
      reloadStats();
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body" style="max-width:720px">
      <h2>التصدير والحذف</h2>

      {stats && (
        <div class="card" style="display:flex;flex-direction:column;gap:12px" data-sec="dataset-stats">
          <div class="row"><h3 class="sec">جاهزية البيانات للتدريب</h3><span class="tag m">{demo ? "تجريبي" : "حقيقي"}</span></div>
          <div class="stats3">
            <div class="stat3"><b>{num(stats.students)}</b><span>الطلاب</span></div>
            <div class="stat3"><b>{num(stats.intakes_completed)}</b><span>بطاقات البداية</span></div>
            <div class="stat3"><b>{num(stats.child_sessions)}</b><span>جلسات أطفال</span></div>
            <div class="stat3"><b>{num(stats.child_labels)}</b><span>وسوم أطفال</span></div>
          </div>
          <div class="row">
            <Btn class="g sm" onClick={exportDataset}>تصدير بيانات التدريب (JSON)</Btn>
            <Btn class="sm" onClick={backup}>نسخة احتياطية (SQLite)</Btn>
          </div>
        </div>
      )}

      {!stats && <div class="row"><Btn onClick={backup}>نسخة احتياطية</Btn></div>}

      <div class="card" style="display:flex;flex-direction:column;gap:12px">
        {!demo && (
          <Fold label="حذف بيانات طفل">
            {step === 0 && <div class="row"><select value={code} onChange={(e) => setCode(e.target.value)} aria-label="الرمز" style="width:auto"><option value="">اختر</option>{data && data.students.map((r) => <option value={r.code}>{nameOf(r.code, r.name)} · {r.code}</option>)}</select><button class="btn sm" disabled={!code} onClick={() => setStep(1)}>متابعة</button></div>}
            {step === 1 && <div class="row"><input type="text" style="width:140px" placeholder={`اكتب ${code}`} value={typed} onInput={(e) => setTyped(e.target.value)} aria-label="تأكيد" /><Btn class="sm" disabled={typed !== code} title="اكتب الرمز للتأكيد" onClick={wipe}>حذف نهائي</Btn><button class="btn sm" onClick={() => setStep(0)}>إلغاء</button></div>}
          </Fold>
        )}
        <Fold label="البدء على نظاف (تصفير المساحة)">
          <div class="row">
            <input type="text" style="width:160px" placeholder="اكتب: تصفير" value={resetWord} onInput={(e) => setResetWord(e.target.value)} aria-label="تأكيد التصفير" />
            <Btn class="a sm" disabled={resetWord.trim() !== "تصفير"} onClick={resetWorkspace}>تصفير الآن</Btn>
            <span class="muted" style="font-size:0.84rem">{demo ? "يمسح التجارب المتراكمة ويعيد بيانات العرض" : "يمسح كل الطلاب والتسجيلات ويبقي النصوص والحسابات"}</span>
          </div>
        </Fold>
      </div>
    </div>
  );
}

const PLAIN_DISCLOSURE = [
  {
    match: "ctc-forced-aligner",
    title: "تحديد توقيت الكلمات في الصوت",
    desc: "يطابق تسجيل الطفل مع نص القراءة ليحدد موضع كل كلمة ويلتقط الكلمات المتعثَّر فيها، ويبقى القرار النهائي للمعلم دائماً.",
  },
  {
    match: "Silero",
    title: "عزل فترات الصمت والتردد",
    desc: "يميّز بين التوقف الصامت والكلام أثناء القراءة لرصد التردد أو المحاولات المتكررة وعرضها للمعلم للاستماع والتأكيد.",
  },
  {
    match: "wav2vec2",
    title: "التعرّف على أصوات الحروف العربية",
    desc: "يحلّل المقاطع المشتبه بها صوتياً لتقريب ما نطقه الطفل ومساعدة المعلم على مراجعته بسرعة، دون إصدار حكم تلقائي.",
  },
  {
    match: "arabic-diacritizer",
    title: "تشكيل النص وتيسير القراءة",
    desc: "يضيف التشكيل المناسب على الكلمات الصعبة لتسهيل التدريب، مع إمكانية تعديل التشكيل يدوياً من قِبل المعلم.",
  },
  {
    match: "BKT",
    title: "تتبع تقدّم المهارات",
    desc: "يقدّر مستوى إتقان كل مهارة قرائية اعتماداً على الأخطاء التي يؤكدها المعلم فقط، وليس على تنبؤات النظام الآلية.",
  },
  {
    match: "ffmpeg",
    title: "تجهيز الصوت وتوحيد جودته",
    desc: "يحوّل تسجيل الميكروفون من المتصفح إلى صيغة صوتية واضحة وموحدة لتسهيل الاستماع والتحليل.",
  },
];

export function AdminDisclosure({ onReset }) {
  const [data] = useLoad("/api/disclosure");
  const isDemo = (session.get() || {}).ws === "demo";
  const items = (data && data.models_and_libraries ? data.models_and_libraries : [])
    .filter((m) => !/camel|areta/i.test(m.name || ""))
    .map((m) => {
      const plain = PLAIN_DISCLOSURE.find((p) => m.name.toLowerCase().includes(p.match.toLowerCase()));
      return {
        title: plain ? plain.title : m.role,
        tech: m.name,
      };
    });

  const clearDemo = async () => {
    try {
      await api("/api/reset", { method: "POST", body: {} });
      clearLocalRooms();
      ok("تم مسح البيانات التجريبية");
      refreshDecisions();
      go("home");
      if (onReset) onReset();
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body" style="max-width:720px">
      <h2>عن نبرة</h2>
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        <p style="margin:0">أداة مساعدة بيد مربي الصف لمتابعة دقة وطلاقة القراءة العربية وتوليد تدريب قصير من كلمات الطالب نفسه.</p>
        <span class="muted" style="font-size:0.86rem">القرار التربوي بيد المعلم دائماً — لا تشخيص ولا علاج.</span>
      </div>

      {items.length > 0 && (
        <div class="card" style="padding:8px 14px">
          <div class="muted" style="font-size:0.82rem;font-weight:700;padding:4px 0 6px">التقنيات والمكتبات المستخدمة</div>
          <table class="tbl">
            <tbody>
              {items.map((it) => (
                <tr key={it.tech}>
                  <td><b>{it.title}</b></td>
                  <td style="text-align:end"><span class="disc-tech" dir="ltr">{it.tech}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isDemo && (
        <div class="card row" style="padding:10px 14px">
          <span class="muted" style="font-size:0.88rem">إعادة المساحة التجريبية لحالة البداية</span>
          <span class="sp">
            <ConfirmBtn class="btn sm" confirmLabel="تأكيد المسح؟" onConfirm={clearDemo}>
              <Icon n="trash" s={15} /> مسح البيانات
            </ConfirmBtn>
          </span>
        </div>
      )}
    </div>
  );
}

/* ---------- texts library ---------- */
export function Library() {
  const [data, err, reload] = useLoad("/api/texts");
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [words, setWords] = useState(null);
  const [edit, setEdit] = useState(-1);

  const tashkeel = async () => { try { setWords((await api("/api/texts/tashkeel", { method: "POST", body: { text: body } })).words); } catch (e) { toast(e.message, true); } };
  const save = async () => {
    try {
      await api("/api/texts", { method: "POST", body: { title, body, tashkeel: words ? words.map((w) => w.tashkeel).join(" ") : null } });
      setAdding(false); setTitle(""); setBody(""); setWords(null); ok("حُفظ النص"); reload();
    } catch (e) { toast(e.message, true); }
  };
  const del = async (id) => { try { await api(`/api/texts/${id}`, { method: "DELETE" }); ok("حُذف النص"); reload(); } catch (e) { toast(e.message, true); } };

  return (
    <div class="body">
      <div class="row"><h2>النصوص</h2><button class="btn g sp" onClick={() => setAdding(!adding)}><Icon n="plus" s={18} /> نص</button></div>
      <Err msg={err} />
      {adding && (
        <div class="card" style="display:flex;flex-direction:column;gap:10px">
          <input type="text" placeholder="العنوان" value={title} onInput={(e) => setTitle(e.target.value)} aria-label="العنوان" />
          <textarea rows={3} value={body} onInput={(e) => { setBody(e.target.value); setWords(null); }} aria-label="النص" placeholder="الصق النص" />
          <div class="row"><Btn class="p" disabled={!body.trim()} onClick={tashkeel}>تشكيل</Btn></div>
          {words && (
            <div>
              <div class="big" style="font-size:1.6rem;line-height:2.2">
                {words.map((w, i) => edit === i
                  ? <input type="text" style="width:130px;font-size:1.2rem" value={w.tashkeel} autoFocus onInput={(e) => setWords(words.map((x, j) => j === i ? { ...x, tashkeel: e.target.value } : x))} onBlur={() => setEdit(-1)} />
                  : <button class="wchip" style="margin:2px" onClick={() => setEdit(i)}>{w.tashkeel}</button>)}
              </div>
              <div class="muted">اضغط كلمة لتصحيح تشكيلها</div>
            </div>
          )}
          <div class="row"><Btn class="g sp" disabled={!title.trim() || !body.trim()} title={title.trim() ? "" : "اكتب عنواناً"} onClick={save}>حفظ</Btn></div>
        </div>
      )}
      <div class="card scroll fit" style="padding:6px 12px"><table>
        <thead><tr><th>العنوان</th><th>الكلمات</th><th>الحالة</th><th>معاينة</th><th /></tr></thead>
        <tbody>
        {data && data.texts.map((t) => {
          const wc = (t.body || "").trim().split(/\s+/).filter(Boolean).length;
          const prev = (t.tashkeel || t.body || "").slice(0, 56);
          return (
            <tr key={t.id}>
              <td><b>{t.title}</b></td>
              <td>{wc}</td>
              <td><span class="tag">{t.level === "sample" ? "عينة" : t.tashkeel ? "مشكول" : "نص"}</span></td>
              <td class="muted" style="max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{prev}</td>
              <td><ConfirmBtn onConfirm={() => del(t.id)}>حذف</ConfirmBtn></td>
            </tr>
          );
        })}
      </tbody></table></div>
    </div>
  );
}
