import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const uiRoot = dirname(fileURLToPath(import.meta.url));
// The Vite root is the React source folder: dev serves src/react/index.html
// directly, and the build takes the same page as its shell source.
const root = resolve(uiRoot, "src/react");

/**
 * The packaged app opens `index.html` straight from disk
 * (WebUiPage::Navigate(QUrl::fromLocalFile(...))), and Chromium refuses to load
 * an ES module from a file:// origin because that origin is opaque. Production
 * therefore builds one IIFE bundle and emits a shell whose script tag is a
 * classic script; dev keeps the normal module entry with HMR.
 *
 * The finished asset set is also copied to `bin/web/ui/dist`, because qmake's
 * post-link copy only runs when the executable is relinked and an incremental
 * `make` after a web-only change does not relink.
 */
function packagedOutput() {
  return {
    name: "oasis-packaged-output",
    apply: "build",
    async closeBundle() {
      const from = resolve(uiRoot, "dist");
      const to = resolve(uiRoot, "../../bin/web/ui/dist");
      await mkdir(to, { recursive: true });
      for (const asset of await readdir(from)) {
        await copyFile(resolve(from, asset), resolve(to, asset));
      }
    },
    generateBundle() {
      const moduleTag = '<script type="module" src="./main.jsx"></script>';
      const shell = readFileSync(resolve(root, "index.html"), "utf8");
      if (!shell.includes(moduleTag)) {
        this.error(`src/react/index.html no longer contains ${moduleTag}.`);
      }
      // The dev shell imports its stylesheet from main.jsx; the production
      // build extracts it, so the packaged page has to link it explicitly.
      const packed = shell
        .replace(moduleTag, '<script src="./app.js"></script>')
        .replace(
          "</head>",
          '  <link rel="stylesheet" href="./app.css" />\n  </head>',
        );
      this.emitFile({ type: "asset", fileName: "index.html", source: packed });
    },
  };
}

export default defineConfig({
  root,
  base: "./",
  plugins: [react(), tailwindcss(), packagedOutput()],
  // Library mode (needed for the IIFE output) does not replace NODE_ENV on its
  // own, so without this the bundle would ship React's development build and
  // leave `process.env` references that throw in the browser.
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  resolve: {
    alias: {
      "@": resolve(uiRoot, "src/react"),
    },
  },
  build: {
    outDir: resolve(uiRoot, "dist"),
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: resolve(root, "main.jsx"),
      formats: ["iife"],
      name: "OasisUi",
      fileName: () => "app.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        assetFileNames: ({ names }) =>
          (names || []).some((name) => name.endsWith(".css"))
            ? "app.css"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
