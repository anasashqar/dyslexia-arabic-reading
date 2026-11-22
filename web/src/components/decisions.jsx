import { useEffect, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { go } from "./ui.jsx";

export const LABEL = { review: "راجِع القراءة", letters: "راجِع الحروف", result: "نتيجة جديدة" };
export const HINT = { review: "كلمات بانتظار قرارك", letters: "حروف بانتظار قرارك", result: "كلمات تحسّنت من المراجَعة" };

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
    go(n ? n.target.replace(/^#\//, "") : "home");
  } catch { go("home"); }
}

// «التالي» when another decision waits, otherwise back to «الرئيسية»
export function NextBar({ sid }) {
  const [next, setNext] = useState(undefined);
  useEffect(() => {
    let live = true;
    refreshDecisions();
    api("/api/decisions").then((d) => live && setNext(nextOf(d, sid))).catch(() => live && setNext(null));
    return () => { live = false; };
  }, [sid]);
  if (next === undefined) return null;
  return <div class="row no-print"><a class="btn g sp" href={next ? next.target : "#/home"} data-next={next ? "1" : "0"}>{next ? "التالي" : "الرئيسية"}</a></div>;
}
