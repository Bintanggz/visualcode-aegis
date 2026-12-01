import path from "node:path";
import { defineConfig } from "vitest/config";

const runDbTests = process.argv.some((arg) => arg.includes("integrity.db.test"));

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: runDbTests
      ? ["node_modules/**"]
      : ["src/**/*.db.test.ts", "node_modules/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
