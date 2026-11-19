import { useState } from "preact/hooks";
import { api } from "./api.js";
import { goNext } from "./decisions.jsx";
import { Btn, ConfirmBtn, ErrorBox, ERR, Icon, Skeleton, ok, toast, useLoad } from "./ui.jsx";

const Err = ErrorBox;

/* ---------- Assign ---------- */
export function Assign({ sid }) {
  const [data, err] = useLoad(() => api(`/api/practice/${sid}`), [sid]);
  const [pick, setPick] = useState(null);
  if (err) return <div class="body"><Err msg={err} /></div>;
  if (!data) return <div class="body"><Skeleton rows={3} /></div>;
  const items = data.items || [];
  const chosen = pick || items.map((i) => i.item_id);
  const toggle = (id) => setPick(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const send = async () => {
    try { await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: chosen } }); ok(`أُسند ${chosen.length} ${chosen.length === 1 ? "كلمة" : "كلمات"} للتدريب`); await goNext(sid); }
    catch (e) { toast(e.message, true); }
  };
  return (
    <div class="body">
      <div class="row"><h2>التدريب</h2><span class="tag m">من الأخطاء المؤكَّدة فقط</span></div>
      {items.length === 0 && <div class="card muted">لا كلمات للتدريب. أكّد خطأً واحداً على الأقل.</div>}
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        {items.map((it) => (
          <label class="chk" key={it.item_id}><input type="checkbox" checked={chosen.includes(it.item_id)} onChange={() => toggle(it.item_id)} /><b style="font-size:1.2rem">{it.target_display || it.target}</b><span class="tag m">{ERR[it.error_type] || it.error_type}</span></label>
        ))}
      </div>
      <div class="row"><a class="btn" href={`#/review/${sid}`}>رجوع</a><Btn class="p sp" disabled={chosen.length === 0} title={chosen.length ? "" : "اختر كلمة واحدة على الأقل"} onClick={send}>إسناد</Btn></div>
    </div>
  );
}

/* ---------- Library ---------- */
export function Library() {
  const [data, err, reload] = useLoad(() => api("/api/texts"));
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
      <div class="card scroll fit"><table><tbody>
        {data && data.texts.map((t) => (
          <tr key={t.id}><td>{t.title}</td><td><span class="tag">{t.level === "sample" ? "عينة" : t.tashkeel ? "مشكول" : "نص"}</span></td><td><ConfirmBtn onConfirm={() => del(t.id)}>حذف</ConfirmBtn></td></tr>
        ))}
      </tbody></table></div>
    </div>
  );
}
