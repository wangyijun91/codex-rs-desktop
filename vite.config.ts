import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";

export default defineConfig({
  plugins: [
    react(),
    electron({
      main: {
        entry: "src/main/index.ts",
        vite: {
          build: {
            outDir: "dist-electron/main",
            sourcemap: true,
            rollupOptions: {
              output: { entryFileNames: "index.js" },
            },
          },
        },
      },
      preload: {
        input: "src/preload/index.ts",
        vite: {
          build: {
            outDir: "dist-electron/preload",
            sourcemap: true,
            rollupOptions: {
              output: {
                entryFileNames: "index.cjs",
                chunkFileNames: "[name].cjs",
              },
            },
          },
        },
      },
    }),
  ],
  build: {
    sourcemap: true,
  },
});
