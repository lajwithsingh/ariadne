import { defineConfig } from "@playwright/test";

const registry = process.env.ARIADNE_REGISTRY_TEST === "1";
const port = registry ? 4176 : 4173;
const baseURL = "http://127.0.0.1:" + port;

export default defineConfig({
  testDir: "e2e",
  testMatch: registry ? "registry.spec.ts" : "demo.spec.ts",
  use: { baseURL },
  webServer: {
    command: "node tools/serve-web.mjs" + (registry ? "" : " --fixture"),
    env: { ARIADNE_DEMO_PORT: String(port) },
    url: baseURL,
    reuseExistingServer: false,
  },
});
