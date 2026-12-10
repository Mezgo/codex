const { defineConfig } = require("@playwright/test");
const baseConfig = require("./playwright.config");

module.exports = defineConfig({
  ...baseConfig,
  testDir: "./tests/integration",
  use: { ...baseConfig.use, baseURL: "http://127.0.0.1:4174" },
  webServer: {
    command: "PORT=4174 npm run dev",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: false
  },
  projects: [{ name: "desktop", use: { viewport: { width: 1440, height: 900 } } }]
});
