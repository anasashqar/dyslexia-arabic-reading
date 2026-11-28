import { useEffect, useState } from "preact/hooks";
import { api, session } from "../../lib/api.js";
import { refreshDecisions } from "../../components/decisions.jsx";
import { ConfirmBtn, ErrorBox, Icon, Skeleton, Btn, Who, go, nameOf, num, ok, rememberNames, toast, useLoad } from "../../components/ui.jsx";

// «تقييم»: launched from a student's profile or table row; scales cleanly to 30+ students via instant search.
const CARDS = [["read", "قراءة نص", "lines"], ["letters", "الحروف", "grid"]];
const LEVEL_CHIPS = ["الكل", "الأول", "الثاني", "الثالث", "الرابع", "مخترعة"];
const LEVEL_NAME = { "الكل": "الكل", "الأول": "الأول", "الثاني": "الثاني", "الثالث": "الثالث", "الرابع": "الرابع", "مخترعة": "كلمات غير حقيقية" };

export function Assess({ code }) {
  const [data, err, reload] = useLoad("/api/students");
  const [texts] = useLoad("/api/texts");
  const [stu, setStu] = useState(code || "");
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState(!code);
  const [kind, setKind] = useState("");
  const [textId, setTextId] = useState("");
  const [levelFilter, setLevelFilter] = useState("الكل");
  useEffect(() => { if (code) { setStu(code); setPicking(false); } }, [code]);
  const rows = data ? data.students : null;
  useEffect(() => { if (rows) rememberNames(rows); }, [data]);
  const me = rows && rows.find((r) => r.code === stu);
  useEffect(() => {
    if (me && me.grade && LEVEL_CHIPS.includes(me.grade)) setLevelFilter(me.grade);
    else setLevelFilter("الكل");
  }, [stu, me && me.grade]);
  const query = q.trim().toLowerCase();
  const filtered = rows ? rows.filter((r) => !query || nameOf(r.code, r.name).toLowerCase().includes(query) || (r.code || "").toLowerCase().includes(query)) : [];

  const lettersWaiting = !!(me && me.letters && me.letters.stage === "assigned");
  const taskWaiting = !!(me && me.latest && ["assigned", "practiced"].includes(me.latest.stage));
  useEffect(() => { setKind(lettersWaiting ? "letters" : taskWaiting ? "task" : ""); setTextId(""); }, [stu, lettersWaiting, taskWaiting]);

  const ready = !!me && me.consent && (kind === "letters" || kind === "task" || (kind === "read" && textId));
  const cancelPending = async () => {
    try {
      await api(`/api/students/${stu}/cancel-pending`, { method: "POST", body: {} });
      ok("أُلغيت المهمة المعلّقة");
      refreshDecisions();
      reload();
    } catch (e) { toast(e.message, true); }
  };
  const deliver = async () => {
    try {
      if (kind === "read" && (lettersWaiting || taskWaiting)) {
        await api(`/api/students/${stu}/cancel-pending`, { method: "POST", body: {} });
        refreshDecisions();
      }
      if (kind === "letters") await api("/api/probes/letters/assign", { method: "POST", body: { student_id: stu } });
      const r = await api("/api/child-token", { method: "POST", body: { student_id: stu, text_id: kind === "read" ? +textId : null } });
      session.enterChild(r);
      go("child");
    } catch (e) { toast(e.message, true); }
  };
  const cards = [...(taskWaiting ? [["task", me.latest.stage === "practiced" ? "إعادة قراءة" : "تدريب", "play"]] : []), ...CARDS];

  return (
    <div class="body" style="max-width:780px">
      <div class="row">
        <h2>تقييم</h2>
        {me && <a class="btn sm sp" href={`#/student/${me.code}`}>ملف الطالب</a>}
      </div>
      <ErrorBox msg={err} />
      {!rows && !err && <Skeleton rows={2} />}
      {rows && (
        <div class="card" style="display:flex;flex-direction:column;gap:16px">
          {me && !picking ? (
            <div class="row" style="padding-bottom:10px;border-bottom:1px solid var(--line)">
              <Who code={me.code} name={me.name} size="lg" />
              {me.grade && <span class="tag m">الصف {me.grade}</span>}
              <button type="button" class="link sp" onClick={() => setPicking(true)}>تغيير الطالب</button>
            </div>
          ) : (
            <div style="display:flex;flex-direction:column;gap:10px">
              <div class="row">
                <h3 class="sec">اختر الطالب</h3>
                {me && <button type="button" class="link sp" onClick={() => setPicking(false)}>إلغاء</button>}
              </div>
              {rows.length === 0 ? (
                <div class="empty"><b>لا طلاب بعد</b><a class="btn g" href="#/new"><Icon n="plus" s={18} /> إضافة طالب</a></div>
              ) : (
                <>
                  <div class="search-wrap">
                    <Icon n="search" s={16} />
                    <input type="search" value={q} onInput={(e) => setQ(e.target.value)} placeholder="ابحث باسم الطالب..." aria-label="بحث عن طالب" autoFocus />
                    {q && <button type="button" class="search-x" aria-label="مسح البحث" onClick={() => setQ("")}>×</button>}
                  </div>
                  <div class="stu-pick-list" role="group" aria-label="الطالب">
                    {filtered.slice(0, 12).map((r) => (
                      <button type="button" class={`stu-pick-row ${stu === r.code ? "sel" : ""}`} key={r.code} disabled={!r.consent}
                        title={r.consent ? "" : "موافقة ولي الأمر مطلوبة"} onClick={() => { setStu(r.code); setPicking(false); setQ(""); }}>
                        <Who code={r.code} name={r.name} size="sm" />
                        {r.grade && <span class="muted" style="font-size:0.82rem">الصف {r.grade}</span>}
                        {!r.consent && <span class="tag a sp">موافقة ناقصة</span>}
                      </button>
                    ))}
                    {filtered.length === 0 && <div class="muted" style="padding:10px 4px">لا طالب بهذا الاسم</div>}
                  </div>
                </>
              )}
            </div>
          )}

          {me && !picking && (
            <>
              <div>
                <div class="row" style="margin-bottom:8px">
                  <h3 class="sec">النوع</h3>
                  {(lettersWaiting || taskWaiting) && (
                    <ConfirmBtn class="link sp" confirmLabel="تأكيد الإلغاء؟" onConfirm={cancelPending}>إلغاء المعلّق</ConfirmBtn>
                  )}
                </div>
                <div class="kinds" role="group" aria-label="النوع">
                  {cards.map(([k, t, ic]) => (
                    <button class={`kind ${kind === k ? "sel" : ""}`} key={k} data-k={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                      <Icon n={ic} s={32} />
                      <b>{t}</b>
                      {k === "letters" && lettersWaiting && <span class="tag m">مسندة</span>}
                      {k === "task" && <span class="tag p">جاهز الآن</span>}
                    </button>
                  ))}
                </div>
              </div>

              {kind === "read" && texts && (
                <div>
                  <div class="row" style="margin-bottom:8px">
                    <h3 class="sec">النص</h3>
                    <a class="link sp" href="#/texts">إدارة النصوص</a>
                  </div>
                  <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px" role="group" aria-label="مستوى النص">
                    {LEVEL_CHIPS.map((lv) => {
                      const cnt = lv === "الكل" ? texts.texts.length : texts.texts.filter((t) => t.level === lv).length;
                      if (lv !== "الكل" && cnt === 0) return null;
                      return (
                        <button key={lv} type="button" class={`btn sm ${levelFilter === lv ? "p sel" : ""}`} aria-pressed={levelFilter === lv} onClick={() => setLevelFilter(lv)}>
                          {LEVEL_NAME[lv] || lv} ({num(cnt)})
                        </button>
                      );
                    })}
                  </div>
                  <div class="grid2" role="group" aria-label="النص">
                    {(levelFilter === "الكل" ? texts.texts : texts.texts.filter((t) => t.level === levelFilter)).map((t) => {
                      const wc = (t.body || "").trim().split(/\s+/).filter(Boolean).length;
                      const preview = (t.tashkeel || t.body || "").slice(0, 62);
                      const picked = String(textId) === String(t.id);
                      return (
                        <button class={`text-card ${picked ? "sel" : ""}`} key={t.id} aria-pressed={picked} onClick={() => setTextId(String(t.id))}>
                          <div class="row">
                            <b>{t.title}</b>
                            {t.level && t.level !== "sample" && <span class="tag">{LEVEL_NAME[t.level] || t.level}</span>}
                            <span class="tag m sp">{num(wc)} كلمة</span>
                          </div>
                          <span class="muted" style="font-size:0.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%">{preview}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div class="row" style="padding-top:6px">
                <Btn class="g lg" disabled={!ready} title={ready ? "" : "اختر النوع"} onClick={deliver}><Icon n="lock" s={22} /> سلّم للطفل</Btn>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
