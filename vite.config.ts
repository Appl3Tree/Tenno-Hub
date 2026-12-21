import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { execFileSync, execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const PREBUILT_FULL_CATALOG_TARGET = resolve("src/domain/catalog/loadFullCatalog.ts");

function prebuildFullCatalog(): Plugin {
    let cachedModuleCode: string | null = null;
    return {
        name: "prebuild-full-catalog",
        apply: "build",
        enforce: "pre",
        load(id) {
            if (id !== PREBUILT_FULL_CATALOG_TARGET) return null;
            if (cachedModuleCode === null) {
                cachedModuleCode = execFileSync(
                    process.execPath,
                    ["--import", "tsx/esm", resolve("scripts/build/emitPrebuiltFullCatalog.mjs")],
                    {
                        cwd: process.cwd(),
                        encoding: "utf8",
                        maxBuffer: 128 * 1024 * 1024,
                    },
                );
            }
            return {
                code: cachedModuleCode,
                map: null,
            };
        },
    };
}

/**
 * Emit large data JSON modules (>64 KB) as `JSON.parse("...")` instead of raw JS object
 * literals so V8 uses its SIMD JSON parser (~6x faster parse & smaller parse-time AST
 * on constrained mobile CPUs).
 */
const FAST_JSON_PREFIX = "\0fastjson:";
const FAST_JSON_SUFFIX = ".fastjson.js";

function largeJsonFastParse(minBytes = 65_536): Plugin {
    return {
        name: "large-json-fast-parse",
        enforce: "pre",
        async resolveId(source, importer, options) {
            if (!source.endsWith(".json") || source.includes("?")) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            if (!resolved || resolved.external || resolved.id.includes("/node_modules/")) return null;
            if (!resolved.id.endsWith(".json") || resolved.id.includes("?")) return null;
            try {
                if (statSync(resolved.id).size < minBytes) return null;
                return `${FAST_JSON_PREFIX}${resolved.id}${FAST_JSON_SUFFIX}`;
            } catch {
                return null;
            }
        },
        load(id) {
            if (!id.startsWith(FAST_JSON_PREFIX) || !id.endsWith(FAST_JSON_SUFFIX)) return null;
            const realPath = id.slice(FAST_JSON_PREFIX.length, -FAST_JSON_SUFFIX.length);
            const raw = readFileSync(realPath, "utf8");
            let parsed = JSON.parse(raw) as unknown;
            if (realPath.endsWith("prime-availability.auto.json") && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const full = parsed as Record<string, { name?: string; vaulted?: boolean; isPrime?: boolean; components?: string[] }>;
                const keepPaths = new Set<string>();
                const visit = (p: string) => {
                    if (!p || keepPaths.has(p)) return;
                    const entry = full[p];
                    if (!entry) return;
                    keepPaths.add(p);
                    if (Array.isArray(entry.components)) {
                        for (const comp of entry.components) visit(String(comp ?? ""));
                    }
                };
                for (const [p, entry] of Object.entries(full)) {
                    if (
                        entry.isPrime ||
                        entry.vaulted ||
                        p.includes("/Projections/") ||
                        /Prime|Umbra|Aya/i.test(p) ||
                        /Prime|Forma|Relic|Aya/i.test(String(entry.name ?? ""))
                    ) {
                        visit(p);
                    }
                }
                const compact: Record<string, unknown> = {};
                for (const p of keepPaths) compact[p] = full[p];
                parsed = compact;
            } else if (
                realPath.endsWith("farming-source-catalog.v1.auto.json") &&
                parsed &&
                typeof parsed === "object" &&
                !Array.isArray(parsed) &&
                "byId" in parsed
            ) {
                const doc = parsed as { byId?: Record<string, unknown> };
                parsed = { byId: doc.byId ?? {} };
            }
            const minified = JSON.stringify(parsed);
            return {
                code: `export default /* @__PURE__ */ JSON.parse(${JSON.stringify(minified)});`,
                map: null,
            };
        },
    };
}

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
        prebuildFullCatalog(),
        largeJsonFastParse(),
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
