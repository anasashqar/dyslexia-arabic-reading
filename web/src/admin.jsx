import { useState } from "preact/hooks";
import { api } from "./api.js";
import { Btn, ConfirmBtn, Fold, Who, nameOf, ok, toast, useLoad } from "./ui.jsx";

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
  const [data] = useLoad(() => api("/api/students"));
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState(0);

  const backup = async () => {
    try {
      const r = await api("/api/admin/backup");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "nabrah.db"; a.click();
      ok("نُزّلت النسخة الاحتياطية");
    } catch (e) { toast(e.message, true); }
  };
  const wipe = async () => {
    try { const r = await api(`/api/students/${code}`, { method: "DELETE" }); ok(`حُذف ${r.deleted} (${r.sessions} جلسة، ${r.recordings} تسجيل)`); setStep(0); setCode(""); setTyped(""); }
    catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body" style="max-width:560px">
      <h2>التصدير والحذف</h2>
      <div class="row"><Btn onClick={backup}>نسخة احتياطية</Btn></div>
      <Fold label="حذف بيانات طفل">
        {step === 0 && <div class="row"><select value={code} onChange={(e) => setCode(e.target.value)} aria-label="الرمز" style="width:auto"><option value="">اختر</option>{data && data.students.map((r) => <option value={r.code}>{nameOf(r.code, r.name)} · {r.code}</option>)}</select><button class="btn" disabled={!code} onClick={() => setStep(1)}>متابعة</button></div>}
        {step === 1 && <div class="row"><input type="text" style="width:140px" placeholder={`اكتب ${code}`} value={typed} onInput={(e) => setTyped(e.target.value)} aria-label="تأكيد" /><Btn disabled={typed !== code} title="اكتب الرمز للتأكيد" onClick={wipe}>حذف نهائي</Btn><button class="btn" onClick={() => setStep(0)}>إلغاء</button></div>}
      </Fold>
    </div>
  );
}

export function AdminDisclosure() {
  const [data] = useLoad(() => api("/api/disclosure"));
  return (
    <div class="body">
      <h2>الإفصاح</h2>
      <div class="card">
        {data && data.models_and_libraries.map((m) => (
          <details style="border-bottom:1px solid var(--line);padding:8px 0"><summary style="cursor:pointer;font-weight:600">{m.name}</summary><div class="muted" style="padding:6px 4px">{m.role}</div></details>
        ))}
      </div>
    </div>
  );
}
