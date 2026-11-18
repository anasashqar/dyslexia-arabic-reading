import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// Built files go to ../static (served by FastAPI at /static and by Cloudflare Pages via _redirects).
export default defineConfig({
  plugins: [preact()],
  base: "/static/",
  build: {
    outDir: "../static",
    emptyOutDir: false,
    assetsDir: "assets",
    assetsInlineLimit: 0,
  },
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8000", "/health": "http://127.0.0.1:8000" } },
});
