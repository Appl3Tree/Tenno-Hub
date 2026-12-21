import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { execSync } from "node:child_process";
import { resolve } from "node:path";

function getBuildId(): string {
    try {
        return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
            .toString()
            .trim();
    } catch {
        return "dev";
    }
}

function injectBuildId(buildId: string): Plugin {
    return {
        name: "inject-build-id",
        transformIndexHtml(html) {
            return html.replace(/__APP_BUILD_ID__/g, buildId);
        }
    };
}

const buildId = getBuildId();

export default defineConfig({
    base: "/Tenno-Hub/",
    worker: { format: "es" },
    build: {
        rollupOptions: {
            input: {
                main: resolve("index.html"),
                ...(process.env.VITE_BUILD_BENCHMARKS === "1"
                    ? {
                        farmingPlannerBenchmark: resolve("benchmarks/farming-planner.html"),
                        farmingNavigationApp: resolve("benchmarks/farming-navigation-app.html"),
                    }
                    : {}),
            },
            output: {
                manualChunks(id) {
                    if (id.includes("node_modules/firebase") || id.includes("node_modules/@firebase")) {
                        return "firebase-vendor";
                    }
                    if (id.includes("node_modules/")) {
                        return "vendor";
                    }
                    if (id.includes("wfcd-mods-catalog.auto.json")) return "mods-media-catalog";
                    if (id.includes("external/warframe-items/raw/Arcanes.json")) return "arcanes-media-catalog";
                    if (
                        id.includes("src/domain/catalog/primeAvailability") ||
                        id.includes("src/domain/catalog/vaultedItems") ||
                        id.includes("prime-availability.auto.json")
                    ) {
                        return "prime-availability";
                    }
                },
            },
        },
    },
    plugins: [
        injectBuildId(buildId),
        tailwindcss(),
        react()
    ],
    define: {
        __BUILD_ID__: JSON.stringify(buildId)
    },
    test: {
        globals: true,
        environment: "node",
    }
});
