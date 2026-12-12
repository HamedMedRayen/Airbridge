import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The hero uses public/images/hero.jpg when it exists, else a soft gradient. Checked here (at dev start / build)
// so the browser never requests a missing file. Restart `npm run dev` after adding the photo.
const heroImage = existsSync(fileURLToPath(new URL("./public/images/hero.jpg", import.meta.url)));

export default defineConfig({
  plugins: [react()],
  define: { __HERO_IMAGE__: JSON.stringify(heroImage) },
  server: { port: 5173, proxy: { "/api": "http://localhost:4000" } },
  test: { environment: "jsdom", setupFiles: ["./tests/setup.js"], include: ["tests/**/*.test.{js,jsx}"] },
});
