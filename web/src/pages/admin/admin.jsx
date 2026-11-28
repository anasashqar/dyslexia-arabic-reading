import { useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { clearLocalRooms } from "../../lib/classrooms_store.js";
import { refreshDecisions } from "../../components/decisions.jsx";
import { Btn, ConfirmBtn, ErrorBox, Fold, Icon, Who, go, nameOf, num, ok, toast, useLoad } from "../../components/ui.jsx";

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
            <span class="muted" style="font-size:0.84rem">{demo ? "يعيد بيانات العرض" : "يمسح الطلاب والتسجيلات"}</span>
          </div>
        </Fold>
      </div>
    </div>
  );
}

const STACK_GROUPS = [
  { key: "runtime", title: "التشغيل الحي" },
  { key: "inhouse", title: "مبني داخل المشروع" },
  { key: "eval", title: "بيانات واختبارات فقط" },
];

const VERIFIED_STACK = [
  { category: "runtime", role: "محاذاة الكلمات", name: "ctc-forced-aligner (MMS-300M)" },
  { category: "runtime", role: "عزل التردد", name: "Silero VAD" },
  { category: "runtime", role: "أصوات الأطفال (النسخة 2)", name: "nabrah-ph-kids-v2-xlsr (FatimahEmadEldin/wav2vec2-xls-r-300m-iqraeval)" },
  { category: "runtime", role: "التشكيل الآلي", name: "arabic-diacritizer" },
  { category: "runtime", role: "تجهيز الصوت", name: "ffmpeg" },
  { category: "runtime", role: "تشغيل النماذج", name: "PyTorch / Transformers" },
  { category: "runtime", role: "الخادم والواجهة", name: "FastAPI · Uvicorn · Preact" },
  { category: "runtime", role: "النطق المرجعي", name: "edge-tts (ar-KW-NouraNeural)" },
  { category: "runtime", role: "الخطوط العربية", name: "IBM Plex Sans Arabic · Baloo Bhaijaan 2 · Noto Sans Arabic" },
  { category: "runtime", role: "الاستضافة", name: "Cloudflare Pages · Hugging Face Spaces" },
  { category: "inhouse", role: "تتبع الإتقان", name: "BKT (core/tracker.py)" },
  { category: "eval", role: "بيانات التدريب والتقييم", name: "ASMDD (CC0) · Abjad-Kids (MIT) · abdelmonemhatem · IqraEval · L2-KSU" },
  { category: "eval", role: "معايرة مقروئية النصوص", name: "CAMeL-Lab/BAREC (ACL 2025)" },
  { category: "eval", role: "مقارنة مرجعية", name: "Whisper · wav2vec2 الحر" },
];

export function AdminDisclosure({ onReset }) {
  const [data] = useLoad("/api/disclosure");
  const isDemo = (session.get() || {}).ws === "demo";
  const rows = (data && data.schema_version === 2 && Array.isArray(data.models_and_libraries))
    ? data.models_and_libraries
    : VERIFIED_STACK;

  const clearDemo = async () => {
    try {
      await api("/api/reset", { method: "POST", body: {} });
      clearLocalRooms();
      ok("تم المسح");
      refreshDecisions();
      go("home");
      if (onReset) onReset();
    } catch (e) { toast(e.message, true); }
  };

  return (
    <div class="body" style="max-width:740px">
      <div class="row">
        <h2>التقنيات والنماذج</h2>
      </div>

      {STACK_GROUPS.map((grp) => {
        const list = rows.filter((x) => (x.category || "runtime") === grp.key);
        if (!list.length) return null;
        return (
          <div class="card" key={grp.key} style="padding:10px 14px 6px">
            <h3 class="sec" style="margin-bottom:6px">{grp.title}</h3>
            <table class="tbl">
              <tbody>
                {list.map((it) => (
                  <tr key={it.name}>
                    <td><b>{it.role}</b></td>
                    <td style="text-align:end"><span class="disc-tech" dir="ltr">{it.name}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}

      {isDemo && (
        <div class="card row" style="padding:10px 14px">
          <b>البيانات التجريبية</b>
          <span class="sp">
            <ConfirmBtn class="btn sm" confirmLabel="تأكيد المسح؟" onConfirm={clearDemo}>
              <Icon n="trash" s={15} /> مسح
            </ConfirmBtn>
          </span>
        </div>
      )}
    </div>
  );
}

/* ---------- texts library (research-leveled Grades 1-4 + EGRA Pseudowords) ---------- */
const TEXT_LEVELS = ["الكل", "الأول", "الثاني", "الثالث", "الرابع", "مخترعة"];
const LEVEL_LABEL = { "الكل": "الكل", "الأول": "الأول", "الثاني": "الثاني", "الثالث": "الثالث", "الرابع": "الرابع", "مخترعة": "كلمات غير حقيقية", "sample": "عينة", "custom": "مخصّص" };

export function Library() {
  const [data, err, reload] = useLoad("/api/texts");
  const isDemo = (session.get() || {}).ws === "demo";
  const [filter, setFilter] = useState("الكل");
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState("الثاني");
  const [body, setBody] = useState("");
  const [words, setWords] = useState(null);
  const [edit, setEdit] = useState(-1);

  const tashkeel = async () => { try { setWords((await api("/api/texts/tashkeel", { method: "POST", body: { text: body } })).words); } catch (e) { toast(e.message, true); } };
  const save = async () => {
    try {
      await api("/api/texts", { method: "POST", body: { title, body, level, tashkeel: words ? words.map((w) => w.tashkeel).join(" ") : null } });
      setAdding(false); setTitle(""); setBody(""); setWords(null); ok("حُفظ النص"); reload();
    } catch (e) { toast(e.message, true); }
  };
  const del = async (id) => { try { await api(`/api/texts/${id}`, { method: "DELETE" }); ok("حُذف النص"); reload(); } catch (e) { toast(e.message, true); } };

const LEVEL_ORDER = { "الأول": 1, "الثاني": 2, "الثالث": 3, "الرابع": 4, "مخترعة": 5, "custom": 6, "sample": 7 };

  const allTexts = ((data && data.texts) || []).slice().sort((a, b) => {
    const la = LEVEL_ORDER[a.level] ?? 9;
    const lb = LEVEL_ORDER[b.level] ?? 9;
    if (la !== lb) return la - lb;
    const wa = (a.body || "").trim().split(/\s+/).filter(Boolean).length;
    const wb = (b.body || "").trim().split(/\s+/).filter(Boolean).length;
    return wa - wb;
  });
  const shown = filter === "الكل" ? allTexts : allTexts.filter((t) => t.level === filter);

  return (
    <div class="body">
      <div class="row">
        <h2>النصوص</h2>
        <span class="tag m">{num(allTexts.length)} نصاً</span>
        <button class="btn g sp" onClick={() => setAdding(!adding)}><Icon n="plus" s={18} /> نص</button>
      </div>
      <Err msg={err} />

      {/* Fast grade-level filter chips */}
      <div class="row" style="gap:6px;flex-wrap:wrap" role="group" aria-label="تصفية حسب الصف">
        {TEXT_LEVELS.map((lv) => {
          const cnt = lv === "الكل" ? allTexts.length : allTexts.filter((t) => t.level === lv).length;
          return (
            <button key={lv} type="button" class={`btn sm ${filter === lv ? "p sel" : ""}`} aria-pressed={filter === lv} onClick={() => setFilter(lv)}>
              {LEVEL_LABEL[lv] || lv} ({num(cnt)})
            </button>
          );
        })}
      </div>

      {adding && (
        <div class="card" style="display:flex;flex-direction:column;gap:10px">
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <input type="text" style="flex:1;min-width:200px" placeholder="العنوان" value={title} onInput={(e) => setTitle(e.target.value)} aria-label="العنوان" />
            <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="المستوى">
              {["الأول", "الثاني", "الثالث", "الرابع", "مخترعة", "custom"].map((lv) => (
                <option key={lv} value={lv}>{LEVEL_LABEL[lv] || lv}</option>
              ))}
            </select>
          </div>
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
      <div class="card scroll fit" style="padding:4px 12px"><table>
        <thead><tr><th>العنوان</th><th>الصف</th><th>الكلمات</th><th>المصدر</th><th>معاينة</th>{!isDemo && <th />}</tr></thead>
        <tbody>
        {shown.map((t) => {
          const wc = (t.body || "").trim().split(/\s+/).filter(Boolean).length;
          const prev = (t.tashkeel || t.body || "").slice(0, 56);
          const src = (t.source || "مخصّص").replace(/\s*\(CC-BY-SA 4\.0\)/, "");
          const canDel = !isDemo || Number(t.id) > 18;
          return (
            <tr key={t.id}>
              <td style="font-weight:600">{t.title}</td>
              <td class="muted">{LEVEL_LABEL[t.level] || t.level || "نص"}</td>
              <td class="muted">{num(wc)}</td>
              <td class="muted" style="font-size:0.82rem;white-space:nowrap">{src}</td>
              <td class="muted" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{prev}</td>
              {!isDemo && (
                <td style="text-align:end">
                  {canDel && (
                    <ConfirmBtn class="btn sm ico muted-act" confirmLabel="تأكيد؟" aria-label="حذف" title="حذف" onConfirm={() => del(t.id)}>
                      <Icon n="trash" s={15} />
                    </ConfirmBtn>
                  )}
                </td>
              )}
            </tr>
          );
        })}
      </tbody></table></div>
    </div>
  );
}
