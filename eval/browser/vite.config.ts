import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { webllmPatch } from "../../src/models/webllm-patch.ts";

// Cross-origin isolation enables SharedArrayBuffer, which multithreaded wllama needs.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  server: { headers: isolation },
  preview: { headers: isolation },
  plugins: [webllmPatch()],
  // Plugins don't see pre-bundled dependencies, so WebLLM isn't pre-bundled (src/models/webllm-patch.ts).
  optimizeDeps: { exclude: ["@wllama/wllama", "@mlc-ai/web-llm"] },
  build: { outDir: "../../dist/bench", emptyOutDir: true, target: "es2022" },
  worker: { format: "es", plugins: () => [webllmPatch()] },
});
