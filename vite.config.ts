import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

/** With a certificate of one's own there: phones tell how they are turned only over https. */
const https = existsSync(".cert/key.pem") ? { key: ".cert/key.pem", cert: ".cert/cert.pem" } : undefined;

export default defineConfig({
  // Every file is asked for from where the page is, so that it runs in any folder of a server.
  base: "./",
  server: { port: 5200, https },
  // More than that at once, and the long flights run out of time.
  test: { environment: "node", testTimeout: 30000, maxWorkers: 6, include: ["src/**/*.test.ts"] },
});
