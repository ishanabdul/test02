import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC so Nest decorator metadata (emitDecoratorMetadata) works under Vitest.
const plugins = [swc.vite({ module: { type: "es6" } })];

export default defineConfig({
  test: {
    projects: [
      { plugins, test: { name: "unit", include: ["test/unit/**/*.test.ts"], environment: "node" } },
      {
        plugins,
        test: {
          name: "integration",
          include: ["test/integration/**/*.test.ts"],
          environment: "node",
          globalSetup: ["test/integration/global-setup.ts"],
          // One database per run; files run sequentially to keep fixtures simple and deterministic.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
