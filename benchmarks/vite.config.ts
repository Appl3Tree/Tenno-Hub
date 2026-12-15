import { resolve } from "node:path";
import { defineConfig, mergeConfig } from "vite";
import appConfig from "../vite.config";

// The normal production build excludes the benchmark page.
export default mergeConfig(appConfig, defineConfig({
    build: {
        rollupOptions: {
            input: { app: resolve("index.html"), benchmark: resolve("benchmarks/farming-planner.html") },
        },
    },
}));
