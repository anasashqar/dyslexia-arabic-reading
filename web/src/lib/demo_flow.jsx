import { useState } from "preact/hooks";
import { api, session } from "./api.js";
import { Icon, go, toast } from "../components/ui.jsx";

const FLOW_KEY = "nabrah.demo.flow";

export function getDemoFlow() {
  try { return JSON.parse(sessionStorage.getItem(FLOW_KEY) || "{}"); } catch { return {}; }
}

export function setDemoFlow(patch) {
  const next = { ...getDemoFlow(), ...patch };
  try { sessionStorage.setItem(FLOW_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

export function clearDemoFlow() {
  try { sessionStorage.removeItem(FLOW_KEY); } catch { /* ignore */ }
}

export const DEMO_STEPS = [
  [1, "القراءة"],
  [2, "تأكيد المعلم"],
  [3, "التدريب الموجّه"],
  [4, "قياس الأثر"],
];

function ensureTeacherMode() {
  const cur = session.get();
  if (cur && cur.role === "child") session.exitChild();
}

export async function openDemoStep(step) {
  ensureTeacherMode();
  if (step === 1) {
    const tRes = await api("/api/texts");
    const list = (tRes && tRes.texts) || [];
    const sample = list.find((t) => (t.body || "").includes("ذهب سالم إلى المدرسة")) || list[0];
    await api("/api/students/c1/cancel-pending", { method: "POST", body: {} }).catch(() => {});
    const childTok = await api("/api/child-token", {
      method: "POST",
      body: { student_id: "c1", text_id: sample ? sample.id : null },
    });
    session.enterChild({ ...childTok, direct: true });
    go("child");
    return;
  }

  if (step === 2) {
    const { sid } = getDemoFlow();
    if (sid && sid !== "c3_inbox") {
      const okSession = await api(`/api/sessions/${sid}`).catch(() => null);
      if (okSession && okSession.session) {
        go(`review/${sid}`);
        return;
      }
    }
    const inbox = await api("/api/sessions/c1_inbox").catch(() => null);
    if (!inbox || !inbox.session) {
      await api("/api/cases/reading_01_errors/evaluate", {
        method: "POST",
        body: { student_id: "c1", session_id: "c1_inbox" },
      });
    }
    setDemoFlow({ sid: "c1_inbox", student: "c1" });
    go("review/c1_inbox");
    return;
  }

  if (step === 3) {
    const { sid, student } = getDemoFlow();
    if (sid && sid !== "c3_inbox") {
      const sess = await api(`/api/sessions/${sid}`).catch(() => null);
      const confirmed = ((sess && sess.session && sess.session.diagnostics) || []).filter((d) => d.confirmed === true);
      if (confirmed.length > 0) {
        const pr = await api(`/api/practice/${sid}`).catch(() => null);
        if (pr && Array.isArray(pr.items) && pr.items.length > 0) {
          const stu = student || sess.session.student_id || "c1";
          await api(`/api/students/${stu}/cancel-pending`, { method: "POST", body: {} }).catch(() => {});
          await api(`/api/sessions/${sid}/assign`, { method: "POST", body: { item_ids: null } });
          const childTok = await api("/api/child-token", { method: "POST", body: { student_id: stu, text_id: null } });
          session.enterChild({ ...childTok, direct: true });
          go("child");
          return;
        }
      }
    }
    await api("/api/students/c3/cancel-pending", { method: "POST", body: {} }).catch(() => {});
    await api("/api/sessions/c3_inbox/assign", { method: "POST", body: { item_ids: null } });
    setDemoFlow({ sid: "c3_inbox", student: "c3" });
    const childTok = await api("/api/child-token", { method: "POST", body: { student_id: "c3", text_id: null } });
    session.enterChild({ ...childTok, direct: true });
    go("child");
    return;
  }

  if (step === 4) {
    const { sid } = getDemoFlow();
    if (sid) {
      const sess = await api(`/api/sessions/${sid}`).catch(() => null);
      if (sess && Array.isArray(sess.rereads) && sess.rereads.length > 0) {
        go(`report/${sid}`);
        return;
      }
    }
    go("report/c4_inbox");
  }
}

export function DemoStepsBar({ active = 0 }) {
  const s = session.get();
  const [busyStep, setBusyStep] = useState(0);
  if (!s || s.ws !== "demo") return null;

  const jump = async (n) => {
    if (busyStep) return;
    setBusyStep(n);
    try { await openDemoStep(n); }
    catch (e) { toast(e.message || "تعذّر فتح الخطوة", true); }
    finally { setBusyStep(0); }
  };

  return (
    <div class="demo-strip no-print" role="navigation" aria-label="خطوات العرض">
      <div class="demo-strip-steps">
        {DEMO_STEPS.map(([n, label]) => (
          <button
            key={n}
            type="button"
            class={`demo-step-pill ${active === n ? "on" : ""}`}
            aria-current={active === n ? "step" : undefined}
            disabled={busyStep > 0}
            onClick={() => jump(n)}
          >
            <i class="demo-step-n">{n}</i>
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
