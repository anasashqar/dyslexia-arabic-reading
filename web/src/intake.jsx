import { Icon } from "./ui.jsx";

// Early-screening primary grades (IDA / MTSS K–3 + Grade 4 bridge — descriptive, never diagnostic).
export const GRADES = ["روضة", "الأول", "الثاني", "الثالث", "الرابع"];

export const DIALECTS = [
  ["gulf", "خليجية"],
  ["other_arabic", "عربية أخرى"],
  ["bilingual", "ثنائي اللغة"],
];

export const SENSORY = [
  ["ok", "سليم"],
  ["unknown", "غير مفحوص"],
  ["concern", "ملاحظة"],
];

export const SCHOOLING = [
  ["regular", "منتظم"],
  ["disrupted", "انقطاع أو انتقال"],
];

export const TEACHER_FLAGS = [
  ["oral_gap", "يفهم شفهياً أكثر مما يقرأ"],
  ["letter_sound", "صعوبة في أصوات الحروف أو الحركات"],
  ["slow_guess", "بطء متقطع أو تخمين للكلمات"],
  ["avoidance", "تجنّب القراءة أو إرهاق سريع"],
  ["spelling", "أخطاء متكررة في الإملاء"],
];

export const EMPTY_INTAKE = () => ({
  home_dialect: "",
  vision_hearing: "unknown",
  schooling: "regular",
  family_history: false,
  speech_delay: false,
  teacher_flags: [],
  notes: "",
});

export const dialectLabel = (k) => (DIALECTS.find(([id]) => id === k) || ["", "غير محدد"])[1];
export const sensoryLabel = (k) => (SENSORY.find(([id]) => id === k) || ["", "غير مفحوص"])[1];
export const schoolingLabel = (k) => (SCHOOLING.find(([id]) => id === k) || ["", "منتظم"])[1];
export const flagLabel = (k) => (TEACHER_FLAGS.find(([id]) => id === k) || ["", k])[1];

export function PriorityTag({ screening }) {
  if (!screening) return null;
  const cls = screening.tier === "priority" ? "p" : screening.tier === "watch" ? "a" : screening.tier === "unmeasured" ? "m" : "";
  return <span class={`tag ${cls}`} title={screening.disclaimer || "مؤشر أولوية للمتابعة الصفّية وليس تشخيصاً"}>{screening.label}</span>;
}

function ChoiceRow({ label, value, options, onChange }) {
  return (
    <div class="intake-row">
      <span class="muted">{label}</span>
      <div class="row" role="group" aria-label={label}>
        {options.map(([k, t]) => (
          <button type="button" key={k} class={`btn sm ${value === k ? "sel" : ""}`} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>
        ))}
      </div>
    </div>
  );
}

export function IntakeFields({ value, onChange }) {
  const v = value || EMPTY_INTAKE();
  const set = (k, x) => onChange({ ...v, [k]: x });
  const toggleFlag = (f) => {
    const list = v.teacher_flags || [];
    set("teacher_flags", list.includes(f) ? list.filter((x) => x !== f) : [...list, f]);
  };

  return (
    <div class="intake-box" data-sec="intake-fields">
      <ChoiceRow label="اللهجة في البيت" value={v.home_dialect} options={DIALECTS} onChange={(x) => set("home_dialect", x)} />
      <ChoiceRow label="فحص السمع والبصر" value={v.vision_hearing} options={SENSORY} onChange={(x) => set("vision_hearing", x)} />
      <ChoiceRow label="انتظام التعليم" value={v.schooling} options={SCHOOLING} onChange={(x) => set("schooling", x)} />

      <div class="intake-row">
        <span class="muted">خلفية (اختياري)</span>
        <div class="row">
          <label class="chk"><input type="checkbox" checked={!!v.family_history} onChange={(e) => set("family_history", e.target.checked)} /><span>تاريخ عائلي لصعوبات قراءة</span></label>
          <label class="chk"><input type="checkbox" checked={!!v.speech_delay} onChange={(e) => set("speech_delay", e.target.checked)} /><span>تأخر نطق سابق</span></label>
        </div>
      </div>

      <div class="intake-row">
        <span class="muted">ملاحظة المعلم في الصف</span>
        <div class="row" role="group" aria-label="ملاحظة المعلم في الصف">
          {TEACHER_FLAGS.map(([k, t]) => {
            const on = (v.teacher_flags || []).includes(k);
            return (
              <button type="button" key={k} class={`btn sm ${on ? "sel" : ""}`} aria-pressed={on} onClick={() => toggleFlag(k)}>
                {on && <Icon n="chk" s={14} />} {t}
              </button>
            );
          })}
        </div>
      </div>

      <label>
        <span class="muted" style="font-size:0.86rem">ملاحظة مختصرة (اختياري)</span>
        <input type="text" maxLength={200} value={v.notes || ""} onInput={(e) => set("notes", e.target.value)} placeholder="مثال: يتفاعل جيداً شفهياً ويحتاج وقتاً إضافياً في القراءة" />
      </label>
    </div>
  );
}
