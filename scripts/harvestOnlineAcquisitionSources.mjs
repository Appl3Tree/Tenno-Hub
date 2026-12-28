#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "..");

const corpusLib = await tsImport(
    path.join(REPO_ROOT, "scripts/lib/onlineAcquisitionCorpus.ts"),
    import.meta.url,
);

const {
    DE_FALLBACK_CDN_URL,
    DE_OFFICIAL_DROPTABLES_URL,
    DE_PATCH_NOTE_SLUGS,
    DEFAULT_CORPUS_OUT_DIR,
    ONLINE_HARVESTER_USER_AGENT,
    WIKI_PROVIDERS,
    buildWikiArticleUrl,
    buildWikiPageObservation,
    buildWikiPermanentUrl,
    canonicalizeMediaWikiTitle,
    decodeHtmlEntities,
    normalizeWikiLookupKey,
    packCorpusArchive,
    parseDeDropTablesHtml,
    publishCorpusRelease,
    sha256Hex,
} = corpusLib;

const MEDIAWIKI_CONCURRENCY = 4;
const MEDIAWIKI_BATCH_SIZE = 50;
const LUA_MODULE_BATCH_SIZE = 15;
const MEDIAWIKI_PACE_MS = 100;
const PAGES_PER_SHARD = 500;

const CORE_LUA_DATA_MODULES = [
    "Module:Weapons/data",
    "Module:Warframes/data",
    "Module:Mods/data",
    "Module:Arcane/data",
    "Module:Blueprints/data",
    "Module:DropTables/data",
    "Module:Void/data",
    "Module:Resources/data",
    "Module:Vendors/data",
    "Module:Companions/data",
    "Module:Cosmetics/data",
    "Module:Research/data",
    "Module:Missions/data",
    "Module:Syndicates/data",
    "Module:Avionics/data",
    "Module:Focus/data",
    "Module:Acquisition/data",
    "Module:Baro/data",
    "Module:Decorations/data",
    "Module:Enemies/data",
    "Module:GuaranteedRewards/data",
    "Module:Keys/data",
    "Module:Modular/data",
    "Module:Sigils/data",
    "Module:TennoGen/data",
    "Module:Upgrades/data",
    "Module:Vehicles/data",
];

const CORE_MECHANIC_AND_SYSTEM_TITLES = [
    // Core progression, missions, and reward systems
    "Star Chart",
    "The Steel Path",
    "Arbitrations",
    "Sortie",
    "Archon Hunt",
    "Netracells",
    "Deep Archimedea",
    "Temporal Archimedea",
    "Sanctuary Onslaught",
    "Elite Sanctuary Onslaught",
    "The Circuit",
    "Duviri",
    "The Duviri Experience",
    "The Lone Story",
    "Kullervo's Hold",
    "Rathuum",
    "Judgement Points",
    "Kela De Thaym",
    "The Index",
    "Mirror Defense",
    "Crystal Fragment",
    "Conjunction Survival",
    "Ascension",
    "Shrine Defense",
    "Disruption",
    "Spy",
    "Defection",
    "Infested Salvage",
    "Resource Cache",
    "Nightmare Mode",
    "Invasion",
    "Void Fissure",
    "Void Relic",
    "Void Storm",
    "Void Traces",
    "Prime Resurgence",
    "Prime Vault",
    "Prime Access",
    "Railjack",
    "Empyrean",
    "Orphix",
    "Kuva Lich",
    "Sisters of Parvos",
    "Technocyte Coda",
    "Incarnon",
    "Focus",
    "Helminth",
    "Daily Tribute",
    "Nightwave",
    "Conclave",
    "Clan Dojo",
    "Research",
    "Tenno Lab",
    "Bio Lab",
    "Chem Lab",
    "Energy Lab",
    "Orokin Lab",
    "Ventkids' Bash Lab",
    "Dagath's Hollow",
    "Market",
    "Foundry",
    "Junction",
    "Bounty",
    "Resource Extractor",
    "Transmutation",
    "Fishing",
    "Mining",
    "Conservation",
    "Eidolon Hunt",
    "Profit-Taker Orb",
    "Exploiter Orb",
    "Isolation Vault",
    "The Silver Grove",
    "Orokin Vault",
    "Corrupted Mods",
    "Granum Void",
    "Kahl's Garrison",
    "Break Narmer",
    "Albrecht's Laboratories",
    "Höllvania",
    "1999",
    "Zariman Ten Zero",
    "The Perita Rebellion",
    "Tau",
    // Open-world hubs & major vendors
    "Cetus",
    "Fortuna",
    "Necralisk",
    "Chrysalith",
    "Sanctum Anatomica",
    "Höllvania Central Mall",
    "Relay",
    "Baro Ki'Teer",
    "Varzia",
    "Acrithis",
    "Teshin",
    "Cephalon Simaris",
    "Ergo Glast",
    "Palladino",
    "Otak",
    "Father",
    "Mother",
    "Son",
    "Daughter",
    "Grandmother",
    "Loid",
    "Bird 3",
    "Fibonacci",
    "Tagfer",
    "Cavalero",
    "Archimedean Yonta",
    "Hombask",
    "Quinn",
    "Eudico",
    "Little Duck",
    "Rude Zuud",
    "Legs",
    "Smokefinger",
    "The Business",
    "Ticker",
    "Roky",
    "Konzu",
    "Hok",
    "Fisher Hai-Luk",
    "Old Man Suumbaat",
    "Master Teasonai",
    "Nakak",
    "Quill Onkko",
    "Chipper",
    "Nightcap",
    "Amir",
    "Aoi",
    "Arthur",
    "Eleanor",
    "Leticia",
    "Quincy",
    "Flare",
    "Kaya",
    "Minerva",
    "Velimir",
    // Major Syndicates
    "Steel Meridian",
    "Arbiters of Hexis",
    "Cephalon Suda",
    "The Perrin Sequence",
    "Red Veil",
    "New Loka",
    "Ostron",
    "The Quills",
    "Solaris United",
    "Vox Solaris",
    "Ventkids",
    "Entrati",
    "Necraloid",
    "The Holdfasts",
    "Cavia",
    "The Hex",
    "Operational Supply",
    // Cosmetic, glyph, sigil, decoration, honoria, and event overview lists
    "Cosmetics",
    "Warframe Cosmetics",
    "Armor (Cosmetic)",
    "Syandana",
    "Ephemera",
    "Signa",
    "Glyph",
    "Sigil",
    "Orbiter",
    "Decorations",
    "Captura",
    "Color Picker Extension",
    "Emote",
    "Landing Craft",
    "Honoria",
    "Title",
    "Event",
    "Tactical Alert",
    "Operation",
    "Plague Star",
    "Thermia Fractures",
    "Ghoul Purge",
    "Razorback Armada",
    "Fomorian Sabotage",
    "Dog Days",
    "Star Days",
    "Nights of Naberus",
    "Tennobaum",
    "Anniversary",
    "TennoCon",
    "Twitch",
    "Promo Codes",
    "TennoGen",
];

const EXCLUDED_SUBPAGE_SUFFIX_RE =
    /\/(?:Quotes|Media|Gallery|Transcript|Abilities|Maximization|Stats|Gameplay|Soundtrack|Audio|Builds|Bugs)$/i;

const COMPONENT_STRIP_RE =
    /\s+(?:Main\s+Blueprint|Chassis\s+Blueprint|Neuroptics\s+Blueprint|Systems\s+Blueprint|Harness\s+Blueprint|Wings\s+Blueprint|Blueprint|Chassis|Neuroptics|Systems|Barrel|Receiver|Stock|Blade|Handle|Hilt|Guard|Link|String|Grip|Lower\s+Limb|Upper\s+Limb|Limb|Stars|Pouch|Boot|Gauntlet|Head|Ornament|Subcortex|Carapace|Cerebrum|Harness|Wings|Motor|Casing|Weapon\s+Pod|Engine|Avionics|Fuselage|Scene)$/i;

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeFileAtomic(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, content);
    fs.renameSync(tmpPath, filePath);
}

function writeJsonAtomic(filePath, value) {
    writeFileAtomic(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeGzipJsonAtomic(filePath, value) {
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(value), "utf8"), { level: 9 });
    writeFileAtomic(filePath, gz);
}

function parseCliArgs(argv) {
    const opts = {
        source: "all",
        titlesFile: null,
        outDir: DEFAULT_CORPUS_OUT_DIR,
        publishRelease: false,
        packOnly: false,
        writeRepoLock: false,
        help: false,
    };

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--help" || arg === "-h") {
            opts.help = true;
        } else if (arg.startsWith("--source=")) {
            opts.source = arg.slice("--source=".length).trim().toLowerCase();
        } else if (arg === "--source" && argv[i + 1]) {
            opts.source = argv[++i].trim().toLowerCase();
        } else if (arg.startsWith("--titles-file=")) {
            opts.titlesFile = arg.slice("--titles-file=".length).trim();
        } else if (arg === "--titles-file" && argv[i + 1]) {
            opts.titlesFile = argv[++i].trim();
        } else if (arg.startsWith("--out-dir=")) {
            opts.outDir = arg.slice("--out-dir=".length).trim();
        } else if (arg === "--out-dir" && argv[i + 1]) {
            opts.outDir = argv[++i].trim();
        } else if (arg === "--publish-release") {
            opts.publishRelease = true;
        } else if (arg === "--pack-only") {
            opts.packOnly = true;
        } else if (arg === "--write-repo-lock") {
            opts.writeRepoLock = true;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }

    if (!["all", "de", "wiki", "fandom"].includes(opts.source)) {
        throw new Error(`Invalid --source=${opts.source}. Expected one of: all, de, wiki, fandom.`);
    }

    opts.outDir = path.isAbsolute(opts.outDir) ? opts.outDir : path.resolve(REPO_ROOT, opts.outDir);
    if (opts.titlesFile) {
        opts.titlesFile = path.isAbsolute(opts.titlesFile)
            ? opts.titlesFile
            : path.resolve(process.cwd(), opts.titlesFile);
    }

    return opts;
}

function classifyNetworkError(err) {
    const code = String(err?.cause?.code || err?.code || "");
    const message = String(err?.cause?.message || err?.message || err || "Unknown network error");
    const isSniOrReset =
        code === "ECONNRESET" ||
        code === "ECONNREFUSED" ||
        code === "ERR_TLS_CERT_ALTNAME_INVALID" ||
        /ECONNRESET|socket disconnected before secure TLS|TLS connection|Client network socket disconnected/i.test(
            message,
        );
    return {
        status: isSniOrReset ? "access_failed_sandbox_sni" : "http_error",
        code: code || "FETCH_ERROR",
        message,
        isSniOrReset,
    };
}

function isCloudflareOrChallengeHtml(body) {
    const head = body.slice(0, 4096);
    return (
        /<title>\s*(?:Just a moment|Attention Required|Access denied|Cloudflare|Checking your browser)/i.test(head) ||
        /cf-browser-verification|challenge-platform|__cf_chl_/i.test(head)
    );
}

async function fetchWithRetry(url, init = {}, retryOpts = {}) {
    const maxAttempts = retryOpts.maxAttempts ?? 4;
    const timeoutMs = retryOpts.timeoutMs ?? 30_000;
    const baseDelayMs = retryOpts.baseDelayMs ?? 500;
    const fastFailSni = retryOpts.fastFailSni ?? true;

    let lastErr = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            const headers = {
                "User-Agent": ONLINE_HARVESTER_USER_AGENT,
                Accept: retryOpts.accept || "*/*",
                ...(init.headers || {}),
            };
            const res = await fetch(url, {
                ...init,
                headers,
                redirect: "follow",
                signal: AbortSignal.timeout(timeoutMs),
            });

            if (res.status === 429 || (res.status >= 500 && res.status <= 599)) {
                if (attempt < maxAttempts) {
                    const retryAfterHeader = res.headers.get("retry-after");
                    const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
                    const delayMs = Number.isFinite(retryAfterSec)
                        ? Math.min(30_000, Math.max(500, retryAfterSec * 1000))
                        : baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
                    await sleep(delayMs);
                    continue;
                }
            }

            return res;
        } catch (err) {
            lastErr = err;
            const info = classifyNetworkError(err);
            // Local sandbox SNI resets deterministically; avoid wasting minutes retrying 4x per request.
            if (fastFailSni && info.isSniOrReset && attempt >= 2) {
                throw err;
            }
            if (attempt < maxAttempts) {
                const delayMs = baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 200);
                await sleep(delayMs);
                continue;
            }
            throw err;
        }
    }
    throw lastErr || new Error(`Failed to fetch ${url}`);
}

async function runPool(items, concurrency, paceMs, worker) {
    const results = new Array(items.length);
    let nextIdx = 0;

    async function runner() {
        while (true) {
            const idx = nextIdx++;
            if (idx >= items.length) break;
            results[idx] = await worker(items[idx], idx);
            if (paceMs > 0 && nextIdx < items.length) {
                await sleep(paceMs);
            }
        }
    }

    const workers = [];
    const count = Math.min(concurrency, items.length);
    for (let w = 0; w < count; w += 1) {
        workers.push(runner());
    }
    await Promise.all(workers);
    return results;
}

// ============================================================================
// Candidate Title Extraction (Default Union vs --titles-file)
// ============================================================================

function addTitleVariants(titleSet, rawTitle) {
    if (typeof rawTitle !== "string") return;
    const cleaned = rawTitle.replace(/\s+/g, " ").trim();
    if (!cleaned || cleaned.length > 180) return;
    titleSet.add(cleaned);

    const stripped = cleaned.replace(COMPONENT_STRIP_RE, "").trim();
    if (stripped && stripped !== cleaned && stripped.length >= 2) {
        titleSet.add(stripped);
    }

    if (/\s+Prime$/i.test(stripped)) {
        const base = stripped.replace(/\s+Prime$/i, "").trim();
        if (base.length >= 2) titleSet.add(base);
    }
}

function extractWikiTitleFromUrl(url) {
    if (typeof url !== "string") return null;
    const m = url.match(/^https?:\/\/(?:wiki\.warframe\.com\/w\/|warframe\.fandom\.com\/wiki\/)([^?#]+)/i);
    if (!m) return null;
    try {
        return decodeURIComponent(m[1]).replace(/_/g, " ").trim() || null;
    } catch {
        return m[1].replace(/_/g, " ").trim() || null;
    }
}

async function buildCandidateTitles(titlesFile) {
    if (titlesFile) {
        const raw = JSON.parse(fs.readFileSync(titlesFile, "utf8"));
        const list = Array.isArray(raw)
            ? raw
            : Array.isArray(raw?.titles)
              ? raw.titles
              : Array.isArray(raw?.pages)
                ? raw.pages
                : null;
        if (!list) {
            throw new Error(`Invalid --titles-file JSON at ${titlesFile}: expected array or { titles: string[] }`);
        }
        const unique = [...new Set(list.filter((t) => typeof t === "string" && t.trim()).map((t) => t.trim()))];
        return {
            mode: "titles_file",
            titlesFile,
            titles: unique,
            sourceCounts: { titles_file: unique.length },
        };
    }

    const titleSet = new Set();
    const sourceCounts = {};

    const addBucket = (bucketName, fn) => {
        const before = titleSet.size;
        fn();
        sourceCounts[bucketName] = titleSet.size - before;
    };

    // 1. Core Warframe mechanics, vendors, syndicates, missions, cosmetics, events
    addBucket("core_mechanics_and_systems", () => {
        for (const t of CORE_MECHANIC_AND_SYSTEM_TITLES) addTitleVariants(titleSet, t);
    });

    // 2. FULL_CATALOG
    const { FULL_CATALOG } = await tsImport(
        path.join(REPO_ROOT, "src/domain/catalog/loadFullCatalog.ts"),
        import.meta.url,
    );
    addBucket("full_catalog", () => {
        for (const rec of Object.values(FULL_CATALOG.recordsById)) {
            if (rec && typeof rec.displayName === "string") {
                addTitleVariants(titleSet, rec.displayName);
            }
        }
    });

    // 3. codex-index.v1.auto.json.gz
    const codexPath = path.join(REPO_ROOT, "public/data/codex-index.v1.auto.json.gz");
    if (fs.existsSync(codexPath)) {
        const codexDoc = JSON.parse(zlib.gunzipSync(fs.readFileSync(codexPath)).toString("utf8"));
        const entries = Array.isArray(codexDoc?.entries) ? codexDoc.entries : [];
        addBucket("codex_index", () => {
            for (const ent of entries) {
                if (typeof ent?.name === "string") addTitleVariants(titleSet, ent.name);
                if (typeof ent?.groupLabel === "string") addTitleVariants(titleSet, ent.groupLabel);
                if (typeof ent?.subcat === "string") addTitleVariants(titleSet, ent.subcat);
            }
        });
    }

    // 4. remaining-item-dispositions.v1.json
    const remPath = path.join(REPO_ROOT, "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json");
    if (fs.existsSync(remPath)) {
        const remDoc = JSON.parse(fs.readFileSync(remPath, "utf8"));
        const entries = Array.isArray(remDoc?.entries) ? remDoc.entries : [];
        addBucket("remaining_dispositions", () => {
            for (const ent of entries) {
                if (typeof ent?.name === "string") addTitleVariants(titleSet, ent.name);
                const fromUrl = extractWikiTitleFromUrl(ent?.evidenceUrl);
                if (fromUrl) addTitleVariants(titleSet, fromUrl);
            }
        });
    }

    // 5. prereqRegistry (quests, hubs, systems, segments, syndicates, evidence URLs)
    const { PREREQ_REGISTRY } = await tsImport(
        path.join(REPO_ROOT, "src/catalog/prereqs/prereqRegistry.ts"),
        import.meta.url,
    );
    addBucket("prereq_registry", () => {
        for (const def of PREREQ_REGISTRY) {
            if (typeof def?.label === "string") {
                addTitleVariants(titleSet, def.label.replace(/^(?:Quest|Hub|Junction|Activity|Segment):\s*/i, ""));
            }
            for (const ev of def?.evidence || []) {
                const fromUrl = extractWikiTitleFromUrl(ev?.url);
                if (fromUrl) addTitleVariants(titleSet, fromUrl);
            }
        }
    });

    // 6. Star Chart planets & nodes + Quests + Syndicates
    try {
        const { STAR_CHART_PLANETS } = await tsImport(
            path.join(REPO_ROOT, "src/domain/catalog/starChart/planets.ts"),
            import.meta.url,
        );
        const { STAR_CHART_NODES } = await tsImport(
            path.join(REPO_ROOT, "src/domain/catalog/starChart/nodes.ts"),
            import.meta.url,
        );
        addBucket("star_chart", () => {
            for (const p of STAR_CHART_PLANETS) addTitleVariants(titleSet, p.name);
            for (const n of STAR_CHART_NODES) {
                addTitleVariants(titleSet, n.name);
                if (n.missionType) addTitleVariants(titleSet, n.missionType);
            }
        });
    } catch {
        // Optional enrichment; core catalog + prereqs already loaded above.
    }

    const titles = [...titleSet].sort((a, b) => a.localeCompare(b));
    return {
        mode: "default_catalog_union",
        titlesFile: null,
        titles,
        sourceCounts,
    };
}

// ============================================================================
// Provider 1: Digital Extremes Official Drop Tables & Patch Notes
// ============================================================================

function parsePatchNoteHtml(html) {
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim() : null;

    const publishedMatch =
        html.match(/<meta\b[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<time\b[^>]+datetime=["']([^"']+)["']/i);
    const publishedAt = publishedMatch ? publishedMatch[1].trim() : null;

    const headings = [...html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
        .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim())
        .filter((h) => h.length > 0 && h.length <= 200)
        .slice(0, 60);

    const bodyOnly = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]*>/g, " ");
    const textExcerpt = decodeHtmlEntities(bodyOnly).replace(/\s+/g, " ").trim().slice(0, 4000) || null;

    return { title, publishedAt, headings, textExcerpt };
}

async function harvestDeOfficial(outDir) {
    const deDir = path.join(outDir, "de_official");
    fs.mkdirSync(deDir, { recursive: true });

    console.log(`[de_official] Fetching official DE drop tables (${DE_OFFICIAL_DROPTABLES_URL})...`);

    let requestedUrl = DE_OFFICIAL_DROPTABLES_URL;
    let finalUrl = null;
    let viaFallbackCdn = false;
    let primaryAttemptError = null;
    let httpStatus = null;
    let lastModified = null;
    let etag = null;
    let html = null;
    let dropStatus = "http_error";
    let retrievedAtUtc = new Date().toISOString();

    const attemptFetchDropTables = async (url) => {
        const res = await fetchWithRetry(
            url,
            { method: "GET" },
            { maxAttempts: 3, timeoutMs: 45_000, accept: "text/html,application/xhtml+xml,*/*" },
        );
        const body = await res.text();
        return {
            ok: res.ok,
            status: res.status,
            finalUrl: res.url || url,
            lastModified: res.headers.get("last-modified"),
            etag: res.headers.get("etag"),
            body,
        };
    };

    try {
        const primary = await attemptFetchDropTables(DE_OFFICIAL_DROPTABLES_URL);
        retrievedAtUtc = new Date().toISOString();
        if (primary.ok && !isCloudflareOrChallengeHtml(primary.body) && /Warframe PC Drops|missionRewards/i.test(primary.body)) {
            finalUrl = primary.finalUrl;
            httpStatus = primary.status;
            lastModified = primary.lastModified;
            etag = primary.etag;
            html = primary.body;
            dropStatus = "ok";
        } else {
            primaryAttemptError = isCloudflareOrChallengeHtml(primary.body)
                ? `Cloudflare challenge page (HTTP ${primary.status})`
                : `Unexpected primary response (HTTP ${primary.status}, len=${primary.body.length})`;
        }
    } catch (err) {
        const info = classifyNetworkError(err);
        primaryAttemptError = `${info.code}: ${info.message}`;
    }

    if (!html) {
        console.log(
            `[de_official] Primary URL unavailable (${primaryAttemptError}); falling back to DE official DigitalOcean Spaces CDN...`,
        );
        try {
            const fallback = await attemptFetchDropTables(DE_FALLBACK_CDN_URL);
            retrievedAtUtc = new Date().toISOString();
            viaFallbackCdn = true;
            finalUrl = fallback.finalUrl;
            httpStatus = fallback.status;
            lastModified = fallback.lastModified;
            etag = fallback.etag;
            if (!fallback.ok) {
                dropStatus = fallback.status === 404 ? "http_not_found" : "http_error";
            } else if (isCloudflareOrChallengeHtml(fallback.body)) {
                dropStatus = "cloudflare_challenge";
            } else {
                html = fallback.body;
                dropStatus = "ok";
            }
        } catch (err) {
            const info = classifyNetworkError(err);
            viaFallbackCdn = true;
            dropStatus = info.status;
            primaryAttemptError = `${primaryAttemptError || "primary failed"} | CDN fallback: ${info.code}: ${info.message}`;
        }
    }

    let sha256 = null;
    let byteLength = 0;
    let publishedDateHeader = null;
    let publishedDateRawParagraph = null;
    let parsedRows = [];
    let sections = {};

    if (html && dropStatus === "ok") {
        const buf = Buffer.from(html, "utf8");
        byteLength = buf.length;
        sha256 = sha256Hex(buf);
        const parsed = parseDeDropTablesHtml(html);
        publishedDateHeader = parsed.publishedDateHeader;
        publishedDateRawParagraph = parsed.publishedDateRawParagraph;
        parsedRows = parsed.rows;
        sections = parsed.sections;

        if (parsedRows.length < 1000 || !sections.Missions || !sections.Relics) {
            dropStatus = "parse_error";
            throw new Error(
                `DE drop table parse validation failed: rows=${parsedRows.length}, sections=${Object.keys(sections).join(", ")}`,
            );
        }

        writeFileAtomic(path.join(deDir, "droptables.raw.html.gz"), zlib.gzipSync(buf, { level: 9 }));
        writeGzipJsonAtomic(path.join(deDir, "droptables.parsed.v1.json.gz"), {
            schemaVersion: 1,
            requestedUrl,
            finalUrl,
            viaFallbackCdn,
            httpStatus,
            lastModified,
            etag,
            retrievedAtUtc,
            sha256,
            publishedDateHeader,
            publishedDateRawParagraph,
            sections,
            rowCount: parsedRows.length,
            rows: parsedRows,
        });

        console.log(
            `[de_official] Drop tables OK: ${parsedRows.length} rows across ${Object.keys(sections).length} sections | published="${publishedDateHeader}" | sha256=${sha256.slice(0, 16)}... | viaFallbackCdn=${viaFallbackCdn}`,
        );
    }

    // Fetch official DE patch notes
    console.log(`[de_official] Fetching ${DE_PATCH_NOTE_SLUGS.length} official DE patch notes...`);
    const patchNotes = [];
    let warframeDotComSniBlocked = false;

    for (const slug of DE_PATCH_NOTE_SLUGS) {
        const patchUrl = `https://www.warframe.com/en/patch-notes/pc/${slug}`;
        const nowUtc = new Date().toISOString();

        if (warframeDotComSniBlocked) {
            patchNotes.push({
                slug,
                requestedUrl: patchUrl,
                finalUrl: null,
                status: "access_failed_sandbox_sni",
                errorCode: "ECONNRESET",
                errorMessage: "www.warframe.com blocked by local sandbox SNI filter (prior probe ECONNRESET)",
                httpStatus: null,
                lastModified: null,
                retrievedAtUtc: nowUtc,
                sha256: null,
                title: null,
                publishedAt: null,
                headings: [],
                textExcerpt: null,
            });
            continue;
        }

        try {
            const res = await fetchWithRetry(
                patchUrl,
                { method: "GET" },
                { maxAttempts: 2, timeoutMs: 20_000, accept: "text/html,application/xhtml+xml,*/*" },
            );
            const body = await res.text();
            const ts = new Date().toISOString();

            if (isCloudflareOrChallengeHtml(body)) {
                patchNotes.push({
                    slug,
                    requestedUrl: patchUrl,
                    finalUrl: res.url || patchUrl,
                    status: "cloudflare_challenge",
                    errorCode: `HTTP_${res.status}`,
                    errorMessage: "Cloudflare challenge HTML returned",
                    httpStatus: res.status,
                    lastModified: res.headers.get("last-modified"),
                    retrievedAtUtc: ts,
                    sha256: null,
                    title: null,
                    publishedAt: null,
                    headings: [],
                    textExcerpt: null,
                });
            } else if (!res.ok) {
                patchNotes.push({
                    slug,
                    requestedUrl: patchUrl,
                    finalUrl: res.url || patchUrl,
                    status: res.status === 404 ? "http_not_found" : "http_error",
                    errorCode: `HTTP_${res.status}`,
                    errorMessage: `HTTP ${res.status}`,
                    httpStatus: res.status,
                    lastModified: res.headers.get("last-modified"),
                    retrievedAtUtc: ts,
                    sha256: null,
                    title: null,
                    publishedAt: null,
                    headings: [],
                    textExcerpt: null,
                });
            } else {
                const parsedNote = parsePatchNoteHtml(body);
                patchNotes.push({
                    slug,
                    requestedUrl: patchUrl,
                    finalUrl: res.url || patchUrl,
                    status: "ok",
                    errorCode: null,
                    errorMessage: null,
                    httpStatus: res.status,
                    lastModified: res.headers.get("last-modified"),
                    retrievedAtUtc: ts,
                    sha256: sha256Hex(body),
                    ...parsedNote,
                });
            }
            await sleep(MEDIAWIKI_PACE_MS);
        } catch (err) {
            const info = classifyNetworkError(err);
            if (info.isSniOrReset) {
                warframeDotComSniBlocked = true;
            }
            patchNotes.push({
                slug,
                requestedUrl: patchUrl,
                finalUrl: null,
                status: info.status,
                errorCode: info.code,
                errorMessage: info.message,
                httpStatus: null,
                lastModified: null,
                retrievedAtUtc: new Date().toISOString(),
                sha256: null,
                title: null,
                publishedAt: null,
                headings: [],
                textExcerpt: null,
            });
        }
    }

    writeGzipJsonAtomic(path.join(deDir, "patch-notes.v1.json.gz"), {
        schemaVersion: 1,
        retrievedAtUtc: new Date().toISOString(),
        patchNotes,
    });

    const patchNotesSummary = {
        totalRequested: patchNotes.length,
        okCount: patchNotes.filter((p) => p.status === "ok").length,
        sniBlockedCount: patchNotes.filter((p) => p.status === "access_failed_sandbox_sni").length,
        notFoundCount: patchNotes.filter((p) => p.status === "http_not_found").length,
        errorCount: patchNotes.filter(
            (p) => !["ok", "access_failed_sandbox_sni", "http_not_found"].includes(p.status),
        ).length,
    };

    const manifest = {
        schemaVersion: 1,
        provider: "de_official",
        status: dropStatus,
        retrievedAtUtc: new Date().toISOString(),
        dropTables: {
            status: dropStatus,
            requestedUrl,
            finalUrl,
            viaFallbackCdn,
            primaryAttemptError,
            httpStatus,
            lastModified,
            etag,
            retrievedAtUtc,
            sha256,
            byteLength,
            publishedDateHeader,
            publishedDateRawParagraph,
            rowCount: parsedRows.length,
            sections,
        },
        patchNotesSummary,
    };

    writeJsonAtomic(path.join(deDir, "manifest.v1.json"), manifest);
    console.log(
        `[de_official] Patch notes summary: ok=${patchNotesSummary.okCount}, sniBlocked=${patchNotesSummary.sniBlockedCount}, notFound=${patchNotesSummary.notFoundCount}, error=${patchNotesSummary.errorCount}`,
    );

    return manifest;
}

// ============================================================================
// Providers 2 & 3: MediaWiki Action API (warframe_wiki & fandom_wiki)
// ============================================================================

async function callMediaWikiApi(apiUrl, params, method = "GET") {
    const searchParams = new URLSearchParams({
        format: "json",
        formatversion: "2",
        ...params,
    });

    const url = method === "GET" ? `${apiUrl}?${searchParams.toString()}` : apiUrl;
    const init =
        method === "POST"
            ? {
                  method: "POST",
                  headers: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
                  body: searchParams.toString(),
              }
            : { method: "GET" };

    const res = await fetchWithRetry(url, init, {
        maxAttempts: 4,
        timeoutMs: 30_000,
        accept: "application/json",
    });

    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();

    if (isCloudflareOrChallengeHtml(text)) {
        const err = new Error(`Cloudflare challenge page returned by ${apiUrl} (HTTP ${res.status})`);
        err.providerStatus = "cloudflare_challenge";
        throw err;
    }

    if (!res.ok) {
        const err = new Error(`MediaWiki HTTP ${res.status} from ${apiUrl}: ${text.slice(0, 200)}`);
        err.providerStatus = res.status === 404 ? "http_not_found" : "http_error";
        throw err;
    }

    const trimmed = text.trim();
    if (!trimmed.startsWith("{") || (!contentType.includes("json") && trimmed.startsWith("<"))) {
        const err = new Error(
            `Non-JSON MediaWiki response from ${apiUrl} (content-type=${contentType}, prefix=${trimmed.slice(0, 80)})`,
        );
        err.providerStatus = "parse_error";
        throw err;
    }

    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    } catch (parseErr) {
        const err = new Error(`Malformed MediaWiki JSON from ${apiUrl}: ${parseErr.message}`);
        err.providerStatus = "parse_error";
        throw err;
    }

    if (parsed.error) {
        const err = new Error(
            `MediaWiki API error from ${apiUrl}: ${parsed.error.code || "unknown"} - ${parsed.error.info || ""}`,
        );
        err.providerStatus = "http_error";
        throw err;
    }

    if (!parsed.query || typeof parsed.query !== "object") {
        const err = new Error(`Empty/invalid MediaWiki query shell from ${apiUrl}`);
        err.providerStatus = "parse_error";
        throw err;
    }

    return parsed;
}

async function enumerateAllPages(apiUrl, namespace) {
    const titles = [];
    let apcontinue = undefined;

    while (true) {
        const params = {
            action: "query",
            list: "allpages",
            apnamespace: String(namespace),
            aplimit: "500",
        };
        if (apcontinue) params.apcontinue = apcontinue;

        const data = await callMediaWikiApi(apiUrl, params, "GET");
        const batch = Array.isArray(data.query.allpages) ? data.query.allpages : [];
        for (const item of batch) {
            if (typeof item?.title === "string" && item.title.length > 0) {
                titles.push(item.title);
            }
        }
        if (!data.continue?.apcontinue) break;
        apcontinue = data.continue.apcontinue;
        await sleep(MEDIAWIKI_PACE_MS);
    }

    return [...new Set(titles)].sort((a, b) => a.localeCompare(b));
}

function selectDataModulesFromNs828(ns828Titles) {
    const byNorm = new Map(ns828Titles.map((t) => [normalizeWikiLookupKey(t), t]));
    const selected = new Set();

    for (const core of CORE_LUA_DATA_MODULES) {
        const exact = byNorm.get(normalizeWikiLookupKey(core));
        if (exact) selected.add(exact);
    }

    for (const title of ns828Titles) {
        if (
            /\/data(?:\/[a-z0-9_-]+)?$/i.test(title) &&
            !/\/(?:doc|dev|test|validate|sandbox|archived)\b/i.test(title) &&
            !/Test\/data/i.test(title) &&
            !/^Module:(?:Flaicher|Falter|Chicken|Croque|FINNER|HexTest)/i.test(title)
        ) {
            selected.add(title);
        }
    }

    return [...selected].sort((a, b) => a.localeCompare(b));
}

function traceRedirectsForTitle(requestedTitle, normalizedMap, redirectMap) {
    const chain = [];
    const seen = new Set();
    let cur = normalizedMap.get(requestedTitle) ?? requestedTitle;
    let guard = 0;

    while (guard < 10) {
        guard += 1;
        const edge = redirectMap.get(cur);
        if (!edge || seen.has(edge.to)) break;
        seen.add(cur);
        chain.push({
            from: cur,
            to: edge.to,
            ...(edge.tofragment ? { toFragment: edge.tofragment } : {}),
        });
        cur = edge.to;
    }

    return { resolvedTitle: cur, redirects: chain };
}

async function fetchMediaWikiRevisionsBatch(apiUrl, titles) {
    const baseParams = {
        action: "query",
        prop: "revisions",
        rvprop: "ids|timestamp|content",
        rvslots: "main",
        redirects: "1",
        titles: titles.join("|"),
    };

    const normalizedMap = new Map();
    const redirectMap = new Map();
    const interwikiMap = new Map();
    const pagesByTitle = new Map();

    let contParams = null;
    let guard = 0;

    while (guard < 25) {
        guard += 1;
        const data = await callMediaWikiApi(
            apiUrl,
            contParams ? { ...baseParams, ...contParams } : baseParams,
            "POST",
        );

        for (const n of data.query.normalized || []) {
            if (n?.from && n?.to) normalizedMap.set(n.from, n.to);
        }
        for (const r of data.query.redirects || []) {
            if (r?.from && r?.to) redirectMap.set(r.from, r);
        }
        for (const iw of data.query.interwiki || []) {
            if (iw?.title) {
                interwikiMap.set(iw.title, iw.iw ? `${iw.iw}:${iw.title}` : iw.title);
            }
        }
        for (const page of data.query.pages || []) {
            if (!page || typeof page.title !== "string") continue;
            const prev = pagesByTitle.get(page.title);
            const rev = Array.isArray(page.revisions) && page.revisions.length > 0 ? page.revisions[0] : null;
            if (!prev || (!prev.revisions?.length && rev)) {
                pagesByTitle.set(page.title, page);
            }
        }

        if (!data.continue) break;
        contParams = {};
        for (const [k, v] of Object.entries(data.continue)) {
            contParams[k] = String(v);
        }
        await sleep(MEDIAWIKI_PACE_MS);
    }

    return {
        normalizedMap,
        redirectMap,
        interwikiMap,
        pagesByTitle,
        retrievedAtUtc: new Date().toISOString(),
    };
}

function chunkArray(items, size) {
    const out = [];
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size));
    }
    return out;
}

async function harvestWikiProvider(providerId, outDir, candidateInfo) {
    const cfg = WIKI_PROVIDERS[providerId];
    const providerDir = path.join(outDir, providerId);
    const pagesDir = path.join(providerDir, "pages");
    fs.mkdirSync(pagesDir, { recursive: true });

    console.log(`[${providerId}] Probing MediaWiki API (${cfg.apiUrl})...`);

    try {
        await callMediaWikiApi(cfg.apiUrl, { action: "query", meta: "siteinfo", siprop: "general" }, "GET");
    } catch (err) {
        const netInfo = classifyNetworkError(err);
        const status = err.providerStatus || netInfo.status;
        const manifest = {
            schemaVersion: 1,
            provider: providerId,
            apiUrl: cfg.apiUrl,
            articleBaseUrl: cfg.articleBaseUrl,
            status,
            errorCode: netInfo.code,
            errorMessage: netInfo.message,
            retrievedAtUtc: new Date().toISOString(),
            ns0UniverseCount: 0,
            ns828UniverseCount: 0,
            ns0UniverseSha256: null,
            ns828UniverseSha256: null,
            luaModuleCount: 0,
            requestedTitleCount: 0,
            resolvedPageCount: 0,
            missingPageCount: 0,
            interwikiRedirectCount: 0,
            shardCount: 0,
        };
        writeJsonAtomic(path.join(providerDir, "manifest.v1.json"), manifest);
        console.log(`[${providerId}] Provider unreachable (${status}: ${netInfo.message})`);
        return manifest;
    }

    // Step A: Enumerate full ns=0 and ns=828 title universes
    console.log(`[${providerId}] Step A: Enumerating all ns=0 and ns=828 titles...`);
    const ns0Titles = await enumerateAllPages(cfg.apiUrl, 0);
    const ns828Titles = await enumerateAllPages(cfg.apiUrl, 828);
    const universeRetrievedAtUtc = new Date().toISOString();
    const ns0Sha256 = sha256Hex(ns0Titles.join("\n"));
    const ns828Sha256 = sha256Hex(ns828Titles.join("\n"));

    writeGzipJsonAtomic(path.join(providerDir, "title-universe.v1.json.gz"), {
        provider: providerId,
        retrievedAtUtc: universeRetrievedAtUtc,
        ns0Count: ns0Titles.length,
        ns828Count: ns828Titles.length,
        ns0Sha256,
        ns828Sha256,
        ns0Titles,
        ns828Titles,
    });
    console.log(
        `[${providerId}] Step A complete: ns=0=${ns0Titles.length} (sha256=${ns0Sha256.slice(0, 12)}), ns=828=${ns828Titles.length} (sha256=${ns828Sha256.slice(0, 12)})`,
    );

    // Step B: Fetch all Module:*/data Lua modules present in ns=828
    const dataModuleTitles = selectDataModulesFromNs828(ns828Titles);
    console.log(`[${providerId}] Step B: Fetching ${dataModuleTitles.length} Lua data modules...`);
    const moduleBatches = chunkArray(dataModuleTitles, LUA_MODULE_BATCH_SIZE);
    const luaModulesByResolved = new Map();

    await runPool(moduleBatches, MEDIAWIKI_CONCURRENCY, MEDIAWIKI_PACE_MS, async (batch) => {
        const res = await fetchMediaWikiRevisionsBatch(cfg.apiUrl, batch);
        for (const reqTitle of batch) {
            const { resolvedTitle, redirects } = traceRedirectsForTitle(reqTitle, res.normalizedMap, res.redirectMap);
            const page = res.pagesByTitle.get(resolvedTitle);
            if (!page || page.missing) continue;
            const rev = Array.isArray(page.revisions) ? page.revisions[0] : null;
            const content = rev?.slots?.main?.content ?? "";
            const revid = typeof rev?.revid === "number" ? rev.revid : null;
            luaModulesByResolved.set(resolvedTitle, {
                title: reqTitle,
                resolvedTitle,
                pageid: typeof page.pageid === "number" ? page.pageid : null,
                revid,
                revTimestamp: typeof rev?.timestamp === "string" ? rev.timestamp : null,
                url: buildWikiArticleUrl(providerId, resolvedTitle),
                permanentUrl: buildWikiPermanentUrl(providerId, resolvedTitle, revid),
                retrievedAtUtc: res.retrievedAtUtc,
                sha256: sha256Hex(content),
                redirects,
                contentLength: Buffer.byteLength(content, "utf8"),
                content,
            });
        }
    });

    const luaModules = [...luaModulesByResolved.values()].sort((a, b) =>
        a.resolvedTitle.localeCompare(b.resolvedTitle),
    );
    writeGzipJsonAtomic(path.join(providerDir, "lua-modules.v1.json.gz"), {
        schemaVersion: 1,
        provider: providerId,
        retrievedAtUtc: new Date().toISOString(),
        moduleCount: luaModules.length,
        modules: luaModules,
    });
    console.log(`[${providerId}] Step B complete: stored ${luaModules.length} Lua data modules.`);

    // Step C: Resolve target page set and batch-fetch revisions
    const ns0ByNorm = new Map(ns0Titles.map((t) => [normalizeWikiLookupKey(t), t]));
    const targetTitlesSet = new Set();

    if (candidateInfo.mode === "titles_file") {
        for (const rawTitle of candidateInfo.titles) {
            const matched = ns0ByNorm.get(normalizeWikiLookupKey(rawTitle)) ?? rawTitle;
            targetTitlesSet.add(matched);
            for (const subSuffix of ["/Main", "/Prime", "/Rewards", "/Equip"]) {
                const subMatch = ns0ByNorm.get(normalizeWikiLookupKey(`${matched}${subSuffix}`));
                if (subMatch) targetTitlesSet.add(subMatch);
            }
        }
    } else {
        // Full mode: harvest every acquisition-relevant page from the complete ns=0 universe
        for (const title of ns0Titles) {
            if (EXCLUDED_SUBPAGE_SUFFIX_RE.test(title)) continue;
            targetTitlesSet.add(title);
        }
        // Also ensure every candidate title that resolves to an ns=0 entry (or redirect) is included
        for (const rawTitle of candidateInfo.titles) {
            const matched = ns0ByNorm.get(normalizeWikiLookupKey(rawTitle));
            if (matched) targetTitlesSet.add(matched);
        }
    }

    const observationsByResolved = new Map();
    const redirectAliases = new Map();
    const missingTitlesSet = new Set();
    const fetchedRequestNorms = new Set();

    const executeFetchPass = async (passTitles, passLabel) => {
        const toFetch = [];
        for (const t of passTitles) {
            const norm = normalizeWikiLookupKey(t);
            if (!norm || fetchedRequestNorms.has(norm)) continue;
            fetchedRequestNorms.add(norm);
            toFetch.push(t);
        }
        if (toFetch.length === 0) return [];

        const batches = chunkArray(toFetch, MEDIAWIKI_BATCH_SIZE);
        console.log(`[${providerId}] Step C (${passLabel}): Fetching ${toFetch.length} titles in ${batches.length} batches...`);

        const discoveredSubpages = new Set();

        await runPool(batches, MEDIAWIKI_CONCURRENCY, MEDIAWIKI_PACE_MS, async (batch) => {
            const res = await fetchMediaWikiRevisionsBatch(cfg.apiUrl, batch);
            for (const reqTitle of batch) {
                const { resolvedTitle, redirects } = traceRedirectsForTitle(
                    reqTitle,
                    res.normalizedMap,
                    res.redirectMap,
                );
                const page = res.pagesByTitle.get(resolvedTitle);
                const apiIw = res.interwikiMap.get(resolvedTitle) ?? res.interwikiMap.get(reqTitle) ?? null;

                if (!page || page.missing) {
                    if (apiIw) {
                        const obs = buildWikiPageObservation({
                            provider: providerId,
                            requestedTitle: reqTitle,
                            resolvedTitle,
                            pageid: null,
                            revid: null,
                            revTimestamp: null,
                            missing: true,
                            wikitext: null,
                            retrievedAtUtc: res.retrievedAtUtc,
                            redirects,
                            apiInterwikiTarget: apiIw,
                        });
                        observationsByResolved.set(resolvedTitle, obs);
                    } else {
                        missingTitlesSet.add(reqTitle);
                    }
                    continue;
                }

                const rev = Array.isArray(page.revisions) ? page.revisions[0] : null;
                const wikitext = rev?.slots?.main?.content ?? "";
                const revid = typeof rev?.revid === "number" ? rev.revid : null;

                if (!observationsByResolved.has(resolvedTitle)) {
                    const obs = buildWikiPageObservation({
                        provider: providerId,
                        requestedTitle: resolvedTitle,
                        resolvedTitle,
                        pageid: typeof page.pageid === "number" ? page.pageid : null,
                        revid,
                        revTimestamp: typeof rev?.timestamp === "string" ? rev.timestamp : null,
                        missing: false,
                        wikitext,
                        retrievedAtUtc: res.retrievedAtUtc,
                        redirects: [],
                        apiInterwikiTarget: apiIw,
                    });
                    observationsByResolved.set(resolvedTitle, obs);
                    for (const sub of obs.transcludedSubpages) {
                        const exactSub = ns0ByNorm.get(normalizeWikiLookupKey(sub)) ?? sub;
                        if (!fetchedRequestNorms.has(normalizeWikiLookupKey(exactSub))) {
                            discoveredSubpages.add(exactSub);
                        }
                    }
                }

                if (redirects.length > 0 || normalizeWikiLookupKey(reqTitle) !== normalizeWikiLookupKey(resolvedTitle)) {
                    redirectAliases.set(normalizeWikiLookupKey(reqTitle), {
                        resolvedTitle,
                        redirects,
                    });
                    for (const edge of redirects) {
                        redirectAliases.set(normalizeWikiLookupKey(edge.from), {
                            resolvedTitle,
                            redirects,
                        });
                    }
                }
            }
        });

        return [...discoveredSubpages].sort((a, b) => a.localeCompare(b));
    };

    const initialTargets = [...targetTitlesSet].sort((a, b) => a.localeCompare(b));
    const discoveredSubpages = await executeFetchPass(initialTargets, "primary");
    if (discoveredSubpages.length > 0) {
        await executeFetchPass(discoveredSubpages, "transcluded-subpages");
    }

    // Clear stale shards before writing fresh deterministic shards
    for (const existing of fs.readdirSync(pagesDir)) {
        if (/^shard-\d+\.v1\.json\.gz$/.test(existing)) {
            fs.rmSync(path.join(pagesDir, existing), { force: true });
        }
    }

    const sortedPages = [...observationsByResolved.values()].sort((a, b) =>
        a.resolvedTitle.localeCompare(b.resolvedTitle),
    );
    const pageChunks = chunkArray(sortedPages, PAGES_PER_SHARD);

    const shardsMeta = [];
    const byResolvedTitle = {};
    const byNormalizedTitle = {};

    for (let sIdx = 0; sIdx < pageChunks.length; sIdx += 1) {
        const shardFile = `shard-${String(sIdx).padStart(3, "0")}.v1.json.gz`;
        const shardPath = path.join(pagesDir, shardFile);
        const shardPages = pageChunks[sIdx];

        const shardPayload = {
            schemaVersion: 1,
            provider: providerId,
            shardIndex: sIdx,
            pageCount: shardPages.length,
            pages: shardPages,
        };
        const gzBuf = zlib.gzipSync(Buffer.from(JSON.stringify(shardPayload), "utf8"), { level: 9 });
        writeFileAtomic(shardPath, gzBuf);

        shardsMeta.push({
            shardFile,
            pageCount: shardPages.length,
            sha256: sha256Hex(gzBuf),
        });

        for (let pIdx = 0; pIdx < shardPages.length; pIdx += 1) {
            const p = shardPages[pIdx];
            byResolvedTitle[p.resolvedTitle] = {
                shardFile,
                indexInShard: pIdx,
                resolvedTitle: p.resolvedTitle,
                pageid: p.pageid,
                revid: p.revid,
                sha256: p.sha256,
                ...(p.missing ? { missing: true } : {}),
            };
            byNormalizedTitle[normalizeWikiLookupKey(p.resolvedTitle)] = p.resolvedTitle;
            byNormalizedTitle[normalizeWikiLookupKey(canonicalizeMediaWikiTitle(p.resolvedTitle))] = p.resolvedTitle;
        }
    }

    const redirectsToResolved = {};
    for (const [k, v] of [...redirectAliases.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        redirectsToResolved[k] = v;
    }

    const missingTitles = [...missingTitlesSet].sort((a, b) => a.localeCompare(b));
    const pageIndex = {
        schemaVersion: 1,
        provider: providerId,
        retrievedAtUtc: new Date().toISOString(),
        shards: shardsMeta,
        byResolvedTitle,
        byNormalizedTitle,
        redirectsToResolved,
        missingTitles,
    };
    writeGzipJsonAtomic(path.join(providerDir, "page-index.v1.json.gz"), pageIndex);

    const interwikiRedirectCount = sortedPages.filter((p) => p.isExternalOrInterwikiRedirect).length;
    const manifest = {
        schemaVersion: 1,
        provider: providerId,
        apiUrl: cfg.apiUrl,
        articleBaseUrl: cfg.articleBaseUrl,
        status: "ok",
        errorCode: null,
        errorMessage: null,
        retrievedAtUtc: new Date().toISOString(),
        ns0UniverseCount: ns0Titles.length,
        ns828UniverseCount: ns828Titles.length,
        ns0UniverseSha256: ns0Sha256,
        ns828UniverseSha256: ns828Sha256,
        luaModuleCount: luaModules.length,
        requestedTitleCount: fetchedRequestNorms.size,
        resolvedPageCount: sortedPages.length,
        missingPageCount: missingTitles.length,
        interwikiRedirectCount,
        shardCount: shardsMeta.length,
    };
    writeJsonAtomic(path.join(providerDir, "manifest.v1.json"), manifest);

    console.log(
        `[${providerId}] Harvest complete: pages=${sortedPages.length}, missing=${missingTitles.length}, redirects=${Object.keys(redirectsToResolved).length}, interwikiRedirects=${interwikiRedirectCount}, shards=${shardsMeta.length}`,
    );

    return manifest;
}

// ============================================================================
// Main Entrypoint
// ============================================================================

async function main() {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
        console.log(
            [
                "Usage: node scripts/harvestOnlineAcquisitionSources.mjs [options]",
                "  --source=all|de|wiki|fandom       Provider(s) to harvest (default: all)",
                "  --titles-file=<json path>         Optional candidate Wiki/Fandom titles JSON",
                "  --out-dir=<path>                  Output corpus dir (default: .cache/online-acquisition-corpus)",
                "  --pack-only                       Pack deterministic tar.gz + corpus-lock.v1.json locally",
                "  --write-repo-lock                 Write packed corpus lock to scripts/data/acquisition-verification-corpus-lock.v1.json",
                "  --publish-release                 Pack & publish to GitHub Release acquisition-research-corpus-v1 (and update repo lock)",
            ].join("\n"),
        );
        return;
    }

    fs.mkdirSync(opts.outDir, { recursive: true });
    const manifestPath = path.join(opts.outDir, "corpus-manifest.v1.json");
    const corpusManifest = fs.existsSync(manifestPath)
        ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
        : {
              schemaVersion: 1,
              updatedAtUtc: new Date().toISOString(),
              userAgent: ONLINE_HARVESTER_USER_AGENT,
              providers: {},
          };

    const runDe = opts.source === "all" || opts.source === "de";
    const runWiki = opts.source === "all" || opts.source === "wiki";
    const runFandom = opts.source === "all" || opts.source === "fandom";

    let candidateInfo = null;
    if (runWiki || runFandom) {
        candidateInfo = await buildCandidateTitles(opts.titlesFile);
        corpusManifest.candidateTitleStats = {
            totalUniqueTitles: candidateInfo.titles.length,
            mode: candidateInfo.mode,
            titlesFile: candidateInfo.titlesFile,
            sourceCounts: candidateInfo.sourceCounts,
        };
        console.log(
            `[candidates] mode=${candidateInfo.mode}, uniqueTitles=${candidateInfo.titles.length}, breakdown=${JSON.stringify(candidateInfo.sourceCounts)}`,
        );
    }

    if (runDe) {
        corpusManifest.providers.de_official = await harvestDeOfficial(opts.outDir);
    }

    if (runWiki) {
        corpusManifest.providers.warframe_wiki = await harvestWikiProvider("warframe_wiki", opts.outDir, candidateInfo);
    }

    if (runFandom) {
        corpusManifest.providers.fandom_wiki = await harvestWikiProvider("fandom_wiki", opts.outDir, candidateInfo);
    }

    corpusManifest.updatedAtUtc = new Date().toISOString();
    corpusManifest.userAgent = ONLINE_HARVESTER_USER_AGENT;
    writeJsonAtomic(manifestPath, corpusManifest);

    const repoLockPath = path.join(REPO_ROOT, "scripts/data/acquisition-verification-corpus-lock.v1.json");
    const assertCompleteHarvest = (action) => {
        const requestedStatuses = [
            ...(runDe ? [["de_official", corpusManifest.providers.de_official?.status]] : []),
            ...(runWiki ? [["warframe_wiki", corpusManifest.providers.warframe_wiki?.status]] : []),
            ...(runFandom ? [["fandom_wiki", corpusManifest.providers.fandom_wiki?.status]] : []),
        ];
        const failed = requestedStatuses.filter(([, st]) => st !== "ok");
        if (failed.length > 0) {
            throw new Error(
                `Refusing to ${action} incomplete online corpus; failed providers: ${failed
                    .map(([p, s]) => `${p}=${s}`)
                    .join(", ")}`,
            );
        }
    };
    if (opts.publishRelease) {
        assertCompleteHarvest("publish");
        const lock = publishCorpusRelease({ outDir: opts.outDir });
        writeJsonAtomic(repoLockPath, lock);
        console.log(
            `[release] Published ${lock.packFileName} (sha256=${lock.packSha256}, files=${lock.fileCount}) to ${lock.releaseTag} and updated ${path.relative(REPO_ROOT, repoLockPath)}.`,
        );
    } else if (opts.packOnly || opts.writeRepoLock) {
        if (opts.writeRepoLock) assertCompleteHarvest("write repo lock for");
        const { lock, packPath } = packCorpusArchive({ outDir: opts.outDir });
        if (opts.writeRepoLock) {
            writeJsonAtomic(repoLockPath, lock);
        }
        console.log(
            `[pack] Wrote ${packPath} (sha256=${lock.packSha256}, files=${lock.fileCount}, bytes=${lock.packBytes})${opts.writeRepoLock ? ` and updated ${path.relative(REPO_ROOT, repoLockPath)}` : ""}.`,
        );
    }

    console.log(
        JSON.stringify(
            {
                outDir: opts.outDir,
                source: opts.source,
                providers: Object.fromEntries(
                    Object.entries(corpusManifest.providers).map(([k, v]) => [
                        k,
                        {
                            status: v?.status,
                            retrievedAtUtc: v?.retrievedAtUtc,
                            ...(k === "de_official"
                                ? {
                                      viaFallbackCdn: v?.dropTables?.viaFallbackCdn,
                                      publishedDateHeader: v?.dropTables?.publishedDateHeader,
                                      dropRowCount: v?.dropTables?.rowCount,
                                      sha256: v?.dropTables?.sha256,
                                      patchNotes: v?.patchNotesSummary,
                                  }
                                : {
                                      ns0UniverseCount: v?.ns0UniverseCount,
                                      ns828UniverseCount: v?.ns828UniverseCount,
                                      luaModuleCount: v?.luaModuleCount,
                                      resolvedPageCount: v?.resolvedPageCount,
                                      missingPageCount: v?.missingPageCount,
                                      shardCount: v?.shardCount,
                                  }),
                        },
                    ]),
                ),
            },
            null,
            2,
        ),
    );
}

await main();
