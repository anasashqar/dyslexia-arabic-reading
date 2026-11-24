// Smoke check of a deployed copy: demo login -> prototype tour (#/demo), teacher home, texts library, students, profile, voice pack, and demo admin guard.
// Run: node e2e/live_check.mjs https://nabrah.pages.dev
import { chromium } from "playwright-core";
const url = process.argv[2] || "https://nabrah.pages.dev";
const b = await chromium.launch({ executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
const p = await (await b.newContext({ viewport: { width: 1366, height: 768 }, locale: "ar" })).newPage();
const bad = [];
p.on("pageerror", (e) => bad.push(String(e)));
p.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
await p.goto(url + "/", { timeout: 60000 });
await p.getByRole("button", { name: /تجربة/ }).click({ timeout: 60000 });
await p.getByRole("heading", { name: "رحلة العرض التفاعلي" }).waitFor({ timeout: 90000 });
const stations = await p.locator(".demo-card").count();
if (stations !== 4) throw new Error(`Expected 4 demo stations, got ${stations}`);
if (process.env.OUT) await p.screenshot({ path: process.env.OUT });
await p.goto(url + "/#/home");
await p.getByRole("heading", { name: "الرئيسية" }).waitFor({ timeout: 60000 });
await p.locator("a.dec").first().waitFor({ timeout: 30000 });
const items = await p.locator("a.dec").count();
await p.goto(url + "/#/texts");
await p.getByRole("heading", { name: "النصوص" }).waitFor({ timeout: 30000 });
const textCount = await p.locator("table tbody tr").count();
await p.goto(url + "/#/students");
await p.getByRole("heading", { name: "الطلاب" }).waitFor({ timeout: 30000 });
await p.goto(url + "/#/student/c3");
await p.getByRole("tab", { name: "الملخص" }).or(p.getByRole("button", { name: "الملخص" })).first().waitFor({ timeout: 30000 });
await p.locator("svg.radar").waitFor({ timeout: 30000 });
const vmOk = await p.evaluate(async () => (await fetch("/static/art/game/data/voice_map.json")).ok);
if (!vmOk) throw new Error("voice_map.json not reachable on live deployment");
// Demo mode intentionally guards #/admin/* back to «الرئيسية»
await p.goto(url + "/#/admin/eval");
await p.getByRole("heading", { name: "الرئيسية" }).waitFor({ timeout: 30000 });
console.log(`LIVE OK: demo login -> tour (${stations} stations), home (${items} decisions), texts (${textCount}), students, profile+radar, voice_map, and demo guard work at`, url);
if (bad.length) console.log("notes:", bad.join(" | "));
await b.close();
