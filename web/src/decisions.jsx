import { useEffect, useState } from "preact/hooks";
import { api } from "./api.js";
import { Art, ErrorBox, Icon, Skeleton, go } from "./ui.jsx";

export const LABEL = { review: "راجِع القراءة", letters: "راجِع الحروف", result: "نتيجة جديدة" };
const HINT = { review: "كلمات بانتظار قرارك", letters: "حروف بانتظار قرارك", result: "كلمات تحسّنت من المراجَعة" };

// relative time: the oldest decision is the first one to deal with
export const ago = (ts) => {
  const s = Math.max(0, Date.now() / 1000 - ts);
  const n = (v) => Math.floor(v).toLocaleString("ar");
  if (s < 90) return "الآن";
  if (s < 3600) return `قبل ${n(s / 60)} د`;
  if (s < 86400) return `قبل ${n(s / 3600)} س`;
  return `قبل ${n(s / 86400)} يوم`;
};

// the nav badge listens to this: any screen that resolves a decision announces it
export const refreshDecisions = () => window.dispatchEvent(new Event("nabrah:decisions"));

// first inbox item other than the one just handled (a finished decision is already gone server-side)
const nextOf = (d, skip) => (d.items || []).find((i) => i.session_id !== skip) || null;

export async function goNext(skip) {
  refreshDecisions();
  try {
    const n = nextOf(await api("/api/decisions"), skip);
    go(n ? n.target.replace(/^#\//, "") : "decisions");
  } catch { go("decisions"); }
}

// «التالي» when another decision waits, otherwise back to «القرارات»
export function NextBar({ sid }) {
  const [next, setNext] = useState(undefined);
  useEffect(() => {
    let live = true;
    refreshDecisions();
    api("/api/decisions").then((d) => live && setNext(nextOf(d, sid))).catch(() => live && setNext(null));
    return () => { live = false; };
  }, [sid]);
  if (next === undefined) return null;
  return <div class="row no-print"><a class="btn g sp" href={next ? next.target : "#/decisions"} data-next={next ? "1" : "0"}>{next ? "التالي" : "القرارات"}</a></div>;
}

export function Decisions() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const load = () => api("/api/decisions").then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    const f = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const items = data ? data.items : null;
  const waiting = data ? data.waiting_child : 0;

  return (
    <div class="body">
      <h2>القرارات</h2>
      <ErrorBox msg={err} retry={load} />
      {!items && !err && <Skeleton rows={3} />}
      {items && items.length === 0 && (
        <div class="empty"><Art n="empty-data" w={200} /><b>لا قرارات</b><a class="btn g" href="#/class">الصف</a></div>
      )}
      <div style="display:flex;flex-direction:column;gap:10px">
        {items && items.map((it) => (
          <a class="card row dec" href={it.target} key={`${it.type}:${it.session_id}`} data-type={it.type}>
            <b class="code">{it.student_id}</b>
            <span class={`tag ${it.type === "result" ? "" : "a"}`}>{LABEL[it.type]}</span>
            {(it.count > 0 || it.type === "result") && <span class="tag m" title={HINT[it.type]}>{it.type === "result" ? `${it.count}/${it.total}` : it.count}</span>}
            {it.data_origin === "demo" && <span class="tag p">بالغ / تجريبي</span>}
            <span class="muted sp">{ago(it.ts)}</span>
            <Icon n="next" s={20} />
          </a>
        ))}
      </div>
      {items && waiting > 0 && <a class="muted" href="#/class" style="align-self:flex-start">بانتظار الطفل {waiting.toLocaleString("ar")}</a>}
    </div>
  );
}
