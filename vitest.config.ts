import path from "node:path";
import { defineConfig } from "vitest/config";

const runDbTests = process.argv.some((arg) => arg.includes("integrity.db.test"));
const runNetTests = process.argv.some((arg) => arg.includes(".net.test"));

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: [
      "node_modules/**",
      ...(runDbTests ? [] : ["src/**/*.db.test.ts"]),
      ...(runNetTests ? [] : ["src/**/*.net.test.ts"]),
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
