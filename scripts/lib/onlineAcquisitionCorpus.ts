import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(THIS_DIR, "../..");
export const DEFAULT_CORPUS_OUT_DIR = path.join(REPO_ROOT, ".cache/online-acquisition-corpus");
export const DEFAULT_CORPUS_PACK_CACHE_DIR = path.join(REPO_ROOT, ".cache/online-acquisition-packs");
export const CORPUS_RELEASE_TAG = "acquisition-research-corpus-v1";
export const CORPUS_LOCK_FILENAME = "corpus-lock.v1.json";
export const ONLINE_HARVESTER_USER_AGENT =
    "TennoHubAcquisitionVerifier/1.0 (https://github.com/Appl3Tree/Tenno-Hub)";

export const DE_OFFICIAL_DROPTABLES_URL = "https://www.warframe.com/droptables";
export const DE_FALLBACK_CDN_URL =
    "https://warframe-web-assets.nyc3.cdn.digitaloceanspaces.com/uploads/cms/hnfvc0o3jnfvc873njb03enrf56.html";

export const DE_PATCH_NOTE_SLUGS = [
    "20-0-0",
    "32-3-0",
    "35-0-0",
    "35-5-0",
    "36-0-0",
    "37-0-0",
    "38-0-0",
    "38-5-0",
    "39-0-0",
    "40-0-0",
    "41-0-0",
    "42-0-0",
    "42-0-6",
    "43-0-0",
    "43-5-0",
    "44-0-0",
    "45-0-0",
] as const;

export type OnlineProviderId = "de_official" | "warframe_wiki" | "fandom_wiki";
export type WikiProviderId = "warframe_wiki" | "fandom_wiki";

export type ProviderFetchStatus =
    | "ok"
    | "access_failed_sandbox_sni"
    | "http_not_found"
    | "http_error"
    | "cloudflare_challenge"
    | "parse_error";

export interface WikiProviderConfig {
    id: WikiProviderId;
    label: string;
    apiUrl: string;
    articleBaseUrl: string;
}

export const WIKI_PROVIDERS: Readonly<Record<WikiProviderId, WikiProviderConfig>> = {
    warframe_wiki: {
        id: "warframe_wiki",
        label: "Official Warframe Wiki",
        apiUrl: "https://wiki.warframe.com/api.php",
        articleBaseUrl: "https://wiki.warframe.com/w/",
    },
    fandom_wiki: {
        id: "fandom_wiki",
        label: "Warframe Fandom Wiki",
        apiUrl: "https://warframe.fandom.com/api.php",
        articleBaseUrl: "https://warframe.fandom.com/wiki/",
    },
};

export interface DeOfficialDropRowObservation {
    section: string;
    sectionAnchor: string | null;
    sourceHeader: string;
    rotationOrStage: string | null;
    sourceDropChanceText: string | null;
    rowIndex: number;
    rawItemCell: string;
    itemName: string;
    quantity: number;
    rarityAndChanceCell: string;
    rarity: string | null;
    chancePercent: number | null;
    chanceFraction: number | null;
    locator: string;
}

export interface DeOfficialPatchNoteObservation {
    slug: string;
    requestedUrl: string;
    finalUrl: string | null;
    status: ProviderFetchStatus;
    errorCode: string | null;
    errorMessage: string | null;
    httpStatus: number | null;
    lastModified: string | null;
    retrievedAtUtc: string;
    sha256: string | null;
    title: string | null;
    publishedAt: string | null;
    headings: string[];
    textExcerpt: string | null;
}

export interface DeOfficialCorpusManifest {
    schemaVersion: 1;
    provider: "de_official";
    status: ProviderFetchStatus;
    retrievedAtUtc: string;
    dropTables: {
        status: ProviderFetchStatus;
        requestedUrl: string;
        finalUrl: string | null;
        viaFallbackCdn: boolean;
        primaryAttemptError: string | null;
        httpStatus: number | null;
        lastModified: string | null;
        etag: string | null;
        retrievedAtUtc: string;
        sha256: string | null;
        byteLength: number;
        publishedDateHeader: string | null;
        publishedDateRawParagraph: string | null;
        rowCount: number;
        sections: Record<string, number>;
    };
    patchNotesSummary: {
        totalRequested: number;
        okCount: number;
        sniBlockedCount: number;
        notFoundCount: number;
        errorCount: number;
    };
}

export interface WikiRedirectEdge {
    from: string;
    to: string;
    toFragment?: string;
}

export interface WikiAcquisitionSection {
    heading: string;
    headingPath: string;
    level: number;
    anchor: string;
    locator: string;
    wikitext: string;
    plainText: string;
}

export interface WikiPageObservation {
    title: string;
    resolvedTitle: string;
    pageid: number | null;
    revid: number | null;
    revTimestamp: string | null;
    missing?: boolean;
    url: string;
    permanentUrl: string | null;
    retrievedAtUtc: string;
    sha256: string | null;
    contentLength: number;
    redirects: WikiRedirectEdge[];
    isExternalOrInterwikiRedirect: boolean;
    externalOrInterwikiTarget: string | null;
    transcludedSubpages: string[];
    acquisitionExcerpt: string;
    fullAcquisitionSections: WikiAcquisitionSection[];
    templates: string[];
}

export interface WikiLuaModuleObservation {
    title: string;
    resolvedTitle: string;
    pageid: number | null;
    revid: number | null;
    revTimestamp: string | null;
    url: string;
    permanentUrl: string | null;
    retrievedAtUtc: string;
    sha256: string | null;
    redirects: WikiRedirectEdge[];
    contentLength: number;
    content: string;
}

export interface WikiTitleUniverse {
    provider: WikiProviderId;
    retrievedAtUtc: string;
    ns0Count: number;
    ns828Count: number;
    ns0Sha256: string;
    ns828Sha256: string;
    ns0Titles: string[];
    ns828Titles: string[];
}

export interface WikiShardPointer {
    shardFile: string;
    indexInShard: number;
    resolvedTitle: string;
    pageid: number | null;
    revid: number | null;
    sha256: string | null;
    missing?: boolean;
}

export interface WikiPageIndexV1 {
    schemaVersion: 1;
    provider: WikiProviderId;
    retrievedAtUtc: string;
    shards: Array<{
        shardFile: string;
        pageCount: number;
        sha256: string;
    }>;
    byResolvedTitle: Record<string, WikiShardPointer>;
    byNormalizedTitle: Record<string, string>;
    redirectsToResolved: Record<
        string,
        {
            resolvedTitle: string;
            redirects: WikiRedirectEdge[];
        }
    >;
    missingTitles: string[];
}

export interface WikiProviderManifest {
    schemaVersion: 1;
    provider: WikiProviderId;
    apiUrl: string;
    articleBaseUrl: string;
    status: ProviderFetchStatus;
    errorCode: string | null;
    errorMessage: string | null;
    retrievedAtUtc: string;
    ns0UniverseCount: number;
    ns828UniverseCount: number;
    ns0UniverseSha256: string | null;
    ns828UniverseSha256: string | null;
    luaModuleCount: number;
    requestedTitleCount: number;
    resolvedPageCount: number;
    missingPageCount: number;
    interwikiRedirectCount: number;
    shardCount: number;
}

export interface CorpusManifestV1 {
    schemaVersion: 1;
    updatedAtUtc: string;
    userAgent: string;
    candidateTitleStats?: {
        totalUniqueTitles: number;
        mode: "default_catalog_union" | "titles_file";
        titlesFile: string | null;
        sourceCounts: Record<string, number>;
    };
    providers: {
        de_official?: DeOfficialCorpusManifest;
        warframe_wiki?: WikiProviderManifest;
        fandom_wiki?: WikiProviderManifest;
    };
}

export interface CorpusLockV1 {
    schemaVersion: 1;
    repository: string;
    releaseTag: string;
    packFileName: string;
    downloadUrl: string;
    packSha256: string;
    packBytes: number;
    fileCount: number;
    uncompressedBytes: number;
    merkleSha256: string;
    generatedAtUtc: string;
}

export type WikiFactKind =
    | "acquisition_template"
    | "drop_table_template"
    | "vendor_offering"
    | "market_offer"
    | "clan_research"
    | "blueprint_recipe"
    | "relic_drop"
    | "event_or_historical"
    | "table_row"
    | "acquisition_prose";

export interface ExtractedWikiAcquisitionFact {
    provider: WikiProviderId;
    kind: WikiFactKind;
    pageTitle: string;
    revid: number | null;
    permanentUrl: string | null;
    sha256: string | null;
    locator: string;
    templateName?: string;
    summary: string;
    rawSnippet: string;
    fields: Record<string, string | number | boolean | null>;
}

export interface ParsedWikitextTable {
    tableIndex: number;
    locator: string;
    caption: string | null;
    headers: string[];
    rows: Array<{
        rowIndex: number;
        rowKey: string;
        locator: string;
        cells: string[];
        rawCells: string[];
    }>;
}

export interface ParsedTemplateInvocation {
    name: string;
    positionalArgs: string[];
    namedArgs: Record<string, string>;
    raw: string;
}

const PACK_FILENAME_RE = /^online-acquisition-corpus-v1-[a-f0-9]{16}\.tar\.gz$/;
const SAFE_REL_MEMBER_RE = /^(?:\.\/)?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\/?$/;

export function sha256Hex(input: string | Buffer): string {
    return crypto.createHash("sha256").update(input).digest("hex");
}

export function sha256File(filePath: string): string {
    return sha256Hex(fs.readFileSync(filePath));
}

export function normalizeWikiLookupKey(title: string): string {
    return title
        .normalize("NFKC")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
}

export function canonicalizeMediaWikiTitle(title: string): string {
    const trimmed = title.replace(/_/g, " ").replace(/\s+/g, " ").trim();
    if (!trimmed) return "";
    return trimmed[0]!.toUpperCase() + trimmed.slice(1);
}

export function encodeWikiTitlePath(title: string): string {
    return title
        .trim()
        .replace(/ /g, "_")
        .split("/")
        .map((seg) => encodeURIComponent(seg).replace(/%3A/gi, ":").replace(/%28/g, "(").replace(/%29/g, ")"))
        .join("/");
}

export function buildWikiArticleUrl(provider: WikiProviderId, title: string): string {
    return `${WIKI_PROVIDERS[provider].articleBaseUrl}${encodeWikiTitlePath(title)}`;
}

export function buildWikiPermanentUrl(provider: WikiProviderId, title: string, revid: number | null): string | null {
    if (revid === null || !Number.isFinite(revid) || revid <= 0) return null;
    return `${buildWikiArticleUrl(provider, title)}?oldid=${revid}`;
}

export function decodeHtmlEntities(input: string): string {
    return input
        .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
        .replace(/&#x([\da-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&(amp|quot|apos|lt|gt|nbsp|#39);/gi, (_, ent: string) => {
            switch (ent.toLowerCase()) {
                case "amp":
                    return "&";
                case "quot":
                    return '"';
                case "apos":
                case "#39":
                    return "'";
                case "lt":
                    return "<";
                case "gt":
                    return ">";
                case "nbsp":
                    return " ";
                default:
                    return " ";
            }
        });
}

function stripHtmlTags(html: string): string {
    return decodeHtmlEntities(html.replace(/<[^>]*>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Parse DE official drop tables HTML into exact published header metadata, section counts,
 * and row observations with deterministic locators.
 */
export function parseDeDropTablesHtml(html: string): {
    publishedDateHeader: string | null;
    publishedDateRawParagraph: string | null;
    sections: Record<string, number>;
    rows: DeOfficialDropRowObservation[];
} {
    const pubMatch = html.match(/<p\b[^>]*>\s*<b>\s*Last Update:\s*<\/b>\s*([^<\r\n]+(?:\r?\n[^<\r\n]+)*)/i);
    const publishedDateHeader = pubMatch ? stripHtmlTags(pubMatch[1]!) || null : null;
    const publishedDateRawParagraph = pubMatch ? stripHtmlTags(pubMatch[0]) || null : null;

    const sections: Record<string, number> = {};
    const rows: DeOfficialDropRowObservation[] = [];

    const blockRe = /<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>|<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    let currentSection = "";
    let currentSectionAnchor: string | null = null;

    for (const block of html.matchAll(blockRe)) {
        if (block[3] !== undefined) {
            const attrs = block[2] ?? "";
            const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
            currentSectionAnchor = idMatch ? idMatch[1]! : null;
            currentSection = stripHtmlTags(block[3]).replace(/:\s*$/, "");
            continue;
        }
        const tableHtml = block[4];
        if (!tableHtml || !currentSection) continue;

        const isInvertedByItemSection =
            currentSectionAnchor === "modByDrop" ||
            currentSectionAnchor === "blueprintByDrop" ||
            /\bDrops by (?:Mod|Item)\b/i.test(currentSection);

        let sourceHeader: string | null = null;
        let currentPool: string | null = null;
        let currentStage: string | null = null;
        let sourceDropChanceText: string | null = null;
        let rowIndex = 0;

        for (const trMatch of tableHtml.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
            const trAttrs = trMatch[1] ?? "";
            const trBody = trMatch[2] ?? "";
            if (/\bblank-row\b/i.test(trAttrs) || /\bblank-row\b/i.test(trBody)) {
                sourceHeader = null;
                currentPool = null;
                currentStage = null;
                sourceDropChanceText = null;
                rowIndex = 0;
                continue;
            }

            const thCells = [...trBody.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)]
                .map((m) => stripHtmlTags(m[1]!))
                .filter((t) => t.length > 0);

            if (thCells.length > 0) {
                if (thCells[0]!.toLowerCase() === "source" && thCells.length >= 2) {
                    continue;
                }
                if (thCells.length >= 2 && /drop chance/i.test(thCells[1]!)) {
                    sourceHeader = thCells[0]!;
                    sourceDropChanceText = thCells[1]!;
                    currentPool = null;
                    currentStage = null;
                    rowIndex = 0;
                    continue;
                }
                const headerText = thCells.join(" / ");
                if (!sourceHeader) {
                    sourceHeader = headerText;
                    currentPool = null;
                    currentStage = null;
                    rowIndex = 0;
                } else if (/^Rotation\s+/i.test(headerText)) {
                    currentPool = headerText;
                    currentStage = null;
                    rowIndex = 0;
                } else {
                    currentStage = headerText;
                    rowIndex = 0;
                }
                continue;
            }

            if (!sourceHeader) continue;

            const tdCells = [...trBody.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)]
                .map((m) => stripHtmlTags(m[1]!))
                .filter((t) => t.length > 0);
            if (tdCells.length < 2) continue;

            let rawItemCell: string;
            let rarityAndChanceCell: string;
            let effectiveSourceHeader = sourceHeader;
            let effectiveDropChanceText = sourceDropChanceText;

            if (isInvertedByItemSection && tdCells.length >= 3) {
                rawItemCell = sourceHeader;
                effectiveSourceHeader = tdCells[0]!;
                effectiveDropChanceText = tdCells[1]!;
                rarityAndChanceCell = tdCells[2]!;
            } else {
                rawItemCell = tdCells[tdCells.length - 2]!;
                rarityAndChanceCell = tdCells[tdCells.length - 1]!;
            }

            const qtyMatch = rawItemCell.match(/^([\d,]+)\s*[xX]?\s+(.+)$/);
            let quantity = 1;
            let itemName = rawItemCell;
            if (qtyMatch) {
                const parsedQty = Number(qtyMatch[1]!.replace(/,/g, ""));
                if (Number.isSafeInteger(parsedQty) && parsedQty > 0 && qtyMatch[2]!.trim()) {
                    quantity = parsedQty;
                    itemName = qtyMatch[2]!.trim();
                }
            }

            const chanceMatch = rarityAndChanceCell.match(/^(?:(.+?)\s*\(\s*(\d+(?:\.\d+)?)%\s*\)|(\d+(?:\.\d+)?)%)$/);
            const rarity = chanceMatch?.[1]?.trim() || null;
            const chanceStr = chanceMatch?.[2] ?? chanceMatch?.[3] ?? null;
            const parsedPercent = chanceStr !== null ? Number(chanceStr) : null;
            const chancePercent = parsedPercent !== null && Number.isFinite(parsedPercent) && parsedPercent >= 0 && parsedPercent <= 100
                ? parsedPercent
                : null;
            const chanceFraction = chancePercent !== null ? chancePercent / 100 : null;

            const rotationOrStage = [currentPool, currentStage].filter(Boolean).join(" / ") || null;
            const locator = [
                currentSection,
                effectiveSourceHeader,
                ...(rotationOrStage ? [rotationOrStage] : []),
                `row[${rowIndex}]`,
            ].join(" :: ");

            rows.push({
                section: currentSection,
                sectionAnchor: currentSectionAnchor,
                sourceHeader: effectiveSourceHeader,
                rotationOrStage,
                sourceDropChanceText: effectiveDropChanceText,
                rowIndex,
                rawItemCell,
                itemName,
                quantity,
                rarityAndChanceCell,
                rarity,
                chancePercent: chancePercent !== null && Number.isFinite(chancePercent) ? chancePercent : null,
                chanceFraction,
                locator,
            });
            sections[currentSection] = (sections[currentSection] ?? 0) + 1;
            rowIndex += 1;
        }
    }

    return {
        publishedDateHeader,
        publishedDateRawParagraph,
        sections,
        rows,
    };
}

/**
 * Clean MediaWiki markup to concise readable plain text while preserving numbers,
 * links, currencies, and reward names.
 */
export function stripWikitextMarkup(wikitext: string): string {
    let text = wikitext
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<\/?(?:onlyinclude|includeonly|noinclude|section\b[^>]*)>/gi, " ")
        .replace(/<ref\b[^>]*\/>/gi, " ")
        .replace(/<ref\b[^>]*>([\s\S]*?)<\/ref>/gi, " ($1) ");

    // Unwrap common inline Warframe Wiki / Fandom templates to readable labels
    for (let pass = 0; pass < 4; pass += 1) {
        const next = text.replace(/\{\{([^{}]+)\}\}/g, (_, inner: string) => {
            const parts = inner.split("|").map((s) => s.trim());
            const name = (parts[0] ?? "").toLowerCase();
            if (name === "acquisition") {
                const bodyParts = parts.slice(1).filter((p) => !/^[a-z0-9_ -]+\s*=/i.test(p));
                return bodyParts.join(" ");
            }
            if (name === "ver" || name === "update") {
                return `Update ${parts[1] ?? ""}`.trim();
            }
            if (name === "cc" || name === "credits") {
                return `${parts[1] ?? ""} Credits`.trim();
            }
            if (name === "pc" || name === "plat" || name === "platinum") {
                return `${parts[1] ?? ""} Platinum`.trim();
            }
            if (name === "standing") {
                return `${parts[1] ?? ""} Standing`.trim();
            }
            if (
                [
                    "wf",
                    "m",
                    "mod",
                    "weapon",
                    "resource",
                    "arcane",
                    "companion",
                    "faction",
                    "a",
                    "ability",
                    "d",
                    "relic",
                    "b",
                    "item",
                    "cosmetic",
                    "glyph",
                    "sigil",
                ].includes(name)
            ) {
                return parts[2] || parts[1] || "";
            }
            if (
                [
                    "top",
                    "warframe",
                    "warframepage",
                    "weaponinfobox",
                    "weaponinfoboxautomatic",
                    "resourceinfobox",
                    "modbox",
                    "arcanebox",
                    "infobox",
                    "missionsnav",
                    "resourcenav",
                    "warframenav",
                ].includes(name)
            ) {
                return " ";
            }
            return parts.slice(1).filter((p) => !/^[a-z0-9_ -]+\s*=/i.test(p)).join(" ") || parts[0] || " ";
        });
        if (next === text) break;
        text = next;
    }

    return decodeHtmlEntities(
        text
            .replace(/\[\[(?:File|Image|Category):[^\]]+\]\]/gi, " ")
            .replace(/\[\[[a-z]{2,3}(?:-[a-z]+)*:[^\]]+\]\]/gi, " ")
            .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
            .replace(/\[\[([^\]]+)\]\]/g, "$1")
            .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1")
            .replace(/'''?/g, "")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " "),
    ).trim();
}

const ACQUISITION_HEADING_ALLOW_RE =
    /\b(?:Acquisition|How to Obtain|Obtaining|Availability|Sources?|Drops?|Drop Tables?|Locations?|Where to Find|Rewards?|Bounties|Offerings?|Wares|Shop|Store|Vendor|Inventory|Exchange|Trades?|Standing|Ranks?|Tiers?|Crafting|Manufacturing|Blueprints?|Construction|Build|Research|Replication|Usage|Requirements?|Prerequisites?|Unlock(?:ing)?|Mechanics?|Stages?|Rotations?|Pools?|Relics?|Variants?|Contents|Bundles?|Market|Purchase|Promotions?|Events?|Quests?|Walkthrough|Steps?|Notes?|Patch History|Update History|History|Trivia|References)\b/i;

const NON_ACQUISITION_HEADING_SKIP_RE =
    /^(?:Quotes?|Gallery|Media|Soundtrack|Audio|See Also|Builds|Maximization|Bugs)$/i;

const ACQUISITION_BODY_SIGNAL_RE =
    /\{\{\s*(?:Acquisition|DropTable|Rewards|BuildAutomatic|Blueprint|Assassination|Relic|Bounty|Vendor|Baro|Syndicate|Transclude|Cost|Market|Research)\b|\{\|/i;

/**
 * Split raw MediaWiki wikitext into Lead + hierarchical heading sections and retain all
 * acquisition-, source-, mechanic-, crafting-, vendor-, note-, and patch-history-relevant sections.
 */
export function extractWikiSections(wikitext: string, pageTitle: string): WikiAcquisitionSection[] {
    const cleaned = wikitext.replace(/\r\n/g, "\n");
    const headingRe = /^(={2,5})\s*(.+?)\s*\1\s*$/gm;
    const rawSections: Array<{
        heading: string;
        level: number;
        bodyStart: number;
        headingStart: number;
    }> = [];

    for (const match of cleaned.matchAll(headingRe)) {
        const level = match[1]!.length;
        const rawHeading = stripWikitextMarkup(match[2]!) || match[2]!.trim();
        rawSections.push({
            heading: rawHeading,
            level,
            headingStart: match.index ?? 0,
            bodyStart: (match.index ?? 0) + match[0].length,
        });
    }

    const results: WikiAcquisitionSection[] = [];
    const leadEnd = rawSections.length > 0 ? rawSections[0]!.headingStart : cleaned.length;
    const leadWikitext = cleaned.slice(0, leadEnd).trim();
    if (leadWikitext.length > 0) {
        results.push({
            heading: "Lead",
            headingPath: "Lead",
            level: 0,
            anchor: "Lead",
            locator: `${pageTitle}#Lead`,
            wikitext: leadWikitext,
            plainText: stripWikitextMarkup(leadWikitext),
        });
    }

    const stack: Array<{ level: number; heading: string }> = [];
    for (let i = 0; i < rawSections.length; i += 1) {
        const cur = rawSections[i]!;
        const bodyEnd = i + 1 < rawSections.length ? rawSections[i + 1]!.headingStart : cleaned.length;
        const sectionBody = cleaned.slice(cur.bodyStart, bodyEnd).trim();

        while (stack.length > 0 && stack[stack.length - 1]!.level >= cur.level) {
            stack.pop();
        }
        stack.push({ level: cur.level, heading: cur.heading });
        const headingPath = stack.map((s) => s.heading).join(" > ");

        if (NON_ACQUISITION_HEADING_SKIP_RE.test(cur.heading)) {
            continue;
        }

        const matchesHeading = stack.some((s) => ACQUISITION_HEADING_ALLOW_RE.test(s.heading));
        const matchesBody = ACQUISITION_BODY_SIGNAL_RE.test(sectionBody);
        if (!matchesHeading && !matchesBody) {
            continue;
        }
        if (!sectionBody) continue;

        const anchor = cur.heading.trim().replace(/\s+/g, "_");
        results.push({
            heading: cur.heading,
            headingPath,
            level: cur.level,
            anchor,
            locator: `${pageTitle}#${anchor}`,
            wikitext: sectionBody,
            plainText: stripWikitextMarkup(sectionBody),
        });
    }

    return results;
}

function splitTopLevelPipes(inner: string): string[] {
    const parts: string[] = [];
    let start = 0;
    let braceDepth = 0;
    let bracketDepth = 0;

    for (let i = 0; i < inner.length; i += 1) {
        const ch = inner[i]!;
        const next = inner[i + 1];
        if (ch === "{" && next === "{") {
            braceDepth += 1;
            i += 1;
            continue;
        }
        if (ch === "}" && next === "}" && braceDepth > 0) {
            braceDepth -= 1;
            i += 1;
            continue;
        }
        if (ch === "[" && next === "[") {
            bracketDepth += 1;
            i += 1;
            continue;
        }
        if (ch === "]" && next === "]" && bracketDepth > 0) {
            bracketDepth -= 1;
            i += 1;
            continue;
        }
        if (ch === "|" && braceDepth === 0 && bracketDepth === 0) {
            parts.push(inner.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(inner.slice(start));
    return parts;
}

/**
 * Extract balanced `{{Template|...}}` invocations (both outer and nested) from wikitext.
 */
export function extractTemplateInvocations(wikitext: string): ParsedTemplateInvocation[] {
    const cleaned = wikitext.replace(/<!--[\s\S]*?-->/g, "");
    const invocations: ParsedTemplateInvocation[] = [];
    const openStack: number[] = [];

    for (let i = 0; i < cleaned.length - 1; i += 1) {
        const ch = cleaned[i]!;
        const next = cleaned[i + 1]!;
        if (ch === "{" && next === "{") {
            if (cleaned[i + 2] === "{") {
                i += 2;
                continue;
            }
            openStack.push(i);
            i += 1;
            continue;
        }
        if (ch === "}" && next === "}" && openStack.length > 0) {
            const start = openStack.pop()!;
            const raw = cleaned.slice(start, i + 2);
            const inner = cleaned.slice(start + 2, i).trim();
            i += 1;
            if (!inner || inner.startsWith("#")) continue;

            const parts = splitTopLevelPipes(inner);
            const rawName = (parts[0] ?? "").trim().replace(/^:/, "");
            if (!rawName || rawName.includes("\n")) continue;

            const positionalArgs: string[] = [];
            const namedArgs: Record<string, string> = {};
            for (const rawArg of parts.slice(1)) {
                const eqIdx = rawArg.indexOf("=");
                if (eqIdx > 0) {
                    const candidateKey = rawArg.slice(0, eqIdx).trim();
                    if (/^[A-Za-z0-9_ -]+$/.test(candidateKey)) {
                        namedArgs[candidateKey] = rawArg.slice(eqIdx + 1).trim();
                        continue;
                    }
                }
                positionalArgs.push(rawArg.trim());
            }

            invocations.push({
                name: rawName,
                positionalArgs,
                namedArgs,
                raw,
            });
        }
    }

    return invocations;
}

const LOCAL_WIKI_NAMESPACES: Readonly<Record<string, true>> = {
    "": true,
    talk: true,
    user: true,
    "user talk": true,
    "warframe wiki": true,
    project: true,
    file: true,
    image: true,
    mediawiki: true,
    template: true,
    help: true,
    category: true,
    module: true,
    special: true,
    media: true,
};

export function detectInterwikiOrExternalRedirect(
    wikitext: string,
    apiInterwikiTarget?: string | null,
): {
    isExternalOrInterwikiRedirect: boolean;
    target: string | null;
} {
    if (apiInterwikiTarget) {
        return { isExternalOrInterwikiRedirect: true, target: apiInterwikiTarget };
    }
    const trimmed = wikitext.trim();
    const redirectMatch = trimmed.match(/^#REDIRECT\s*\[\[\s*([^\]]+?)\s*\]\]/i);
    if (redirectMatch) {
        const target = redirectMatch[1]!.split("|")[0]!.trim();
        if (/^https?:\/\//i.test(target)) {
            return { isExternalOrInterwikiRedirect: true, target };
        }
        const colonIdx = target.indexOf(":");
        if (colonIdx > 0) {
            const prefix = target.slice(0, colonIdx).replace(/^:/, "").trim().toLowerCase();
            if (!LOCAL_WIKI_NAMESPACES[prefix]) {
                return { isExternalOrInterwikiRedirect: true, target };
            }
        }
    }
    const softRedirectMatch = trimmed.match(
        /\{\{\s*(?:SoftRedirect|Soft redirect|Interwiki redirect|ExternalRedirect|NewWikiRedirect)\s*\|\s*([^|}]+)/i,
    );
    if (softRedirectMatch) {
        return { isExternalOrInterwikiRedirect: true, target: softRedirectMatch[1]!.trim() };
    }
    if (trimmed.length < 400 && /wiki\.warframe\.com\/w\//i.test(trimmed) && /\bmoved\b|\bredirect/i.test(trimmed)) {
        const urlMatch = trimmed.match(/https?:\/\/wiki\.warframe\.com\/w\/[^\s\]|}]+/i);
        return { isExternalOrInterwikiRedirect: true, target: urlMatch ? urlMatch[0] : "https://wiki.warframe.com/" };
    }
    return { isExternalOrInterwikiRedirect: false, target: null };
}

export function detectTranscludedSubpages(wikitext: string, resolvedTitle: string): string[] {
    const subpages = new Set<string>();
    if (/\{\{\s*(?:WarframePage|ArchwingPage|NecramechPage|CompanionPage)\b/i.test(wikitext)) {
        subpages.add(`${resolvedTitle}/Main`);
    }
    for (const inv of extractTemplateInvocations(wikitext)) {
        const lower = inv.name.toLowerCase();
        if (lower === "transclude" || lower === "main") {
            const first = inv.positionalArgs[0]?.split("#")[0]?.trim();
            if (first && first.startsWith(`${resolvedTitle}/`)) {
                subpages.add(first);
            }
        } else if (inv.name.startsWith(`${resolvedTitle}/`)) {
            subpages.add(inv.name);
        }
    }
    return [...subpages].sort();
}

export function buildWikiPageObservation(params: {
    provider: WikiProviderId;
    requestedTitle: string;
    resolvedTitle: string;
    pageid: number | null;
    revid: number | null;
    revTimestamp: string | null;
    missing?: boolean;
    wikitext: string | null;
    retrievedAtUtc: string;
    redirects: WikiRedirectEdge[];
    apiInterwikiTarget?: string | null;
}): WikiPageObservation {
    const {
        provider,
        requestedTitle,
        resolvedTitle,
        pageid,
        revid,
        revTimestamp,
        missing,
        wikitext,
        retrievedAtUtc,
        redirects,
        apiInterwikiTarget,
    } = params;

    const rawText = wikitext ?? "";
    const hasContent = !missing && wikitext !== null;
    const sha256 = hasContent ? sha256Hex(rawText) : null;
    const interwikiCheck = detectInterwikiOrExternalRedirect(rawText, apiInterwikiTarget);
    const sections = hasContent ? extractWikiSections(rawText, resolvedTitle) : [];
    const invocations = hasContent ? extractTemplateInvocations(rawText) : [];
    const templates = [...new Set(invocations.map((t) => t.name))].sort();
    const transcludedSubpages = hasContent ? detectTranscludedSubpages(rawText, resolvedTitle) : [];

    const preferredSections = sections.filter((s) => /\b(?:Acquisition|Locations?|Rewards?|Offerings?|Crafting|Research)\b/i.test(s.heading));
    const excerptSource = (preferredSections.length > 0 ? preferredSections : sections)
        .map((s) => (s.heading === "Lead" ? s.plainText : `[${s.heading}] ${s.plainText}`))
        .filter((t) => t.length > 0)
        .join(" — ");
    const acquisitionExcerpt = excerptSource.slice(0, 1200);

    return {
        title: requestedTitle,
        resolvedTitle,
        pageid,
        revid,
        revTimestamp,
        ...(missing ? { missing: true } : {}),
        url: buildWikiArticleUrl(provider, resolvedTitle),
        permanentUrl: buildWikiPermanentUrl(provider, resolvedTitle, revid),
        retrievedAtUtc,
        sha256,
        contentLength: Buffer.byteLength(rawText, "utf8"),
        redirects,
        isExternalOrInterwikiRedirect: interwikiCheck.isExternalOrInterwikiRedirect,
        externalOrInterwikiTarget: interwikiCheck.target,
        transcludedSubpages,
        acquisitionExcerpt,
        fullAcquisitionSections: sections,
        templates,
    };
}

function splitWikiTableCells(line: string, separator: "||" | "!!"): string[] {
    const out: string[] = [];
    let start = 0;
    let braceDepth = 0;
    let bracketDepth = 0;

    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i]!;
        const next = line[i + 1];
        if (ch === "{" && next === "{") {
            braceDepth += 1;
            i += 1;
            continue;
        }
        if (ch === "}" && next === "}" && braceDepth > 0) {
            braceDepth -= 1;
            i += 1;
            continue;
        }
        if (ch === "[" && next === "[") {
            bracketDepth += 1;
            i += 1;
            continue;
        }
        if (ch === "]" && next === "]" && bracketDepth > 0) {
            bracketDepth -= 1;
            i += 1;
            continue;
        }
        if (braceDepth === 0 && bracketDepth === 0) {
            if (separator === "||" && ch === "|" && next === "|") {
                out.push(line.slice(start, i));
                start = i + 2;
                i += 1;
                continue;
            }
            if (separator === "!!" && ch === "!" && next === "!") {
                out.push(line.slice(start, i));
                start = i + 2;
                i += 1;
                continue;
            }
        }
    }
    out.push(line.slice(start));
    return out;
}

function stripCellLeadingAttributes(rawCell: string): string {
    const parts = splitTopLevelPipes(rawCell);
    if (parts.length <= 1) return rawCell.trim();
    const first = parts[0]!.trim();
    if (/^(?:scope|colspan|rowspan|style|class|align|valign|width|data-[a-z0-9_-]+)\s*=/i.test(first)) {
        return parts.slice(1).join("|").trim();
    }
    return rawCell.trim();
}

/**
 * Parse MediaWiki `{| ... |- ... |}` tables inside a section into structured rows with exact locators.
 */
export function parseWikitextTables(sectionWikitext: string, baseLocator: string): ParsedWikitextTable[] {
    const tables: ParsedWikitextTable[] = [];
    const lines = sectionWikitext.replace(/\r\n/g, "\n").split("\n");
    let i = 0;
    let tableIndex = 0;

    while (i < lines.length) {
        if (!lines[i]!.trimStart().startsWith("{|")) {
            i += 1;
            continue;
        }
        const tableLines: string[] = [];
        let depth = 0;
        while (i < lines.length) {
            const l = lines[i]!;
            if (l.trimStart().startsWith("{|")) depth += 1;
            tableLines.push(l);
            i += 1;
            if (l.trimStart().startsWith("|}")) {
                depth -= 1;
                if (depth <= 0) break;
            }
        }

        let caption: string | null = null;
        const headers: string[] = [];
        const rows: ParsedWikitextTable["rows"] = [];
        let currentRawCells: string[] = [];
        let currentIsHeaderRow = false;

        const flushRow = () => {
            if (currentRawCells.length === 0) return;
            const cleanedCells = currentRawCells.map((c) => stripWikitextMarkup(stripCellLeadingAttributes(c)));
            if (currentIsHeaderRow && rows.length === 0 && headers.length === 0) {
                headers.push(...cleanedCells.filter((c) => c.length > 0));
            } else if (cleanedCells.some((c) => c.length > 0)) {
                const rowIndex = rows.length;
                const rowKey = cleanedCells[0] || `row-${rowIndex}`;
                const safeKey = rowKey.replace(/[^A-Za-z0-9 _.-]+/g, "").trim().slice(0, 48);
                rows.push({
                    rowIndex,
                    rowKey,
                    locator: `${baseLocator}:table[${tableIndex}].row[${rowIndex}](${safeKey})`,
                    cells: cleanedCells,
                    rawCells: [...currentRawCells],
                });
            }
            currentRawCells = [];
            currentIsHeaderRow = false;
        };

        for (const rawLine of tableLines.slice(1)) {
            const trimmed = rawLine.trim();
            if (!trimmed || trimmed.startsWith("|}")) continue;
            if (trimmed.startsWith("|+")) {
                caption = stripWikitextMarkup(stripCellLeadingAttributes(trimmed.slice(2)));
                continue;
            }
            if (trimmed.startsWith("|-")) {
                flushRow();
                continue;
            }
            if (trimmed.startsWith("!")) {
                if (currentRawCells.length === 0) currentIsHeaderRow = true;
                const pieces = splitWikiTableCells(trimmed.slice(1), "!!");
                currentRawCells.push(...pieces);
                continue;
            }
            if (trimmed.startsWith("|")) {
                const pieces = splitWikiTableCells(trimmed.slice(1), "||");
                currentRawCells.push(...pieces);
                continue;
            }
            if (currentRawCells.length > 0) {
                currentRawCells[currentRawCells.length - 1] += `\n${trimmed}`;
            }
        }
        flushRow();

        tables.push({
            tableIndex,
            locator: `${baseLocator}:table[${tableIndex}]`,
            caption,
            headers,
            rows,
        });
        tableIndex += 1;
    }

    return tables;
}

/**
 * Extract structured acquisition facts (templates, tables, vendor/market/research/relic/event
 * claims, and bulleted prose) with exact section/row locators from a WikiPageObservation.
 */
export function extractWikitextAcquisitionFacts(
    obs: WikiPageObservation,
    provider: WikiProviderId,
): ExtractedWikiAcquisitionFact[] {
    const facts: ExtractedWikiAcquisitionFact[] = [];

    for (const section of obs.fullAcquisitionSections) {
        for (const inv of extractTemplateInvocations(section.wikitext)) {
            const lower = inv.name.toLowerCase();
            if (lower === "acquisition") {
                const summary = stripWikitextMarkup(inv.positionalArgs.join(" "));
                if (summary) {
                    facts.push({
                        provider,
                        kind: "acquisition_template",
                        pageTitle: obs.resolvedTitle,
                        revid: obs.revid,
                        permanentUrl: obs.permanentUrl,
                        sha256: obs.sha256,
                        locator: `${section.locator}:template[Acquisition]`,
                        templateName: inv.name,
                        summary,
                        rawSnippet: inv.raw.slice(0, 1000),
                        fields: { ...inv.namedArgs },
                    });
                }
            } else if (["droptable", "rewards", "assassination", "bounty", "missiondroptable"].includes(lower)) {
                facts.push({
                    provider,
                    kind: "drop_table_template",
                    pageTitle: obs.resolvedTitle,
                    revid: obs.revid,
                    permanentUrl: obs.permanentUrl,
                    sha256: obs.sha256,
                    locator: `${section.locator}:template[${inv.name}]`,
                    templateName: inv.name,
                    summary: `${inv.name}(${inv.positionalArgs.join(", ")})`,
                    rawSnippet: inv.raw.slice(0, 600),
                    fields: {
                        target: inv.positionalArgs[0] ?? null,
                        ...inv.namedArgs,
                    },
                });
            } else if (["buildautomatic", "blueprint", "manufacturing"].includes(lower)) {
                facts.push({
                    provider,
                    kind: "blueprint_recipe",
                    pageTitle: obs.resolvedTitle,
                    revid: obs.revid,
                    permanentUrl: obs.permanentUrl,
                    sha256: obs.sha256,
                    locator: `${section.locator}:template[${inv.name}]`,
                    templateName: inv.name,
                    summary: `${inv.name} ${JSON.stringify({ ...inv.namedArgs, args: inv.positionalArgs })}`,
                    rawSnippet: inv.raw.slice(0, 600),
                    fields: {
                        firstArg: inv.positionalArgs[0] ?? null,
                        ...inv.namedArgs,
                    },
                });
            } else if (lower === "relic") {
                facts.push({
                    provider,
                    kind: "relic_drop",
                    pageTitle: obs.resolvedTitle,
                    revid: obs.revid,
                    permanentUrl: obs.permanentUrl,
                    sha256: obs.sha256,
                    locator: `${section.locator}:template[Relic]`,
                    templateName: inv.name,
                    summary: `Relic: ${inv.positionalArgs.join(" ")}`.trim(),
                    rawSnippet: inv.raw,
                    fields: {
                        tier: inv.positionalArgs[0] ?? null,
                        code: inv.positionalArgs[1] ?? null,
                    },
                });
            }
        }

        const tables = parseWikitextTables(section.wikitext, section.locator);
        for (const tbl of tables) {
            for (const row of tbl.rows) {
                const headerPairs: Record<string, string | number | boolean | null> = {};
                for (let c = 0; c < row.cells.length; c += 1) {
                    const colName = tbl.headers[c] || `col_${c}`;
                    headerPairs[colName] = row.cells[c] ?? null;
                }
                facts.push({
                    provider,
                    kind: "table_row",
                    pageTitle: obs.resolvedTitle,
                    revid: obs.revid,
                    permanentUrl: obs.permanentUrl,
                    sha256: obs.sha256,
                    locator: row.locator,
                    summary: row.cells.join(" | "),
                    rawSnippet: row.rawCells.join(" || ").slice(0, 600),
                    fields: headerPairs,
                });
            }
        }

        if (/\b(?:Acquisition|How to Obtain|Obtaining|Availability|Sources?|Usage|Notes?)\b/i.test(section.heading)) {
            const lines = section.wikitext.split("\n");
            let itemIdx = 0;
            for (const rawLine of lines) {
                const trimmed = rawLine.trim();
                if (!trimmed || trimmed.startsWith("{|") || trimmed.startsWith("|") || trimmed.startsWith("!")) {
                    continue;
                }
                const plain = stripWikitextMarkup(trimmed.replace(/^[*#:;]+\s*/, ""));
                if (plain.length < 12) continue;

                let kind: WikiFactKind = "acquisition_prose";
                if (/\b(?:Market|Platinum|Bundle|Starter Pack)\b/i.test(plain)) {
                    kind = "market_offer";
                } else if (/\b(?:Tenno Lab|Bio Lab|Chem Lab|Energy Lab|Orokin Lab|Bash Lab|Dagath's Hollow|Clan Research|Dojo)\b/i.test(plain)) {
                    kind = "clan_research";
                } else if (/\b(?:Otak|Acrithis|Baro Ki'Teer|Varzia|Loid|Cavalero|Yonta|Hombask|Quinn|Bird 3|Father|Mother|Son|Daughter|Grandmother|Little Duck|Eudico|Rude Zuud|Legs|Smokefinger|The Business|Hok|Hai-Luk|Suumbaat|Teasonai|Nakak|Onkko|Teshin|Simaris|Ergo Glast|Palladino|Nightcap|Amir|Eleanor|Aoi|Arthur|Leticia|Quincy|Flare|Kaya|Minerva|Velimir|Syndicate|Standing|Offerings)\b/i.test(plain)) {
                    kind = "vendor_offering";
                } else if (/\b(?:Operation:|no longer available|retired|removed|Prime Vault|vaulted|Twitch Drop|TennoCon)\b/i.test(plain)) {
                    kind = "event_or_historical";
                }

                facts.push({
                    provider,
                    kind,
                    pageTitle: obs.resolvedTitle,
                    revid: obs.revid,
                    permanentUrl: obs.permanentUrl,
                    sha256: obs.sha256,
                    locator: `${section.locator}:line[${itemIdx}]`,
                    summary: plain,
                    rawSnippet: trimmed.slice(0, 600),
                    fields: {
                        sectionHeading: section.heading,
                    },
                });
                itemIdx += 1;
            }
        }
    }

    return facts;
}

// ============================================================================
// Lua Data Module Tokenizer & Parser (supports comments, long strings, locals)
// ============================================================================

type LuaToken =
    | { type: "punct"; value: "{" | "}" | "[" | "]" | "(" | ")" | "," | ";" | "=" | "." | ".." | "+" | "-" | "*" | "/" }
    | { type: "ident"; value: string }
    | { type: "string"; value: string }
    | { type: "number"; value: number }
    | { type: "boolean"; value: boolean }
    | { type: "nil" };

function matchLuaLongBracketOpen(src: string, pos: number): { eqCount: number; bodyStart: number } | null {
    if (src[pos] !== "[") return null;
    let cur = pos + 1;
    let eqCount = 0;
    while (cur < src.length && src[cur] === "=") {
        eqCount += 1;
        cur += 1;
    }
    if (src[cur] !== "[") return null;
    return { eqCount, bodyStart: cur + 1 };
}

function readLuaLongBracketBody(src: string, bodyStart: number, eqCount: number): { content: string; nextPos: number } {
    const closeFence = `]${"=".repeat(eqCount)}]`;
    const closeIdx = src.indexOf(closeFence, bodyStart);
    if (closeIdx === -1) {
        return { content: src.slice(bodyStart), nextPos: src.length };
    }
    let content = src.slice(bodyStart, closeIdx);
    if (content.startsWith("\r\n")) content = content.slice(2);
    else if (content.startsWith("\n")) content = content.slice(1);
    return { content, nextPos: closeIdx + closeFence.length };
}

function tokenizeLua(src: string): LuaToken[] {
    const tokens: LuaToken[] = [];
    let i = 0;

    while (i < src.length) {
        const ch = src[i]!;
        const next = src[i + 1];

        if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\uFEFF") {
            i += 1;
            continue;
        }

        // Line or block comment
        if (ch === "-" && next === "-") {
            const lb = matchLuaLongBracketOpen(src, i + 2);
            if (lb) {
                i = readLuaLongBracketBody(src, lb.bodyStart, lb.eqCount).nextPos;
                continue;
            }
            i += 2;
            while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i += 1;
            continue;
        }

        // Long bracket string `[=*[ ... ]=*]`
        if (ch === "[") {
            const lb = matchLuaLongBracketOpen(src, i);
            if (lb) {
                const res = readLuaLongBracketBody(src, lb.bodyStart, lb.eqCount);
                tokens.push({ type: "string", value: res.content });
                i = res.nextPos;
                continue;
            }
        }

        // Quoted string
        if (ch === '"' || ch === "'") {
            const quote = ch;
            i += 1;
            let out = "";
            while (i < src.length) {
                const c = src[i++]!;
                if (c === quote) break;
                if (c === "\\") {
                    const esc = src[i++] ?? "";
                    switch (esc) {
                        case "n":
                            out += "\n";
                            break;
                        case "r":
                            out += "\r";
                            break;
                        case "t":
                            out += "\t";
                            break;
                        case "\\":
                            out += "\\";
                            break;
                        case '"':
                            out += '"';
                            break;
                        case "'":
                            out += "'";
                            break;
                        case "\n":
                            out += "\n";
                            break;
                        default:
                            out += esc;
                            break;
                    }
                    continue;
                }
                out += c;
            }
            tokens.push({ type: "string", value: out });
            continue;
        }

        // Numbers (including `.5`, `0xff`, `1e-4`)
        if ((ch >= "0" && ch <= "9") || (ch === "." && next !== undefined && next >= "0" && next <= "9")) {
            const start = i;
            if (ch === "0" && (next === "x" || next === "X")) {
                i += 2;
                while (i < src.length && /[0-9a-fA-F]/.test(src[i]!)) i += 1;
            } else {
                while (i < src.length && src[i]! >= "0" && src[i]! <= "9") i += 1;
                if (src[i] === "." && src[i + 1] !== ".") {
                    i += 1;
                    while (i < src.length && src[i]! >= "0" && src[i]! <= "9") i += 1;
                }
                if (src[i] === "e" || src[i] === "E") {
                    i += 1;
                    if (src[i] === "+" || src[i] === "-") i += 1;
                    while (i < src.length && src[i]! >= "0" && src[i]! <= "9") i += 1;
                }
            }
            const num = Number(src.slice(start, i));
            tokens.push({ type: "number", value: Number.isFinite(num) ? num : 0 });
            continue;
        }

        if (ch === "." && next === ".") {
            tokens.push({ type: "punct", value: ".." });
            i += 2;
            continue;
        }

        if (
            ch === "{" ||
            ch === "}" ||
            ch === "[" ||
            ch === "]" ||
            ch === "(" ||
            ch === ")" ||
            ch === "," ||
            ch === ";" ||
            ch === "=" ||
            ch === "." ||
            ch === "+" ||
            ch === "-" ||
            ch === "*" ||
            ch === "/"
        ) {
            tokens.push({ type: "punct", value: ch });
            i += 1;
            continue;
        }

        if (/[A-Za-z_]/.test(ch)) {
            const start = i;
            i += 1;
            while (i < src.length && /[A-Za-z0-9_]/.test(src[i]!)) i += 1;
            const ident = src.slice(start, i);
            if (ident === "true") tokens.push({ type: "boolean", value: true });
            else if (ident === "false") tokens.push({ type: "boolean", value: false });
            else if (ident === "nil") tokens.push({ type: "nil" });
            else tokens.push({ type: "ident", value: ident });
            continue;
        }

        // Skip unrecognized operator tokens inside helper functions gracefully
        i += 1;
    }

    return tokens;
}

function isRecordObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

/**
 * Parse a MediaWiki Scribunto `Module:<Name>/data` Lua module into plain JSON-compatible JS structures.
 */
export function parseLuaModuleData(luaSource: string): unknown {
    const tokens = tokenizeLua(luaSource);
    let pos = 0;
    const env = new Map<string, unknown>([
        ["math", { huge: Infinity }],
    ]);

    const peek = (offset = 0): LuaToken | undefined => tokens[pos + offset];
    const next = (): LuaToken | undefined => tokens[pos++];
    const isPunct = (val: string, offset = 0): boolean => {
        const t = tokens[pos + offset];
        return t?.type === "punct" && t.value === val;
    };
    const isIdent = (val: string, offset = 0): boolean => {
        const t = tokens[pos + offset];
        return t?.type === "ident" && t.value === val;
    };

    const skipLuaEndBlock = (): void => {
        let depth = 1;
        while (pos < tokens.length && depth > 0) {
            const t = next();
            if (!t) break;
            if (t.type === "ident" && (t.value === "function" || t.value === "if" || t.value === "do")) {
                depth += 1;
            } else if (t.type === "ident" && t.value === "end") {
                depth -= 1;
            }
        }
    };

    const parsePrimary = (): unknown => {
        const tok = peek();
        if (!tok) return null;

        if (tok.type === "punct" && (tok.value === "-" || tok.value === "+")) {
            next();
            const val = parsePrimary();
            if (typeof val === "number") return tok.value === "-" ? -val : val;
            return null;
        }

        if (tok.type === "ident" && tok.value === "not") {
            next();
            return !parsePrimary();
        }

        if (tok.type === "ident" && tok.value === "function") {
            next();
            skipLuaEndBlock();
            return null;
        }

        if (tok.type === "string" || tok.type === "number" || tok.type === "boolean") {
            next();
            return tok.value;
        }

        if (tok.type === "nil") {
            next();
            return null;
        }

        if (tok.type === "punct" && tok.value === "(") {
            next();
            const inner = parseExpr();
            if (isPunct(")")) next();
            while (isPunct("(")) {
                next();
                let callDepth = 1;
                while (pos < tokens.length && callDepth > 0) {
                    const sub = next();
                    if (sub?.type === "punct" && sub.value === "(") callDepth += 1;
                    else if (sub?.type === "punct" && sub.value === ")") callDepth -= 1;
                }
            }
            return inner;
        }

        if (tok.type === "punct" && tok.value === "{") {
            return parseTable();
        }

        if (tok.type === "ident") {
            next();
            let cur: unknown = env.has(tok.value) ? env.get(tok.value) : null;
            while (pos < tokens.length) {
                const p = peek();
                if (p?.type === "punct" && p.value === ".") {
                    next();
                    const prop = next();
                    if (prop?.type === "ident" && isRecordObject(cur)) {
                        cur = cur[prop.value] ?? null;
                    } else {
                        cur = null;
                    }
                    continue;
                }
                if (p?.type === "punct" && p.value === "[") {
                    next();
                    const key = parseExpr();
                    if (isPunct("]")) next();
                    if (isRecordObject(cur) && (typeof key === "string" || typeof key === "number")) {
                        cur = cur[String(key)] ?? null;
                    } else {
                        cur = null;
                    }
                    continue;
                }
                // Function call `require(...)` or `foo {...}` or `foo("bar")`
                if (p?.type === "punct" && p.value === "(") {
                    next();
                    let parenDepth = 1;
                    while (pos < tokens.length && parenDepth > 0) {
                        const sub = next();
                        if (sub?.type === "punct" && sub.value === "(") parenDepth += 1;
                        else if (sub?.type === "punct" && sub.value === ")") parenDepth -= 1;
                    }
                    cur = null;
                    continue;
                }
                if (p?.type === "string" || (p?.type === "punct" && p.value === "{")) {
                    if (p.type === "string") next();
                    else parseTable();
                    cur = null;
                    continue;
                }
                break;
            }
            return cur;
        }

        next();
        return null;
    };

    const parseExpr = (): unknown => {
        let left = parsePrimary();
        while (pos < tokens.length) {
            const op = peek();
            if (!op || op.type !== "punct") break;
            if (op.value === "..") {
                next();
                const right = parsePrimary();
                left = `${left ?? ""}${right ?? ""}`;
                continue;
            }
            if (op.value === "+" || op.value === "-" || op.value === "*" || op.value === "/") {
                next();
                const right = parsePrimary();
                if (typeof left === "number" && typeof right === "number") {
                    if (op.value === "+") left = left + right;
                    else if (op.value === "-") left = left - right;
                    else if (op.value === "*") left = left * right;
                    else left = right !== 0 ? left / right : 0;
                }
                continue;
            }
            break;
        }
        return left;
    };

    const parseTable = (): unknown => {
        next(); // consume `{`
        const positional: unknown[] = [];
        const keyed: Record<string, unknown> = {};
        let hasKeyed = false;

        while (pos < tokens.length) {
            const p = peek();
            if (!p) break;
            if (p.type === "punct" && p.value === "}") {
                next();
                break;
            }
            if (p.type === "punct" && (p.value === "," || p.value === ";")) {
                next();
                continue;
            }

            if (p.type === "punct" && p.value === "[") {
                next();
                const keyExpr = parseExpr();
                if (isPunct("]")) next();
                if (isPunct("=")) next();
                const val = parseExpr();
                hasKeyed = true;
                keyed[String(keyExpr)] = val;
            } else if (p.type === "ident" && isPunct("=", 1)) {
                next();
                next(); // `=`
                const val = parseExpr();
                hasKeyed = true;
                keyed[p.value] = val;
            } else {
                positional.push(parseExpr());
            }

            const sep = peek();
            if (sep?.type === "punct" && (sep.value === "," || sep.value === ";")) {
                next();
            }
        }

        if (!hasKeyed) {
            return positional;
        }
        if (positional.length === 0) {
            return keyed;
        }
        const merged: Record<string, unknown> = {};
        for (let idx = 0; idx < positional.length; idx += 1) {
            merged[String(idx + 1)] = positional[idx];
        }
        Object.assign(merged, keyed);
        return merged;
    };

    while (pos < tokens.length) {
        const tok = peek();
        if (!tok) break;

        if (tok.type === "ident" && tok.value === "return") {
            next();
            return parseExpr();
        }

        if (tok.type === "ident" && (tok.value === "function" || tok.value === "if" || tok.value === "do")) {
            next();
            skipLuaEndBlock();
            continue;
        }

        if (tok.type === "ident" && tok.value === "local") {
            next();
            if (isIdent("function")) {
                next();
                if (peek()?.type === "ident") next();
                skipLuaEndBlock();
                continue;
            }
            const names: string[] = [];
            for (;;) {
                const identTok = peek();
                if (!identTok || identTok.type !== "ident") break;
                next();
                names.push(identTok.value);
                if (isPunct(",")) next();
                else break;
            }
            if (isPunct("=")) {
                next();
                for (let k = 0; k < names.length; k += 1) {
                    const val = parseExpr();
                    env.set(names[k]!, val);
                    if (isPunct(",")) next();
                }
            }
            if (isPunct(";")) next();
            continue;
        }

        // Assignment like `RelicData = ...`, `AcqData.Foo = ...`, or `Data["Bar"] = ...`
        if (tok.type === "ident" && env.has(tok.value)) {
            const rootName = tok.value;
            next();
            const pathKeys: string[] = [];
            while (isPunct(".") || isPunct("[")) {
                const punct = next()!;
                if (punct.type === "punct" && punct.value === ".") {
                    const prop = next();
                    if (prop?.type === "ident") pathKeys.push(prop.value);
                } else {
                    const k = parseExpr();
                    if (isPunct("]")) next();
                    pathKeys.push(String(k));
                }
            }
            if (isPunct("=")) {
                next();
                const val = parseExpr();
                if (pathKeys.length === 0) {
                    env.set(rootName, val);
                } else {
                    let target = env.get(rootName);
                    for (let pIdx = 0; pIdx < pathKeys.length - 1; pIdx += 1) {
                        if (isRecordObject(target)) {
                            target = target[pathKeys[pIdx]!];
                        }
                    }
                    if (isRecordObject(target)) {
                        target[pathKeys[pathKeys.length - 1]!] = val;
                    }
                }
                continue;
            }
        }

        next();
    }

    return null;
}

// ============================================================================
// Typed Corpus Reader & Query Engine
// ============================================================================

function readJsonFile<T>(filePath: string): T {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function readGzipJsonFile<T>(filePath: string): T {
    const raw = zlib.gunzipSync(fs.readFileSync(filePath));
    return JSON.parse(raw.toString("utf8")) as T;
}

export class OnlineAcquisitionCorpus {
    readonly outDir: string;
    private manifestCache: CorpusManifestV1 | null = null;
    private deManifestCache: DeOfficialCorpusManifest | null | undefined = undefined;
    private deDropRowsCache: DeOfficialDropRowObservation[] | null = null;
    private deRowsByNormalizedItem: Map<string, DeOfficialDropRowObservation[]> | null = null;
    private dePatchNotesCache: DeOfficialPatchNoteObservation[] | null = null;
    private wikiManifestCache = new Map<WikiProviderId, WikiProviderManifest | null>();
    private wikiUniverseCache = new Map<WikiProviderId, WikiTitleUniverse | null>();
    private wikiUniverseLowerSetCache = new Map<WikiProviderId, Set<string>>();
    private wikiPageIndexCache = new Map<WikiProviderId, WikiPageIndexV1 | null>();
    private wikiShardCache = new Map<string, WikiPageObservation[]>();
    private wikiLuaModulesCache = new Map<WikiProviderId, Map<string, WikiLuaModuleObservation>>();
    private parsedLuaModuleCache = new Map<string, unknown>();

    constructor(outDir = DEFAULT_CORPUS_OUT_DIR) {
        this.outDir = path.resolve(outDir);
    }

    getManifest(): CorpusManifestV1 {
        if (!this.manifestCache) {
            const p = path.join(this.outDir, "corpus-manifest.v1.json");
            if (!fs.existsSync(p)) {
                throw new Error(`Missing online acquisition corpus manifest at ${p}`);
            }
            this.manifestCache = readJsonFile<CorpusManifestV1>(p);
        }
        return this.manifestCache;
    }

    getDeManifest(): DeOfficialCorpusManifest | null {
        if (this.deManifestCache === undefined) {
            const p = path.join(this.outDir, "de_official/manifest.v1.json");
            this.deManifestCache = fs.existsSync(p) ? readJsonFile<DeOfficialCorpusManifest>(p) : null;
        }
        return this.deManifestCache;
    }

    getDeDropRows(): DeOfficialDropRowObservation[] {
        if (!this.deDropRowsCache) {
            const rawPath = path.join(this.outDir, "de_official/droptables.raw.html.gz");
            if (fs.existsSync(rawPath)) {
                const html = zlib.gunzipSync(fs.readFileSync(rawPath)).toString("utf8");
                const expectedSha = this.getDeManifest()?.dropTables?.sha256;
                if (expectedSha && sha256Hex(html) !== expectedSha) {
                    throw new Error(`DE drop table HTML SHA-256 mismatch at ${rawPath}.`);
                }
                this.deDropRowsCache = parseDeDropTablesHtml(html).rows;
                return this.deDropRowsCache;
            }
            const p = path.join(this.outDir, "de_official/droptables.parsed.v1.json.gz");
            if (!fs.existsSync(p)) return [];
            const doc = readGzipJsonFile<{ rows: DeOfficialDropRowObservation[] }>(p);
            this.deDropRowsCache = doc.rows;
        }
        return this.deDropRowsCache;
    }

    findDeDropRowsByItem(itemName: string): DeOfficialDropRowObservation[] {
        if (!this.deRowsByNormalizedItem) {
            this.deRowsByNormalizedItem = new Map();
            for (const row of this.getDeDropRows()) {
                for (const key of new Set([
                    normalizeWikiLookupKey(row.itemName),
                    normalizeWikiLookupKey(row.rawItemCell),
                ])) {
                    const bucket = this.deRowsByNormalizedItem.get(key) ?? [];
                    bucket.push(row);
                    this.deRowsByNormalizedItem.set(key, bucket);
                }
            }
        }
        return this.deRowsByNormalizedItem.get(normalizeWikiLookupKey(itemName)) ?? [];
    }

    findDeDropRowsBySource(sourceSubstring: string): DeOfficialDropRowObservation[] {
        const needle = normalizeWikiLookupKey(sourceSubstring);
        return this.getDeDropRows().filter((r) => normalizeWikiLookupKey(r.sourceHeader).includes(needle));
    }

    getDePatchNotes(): DeOfficialPatchNoteObservation[] {
        if (!this.dePatchNotesCache) {
            const p = path.join(this.outDir, "de_official/patch-notes.v1.json.gz");
            if (!fs.existsSync(p)) return [];
            const doc = readGzipJsonFile<{ patchNotes: DeOfficialPatchNoteObservation[] }>(p);
            this.dePatchNotesCache = doc.patchNotes;
        }
        return this.dePatchNotesCache;
    }

    getWikiManifest(provider: WikiProviderId): WikiProviderManifest | null {
        if (!this.wikiManifestCache.has(provider)) {
            const p = path.join(this.outDir, provider, "manifest.v1.json");
            this.wikiManifestCache.set(provider, fs.existsSync(p) ? readJsonFile<WikiProviderManifest>(p) : null);
        }
        return this.wikiManifestCache.get(provider) ?? null;
    }

    getWikiTitleUniverse(provider: WikiProviderId): WikiTitleUniverse | null {
        if (!this.wikiUniverseCache.has(provider)) {
            const p = path.join(this.outDir, provider, "title-universe.v1.json.gz");
            this.wikiUniverseCache.set(provider, fs.existsSync(p) ? readGzipJsonFile<WikiTitleUniverse>(p) : null);
        }
        return this.wikiUniverseCache.get(provider) ?? null;
    }

    hasTitleInUniverse(provider: WikiProviderId, title: string): boolean {
        let lowerSet = this.wikiUniverseLowerSetCache.get(provider);
        if (!lowerSet) {
            const u = this.getWikiTitleUniverse(provider);
            if (!u) return false;
            lowerSet = new Set(u.ns0Titles.map((t) => normalizeWikiLookupKey(t)));
            this.wikiUniverseLowerSetCache.set(provider, lowerSet);
        }
        return lowerSet.has(normalizeWikiLookupKey(title));
    }

    private getWikiPageIndex(provider: WikiProviderId): WikiPageIndexV1 | null {
        if (!this.wikiPageIndexCache.has(provider)) {
            const p = path.join(this.outDir, provider, "page-index.v1.json.gz");
            this.wikiPageIndexCache.set(provider, fs.existsSync(p) ? readGzipJsonFile<WikiPageIndexV1>(p) : null);
        }
        return this.wikiPageIndexCache.get(provider) ?? null;
    }

    private getWikiShard(provider: WikiProviderId, shardFile: string): WikiPageObservation[] {
        const cacheKey = `${provider}/${shardFile}`;
        let shard = this.wikiShardCache.get(cacheKey);
        if (!shard) {
            const p = path.join(this.outDir, provider, "pages", shardFile);
            const doc = readGzipJsonFile<{ pages: WikiPageObservation[] }>(p);
            shard = doc.pages;
            this.wikiShardCache.set(cacheKey, shard);
        }
        return shard;
    }

    getPageObservation(provider: WikiProviderId, title: string): WikiPageObservation | null {
        const index = this.getWikiPageIndex(provider);
        if (!index) return null;

        const normKey = normalizeWikiLookupKey(title);
        const redirectHit = index.redirectsToResolved[normKey];
        const resolvedTitle =
            (index.byResolvedTitle[title] ? title : undefined) ??
            redirectHit?.resolvedTitle ??
            index.byNormalizedTitle[normKey];

        if (!resolvedTitle) return null;
        const ptr = index.byResolvedTitle[resolvedTitle];
        if (!ptr) return null;

        const shard = this.getWikiShard(provider, ptr.shardFile);
        const stored = shard[ptr.indexInShard];
        if (!stored) return null;

        if (redirectHit) {
            return {
                ...stored,
                title,
                redirects: redirectHit.redirects,
            };
        }
        if (stored.title !== title && normalizeWikiLookupKey(stored.resolvedTitle) === normKey) {
            return {
                ...stored,
                title,
            };
        }
        return stored;
    }

    getPageWithSubpages(
        provider: WikiProviderId,
        title: string,
    ): { primary: WikiPageObservation; subpages: WikiPageObservation[] } | null {
        const primary = this.getPageObservation(provider, title);
        if (!primary) return null;
        const candidateSubpages = new Set<string>([
            ...primary.transcludedSubpages,
            `${primary.resolvedTitle}/Main`,
            `${primary.resolvedTitle}/Prime`,
            `${primary.resolvedTitle}/Rewards`,
            `${primary.resolvedTitle}/Equip`,
        ]);
        const subpages: WikiPageObservation[] = [];
        for (const subTitle of candidateSubpages) {
            const subObs = this.getPageObservation(provider, subTitle);
            if (subObs && !subObs.missing && subObs.resolvedTitle !== primary.resolvedTitle) {
                subpages.push(subObs);
            }
        }
        return { primary, subpages };
    }

    getLuaModule(provider: WikiProviderId, moduleTitle: string): WikiLuaModuleObservation | null {
        let map = this.wikiLuaModulesCache.get(provider);
        if (!map) {
            map = new Map();
            const p = path.join(this.outDir, provider, "lua-modules.v1.json.gz");
            if (fs.existsSync(p)) {
                const doc = readGzipJsonFile<{ modules: WikiLuaModuleObservation[] }>(p);
                for (const m of doc.modules) {
                    map.set(normalizeWikiLookupKey(m.title), m);
                    map.set(normalizeWikiLookupKey(m.resolvedTitle), m);
                }
            }
            this.wikiLuaModulesCache.set(provider, map);
        }
        const normalized = normalizeWikiLookupKey(
            moduleTitle.startsWith("Module:") || moduleTitle.toLowerCase().startsWith("module:")
                ? moduleTitle
                : `Module:${moduleTitle}`,
        );
        return map.get(normalized) ?? null;
    }

    getParsedLuaModule<T = unknown>(provider: WikiProviderId, moduleTitle: string): T | null {
        const obs = this.getLuaModule(provider, moduleTitle);
        if (!obs) return null;
        const cacheKey = `${provider}:${obs.resolvedTitle}:${obs.sha256}`;
        if (!this.parsedLuaModuleCache.has(cacheKey)) {
            let parsed = parseLuaModuleData(obs.content);
            // Automatically hydrate horizontal partition routers (e.g. Module:Weapons/data/*, Module:Enemies/data/*)
            if (isRecordObject(parsed) && Object.keys(parsed).length === 0) {
                const map = this.wikiLuaModulesCache.get(provider);
                const prefix = `${normalizeWikiLookupKey(obs.resolvedTitle)}/`;
                if (map) {
                    const mergedPartitions: Record<string, unknown> = {};
                    const seenSubmodules = new Set<string>();
                    for (const [k, subObs] of map.entries()) {
                        if (!k.startsWith(prefix) || seenSubmodules.has(subObs.resolvedTitle)) continue;
                        seenSubmodules.add(subObs.resolvedTitle);
                        const partitionName = subObs.resolvedTitle.slice(obs.resolvedTitle.length + 1);
                        if (!partitionName || partitionName.includes("/")) continue;
                        const subParsed = parseLuaModuleData(subObs.content);
                        if (isRecordObject(subParsed)) {
                            mergedPartitions[partitionName] = subParsed;
                            for (const [entryKey, entryVal] of Object.entries(subParsed)) {
                                if (!(entryKey in mergedPartitions)) {
                                    mergedPartitions[entryKey] = entryVal;
                                }
                            }
                        }
                    }
                    if (Object.keys(mergedPartitions).length > 0) {
                        parsed = mergedPartitions;
                    }
                }
            }
            this.parsedLuaModuleCache.set(cacheKey, parsed);
        }
        return (this.parsedLuaModuleCache.get(cacheKey) as T) ?? null;
    }

    extractPageAcquisitionFacts(provider: WikiProviderId, title: string): ExtractedWikiAcquisitionFact[] {
        const bundle = this.getPageWithSubpages(provider, title);
        if (!bundle) return [];
        const allFacts = [...extractWikitextAcquisitionFacts(bundle.primary, provider)];
        for (const sub of bundle.subpages) {
            allFacts.push(...extractWikitextAcquisitionFacts(sub, provider));
        }
        return allFacts;
    }
}

export function loadOnlineAcquisitionCorpus(outDir = DEFAULT_CORPUS_OUT_DIR): OnlineAcquisitionCorpus {
    return new OnlineAcquisitionCorpus(outDir);
}

// ============================================================================
// Corpus Merkle Root, Deterministic Tarball Packing, Release Publish & Restore
// ============================================================================

export function computeCorpusMerkleRoot(dirPath: string): {
    fileCount: number;
    totalBytes: number;
    merkleSha256: string;
} {
    if (!fs.existsSync(dirPath)) {
        return { fileCount: 0, totalBytes: 0, merkleSha256: "" };
    }
    const relFiles: string[] = [];
    const walk = (curDir: string, prefix: string): void => {
        const entries = fs.readdirSync(curDir, { withFileTypes: true });
        for (const ent of entries) {
            const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
            if (rel === CORPUS_LOCK_FILENAME) continue;
            if (ent.isSymbolicLink()) {
                throw new Error(`Symbolic link forbidden in online corpus directory: ${rel}`);
            }
            if (ent.isDirectory()) {
                walk(path.join(curDir, ent.name), rel);
            } else if (ent.isFile()) {
                if (!SAFE_REL_MEMBER_RE.test(rel)) {
                    throw new Error(`Unexpected file name in online corpus directory: ${rel}`);
                }
                relFiles.push(rel);
            }
        }
    };
    walk(dirPath, "");
    relFiles.sort();

    const hash = crypto.createHash("sha256");
    let totalBytes = 0;
    for (const rel of relFiles) {
        const buf = fs.readFileSync(path.join(dirPath, rel));
        totalBytes += buf.length;
        const fileSha = sha256Hex(buf);
        hash.update(`${rel}:${buf.length}:${fileSha}\n`);
    }
    return {
        fileCount: relFiles.length,
        totalBytes,
        merkleSha256: hash.digest("hex"),
    };
}

function verifyArchiveMembersSafe(archivePath: string): void {
    const listing = execFileSync("tar", ["-ztf", archivePath], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
    for (const rawLine of listing.split("\n")) {
        const line = rawLine.trim();
        if (!line || line === "." || line === "./") continue;
        if (line.includes("..") || line.startsWith("/") || !SAFE_REL_MEMBER_RE.test(line)) {
            throw new Error(`Unsafe or unexpected archive entry in online acquisition corpus pack: ${line}`);
        }
    }
}

export function packCorpusArchive(options?: {
    outDir?: string;
    packCacheDir?: string;
    repository?: string;
}): { lock: CorpusLockV1; packPath: string; lockPath: string } {
    const outDir = path.resolve(options?.outDir ?? DEFAULT_CORPUS_OUT_DIR);
    const packCacheDir = path.resolve(options?.packCacheDir ?? DEFAULT_CORPUS_PACK_CACHE_DIR);
    const repository = options?.repository || process.env.GITHUB_REPOSITORY || "Appl3Tree/Tenno-Hub";

    if (!fs.existsSync(outDir)) {
        throw new Error(`Cannot pack missing corpus directory: ${outDir}`);
    }
    const dirStats = computeCorpusMerkleRoot(outDir);
    if (dirStats.fileCount === 0) {
        throw new Error(`Refusing to pack empty corpus directory: ${outDir}`);
    }

    fs.mkdirSync(packCacheDir, { recursive: true });
    const packId = dirStats.merkleSha256.slice(0, 16);
    const packFileName = `online-acquisition-corpus-v1-${packId}.tar.gz`;
    const packPath = path.join(packCacheDir, packFileName);

    execFileSync("bash", [
        "-c",
        'LC_ALL=C tar --sort=name --mtime="UTC 2026-01-01" --owner=0 --group=0 --numeric-owner --exclude="./corpus-lock.v1.json" --exclude="corpus-lock.v1.json" -cf - -C "$1" . | gzip -n -9 > "$2"',
        "--",
        outDir,
        packPath,
    ]);

    const packSha256 = sha256File(packPath);
    const packBytes = fs.statSync(packPath).size;

    const lock: CorpusLockV1 = {
        schemaVersion: 1,
        repository,
        releaseTag: CORPUS_RELEASE_TAG,
        packFileName,
        downloadUrl: `https://github.com/${repository}/releases/download/${CORPUS_RELEASE_TAG}/${packFileName}`,
        packSha256,
        packBytes,
        fileCount: dirStats.fileCount,
        uncompressedBytes: dirStats.totalBytes,
        merkleSha256: dirStats.merkleSha256,
        generatedAtUtc: new Date().toISOString(),
    };

    const lockJson = `${JSON.stringify(lock, null, 2)}\n`;
    const lockPath = path.join(outDir, CORPUS_LOCK_FILENAME);
    fs.writeFileSync(lockPath, lockJson, "utf8");
    fs.writeFileSync(path.join(packCacheDir, CORPUS_LOCK_FILENAME), lockJson, "utf8");

    return { lock, packPath, lockPath };
}

export function publishCorpusRelease(options?: {
    outDir?: string;
    packCacheDir?: string;
    repository?: string;
}): CorpusLockV1 {
    const { lock, packPath, lockPath } = packCorpusArchive(options);
    if (!PACK_FILENAME_RE.test(lock.packFileName)) {
        throw new Error(`Invalid packFileName in corpus lock: ${lock.packFileName}`);
    }
    if (!fs.existsSync(packPath) || sha256File(packPath) !== lock.packSha256) {
        throw new Error(`Refusing to publish missing or unverified corpus archive: ${packPath}`);
    }

    let releaseExists = true;
    try {
        execFileSync("gh", ["release", "view", lock.releaseTag, "--repo", lock.repository], { stdio: "ignore" });
    } catch {
        releaseExists = false;
    }

    if (!releaseExists) {
        execFileSync(
            "gh",
            [
                "release",
                "create",
                lock.releaseTag,
                packPath,
                lockPath,
                "--repo",
                lock.repository,
                "--title",
                "Tenno-Hub Verified Online Acquisition Research Corpus (v1)",
                "--notes",
                "Immutable content-fingerprinted three-source online acquisition research corpus (DE Official Drop Tables & Patch Notes, Official Warframe Wiki, Warframe Fandom Wiki) locked by corpus-lock.v1.json.",
            ],
            { stdio: "inherit" },
        );
    } else {
        execFileSync(
            "gh",
            ["release", "upload", lock.releaseTag, packPath, lockPath, "--clobber", "--repo", lock.repository],
            { stdio: "inherit" },
        );
    }

    return lock;
}

export interface RestoreCorpusOptions {
    outDir?: string;
    packCacheDir?: string;
    lockFilePath?: string;
    repository?: string;
    releaseTag?: string;
}

export async function restoreCorpusFromRelease(options?: RestoreCorpusOptions): Promise<CorpusLockV1> {
    const outDir = path.resolve(options?.outDir ?? DEFAULT_CORPUS_OUT_DIR);
    const packCacheDir = path.resolve(options?.packCacheDir ?? DEFAULT_CORPUS_PACK_CACHE_DIR);
    const repository = options?.repository || process.env.GITHUB_REPOSITORY || "Appl3Tree/Tenno-Hub";
    const releaseTag = options?.releaseTag || CORPUS_RELEASE_TAG;

    fs.mkdirSync(packCacheDir, { recursive: true });

    let lock: CorpusLockV1 | null = null;
    const candidateLockPaths = [
        ...(options?.lockFilePath ? [path.resolve(options.lockFilePath)] : []),
        path.join(outDir, CORPUS_LOCK_FILENAME),
        path.join(packCacheDir, CORPUS_LOCK_FILENAME),
    ];
    for (const lp of candidateLockPaths) {
        if (fs.existsSync(lp)) {
            lock = readJsonFile<CorpusLockV1>(lp);
            break;
        }
    }

    if (!lock) {
        const lockUrl = `https://github.com/${repository}/releases/download/${releaseTag}/${CORPUS_LOCK_FILENAME}`;
        const downloadedLockPath = path.join(packCacheDir, CORPUS_LOCK_FILENAME);
        let fetchedLock = false;
        try {
            const res = await fetch(lockUrl, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
            if (res.ok) {
                fs.writeFileSync(downloadedLockPath, Buffer.from(await res.arrayBuffer()));
                fetchedLock = true;
            }
        } catch {
            // Fall back to authenticated `gh release download`
        }
        if (!fetchedLock) {
            execFileSync(
                "gh",
                [
                    "release",
                    "download",
                    releaseTag,
                    "--pattern",
                    CORPUS_LOCK_FILENAME,
                    "--dir",
                    packCacheDir,
                    "--clobber",
                    "--repo",
                    repository,
                ],
                { stdio: "inherit" },
            );
        }
        lock = readJsonFile<CorpusLockV1>(downloadedLockPath);
    }

    if (!PACK_FILENAME_RE.test(lock.packFileName)) {
        throw new Error(`Invalid packFileName in corpus lock: ${lock.packFileName}`);
    }

    try {
        const current = computeCorpusMerkleRoot(outDir);
        if (current.fileCount === lock.fileCount && current.merkleSha256 === lock.merkleSha256) {
            return lock;
        }
    } catch {
        // Stale or modified corpus directory; replace atomically below.
    }

    const cachedArchive = path.join(packCacheDir, lock.packFileName);
    if (!fs.existsSync(cachedArchive) || sha256File(cachedArchive) !== lock.packSha256) {
        let downloaded = false;
        try {
            const res = await fetch(lock.downloadUrl, { redirect: "follow", signal: AbortSignal.timeout(180_000) });
            if (res.ok) {
                fs.writeFileSync(cachedArchive, Buffer.from(await res.arrayBuffer()));
                downloaded = true;
            }
        } catch {
            // Fall back to authenticated `gh release download`
        }
        if (!downloaded || sha256File(cachedArchive) !== lock.packSha256) {
            execFileSync(
                "gh",
                [
                    "release",
                    "download",
                    lock.releaseTag,
                    "--pattern",
                    lock.packFileName,
                    "--dir",
                    packCacheDir,
                    "--clobber",
                    "--repo",
                    lock.repository,
                ],
                { stdio: "inherit" },
            );
        }
        const actualSha = sha256File(cachedArchive);
        if (actualSha !== lock.packSha256) {
            fs.rmSync(cachedArchive, { force: true });
            throw new Error(`Online corpus pack SHA-256 mismatch: expected ${lock.packSha256}, got ${actualSha}`);
        }
    }

    verifyArchiveMembersSafe(cachedArchive);

    const stageDir = `${outDir}.staging-${process.pid}`;
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(stageDir, { recursive: true });
    execFileSync("tar", ["-xzf", cachedArchive, "--no-same-owner", "--no-same-permissions", "-C", stageDir]);

    const restored = computeCorpusMerkleRoot(stageDir);
    if (restored.fileCount !== lock.fileCount || restored.merkleSha256 !== lock.merkleSha256) {
        fs.rmSync(stageDir, { recursive: true, force: true });
        throw new Error(
            `Restored online corpus failed Merkle verification: expected ${lock.fileCount}/${lock.merkleSha256}, got ${restored.fileCount}/${restored.merkleSha256}`,
        );
    }

    fs.writeFileSync(path.join(stageDir, CORPUS_LOCK_FILENAME), `${JSON.stringify(lock, null, 2)}\n`, "utf8");
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(outDir), { recursive: true });
    fs.renameSync(stageDir, outDir);
    return lock;
}
