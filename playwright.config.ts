import { defineConfig, devices } from "@playwright/test";

// Runs against the built site so CI tests exactly what gets deployed.
export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    reducedMotion: "reduce",
  },
  projects: [
    { name: "chromium" },
    // A Chromium-only suite shipped a WebKit-only race in public/stale.js (2026-11-25), so the whole suite runs on an
    // iPhone profile and in desktop Firefox too (2026-12-08).
    { name: "webkit", use: { ...devices["iPhone 13"] } },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
  webServer: {
    command: "npx vite preview --port 4173",
    url: "http://127.0.0.1:4173/kontoret/",
    reuseExistingServer: !process.env.CI,
  },
});
