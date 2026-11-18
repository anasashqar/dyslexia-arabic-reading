// End-to-end UI flow in a real browser (Edge via playwright-core): demo login -> sample -> review -> assign -> child drill.
// Run: node ui_flow.mjs   (starts its own server with a temporary data directory)
import { chromium } from "playwright-core";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, openSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const PORT = 8772;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS || join(tmpdir(), "nabrah_shots");
mkdirSync(SHOTS, { recursive: true });
const data = mkdtempSync(join(tmpdir(), "nabrah_ui_"));
const log = openSync(join(data, "server.log"), "w");
const py = join(ROOT, ".venv", "Scripts", "python.exe");
const server = spawn(py, ["-m", "uvicorn", "server.app:app", "--port", String(PORT)], {
  cwd: ROOT, stdio: ["ignore", log, log],
  env: { ...process.env, PYTHONUTF8: "1", DYSLEXIA_DATA_DIR: data, NABRAH_DEV_AUTH: "1", NABRAH_ADMIN_EMAILS: "admin@test.example", NABRAH_SECRET: "ui-test" },
});
const stop = () => { spawnSync("taskkill", ["/F", "/T", "/PID", String(server.pid)]); };
process.on("exit", stop);

async function waitUp() {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/health`)).ok) return; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 400)); }
  throw new Error("server did not start");
}
const check = (cond, msg) => { if (!cond) throw new Error("FAIL: " + msg); console.log("ok  -", msg); };

try {
  await waitUp();
  const browser = await chromium.launch({ executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 820 }, locale: "ar" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: join(SHOTS, `${n}.png`) });

  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: "تجربة" }).click();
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

  await page.getByRole("button", { name: "اعتماد البقية" }).click();
  await page.getByRole("button", { name: "التدريب" }).click();
  await page.getByRole("heading", { name: "التدريب" }).waitFor();
  check(await page.locator("input[type=checkbox]").count() >= 1, "assign lists confirmed items");
  await shot("04_assign");
  await page.getByRole("button", { name: "إسناد" }).click();
  await page.getByRole("heading", { name: "الصف" }).waitFor();

  await page.getByRole("button", { name: "ابدأ" }).first().click();
  await page.locator("select").selectOption({ index: 1 });
  await page.getByRole("button", { name: "ابدأ" }).first().click();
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
  stop();
}
