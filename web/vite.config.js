import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import fs from "node:fs";
import path from "node:path";

// Automatically purge previous hashed index-* JS/CSS bundles so static/assets never accumulates stale files.
function cleanOldBundles() {
  return {
    name: "clean-old-index-bundles",
    buildStart() {
      const dir = path.resolve(__dirname, "../static/assets");
      if (!fs.existsSync(dir)) return;
      for (const f of fs.readdirSync(dir)) {
        if (/^index-.*\.(js|css)$/.test(f)) {
          fs.unlinkSync(path.join(dir, f));
        }
      }
    },
  };
}

// Built files go to ../static (served by FastAPI at /static and by Cloudflare Pages via _redirects).
export default defineConfig({
  plugins: [preact(), cleanOldBundles()],
  base: "/static/",
  build: {
    outDir: "../static",
    emptyOutDir: false,
    assetsDir: "assets",
    assetsInlineLimit: 0,
  },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8000", "/health": "http://127.0.0.1:8000" } },
});
