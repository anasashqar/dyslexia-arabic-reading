// End-to-end UI flow in a real browser (Edge via playwright-core): demo login -> sample -> review -> assign -> child drill.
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
const SHOTS = process.env.SHOTS || join(tmpdir(), "nabrah_shots");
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

  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: "تجربة" }).click();
  // ---- the teacher's home is «القرارات»: the seeded demo inbox is not empty, every card is one tap
  await page.getByRole("heading", { name: "القرارات" }).waitFor();
  await page.locator("a.dec").first().waitFor();
  await shot("00_decisions");
  check(await page.getByRole("link", { name: /القرارات/ }).first().isVisible() && location_is(page.url(), "#/") , "login lands on «القرارات»");
  const types = await page.locator("a.dec").evaluateAll((els) => els.map((e) => e.dataset.type));
  check(types.length >= 3 && ["review", "letters", "result"].every((t) => types.includes(t)), "demo inbox is not empty: review, letters, result");
  check(await page.locator("a.dec", { hasText: "بالغ / تجريبي" }).count() === types.length, "demo inbox cards are labelled adult / demo");
  const badge = async () => (await page.locator(".bar nav .badge").count()) ? Number((await page.locator(".bar nav .badge").first().innerText()).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))) : 0;
  check(await badge() === types.length, "nav badge counts the waiting decisions");
  check(await page.getByRole("link", { name: /بانتظار الطفل/ }).getAttribute("href") === "#/class", "muted line: waiting child links to the class");
  // review card -> review screen -> decide -> assign -> next decision (never a dead end)
  await page.locator('a.dec[data-type="review"]').click();
  await page.getByRole("heading", { name: "مراجعة" }).waitFor();
  await page.getByRole("button", { name: "اعتماد البقية" }).click();
  await page.getByRole("button", { name: "التدريب" }).click();
  await page.getByRole("heading", { name: "التدريب" }).waitFor();
  await page.getByRole("button", { name: "إسناد" }).click();
  await page.waitForFunction(() => /#\/(letters|report)\//.test(location.hash));
  check(true, "after assigning, the next inbox decision opens");
  await page.getByRole("link", { name: /القرارات/ }).first().click();
  await page.getByRole("heading", { name: "القرارات" }).waitFor();
  await page.locator("a.dec").first().waitFor();
  check(await page.locator('a.dec[data-type="review"]').count() === 0 && await badge() === types.length - 1, "decided review is gone, badge drops");
  // result card -> report (marks it seen) -> «التالي» -> letters: decide every flagged letter -> back to «القرارات»
  await page.locator('a.dec[data-type="result"]').click();
  await page.getByRole("heading", { name: "التقرير" }).waitFor();
  await shot("00b_report_next");
  await page.locator("a[data-next]").waitFor();
  check(await page.locator("a[data-next]").getAttribute("data-next") === "1", "report offers «التالي» while a decision waits");
  await page.locator("a[data-next]").click();
  await page.getByRole("heading", { name: "الحروف" }).waitFor();
  await page.locator(".lcell").first().waitFor();
  for (let i = 0; i < 8 && !(await page.locator("a[data-next]").count()); i++) {
    await page.locator(".card").getByRole("button", { name: "خطأ", exact: true }).click();
    await page.waitForTimeout(450);
  }
  await page.locator("a[data-next]").waitFor();
  check(await page.locator("a[data-next]").getAttribute("data-next") === "0" && (await page.locator("a[data-next]").innerText()).trim() === "القرارات", "last decision done: button returns to «القرارات»");
  await page.locator("a[data-next]").click();
  await page.getByRole("heading", { name: "القرارات" }).waitFor();
  await page.getByText("لا قرارات").waitFor();
  check(await page.locator("a.dec").count() === 0 && await badge() === 0, "all resolved: empty state, no badge");
  await shot("00c_decisions_empty");
  await page.locator(".empty").getByRole("link", { name: "الصف" }).click();
  await page.getByRole("heading", { name: "الصف" }).waitFor();
  await shot("01_class");
  check(await page.getByText("تجريبي").first().isVisible(), "demo workspace is labelled");

  await page.getByRole("link", { name: "c1", exact: true }).click();
  await page.getByRole("heading", { name: "c1" }).waitFor();
  await shot("02_student_empty");
  await page.getByRole("button", { name: /عينة تجريبية/ }).click();
  await page.getByRole("button", { name: /^مثال 1|1/ }).first().click();
  await page.getByRole("heading", { name: "مراجعة" }).waitFor();
  await shot("03_review");

  await page.locator(".body").getByRole("button", { name: "المزيد" }).click();
  await page.getByRole("button", { name: "غير واضح", exact: true }).click();
  check(await page.getByRole("button", { name: "غير واضح", exact: true }).getAttribute("aria-pressed") === "true", "review: error code changed under المزيد");
  await page.getByRole("button", { name: "اعتماد البقية" }).click();
  await page.getByRole("button", { name: "التدريب" }).click();
  await page.getByRole("heading", { name: "التدريب" }).waitFor();
  check(await page.locator("input[type=checkbox]").count() >= 1, "assign lists confirmed items");
  await shot("04_assign");
  await page.getByRole("button", { name: "إسناد" }).click();
  await page.getByRole("heading", { name: "القرارات" }).waitFor();  // nothing else waits: back to the inbox
  await page.locator(".bar nav").getByRole("link", { name: "الصف", exact: true }).click();
  await page.getByRole("heading", { name: "الصف" }).waitFor();

  await page.getByRole("button", { name: "ابدأ" }).first().click();  // a pending task starts directly
  await page.getByRole("heading", { name: "مرحباً" }).waitFor();
  await shot("05_child_welcome");
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.locator(".opt").first().waitFor();
  await shot("06_child_drill");
  // answer every item: click options until "التالي" shows (wrong ones fade, the right answer appears after at most 3 tries)
  for (let guard = 0; guard < 12; guard++) {
    if (await page.getByRole("heading", { name: "اقرأ الجملة مرة ثانية" }).count()) break;
    const next = page.getByRole("button", { name: "التالي" });
    if (await next.count()) { await next.click(); await page.waitForTimeout(250); continue; }
    const opt = page.locator(".opt:not([disabled])").first();
    if (await opt.count()) await opt.click();
    await page.waitForTimeout(150);
  }
  await page.getByRole("heading", { name: "اقرأ الجملة مرة ثانية" }).waitFor({ timeout: 8000 });
  await shot("07_child_reread");
  check(true, "child drill finishes and moves to re-reading");
  // ---- Letter-sound grid «الحروف»: teacher assigns -> child records -> teacher reviews and changes a code
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(`${BASE}/`);
  await page.reload();
  await page.getByRole("button", { name: "تجربة" }).click();
  await page.getByRole("heading", { name: "القرارات" }).waitFor();
  await page.locator(".bar nav").getByRole("link", { name: "الصف", exact: true }).click();
  await page.getByRole("heading", { name: "الصف" }).waitFor();
  await page.getByRole("link", { name: /حروف/ }).first().waitFor();
  check(await page.getByRole("link", { name: /حروف/ }).count() >= 1, "class list: the seeded demo letters result shows a stage tag");
  await page.getByRole("link", { name: "c3", exact: true }).click();
  await page.getByRole("heading", { name: "c3" }).waitFor();
  await page.getByRole("button", { name: "الحروف", exact: true }).click();
  await page.getByText("بانتظار الطفل").waitFor();
  await shot("09_student_letters_assigned");
  check(true, "teacher assigns الحروف with one button");

  await page.locator(".bar nav").getByRole("link", { name: "الصف", exact: true }).click();
  await page.getByRole("heading", { name: "الصف" }).waitFor();
  await page.getByText("حروف مسندة").waitFor();
  check(await page.getByText("حروف مسندة").count() === 1, "class list shows the assigned stage tag");
  await page.locator(".card.row").filter({ hasText: "c3" }).getByRole("button", { name: "ابدأ" }).click();  // letters assigned: no text needed
  await page.getByRole("heading", { name: "مرحباً" }).waitFor();
  await page.getByRole("button", { name: "ابدأ" }).click();
  await page.locator(".lgrid.child .lcell").first().waitFor();
  check(await page.locator(".lgrid.child .lcell").count() === 20, "child sees the 20-letter grid");
  const childText = await page.locator("body").innerText();
  check(!/\d+\s*[:\/]\s*\d+/.test(childText) && !/خطأ|صحيح/.test(childText), "child grid: no timer, no counters, no error words");
  await shot("10_child_letters");
  // partial reading (~5 of 20 letters): no praise, the same grid again with a calm prompt
  fakePartial = true;
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.locator("#lagain").waitFor({ timeout: 15000 });
  check(await page.locator("#lagain").innerText() === "كل الحروف" && await page.getByRole("heading", { name: "أحسنت" }).count() === 0, "partial reading: no praise, prompt «كل الحروف»");
  check(await page.locator(".lgrid.child .lcell").count() === 20 && await page.getByRole("button", { name: "سجّل" }).isVisible(), "partial reading: grid and record button again");
  check(!/\d+\s*[:\/]\s*\d+/.test(await page.locator("body").innerText()), "retry screen: still no counters");
  await shot("10b_child_letters_retry");
  fakePartial = false;
  await page.getByRole("button", { name: "سجّل" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "انتهيت" }).click();
  await page.getByRole("heading", { name: "أحسنت" }).waitFor({ timeout: 15000 });
  await shot("11_child_letters_done");
  check(fakeCalls.length === 2 && fakeCalls.every((c) => c.task === "letters" && c.ref.split(" ").length === 20), "child recordings are analysed in letter mode");

  const lockBtn = page.getByRole("button", { name: /المعلم/ });
  await lockBtn.hover();
  await page.mouse.down();
  await page.waitForTimeout(2300);
  await page.mouse.up();
  // holding «المعلم» on the end screen opens the result just recorded
  await page.getByRole("heading", { name: "الحروف" }).waitFor();
  check(location_is(await page.url(), "#/letters/"), "teacher button opens the letters result directly");
  await page.locator(".lcell").first().waitFor();
  check(await page.locator(".lcell").count() === 20 && await page.locator('.lcell[data-s="err"]').count() === 1, "teacher result grid: 20 letters, one flagged");
  await shot("12_teacher_letters");
  await page.getByRole("button", { name: "سليم", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".card b")?.textContent.trim() === "20/20");
  check(await page.locator('.lcell[data-s="err"]').count() === 0, "teacher marks the flagged letter fine: 20/20");
  await page.locator("a[data-next]").waitFor();
  check(await page.locator("a[data-next]").getAttribute("data-next") === "0", "the child's result left the inbox once decided");

  // an incomplete attempt as the teacher sees it: «ناقصة», unread cells muted, one «إعادة» button
  fakePartial = true;
  const incSid = await page.evaluate(async () => {
    const h = { Authorization: `Bearer ${JSON.parse(sessionStorage.getItem("nabrah.session")).token}` };
    const a = await (await fetch("/api/probes/letters/assign", { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ student_id: "c3" }) })).json();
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
  check(await page.locator(".card.row .tag", { hasText: "ناقصة" }).count() === 1 && await page.getByRole("button", { name: "إعادة" }).count() === 1, "incomplete attempt: «ناقصة» tag and one «إعادة» button");
  const sumText = await page.locator(".card.row b").first().innerText();
  check(/^\d+\/\d+$/.test(sumText.trim()) && Number(sumText.split("/")[1]) <= 6, "summary shows correct/read, not /20");
  await shot("12b_teacher_letters_incomplete");
  await page.getByRole("button", { name: "إعادة" }).click();
  await page.getByText("أُسندت الحروف").waitFor();
  check(true, "«إعادة» assigns the same task again");

  // the seeded demo result (c2): open it, change one code, it persists after reload
  await go_to(page, `${BASE}/#/class`);
  await page.locator(".card.row").filter({ hasText: "c2" }).getByRole("link", { name: /حروف/ }).click();
  await page.getByRole("heading", { name: "الحروف" }).waitFor();
  await page.locator(".lcell").first().waitFor();
  check(await page.getByText("بالغ / تجريبي").count() >= 1, "demo letters result is labelled");
  const demoErr = page.locator('.lcell[data-s="err"]');
  check(await demoErr.count() === 5, "demo grid: five flagged letters");
  await demoErr.first().click();
  await page.locator(".body").getByRole("button", { name: "المزيد" }).click();
  await page.getByRole("button", { name: "تبديل مواضع", exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "تبديل مواضع" && b.getAttribute("aria-pressed") === "true"));
  await shot("13_teacher_letters_code");
  await page.reload();
  await page.locator(".lcell").first().waitFor();
  await page.locator(".lcell").nth(0).waitFor();
  await page.locator('.lcell[data-s="err"]').first().click();
  await page.locator(".body").getByRole("button", { name: "المزيد" }).click();
  check(await page.getByRole("button", { name: "تبديل مواضع", exact: true }).getAttribute("aria-pressed") === "true", "changed code persists after reload");

  // Admin screens (dev sign-in is enabled only in this test server)
  const admin = await (await fetch(`${BASE}/api/login/google`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credential: "dev:admin@test.example" }) })).json();
  await page.evaluate((s) => sessionStorage.setItem("nabrah.session", JSON.stringify(s)), admin);
  await page.goto(`${BASE}/#/admin/eval`);
  await page.reload();
  await page.getByRole("heading", { name: "التقييم" }).waitFor();
  check(await page.getByText("لا توجد بيانات بعد").count() > 0 || await page.getByText("بالغ / تجريبي").count() > 0, "evaluation shows an honest empty state or labelled data");
  await shot("08_admin_eval");
  await page.goto(`${BASE}/#/admin/settings`);
  await page.getByRole("heading", { name: "الإعدادات" }).waitFor();
  await page.goto(`${BASE}/#/admin/queue`);
  await page.getByRole("heading", { name: "الوسم" }).waitFor();
  await page.goto(`${BASE}/#/admin/upload`);
  await page.getByRole("heading", { name: "رفع" }).waitFor();
  check(true, "admin screens: evaluation, settings, queue, upload");
  check(errors.filter((e) => !/favicon|Failed to load resource/.test(e)).length === 0, "no browser errors: " + errors.join(" | "));
  await browser.close();
  console.log("UI FLOW PASS; screenshots in", SHOTS);
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  try { await browser?.close(); } catch { /* already closed */ }
  stop();
}
