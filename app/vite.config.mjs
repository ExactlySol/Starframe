import { defineConfig } from "vite";

// The license and help pages are bundled into Settings.
export default defineConfig({
  server: { fs: { allow: [".", "../docs", "../LICENSE.md"] } },
});
