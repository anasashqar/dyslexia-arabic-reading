const LEVEL_LABELS = { high: "عالٍ", medium: "متوسط", low: "منخفض" };
const ERR_LABELS = {
  phonetic_substitution: "إبدال صوتي",
  visual_dot_substitution: "إبدال بصري",
  letter_transposition: "قلب ترتيب حروف",
  vowel_length_or_diacritic: "حركة أو مد",
  vowel_migration: "موضع حرف مد",
  morphological_substitution: "بنية صرفية",
  intra_word_omission: "حذف جزء من الكلمة",
  lexical_or_guessing_substitution: "تخمين كلمة",
  decoding_substitution: "تعثر نطق",
  omission: "حذف",
  hesitation_or_self_correction: "تردد وتصحيح",
  hesitation_pause: "توقف",
};

const el = (id) => document.getElementById(id);
const audio = el("audioPlayer");

const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get("modal")) {
  localStorage.setItem("DYSLEXIA_MODAL_URL", urlParams.get("modal").trim());
}

const DEFAULT_MODAL_URL = "https://anasashqar--dyslexia-reading-aligner-alignerworker-endpoint.us-east.modal.run";
let modalEndpointUrl = (localStorage.getItem("DYSLEXIA_MODAL_URL") || DEFAULT_MODAL_URL).trim().replace(/\/$/, "");
const isEdgeStatic = window.location.hostname.endsWith(".pages.dev");

let currentStudent = localStorage.getItem("DYSLEXIA_STUDENT_ID") || "c1";
let demoPassages = [];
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
let activeRecorder = null;
let currentAdaptedRaw = "";
let currentFocusLetters = [];
let showScaffoldedReread = true;
let externalGameAvailable = null;
let isSubmittingDrill = false;

function getApiBase() {
  return isEdgeStatic ? modalEndpointUrl : "";
}

function resolveAudioUrl(u) {
  if (!u) return "";
  if (u.startsWith("/api/")) return `${getApiBase()}${u}`;
  return u;
}

function setAudioSource(url) {
  const resolved = resolveAudioUrl(url);
  if (!resolved) {
    audio.pause();
    audio.removeAttribute("src");
    audio.dataset.srcRaw = "";
    return;
  }
  if (audio.dataset.srcRaw === resolved) return;
  audio.pause();
  audio.dataset.srcRaw = resolved;
  audio.src = resolved;
}

async function api(url, opts = {}) {
  const res = await fetch(`${getApiBase()}${url}`, opts);
  const ct = res.headers.get("content-type") || "";
  if (!res.ok) {
    if (ct.includes("application/json")) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || "تعذر إتمام الطلب");
    }
    throw new Error("تعذر الاتصال بالخادم — أعد المحاولة بعد ثوانٍ");
  }
  return res.json();
}

function pickAudioFormat() {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) {
    return { mimeType: "", ext: ".webm" };
  }
  const candidates = [
    ["audio/webm;codecs=opus", ".webm"],
    ["audio/webm", ".webm"],
    ["audio/mp4", ".mp4"],
    ["audio/ogg;codecs=opus", ".ogg"],
  ];
  for (const [mimeType, ext] of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return { mimeType, ext };
    }
  }
  return { mimeType: "", ext: ".webm" };
}

function mapMicError(err) {
  const name = (err && err.name) || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "يرجى السماح بصلاحية الميكروفون من المتصفح";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "لم يُعثر على ميكروفون متصل بهذا الجهاز";
  }
  if (name === "NotReadableError") {
    return "الميكروفون مستخدم في تطبيق آخر حالياً";
  }
  return "الميكروفون غير متاح في هذا المتصفح";
}

function renderStudentOptions(students, selectedCode) {
  const sel = el("studentSelect");
  if (!sel) return;
  sel.innerHTML = "";
  (students || []).forEach((st) => {
    const opt = document.createElement("option");
    opt.value = st.code;
    const extra = [st.grade, st.age ? `${st.age}س` : ""].filter(Boolean).join("، ");
    opt.textContent = st.grade ? `${st.code} (${st.grade})` : `طالب ${st.code}`;
    if (extra) opt.title = `طالب ${st.code} — ${extra}`;
    sel.appendChild(opt);
  });
  if (students && students.some((s) => s.code === selectedCode)) {
    sel.value = selectedCode;
  } else if (students && students.length) {
    currentStudent = students[0].code;
    sel.value = currentStudent;
  }
}

function renderHistory(rows) {
  const list = el("historyList");
  const badge = el("historyCountBadge");
  if (!list || !badge) return;
  badge.textContent = String((rows || []).length);
  list.innerHTML = "";
  if (!rows || !rows.length) {
    list.innerHTML = `<div class="empty-state">لا توجد جلسات محفوظة بعد</div>`;
    return;
  }
  rows.forEach((r) => {
    const item = document.createElement("div");
    item.className = "diag-item";
    const dt = r.ts ? new Date(r.ts * 1000).toLocaleDateString("ar-EG", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
    if (r.kind === "reread") {
      item.innerHTML = `
        <div class="diag-info">
          <span class="badge ok">إعادة</span>
          <span>${r.wcpm_before} ← ${r.wcpm_after} كلمة/دقيقة</span>
        </div>
        <span class="badge">${r.improved_count}/${r.total_confirmed} تحسّن ${dt ? `· ${dt}` : ""}</span>
      `;
    } else {
      const words = (r.words || []).join("، ") || "بلا أخطاء";
      item.innerHTML = `
        <div class="diag-info">
          <span class="badge">تأكيد</span>
          <span>${words}</span>
        </div>
        <span class="badge">${r.confirmed_count} مؤكّد ${dt ? `· ${dt}` : ""}</span>
      `;
    }
    list.appendChild(item);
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
      const done = () => {
        audio.removeEventListener("loadedmetadata", done);
        audio.removeEventListener("error", done);
        clearTimeout(t);
        resolve();
      };
      const t = setTimeout(done, 3000);
      audio.addEventListener("loadedmetadata", done);
      audio.addEventListener("error", done);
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
    const dialectTag = d.dialect_alert
      ? `<span class="badge warn-badge" title="${d.dialect_note_ar || ""}">نطق لهجي محتمل</span>`
      : "";

    item.innerHTML = `
      <div class="diag-info">
        <span class="diag-word">${d.word}${approx}</span>
        <span class="badge">${ERR_LABELS[d.error_type] || d.error_type}</span>
        ${dialectTag}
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
  if (data.audio_url) setAudioSource(data.audio_url);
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

async function hasExternalGame() {
  if (externalGameAvailable !== null) return externalGameAvailable;
  try {
    const res = await fetch("/static/game/index.html", { cache: "no-store" });
    if (!res.ok) {
      externalGameAvailable = false;
      return false;
    }
    const html = await res.text();
    externalGameAvailable = html.toLowerCase().includes("<html") && !html.includes('id="drillStage"');
  } catch (_) {
    externalGameAvailable = false;
  }
  return externalGameAvailable;
}

async function startPracticeView(practicePayload) {
  currentPractice = practicePayload;
  window.NABRAH_PRACTICE_DATA = practicePayload;
  drillIndex = 0;
  drillTrials = [];
  highlightFocusOnRetry = false;
  isSubmittingDrill = false;

  el("drillSkillBadge").textContent = practicePayload.title_ar || "-";
  el("drillDoneBox").classList.add("hidden");
  el("transferResultBox").classList.add("hidden");
  el("restartSessionBtn").classList.add("hidden");
  el("simulateRereadBtn").classList.remove("hidden");

  const extWrap = el("externalGameWrap");
  const extFrame = el("externalGameFrame");
  if (extWrap && extFrame && (await hasExternalGame())) {
    el("drillEmptyBox").classList.add("hidden");
    el("drillStage").classList.add("hidden");
    extWrap.classList.remove("hidden");
    extFrame.onload = () => {
      try {
        extFrame.contentWindow.postMessage(
          { type: "NABRAH_PRACTICE_INIT", payload: practicePayload },
          "*"
        );
      } catch (_) {}
    };
    extFrame.src = `/static/game/index.html?session_id=${encodeURIComponent(practicePayload.session_id || "")}&t=${Date.now()}`;
    return;
  }

  if (extWrap) extWrap.classList.add("hidden");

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

  const isVowel =
    item.practice_mode === "vowel_contrast" &&
    item.vowel_contrast &&
    Array.isArray(item.vowel_contrast.options) &&
    item.vowel_contrast.options.length >= 2;
  const hasLetterOpts = Array.isArray(item.letter_options) && item.letter_options.length >= 2;
  const isContextPick = !isVowel && (item.practice_mode === "context_word_pick" || !hasLetterOpts);
  const isSyllable =
    (item.practice_mode === "syllable_chunk" || item.practice_mode === "morph_pick") &&
    Array.isArray(item.morph_segments) &&
    item.morph_segments.length > 1;
  renderContextSentence(item.sentence, item.sentence_word_index, item.target, isContextPick);

  const promptEl = el("drillPrompt");
  if (isVowel) {
    const pre = item.vowel_contrast.prefix_display ?? "";
    const suf = item.vowel_contrast.suffix_display ?? "";
    promptEl.innerHTML = `${pre}<span class="cloze-slot" id="clozeSlot">؟</span>${suf}`;
  } else if (!isContextPick) {
    const pre = item.prefix_display ?? item.prefix ?? "";
    const suf = item.suffix_display ?? item.suffix ?? "";
    promptEl.innerHTML = `${pre}<span class="cloze-slot" id="clozeSlot">؟</span>${suf}`;
  } else {
    promptEl.innerHTML = `<span class="cloze-slot" id="clozeSlot">؟</span>`;
  }

  // Spoken auditory-first cue (Structured Literacy ear-to-orthography mapping)
  speakArabic(item.target_display || item.target);

  const choices = isVowel
    ? item.vowel_contrast.options
    : !isContextPick
      ? item.letter_options
      : item.real_context_options || [item.target];
  const correctAnswer = isVowel
    ? item.vowel_contrast.target_option
    : !isContextPick
      ? item.target_letter
      : item.target;

  const optsWrap = el("drillOptions");
  optsWrap.innerHTML = "";
  const shuffled = [...choices].sort(() => Math.random() - 0.5);
  trialStartMs = performance.now();
  let itemLocked = false;

  shuffled.forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = !isContextPick ? "drill-opt letter-tile" : "drill-opt";
    btn.textContent = opt;
    btn.onclick = () => {
      if (itemLocked) return;
      const rt = Math.max(1, Math.round(performance.now() - trialStartMs));
      const isCorrect = opt === correctAnswer;
      drillTrials.push({
        target: item.target,
        chosen: opt,
        correct: isCorrect,
        rt_ms: rt,
        item_id: item.item_id,
        skill_id: item.confusion,
      });

      if (isCorrect) {
        itemLocked = true;
        optsWrap.querySelectorAll("button").forEach((b) => {
          b.disabled = true;
        });
        btn.classList.add("correct-hit");
        // Snap into the complete, properly spelled, fully diacritized word (positive orthographic mapping)
        if (isSyllable) {
          promptEl.innerHTML = item.morph_segments
            .map((seg, i) => `<span class="morph-seg-${i % 3}">${seg.text}</span>`)
            .join("");
        } else {
          promptEl.innerHTML = `<span style="color:var(--ok)">${item.target_display || item.target}</span>`;
        }
        highlightFocusOnRetry = false;
        setTimeout(() => {
          drillIndex += 1;
          showPracticeItem();
        }, 1100);
      } else {
        btn.disabled = true;
        btn.classList.add("retry-hit");
        trialStartMs = performance.now();
        speakArabic(item.target_display || item.target);
      }
    };
    optsWrap.appendChild(btn);
  });
}

async function finishPractice() {
  if (isSubmittingDrill) return;
  isSubmittingDrill = true;
  el("drillStage").classList.add("hidden");
  el("drillDoneBox").classList.remove("hidden");
  const items = (currentPractice && currentPractice.items) || [];
  updateProgressBar(items.length, items.length);
  el("drillTrainedWords").textContent = items.map((i) => i.target).join("، ") || "-";

  if (drillTrials.length) {
    const normalizedTrials = drillTrials.map((t) => ({
      target: String(t.target || ""),
      chosen: String(t.chosen || ""),
      correct: Boolean(t.correct),
      rt_ms: Math.max(1, Math.round(Number(t.rt_ms) || 1)),
      ...(t.item_id ? { item_id: String(t.item_id) } : {}),
      ...(t.skill_id ? { skill_id: String(t.skill_id) } : {}),
    }));
    try {
      const res = await api("/api/drill/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          student_id: currentStudent,
          session_id: currentSessionId,
          skill_id: currentPractice.skill_id,
          trials: normalizedTrials,
          next_passage: currentAdaptedRaw || el("passageSelect").value,
          focus_letters: currentFocusLetters,
        }),
      });
      el("drillAcc").textContent = `${Math.round(res.accuracy * 100)}%`;
      renderSkills(res.skills);
    } catch (_) {
      const accLocal = normalizedTrials.filter((t) => t.correct).length / normalizedTrials.length;
      el("drillAcc").textContent = `${Math.round(accLocal * 100)}%`;
    }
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

function getNextPassage(currentText) {
  if (!demoPassages.length) return currentText;
  const idx = demoPassages.findIndex((p) => p.text === currentText);
  if (idx >= 0) return demoPassages[(idx + 1) % demoPassages.length].text;
  return demoPassages[1]?.text || demoPassages[0].text;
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
  setAudioSource(data.audio_url || `/api/cases/${caseId}/audio`);
  const pSel = el("passageSelect");
  if (pSel && Array.from(pSel.options).some((o) => o.value === data.reference_text)) {
    pSel.value = data.reference_text;
  }
  el("readingTargetBox").textContent = data.reference_text;
  renderEvaluation(data);
  if (jumpToReview) {
    goToStep(2);
  }
}

async function refreshStudentHistory() {
  try {
    const res = await api(`/api/history?student_id=${encodeURIComponent(currentStudent)}&limit=12`);
    renderHistory(res.history || []);
  } catch {
    renderHistory([]);
  }
}

async function setActiveStudent(studentId) {
  currentStudent = studentId;
  localStorage.setItem("DYSLEXIA_STUDENT_ID", studentId);
  el("studentSelect").value = studentId;
  const st = await api(`/api/student/${currentStudent}`);
  renderSkills(st.skills);
  if (activeCaseId) {
    await selectCase(activeCaseId, false);
  }
}

function setStatusMsg(elId, msg, isError = false) {
  const statusEl = el(elId);
  if (!statusEl) return;
  if (!msg) {
    statusEl.textContent = "";
    statusEl.classList.add("hidden");
    statusEl.classList.remove("err");
  } else {
    statusEl.textContent = msg;
    statusEl.classList.remove("hidden");
    statusEl.classList.toggle("err", Boolean(isError));
  }
}

function setStatusText(msg, isError = false) {
  setStatusMsg("liveStatus", msg, isError);
}

function setRereadStatus(msg, isError = false) {
  setStatusMsg("rereadStatus", msg, isError);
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

async function analyzeBlobLive(blob, ext, referenceText, isReread = false) {
  const fd = new FormData();
  fd.append("audio", blob, `${isReread ? "reread" : "live"}${ext}`);
  fd.append("reference_text", referenceText);
  fd.append("student_id", currentStudent);
  fd.append("session_id", `live_${Date.now()}`);
  fd.append("next_passage", getNextPassage(referenceText));
  if (isReread) {
    fd.append("is_reread", "1");
    fd.append("base_session_id", currentSessionId);
  }
  return api("/api/analyze-live", { method: "POST", body: fd });
}

async function beginMicRecording({ recBtn, stopBtn, statusFn, onRecorded }) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    statusFn("المتصفح يتطلب اتصالاً آمناً (HTTPS) لاستخدام الميكروفون", true);
    return;
  }
  if (activeRecorder && activeRecorder.state !== "inactive") {
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    statusFn(mapMicError(err), true);
    return;
  }

  const { mimeType, ext } = pickAudioFormat();
  const chunks = [];
  const startedAt = Date.now();
  let rec;
  try {
    rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  } catch {
    rec = new MediaRecorder(stream);
  }
  activeRecorder = rec;

  rec.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    activeRecorder = null;
    recBtn.disabled = false;
    recBtn.classList.remove("recording");
    stopBtn.disabled = true;
    stopBtn.classList.add("hidden");

    const elapsedMs = Date.now() - startedAt;
    const blob = new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" });
    if (elapsedMs < 400 || blob.size < 350) {
      statusFn("التسجيل قصير جداً؛ اضغط تسجيل حي واقرأ الجملة ثم أوقف", true);
      return;
    }

    try {
      await onRecorded(blob, ext);
    } catch (err) {
      statusFn(err.message || "تعذر تحليل التسجيل", true);
    }
  };

  rec.start(250);
  recBtn.disabled = true;
  recBtn.classList.add("recording");
  stopBtn.classList.remove("hidden");
  stopBtn.disabled = false;
  statusFn("جاري التسجيل... اقرأ الجملة الآن", false);
}

async function loadInitialState() {
  if (!isEdgeStatic && modalEndpointUrl) {
    await fetch("/api/config/modal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modal_url: modalEndpointUrl }),
    }).catch(() => {});
  }

  setStatusText("جاري الاتصال بقاعدة البيانات...", false);
  const [{ cases, passages, live_aligner_ready }, studentsRes] = await Promise.all([
    api("/api/cases"),
    api("/api/students").catch(() => ({ students: [{ code: "c1" }, { code: "c2" }, { code: "c3" }, { code: "c4" }] })),
  ]);
  setStatusText("");

  demoPassages = passages || [];
  renderStudentOptions(studentsRes.students, currentStudent);
  applyLiveMicReadyState(live_aligner_ready || Boolean(modalEndpointUrl));

  const caseWrap = el("caseButtons");
  caseWrap.innerHTML = "";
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
  pSel.innerHTML = "";
  passages.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.text;
    opt.textContent = p.title;
    pSel.appendChild(opt);
  });

  pSel.onchange = () => {
    el("readingTargetBox").textContent = pSel.value;
    setStatusText("");
  };
  el("readingTargetBox").textContent = pSel.value;

  if (cases.length) {
    await selectCase(cases[0].id, false);
  }
}

async function init() {
  if (el("modalUrlInput")) {
    el("modalUrlInput").value = modalEndpointUrl;
  }

  el("studentSelect").onchange = (e) => setActiveStudent(e.target.value);

  document.querySelectorAll(".step-tab").forEach((tab) => {
    tab.onclick = () => goToStep(Number(tab.dataset.step));
  });
  document.querySelectorAll(".nav-prev").forEach((btn) => {
    btn.onclick = () => goToStep(Number(btn.dataset.target));
  });
  el("toStep2Btn").onclick = () => goToStep(2);
  el("toStep4Btn").onclick = () => {
    setRereadStatus("");
    updateRereadPassageDisplay();
    goToStep(4);
  };
  el("restartSessionBtn").onclick = () => {
    el("restartSessionBtn").classList.add("hidden");
    el("simulateRereadBtn").classList.remove("hidden");
    el("transferResultBox").classList.add("hidden");
    setRereadStatus("");
    goToStep(1);
  };

  el("resetBtn").onclick = async () => {
    const res = await api(`/api/student/${currentStudent}/reset`, { method: "POST" });
    renderSkills(res.skills);
    await refreshStudentHistory();
    if (activeCaseId) await selectCase(activeCaseId, false);
  };

  if (el("saveModalUrlBtn")) {
    el("saveModalUrlBtn").onclick = async () => {
      modalEndpointUrl = (el("modalUrlInput").value || "").trim().replace(/\/$/, "");
      localStorage.setItem("DYSLEXIA_MODAL_URL", modalEndpointUrl);
      await loadInitialState();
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

  window.addEventListener("practice:done", () => {
    setRereadStatus("");
    updateRereadPassageDisplay();
    goToStep(4);
  });
  window.addEventListener("message", async (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "NABRAH_PRACTICE_RESIZE" && Number.isFinite(Number(msg.height))) {
      const frame = el("externalGameFrame");
      if (frame) {
        const clamped = Math.max(420, Math.min(920, Math.round(Number(msg.height))));
        frame.style.height = `${clamped}px`;
      }
      return;
    }
    if (msg.type === "NABRAH_PRACTICE_DONE") {
      if (Array.isArray(msg.trials) && msg.trials.length && currentPractice && !isSubmittingDrill) {
        drillTrials = msg.trials;
        await finishPractice();
      }
      setRereadStatus("");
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
    setRereadStatus("");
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

  el("recordBtn").onclick = () => {
    const targetText = el("readingTargetBox").textContent.trim() || el("passageSelect").value;
    beginMicRecording({
      recBtn: el("recordBtn"),
      stopBtn: el("stopBtn"),
      statusFn: setStatusText,
      onRecorded: async (blob, ext) => {
        setStatusText("جاري تحليل القراءة...", false);
        const res = await analyzeBlobLive(blob, ext, targetText, false);
        setStatusText("");
        renderEvaluation(res);
        goToStep(2);
      },
    });
  };

  el("stopBtn").onclick = () => {
    if (activeRecorder && activeRecorder.state !== "inactive") {
      activeRecorder.stop();
    }
  };

  el("rereadRecordBtn").onclick = () => {
    const refText = currentEvaluation ? currentEvaluation.reference_text : el("passageSelect").value;
    beginMicRecording({
      recBtn: el("rereadRecordBtn"),
      stopBtn: el("rereadStopBtn"),
      statusFn: setRereadStatus,
      onRecorded: async (blob, ext) => {
        setRereadStatus("جاري تحليل إعادة القراءة...", false);
        const res = await analyzeBlobLive(blob, ext, refText, true);
        setRereadStatus("");
        renderTransferComparison(res);
      },
    });
  };

  el("rereadStopBtn").onclick = () => {
    if (activeRecorder && activeRecorder.state !== "inactive") {
      activeRecorder.stop();
    }
  };

  el("skillsBtn").onclick = async () => {
    el("skillsDialog").showModal();
    await refreshStudentHistory();
  };
  el("closeSkillsBtn").onclick = () => el("skillsDialog").close();

  el("addStudentBtn").onclick = () => {
    el("studentForm").reset();
    setStatusMsg("newStudentError", "");
    el("studentDialog").showModal();
  };
  el("closeStudentBtn").onclick = () => el("studentDialog").close();
  el("studentForm").onsubmit = async (ev) => {
    ev.preventDefault();
    setStatusMsg("newStudentError", "");
    const consent = Boolean(el("newStudentConsent").checked);
    if (!consent) {
      setStatusMsg("newStudentError", "يجب توثيق موافقة ولي الأمر قبل إنشاء الرمز", true);
      return;
    }
    const ageVal = el("newStudentAge").value.trim();
    const gradeVal = el("newStudentGrade").value.trim();
    const btn = el("saveStudentBtn");
    btn.disabled = true;
    try {
      const res = await api("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          age: ageVal ? Number(ageVal) : null,
          grade: gradeVal,
          consent: true,
        }),
      });
      renderStudentOptions(res.students, res.student.code);
      await setActiveStudent(res.student.code);
      el("studentDialog").close();
    } catch (err) {
      setStatusMsg("newStudentError", err.message || "تعذر حفظ الطالب", true);
    } finally {
      btn.disabled = false;
    }
  };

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

  ["skillsDialog", "studentDialog", "toolsDialog"].forEach((id) => {
    const dlg = el(id);
    dlg.addEventListener("click", (ev) => {
      if (ev.target === dlg) dlg.close();
    });
  });

  try {
    await loadInitialState();
  } catch (err) {
    setStatusText(err.message || "تعذر الاتصال بالخادم — أعد المحاولة", true);
  }
}

init();
