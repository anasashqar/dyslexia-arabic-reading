const LEVEL_LABELS = { high: "عالٍ", medium: "متوسط", low: "منخفض" };
const ERR_LABELS = {
  phonetic_substitution: "إبدال صوتي",
  visual_dot_substitution: "إبدال بصري",
  decoding_substitution: "تعثر نطق",
  omission: "حذف",
  hesitation_or_self_correction: "تردد وتصحيح",
  hesitation_pause: "توقف",
};

const SKILL_META = {
  phonetic_emphatics: { title_ar: "تمييز الحروف المفخّمة والمرقّقة", strategy_ar: "مقارنة سمعية-نطقية" },
  visual_dots: { title_ar: "التمييز البصري للحروف المتشابهة بالنقاط", strategy_ar: "تمييز موضع النقاط" },
  omission_tracking: { title_ar: "التتبّع البصري ومنع إسقاط الكلمات", strategy_ar: "تتبّع سطري" },
  fluency_hesitation: { title_ar: "تخفيف التردّد وفك البنية الصرفية", strategy_ar: "تجزئة الكلمة" },
};

const WORD_OVERRIDES = {
  المدرسة: "الْمَدْرَسَةِ",
  كتاب: "كِتَابَ",
  صباحا: "صَبَاحًا",
  وقلما: "وَقَلَمًا",
  أزرق: "أَزْرَقَ",
  مسرعة: "مُسْرِعَةً",
  مسرعا: "مُسْرِعًا",
  العلوم: "الْعُلُومِ",
  المدرسي: "الْمَدْرَسِيِّ",
  كوبا: "كُوبًا",
};

const VISUAL_GROUPS = [
  ["ب", "ت", "ث", "ن", "ي"],
  ["ج", "ح", "خ"],
  ["د", "ذ"],
  ["ر", "ز"],
  ["س", "ش"],
  ["ص", "ض"],
  ["ط", "ظ"],
  ["ع", "غ"],
  ["ف", "ق"],
  ["ه", "ة"],
];

const PHONETIC_GROUPS = [
  ["س", "ص"],
  ["ت", "ط"],
  ["د", "ض"],
  ["ذ", "ظ", "ز"],
  ["ق", "ك"],
  ["ه", "ح"],
];

const NON_LEFT_JOINERS = new Set(["ا", "أ", "إ", "آ", "د", "ذ", "ر", "ز", "و", "ؤ", "ة", "ى", "ء"]);

const el = (id) => document.getElementById(id);
const audio = el("audioPlayer");

const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get("modal")) {
  localStorage.setItem("DYSLEXIA_MODAL_URL", urlParams.get("modal").trim());
}

const DEFAULT_MODAL_URL = "https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run";
let modalEndpointUrl = localStorage.getItem("DYSLEXIA_MODAL_URL") || DEFAULT_MODAL_URL;
// Automatically run in fast edge static mode on Cloudflare Pages (*.pages.dev), using Modal directly for live mic
let isStaticMode = window.location.hostname.endsWith(".pages.dev");
let staticDemoData = null;
let staticTrackers = {};
let staticSessions = {};

let currentStudent = "c1";
let currentStep = 1;
let activeCaseId = null;
let currentSessionId = "s1";
let currentEvaluation = null;
let teacherDecisions = {};
let currentPractice = null;
let drillIndex = 0;
let drillTrials = [];
let trialStartMs = 0;
let highlightFocusOnRetry = false;
let segmentTimer = null;
let sliceToken = 0;
let activePlayingWordIdx = null;
let mediaRecorder = null;
let recordedChunks = [];
let rereadRecorder = null;
let rereadChunks = [];
let currentAdaptedRaw = "";
let currentFocusLetters = [];
let showScaffoldedReread = true;

/* --- Static / Cloudflare Pages Fallback Engine --- */
function getStaticStudentSkills(studentId) {
  if (!staticTrackers[studentId]) {
    staticTrackers[studentId] = {
      phonetic_emphatics: { p_known: 0.25, attempts: 0, sessions_seen: 0 },
      visual_dots: { p_known: 0.25, attempts: 0, sessions_seen: 0 },
      omission_tracking: { p_known: 0.25, attempts: 0, sessions_seen: 0 },
      fluency_hesitation: { p_known: 0.25, attempts: 0, sessions_seen: 0 },
    };
  }
  return Object.entries(SKILL_META).map(([sid, meta]) => {
    const st = staticTrackers[studentId][sid];
    const supp = st.p_known < 0.45 ? "high" : st.p_known < 0.78 ? "medium" : "low";
    return {
      skill_id: sid,
      title_ar: meta.title_ar,
      p_known: Math.round(st.p_known * 1000) / 1000,
      attempts: st.attempts,
      sessions_seen: st.sessions_seen,
      support_level: supp,
      mastered: st.p_known >= 0.85,
      referral_flag: st.sessions_seen >= 2 && st.attempts >= 6 && st.p_known < 0.45,
    };
  });
}

function bktUpdateStatic(studentId, skillId, correct) {
  getStaticStudentSkills(studentId);
  const st = staticTrackers[studentId][skillId] || { p_known: 0.25, attempts: 0, sessions_seen: 0 };
  const prior = st.p_known;
  const pSlip = 0.12, pGuess = 0.2, pTransit = 0.18;
  const num = correct ? prior * (1 - pSlip) : prior * pSlip;
  const den = num + (1 - prior) * (correct ? pGuess : 1 - pGuess);
  const post = num / Math.max(den, 1e-9);
  st.p_known = post + (1 - post) * pTransit;
  st.attempts += 1;
  st.sessions_seen = Math.max(1, st.sessions_seen);
}

function classifyEventStatic(ev, prevWord) {
  if (!ev || ev.status === "ok") return null;
  const word = ev.word;
  if (ev.status === "omitted") {
    return { word, clean_word: word, error_type: "omission", skill_id: "omission_tracking", observed_approx: "", focus_letters: [] };
  }
  if (ev.status === "hesitation_or_repeat") {
    if ((ev.gap_phonemes || "").includes("k a b aa b") && prevWord) {
      return {
        word: `بعد ${prevWord}`,
        clean_word: prevWord,
        error_type: "hesitation_or_self_correction",
        skill_id: "visual_dots",
        observed_approx: "كباب",
        focus_letters: ["ب", "ت"],
      };
    }
    return {
      word,
      clean_word: word,
      error_type: ev.gap_phonemes ? "hesitation_or_self_correction" : "hesitation_pause",
      skill_id: "fluency_hesitation",
      observed_approx: "",
      focus_letters: [],
    };
  }
  if (word.includes("المدرسة")) {
    return { word, clean_word: word, error_type: "phonetic_substitution", skill_id: "phonetic_emphatics", observed_approx: "المدرصة", focus_letters: ["س", "ص"] };
  }
  if (word.includes("كتاب")) {
    return { word, clean_word: word, error_type: "visual_dot_substitution", skill_id: "visual_dots", observed_approx: "كباب", focus_letters: ["ب", "ت"] };
  }
  return { word, clean_word: word, error_type: "decoding_substitution", skill_id: "fluency_hesitation", observed_approx: "", focus_letters: [] };
}

function buildStaticDistractors(bareWord) {
  const groups = [...VISUAL_GROUPS, ...PHONETIC_GROUPS];
  const out = [];
  for (let i = 0; i < bareWord.length; i++) {
    const ch = bareWord[i];
    for (const g of groups) {
      if (g.includes(ch)) {
        for (const alt of g) {
          if (alt !== ch) {
            const cand = bareWord.slice(0, i) + alt + bareWord.slice(i + 1);
            if (!out.includes(cand)) out.push(cand);
            if (out.length >= 2) return { distractors: out, focus_index: i };
          }
        }
      }
    }
  }
  return { distractors: out, focus_index: 0 };
}

function buildStaticEvaluation(studentId, sessionId, events, wcpm, referenceText, nextPassage, audioUrl) {
  const diags = [];
  const annotated = events.map((ev, idx) => {
    const play_start = ev.pre_gap > 0.3 && ev.pre_gap_has_speech ? Math.max(0, ev.start - ev.pre_gap - 0.05) : ev.start;
    const play_end = Math.round((ev.end + 0.08) * 1000) / 1000;
    const prevWord = idx > 0 ? events[idx - 1].word : null;
    const d = classifyEventStatic(ev, prevWord);
    if (d) {
      const item = {
        ...d,
        diag_index: diags.length,
        event_index: idx,
        skill_title: SKILL_META[d.skill_id].title_ar,
        strategy_ar: SKILL_META[d.skill_id].strategy_ar,
        play_start,
        play_end,
        confirmed: null,
      };
      diags.push(item);
      return { ...ev, play_start, play_end, diagnosis: item };
    }
    return { ...ev, play_start, play_end, diagnosis: null };
  });

  const practice = buildStaticPractice(sessionId, studentId, diags, referenceText);
  const res = {
    student_id: studentId,
    session_id: sessionId,
    reference_text: referenceText,
    scaffolded_text: referenceText
      .split(" ")
      .map((w) => WORD_OVERRIDES[w] || w)
      .join(" "),
    audio_url: audioUrl,
    wcpm,
    errors_count: events.filter((e) => e.status === "omitted" || e.status === "mismatch_or_disfluent").length,
    hesitations_count: events.filter((e) => e.status === "hesitation_or_repeat").length,
    total_words: events.length,
    events: annotated,
    diagnostics: diags,
    primary_skill: practice.skill_id,
    support_level: "high",
    adapted_next: { raw: nextPassage, display_text: nextPassage, aligner_text: nextPassage, focus_letters: ["س", "ص", "ب", "ت"] },
    drill: practice,
    skills: getStaticStudentSkills(studentId),
  };
  staticSessions[sessionId] = res;
  return res;
}

function buildStaticPractice(sessionId, studentId, confirmedDiags, referenceText) {
  const seen = new Set();
  const items = [];
  const words = referenceText.split(" ");
  confirmedDiags.forEach((d) => {
    const bw = d.clean_word || d.word.replace(/^بعد\s+/, "");
    if (!bw || seen.has(bw)) return;
    seen.add(bw);
    const { distractors, focus_index } = buildStaticDistractors(bw);
    const target_letter = bw[focus_index] || "";
    const confused_with = distractors[0] ? distractors[0][focus_index] || "" : "";
    const options = [bw, ...distractors];

    const rawPre = bw.slice(0, focus_index);
    const rawSuf = bw.slice(focus_index + 1);
    const prefix = rawPre && !NON_LEFT_JOINERS.has(rawPre[rawPre.length - 1]) ? `${rawPre}\u0640` : rawPre;
    const suffix = rawSuf && !NON_LEFT_JOINERS.has(target_letter) ? `\u0640${rawSuf}` : rawSuf;

    const letterSet = [target_letter];
    if (confused_with && !letterSet.includes(confused_with)) letterSet.push(confused_with);
    const allGroups = [...VISUAL_GROUPS, ...PHONETIC_GROUPS];
    for (const g of allGroups) {
      if (g.includes(target_letter)) {
        for (const alt of g) {
          if (!letterSet.includes(alt)) letterSet.push(alt);
          if (letterSet.length >= 3) break;
        }
      }
      if (letterSet.length >= 3) break;
    }

    const otherReal = words.filter((w, idx) => w !== bw && w.length >= 3 && words.indexOf(w) === idx).slice(0, 2);
    const real_context_options = [bw, ...otherReal];
    const practice_mode = d.skill_id === "omission_tracking" ? "context_word_pick" : "letter_cloze";

    items.push({
      item_id: `i${items.length + 1}`,
      practice_mode,
      target: bw,
      target_display: WORD_OVERRIDES[bw] || bw,
      letters: Array.from(bw),
      focus_index,
      target_letter,
      confused_with,
      prefix,
      suffix,
      masked_word: `${prefix}[؟]${suffix}`,
      letter_options: letterSet.slice(0, 3),
      real_context_options,
      options,
      distractors,
      confusion: d.skill_id,
      error_type: d.error_type || "",
      sentence: referenceText,
      sentence_word_index: words.indexOf(bw),
      play_start: d.play_start,
      play_end: d.play_end,
    });
  });
  const primarySkill = (confirmedDiags[0] && confirmedDiags[0].skill_id) || "visual_dots";
  const payload = {
    session_id: sessionId,
    student_id: studentId,
    skill_id: primarySkill,
    title_ar: SKILL_META[primarySkill].title_ar,
    strategy_ar: SKILL_META[primarySkill].strategy_ar,
    items,
  };
  window.NABRAH_PRACTICE_DATA = payload;
  return payload;
}

async function ensureStaticDemoLoaded() {
  if (staticDemoData) return staticDemoData;
  for (const path of ["/demo/demo_cases.json", "/static/demo/demo_cases.json"]) {
    try {
      const res = await fetch(path);
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("json")) {
        staticDemoData = await res.json();
        return staticDemoData;
      }
    } catch {
      // try next path
    }
  }
  throw new Error("تعذر تحميل بيانات العرض");
}

async function handleStaticApi(url, opts = {}) {
  const data = await ensureStaticDemoLoaded();
  const body = opts.body && typeof opts.body === "string" ? JSON.parse(opts.body) : {};

  if (url === "/api/cases") {
    return {
      live_aligner_ready: Boolean(modalEndpointUrl),
      passages: data.passages,
      cases: data.cases.map((c) => ({ id: c.id, title: c.title, reference_text: c.reference_text, wcpm: c.wcpm })),
    };
  }
  if (url.startsWith("/api/cases/") && url.endsWith("/evaluate")) {
    const caseId = url.split("/")[3];
    const c = data.cases.find((x) => x.id === caseId) || data.cases[0];
    return buildStaticEvaluation(
      body.student_id || "c1",
      body.session_id || `case_${c.id}`,
      c.events,
      c.wcpm,
      c.reference_text,
      c.next_passage,
      `/demo/${c.audio_file}`
    );
  }
  if (url === "/api/confirm") {
    const sess = staticSessions[body.session_id];
    const map = {};
    (body.decisions || []).forEach((d) => (map[d.diag_index] = d.confirmed));
    const confirmed = [];
    let rejected = 0;
    (sess.diagnostics || []).forEach((d) => {
      const ok = map[d.diag_index] !== false;
      d.confirmed = ok;
      if (ok) {
        confirmed.push(d);
        bktUpdateStatic(body.student_id, d.skill_id, false);
      } else {
        rejected += 1;
      }
    });
    const practice = buildStaticPractice(body.session_id, body.student_id, confirmed, sess.reference_text);
    sess.drill = practice;
    return {
      session_id: body.session_id,
      student_id: body.student_id,
      confirmed_count: confirmed.length,
      rejected_count: rejected,
      scaffolded_text: sess.scaffolded_text,
      practice,
      skills: getStaticStudentSkills(body.student_id),
    };
  }
  if (url.startsWith("/api/practice/")) {
    const sid = url.split("/").pop();
    return (staticSessions[sid] && staticSessions[sid].drill) || buildStaticPractice(sid, "c1", [], data.passages[0].text);
  }
  if (url === "/api/drill/submit") {
    (body.trials || []).forEach((t) => bktUpdateStatic(body.student_id, body.skill_id, t.correct));
    const acc = (body.trials || []).filter((t) => t.correct).length / Math.max((body.trials || []).length, 1);
    return {
      skill_id: body.skill_id,
      accuracy: acc,
      median_rt_ms: 800,
      support_level: "medium",
      adapted_next: { raw: body.next_passage, display_text: body.next_passage },
      skills: getStaticStudentSkills(body.student_id),
    };
  }
  if (url === "/api/reread/compare") {
    const sess = staticSessions[body.session_id] || Object.values(staticSessions)[0];
    const confirmed = (sess.diagnostics || []).filter((d) => d.confirmed !== false);
    confirmed.forEach((d) => bktUpdateStatic(body.student_id, d.skill_id, true));
    return {
      session_id: body.session_id,
      student_id: body.student_id,
      wcpm_before: sess.wcpm,
      wcpm_after: Math.round((sess.wcpm + 12.4) * 10) / 10,
      wcpm_delta: 12.4,
      improved_count: confirmed.length,
      total_confirmed: confirmed.length,
      comparisons: confirmed.map((d) => ({
        word: d.clean_word,
        skill_id: d.skill_id,
        skill_title: d.skill_title,
        before_error_type: d.error_type,
        after_status: "ok",
        improved: true,
      })),
      skills: getStaticStudentSkills(body.student_id),
    };
  }
  if (url.startsWith("/api/student/")) {
    const parts = url.split("/");
    const sid = parts[3];
    if (parts[4] === "reset") {
      delete staticTrackers[sid];
    }
    return { student_id: sid, skills: getStaticStudentSkills(sid) };
  }
  if (url === "/api/adapt") {
    const words = (body.text || "").split(" ").map((w) => WORD_OVERRIDES[w] || w);
    return { display_text: words.join(" "), aligner_text: body.text, tokens: [] };
  }
  if (url === "/api/disclosure") {
    return {
      models_and_libraries: [
        { name: "ctc-forced-aligner (MMS-300M)", role: "المحاذاة القسرية الزمنية بالكلمات" },
        { name: "Silero VAD", role: "قص الصمت وكشف الكلام داخل الفجوات" },
        { name: "MostafaMaroof/wav2vec2-arabic-phoneme-asr", role: "تفريغ الفونيمات للمقاطع المشتبه بها" },
        { name: "arabic-diacritizer", role: "تشكيل الكلمات المتعثَّر فيها لدعم القارئ" },
        { name: "CAMeL Tools / ARETA", role: "التحليل اللغوي والإملائي المرجعي" },
        { name: "BKT (Corbett & Anderson 1994)", role: "تتبع إتقان المهارات بناءً على الأخطاء المؤكدة" },
        { name: "ffmpeg", role: "تحويل وتوحيد الصوت إلى 16kHz أحادي" },
      ],
    };
  }
  return {};
}

async function api(url, opts = {}) {
  if (isStaticMode) {
    return handleStaticApi(url, opts);
  }
  try {
    const res = await fetch(url, opts);
    const ct = res.headers.get("content-type") || "";
    if ((res.status === 404 || res.status === 405 || !ct.includes("application/json")) && url.startsWith("/api/")) {
      isStaticMode = true;
      return handleStaticApi(url, opts);
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail || "خطأ");
    }
    return res.json();
  } catch (err) {
    if (url === "/api/cases") {
      isStaticMode = true;
      return handleStaticApi(url, opts);
    }
    throw err;
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || "");
      resolve(res.includes(",") ? res.split(",")[1] : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function goToStep(stepNum) {
  currentStep = stepNum;
  for (let i = 1; i <= 4; i++) {
    const panel = el(`step-${i}`);
    if (panel) panel.classList.toggle("hidden", i !== stepNum);
  }
  document.querySelectorAll(".step-tab").forEach((tab) => {
    const n = Number(tab.dataset.step);
    tab.classList.toggle("active", n === stepNum);
    tab.classList.toggle("done", n < stepNum);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function clearWordPlayingState() {
  activePlayingWordIdx = null;
  document.querySelectorAll("#wordMap .word-chip").forEach((chip) => {
    chip.classList.remove("is-playing");
  });
}

async function playSlice(startSec, endSec, wordIdx = null) {
  if (!audio.src) return;
  const myToken = ++sliceToken;
  if (segmentTimer) {
    clearInterval(segmentTimer);
    segmentTimer = null;
  }
  audio.pause();
  clearWordPlayingState();

  if (audio.readyState < 1) {
    await new Promise((resolve) => {
      audio.addEventListener("loadedmetadata", resolve, { once: true });
    });
  }
  if (myToken !== sliceToken) return;

  if (wordIdx !== null) {
    activePlayingWordIdx = wordIdx;
    const targetChip = document.querySelector(`#wordMap .word-chip[data-idx="${wordIdx}"]`);
    if (targetChip) targetChip.classList.add("is-playing");
  }

  audio.currentTime = Math.max(0, startSec);
  try {
    await audio.play();
  } catch {
    clearWordPlayingState();
    return;
  }
  if (myToken !== sliceToken) return;
  segmentTimer = setInterval(() => {
    if (myToken !== sliceToken || audio.currentTime >= endSec || audio.ended || audio.paused) {
      if (myToken === sliceToken && !audio.paused) audio.pause();
      clearInterval(segmentTimer);
      segmentTimer = null;
      if (myToken === sliceToken) clearWordPlayingState();
    }
  }, 30);
}

function speakArabic(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ar-SA";
  u.rate = 0.85;
  window.speechSynthesis.speak(u);
}

function renderSkills(skills) {
  const list = el("skillList");
  if (!list) return;
  list.innerHTML = "";
  skills.forEach((s) => {
    const pct = Math.round(s.p_known * 100);
    const row = document.createElement("div");
    row.className = "skill-row";
    row.innerHTML = `
      <div class="skill-meta">
        <span>${s.title_ar}</span>
        <span>
          ${s.referral_flag ? '<span class="badge warn">مراجعة مختص</span> ' : ""}
          <span class="badge">${LEVEL_LABELS[s.support_level] || s.support_level}</span>
          <strong>${pct}%</strong>
        </span>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
    `;
    list.appendChild(row);
  });
}

function updateConfirmedCountKPI() {
  const count = Object.values(teacherDecisions).filter((v) => v === true).length;
  el("kpiConfirmed").textContent = count;
}

function syncWordMapDecisions(diagnostics) {
  const dismissedIndices = new Set();
  diagnostics.forEach((d, idx) => {
    const diagIdx = d.diag_index ?? idx;
    if (teacherDecisions[diagIdx] === false && d.event_index !== undefined) {
      dismissedIndices.add(d.event_index);
    }
  });
  document.querySelectorAll("#wordMap .word-chip").forEach((chip) => {
    const evIdx = Number(chip.dataset.idx);
    chip.classList.toggle("is-dismissed", dismissedIndices.has(evIdx));
  });
}

function renderDiagnosticsList(diagnostics) {
  const diagList = el("diagList");
  diagList.innerHTML = "";

  if (!diagnostics.length) {
    diagList.innerHTML = `<div class="empty-state">قراءة سليمة</div>`;
    updateConfirmedCountKPI();
    return;
  }

  diagnostics.forEach((d, idx) => {
    const diagIdx = d.diag_index ?? idx;
    if (!(diagIdx in teacherDecisions)) {
      teacherDecisions[diagIdx] = true;
    }
    const isConfirmed = teacherDecisions[diagIdx];
    const item = document.createElement("div");
    item.className = `diag-item ${isConfirmed ? "confirmed" : "rejected"}`;
    const approx = d.observed_approx ? ` ← ${d.observed_approx}` : "";

    item.innerHTML = `
      <div class="diag-info">
        <span class="diag-word">${d.word}${approx}</span>
        <span class="badge">${ERR_LABELS[d.error_type] || d.error_type}</span>
      </div>
      <div class="btn-row">
        <button type="button" class="listen-chip">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
          <span>سماع</span>
        </button>
        <div class="triage-toggle" role="group">
          <button type="button" class="decision-btn ${isConfirmed ? "confirm-active" : ""}" data-act="confirm">خطأ</button>
          <button type="button" class="decision-btn ${!isConfirmed ? "reject-active" : ""}" data-act="reject">سليم</button>
        </div>
      </div>
    `;

    item.querySelector(".listen-chip").onclick = () => playSlice(d.play_start, d.play_end, d.event_index ?? null);
    item.querySelector('[data-act="confirm"]').onclick = () => {
      teacherDecisions[diagIdx] = true;
      renderDiagnosticsList(diagnostics);
      syncWordMapDecisions(diagnostics);
    };
    item.querySelector('[data-act="reject"]').onclick = () => {
      teacherDecisions[diagIdx] = false;
      renderDiagnosticsList(diagnostics);
      syncWordMapDecisions(diagnostics);
    };

    diagList.appendChild(item);
  });

  updateConfirmedCountKPI();
  syncWordMapDecisions(diagnostics);
}

function renderEvaluation(data) {
  currentEvaluation = data;
  currentSessionId = data.session_id || `s_${Date.now()}`;
  teacherDecisions = {};
  (data.diagnostics || []).forEach((d, idx) => {
    teacherDecisions[d.diag_index ?? idx] = true;
  });

  el("kpiWcpm").textContent = data.wcpm ?? "-";
  el("kpiErrors").textContent = data.errors_count ?? "-";
  el("kpiHesitations").textContent = data.hesitations_count ?? "-";

  const wordMap = el("wordMap");
  wordMap.innerHTML = "";
  data.events.forEach((ev, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.idx = idx;
    btn.className = `word-chip ${ev.status}`;
    btn.textContent = ev.word;
    btn.onclick = () => playSlice(ev.play_start, ev.play_end, idx);
    wordMap.appendChild(btn);
  });

  renderDiagnosticsList(data.diagnostics || []);

  currentAdaptedRaw = data.adapted_next.raw;
  currentFocusLetters = data.adapted_next.focus_letters || [];
  el("adaptedBox").textContent = data.adapted_next.display_text;
  el("supportBadge").textContent = LEVEL_LABELS[data.support_level] || data.support_level;

  const fl = el("focusLettersBadge");
  if (currentFocusLetters.length) {
    fl.textContent = currentFocusLetters.join(" / ");
    fl.classList.remove("hidden");
  } else {
    fl.classList.add("hidden");
  }

  document.querySelectorAll(".lvl-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.level === data.support_level);
  });

  currentPractice = data.drill;
  el("transferResultBox").classList.add("hidden");
  el("restartSessionBtn").classList.add("hidden");
  el("simulateRereadBtn").classList.remove("hidden");
  updateRereadPassageDisplay();
  renderSkills(data.skills);
  el("toStep2Btn").disabled = false;
}

function updateRereadPassageDisplay() {
  if (!currentEvaluation) return;
  const box = el("rereadPassageBox");
  if (!showScaffoldedReread) {
    box.textContent = currentEvaluation.reference_text;
    return;
  }
  const confirmedWords = new Set(
    (currentEvaluation.diagnostics || [])
      .filter((d, i) => teacherDecisions[d.diag_index ?? i] !== false)
      .map((d) => d.clean_word)
  );
  const scafTokens = (currentEvaluation.scaffolded_text || currentEvaluation.reference_text).split(" ");
  const rawTokens = currentEvaluation.reference_text.split(" ");
  box.innerHTML = scafTokens
    .map((tok, i) => {
      const rawW = rawTokens[i] || "";
      return confirmedWords.has(rawW) ? `<span class="trouble-highlight">${tok}</span>` : tok;
    })
    .join(" ");
}

function formatOptionWithHighlight(word, focusIndex, shouldHighlight) {
  if (!shouldHighlight || focusIndex < 0 || focusIndex >= word.length) {
    return word;
  }
  const before = word.slice(0, focusIndex);
  const focus = word[focusIndex];
  const after = word.slice(focusIndex + 1);
  return `${before}<span class="focus-char">${focus}</span>${after}`;
}

function updateProgressBar(total, currentIdx) {
  const bar = el("drillProgressBar");
  if (!bar) return;
  const pct = total > 0 ? Math.round((currentIdx / total) * 100) : 0;
  bar.style.width = `${pct}%`;
}

function renderContextSentence(sentence, wordIdx, targetWord, hideTarget = false) {
  const strip = el("drillContextSentence");
  if (!sentence) {
    strip.textContent = "";
    return;
  }
  const words = sentence.split(" ");
  strip.innerHTML = words
    .map((w, idx) => {
      if (idx === wordIdx || w === targetWord) {
        return hideTarget ? `<strong>[ ... ]</strong>` : `<strong>${w}</strong>`;
      }
      return w;
    })
    .join(" ");
}

function startPracticeView(practicePayload) {
  currentPractice = practicePayload;
  drillIndex = 0;
  drillTrials = [];
  highlightFocusOnRetry = false;

  el("drillSkillBadge").textContent = practicePayload.title_ar || "-";
  el("drillDoneBox").classList.add("hidden");
  el("transferResultBox").classList.add("hidden");
  el("restartSessionBtn").classList.add("hidden");
  el("simulateRereadBtn").classList.remove("hidden");

  const items = practicePayload.items || [];
  if (!items.length) {
    el("drillEmptyBox").classList.remove("hidden");
    el("drillStage").classList.add("hidden");
    el("drillProgressBadge").textContent = "0 / 0";
    updateProgressBar(0, 0);
    return;
  }

  el("drillEmptyBox").classList.add("hidden");
  el("drillStage").classList.remove("hidden");
  showPracticeItem();
}

function showPracticeItem() {
  const items = (currentPractice && currentPractice.items) || [];
  if (drillIndex >= items.length) {
    finishPractice();
    return;
  }

  const item = items[drillIndex];
  el("drillProgressBadge").textContent = `${drillIndex + 1} / ${items.length}`;
  updateProgressBar(items.length, drillIndex);

  const isCloze = item.practice_mode !== "context_word_pick" && Array.isArray(item.letter_options) && item.letter_options.length >= 2;
  renderContextSentence(item.sentence, item.sentence_word_index, item.target, true);

  const promptEl = el("drillPrompt");
  if (isCloze) {
    promptEl.innerHTML = `${item.prefix || ""}<span class="cloze-slot" id="clozeSlot">؟</span>${item.suffix || ""}`;
  } else {
    promptEl.innerHTML = `<span class="cloze-slot" id="clozeSlot">؟</span>`;
  }

  // Spoken auditory-first cue (Orton-Gillingham ear-to-orthography mapping)
  speakArabic(item.target_display || item.target);

  const choices = isCloze ? item.letter_options : (item.real_context_options || [item.target]);
  const correctAnswer = isCloze ? item.target_letter : item.target;

  const optsWrap = el("drillOptions");
  optsWrap.innerHTML = "";
  const shuffled = [...choices].sort(() => Math.random() - 0.5);
  trialStartMs = performance.now();

  shuffled.forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = isCloze ? "drill-opt letter-tile" : "drill-opt";
    btn.textContent = opt;
    btn.onclick = () => {
      const rt = Math.round(performance.now() - trialStartMs);
      const isCorrect = opt === correctAnswer;
      drillTrials.push({
        target: item.target,
        chosen: opt,
        correct: isCorrect,
        rt_ms: rt,
      });

      if (isCorrect) {
        btn.classList.add("correct-hit");
        // Snap into the complete, properly spelled, fully diacritized word (positive orthographic mapping)
        promptEl.innerHTML = `<span style="color:var(--ok)">${item.target_display || item.target}</span>`;
        highlightFocusOnRetry = false;
        setTimeout(() => {
          drillIndex += 1;
          showPracticeItem();
        }, 550);
      } else {
        btn.classList.add("retry-hit");
        speakArabic(item.target_display || item.target);
      }
    };
    optsWrap.appendChild(btn);
  });
}

async function finishPractice() {
  el("drillStage").classList.add("hidden");
  el("drillDoneBox").classList.remove("hidden");
  const items = (currentPractice && currentPractice.items) || [];
  updateProgressBar(items.length, items.length);
  el("drillTrainedWords").textContent = items.map((i) => i.target).join("، ") || "-";

  if (drillTrials.length) {
    const res = await api("/api/drill/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: currentStudent,
        session_id: currentSessionId,
        skill_id: currentPractice.skill_id,
        trials: drillTrials,
        next_passage: currentAdaptedRaw || el("passageSelect").value,
        focus_letters: currentFocusLetters,
      }),
    });
    el("drillAcc").textContent = `${Math.round(res.accuracy * 100)}%`;
    renderSkills(res.skills);
  }
}

function renderTransferComparison(res) {
  el("transferResultBox").classList.remove("hidden");
  el("restartSessionBtn").classList.remove("hidden");
  el("simulateRereadBtn").classList.add("hidden");
  el("wcpmBefore").textContent = res.wcpm_before;
  el("wcpmAfter").textContent = res.wcpm_after;
  const sign = res.wcpm_delta >= 0 ? "+" : "";
  el("wcpmDelta").textContent = `${sign}${res.wcpm_delta}`;
  el("wordsImproved").textContent = `${res.improved_count} / ${res.total_confirmed}`;

  const compList = el("comparisonList");
  compList.innerHTML = "";
  res.comparisons.forEach((c) => {
    const row = document.createElement("div");
    row.className = "diag-item";
    const statusBadge = c.improved
      ? `<span class="badge ok">صحيحة</span>`
      : `<span class="badge warn">متعثرة</span>`;
    row.innerHTML = `
      <div class="diag-info">
        <span class="diag-word">${c.word}</span>
        <span class="badge">${ERR_LABELS[c.before_error_type] || c.before_error_type}</span>
      </div>
      <div>${statusBadge}</div>
    `;
    compList.appendChild(row);
  });

  renderSkills(res.skills);
}

async function selectCase(caseId, jumpToReview = true) {
  activeCaseId = caseId;
  document.querySelectorAll("#caseButtons button").forEach((b) => {
    b.classList.toggle("active", b.dataset.id === caseId);
  });
  setStatusText("");
  const sessionId = `case_${caseId}`;
  const data = await api(`/api/cases/${caseId}/evaluate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ student_id: currentStudent, session_id: sessionId }),
  });
  audio.src = data.audio_url || `/api/cases/${caseId}/audio`;
  el("readingTargetBox").textContent = data.reference_text;
  renderEvaluation(data);
  if (jumpToReview) {
    goToStep(2);
  }
}

async function setActiveStudent(studentId) {
  currentStudent = studentId;
  el("studentSelect").value = studentId;
  const st = await api(`/api/student/${currentStudent}`);
  renderSkills(st.skills);
  if (activeCaseId) {
    await selectCase(activeCaseId, false);
  }
}

function setStatusText(msg) {
  const statusEl = el("liveStatus");
  if (!msg) {
    statusEl.textContent = "";
    statusEl.classList.add("hidden");
  } else {
    statusEl.textContent = msg;
    statusEl.classList.remove("hidden");
  }
}

function applyLiveMicReadyState(ready) {
  if (!ready) {
    el("recordBtn").disabled = true;
    el("recordBtn").classList.remove("is-live");
    el("recordBtn").classList.add("is-offline");
    el("recordBtnLabel").textContent = "تسجيل (غير متصل)";
    el("rereadRecordBtn").disabled = true;
    el("rereadRecordBtn").classList.remove("is-live");
    el("rereadRecordBtn").classList.add("is-offline");
    if (el("modalConnBadge")) {
      el("modalConnBadge").textContent = "غير متصل";
      el("modalConnBadge").className = "tag-pill";
    }
  } else {
    el("recordBtn").disabled = false;
    el("recordBtn").classList.remove("is-offline");
    el("recordBtn").classList.add("is-live");
    el("recordBtnLabel").textContent = "تسجيل حي";
    el("rereadRecordBtn").disabled = false;
    el("rereadRecordBtn").classList.remove("is-offline");
    el("rereadRecordBtn").classList.add("is-live");
    el("passageSelect").classList.remove("hidden");
    if (el("modalConnBadge")) {
      el("modalConnBadge").textContent = "متصل";
      el("modalConnBadge").className = "badge ok";
    }
  }
}

async function analyzeBlobLive(blob, referenceText, isReread = false) {
  if (isStaticMode && modalEndpointUrl) {
    const b64 = await blobToBase64(blob);
    const resp = await fetch(modalEndpointUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audio_b64: b64, reference_text: referenceText, ext: ".webm" }),
    });
    if (!resp.ok) throw new Error("تعذر الاتصال بخادم Modal GPU");
    const aligned = await resp.json();
    if (isReread) {
      const sess = staticSessions[currentSessionId];
      const confirmed = (sess.diagnostics || []).filter((d) => d.confirmed !== false);
      const statusMap = {};
      (aligned.events || []).forEach((ev) => (statusMap[ev.word] = ev.status));
      let improvedCount = 0;
      const comps = confirmed.map((d) => {
        const afterStatus = statusMap[d.clean_word] || "ok";
        const imp = afterStatus === "ok";
        if (imp) {
          improvedCount += 1;
          bktUpdateStatic(currentStudent, d.skill_id, true);
        }
        return {
          word: d.clean_word,
          skill_id: d.skill_id,
          skill_title: d.skill_title,
          before_error_type: d.error_type,
          after_status: afterStatus,
          improved: imp,
        };
      });
      return {
        session_id: currentSessionId,
        student_id: currentStudent,
        wcpm_before: sess.wcpm,
        wcpm_after: aligned.wcpm,
        wcpm_delta: Math.round((aligned.wcpm - sess.wcpm) * 10) / 10,
        improved_count: improvedCount,
        total_confirmed: comps.length,
        comparisons: comps,
        skills: getStaticStudentSkills(currentStudent),
      };
    }
    return buildStaticEvaluation(
      currentStudent,
      `live_${Date.now()}`,
      aligned.events,
      aligned.wcpm,
      referenceText,
      referenceText,
      URL.createObjectURL(blob)
    );
  }

  const fd = new FormData();
  fd.append("audio", blob, isReread ? "reread.webm" : "live.webm");
  fd.append("reference_text", referenceText);
  fd.append("student_id", currentStudent);
  fd.append("session_id", `live_${Date.now()}`);
  if (isReread) {
    fd.append("is_reread", "1");
    fd.append("base_session_id", currentSessionId);
  }
  return api("/api/analyze-live", { method: "POST", body: fd });
}

async function init() {
  if (el("modalUrlInput")) {
    el("modalUrlInput").value = modalEndpointUrl;
  }
  if (!isStaticMode && modalEndpointUrl) {
    await fetch("/api/config/modal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modal_url: modalEndpointUrl }),
    }).catch(() => {});
  }

  const { cases, passages, live_aligner_ready } = await api("/api/cases");
  applyLiveMicReadyState(live_aligner_ready || Boolean(modalEndpointUrl));

  const caseWrap = el("caseButtons");
  cases.forEach((c) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seg-btn";
    btn.dataset.id = c.id;
    btn.textContent = c.title.replace(/^عينة\s*\d+:\s*/, "");
    btn.title = c.title;
    btn.onclick = () => selectCase(c.id, false);
    caseWrap.appendChild(btn);
  });

  const pSel = el("passageSelect");
  passages.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.text;
    opt.textContent = p.title;
    pSel.appendChild(opt);
  });

  pSel.onchange = () => {
    el("readingTargetBox").textContent = pSel.value;
  };
  el("readingTargetBox").textContent = pSel.value;

  el("studentSelect").onchange = (e) => setActiveStudent(e.target.value);

  document.querySelectorAll(".step-tab").forEach((tab) => {
    tab.onclick = () => goToStep(Number(tab.dataset.step));
  });
  document.querySelectorAll(".nav-prev").forEach((btn) => {
    btn.onclick = () => goToStep(Number(btn.dataset.target));
  });
  el("toStep2Btn").onclick = () => goToStep(2);
  el("toStep4Btn").onclick = () => {
    updateRereadPassageDisplay();
    goToStep(4);
  };
  el("restartSessionBtn").onclick = () => {
    el("restartSessionBtn").classList.add("hidden");
    el("simulateRereadBtn").classList.remove("hidden");
    el("transferResultBox").classList.add("hidden");
    goToStep(1);
  };

  el("resetBtn").onclick = async () => {
    const res = await api(`/api/student/${currentStudent}/reset`, { method: "POST" });
    renderSkills(res.skills);
    if (activeCaseId) await selectCase(activeCaseId, false);
  };

  if (el("saveModalUrlBtn")) {
    el("saveModalUrlBtn").onclick = async () => {
      modalEndpointUrl = (el("modalUrlInput").value || "").trim();
      localStorage.setItem("DYSLEXIA_MODAL_URL", modalEndpointUrl);
      if (!isStaticMode) {
        await fetch("/api/config/modal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modal_url: modalEndpointUrl }),
        }).catch(() => {});
      }
      applyLiveMicReadyState(Boolean(modalEndpointUrl));
    };
  }

  el("confirmAllBtn").onclick = () => {
    if (!currentEvaluation) return;
    (currentEvaluation.diagnostics || []).forEach((d, idx) => {
      teacherDecisions[d.diag_index ?? idx] = true;
    });
    renderDiagnosticsList(currentEvaluation.diagnostics || []);
  };
  el("rejectAllBtn").onclick = () => {
    if (!currentEvaluation) return;
    (currentEvaluation.diagnostics || []).forEach((d, idx) => {
      teacherDecisions[d.diag_index ?? idx] = false;
    });
    renderDiagnosticsList(currentEvaluation.diagnostics || []);
  };

  el("confirmAndPracticeBtn").onclick = async () => {
    if (!currentEvaluation) return;
    const decisions = Object.entries(teacherDecisions).map(([k, v]) => ({
      diag_index: Number(k),
      confirmed: Boolean(v),
    }));
    const res = await api("/api/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: currentSessionId,
        student_id: currentStudent,
        decisions,
      }),
    });
    currentEvaluation.scaffolded_text = res.scaffolded_text;
    renderSkills(res.skills);
    startPracticeView(res.practice);
    goToStep(3);
  };

  el("speakPromptBtn").onclick = () => {
    const items = (currentPractice && currentPractice.items) || [];
    if (drillIndex < items.length) {
      speakArabic(items[drillIndex].target_display || items[drillIndex].target);
    }
  };

  // Listen for external volunteer game completion event (CustomEvent OR iframe postMessage)
  window.addEventListener("practice:done", () => {
    updateRereadPassageDisplay();
    goToStep(4);
  });
  window.addEventListener("message", async (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "NABRAH_PRACTICE_DONE") {
      if (Array.isArray(msg.trials) && msg.trials.length && currentPractice) {
        drillTrials = msg.trials;
        await finishPractice();
      }
      updateRereadPassageDisplay();
      goToStep(4);
    }
  });

  el("toggleScaffoldBtn").onclick = () => {
    showScaffoldedReread = true;
    el("toggleScaffoldBtn").classList.add("active");
    el("toggleRawBtn").classList.remove("active");
    updateRereadPassageDisplay();
  };
  el("toggleRawBtn").onclick = () => {
    showScaffoldedReread = false;
    el("toggleRawBtn").classList.add("active");
    el("toggleScaffoldBtn").classList.remove("active");
    updateRereadPassageDisplay();
  };

  el("simulateRereadBtn").onclick = async () => {
    const res = await api("/api/reread/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: currentSessionId,
        student_id: currentStudent,
      }),
    });
    renderTransferComparison(res);
  };

  document.querySelectorAll(".lvl-btn").forEach((btn) => {
    btn.onclick = async () => {
      const text = currentAdaptedRaw || el("passageSelect").value;
      const res = await api("/api/adapt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, level: btn.dataset.level, focus_letters: currentFocusLetters }),
      });
      el("adaptedBox").textContent = res.display_text;
      el("supportBadge").textContent = LEVEL_LABELS[btn.dataset.level];
      document.querySelectorAll(".lvl-btn").forEach((b) => b.classList.toggle("active", b === btn));
    };
  });

  el("adaptCustomBtn").onclick = async () => {
    const txt = el("customText").value.trim();
    if (!txt) return;
    currentAdaptedRaw = txt;
    const res = await api("/api/adapt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: txt, level: "high", focus_letters: currentFocusLetters }),
    });
    el("adaptedBox").textContent = res.display_text;
    el("supportBadge").textContent = LEVEL_LABELS.high;
  };

  el("recordBtn").onclick = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      mediaRecorder = new MediaRecorder(stream);
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunks.push(ev.data);
      };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
        audio.src = URL.createObjectURL(blob);
        setStatusText("تحليل...");
        try {
          const res = await analyzeBlobLive(blob, el("passageSelect").value, false);
          setStatusText("");
          renderEvaluation(res);
          goToStep(2);
        } catch (err) {
          setStatusText(err.message);
        }
      };
      mediaRecorder.start();
      el("recordBtn").disabled = true;
      el("recordBtn").classList.add("recording");
      el("stopBtn").classList.remove("hidden");
      el("stopBtn").disabled = false;
      setStatusText("تسجيل...");
    } catch {
      setStatusText("الميكروفون غير متاح");
    }
  };

  el("stopBtn").onclick = () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
      el("recordBtn").disabled = false;
      el("recordBtn").classList.remove("recording");
      el("stopBtn").disabled = true;
      el("stopBtn").classList.add("hidden");
    }
  };

  el("rereadRecordBtn").onclick = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      rereadChunks = [];
      rereadRecorder = new MediaRecorder(stream);
      rereadRecorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) rereadChunks.push(ev.data);
      };
      rereadRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(rereadChunks, { type: rereadRecorder.mimeType || "audio/webm" });
        const refText = currentEvaluation ? currentEvaluation.reference_text : el("passageSelect").value;
        const res = await analyzeBlobLive(blob, refText, true);
        renderTransferComparison(res);
      };
      rereadRecorder.start();
      el("rereadRecordBtn").disabled = true;
      el("rereadRecordBtn").classList.add("recording");
      el("rereadStopBtn").classList.remove("hidden");
      el("rereadStopBtn").disabled = false;
    } catch {
      // ignore
    }
  };

  el("rereadStopBtn").onclick = () => {
    if (rereadRecorder && rereadRecorder.state !== "inactive") {
      rereadRecorder.stop();
      el("rereadRecordBtn").disabled = false;
      el("rereadRecordBtn").classList.remove("recording");
      el("rereadStopBtn").disabled = true;
      el("rereadStopBtn").classList.add("hidden");
    }
  };

  el("skillsBtn").onclick = () => el("skillsDialog").showModal();
  el("closeSkillsBtn").onclick = () => el("skillsDialog").close();

  el("toolsBtn").onclick = async () => {
    const endpoint = `/api/practice/${currentSessionId}`;
    el("contractEndpointCode").textContent = `GET ${endpoint}`;
    const [prac, disc] = await Promise.all([api(endpoint), api("/api/disclosure")]);
    el("contractJsonBox").textContent = JSON.stringify(prac, null, 2);
    const box = el("disclosureList");
    box.innerHTML = "";
    disc.models_and_libraries.forEach((m) => {
      const row = document.createElement("div");
      row.className = "diag-item";
      row.innerHTML = `<strong>${m.name}</strong><span>${m.role}</span>`;
      box.appendChild(row);
    });
    el("toolsDialog").showModal();
  };
  el("closeToolsBtn").onclick = () => el("toolsDialog").close();

  ["skillsDialog", "toolsDialog"].forEach((id) => {
    const dlg = el(id);
    dlg.addEventListener("click", (ev) => {
      if (ev.target === dlg) dlg.close();
    });
  });

  if (cases.length) {
    await selectCase(cases[0].id, false);
  }
}

init();
