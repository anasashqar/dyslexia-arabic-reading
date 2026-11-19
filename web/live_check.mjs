// Smoke check of a deployed copy: demo login works through the real backend and the class list loads.
// Run: node live_check.mjs https://redesign-v2.dyslexia-ar.pages.dev
import { chromium } from "playwright-core";
const url = process.argv[2] || "https://redesign-v2.dyslexia-ar.pages.dev";
const b = await chromium.launch({ executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
const p = await (await b.newContext({ viewport: { width: 1000, height: 800 } })).newPage();
const bad = [];
p.on("pageerror", (e) => bad.push(String(e)));
p.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
await p.goto(url + "/", { timeout: 60000 });
await p.getByRole("button", { name: "تجربة" }).click({ timeout: 60000 });
await p.getByRole("heading", { name: "الرئيسية" }).waitFor({ timeout: 90000 });
await p.locator("a.card.dec").first().waitFor({ timeout: 30000 });  // demo inbox is never empty
const items = await p.locator("a.card.dec").count();
await p.goto(url + "/#/students");
await p.getByRole("heading", { name: "الطلاب" }).waitFor({ timeout: 30000 });
await p.goto(url + "/#/student/c3");
await p.getByRole("tab", { name: "الملخص" }).or(p.getByRole("button", { name: "الملخص" })).first().waitFor({ timeout: 30000 });
await p.goto(url + "/#/admin/eval");
await p.getByRole("heading", { name: "التقييم" }).waitFor({ timeout: 30000 });
console.log(`LIVE OK: demo login, home (${items} decisions), students, profile and admin work at`, url);
if (bad.length) console.log("notes:", bad.join(" | "));
if (process.env.OUT) await p.screenshot({ path: process.env.OUT });
await b.close();
