// Debug a deployed copy: demo login, then report errors, failed requests and a screenshot.
import { chromium } from "playwright-core";
const url = process.argv[2] || "https://nabrah.pages.dev";
const out = process.argv[3] || "live_debug.png";
const b = await chromium.launch({ executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
const p = await (await b.newContext({ viewport: { width: 1000, height: 800 } })).newPage();
const log = [];
p.on("pageerror", (e) => log.push("pageerror " + String(e)));
p.on("console", (m) => { if (m.type() === "error") log.push("console " + m.text()); });
p.on("response", async (r) => {
  if (r.url().includes("/api/")) {
    let body = "";
    if (r.status() >= 400) { try { body = (await r.text()).slice(0, 300); } catch {} }
    log.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, "")} ${body}`);
  }
});
await p.goto(url + "/", { timeout: 60000 });
const t0 = Date.now();
await p.getByRole("button", { name: "تجربة" }).click({ timeout: 60000 });
await p.waitForTimeout(45000);
console.log("after", Math.round((Date.now() - t0) / 1000), "s; url", p.url());
console.log("h2:", await p.locator("h2").allInnerTexts());
console.log(log.join("\n"));
await p.screenshot({ path: out });
await b.close();
