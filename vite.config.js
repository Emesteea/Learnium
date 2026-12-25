import { defineConfig } from "vite";

export default defineConfig({
  base: "/Learnium/",
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
});
