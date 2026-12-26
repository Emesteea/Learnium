import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/playwright",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: "http://localhost:5173",
    browserName: "chromium",
    headless: true,
    trace: "off",
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173/Learnium/",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
