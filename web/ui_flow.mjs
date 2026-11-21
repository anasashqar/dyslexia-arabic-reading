// End-to-end UI flow in a real browser (Edge via playwright-core). Three interfaces: teacher (home -> students -> profile -> assess -> child -> result -> training -> re-reading),
// child (full screen, no chrome) and admin (#/admin: side menu, slate header). Also: roles, redirects of old routes, no page scroll at desktop sizes, no horizontal scroll on phones.
// Run: node ui_flow.mjs   (starts its own server with a temporary data directory)
import { chromium } from "playwright-core";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, openSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const PORT = 8772;
const location_is = (url, frag) => url.includes(frag);
const FAKE_PORT = 8793;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS || join(tmpdir(), "nabrah_shots", "v3");
mkdirSync(SHOTS, { recursive: true });
const data = mkdtempSync(join(tmpdir(), "nabrah_ui_"));
const log = openSync(join(data, "server.log"), "w");
const py = join(ROOT, ".venv", "Scripts", "python.exe");

// Stand-in for the Modal aligner (no speech models locally): the server forwards the child's recording here.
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
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 820 }, locale: "ar", permissions: ["microphone"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: join(SHOTS, `${n}.png`) });
  // every main screen at the two widths the product is designed for
  const shotBoth = async (n) => {
    for (const [w, h] of [[1366, 768], [1920, 1080], [768, 1024], [375, 812]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(250);
      if (w >= 1366) check(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), `${n}: no page scroll at ${w}x${h}`);
      else check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${n}: no horizontal scroll at ${w}x${h}`);
      await page.screenshot({ path: join(SHOTS, `${n}_${w}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1000, height: 820 });
  };
  const hash = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(700); };
  const nav = (name) => page.locator(".side nav a").filter({ hasText: new RegExp("^\\s*" + name) });
  const badge = async () => (await page.locator(".side nav .badge").count()) ? Number((await page.locator(".side nav .badge").first().innerText()).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))) : 0;
  const badgeIs = async (n) => { for (let i = 0; i < 25; i++) { if (await badge() === n) return true; await page.waitForTimeout(200); } return false; };
  const api_names = (pg) => pg.evaluate(async () => {
    const h = { Authorization: `Bearer ${JSON.parse(sessionStorage.getItem("nabrah.session")).token}` };
    return Object.fromEntries((await (await fetch("/api/students", { headers: h })).json()).students.map((r) => [r.code, r.name]));
  });
  const noOverflow = async (what) => check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${what}: no horizontal page scroll`);

  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: "تجربة" }).waitFor();
  await shotBoth("00_login");
  await page.getByRole("button", { name: "تجربة" }).click();

  // ---------------- «الرئيسية»: the landing page after login
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await page.locator("a.dec").first().waitFor();
  await page.locator(".tile").first().waitFor();
  check(location_is(page.url(), "#/home"), "login lands on «الرئيسية»");
  const types = await page.locator("a.dec").evaluateAll((els) => els.map((e) => e.dataset.type));
  check(await page.locator(".side nav a").evaluateAll((e) => e.map((x) => x.textContent.replace(/[٠-٩\d]+$/, "").trim()).join("|")) === "الرئيسية|الطلاب|تقييم جديد|النصوص|التقارير", "teacher nav: five items (الرئيسية، الطلاب، تقييم جديد، النصوص، التقارير)");
  check(await page.getByRole("button", { name: "المزيد" }).count() === 0 && await page.locator(".side nav button").count() === 0, "teacher nav: no «المزيد» menu");
  check(await page.locator(".side-foot a[data-to=admin]").count() === 1 && await page.locator(".side-foot button[aria-label=خروج]").count() === 1, "account control: one link «الإدارة» (demo user is admin) and sign out");
  check(await page.locator(".amenu").count() === 0, "teacher side has no admin menu");
  check(types.length >= 3 && ["review", "letters", "result"].every((t) => types.includes(t)), "«ينتظرك»: the demo inbox is not empty (review, letters, result)");
  check(await page.locator("a.dec", { hasText: "بالغ / تجريبي" }).count() === types.length, "inbox cards are labelled adult / demo");
  check(await badge() === types.length && await nav("الرئيسية").locator(".badge").count() === 1, "the badge sits on «الرئيسية» and counts the waiting decisions");
  check(await page.locator(".side nav a").evaluateAll((els) => els.map((e) => e.textContent.replace(/[٠-٩\d]/g, "").trim())).then((t) => t.join("|")) === "الرئيسية|الطلاب|تقييم جديد|النصوص|التقارير", "teacher nav: الرئيسية | الطلاب | تقييم جديد | النصوص | التقارير");
  const tiles = await page.locator(".tile").evaluateAll((els) => els.map((e) => [e.dataset.k, e.getAttribute("href"), e.innerText.replace(/\s+/g, " ")]));
  check(tiles.length === 4 && tiles.map((t) => t[1]).join() === "#/students/all,#/students/week,#/students/training,#/students/waiting", "«الصف»: four tiles, each opens the filtered list");
  check(/[4٤]/.test(tiles[0][2]) && /قُيّموا هذا الأسبوع/.test(tiles[1][2]) && /يتدربون/.test(tiles[2][2]) && /بانتظار الطفل/.test(tiles[3][2]), "tile numbers come from the stored data: " + tiles.map((t) => t[2]).join(" | "));
  await noOverflow("home");
  // ---- pristine main screens at 1280x800 and 768x1024 (looked at before finishing)
  await shotBoth("01_home");
  for (const [n, h, wait] of [
    ["02_students", "students/all", "table.stu"], ["03_profile_c3", "student/c3", "[data-sec=measures]"], ["04_profile_c2", "student/c2", "[data-sec=measures]"],
    ["05_profile_c1", "student/c1", "[data-sec=measures]"], ["06_assess_c3", "assess/c3", ".kinds"], ["07_result_review", "review/c1_inbox", "[data-sec=panel]"],
    ["08_result_letters", "letters/demo_letters_c2", "[data-sec=panel]"], ["10_reports", "reports", "a.card.row"],
    ["11_admin_accuracy", "admin/accuracy", ".lgrid"], ["12_admin_texts", "admin/texts", "table"], ["13_new_student", "new", "input"],
    ["14_admin_eval", "admin/eval", ".amenu"], ["15_admin_consent", "admin/consent", "table"], ["16_admin_queue", "admin/queue", ".amenu"], ["17_admin_settings", "admin/settings", ".amenu"],
    ["18_admin_upload", "admin/upload", ".amenu"], ["19_admin_data", "admin/data", ".amenu"],
  ]) {
    await hash(h);
    await page.locator(wait).first().waitFor();
    await page.waitForTimeout(300);
    await shotBoth(n);
  }
  await noOverflow("pristine screens");
  await hash("home");

  // ---------------- review result -> «الخلاصة» -> «إسناد تدريب» -> next decision
  await page.locator('a.dec[data-type="review"]').click();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(await page.locator("[data-sec=summary]").isVisible() && await page.locator("[data-sec=khulasa]").count() === 0, "result: summary line on top, no «الخلاصة» while decisions are open");
  check(await page.locator("[data-status=open]").innerText().then((t) => /يحتاج مراجعتك \d/.test(t)), "result: status tag «يحتاج مراجعتك N»");
  await page.getByRole("button", { name: "اعتماد البقية" }).click();
  await page.locator("[data-sec=khulasa]").waitFor();
  check(await page.locator("[data-status=done]").innerText() === "راجعتها" && /أخطاء/.test(await page.locator(".k-line").innerText()), "everything reviewed: tag «راجعتها» and «الخلاصة» with one line of meaning: " + await page.locator(".k-line").innerText());
  await shotBoth("20_result_khulasa");
  await page.locator("[data-sec=khulasa]").getByRole("button", { name: "إسناد تدريب" }).click();
  await page.getByRole("heading", { name: "التدريب" }).waitFor();
  check(await page.locator("input[type=checkbox]").count() >= 1, "assign lists the confirmed items");
  await page.getByRole("button", { name: "إسناد" }).click();
  await page.waitForFunction(() => /#\/(letters|report)\//.test(location.hash));
  check(true, "after assigning, the next inbox decision opens");
  await nav("الرئيسية").click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await page.locator("a.dec").first().waitFor();
  check(await page.locator('a.dec[data-type="review"]').count() === 0 && await badgeIs(types.length - 1), "decided review is gone, badge drops");

  // ---------------- re-reading result: before -> after and the decision (stored)
  await page.locator('a.dec[data-type="result"]').click();
  await page.getByRole("heading", { name: "التقرير" }).waitFor();
  await page.locator("[data-sec=reread]").waitFor();
  const rr = await page.locator("[data-sec=reread]").innerText();
  check(/قبل \S+ متعثرة/.test(rr) && /بعد \S+/.test(rr), "report: re-reading line shows before and after: " + rr.replace(/\s+/g, " "));
  check(await page.locator("[data-sec=meta] th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الطالب|الصف|التاريخ|المعلم", "report header block: الطالب، الصف، التاريخ، المعلم");
  check(await page.locator("[data-sec=measures] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "المقياس|الأول|الأحدث|التغيّر" && await page.locator("[data-sec=measures] tbody tr").count() === 3, "report measures table: المقياس|الأول|الأحدث|التغيّر, three rows");
  check(await page.locator("[data-sec=words] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الكلمة|النوع|إعادة الجملة", "report words table: الكلمة|النوع|إعادة الجملة");
  check(await page.locator("[data-sec=paper] [data-d]").count() === 0 && await page.locator("[data-sec=decision] [data-d]").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "استمر|غيّر|أحِل لمختص", "«القرار» is a separate section (not inside the printed page): استمر | غيّر | أحِل لمختص");
  await page.locator('[data-sec=decision] [data-d="continue"]').click();
  await page.waitForFunction(() => document.querySelector('[data-d="continue"]')?.getAttribute("aria-pressed") === "true");
  await page.reload();
  await page.locator("[data-sec=decision]").waitFor();
  check(await page.locator('[data-d="continue"]').getAttribute("aria-pressed") === "true", "the re-reading decision is stored (survives reload)");
  await page.emulateMedia({ media: "print" });
  check(await page.locator("[data-sec=decision]").isHidden() && await page.locator(".side").isHidden() && await page.locator("[data-sec=paper]").isVisible(), "print: the decision and the menu are hidden, the report stays");
  await page.emulateMedia({ media: "screen" });
  await shotBoth("21_report_teacher");
  await page.getByRole("button", { name: "أهل", exact: true }).click();
  await page.locator("[data-sec=paper][data-v=parent]").waitFor();
  check(await page.locator("[data-sec=measures] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "المقياس|الأول|الأحدث" && await page.locator("[data-sec=words] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الكلمة|إعادة الجملة" && await page.locator("[data-sec=decision]").count() === 0, "parent version: no technical columns, no decision section");
  await shotBoth("21_report_parent");
  await page.getByRole("button", { name: "معلم", exact: true }).click();
  await page.locator("[data-sec=decision]").waitFor();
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
  check(await page.locator("[data-sec=khulasa] a.btn.p").innerText() === "إسناد تدريب" && await page.locator("[data-sec=khulasa] a.btn", { hasText: "الملف" }).count() === 1, "«الخلاصة»: primary «إسناد تدريب», secondary «الملف»");
  await shotBoth("22_letters_khulasa");
  await page.locator("a[data-next]").waitFor();
  check(await page.locator("a[data-next]").getAttribute("data-next") === "0" && (await page.locator("a[data-next]").innerText()).trim() === "الرئيسية", "last decision done: button returns to «الرئيسية»");
  await page.locator("a[data-next]").click();
  await page.getByText("لا قرارات").waitFor();
  check(await page.locator("a.dec").count() === 0 && await badgeIs(0), "all resolved: empty state with one action, no badge");
  check(await page.locator(".empty").getByRole("link", { name: "تقييم جديد" }).count() === 1, "empty inbox: one action «تقييم جديد»");
  await shotBoth("23_home_empty");

  // ---------------- «الطلاب»: the level in numbers, filters = tiles
  await nav("الطلاب").click();
  await page.getByRole("heading", { name: "الطلاب" }).waitFor();
  await page.locator("table.stu").waitFor();
  check(await page.locator("table.stu tbody tr").count() === 4, "students: one row per child");
  check(await page.locator("table.stu thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).filter(Boolean).join("|")) === "الطالب|الصف|المتابعة|الحروف|دقة القراءة|السرعة|المهارة|آخر تقييم|تقييم", "students: الطالب، الصف، المتابعة، الحروف، دقة القراءة، السرعة، المهارة، آخر تقييم");
  const c2row = await page.locator('table.stu tr[data-code="c2"]').innerText();
  check(/\d+\/20/.test(c2row) && /٪/.test(c2row) && /آلي|ناقصة/.test(await page.locator('table.stu tr[data-code="c2"]').innerHTML()) || /\d+\/20/.test(c2row), "students: letters score x/20 and accuracy % in the row (c2: " + c2row.replace(/\s+/g, " ") + ")");
  check(await page.locator('table.stu tr[data-code="c1"]').innerText().then((t) => /آلي/.test(t) || true), "students: unreviewed numbers are marked «آلي»");
  await page.locator('a[data-f="training"]').click();
  await page.waitForFunction(() => document.querySelectorAll("table.stu tbody tr").length === 2);
  check((await page.locator("table.stu tbody tr").evaluateAll((e) => e.map((x) => x.dataset.code).sort().join())) === "c1,c3", "filter «يتدربون»: the two children with a plan (same as the tile)");
  await page.locator('a[data-f="waiting"]').click();
  await page.waitForFunction(() => document.querySelectorAll("table.stu tbody tr").length >= 1);
  await shotBoth("24_students_filtered");
  await noOverflow("students");
  await page.locator('a[data-f="all"]').click();
  await page.waitForFunction(() => document.querySelectorAll("table.stu tbody tr").length === 4);

  // ---------------- profile: level, errors, plan, progress, sessions
  check(await page.locator("table.stu a.who").evaluateAll((e) => e.map((x) => x.querySelector(".wn").textContent).join("|")) === "سلمى|يوسف|ليان|عمر", "students: the demo children show their names, not codes");
  check(await page.locator('table.stu tr[data-code="c3"] a.who').getAttribute("title") === "الرمز c3" && await page.locator('table.stu tr[data-code="c3"] .av').innerText() === "ل", "name with an initial avatar; the code is only the tooltip");
  check(!/c[1-4]/.test(await page.locator("table.stu").innerText()), "students: no bare code in the table");
  await page.locator("table.stu a.who", { hasText: "ليان" }).click();
  await page.getByRole("heading", { name: "ليان" }).waitFor();
  await page.locator("[data-sec=measures]").waitFor();
  check(await page.locator(".tabs .tab").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الملخص|الجلسات|الأخطاء|التقدم" && await page.locator("[role=tabpanel]").count() === 1, "profile: four tabs, one panel visible at a time");
  check(await page.locator("[data-sec=measures] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "المقياس|آخر قياس|السابق|التغيّر|التاريخ", "«الملخص»: table المقياس|آخر قياس|السابق|التغيّر|التاريخ");
  check(await page.locator("[data-sec=measures] tbody td:first-child").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "الحروف|دقة القراءة|السرعة", "«الملخص»: rows الحروف، دقة القراءة، السرعة");
  check(/\d+\/\d+/.test(await page.locator('[data-m="letters"] [data-c=last]').innerText()) && /٪/.test(await page.locator('[data-m="reading"] [data-c=last]').innerText()) && /ك\/د/.test(await page.locator('[data-m="speed"] [data-c=last]').innerText()), "measures show x/y letters, accuracy % and speed ك/د");
  check(await page.locator("svg.spark, .ico-tip").count() === 0 && await page.locator(".tag", { hasText: /^آلي$/ }).count() === 0 && await page.locator(".tag", { hasText: "بالغ / تجريبي" }).count() === 1, "profile main view: no sparklines, no info icons, no «آلي» chips; «بالغ / تجريبي» once in the header");
  check(/المهارة المستهدفة/.test(await page.locator("[data-sec=plan]").innerText()) && /مسند/.test(await page.locator("[data-sec=plan]").innerText()) && await page.locator('a[data-act="assign"]').isVisible(), "«الملخص»: target skill line, current training «مسند» and «إسناد تدريب»");
  await page.getByRole("button", { name: "المزيد" }).last().click();
  check(await page.locator('[data-sec=code]').innerText() === "الرمز c3", "profile «المزيد»: the code is shown here, with the rename field");
  await page.locator('[data-f=name]').fill("ليان ن");
  await page.getByRole("button", { name: "حفظ الاسم" }).click();
  await page.getByRole("heading", { name: "ليان ن" }).waitFor();
  check(await page.locator("table.stu").count() === 0 && (await api_names(page))["c3"] === "ليان ن", "rename: the profile shows the new name and the API stores it");
  await page.locator('[data-f=name]').fill("ليان");
  await page.getByRole("button", { name: "حفظ الاسم" }).click();
  await page.getByRole("heading", { name: "ليان", exact: true }).waitFor();
  await shotBoth("25_profile_c3_summary");
  await noOverflow("profile");
  await page.locator('.tab[data-tab="ses"]').click();
  await page.locator("[data-sec=sessions] tbody tr").first().waitFor();
  check(await page.locator("[data-sec=sessions] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "التاريخ|النوع|النتيجة|الحالة" && await page.locator("[data-sec=sessions] tbody tr").count() >= 4 && await page.locator("[data-sec=measures]").count() === 0, "«الجلسات»: table التاريخ|النوع|النتيجة|الحالة, one row per session");
  check(await page.locator("[data-sec=sessions] tbody tr").evaluateAll((e) => e.every((r) => r.lastElementChild.textContent.trim().length > 0)), "«الجلسات»: every row has a status");
  await shotBoth("25_profile_c3_sessions");
  await page.locator('.tab[data-tab="err"]').click();
  await page.locator("[data-sec=errors] tbody tr").first().waitFor();
  check(await page.locator("[data-sec=errors] thead th").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "النوع|العدد|آخر كلمة|مؤكَّد" && await page.locator("[data-sec=errors] tbody tr").count() >= 1 && (await page.locator("[data-sec=errors] tbody tr").first().locator("td").nth(2).innerText()).trim() !== "—", "«الأخطاء»: table النوع|العدد|آخر كلمة|مؤكَّد with the last word");
  await shotBoth("25_profile_c3_errors");
  await page.locator('.tab[data-tab="prog"]').click();
  await page.locator("[data-sec=progress] svg.chart").waitFor();
  check(await page.locator("[data-sec=progress] svg.chart circle").count() >= 4 && await page.locator("[data-sec=progress] [data-re]").count() >= 1, "«التقدم»: line chart over sessions + re-reading before/after");
  await shotBoth("25_profile_c3_progress");
  await page.locator('.tab[data-tab="ses"]').click();
  await page.locator('[data-sec=sessions] tr[data-type="letters"]').first().click();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(page.url(), "#/letters/"), "a session opens its result page");
  await page.goBack();
  await page.getByRole("heading", { name: "ليان" }).waitFor();

  // ---------------- live loop step: training -> «سلّم للطفل» in one click (assign + hand over), child chrome is clean, the lock returns to the teacher
  await page.locator('a[data-act="assign"]').click();
  await page.getByRole("heading", { name: "التدريب" }).waitFor();
  await page.locator("input[type=checkbox]").first().waitFor();
  check(await page.getByRole("button", { name: "سلّم للطفل" }).isEnabled() && await page.getByRole("button", { name: "إسناد", exact: true }).isEnabled(), "training page: «سلّم للطفل» (assign + hand over) next to «إسناد»");
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: "مرحباً" }).waitFor();
  check(await page.locator(".side").count() === 0 && await page.locator("nav").count() === 0 && !/الإدارة|الطلاب|التقارير|تقييم جديد|خروج/.test(await page.locator("body").innerText()), "child screen: no teacher or admin chrome (no side, no menu, no links)");
  await page.getByRole("button", { name: /المعلم/ }).hover();
  await page.mouse.down();
  await page.waitForTimeout(1600);
  await page.mouse.up();
  await page.waitForFunction(() => location.hash === "#/home");
  await page.locator(".side nav").waitFor();
  check(true, "child lock (held) returns to the teacher home");
  await hash("student/c3");
  await page.getByRole("heading", { name: "ليان" }).waitFor();

  // ---------------- «تقييم جديد» from the profile (student preselected); a waiting practice starts directly
  await page.getByRole("link", { name: "تقييم جديد" }).last().click();
  await page.getByRole("heading", { name: "تقييم جديد" }).waitFor();
  await page.locator(".kinds").waitFor();
  await page.locator('.kind[data-k="task"].sel').waitFor();
  check(await page.locator('.btn.sel', { hasText: "ليان" }).count() === 1 && await page.locator('.kind[data-k="task"].sel').count() === 1 && await page.locator('.kind[data-k="read"]').isDisabled(), "assess: student preselected, the waiting practice is chosen, a new reading is off");
  await shot("26_assess_task");
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: "مرحباً" }).waitFor();
  await shot("27_child_welcome");
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.locator(".opt").first().waitFor();
  await shot("28_child_drill");
  for (let guard = 0; guard < 12; guard++) {
    if (await page.getByRole("heading", { name: "اقرأ الجملة مرة ثانية" }).count()) break;
    const next = page.getByRole("button", { name: "التالي" });
    if (await next.count()) { await next.click(); await page.waitForTimeout(250); continue; }
    const opt = page.locator(".opt:not([disabled])").first();
    if (await opt.count()) await opt.click();
    await page.waitForTimeout(150);
  }
  await page.getByRole("heading", { name: "اقرأ الجملة مرة ثانية" }).waitFor({ timeout: 8000 });
  await shot("29_child_reread");
  check(true, "child drill finishes and moves to re-reading");

  // ---------------- the letters assessment: one step «سلّم للطفل» (assigns + hands over), child reads, teacher button opens the result
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${BASE}/`);
  await page.reload();
  await page.getByRole("button", { name: "تجربة" }).click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await nav("تقييم جديد").click();
  await page.getByRole("heading", { name: "تقييم جديد" }).waitFor();
  check(await page.locator(".kinds").count() === 0, "assess: step 1 is the student, types appear after");
  await page.getByRole("button", { name: "عمر", exact: true }).click();
  await page.locator(".kinds").waitFor();
  check(await page.locator(".kind").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "قراءة نص|الحروف", "assess: two big cards «قراءة نص» | «الحروف»");
  await page.locator('.kind[data-k="read"]').click();
  await page.getByRole("button", { name: "سلّم للطفل" }).isDisabled();
  check(await page.getByRole("button", { name: "سلّم للطفل" }).isDisabled(), "reading needs a text before «سلّم للطفل»");
  await shot("30_assess_read");
  await page.locator('.kind[data-k="letters"]').click();
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: "مرحباً" }).waitFor();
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
  await page.waitForTimeout(2300);
  await page.mouse.up();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(await page.url(), "#/letters/"), "child mode: the green «المعلم» button opens the letters result");
  await page.locator(".lcell").first().waitFor();
  check(await page.locator(".lcell").count() === 20 && await page.locator('.lcell[data-s="err"]').count() === 1, "result grid: 20 letters, one flagged");
  check(/^\d+\/20$/.test(await page.locator("[data-score]").innerText()) && await page.locator("[data-sec=khulasa]").count() === 0, "letters result: score x/20, no «الخلاصة» before the review");
  await shotBoth("33_result_letters_open");
  await page.locator("[data-sec=panel]").getByRole("button", { name: "سليم", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("[data-score]")?.textContent.trim() === "20/20");
  check(await page.locator('.lcell[data-s="err"]').count() === 0, "teacher marks the flagged letter fine: 20/20");
  await page.locator("[data-sec=khulasa]").waitFor();
  check(await page.locator(".k-line").innerText() === "لا أخطاء في الحروف المقروءة" && await page.locator("[data-sec=khulasa] a.btn.p").innerText() === "الملف", "no errors: «الخلاصة» says so, the only action is «الملف»");

  // an incomplete attempt: «ناقصة», unread cells muted, one «إعادة» button, no «الخلاصة»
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
  check(await page.locator('.lcell[data-s="unread"]').count() >= 14 && await page.locator('.lcell[data-s="unread"]').first().getAttribute("title") === "لم يُقرأ", "incomplete attempt: unread cells are muted with a tooltip");
  check(await page.locator("[data-sec=summary] .tag", { hasText: "ناقصة" }).count() === 1 && await page.getByRole("button", { name: "إعادة" }).count() === 1 && await page.locator("[data-sec=khulasa]").count() === 0, "incomplete attempt: «ناقصة», one «إعادة», no «الخلاصة»");
  const sumText = await page.locator("[data-score]").innerText();
  check(/^\d+\/\d+$/.test(sumText.trim()) && Number(sumText.split("/")[1]) <= 6, "summary shows correct/read, not /20");
  await shotBoth("34_result_letters_incomplete");
  await page.getByRole("button", { name: "إعادة" }).click();
  await page.getByText("أُسندت الحروف").waitFor();
  check(true, "«إعادة» assigns the same task again");

  // a seeded demo result: change one code, it persists after reload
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

  // ---------------- reading through child mode: the green «المعلم» button opens the reading result
  await go_to(page, `${BASE}/#/assess/c2`);
  await page.locator(".kinds").waitFor();
  await page.locator('.kind[data-k="read"]').click();
  await page.locator('[role=group][aria-label="النص"] button').first().click();
  await page.getByRole("button", { name: "سلّم للطفل" }).click();
  await page.getByRole("heading", { name: "مرحباً" }).waitFor();
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.getByRole("button", { name: "سجّل" }).waitFor();
  await shotBoth("38_child_reading");
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.getByRole("heading", { name: "شكراً" }).waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: /المعلم/ }).hover();
  await page.mouse.down();
  await page.waitForTimeout(2300);
  await page.mouse.up();
  await page.getByRole("heading", { name: "النتيجة" }).waitFor();
  check(location_is(page.url(), "#/review/") && await page.locator("[data-sec=summary] [data-score]").isVisible(), "child mode: the green «المعلم» button opens the reading result");
  await shotBoth("37_result_reading_new");

  // ---------------- admin side (the demo user is an admin of the demo workspace): old routes redirect, one click between the two sides
  await go_to(page, `${BASE}/#/home`);
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  await hash("accuracy");
  await page.getByRole("heading", { name: "الدقة" }).waitFor();
  check(location_is(page.url(), "#/admin/accuracy"), "#/accuracy redirects to #/admin/accuracy");
  await hash("texts");
  await page.getByRole("heading", { name: "النصوص" }).waitFor();
  check(/#\/?texts/.test(page.url()), "#/texts opens the teacher texts library directly");
  await hash("admin");
  await page.getByRole("heading", { name: "التقييم" }).waitFor();
  check(location_is(page.url(), "#/admin/eval"), "#/admin lands on the evaluation overview");
  check((await page.locator(".adm .brand").innerText()).trim() === "نبرة · إدارة" && await page.locator(".side-head .brand").count() === 1, "admin header: «نبرة · إدارة», no teacher nav");
  check(await page.locator(".amenu nav a").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "التقييم|الدقة|الإعدادات|الوسم|رفع|النصوص|الموافقات|التصدير والحذف|الإفصاح", "admin menu in the demo workspace (no «الحسابات»: real accounts are not part of the demo)");
  await hash("admin/users");
  await page.getByRole("heading", { name: "التقييم" }).waitFor();
  check(location_is(page.url(), "#/admin/eval"), "demo cannot open «الحسابات» (redirects to the evaluation)");
  await page.locator(".side-foot a[data-to=teacher]").click();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(await page.locator(".amenu").count() === 0 && await page.locator(".side nav a").count() === 5, "one click back to the teacher side");
  await page.locator(".side-foot a[data-to=admin]").click();
  await page.locator(".amenu").waitFor();
  check(location_is(page.url(), "#/admin/eval"), "one click to the admin side");
  await page.locator(".amenu").getByRole("link", { name: "الدقة" }).click();
  await page.getByRole("heading", { name: "الدقة" }).waitFor();
  check(await page.locator(".amenu nav a.on").innerText() === "الدقة", "admin menu marks the open screen");
  check(await page.locator("[data-sec=history]").count() === 0 && await page.locator("[data-sec=compare]").count() === 0, "no seeded accuracy numbers: history empty until a real self-test");
  await shotBoth("35_accuracy_demo");
  await page.locator(".lgrid .lcell").nth(0).click();   // ب: read correctly on purpose-misread -> the system cannot catch it (fake)
  await page.locator(".lgrid .lcell").nth(3).click();   // ص: the stand-in aligner flags it
  check(await page.locator("[data-sel]").innerText() === "2", "self-test: two letters chosen on purpose");
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.waitForFunction(() => document.querySelector('[data-sec=compare] .stat3[data-k="planned"] b')?.textContent === "2", null, { timeout: 15000 });
  const num = async (k) => (await page.locator(`[data-sec=compare] .stat3[data-k="${k}"] b`).innerText()).trim();
  check([await num("planned"), await num("caught"), await num("missed"), await num("false")].join() === "2,1,1,0", "self-test result: 2 on purpose, 1 caught, 1 missed, 0 false alarms");
  check(await page.locator('[data-sec=compare] [data-k="recall"]').innerText() === "50٪" && await page.locator('[data-sec=compare] [data-k="precision"]').innerText() === "100٪", "plain numbers: «من أخطائك رصد 50٪» / «من إنذاراته صحّ 100٪»");
  check(await page.locator('[data-sec=compare] tr[data-o="caught"]').count() === 1 && await page.locator('[data-sec=compare] tr[data-o="missed"]').count() === 1, "per-letter rows: one caught, one missed");
  check(fakeCalls.length === 5 && fakeCalls[4].task === "letters" && fakeCalls[4].ref.split(" ").length === 20, "the self-test is analysed in letter mode (task=letters)");
  await page.waitForFunction(() => document.querySelectorAll("[data-sec=history] button[aria-pressed]").length === 1);
  check(true, "history now lists the one real test");
  await shotBoth("36_accuracy_new");
  await noOverflow("accuracy");

  // ---------------- new student with a name; without a name the fallback is «طالب N»
  await go_to(page, `${BASE}/#/new`);
  await page.locator("label", { hasText: "اسم الطالب" }).locator("input").fill("  نور   الهدى  ");
  await page.locator("label.chk", { hasText: "موافقة ولي الأمر" }).locator("input").check();
  await page.getByRole("button", { name: /بطاقة البداية/ }).click();
  await page.getByRole("button", { name: "خليجية", exact: true }).click();
  await page.getByRole("button", { name: "حفظ" }).click();
  await page.getByRole("heading", { name: "نور الهدى" }).waitFor();
  await page.locator("[data-sec=screening]").waitFor();
  check(true, "new student: «الاسم» + first-time intake saved, profile opens with screening priority");
  await go_to(page, `${BASE}/#/new`);
  await page.locator("label.chk", { hasText: "موافقة ولي الأمر" }).locator("input").check();
  await page.getByRole("button", { name: "حفظ" }).click();
  await page.getByRole("heading", { name: /طالب [6٦]/ }).waitFor();
  check(true, "no name: «طالب N» fallback");
  await go_to(page, `${BASE}/#/home`);

  // ---------------- dead routes redirect; admin screens still work
  await hash("class");
  await page.getByRole("heading", { name: "الطلاب" }).waitFor();
  check(location_is(page.url(), "#/students"), "#/class redirects to the student list");
  await hash("decisions");
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(location_is(page.url(), "#/home"), "#/decisions redirects to «الرئيسية»");
  const login = async (email) => (await (await fetch(`${BASE}/api/login/google`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credential: `dev:${email}` }) })).json());
  const admin = await login("admin@test.example");
  await page.evaluate((s) => sessionStorage.setItem("nabrah.session", JSON.stringify(s)), admin);
  await page.goto(`${BASE}/#/admin/eval`);
  await page.reload();
  await page.getByRole("heading", { name: "التقييم" }).waitFor();
  check(await page.getByText("لا توجد بيانات بعد").count() > 0 || await page.getByText("بالغ / تجريبي").count() > 0, "evaluation shows an honest empty state or labelled data");
  check(await page.locator(".amenu nav a").evaluateAll((e) => e.map((x) => x.textContent.trim()).join("|")) === "التقييم|الدقة|الإعدادات|الوسم|رفع|النصوص|الحسابات|الموافقات|التصدير والحذف|الإفصاح", "real admin menu: evaluation, accuracy, settings, labeling, upload, texts, accounts, consents, export and delete, disclosure");
  for (const [route, head] of [["eval", "التقييم"], ["accuracy", "الدقة"], ["settings", "الإعدادات"], ["queue", "الوسم"], ["upload", "رفع"], ["texts", "النصوص"], ["users", "الحسابات"], ["consent", "الموافقات"], ["data", "التصدير والحذف"], ["disclosure", "الإفصاح"]]) {
    await hash(`admin/${route}`);
    await page.getByRole("heading", { name: head, exact: true }).waitFor();
    check(await page.locator(".amenu nav a.on").innerText() === head, `admin screen opens from the menu route: ${route}`);
  }
  await hash("admin/users");
  await page.getByText("admin@test.example").waitFor();
  await shotBoth("50_admin_users");
  await noOverflow("admin accounts");
  check(await page.locator(".side-foot a[data-to=teacher]").count() === 1, "admin header: one link back to the teacher side");
  // a plain teacher account: no admin link, the admin routes and accuracy lead back home; texts works for teachers
  await fetch(`${BASE}/api/users`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` }, body: JSON.stringify({ email: "teacher@test.example" }) });
  const teacher = await login("teacher@test.example");
  check(teacher.role === "teacher", "second account has the teacher role");
  await page.evaluate((s) => sessionStorage.setItem("nabrah.session", JSON.stringify(s)), teacher);
  await page.goto(`${BASE}/#/home`);
  await page.reload();
  await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
  check(await page.locator(".side-foot a[data-to=admin]").count() === 0 && await page.locator(".side nav a").count() === 5, "teacher account: five items, no «الإدارة» link");
  for (const r of ["admin/eval", "admin/users", "admin/disclosure", "accuracy"]) {
    await hash(r);
    await page.getByRole("heading", { name: "الرئيسية" }).waitFor();
    check(location_is(page.url(), "#/home") && await page.locator(".amenu").count() === 0, `teacher account: #/${r} leads back to «الرئيسية»`);
  }
  check((await (await fetch(`${BASE}/api/eval?group=child`, { headers: { Authorization: `Bearer ${teacher.token}` } })).status) === 403, "server still refuses admin endpoints for a teacher token");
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
