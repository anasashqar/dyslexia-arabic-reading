// End-to-end UI flow in a real browser (Edge via playwright-core) for redesign/v2.
// Three interfaces: teacher (home -> classrooms -> students -> profile -> texts -> assess -> child -> result -> training -> re-reading),
// child (full screen, no chrome, 5 showcase Arabic boards) and admin (#/admin: side menu, slate header).
// Also: roles, redirects of old routes, zero horizontal overflow across desktop/tablet/mobile viewports.
// Run: node e2e/ui_flow.mjs   (starts its own server with a temporary data directory)
import { chromium } from "playwright-core";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, openSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "..");
const PORT = 8772;
const location_is = (url, frag) => url.includes(frag);
const FAKE_PORT = 8793;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS || join(tmpdir(), "nabrah_shots", "v4");
mkdirSync(SHOTS, { recursive: true });
const data = mkdtempSync(join(tmpdir(), "nabrah_ui_"));
const log = openSync(join(data, "server.log"), "w");
const py = join(ROOT, ".venv", "Scripts", "python.exe");

// Stand-in for the remote aligner (no speech models locally): the server forwards the child's recording here.
// Letter 4 (ص) is "heard" as س; every other letter is read correctly. Only the phoneme verdicts matter to the server.
const fakeCalls = [];
let fakePartial = false;  // the child read ~5 letters then pressed done: all 20 squeezed into 1.55-5.18 s, 6 speech segments
const SQUEEZED = Array.from({ length: 20 }, (_, i) => { const s = 1.55 + (i * (5.18 - 1.55 - 0.18)) / 19; return [s, s + (i % 2 ? 0.2 : 0.15)]; });
const REAL_VAD = [[1.68, 1.82], [1.84, 2.02], [2.64, 2.84], [3.52, 3.68], [4.1, 4.22], [4.96, 5.04]];
const fake = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const payload = JSON.parse(body || "{}");
    fakeCalls.push({ task: payload.task, ref: payload.reference_text });
    if (payload.task !== "letters") {  // a reading: the words of the text, one of them misread
      const words = (payload.reference_text || "").split(" ").filter(Boolean);
      const evs = words.map((w, i) => ({ index: i, word: w, start: i * 0.5, end: i * 0.5 + 0.4, ph_start: i * 0.5, ph_end: i * 0.5 + 0.4, status: i === 1 ? "mismatch_or_disfluent" : "ok", flags: [], score: i === 1 ? -1.2 : -0.05 }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ events: evs, wcpm: 60, phoneme_analysis: true, task: payload.task }));
      return;
    }
    const events = Array.from({ length: 20 }, (_, i) => ({
      index: i, word: "", start: i, end: i + 0.6, ph_start: i, ph_end: i + 0.5, status: "ok", flags: [],
      ...(fakePartial ? { start: SQUEEZED[i][0], end: SQUEEZED[i][1], ph_start: SQUEEZED[i][0], ph_end: SQUEEZED[i][1] } : {}),
      ph: i === 3 ? { kind: "consonant", observed: "s a", expected: "S a", band: "high" } : { kind: "ok", observed: "b a", expected: "b a", band: "high" },
    }));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ events, wcpm: 0, phoneme_analysis: true, task: payload.task, ...(fakePartial ? { speech_segments: REAL_VAD } : {}) }));
  });
});
await new Promise((r) => fake.listen(FAKE_PORT, "127.0.0.1", r));
const server = spawn(py, ["-m", "uvicorn", "server.app:app", "--port", String(PORT)], {
  cwd: ROOT, stdio: ["ignore", log, log],
  env: { ...process.env, PYTHONUTF8: "1", MODAL_ANALYZE_URL: `http://127.0.0.1:${FAKE_PORT}`, ENABLE_LOCAL_ALIGNER: "0", DYSLEXIA_DATA_DIR: data, NABRAH_DEV_AUTH: "1", NABRAH_ADMIN_EMAILS: "admin@test.example", NABRAH_SECRET: "ui-test" },
});
const stop = () => { spawnSync("taskkill", ["/F", "/T", "/PID", String(server.pid)]); try { fake.close(); } catch { /* already closed */ } };
process.on("exit", stop);

async function waitUp() {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/health`)).ok) return; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 400)); }
  throw new Error("server did not start");
}
const go_to = async (page, url) => { await page.goto(url); await page.reload(); };
const check = (cond, msg) => { if (!cond) throw new Error("FAIL: " + msg); console.log("ok  -", msg); };

let browser;
try {
  await waitUp();
  browser = await chromium.launch({ executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: "ar", permissions: ["microphone"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: join(SHOTS, `${n}.png`) });
  // Check zero horizontal overflow at desktop (1366x768) and mobile (375x812)
  const shotBoth = async (n) => {
    for (const [w, h] of [[1366, 768], [375, 812]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(180);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${n}: no horizontal scroll at ${w}x${h}`);
      await page.screenshot({ path: join(SHOTS, `${n}_${w}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
  };
  const hash = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(550); };
  const nav = (name) => page.locator(".side nav a").filter({ hasText: new RegExp("^\\s*" + name) });
  const badge = async () => (await page.locator(".side nav .badge").count()) ? Number((await page.locator(".side nav .badge").first().innerText()).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))) : 0;
  const badgeIs = async (n) => { for (let i = 0; i < 25; i++) { if (await badge() === n) return true; await page.waitForTimeout(200); } return false; };
  const api_names = (pg) => pg.evaluate(async () => {
    const h = { Authorization: `Bearer ${JSON.parse(sessionStorage.getItem("nabrah.session")).token}` };
    return Object.fromEntries((await (await fetch("/api/students", { headers: h })).json()).students.map((r) => [r.code, r.name]));
  });
  const noOverflow = async (what) => check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${what}: no horizontal page scroll`);

  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: /تجربة/ }).waitFor();
  await shotBoth("00_login");
  await page.getByRole("button", { name: /تجربة/ }).click();

  // ---------------- «رحلة العرض التفاعلي» (#/demo): 4-step prototype hub, instant sample audio & 1-click reset
  await page.getByRole("heading", { name: "رحلة العرض التفاعلي" }).waitFor();
  check(location_is(page.url(), "#/demo"), "demo login lands directly on prototype tour «رحلة العرض التفاعلي»");
  check(await page.locator(".demo-card").count() === 4, "demo hub shows all 4 sequential stations");
  await noOverflow("demo_hub");
  await shotBoth("00b_demo_hub");
  // Step 1 direct launch skips extra welcome screen and offers instant sample-audio button
  await page.locator('[data-act="start-tour"]').click();
  await page.locator('[data-act="sample-audio"]').waitFor();
  check(await page.getByRole("button", { name: "سجّل" }).isVisible(), "demo step 1 opens reading board directly with live + sample buttons");
  await shotBoth("00c_demo_step1_read");
  await page.locator('[data-act="sample-audio"]').click();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(page.url(), "#/review/") && await page.locator(".demo-strip .demo-step-pill.on").innerText().then((t) => /تأكيد المعلم/.test(t)), "sample audio jumps straight to Step 2 «تأكيد المعلم» with active tour strip");
  await nav("رحلة العرض").click();
  await page.getByRole("heading", { name: "رحلة العرض التفاعلي" }).waitFor();
  // Reset demo workspace back to clean seed before testing school views
  await page.getByRole("button", { name: "إعادة ضبط" }).click();
  await page.getByRole("button", { name: "تأكيد الضبط؟" }).click();
  await page.getByText("أُعيد ضبط العرض").waitFor();

  // ---------------- «الرئيسية»: MTSS/RTI teacher classroom hub
  await page.getByRole("link", { name: "لوحة المعلم" }).click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await page.locator("a.dec").first().waitFor();
  await page.locator(".rti-tile").first().waitFor();
  check(location_is(page.url(), "#/home"), "teacher hub opens at «الرئيسية»");
  const types = await page.locator("a.dec").evaluateAll((els) => els.map((e) => e.dataset.type));
  check(await page.locator(".side nav a").evaluateAll((e) => e.map((x) => x.textContent.replace(/[٠-٩\d]+$/, "").trim()).join("|")) === "رحلة العرض|الرئيسية|الطلاب|النصوص", "demo teacher nav: رحلة العرض + 3 core items (الرئيسية، الطلاب، النصوص)");
  check(await page.locator(".side-foot a[data-to=admin]").count() === 0 && await page.locator(".side-foot button[aria-label=خروج]").count() === 1, "demo sidebar hides admin link and exposes sign out");
  check(await page.locator(".amenu").count() === 0, "teacher side has no admin menu");
  check(types.length >= 3 && ["review", "letters", "result"].every((t) => types.includes(t)), "«ينتظر قرارك»: demo inbox has review, letters, result");
  check(await badge() === types.length && await nav("الرئيسية").locator(".badge").count() === 1, "the badge sits on «الرئيسية» and counts waiting decisions");
  const tiles = await page.locator(".rti-tile").evaluateAll((els) => els.map((e) => [e.dataset.k, e.getAttribute("href"), e.innerText.replace(/\s+/g, " ")]));
  check(tiles.length === 4 && tiles.map((t) => t[1]).join() === "#/students/priority,#/students/watch,#/students/normal,#/students/unmeasured", "«مستويات الدعم في الصف»: four MTSS/RTI tiles");
  check(await page.locator(".grp-item").count() >= 1, "home clusters students into MTSS subskill support groups");
  await noOverflow("home");
  await shotBoth("01_home");

  // ---------------- «النصوص»: 18 leveled passages + grade filter chips
  await nav("النصوص").click();
  await page.getByRole("heading", { name: "النصوص" }).waitFor();
  await page.locator("table tbody tr").first().waitFor();
  check(await page.locator("table tbody tr").count() === 18, "library loads all 18 leveled passages");
  for (const [lv, exp] of [["الأول", 4], ["الثاني", 6], ["الثالث", 4], ["الرابع", 2], ["مخترعة", 2], ["الكل", 18]]) {
    const btn = page.locator('[role=group][aria-label="تصفية حسب الصف"]').getByRole("button", { name: new RegExp(`^${lv}\\s*\\(`) });
    await btn.click();
    await page.waitForTimeout(100);
    check(await page.locator("table tbody tr").count() === exp, `library filter «${lv}»: ${exp} passages`);
  }
  await shotBoth("02_texts_library");

  // ---------------- «الصفوف»: tucked cleanly inside «الطلاب» header
  await nav("الطلاب").click();
  await page.getByRole("heading", { name: "الطلاب" }).waitFor();
  await page.getByRole("link", { name: "الصفوف" }).click();
  await page.getByRole("heading", { name: "الصفوف" }).waitFor();
  await page.locator(".class-card").first().waitFor();
  check(await page.locator(".class-card").count() >= 1, "classrooms page lists the seeded classroom");
  await noOverflow("classrooms");

  // ---------------- review result -> «الخلاصة» -> inline practice checklist -> assign page -> next decision
  await nav("الرئيسية").click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await page.locator('a.dec[data-type="review"]').click();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(await page.locator("[data-sec=summary]").isVisible() && await page.locator("[data-sec=khulasa]").count() === 0, "result: summary line on top, no «الخلاصة» while decisions are open");
  check(await page.locator("[data-status=open]").innerText().then((t) => /يحتاج مراجعتك \d/.test(t)), "result: status tag «يحتاج مراجعتك N»");
  // Clicking a flagged word chip selects it and immediately plays its isolated audio clip with zero error toasts.
  const audioReq = page.waitForResponse((r) => r.url().includes("/api/cases/reading_01_errors/audio") && r.status() === 200).catch(() => null);
  await page.locator(".wchip.flag").nth(1).click();
  await audioReq;
  await page.waitForTimeout(250);
  check(await page.locator(".toast.err").count() === 0, "clicking flagged word plays its clip cleanly without error toast");
  await page.getByRole("button", { name: "اعتماد البقية كأخطاء" }).click();
  await page.locator("[data-sec=khulasa]").waitFor();
  check(await page.locator("[data-status=done]").innerText() === "راجعتها" && /أخطاء/.test(await page.locator(".k-line").innerText()), "everything reviewed: tag «راجعتها» and «الخلاصة» line: " + await page.locator(".k-line").innerText());
  check(await page.locator("[data-sec=khulasa]").getByRole("button", { name: /ابدأ التدريب/ }).isVisible(), "«الخلاصة» offers direct «ابدأ التدريب» button");
  await shotBoth("20_result_khulasa");
  // Also verify standalone #/assign/c1_inbox page («حفظ لوقت لاحق» and «سلّم للطفل»)
  await hash("assign/c1_inbox");
  await page.getByRole("heading", { name: "التدريب" }).waitFor();
  await page.locator("input[type=checkbox]").first().waitFor();
  check(await page.getByRole("button", { name: "سلّم للطفل" }).isEnabled() && await page.getByRole("button", { name: "حفظ لوقت لاحق" }).isEnabled(), "assign page: «سلّم للطفل» next to «حفظ لوقت لاحق»");
  await page.getByRole("button", { name: "حفظ لوقت لاحق" }).click();
  await page.waitForFunction(() => /#\/(letters|report|home)/.test(location.hash));
  check(true, "after saving assignment for later, next inbox decision opens");
  await nav("الرئيسية").click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await page.locator("a.dec").first().waitFor();
  check(await page.locator('a.dec[data-type="review"]').count() === 0 && await badgeIs(types.length - 1), "decided review is gone, badge drops");

  // ---------------- re-reading result: before -> after, transfer check, teacher/parent/print, decision (stored)
  await page.locator('a.dec[data-type="result"]').click();
  await page.getByRole("heading", { name: "التقرير" }).waitFor();
  await page.locator("[data-sec=reread]").waitFor();
  const rr = await page.locator("[data-sec=reread]").innerText();
  check(/قبل \S+ متعثرة/.test(rr) && /بعد \S+/.test(rr), "report: re-reading line shows before and after: " + rr.replace(/\s+/g, " "));
  check(await page.locator("[data-sec=measures] .rp-kpi").count() === 3, "report: 3-card metrics strip (reading, reread, transfer)");
  check(await page.locator("[data-sec=words] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الكلمة|نوع الخطأ|النتيجة بعد التدريب", "report words table: الكلمة|نوع الخطأ|النتيجة بعد التدريب");
  check(await page.locator("[data-sec=paper] [data-d]").count() === 0 && await page.locator("[data-sec=decision] [data-d]").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "استمر بالتدريب|عدّل الخطة|إحالة لمختص", "«قرار المعلم» is outside the printed paper: استمر بالتدريب | عدّل الخطة | إحالة لمختص");
  await page.locator('[data-sec=decision] [data-d="continue"]').click();
  await page.waitForFunction(() => document.querySelector('[data-d="continue"]')?.getAttribute("aria-pressed") === "true");
  await page.reload();
  await page.locator("[data-sec=decision]").waitFor();
  check(await page.locator('[data-d="continue"]').getAttribute("aria-pressed") === "true", "the re-reading decision is stored (survives reload)");
  await page.emulateMedia({ media: "print" });
  check(await page.locator("[data-sec=decision]").isHidden() && await page.locator(".side").isHidden() && await page.locator("[data-sec=paper]").isVisible(), "print: decision and side menu are hidden, report stays");
  await page.emulateMedia({ media: "screen" });
  await shotBoth("21_report_teacher");
  await page.getByRole("button", { name: "أهل", exact: true }).click();
  await page.locator("[data-sec=paper][data-v=parent]").waitFor();
  check(await page.locator("[data-sec=words] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الكلمة|النتيجة بعد التدريب" && await page.locator("[data-sec=decision] [data-d]").count() === 0, "parent version: no technical error-type column, no teacher decision buttons");
  await shotBoth("21_report_parent");
  await page.getByRole("button", { name: "معلم", exact: true }).click();
  await page.locator("[data-sec=decision] [data-d]").first().waitFor();
  await page.locator("a[data-next]").waitFor();
  check(await page.locator("a[data-next]").getAttribute("data-next") === "1", "report offers «التالي» while a decision waits");
  await page.locator("a[data-next]").click();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  await page.locator(".lcell").first().waitFor();
  for (let i = 0; i < 8 && !(await page.locator("a[data-next]").count()); i++) {
    await page.locator("[data-sec=panel]").getByRole("button", { name: "خطأ", exact: true }).click();
    await page.waitForTimeout(450);
  }
  await page.locator("[data-sec=khulasa]").waitFor();
  check(/الحروف المتشابهة بالنقاط/.test(await page.locator(".k-line").innerText()), "letters result: «الخلاصة» says which confusable letters: " + await page.locator(".k-line").innerText());
  check(await page.locator("[data-sec=khulasa] a.btn", { hasText: "الملف" }).count() === 1, "letters «الخلاصة» exposes secondary «الملف»");
  await shotBoth("22_letters_khulasa");
  await page.locator("a[data-next]").waitFor();
  check(await page.locator("a[data-next]").getAttribute("data-next") === "0" && (await page.locator("a[data-next]").innerText()).trim() === "الرئيسية", "last decision done: button returns to «الرئيسية»");
  await page.locator("a[data-next]").click();
  await page.getByText("لا قرارات معلّقة").waitFor();
  check(await page.locator("a.dec").count() === 0 && await badgeIs(0), "all resolved: empty state with no badge");
  check(await page.locator(".empty").getByRole("link", { name: /اختر طالباً للتقييم/ }).count() === 1, "empty inbox: one clear action «اختر طالباً للتقييم»");
  await shotBoth("23_home_empty");

  // ---------------- «الطلاب»: 5-column table, MTSS tier filters + instant search
  await nav("الطلاب").click();
  await page.getByRole("heading", { name: "الطلاب" }).waitFor();
  await page.locator("table.stu").waitFor();
  check(await page.locator("table.stu tbody tr").count() === 4, "students: one row per child");
  check(await page.locator("table.stu thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الطالب|الحالة|القراءة|المهارة|إجراء", "students table columns: الطالب|الحالة|القراءة|المهارة|إجراء");
  check(await page.locator("table.stu a.who").evaluateAll((e) => e.map((x) => x.querySelector(".wn").textContent).join("|")) === "سلمى|يوسف|ليان|عمر", "students: demo children show names, not codes");
  check(await page.locator('table.stu tr[data-code="c3"] a.who').getAttribute("title") === "الرمز c3" && await page.locator('table.stu tr[data-code="c3"] .av').innerText() === "ل", "name with initial avatar; code only in tooltip");
  await page.locator('input[aria-label="بحث عن طالب"]').fill("ليان");
  await page.waitForTimeout(150);
  check(await page.locator("table.stu tbody tr").count() === 1, "students instant search narrows to ليان");
  await page.locator('button[aria-label="مسح البحث"]').click();
  await page.waitForFunction(() => document.querySelectorAll("table.stu tbody tr").length === 4);
  await shotBoth("24_students");
  await noOverflow("students");

  // ---------------- profile: 4 tabs, rename via pencil icon, errors, progress, sessions
  await page.locator("table.stu a.who", { hasText: "ليان" }).click();
  await page.getByRole("heading", { name: "ليان" }).waitFor();
  await page.locator("[data-sec=measures]").waitFor();
  check(await page.locator(".tabs .tab").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الملخص|الجلسات|الأخطاء|التقدم" && await page.locator("[role=tabpanel]").count() === 1, "profile: four tabs, one panel visible at a time");
  check(await page.locator("[data-sec=measures] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "المقياس|آخر قياس|التغيّر", "«الملخص»: table المقياس|آخر قياس|التغيّر");
  check(await page.locator("[data-sec=measures] tbody td:first-child").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الحروف|دقة القراءة|السرعة", "«الملخص»: rows الحروف، دقة القراءة، السرعة");
  check(/المهارة المستهدفة/.test(await page.locator("[data-sec=plan]").innerText()) && /مسند/.test(await page.locator("[data-sec=plan]").innerText()), "«الملخص»: target skill line and current assigned training tag");
  await page.locator('button[aria-label="تعديل الاسم"]').click();
  await page.locator('[data-f=name]').fill("ليان ن");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await page.getByRole("heading", { name: "ليان ن" }).waitFor();
  check((await api_names(page))["c3"] === "ليان ن", "rename: profile shows new name and API stores it");
  await page.locator('button[aria-label="تعديل الاسم"]').click();
  await page.locator('[data-f=name]').fill("ليان");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await page.getByRole("heading", { name: "ليان", exact: true }).waitFor();
  await shotBoth("25_profile_c3_summary");
  await noOverflow("profile");
  await page.locator('.tab[data-tab="ses"]').click();
  await page.locator("[data-sec=sessions] tbody tr").first().waitFor();
  check(await page.locator("[data-sec=sessions] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).filter(Boolean).join("|")) === "التاريخ|النوع|النتيجة|الحالة" && await page.locator("[data-sec=sessions] tbody tr").count() >= 4, "«الجلسات»: table التاريخ|النوع|النتيجة|الحالة");
  await page.locator('.tab[data-tab="err"]').click();
  await page.locator("[data-sec=errors]").waitFor();
  check(await page.locator("[data-sec=errors] tbody tr").count() >= 1, "«الأخطاء»: lists confirmed struggling words");
  await page.locator('.tab[data-tab="prog"]').click();
  await page.locator("[data-sec=progress] svg.chart").waitFor();
  check(await page.locator("[data-sec=progress] svg.chart circle").count() >= 4 && await page.locator("[data-sec=progress] [data-re]").count() >= 1, "«التقدم»: line chart + re-reading before/after");
  await page.locator('.tab[data-tab="ses"]').click();
  await page.locator('[data-sec=sessions] tr[data-type="letters"]').first().click();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(page.url(), "#/letters/"), "a session opens its result page");
  await page.goBack();
  await page.getByRole("heading", { name: "ليان" }).waitFor();

  // ---------------- child chrome clean & lock hold returns to teacher home + c3 5-board showcase drill -> reread
  await page.getByRole("link", { name: "سلّم للتدريب" }).click();
  await page.getByRole("heading", { name: "بدء تقييم" }).waitFor();
  await page.locator(".kinds").waitFor();
  await page.locator('.kind[data-k="task"].sel').waitFor();
  check(!(await page.locator('.kind[data-k="read"]').isDisabled()), "assess: student preselected, waiting practice chosen by default, new reading stays unlocked");
  await shot("26_assess_task");
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: /مرحباً/ }).waitFor();
  check(await page.locator(".side").count() === 0 && await page.locator("nav").count() === 0 && !/الإدارة|الطلاب|التقارير|خروج/.test(await page.locator("body").innerText()), "child screen: zero teacher/admin chrome");
  await page.getByRole("button", { name: /المعلم/ }).hover();
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await page.waitForFunction(() => location.hash === "#/home");
  await page.locator(".side nav").waitFor();
  check(true, "child lock (held) returns to teacher home");

  // Re-enter c3 child showcase drill and play all 5 Arabic boards -> transfer/reread
  await hash("assess/c3");
  await page.locator('.kind[data-k="task"].sel').waitFor();
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: /مرحباً/ }).waitFor();
  await shot("27_child_welcome");
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.locator("[data-game=nabrah-bridge]").waitFor();
  await page.waitForTimeout(380);
  await shot("28_child_drill");

  const showcaseModes = [];
  for (let roundIdx = 0; roundIdx < 10; roundIdx++) {
    await page.waitForTimeout(240);
    const mode = await page.locator("[data-game=nabrah-bridge]").getAttribute("data-mode");
    if (mode === "bridge_complete") break;
    showcaseModes.push(mode);
    for (let t = 0; t < 8; t++) {
      if ((await page.locator(".nb-next-btn").count()) > 0) break;
      const opt = page.locator(".opt:not([disabled])").first();
      if ((await opt.count()) > 0) await opt.click();
      await page.waitForTimeout(140);
    }
    await page.locator(".nb-next-btn").waitFor({ timeout: 6000 });
    await page.locator(".nb-next-btn").click();
  }
  check(new Set(showcaseModes).size >= 5, `c3 child drill rendered ${new Set(showcaseModes).size} distinct showcase Arabic boards: ${showcaseModes.join(", ")}`);
  await page.locator("[data-sec=bridge-chest] .nb-next-btn").click();

  // Handle optional unseen transfer check before re-reading
  await page.waitForTimeout(400);
  if (await page.locator("[data-sec=transfer-check]").count()) {
    const cards = page.locator("[data-sec=transfer-check] .transfer-card");
    const cnt = await cards.count();
    for (let k = 0; k < cnt; k++) {
      await cards.nth(k).getByRole("button", { name: /قرأها صح/ }).click();
      await page.waitForTimeout(100);
    }
    await page.getByRole("button", { name: "متابعة" }).click();
  }
  await page.getByRole("heading", { name: "اقرأ الجملة مرة ثانية" }).waitFor({ timeout: 8000 });
  await shot("29_child_reread");
  check(true, "c3 showcase drill finishes and moves to re-reading");

  // ---------------- assess grade pre-filter + letters assessment (partial retry + full)
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${BASE}/`);
  await page.reload();
  await page.getByRole("button", { name: /تجربة/ }).click();
  await page.getByRole("heading", { name: "رحلة العرض التفاعلي" }).waitFor();
  await hash("assess");
  await page.getByRole("heading", { name: "بدء تقييم" }).waitFor();
  check(await page.locator(".kinds").count() === 0, "assess: step 1 picks the student, types appear after");
  await page.locator(".stu-pick-row", { hasText: "عمر" }).click();
  await page.locator(".kinds").waitFor();
  check(await page.locator(".kind").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "قراءة نص|الحروف", "assess: two big cards «قراءة نص» | «الحروف»");
  await page.locator('.kind[data-k="read"]').click();
  check(await page.getByRole("button", { name: "سلّم للطفل" }).isDisabled(), "reading needs a text before «سلّم للطفل»");
  const assessLevels = page.locator('[role=group][aria-label="مستوى النص"]');
  check(await assessLevels.getByRole("button", { name: /^الثاني\s*\(/ }).getAttribute("aria-pressed") === "true", "assess: auto grade pre-filter «الثاني» active for عمر (c4)");
  check(await page.locator('[role=group][aria-label="النص"] button.text-card').count() === 6, "assess: Grade 2 pre-filter shows 6 passages");
  await shot("30_assess_read");
  await page.locator('.kind[data-k="letters"]').click();
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: /مرحباً/ }).waitFor();
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.locator(".lgrid.child .lcell").first().waitFor();
  check(await page.locator(".lgrid.child .lcell").count() === 20, "child sees the 20-letter grid after one «سلّم للطفل»");
  const childText = await page.locator("body").innerText();
  check(!/\d+\s*[:\/]\s*\d+/.test(childText) && !/خطأ|صحيح/.test(childText), "child grid: no timer, no counters, no error words");
  await shot("31_child_letters");
  fakePartial = true;
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  check(await page.locator(".meter.on i").count() >= 15 && await page.locator(".meter.on i").evaluateAll((e) => new Set(e.map((x) => x.style.transform)).size > 1), "recording: live level bars follow the voice");
  check(!/\d+\s*[:\/]\s*\d+/.test(await page.locator(".rec-zone").innerText()), "recording: no timer or counter for the child");
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.locator("#lagain").waitFor({ timeout: 15000 });
  check(await page.locator("#lagain").innerText() === "كل الحروف" && await page.getByRole("heading", { name: "أحسنت" }).count() === 0, "partial reading: no praise, prompt «كل الحروف»");
  fakePartial = false;
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.getByRole("heading", { name: "أحسنت" }).waitFor({ timeout: 15000 });
  await shot("32_child_letters_done");
  check(fakeCalls.length === 2 && fakeCalls.every((c) => c.task === "letters" && c.ref.split(" ").length === 20), "child recordings are analysed in letter mode");

  const lockBtn = page.getByRole("button", { name: /المعلم/ });
  await lockBtn.hover();
  await page.mouse.down();
  await page.waitForTimeout(2000);
  await page.mouse.up();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(await page.url(), "#/letters/"), "child mode: the green «المعلم» button opens the letters result");
  await page.locator(".lcell").first().waitFor();
  check(await page.locator(".lcell").count() === 20 && await page.locator('.lcell[data-s="err"]').count() === 1, "result grid: 20 letters, one flagged");
  check(/^\d+\/20$/.test(await page.locator("[data-score]").innerText()) && await page.locator("[data-sec=khulasa]").count() === 0, "letters result: score x/20, no «الخلاصة» before review");
  await shotBoth("33_result_letters_open");
  await page.locator("[data-sec=panel]").getByRole("button", { name: "سليم", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("[data-score]")?.textContent.trim() === "20/20");
  check(await page.locator('.lcell[data-s="err"]').count() === 0, "teacher marks flagged letter fine: 20/20");
  await page.locator("[data-sec=khulasa]").waitFor();
  check(await page.locator(".k-line").innerText() === "لا أخطاء في الحروف المقروءة" && await page.locator("[data-sec=khulasa] a.btn.p").innerText() === "الملف", "no errors: «الخلاصة» says so, only action is «الملف»");

  // incomplete letters attempt: «ناقصة», unread cells muted, one «إعادة» button, no «الخلاصة»
  fakePartial = true;
  const incSid = await page.evaluate(async () => {
    const h = { Authorization: `Bearer ${JSON.parse(sessionStorage.getItem("nabrah.session")).token}` };
    const a = await (await fetch("/api/probes/letters/assign", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ student_id: "c4" }) })).json();
    const n = 24000, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / 16000)), true);
    const form = new FormData();
    form.append("audio", new Blob([buf], { type: "audio/wav" }), "rec.wav");
    await fetch(`/api/probes/letters/${a.session_id}/audio`, { method: "POST", headers: h, body: form });
    return a.session_id;
  });
  fakePartial = false;
  await go_to(page, `${BASE}/#/letters/${incSid}`);
  await page.locator(".lcell").first().waitFor();
  check(await page.locator('.lcell[data-s="unread"]').count() >= 14 && await page.locator('.lcell[data-s="unread"]').first().getAttribute("title") === "لم يُقرأ", "incomplete attempt: unread cells muted with tooltip");
  check(await page.locator("[data-sec=summary] .tag", { hasText: "ناقصة" }).count() === 1 && await page.getByRole("button", { name: "إعادة" }).count() === 1 && await page.locator("[data-sec=khulasa]").count() === 0, "incomplete attempt: «ناقصة», «إعادة», no «الخلاصة»");
  const sumText = await page.locator("[data-score]").innerText();
  check(/^\d+\/\d+$/.test(sumText.trim()) && Number(sumText.split("/")[1]) <= 6, "summary shows correct/read, not /20");
  await page.getByRole("button", { name: "إعادة" }).click();
  await page.getByText("أُسندت الحروف").waitFor();
  check(true, "«إعادة» assigns the same task again");

  // seeded demo letters result: change one code, persists after reload
  await go_to(page, `${BASE}/#/letters/demo_letters_c2`);
  await page.locator(".lcell").first().waitFor();
  check(await page.getByText("بالغ / تجريبي").count() >= 1, "demo letters result is labelled");
  const demoErr = page.locator('.lcell[data-s="err"]');
  check(await demoErr.count() === 5, "demo grid: five flagged letters");
  await demoErr.first().click();
  await page.locator("[data-sec=panel]").getByRole("button", { name: "المزيد" }).click();
  await page.getByRole("button", { name: "تبديل مواضع", exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "تبديل مواضع" && b.getAttribute("aria-pressed") === "true"));
  await page.reload();
  await page.locator(".lcell").first().waitFor();
  await page.locator('.lcell[data-s="err"]').first().click();
  await page.locator("[data-sec=panel]").getByRole("button", { name: "المزيد" }).click();
  check(await page.getByRole("button", { name: "تبديل مواضع", exact: true }).getAttribute("aria-pressed") === "true", "changed code persists after reload");

  // ---------------- reading through child mode: green «المعلم» button opens reading result
  await go_to(page, `${BASE}/#/assess/c2`);
  await page.locator(".kinds").waitFor();
  await page.locator('.kind[data-k="read"]').click();
  await page.locator('[role=group][aria-label="النص"] button.text-card').first().click();
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: /مرحباً/ }).waitFor();
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.getByRole("button", { name: "سجّل" }).waitFor();
  await shotBoth("38_child_reading");
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  // Verify calm EGRA 2-question comprehension check appears after reading a story passage
  await page.locator("[data-sec=comprehension]").waitFor({ timeout: 20000 });
  check((await page.locator("[data-sec=comprehension] .nb-comp-opt").count()) === 3, "child reading: calm EGRA comprehension check renders 3 vocalized options");
  await shotBoth("38b_child_comprehension");
  // Answer question 1 (or click until solved) then skip question 2 to test both interactive answer and skip button
  for (let t = 0; t < 3; t++) {
    const opt = page.locator("[data-sec=comprehension] .nb-comp-opt:not([disabled])").first();
    if (!(await opt.count())) break;
    await opt.click();
    await page.waitForTimeout(250);
    if ((await page.locator("[data-sec=comprehension] .nb-comp-opt.right").count()) > 0) break;
  }
  await page.waitForTimeout(1100);
  if (await page.locator('[data-act="skip-comprehension"]').count()) {
    await page.locator('[data-act="skip-comprehension"]').click();
  }
  await page.getByRole("heading", { name: "شكراً" }).waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: /المعلم/ }).hover();
  await page.mouse.down();
  await page.waitForTimeout(2000);
  await page.mouse.up();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(page.url(), "#/review/") && await page.locator("[data-sec=summary] [data-score]").isVisible(), "child mode: green «المعلم» button opens reading result");
  await shotBoth("37_result_reading_new");

  // ---------------- new student with name + intake; without name fallback is «طالب N»
  await go_to(page, `${BASE}/#/new`);
  await page.locator("label", { hasText: "اسم الطالب" }).locator("input").fill("  نور   الهدى  ");
  await page.locator("label.chk", { hasText: "موافقة ولي الأمر" }).locator("input").check();
  await page.getByRole("button", { name: /بطاقة البداية/ }).click();
  await page.getByRole("button", { name: "خليجية", exact: true }).click();
  await page.getByRole("button", { name: "حفظ" }).click();
  await page.getByRole("heading", { name: "نور الهدى" }).waitFor();
  await page.locator("[data-sec=screening]").waitFor();
  check(true, "new student: name + intake saved, empty profile opens with screening tag");
  await go_to(page, `${BASE}/#/new`);
  await page.locator("label.chk", { hasText: "موافقة ولي الأمر" }).locator("input").check();
  await page.getByRole("button", { name: "حفظ" }).click();
  await page.getByRole("heading", { name: /طالب [6٦]/ }).waitFor();
  check(true, "no name: «طالب N» fallback");

  // ---------------- redirects in demo workspace & real admin shell + self-test accuracy + teacher role boundaries
  await go_to(page, `${BASE}/#/home`);
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await hash("class");
  await page.getByRole("heading", { name: "الصفوف" }).waitFor();
  check(location_is(page.url(), "#/classrooms"), "#/class redirects to #/classrooms");
  await hash("decisions");
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(location_is(page.url(), "#/home"), "#/decisions redirects to «الرئيسية»");
  await hash("admin/eval");
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(location_is(page.url(), "#/home"), "demo workspace redirects #/admin/* back to «الرئيسية»");

  // Real admin account: full AdminShell, all 10 routes, self-test accuracy
  const login = async (email) => (await (await fetch(`${BASE}/api/login/google`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credential: `dev:${email}` }) })).json());
  const admin = await login("admin@test.example");
  await page.evaluate((s) => sessionStorage.setItem("nabrah.session", JSON.stringify(s)), admin);
  await page.goto(`${BASE}/#/home`);
  await page.reload();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(await page.locator(".side-foot a[data-to=admin]").count() === 1, "real admin sees «الإدارة» link on teacher side");
  await page.locator(".side-foot a[data-to=admin]").click();
  await page.locator(".amenu").waitFor();
  await page.getByRole("heading", { name: "التقييم" }).waitFor();
  check(location_is(page.url(), "#/admin/eval"), "one click to admin side opens #/admin/eval");
  check((await page.locator(".adm .brand").innerText()).trim() === "نبرة · إدارة", "admin header: «نبرة · إدارة»");
  check(await page.locator(".amenu nav a").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "التقييم|الدقة|الإعدادات|الوسم|رفع|النصوص|الحسابات|الموافقات|التصدير والحذف|التقنيات والنماذج", "real admin menu lists all 10 governance & research tools");
  for (const [route, navLbl, head] of [
    ["eval", "التقييم", "التقييم"], ["accuracy", "الدقة", "الدقة"], ["settings", "الإعدادات", "الإعدادات"],
    ["queue", "الوسم", "الوسم"], ["upload", "رفع", "رفع"], ["texts", "النصوص", "النصوص"],
    ["users", "الحسابات", "الحسابات"], ["consent", "الموافقات", "الموافقات"],
    ["data", "التصدير والحذف", "التصدير والحذف"], ["disclosure", "التقنيات والنماذج", "التقنيات والنماذج"],
  ]) {
    await hash(`admin/${route}`);
    await page.getByRole("heading", { name: head, exact: true }).waitFor();
    check(await page.locator(".amenu nav a.on").innerText() === navLbl, `admin screen opens cleanly: ${route}`);
  }
  await hash("accuracy");
  await page.getByRole("heading", { name: "الدقة" }).waitFor();
  check(location_is(page.url(), "#/admin/accuracy"), "real admin #/accuracy redirects to #/admin/accuracy");
  check(await page.locator("[data-sec=history]").count() === 0 && await page.locator("[data-sec=compare]").count() === 0, "no seeded accuracy numbers before a real self-test");
  await page.locator(".lgrid .lcell").nth(0).click();
  await page.locator(".lgrid .lcell").nth(3).click();
  check(await page.locator("[data-sel]").innerText() === "2", "self-test: two letters chosen on purpose");
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.waitForFunction(() => document.querySelector('[data-sec=compare] .stat3[data-k="planned"] b')?.textContent === "2", null, { timeout: 15000 });
  const num = async (k) => (await page.locator(`[data-sec=compare] .stat3[data-k="${k}"] b`).innerText()).trim();
  check([await num("planned"), await num("caught"), await num("missed"), await num("false")].join() === "2,1,1,0", "self-test result: 2 planned, 1 caught, 1 missed, 0 false alarms");
  check(await page.locator('[data-sec=compare] [data-k="recall"]').innerText() === "50٪" && await page.locator('[data-sec=compare] [data-k="precision"]').innerText() === "100٪", "self-test metrics: recall 50%, precision 100%");
  check(fakeCalls.length === 5 && fakeCalls[4].task === "letters" && fakeCalls[4].ref.split(" ").length === 20, "self-test analysed in letter mode (task=letters)");
  await page.waitForFunction(() => document.querySelectorAll("[data-sec=history] button[aria-pressed]").length === 1);
  await shotBoth("36_accuracy_new");
  await page.locator(".side-foot a[data-to=teacher]").click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(await page.locator(".amenu").count() === 0 && await page.locator(".side nav a").count() === 3, "one click back to teacher side (3 core nav items)");

  // Plain teacher account: no admin link, admin routes redirect home, server returns 403
  await fetch(`${BASE}/api/users`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ email: "teacher@test.example" }) });
  const teacher = await login("teacher@test.example");
  check(teacher.role === "teacher", "second account has the teacher role");
  await page.evaluate((s) => sessionStorage.setItem("nabrah.session", JSON.stringify(s)), teacher);
  await page.goto(`${BASE}/#/home`);
  await page.reload();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(await page.locator(".side-foot a[data-to=admin]").count() === 0 && await page.locator(".side nav a").count() === 3, "teacher account: three calm nav items, no «الإدارة» link");
  for (const r of ["admin/eval", "admin/users", "admin/disclosure", "accuracy"]) {
    await hash(r);
    await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
    check(location_is(page.url(), "#/home") && await page.locator(".amenu").count() === 0, `teacher account: #/${r} leads back to «الرئيسية»`);
  }
  check((await (await fetch(`${BASE}/api/eval?group=child`, { headers: { Authorization: `Bearer ${teacher.token}` } })).status) === 403, "server refuses admin endpoints for a teacher token");
  check(errors.filter((e) => !/favicon|Failed to load resource/.test(e)).length === 0, "no browser errors: " + errors.join(" | "));
  await browser.close();
  console.log("UI FLOW PASS; screenshots in", SHOTS);
} catch (e) {
  console.error(String(e));
  try { const pg = browser.contexts()[0].pages()[0]; console.error("URL:", pg.url()); console.error((await pg.locator("body").innerText()).slice(0, 600)); await pg.screenshot({ path: join(SHOTS, "99_fail.png") }); } catch { /* no page */ }
  process.exitCode = 1;
} finally {
  try { await browser?.close(); } catch { /* already closed */ }
  stop();
}
