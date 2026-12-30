import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { normalizePath } from "vite";
import {
    ACQUISITION_DIST_MANIFEST_PATH, ACQUISITION_FINGERPRINT_DIR, ACQUISITION_MANIFEST_SHA_META, ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE,
    DOSSIER_PROJECTION_ASSET_DIR, DOSSIER_PROJECTION_DIST_MANIFEST_PATH, DOSSIER_PROJECTION_MANIFEST_SHA_META,
    assertAcquisitionPublicationLayout, assertDossierProjectionPublicationLayout, isAcquisitionFingerprintPath, isLegacyAcquisitionPublicPath,
    parseAcquisitionManifest, parseDossierProjectionManifest, readVerifiedAcquisitionAsset, type AcquisitionAssetDescriptor, type AcquisitionAssetDescriptors,
} from "./scripts/build/acquisitionPublicAssets.ts";
import { ACQUISITION_BUCKET_COUNT } from "./src/domain/items/acquisitionRouteBuckets.ts";
import { buildVerifiedProfileSyncZip, EXTENSION_ZIP_PUBLIC_PATH } from "./scripts/packageProfileSyncExtension.mjs";

const PREBUILT_FULL_CATALOG_TARGET = normalizePath(resolve("src/domain/catalog/loadFullCatalog.ts"));
const PREBUILT_DOSSIER_PROJECTION_TARGET = normalizePath(resolve("src/components/dossier/dossierPrebuiltProjection.ts"));
const DOSSIER_DATA_ENTRY = normalizePath(resolve("src/components/acquisition/itemAcquisitionMethodsLoader.ts"));
const ACQUISITION_MANIFEST_SOURCE = normalizePath(resolve("src/data/_generated/acquisition-asset-manifest.v1.auto.json"));
const ACQUISITION_MANIFEST_DATA_TARGET = normalizePath(resolve("src/domain/items/acquisitionAssetManifestData.ts"));
const DOSSIER_CHECKSUM_SHARD = "virtual:tnh/dossier-checksums-";
const ROUTE_CHECKSUM_SHARD = "virtual:tnh/acquisition-route-checksums-";
const CURRENCY_CHECKSUMS = "virtual:tnh/acquisition-currency-checksums";
const DOSSIER_CHECKSUM_SHARD_SIZE = 32;
const ROUTE_SHARD_COUNT = Math.ceil(ACQUISITION_BUCKET_COUNT / ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE);

function importChecksumShards(prefix: string, count: number) {
    return Array.from({ length: count }, (_, i) => `() => import(${JSON.stringify(prefix + i)})`).join(",");
}

// Keep each descriptor a single literal for the two-build replay; neither signed
// digest nor the published manifest changes when the browser tables are split.
function encodeManifestAsset(asset: AcquisitionAssetDescriptor): string {
    const digests = Buffer.from(asset.sha256 + asset.uncompressedSha256, "hex").toString("base64");
    return `${digests} ${asset.bytes}`;
}

function packAssetShard(records: Record<string, string>) {
    const packed = JSON.stringify(records);
    // The module URL is immutable; this stamp also detects a valid shard served at another build's URL.
    const fingerprint = createHash("sha256").update(packed).digest("hex");
    return { fingerprint, code: `export const fingerprint = ${JSON.stringify(fingerprint)}; export default ${packed};` };
}

function publishAcquisitionAssets(): Plugin {
    let base: string;
    let projectionManifest: ReturnType<typeof parseDossierProjectionManifest>;
    let projectionManifestBytes: Buffer;
    let projectionDir: string | undefined;
    let projection: { progressionLabels: Record<string, string>; directRouteHints: string; routeHashes: string[] };
    function releaseProjectionDir() {
        if (!projectionDir) return;
        rmSync(projectionDir, { recursive: true, force: true });
        projectionDir = undefined;
    }
    let publicDir: string;
    let manifestBytes: Buffer;
    let manifestSha256: string;
    let descriptors: AcquisitionAssetDescriptors;
    let acquisitionManifest: ReturnType<typeof parseAcquisitionManifest>["manifest"];
    let routeShards: ReturnType<typeof packAssetShard>[];
    let currencyShard: ReturnType<typeof packAssetShard>;
    return {
        name: "publish-acquisition-assets",
        apply: "build",
        enforce: "pre",
        configResolved(config) {
            publicDir = config.publicDir;
            base = config.base;
        },
        resolveId(id) {
            return id.startsWith(DOSSIER_CHECKSUM_SHARD) || id.startsWith(ROUTE_CHECKSUM_SHARD) || id === CURRENCY_CHECKSUMS ? `\0${id}` : null;
        },
        load(id) {
            if (id.startsWith(`\0${DOSSIER_CHECKSUM_SHARD}`)) {
                const start = Number(id.slice(DOSSIER_CHECKSUM_SHARD.length + 1)) * DOSSIER_CHECKSUM_SHARD_SIZE;
                const records = projectionManifest.assets.slice(start, start + DOSSIER_CHECKSUM_SHARD_SIZE).map(asset => [
                    asset.sha256.slice(0, 12),
                    Buffer.from(asset.uncompressedSha256, "hex").toString("base64"),
                ]);
                return `export default ${JSON.stringify(records)};`;
            }
            if (id.startsWith(`\0${ROUTE_CHECKSUM_SHARD}`)) {
                return routeShards[Number(id.slice(ROUTE_CHECKSUM_SHARD.length + 1))]!.code;
            }
            if (id === `\0${CURRENCY_CHECKSUMS}`) return currencyShard.code;
            const normalized = normalizePath(id);
            if (normalized === ACQUISITION_MANIFEST_DATA_TARGET) {
                const { schemaVersion, manifestVersion, assets: { routes, dispositions, quarantine } } = acquisitionManifest;
                return `const routeShards = [${importChecksumShards(ROUTE_CHECKSUM_SHARD, ROUTE_SHARD_COUNT)}];
const routeFingerprints = ${JSON.stringify(routeShards.map(shard => shard.fingerprint))};
function descriptor(dir, shard, fingerprint, key) {
    if (shard.fingerprint !== fingerprint) throw new Error("Acquisition checksum shard does not match this build.");
    const packed = shard.default;
    const record = packed[key];
    if (typeof record !== "string") return record;
    const [encoded, bytes] = record.split(" ");
    const digests = atob(encoded);
    let hex = "";
    for (let i = 0; i < digests.length; i++) hex += digests.charCodeAt(i).toString(16).padStart(2, "0");
    const sha256 = hex.slice(0, 64);
    return packed[key] = { path: ${JSON.stringify(`${ACQUISITION_FINGERPRINT_DIR}/`)} + dir + key + "." + sha256.slice(0, 12) + ".json.gz", sha256, uncompressedSha256: hex.slice(64), bytes: Number(bytes) };
}
export const ACQUISITION_BUILD_MANIFEST = { schemaVersion: ${schemaVersion}, manifestVersion: ${JSON.stringify(manifestVersion)}, assets: {
    ...${JSON.stringify({ routes, dispositions, quarantine })},
    async buckets(key) {
        const i = Math.floor(Number(key) / ${ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE});
        const load = routeShards[i];
        return load && descriptor("buckets/", await load(), routeFingerprints[i], key);
    },
    async currencyRewards(key) {
        return descriptor("currency-rewards/", await import(${JSON.stringify(CURRENCY_CHECKSUMS)}), ${JSON.stringify(currencyShard.fingerprint)}, key);
    },
} };`;
            }
            if (normalized !== PREBUILT_DOSSIER_PROJECTION_TARGET) return null;
            const count = projectionManifest.assets.length;
            return `import { createProjectedDossierAssets, unpackProjectedDossierAssets } from "./projectedDossierAssets";
const loaders = [${importChecksumShards(DOSSIER_CHECKSUM_SHARD, Math.ceil(count / DOSSIER_CHECKSUM_SHARD_SIZE))}];
const index = unpackProjectedDossierAssets({ length: ${count}, async at(bucket) {
    const { default: shard } = await loaders[Math.floor(bucket / ${DOSSIER_CHECKSUM_SHARD_SIZE})]();
    return shard[bucket % ${DOSSIER_CHECKSUM_SHARD_SIZE}];
} }, ${JSON.stringify(DOSSIER_PROJECTION_ASSET_DIR)});
export const { classifyDossierRouteAvailability, getAcquisitionSourceDisplayLabel, getAcquisitionProgressionLabel, getAcquisitionItemDisplayName,
    getAcquisitionItemDetailRef, getLoadedDossierSummary, isDossierVaultedRelic, getDossierRelicAvailabilityLabel, loadDossierSummary, loadDossierRoutes,
    loadDossierRecipes, loadDossierDisposition } = createProjectedDossierAssets(index, ${projectionManifest.schemaVersion}, ${JSON.stringify(projectionManifest.acquisitionManifestVersion)}, ${JSON.stringify(projection.progressionLabels)});`;
        },
        generateBundle() {
            if (!this.getModuleInfo(ACQUISITION_MANIFEST_DATA_TARGET)?.isIncluded) {
                this.error("The application build does not include its acquisition asset manifest.");
            }
            this.emitFile({ type: "asset", fileName: ACQUISITION_DIST_MANIFEST_PATH, source: manifestBytes });
            this.emitFile({ type: "asset", fileName: DOSSIER_PROJECTION_DIST_MANIFEST_PATH, source: projectionManifestBytes });
            try {
                for (const asset of projectionManifest.assets) {
                    const source = readFileSync(resolve(projectionDir!, basename(asset.path)));
                    if (source.length !== asset.bytes || createHash("sha256").update(source).digest("hex") !== asset.sha256) {
                        this.error(`Dossier projection size or SHA-256 mismatch: ${asset.path}`);
                    }
                    this.emitFile({ type: "asset", fileName: asset.path, source });
                }
            } finally {
                releaseProjectionDir();
            }
        },
        buildStart() {
            dossierDataModules = undefined;
            this.addWatchFile(ACQUISITION_MANIFEST_SOURCE);
            manifestBytes = readFileSync(ACQUISITION_MANIFEST_SOURCE);
            const parsed = parseAcquisitionManifest(manifestBytes);
            acquisitionManifest = parsed.manifest;
            descriptors = parsed.descriptors;
            const routeRecords = Array.from({ length: ROUTE_SHARD_COUNT }, (): Record<string, string> => ({}));
            for (const [key, descriptor] of Object.entries(acquisitionManifest.assets.buckets)) {
                routeRecords[Math.floor(Number(key) / ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE)]![key] = encodeManifestAsset(descriptor);
            }
            routeShards = routeRecords.map(packAssetShard);
            currencyShard = packAssetShard(Object.fromEntries(Object.entries(acquisitionManifest.assets.currencyRewards)
                .map(([key, asset]) => [key, encodeManifestAsset(asset)])));
            manifestSha256 = createHash("sha256").update(manifestBytes).digest("hex");
            projectionDir = mkdtempSync(join(tmpdir(), "tenno-dossier-projection-"));
            try {
                // The subprocess sees precisely the manifest bytes compiled into this build.
                execFileSync(process.execPath, ["--import", "tsx/esm", resolve("scripts/build/emitPrebuiltDossierProjection.mjs"), projectionDir], {
                    input: manifestBytes,
                });
                const { manifest, ...hints } = JSON.parse(readFileSync(resolve(projectionDir, "projection.json"), "utf8"));
                projectionManifestBytes = Buffer.from(JSON.stringify(manifest));
                projectionManifest = parseDossierProjectionManifest(projectionManifestBytes, parsed.manifest.manifestVersion);
                projection = hints;
            } catch (error) {
                releaseProjectionDir();
                throw error;
            }
        },
        buildEnd(error) {
            if (error) releaseProjectionDir();
        },
        writeBundle({ dir }) {
            if (!dir) return;
            assertAcquisitionPublicationLayout(dir, descriptors);
            assertDossierProjectionPublicationLayout(dir, projectionManifest.assets);
            cpSync(publicDir, dir, {
                recursive: true,
                dereference: true,
                filter(source) {
                    const rel = normalizePath(relative(publicDir, source));
                    return !isLegacyAcquisitionPublicPath(rel) && !isAcquisitionFingerprintPath(rel);
                },
            });
            for (const asset of descriptors.values()) {
                const dest = resolve(dir, asset.path);
                mkdirSync(dirname(dest), { recursive: true });
                writeFileSync(dest, readVerifiedAcquisitionAsset(publicDir, asset));
            }
        },
        transformIndexHtml: {
            order: "post",
            handler(html, { bundle, path }) {
                if (!bundle || path !== "/index.html") return;
                const entry = Object.values(bundle).find(chunk => chunk.type === "chunk" && chunk.name === "SearchDetail");
                if (!entry || entry.type !== "chunk") return;
                const mainEntry = Object.values(bundle).find(chunk => chunk.type === "chunk" && chunk.name === "main" && chunk.isEntry);
                function include(file: string, modules: Set<string>) {
                    if (modules.has(file)) return;
                    const chunk = bundle?.[file];
                    if (chunk?.type !== "chunk") return;
                    modules.add(file);
                    for (const dependency of chunk.imports) include(dependency, modules);
                }
                const alreadyLinked = new Set<string>();
                const modules = new Set<string>();
                if (mainEntry) include(mainEntry.fileName, alreadyLinked);
                include(entry.fileName, modules);
                for (const file of alreadyLinked) modules.delete(file);
                const dossierData = Object.values(bundle).find(chunk => chunk.type === "chunk" && chunk.name === "dossierData");
                if (!dossierData || dossierData.type !== "chunk") throw new Error("Missing dossier data bootstrap chunk.");
                const dataModules = new Set<string>();
                include(dossierData.fileName, dataModules);
                if ([...dataModules].some(file => {
                    const chunk = bundle[file];
                    return chunk?.type === "chunk" && (chunk.isEntry || chunk.name === "SearchDetail" || chunk.name === "react-vendor");
                })) throw new Error("The dossier data bootstrap must not wait for the UI.");
                const checksumFiles = new Map(Object.values(bundle).flatMap(chunk =>
                    chunk.type === "chunk" && chunk.facadeModuleId ? [[chunk.facadeModuleId, chunk.fileName] as const] : []));
                const shardFiles = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => {
                    const name = checksumFiles.get(`\0${prefix}${i}`);
                    if (!name) throw new Error(`Missing checksum shard ${prefix}${i}.`);
                    return name;
                });
                const dossierChecksumFiles = shardFiles(DOSSIER_CHECKSUM_SHARD, Math.ceil(projectionManifest.assets.length / DOSSIER_CHECKSUM_SHARD_SIZE));
                const routeChecksumFiles = shardFiles(ROUTE_CHECKSUM_SHARD, ROUTE_SHARD_COUNT);
                // Start the selected checksum module and the hashed bodies before the stylesheet
                // can block scripts. These hints cannot replace eligibility, alias or digest checks.
                const projHashes = Buffer.from(projectionManifest.assets.map(asset => asset.sha256.slice(0, 12)).join(""), "hex").toString("base64");
                // The two-build replay rewrites one fixed-width route hash in this table.
                const routeHashes = projection.routeHashes.map(h => h.padEnd(12, "_")).join("");
                const preloadScript = `<script>if (location.hash.startsWith("#search-detail?")) {
    const params = new URLSearchParams(location.hash.slice("#search-detail?".length));
    const id = params.get("id");
    const kind = params.get("kind");
    if (id && ["item", "mod", "arcane"].includes(kind)) {
        const base = ${JSON.stringify(base)};
        const preloadModule = (url) => {
            const link = document.createElement("link");
            link.rel = "modulepreload";
            link.href = base + url;
            link.crossOrigin = "anonymous";
            document.head.append(link);
        };
        const path = id.slice(id.indexOf(":") + 1);
        const hashId = (key) => {
            let hash = 2166136261;
            for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
            return hash >>> 0;
        };
        const early = (window.__wfEarlyAcquisitionFetch ??= new Map());
        const prefetch = (url) => {
            const full = base + url;
            if (!early.has(full)) {
                const req = fetch(full);
                req.preparedBody = req.then(async response => {
                    if (!response.ok || response.headers.get("content-type")?.toLowerCase().startsWith("text/html")) return;
                    const bytes = new Uint8Array(await response.arrayBuffer());
                    const digest = await crypto.subtle?.digest("SHA-256", bytes);
                    return { bytes, digest };
                });
                req.preparedBody.catch(() => undefined);
                early.set(full, req);
            }
        };
        const pIdx = hashId(path) % ${projectionManifest.assets.length};
        preloadModule(${JSON.stringify(dossierChecksumFiles)}[Math.floor(pIdx / ${DOSSIER_CHECKSUM_SHARD_SIZE})]);
        const pBytes = atob(${JSON.stringify(projHashes)}.slice(pIdx * 8, pIdx * 8 + 8));
        let pHash = "";
        for (let i = 0; i < pBytes.length; i++) pHash += pBytes.charCodeAt(i).toString(16).padStart(2, "0");
        prefetch(${JSON.stringify(`${DOSSIER_PROJECTION_ASSET_DIR}/`)} + String(pIdx).padStart(3, "0") + "." + pHash + ".json.gz");
        const routeHash = hashId((kind === "item" ? "items:" : "mods:") + path);
        const h1 = (routeHash >>> 18) & 0x3fff;
        const h2 = (routeHash >>> 4) & 0x3fff;
        const hints = atob(${JSON.stringify(projection.directRouteHints)});
        if ((hints.charCodeAt(h1 >>> 3) & (1 << (h1 & 7))) && (hints.charCodeAt(h2 >>> 3) & (1 << (h2 & 7)))) {
            const rIdx = routeHash % ${projection.routeHashes.length};
            const rHash = ${JSON.stringify(routeHashes)}.slice(rIdx * 12, rIdx * 12 + 12);
            if (rHash && !rHash.includes("_")) {
                preloadModule(${JSON.stringify(routeChecksumFiles)}[Math.floor(rIdx / ${ACQUISITION_ROUTE_CHECKSUM_SHARD_SIZE})]);
                prefetch(${JSON.stringify(`${ACQUISITION_FINGERPRINT_DIR}/buckets/`)} + String(rIdx).padStart(3, "0") + "." + rHash + ".json.gz");
            }
        }${modules.size ? `\n        for (const url of ${JSON.stringify([...modules])}) preloadModule(url);` : ""}
        import(base + ${JSON.stringify(dossierData.fileName)}).catch(() => undefined);
    }
}</script>`;
                const stylesheetMatch = html.match(/<link\s+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
                const stylePreload = stylesheetMatch
                    ? `<link rel="preload" as="style" crossorigin href="${stylesheetMatch[1]}">\n      `
                    : "";
                const updatedHtml = stylesheetMatch
                    ? html.replace(stylesheetMatch[0], `${stylePreload}${preloadScript}\n      ${stylesheetMatch[0]}`)
                    : html.replace("</head>", `${preloadScript}\n    </head>`);
                return {
                    html: updatedHtml,
                    tags: [
                        { tag: "meta", injectTo: "head-prepend", attrs: { name: ACQUISITION_MANIFEST_SHA_META, content: manifestSha256 } },
                        { tag: "meta", injectTo: "head-prepend", attrs: { name: DOSSIER_PROJECTION_MANIFEST_SHA_META, content: createHash("sha256").update(projectionManifestBytes).digest("hex") } },
                    ],
                };
            },
        },
    };
}

function prebuildFullCatalog(): Plugin {
    let cachedModuleCode: string | null = null;
    return {
        name: "prebuild-full-catalog",
        apply: "build",
        enforce: "pre",
        load(id) {
            if (normalizePath(id) !== PREBUILT_FULL_CATALOG_TARGET) return null;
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
        apply: "build",
        enforce: "pre",
        async resolveId(source, importer, options) {
            if (!source.endsWith(".json") || source.includes("?")) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            if (!resolved || resolved.external || resolved.id.includes("/node_modules/")) return null;
            if (!resolved.id.endsWith(".json") || resolved.id.includes("?") || resolved.id === ACQUISITION_MANIFEST_SOURCE) return null;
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
            const minified = JSON.stringify(JSON.parse(raw));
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


function productionContentSecurityPolicy(): Plugin {
    return {
        name: "production-content-security-policy",
        apply: "build",
        transformIndexHtml: {
            order: "post",
            handler(html, { path }) {
                if (path !== "/index.html") return;
                // The HTML parser normalizes CRLF before executing inline scripts.
                // Hash after build ID replacement and Dossier prefetch injection.
                const hashes = Array.from(html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi), ([, body]) =>
                    `'sha256-${createHash("sha256").update(body.replace(/\r\n?/g, "\n")).digest("base64")}'`);
                const authDomain = process.env.VITE_FIREBASE_AUTH_DOMAIN;
                const authOrigin = authDomain && /^[a-z0-9.-]+$/i.test(authDomain) ? `https://${authDomain}` : undefined;
                const recaptcha = ["https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/"];
                const script = ["'self'", ...hashes, "https://accounts.google.com/gsi/client", "https://apis.google.com", ...recaptcha];
                const connect = [
                    "'self'", "https://api.warframestat.us", "https://api.warframe.com",
                    "https://api-ps4.warframe.com", "https://api-xb1.warframe.com", "https://api-swi.warframe.com",
                    "https://api-mob.warframe.com", "https://api-and.warframe.com", "https://raw.githubusercontent.com",
                    "https://accounts.google.com/gsi/", "https://www.googleapis.com/drive/", "https://www.googleapis.com/upload/drive/",
                    "https://www.googleapis.com/identitytoolkit/", "https://firestore.googleapis.com", "https://identitytoolkit.googleapis.com",
                    "https://securetoken.googleapis.com", "https://firebaseinstallations.googleapis.com",
                    "https://firebaseappcheck.googleapis.com", "https://content-firebaseappcheck.googleapis.com", ...recaptcha,
                    ...(authOrigin ? [authOrigin] : []),
                ];
                const content = [
                    "default-src 'self'", `script-src ${script.join(" ")}`,
                    "style-src 'self' https://accounts.google.com/gsi/style",
                    "style-src-attr 'unsafe-inline'", // Progress bars, virtual rows, and board geometry.
                    "img-src 'self' data: blob: https://accounts.google.com https://*.googleusercontent.com",
                    "font-src 'self'", "worker-src 'self'",
                    `connect-src ${connect.join(" ")}`,
                    `frame-src 'self' https://accounts.google.com/gsi/ ${recaptcha[0]}${authOrigin ? ` ${authOrigin}` : ""}`,
                    "object-src 'none'", "base-uri 'self'", "form-action 'self'",
                ].join("; ");
                return [{ tag: "meta", injectTo: "head-prepend", attrs: { "http-equiv": "Content-Security-Policy", content } }];
            },
        },
    };
}

function publishProfileSyncExtensionZip(): Plugin {
    let basePath = "/Tenno-Hub/";
    return {
        name: "publish-profile-sync-extension-zip",
        configResolved(config) {
            basePath = config.base.endsWith("/") ? config.base : `${config.base}/`;
        },
        configureServer(server) {
            const devRoutes = new Set([`${basePath}${EXTENSION_ZIP_PUBLIC_PATH}`, `/${EXTENSION_ZIP_PUBLIC_PATH}`]);
            server.middlewares.use((req, res, next) => {
                const reqPath = (req.url ?? "").split("?")[0];
                if (!devRoutes.has(reqPath)) return next();
                try {
                    const pkg = buildVerifiedProfileSyncZip();
                    res.statusCode = 200;
                    res.setHeader("Content-Type", "application/zip");
                    res.setHeader("Content-Disposition", `attachment; filename="${pkg.zipFile}"`);
                    res.setHeader("Cache-Control", "no-store");
                    res.end(pkg.zipBytes);
                } catch (err) {
                    res.statusCode = 500;
                    res.setHeader("Content-Type", "text/plain; charset=utf-8");
                    res.end(err instanceof Error ? err.message : "Failed to build extension archive.");
                }
            });
        },
        generateBundle() {
            const pkg = buildVerifiedProfileSyncZip();
            this.emitFile({ type: "asset", fileName: pkg.publicPath, source: pkg.zipBytes });
        },
    };
}

function devCatalogMediaProvenanceEndpoint(): Plugin {
    return {
        name: "dev-catalog-media-provenance",
        configureServer(server) {
            server.middlewares.use("/Tenno-Hub/__dev/catalog-media-provenance.json", (_req, res) => {
                const gzPath = resolve("scripts/data/catalog-media/provenance-ledger.v1.json.gz");
                const surfPath = resolve("docs/product/evidence/catalog-display-inventory.baseline.json");
                if (!existsSync(gzPath)) {
                    res.statusCode = 404;
                    res.end("{}");
                    return;
                }
                const ledger = JSON.parse(gunzipSync(readFileSync(gzPath)).toString("utf8"));
                const surfaces = existsSync(surfPath) ? JSON.parse(readFileSync(surfPath, "utf8")) : null;
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify({ ledger, surfaces }));
            });
        },
    };
}

const buildId = getBuildId();

function collectStaticDossierDataModules(getModuleInfo: (id: string) => { importedIds: readonly string[] } | null): Set<string> {
    const modules = new Set<string>();
    function include(id: string) {
        if (modules.has(id)) return;
        const info = getModuleInfo(id);
        if (!info) return;
        modules.add(id);
        for (const dependency of info.importedIds) include(dependency);
    }
    include(DOSSIER_DATA_ENTRY);
    return modules;
}

const APP_CORE_PURE_PATTERNS = [
    "src/domain/search/searchDetailHash",
];

const APP_BOOT_PATH_PATTERNS = [
    "src/app/ErrorBoundary",
    "src/app/routeHash",
    "src/store/storeBridge",
    "src/store/scopedStorageCore",
    "src/domain/codex/codexHandoff",
    "src/domain/search/searchDetailNavigation",
    "src/ui/hooks/useAccessibleDialog",
];

let dossierDataModules: Set<string> | undefined;

export default defineConfig({
    base: "/Tenno-Hub/",
    worker: { format: "es" },
    build: {
        copyPublicDir: false,
        rollupOptions: {
            treeshake: {
                // The recipe view has no import-time behavior. Drop its unused static-renderer
                // import from the client graph so browsers only fetch it for Foundry recipes.
                moduleSideEffects: id => !id.endsWith("/src/components/acquisition/AcquisitionCraftingMethods.tsx"),
            },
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
                manualChunks(id, { getModuleInfo }) {
                    // Keep the preload helper with the manifest that imports its checksum shards.
                    if (
                        id === "\0vite/preload-helper.js" ||
                        id.includes("src/domain/items/acquisitionAssetManifest") ||
                        id.includes("acquisition-asset-manifest.v1.auto.json")
                    ) {
                        return "acquisitionAssetManifest";
                    }
                    const normId = normalizePath(id);
                    if (APP_CORE_PURE_PATTERNS.some(pattern => normId.includes(pattern))) {
                        return "app-core";
                    }
                    if (APP_BOOT_PATH_PATTERNS.some(pattern => normId.includes(pattern))) {
                        return "app-boot";
                    }
                    dossierDataModules ??= collectStaticDossierDataModules(getModuleInfo);
                    if (dossierDataModules.has(id)) return "dossierData";
                    if (
                        normId.includes("src/domain/logic/spoilerRegionAccess") ||
                        normId.includes("src/domain/logic/spoilerVisibility") ||
                        normId.includes("src/domain/logic/arcaneInventory") ||
                        normId.includes("src/domain/logic/modInventory") ||
                        normId.includes("src/domain/logic/itemBalanceGate") ||
                        normId.includes("src/domain/items/acquisitionCurrencies") ||
                        normId.includes("src/domain/items/timedBoosterEffects") ||
                        normId.includes("src/domain/catalog/timedBoosterEffects") ||
                        normId.includes("src/domain/catalog/syndicates/factionAugmentRanks") ||
                        normId.includes("src/lib/farmingPlannerPreferences") ||
                        normId.includes("src/lib/useIsMobileViewport") ||
                        normId.includes("src/lib/worldStateFreshness") ||
                        normId.includes("src/ui/components/InfoHint") ||
                        normId.includes("src/components/media/CatalogThumbView") ||
                        normId.includes("src/components/media/ProjectedCatalogThumb") ||
                        normId.includes("src/components/media/catalogThumbAssets") ||
                        normId.includes("src/components/media/catalogThumbProjection")
                    ) {
                        return "catalog-media-ui";
                    }
                    if (
                        normId.includes("src/pages/SearchDetail.tsx") ||
                        normId.includes("src/components/acquisition/ItemAcquisitionMethods") ||
                        normId.includes("src/components/acquisition/AcquisitionRouteList") ||
                        normId.includes("src/components/acquisition/acquisitionPresentation") ||
                        normId.includes("src/components/acquisition/groupAcquisitionRoutes") ||
                        normId.includes("src/components/acquisition/useAcquisitionPlayerProgress") ||
                        normId.includes("src/components/dossier/dossierDisplayName")
                    ) {
                        return "SearchDetail";
                    }
                    if (id.includes("node_modules/firebase") || id.includes("node_modules/@firebase")) {
                        return "firebase-vendor";
                    }
                    if (/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) {
                        return "react-vendor";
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
        publishAcquisitionAssets(),
        publishProfileSyncExtensionZip(),
        prebuildFullCatalog(),
        largeJsonFastParse(),
        injectBuildId(buildId),
        devCatalogMediaProvenanceEndpoint(),
        tailwindcss(),
        react(),
        productionContentSecurityPolicy()
    ],
    define: {
        __BUILD_ID__: JSON.stringify(buildId)
    },
    test: {
        globals: true,
        environment: "node",
    }
});
