import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

import { parseOfficialDropTables, parseQuantityLabel } from "./lib/officialDropTables";
import {
    CORPUS_LOCK_FILENAME,
    computeCorpusMerkleRoot,
    parseDeDropTablesHtml,
    sha256Hex,
    type CorpusLockV1,
    type CorpusManifestV1,
    type OnlineProviderId,
    type WikiProviderId,
} from "./lib/onlineAcquisitionCorpus";
import { refreshOfficialModTables } from "./lib/refreshOfficialModTables";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(THIS_DIR, "..");

export type AcquisitionProviderId = OnlineProviderId;

export interface RetrievedSourceResponse {
    httpStatus: number;
    contentType?: string;
    body: string;
    expectedMinRows?: number;
}

export interface PayloadValidationResult {
    valid: boolean;
    reason?: string;
    sha256: string;
}

export type SnapshotFreshnessState = "fresh" | "stale_preserved_after_failure";

export interface CandidateSnapshotAttempt<T extends { retrievedAt: string; sha256: string }> {
    ok: boolean;
    payload?: T;
    attemptedAt: string;
    failureReason?: string;
}

export interface PreservedSnapshotResult<T extends { retrievedAt: string; sha256: string }> {
    snapshot: T;
    preservedPrevious: boolean;
    freshnessState: SnapshotFreshnessState;
    lastFailedAttemptAt?: string;
    failureReason?: string;
}

export interface SnapshotDropRow {
    section: string;
    sourceId: string;
    pool?: string | null;
    rotation?: string | null;
    stage?: string | null;
    label: string;
    chance: number;
    quantity?: number | null;
    trigger?: number | null;
    refinement?: string | null;
    gameMode?: string | null;
    isEvent?: boolean | null;
    itemId?: string | null;
}

export interface SnapshotWikiArticle {
    provider: WikiProviderId;
    title: string;
    resolvedTitle?: string;
    revid: number | null;
    sha256: string | null;
    missing?: boolean;
    redirectTarget?: string | null;
    isLuaModule?: boolean;
    relatedItemIds?: string[];
}

export interface SnapshotCanonicalEntry {
    id: string;
    displayName: string;
}

export interface SnapshotBlueprintSpec {
    itemId: string;
    count: number;
    consumeOnUse?: boolean | "yes" | "no" | "consumed" | "reusable" | "unknown" | null;
}

export interface SnapshotRecipeIngredient {
    itemId: string;
    count: number;
}

export interface SnapshotRecipe {
    id?: string;
    resultItemId: string;
    blueprintItemId?: string | null;
    consumeOnUse?: boolean | null;
    blueprints?: SnapshotBlueprintSpec[];
    ingredients: SnapshotRecipeIngredient[];
}

export interface SnapshotVendorOrEventState {
    id: string;
    label?: string;
    kind?: "event" | "vendor";
    availability: "available" | "active" | "temporarily-unavailable" | "inactive" | "retired" | "unknown";
    rewardItemIds?: string[];
}

export interface AcquisitionVerificationSnapshot {
    retrievedAt?: string;
    sha256?: string;
    dropRows?: SnapshotDropRow[];
    wikiArticles?: SnapshotWikiArticle[];
    canonicalEntries?: SnapshotCanonicalEntry[];
    recipes?: SnapshotRecipe[];
    events?: SnapshotVendorOrEventState[];
    labelToItemIds?: Record<string, string[]>;
}

export interface RenamedEntryDelta {
    id: string;
    previousName: string;
    currentName: string;
}

export interface DropSlotDelta {
    kind: "added" | "changed";
    slotKey: string;
    section: string;
    sourceId: string;
    poolOrRotation: string;
    label: string;
    previousChance?: number;
    currentChance?: number;
    previousQuantity?: number;
    currentQuantity?: number;
    affectedItemIds: string[];
}

export interface SilentlyRemovedMethodDelta {
    slotKey: string;
    section: string;
    sourceId: string;
    poolOrRotation: string;
    label: string;
    previousChance: number;
    previousQuantity: number;
    affectedItemIds: string[];
}

export interface WikiArticleDelta {
    provider: WikiProviderId;
    title: string;
    changeKind: "revid_changed" | "sha256_changed" | "redirect_changed" | "title_renamed" | "added";
    previousRevid: number | null;
    currentRevid: number | null;
    previousSha256: string | null;
    currentSha256: string | null;
    previousResolvedTitle?: string;
    currentResolvedTitle?: string;
    previousRedirectTarget?: string | null;
    currentRedirectTarget?: string | null;
    isLuaModule: boolean;
    affectedItemIds: string[];
}

export interface MissingWikiPageDelta {
    provider: WikiProviderId;
    title: string;
    previousRevid: number | null;
    previousSha256: string | null;
    reason: "newly_missing" | "deleted_from_index";
    affectedItemIds: string[];
}

export interface RecipeDelta {
    recipeId: string;
    resultItemId: string;
    changeKinds: Array<"added" | "removed" | "blueprint_changed" | "ingredients_changed" | "consume_on_use_changed">;
    affectedItemIds: string[];
}

export interface ReturningEventDelta {
    id: string;
    label: string;
    kind: "event" | "vendor";
    previousAvailability: SnapshotVendorOrEventState["availability"] | "absent";
    currentAvailability: SnapshotVendorOrEventState["availability"];
    affectedItemIds: string[];
}

export interface AcquisitionSnapshotDiff {
    hasChanges: boolean;
    addedEntryIds: string[];
    removedEntryIds: string[];
    renamedEntries: RenamedEntryDelta[];
    changedDropSlots: DropSlotDelta[];
    silentlyRemovedMethods: SilentlyRemovedMethodDelta[];
    changedWikiArticles: WikiArticleDelta[];
    missingWikiPages: MissingWikiPageDelta[];
    changedRecipes: RecipeDelta[];
    returningEvents: ReturningEventDelta[];
}

export interface DependencyRecipeEdge {
    resultItemId: string;
    blueprintItemId?: string | null;
    blueprints?: Array<{ itemId: string; count: number }>;
    ingredients: Array<{ itemId: string; count: number }>;
}

export interface DependencyRouteEdge {
    id: string;
    rewardItemId: string;
    inputs: Array<{ itemId: string; count: number }>;
    prerequisites: Array<{ kind: string; id: string }>;
}

export interface AcquisitionDependencyEdges {
    recipes: DependencyRecipeEdge[];
    routes: DependencyRouteEdge[];
}

export interface ReopenedEntryRecord {
    itemId: string;
    direct: boolean;
    reopenChain: string[];
    reopenReasons: string[];
}

export interface IncrementalCheckSummary {
    schemaVersion: 1;
    mode: "check" | "dry-run";
    freshnessState: SnapshotFreshnessState;
    corpusLockFile: string;
    corpusLockMerkleSha256: string;
    localCorpusVerified: boolean;
    corpusUpdatedAtUtc: string | null;
    officialApprovedSha256: string;
    officialCurrentSha256: string;
    recipeOutputCount: number;
    reopenedCount: number;
    reopenedEntries: ReopenedEntryRecord[];
    deltasSummary: {
        addedEntryIds: number;
        removedEntryIds: number;
        renamedEntries: number;
        changedDropSlots: number;
        silentlyRemovedMethods: number;
        changedWikiArticles: number;
        missingWikiPages: number;
        changedRecipes: number;
        returningEvents: number;
    };
}

const CHALLENGE_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
    { label: "cf-browser-verification", pattern: /cf-browser-verification/i },
    { label: "Just a moment...", pattern: /Just a moment\.\.\./i },
    { label: "Attention Required! Cloudflare", pattern: /<title>\s*Attention Required!/i },
    { label: "cf-chl-bypass / challenge-platform", pattern: /\/cdn-cgi\/challenge-platform\//i },
    { label: "_cf_chl_opt bot challenge", pattern: /window\._cf_chl_opt\b/i },
    { label: "Cloudflare Ray ID challenge page", pattern: /Cloudflare Ray ID:[\s\S]{0,400}enable JavaScript and cookies/i },
];

function normalizeLookupLabel(value: string): string {
    return value.normalize("NFKC").replace(/_/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

function stripEmptyHtmlShell(body: string): string {
    return body
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style|noscript|meta|link)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Validates a retrieved online provider payload before any snapshot replacement or
 * timestamp advancement is permitted.
 */
export function validateRetrievedSourcePayload(
    provider: AcquisitionProviderId,
    response: RetrievedSourceResponse,
): PayloadValidationResult {
    const body = typeof response.body === "string" ? response.body : "";
    const sha256 = createHash("sha256").update(body, "utf8").digest("hex");

    if (!Number.isInteger(response.httpStatus) || response.httpStatus < 200 || response.httpStatus >= 300) {
        return {
            valid: false,
            reason: `HTTP status ${response.httpStatus} outside 2xx success range for ${provider}.`,
            sha256,
        };
    }

    const trimmed = body.trim();
    if (trimmed.length === 0) {
        return {
            valid: false,
            reason: `Empty response body for ${provider}.`,
            sha256,
        };
    }

    for (const check of CHALLENGE_PATTERNS) {
        if (check.pattern.test(body)) {
            return {
                valid: false,
                reason: `Bot/Cloudflare challenge page detected (${check.label}) for ${provider}.`,
                sha256,
            };
        }
    }

    if (/^\s*<!doctype\s+html/i.test(trimmed) || /^\s*<html\b/i.test(trimmed)) {
        const visibleText = stripEmptyHtmlShell(trimmed);
        if (visibleText.length === 0) {
            return {
                valid: false,
                reason: `Empty HTML shell without content for ${provider}.`,
                sha256,
            };
        }
    }

    if (provider === "de_official") {
        const minRows = response.expectedMinRows ?? 1000;
        const parsedFromJson = (() => {
            if (!trimmed.startsWith("{")) return null;
            try {
                const doc = JSON.parse(trimmed) as {
                    rows?: unknown[];
                    sections?: Record<string, number>;
                };
                if (Array.isArray(doc.rows) && doc.sections && typeof doc.sections === "object") {
                    return {
                        rowCount: doc.rows.length,
                        sections: doc.sections,
                    };
                }
            } catch {
                return null;
            }
            return null;
        })();

        if (parsedFromJson) {
            if (!parsedFromJson.sections.Missions || !parsedFromJson.sections.Relics) {
                return {
                    valid: false,
                    reason: "DE official drop table payload is missing required Missions or Relics sections.",
                    sha256,
                };
            }
            if (parsedFromJson.rowCount < minRows) {
                return {
                    valid: false,
                    reason: `Truncated DE official drop table payload (${parsedFromJson.rowCount} rows < minimum ${minRows}).`,
                    sha256,
                };
            }
            return { valid: true, sha256 };
        }

        const deHtmlParsed = parseDeDropTablesHtml(body);
        const fallbackParsed =
            deHtmlParsed.rows.length > 0
                ? { rowCount: deHtmlParsed.rows.length, sections: deHtmlParsed.sections }
                : (() => {
                      const legacy = parseOfficialDropTables(body);
                      return { rowCount: legacy.rows.length, sections: legacy.sections };
                  })();

        const hasMissionsHeading =
            (fallbackParsed.sections.Missions ?? 0) > 0 ||
            /<h[1-6]\b[^>]*>\s*Missions\s*:?\s*<\/h[1-6]>/i.test(body);
        const hasRelicsHeading =
            (fallbackParsed.sections.Relics ?? 0) > 0 ||
            /<h[1-6]\b[^>]*>\s*Relics\s*:?\s*<\/h[1-6]>/i.test(body);

        if (!hasMissionsHeading || !hasRelicsHeading || !fallbackParsed.sections.Missions || !fallbackParsed.sections.Relics) {
            return {
                valid: false,
                reason: "DE official drop table HTML is missing required Missions or Relics headings/rows.",
                sha256,
            };
        }
        if (fallbackParsed.rowCount < minRows) {
            return {
                valid: false,
                reason: `Truncated DE official drop table HTML (${fallbackParsed.rowCount} rows < minimum ${minRows}).`,
                sha256,
            };
        }
        return { valid: true, sha256 };
    }

    // MediaWiki providers: warframe_wiki | fandom_wiki
    const looksLikeJson =
        (response.contentType?.toLowerCase().includes("json") ?? false) ||
        trimmed.startsWith("{") ||
        trimmed.startsWith("[");

    if (looksLikeJson) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(trimmed);
        } catch (err) {
            return {
                valid: false,
                reason: `Malformed MediaWiki JSON payload for ${provider}: ${(err as Error).message}`,
                sha256,
            };
        }

        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return {
                valid: false,
                reason: `Empty or non-object MediaWiki JSON shell for ${provider}.`,
                sha256,
            };
        }

        const record = parsed as Record<string, unknown>;
        if (record.error !== undefined && record.error !== null) {
            const errObj = record.error as { code?: unknown; info?: unknown };
            const code = typeof errObj?.code === "string" ? errObj.code : "api_error";
            const info = typeof errObj?.info === "string" ? errObj.info : JSON.stringify(record.error);
            return {
                valid: false,
                reason: `MediaWiki API error payload for ${provider} (${code}: ${info}).`,
                sha256,
            };
        }

        if (Array.isArray(record.errors) && record.errors.length > 0) {
            return {
                valid: false,
                reason: `MediaWiki API errors array returned for ${provider}.`,
                sha256,
            };
        }

        const query = record.query as Record<string, unknown> | undefined;
        const parseNode = record.parse as Record<string, unknown> | undefined;
        if (!query && !parseNode) {
            return {
                valid: false,
                reason: `MediaWiki JSON payload missing query/parse content for ${provider}.`,
                sha256,
            };
        }

        if (query && Object.keys(query).length === 0) {
            return {
                valid: false,
                reason: `Empty MediaWiki query object for ${provider}.`,
                sha256,
            };
        }

        if (response.expectedMinRows !== undefined) {
            const pages = query?.pages;
            const allpages = query?.allpages;
            const count = Array.isArray(pages)
                ? pages.length
                : pages && typeof pages === "object"
                  ? Object.keys(pages as Record<string, unknown>).length
                  : Array.isArray(allpages)
                    ? allpages.length
                    : 0;
            if (count < response.expectedMinRows) {
                return {
                    valid: false,
                    reason: `MediaWiki payload returned ${count} records (< expected ${response.expectedMinRows}) for ${provider}.`,
                    sha256,
                };
            }
        }

        return { valid: true, sha256 };
    }

    // HTML / wikitext fallback for wiki responses
    if (
        /<div\b[^>]*class=["'][^"']*\bmw-alertebox\b/i.test(body) ||
        /<title>\s*(?:Database error|Internal error|Error)\b/i.test(body) ||
        /\bMediaWiki API Error\b/i.test(body)
    ) {
        return {
            valid: false,
            reason: `MediaWiki HTML error payload detected for ${provider}.`,
            sha256,
        };
    }

    const stripped = stripEmptyHtmlShell(trimmed);
    if (stripped.length < 16) {
        return {
            valid: false,
            reason: `Empty or truncated wiki shell for ${provider}.`,
            sha256,
        };
    }

    return { valid: true, sha256 };
}

/**
 * Preserves the previously validated snapshot verbatim when a candidate retrieval or
 * validation fails, keeping `previous.retrievedAt` untouched so a failed check can
 * never masquerade as a fresh online review.
 */
export function preserveSnapshotOnFailure<T extends { retrievedAt: string; sha256: string }>(
    previous: T,
    candidateAttempt: CandidateSnapshotAttempt<T>,
): PreservedSnapshotResult<T> {
    if (!candidateAttempt.ok || !candidateAttempt.payload) {
        return {
            snapshot: previous,
            preservedPrevious: true,
            freshnessState: "stale_preserved_after_failure",
            lastFailedAttemptAt: candidateAttempt.attemptedAt,
            failureReason: candidateAttempt.failureReason ?? "Candidate retrieval or payload validation failed.",
        };
    }

    return {
        snapshot: candidateAttempt.payload,
        preservedPrevious: false,
        freshnessState: "fresh",
    };
}

function normalizeDropRowQuantityAndLabel(row: SnapshotDropRow): {
    normalizedLabel: string;
    rawLabel: string;
    quantity: number;
} {
    if (typeof row.quantity === "number" && Number.isFinite(row.quantity) && row.quantity > 0) {
        return {
            normalizedLabel: row.label.trim(),
            rawLabel: row.label.trim(),
            quantity: row.quantity,
        };
    }
    const parsed = parseQuantityLabel(row.label);
    if (parsed) {
        return {
            normalizedLabel: parsed.rewardLabel,
            rawLabel: row.label.trim(),
            quantity: parsed.quantity,
        };
    }
    return {
        normalizedLabel: row.label.trim(),
        rawLabel: row.label.trim(),
        quantity: 1,
    };
}

function buildDropSlotBaseKey(row: SnapshotDropRow): {
    slotBaseKey: string;
    poolOrRotation: string;
    normalizedLabel: string;
    quantity: number;
} {
    const { normalizedLabel, quantity } = normalizeDropRowQuantityAndLabel(row);
    const poolParts = [
        row.pool ?? null,
        row.rotation ?? null,
        row.stage ?? null,
        row.refinement ?? null,
        row.gameMode ?? null,
        row.isEvent ? "event" : null,
    ].filter((part): part is string => typeof part === "string" && part.trim().length > 0);
    const poolOrRotation = poolParts.length > 0 ? poolParts.join(" / ") : "default";
    const slotBaseKey = `${row.section}::${row.sourceId}::${poolOrRotation}::${normalizeLookupLabel(row.label)}`;
    return { slotBaseKey, poolOrRotation, normalizedLabel, quantity };
}

function normalizeConsumeFlag(
    value: SnapshotBlueprintSpec["consumeOnUse"] | boolean | undefined | null,
): "consumed" | "reusable" | "unknown" {
    if (value === true || value === "yes" || value === "consumed") return "consumed";
    if (value === false || value === "no" || value === "reusable") return "reusable";
    return "unknown";
}

function normalizeRecipeBlueprints(recipe: SnapshotRecipe): Array<{
    itemId: string;
    count: number;
    consume: "consumed" | "reusable" | "unknown";
}> {
    const out = new Map<string, { itemId: string; count: number; consume: "consumed" | "reusable" | "unknown" }>();
    if (recipe.blueprintItemId) {
        out.set(recipe.blueprintItemId, {
            itemId: recipe.blueprintItemId,
            count: 1,
            consume: normalizeConsumeFlag(recipe.consumeOnUse),
        });
    }
    for (const bp of recipe.blueprints ?? []) {
        out.set(bp.itemId, {
            itemId: bp.itemId,
            count: bp.count,
            consume: normalizeConsumeFlag(bp.consumeOnUse ?? recipe.consumeOnUse),
        });
    }
    return [...out.values()].sort((a, b) => a.itemId.localeCompare(b.itemId));
}

function normalizeRecipeIngredients(recipe: SnapshotRecipe): Array<{ itemId: string; count: number }> {
    const totals = new Map<string, number>();
    for (const ing of recipe.ingredients) {
        totals.set(ing.itemId, (totals.get(ing.itemId) ?? 0) + ing.count);
    }
    return [...totals.entries()]
        .map(([itemId, count]) => ({ itemId, count }))
        .sort((a, b) => a.itemId.localeCompare(b.itemId));
}


function buildLabelLookupMap(
    previous: AcquisitionVerificationSnapshot,
    current: AcquisitionVerificationSnapshot,
): Map<string, Set<string>> {
    const map = new Map<string, Set<string>>();
    const register = (label: string | undefined | null, itemId: string | undefined | null) => {
        if (!label || !itemId) return;
        const key = normalizeLookupLabel(label);
        if (!key) return;
        let bucket = map.get(key);
        if (!bucket) {
            bucket = new Set();
            map.set(key, bucket);
        }
        bucket.add(itemId);
    };

    for (const snap of [previous, current]) {
        for (const entry of snap.canonicalEntries ?? []) {
            register(entry.displayName, entry.id);
        }
        for (const [label, ids] of Object.entries(snap.labelToItemIds ?? {})) {
            for (const id of ids) {
                register(label, id);
            }
        }
        for (const row of snap.dropRows ?? []) {
            if (row.itemId) {
                register(row.label, row.itemId);
                const parsed = parseQuantityLabel(row.label);
                if (parsed) register(parsed.rewardLabel, row.itemId);
            }
        }
        for (const article of snap.wikiArticles ?? []) {
            for (const id of article.relatedItemIds ?? []) {
                register(article.title, id);
                if (article.resolvedTitle) register(article.resolvedTitle, id);
            }
        }
    }

    return map;
}

function resolveAffectedIdsForLabel(
    labelLookup: Map<string, Set<string>>,
    explicitIds: ReadonlyArray<string | null | undefined>,
    labels: ReadonlyArray<string | null | undefined>,
): string[] {
    const resolved = new Set<string>();
    for (const id of explicitIds) {
        if (id && id.trim().length > 0) {
            resolved.add(id);
        }
    }
    for (const rawLabel of labels) {
        if (!rawLabel) continue;
        const direct = labelLookup.get(normalizeLookupLabel(rawLabel));
        if (direct) {
            for (const id of direct) resolved.add(id);
        }
        const qtyParsed = parseQuantityLabel(rawLabel);
        if (qtyParsed) {
            const stripped = labelLookup.get(normalizeLookupLabel(qtyParsed.rewardLabel));
            if (stripped) {
                for (const id of stripped) resolved.add(id);
            }
        }
    }
    return [...resolved].sort();
}

/**
 * Compares two acquisition verification snapshots across DE official drop tables,
 * Warframe Wiki & Fandom Wiki articles/Lua modules, canonical entry inventories,
 * Foundry recipes, and vendor/event availability states.
 */
export function diffAcquisitionSnapshots(
    previous: AcquisitionVerificationSnapshot,
    current: AcquisitionVerificationSnapshot,
): AcquisitionSnapshotDiff {
    const labelLookup = buildLabelLookupMap(previous, current);

    // 1. Canonical entry sets (added, removed, renamed)
    const prevEntries = new Map<string, SnapshotCanonicalEntry>();
    for (const entry of previous.canonicalEntries ?? []) {
        prevEntries.set(entry.id, entry);
    }
    const currEntries = new Map<string, SnapshotCanonicalEntry>();
    for (const entry of current.canonicalEntries ?? []) {
        currEntries.set(entry.id, entry);
    }

    const addedEntryIds: string[] = [];
    const removedEntryIds: string[] = [];
    const renamedEntries: RenamedEntryDelta[] = [];

    for (const [id, curr] of currEntries) {
        const prev = prevEntries.get(id);
        if (!prev) {
            addedEntryIds.push(id);
        } else if (prev.displayName !== curr.displayName) {
            renamedEntries.push({
                id,
                previousName: prev.displayName,
                currentName: curr.displayName,
            });
        }
    }
    for (const id of prevEntries.keys()) {
        if (!currEntries.has(id)) {
            removedEntryIds.push(id);
        }
    }
    addedEntryIds.sort();
    removedEntryIds.sort();
    renamedEntries.sort((a, b) => a.id.localeCompare(b.id));

    // 2. DE drop-table rows (by section + sourceId + pool/rotation + label + chance + quantity)
    type IndexedDropSlot = {
        row: SnapshotDropRow;
        poolOrRotation: string;
        normalizedLabel: string;
        quantity: number;
    };
    const groupDropSlots = (rows: ReadonlyArray<SnapshotDropRow>): Map<string, IndexedDropSlot[]> => {
        const grouped = new Map<string, IndexedDropSlot[]>();
        for (const row of rows) {
            const { slotBaseKey, poolOrRotation, normalizedLabel, quantity } = buildDropSlotBaseKey(row);
            let list = grouped.get(slotBaseKey);
            if (!list) {
                list = [];
                grouped.set(slotBaseKey, list);
            }
            list.push({ row, poolOrRotation, normalizedLabel, quantity });
        }
        for (const list of grouped.values()) {
            list.sort((a, b) => {
                if (a.quantity !== b.quantity) return a.quantity - b.quantity;
                if (a.row.chance !== b.row.chance) return a.row.chance - b.row.chance;
                return (a.row.trigger ?? 0) - (b.row.trigger ?? 0);
            });
        }
        return grouped;
    };

    const prevDrops = groupDropSlots(previous.dropRows ?? []);
    const currDrops = groupDropSlots(current.dropRows ?? []);
    const allDropKeys = new Set<string>([...prevDrops.keys(), ...currDrops.keys()]);

    const changedDropSlots: DropSlotDelta[] = [];
    const silentlyRemovedMethods: SilentlyRemovedMethodDelta[] = [];

    for (const baseKey of [...allDropKeys].sort()) {
        const prevList = prevDrops.get(baseKey) ?? [];
        const currList = currDrops.get(baseKey) ?? [];
        const maxLen = Math.max(prevList.length, currList.length);

        for (let idx = 0; idx < maxLen; idx++) {
            const p = prevList[idx];
            const c = currList[idx];
            const slotKey = maxLen > 1 ? `${baseKey}#${idx}` : baseKey;

            if (p && !c) {
                const affectedItemIds = resolveAffectedIdsForLabel(
                    labelLookup,
                    [p.row.itemId],
                    [p.row.label, p.normalizedLabel],
                );
                silentlyRemovedMethods.push({
                    slotKey,
                    section: p.row.section,
                    sourceId: p.row.sourceId,
                    poolOrRotation: p.poolOrRotation,
                    label: p.row.label,
                    previousChance: p.row.chance,
                    previousQuantity: p.quantity,
                    affectedItemIds,
                });
            } else if (!p && c) {
                const affectedItemIds = resolveAffectedIdsForLabel(
                    labelLookup,
                    [c.row.itemId],
                    [c.row.label, c.normalizedLabel],
                );
                changedDropSlots.push({
                    kind: "added",
                    slotKey,
                    section: c.row.section,
                    sourceId: c.row.sourceId,
                    poolOrRotation: c.poolOrRotation,
                    label: c.row.label,
                    currentChance: c.row.chance,
                    currentQuantity: c.quantity,
                    affectedItemIds,
                });
            } else if (p && c) {
                const chanceChanged = Math.abs(p.row.chance - c.row.chance) > 1e-9;
                const triggerChanged = Math.abs((p.row.trigger ?? 0) - (c.row.trigger ?? 0)) > 1e-9;
                const quantityChanged = p.quantity !== c.quantity;
                const labelChanged = p.row.label !== c.row.label;
                if (chanceChanged || triggerChanged || quantityChanged || labelChanged) {
                    const affectedItemIds = resolveAffectedIdsForLabel(
                        labelLookup,
                        [p.row.itemId, c.row.itemId],
                        [p.row.label, p.normalizedLabel, c.row.label, c.normalizedLabel],
                    );
                    changedDropSlots.push({
                        kind: "changed",
                        slotKey,
                        section: c.row.section,
                        sourceId: c.row.sourceId,
                        poolOrRotation: c.poolOrRotation,
                        label: c.row.label,
                        previousChance: p.row.chance,
                        currentChance: c.row.chance,
                        previousQuantity: p.quantity,
                        currentQuantity: c.quantity,
                        affectedItemIds,
                    });
                }
            }
        }
    }

    // 3. Warframe Wiki & Fandom Wiki pages and Lua modules
    const prevWiki = new Map<string, SnapshotWikiArticle>();
    for (const article of previous.wikiArticles ?? []) {
        prevWiki.set(`${article.provider}::${normalizeLookupLabel(article.title)}`, article);
    }
    const currWiki = new Map<string, SnapshotWikiArticle>();
    for (const article of current.wikiArticles ?? []) {
        currWiki.set(`${article.provider}::${normalizeLookupLabel(article.title)}`, article);
    }

    const changedWikiArticles: WikiArticleDelta[] = [];
    const missingWikiPages: MissingWikiPageDelta[] = [];
    const allWikiKeys = new Set<string>([...prevWiki.keys(), ...currWiki.keys()]);

    for (const key of [...allWikiKeys].sort()) {
        const p = prevWiki.get(key);
        const c = currWiki.get(key);

        if (p && !c) {
            if (!p.missing) {
                const affectedItemIds = resolveAffectedIdsForLabel(
                    labelLookup,
                    p.relatedItemIds ?? [],
                    [p.title, p.resolvedTitle],
                );
                missingWikiPages.push({
                    provider: p.provider,
                    title: p.title,
                    previousRevid: p.revid,
                    previousSha256: p.sha256,
                    reason: "deleted_from_index",
                    affectedItemIds,
                });
            }
            continue;
        }

        if (!p && c) {
            if (c.missing) {
                const affectedItemIds = resolveAffectedIdsForLabel(
                    labelLookup,
                    c.relatedItemIds ?? [],
                    [c.title, c.resolvedTitle],
                );
                missingWikiPages.push({
                    provider: c.provider,
                    title: c.title,
                    previousRevid: null,
                    previousSha256: null,
                    reason: "newly_missing",
                    affectedItemIds,
                });
            } else {
                const affectedItemIds = resolveAffectedIdsForLabel(
                    labelLookup,
                    c.relatedItemIds ?? [],
                    [c.title, c.resolvedTitle],
                );
                changedWikiArticles.push({
                    provider: c.provider,
                    title: c.title,
                    changeKind: "added",
                    previousRevid: null,
                    currentRevid: c.revid,
                    previousSha256: null,
                    currentSha256: c.sha256,
                    currentResolvedTitle: c.resolvedTitle ?? c.title,
                    currentRedirectTarget: c.redirectTarget ?? null,
                    isLuaModule: Boolean(c.isLuaModule ?? c.title.startsWith("Module:")),
                    affectedItemIds,
                });
            }
            continue;
        }

        if (p && c) {
            const affectedItemIds = resolveAffectedIdsForLabel(
                labelLookup,
                [...(p.relatedItemIds ?? []), ...(c.relatedItemIds ?? [])],
                [p.title, p.resolvedTitle, c.title, c.resolvedTitle, p.redirectTarget, c.redirectTarget],
            );

            if (!p.missing && c.missing) {
                missingWikiPages.push({
                    provider: c.provider,
                    title: c.title,
                    previousRevid: p.revid,
                    previousSha256: p.sha256,
                    reason: "newly_missing",
                    affectedItemIds,
                });
                continue;
            }

            const prevResolved = p.resolvedTitle ?? p.title;
            const currResolved = c.resolvedTitle ?? c.title;
            const prevRedirect = p.redirectTarget ?? null;
            const currRedirect = c.redirectTarget ?? null;

            const redirectChanged = prevRedirect !== currRedirect;
            const titleRenamed = prevResolved !== currResolved || p.title !== c.title;
            const revidChanged = p.revid !== c.revid;
            const shaChanged = p.sha256 !== c.sha256;

            if (redirectChanged || titleRenamed || revidChanged || shaChanged) {
                const changeKind: WikiArticleDelta["changeKind"] = redirectChanged
                    ? "redirect_changed"
                    : titleRenamed
                      ? "title_renamed"
                      : revidChanged
                        ? "revid_changed"
                        : "sha256_changed";
                changedWikiArticles.push({
                    provider: c.provider,
                    title: c.title,
                    changeKind,
                    previousRevid: p.revid,
                    currentRevid: c.revid,
                    previousSha256: p.sha256,
                    currentSha256: c.sha256,
                    previousResolvedTitle: prevResolved,
                    currentResolvedTitle: currResolved,
                    previousRedirectTarget: prevRedirect,
                    currentRedirectTarget: currRedirect,
                    isLuaModule: Boolean(c.isLuaModule ?? p.isLuaModule ?? c.title.startsWith("Module:")),
                    affectedItemIds,
                });
            }
        }
    }

    // 4. Foundry recipes (blueprints, ingredients, counts, consumeOnUse)
    const prevRecipes = new Map<string, SnapshotRecipe>();
    for (const recipe of previous.recipes ?? []) {
        prevRecipes.set(recipe.id ?? `${recipe.resultItemId}::${recipe.blueprintItemId ?? "default"}`, recipe);
    }
    const currRecipes = new Map<string, SnapshotRecipe>();
    for (const recipe of current.recipes ?? []) {
        currRecipes.set(recipe.id ?? `${recipe.resultItemId}::${recipe.blueprintItemId ?? "default"}`, recipe);
    }

    const changedRecipes: RecipeDelta[] = [];
    const allRecipeKeys = new Set<string>([...prevRecipes.keys(), ...currRecipes.keys()]);

    for (const key of [...allRecipeKeys].sort()) {
        const p = prevRecipes.get(key);
        const c = currRecipes.get(key);

        if (p && !c) {
            const pBps = normalizeRecipeBlueprints(p);
            changedRecipes.push({
                recipeId: key,
                resultItemId: p.resultItemId,
                changeKinds: ["removed"],
                affectedItemIds: [...new Set([p.resultItemId, ...pBps.map((b) => b.itemId)])].sort(),
            });
            continue;
        }
        if (!p && c) {
            const cBps = normalizeRecipeBlueprints(c);
            changedRecipes.push({
                recipeId: key,
                resultItemId: c.resultItemId,
                changeKinds: ["added"],
                affectedItemIds: [...new Set([c.resultItemId, ...cBps.map((b) => b.itemId)])].sort(),
            });
            continue;
        }
        if (p && c) {
            const pBps = normalizeRecipeBlueprints(p);
            const cBps = normalizeRecipeBlueprints(c);
            const pIngs = normalizeRecipeIngredients(p);
            const cIngs = normalizeRecipeIngredients(c);

            const changeKinds: RecipeDelta["changeKinds"] = [];
            const prevBpIdCount = JSON.stringify(pBps.map((b) => ({ itemId: b.itemId, count: b.count })));
            const currBpIdCount = JSON.stringify(cBps.map((b) => ({ itemId: b.itemId, count: b.count })));
            const prevBpConsume = JSON.stringify(pBps.map((b) => ({ itemId: b.itemId, consume: b.consume })));
            const currBpConsume = JSON.stringify(cBps.map((b) => ({ itemId: b.itemId, consume: b.consume })));

            if (p.resultItemId !== c.resultItemId || prevBpIdCount !== currBpIdCount) {
                changeKinds.push("blueprint_changed");
            }
            if (JSON.stringify(pIngs) !== JSON.stringify(cIngs)) {
                changeKinds.push("ingredients_changed");
            }
            if (prevBpConsume !== currBpConsume) {
                changeKinds.push("consume_on_use_changed");
            }

            if (changeKinds.length > 0) {
                const affected = new Set<string>([
                    p.resultItemId,
                    c.resultItemId,
                    ...pBps.map((b) => b.itemId),
                    ...cBps.map((b) => b.itemId),
                ]);
                changedRecipes.push({
                    recipeId: key,
                    resultItemId: c.resultItemId,
                    changeKinds,
                    affectedItemIds: [...affected].sort(),
                });
            }
        }
    }

    // 5. Vendor and returning event states
    const prevEvents = new Map<string, SnapshotVendorOrEventState>();
    for (const ev of previous.events ?? []) {
        prevEvents.set(ev.id, ev);
    }
    const currEvents = new Map<string, SnapshotVendorOrEventState>();
    for (const ev of current.events ?? []) {
        currEvents.set(ev.id, ev);
    }

    const returningEvents: ReturningEventDelta[] = [];
    for (const [id, currEv] of [...currEvents.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        const prevEv = prevEvents.get(id);
        const wasActive = prevEv?.availability === "available" || prevEv?.availability === "active";
        const nowActive = currEv.availability === "available" || currEv.availability === "active";
        if (!wasActive && nowActive) {
            const affectedItemIds = resolveAffectedIdsForLabel(
                labelLookup,
                [...(prevEv?.rewardItemIds ?? []), ...(currEv.rewardItemIds ?? [])],
                [currEv.label],
            );
            returningEvents.push({
                id,
                label: currEv.label ?? id,
                kind: currEv.kind ?? "event",
                previousAvailability: prevEv ? prevEv.availability : "absent",
                currentAvailability: currEv.availability,
                affectedItemIds,
            });
        }
    }

    const hasChanges =
        addedEntryIds.length > 0 ||
        removedEntryIds.length > 0 ||
        renamedEntries.length > 0 ||
        changedDropSlots.length > 0 ||
        silentlyRemovedMethods.length > 0 ||
        changedWikiArticles.length > 0 ||
        missingWikiPages.length > 0 ||
        changedRecipes.length > 0 ||
        returningEvents.length > 0;

    return {
        hasChanges,
        addedEntryIds,
        removedEntryIds,
        renamedEntries,
        changedDropSlots,
        silentlyRemovedMethods,
        changedWikiArticles,
        missingWikiPages,
        changedRecipes,
        returningEvents,
    };
}

/**
 * Computes directly reopened catalog entries from `deltas` and propagates reopening
 * transitively via BFS over the reverse dependency graph (recipes using an item as
 * blueprint or ingredient, and routes consuming an item in `inputs` or gating on it
 * in `prerequisites`).
 */
export function computeTransitiveReopenedEntries(
    deltas: AcquisitionSnapshotDiff,
    dependencyEdges: AcquisitionDependencyEdges,
): ReopenedEntryRecord[] {
    const directReasonsByItem = new Map<string, Set<string>>();

    const addDirectReason = (itemId: string | undefined | null, reason: string) => {
        if (!itemId || itemId.trim().length === 0) return;
        let reasons = directReasonsByItem.get(itemId);
        if (!reasons) {
            reasons = new Set();
            directReasonsByItem.set(itemId, reasons);
        }
        reasons.add(reason);
    };

    for (const id of deltas.addedEntryIds) {
        addDirectReason(id, `New canonical entry added: ${id}`);
    }
    for (const id of deltas.removedEntryIds) {
        addDirectReason(id, `Canonical entry removed: ${id}`);
    }
    for (const renamed of deltas.renamedEntries) {
        addDirectReason(
            renamed.id,
            `Canonical entry renamed: "${renamed.previousName}" -> "${renamed.currentName}"`,
        );
    }
    for (const slot of deltas.changedDropSlots) {
        const desc =
            slot.kind === "added"
                ? `DE drop slot added (${slot.section} :: ${slot.sourceId} :: ${slot.poolOrRotation} :: ${slot.label} @ ${slot.currentChance})`
                : `DE drop slot changed (${slot.section} :: ${slot.sourceId} :: ${slot.poolOrRotation} :: ${slot.label}: chance ${slot.previousChance} -> ${slot.currentChance}, qty ${slot.previousQuantity} -> ${slot.currentQuantity})`;
        for (const itemId of slot.affectedItemIds) {
            addDirectReason(itemId, desc);
        }
    }
    for (const removed of deltas.silentlyRemovedMethods) {
        const desc = `DE drop method silently removed (${removed.section} :: ${removed.sourceId} :: ${removed.poolOrRotation} :: ${removed.label})`;
        for (const itemId of removed.affectedItemIds) {
            addDirectReason(itemId, desc);
        }
    }
    for (const wiki of deltas.changedWikiArticles) {
        const desc = `Wiki ${wiki.isLuaModule ? "Lua module" : "article"} changed on ${wiki.provider} (${wiki.title}: ${wiki.changeKind}, revid ${wiki.previousRevid ?? "none"} -> ${wiki.currentRevid ?? "none"})`;
        for (const itemId of wiki.affectedItemIds) {
            addDirectReason(itemId, desc);
        }
    }
    for (const missing of deltas.missingWikiPages) {
        const desc = `Wiki page missing on ${missing.provider} (${missing.title}: ${missing.reason})`;
        for (const itemId of missing.affectedItemIds) {
            addDirectReason(itemId, desc);
        }
    }
    for (const recipe of deltas.changedRecipes) {
        const desc = `Foundry recipe changed (${recipe.recipeId}: ${recipe.changeKinds.join(", ")})`;
        addDirectReason(recipe.resultItemId, desc);
        for (const itemId of recipe.affectedItemIds) {
            addDirectReason(itemId, desc);
        }
    }
    for (const ev of deltas.returningEvents) {
        const desc = `Returning ${ev.kind} active (${ev.label}: ${ev.previousAvailability} -> ${ev.currentAvailability})`;
        for (const itemId of ev.affectedItemIds) {
            addDirectReason(itemId, desc);
        }
    }

    // Build reverse dependency adjacency: upstreamId -> Array<{ targetId, edgeReason }>
    type ReverseEdge = { targetId: string; edgeReason: string };
    const reverseGraph = new Map<string, ReverseEdge[]>();
    const addReverseEdge = (fromId: string, targetId: string, edgeReason: string) => {
        if (!fromId || !targetId || fromId === targetId) return;
        let list = reverseGraph.get(fromId);
        if (!list) {
            list = [];
            reverseGraph.set(fromId, list);
        }
        if (!list.some((existing) => existing.targetId === targetId && existing.edgeReason === edgeReason)) {
            list.push({ targetId, edgeReason });
        }
    };

    for (const recipe of dependencyEdges.recipes) {
        if (recipe.blueprintItemId) {
            addReverseEdge(
                recipe.blueprintItemId,
                recipe.resultItemId,
                `Crafted output ${recipe.resultItemId} uses blueprint ${recipe.blueprintItemId}`,
            );
        }
        for (const bp of recipe.blueprints ?? []) {
            addReverseEdge(
                bp.itemId,
                recipe.resultItemId,
                `Crafted output ${recipe.resultItemId} uses blueprint ${bp.itemId}`,
            );
        }
        for (const ing of recipe.ingredients) {
            addReverseEdge(
                ing.itemId,
                recipe.resultItemId,
                `Crafted output ${recipe.resultItemId} requires ingredient ${ing.itemId} (x${ing.count})`,
            );
        }
    }

    for (const route of dependencyEdges.routes) {
        for (const input of route.inputs) {
            addReverseEdge(
                input.itemId,
                route.rewardItemId,
                `Route ${route.id} for ${route.rewardItemId} consumes input ${input.itemId} (x${input.count})`,
            );
        }
        for (const prereq of route.prerequisites) {
            addReverseEdge(
                prereq.id,
                route.rewardItemId,
                `Route ${route.id} for ${route.rewardItemId} gates on ${prereq.kind} prerequisite ${prereq.id}`,
            );
        }
    }

    for (const edges of reverseGraph.values()) {
        edges.sort((a, b) => a.targetId.localeCompare(b.targetId) || a.edgeReason.localeCompare(b.edgeReason));
    }

    const stateByItem = new Map<
        string,
        {
            direct: boolean;
            reopenChain: string[];
            reasons: Set<string>;
        }
    >();

    const queue: string[] = [];
    for (const [itemId, reasons] of [...directReasonsByItem.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        stateByItem.set(itemId, {
            direct: true,
            reopenChain: [itemId],
            reasons: new Set(reasons),
        });
        queue.push(itemId);
    }

    let head = 0;
    while (head < queue.length) {
        const currentId = queue[head++]!;
        const currentState = stateByItem.get(currentId)!;
        const downstream = reverseGraph.get(currentId) ?? [];

        for (const edge of downstream) {
            const existing = stateByItem.get(edge.targetId);
            const candidateChain = [...currentState.reopenChain, edge.targetId];
            const transitiveReason = `Transitive reopen via ${candidateChain.join(" -> ")}: ${edge.edgeReason}`;

            if (!existing) {
                stateByItem.set(edge.targetId, {
                    direct: false,
                    reopenChain: candidateChain,
                    reasons: new Set([transitiveReason]),
                });
                queue.push(edge.targetId);
            } else {
                existing.reasons.add(transitiveReason);
                // If an item was directly reopened as a standalone entry, keep its shortest/meaningful chain,
                // or if a direct blueprint also has a dependency chain from upstream, retain shortest non-trivial chain
                // when direct === false.
                if (!existing.direct && candidateChain.length < existing.reopenChain.length) {
                    existing.reopenChain = candidateChain;
                } else if (existing.direct && existing.reopenChain.length === 1) {
                    // Record explicit upstream-to-downstream dependency chain when both endpoints were touched
                    existing.reopenChain = candidateChain;
                }
            }
        }
    }

    return [...stateByItem.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([itemId, info]) => ({
            itemId,
            direct: info.direct,
            reopenChain: info.reopenChain,
            reopenReasons: [...info.reasons].sort(),
        }));
}

interface StoredRecipeFileRecord {
    id: string;
    outputItemId: string;
    outputQuantity: number;
    ingredients: Array<{ itemId: string; count: number }>;
    blueprints?: Array<{ itemId: string; count: number; consumption?: string }>;
}


/**
 * Runs deterministic repository consistency & incremental verification check against
 * the pinned corpus lock, approved/current official drop tables, and generated Foundry recipes.
 */
export function runIncrementalVerificationCheck(options?: {
    repoRoot?: string;
    mode?: "check" | "dry-run";
}): IncrementalCheckSummary {
    const repoRoot = path.resolve(options?.repoRoot ?? DEFAULT_REPO_ROOT);
    const mode = options?.mode ?? "check";

    const lockPath = path.join(repoRoot, "scripts/data/acquisition-verification-corpus-lock.v1.json");
    if (!fs.existsSync(lockPath)) {
        throw new Error(`Missing acquisition verification corpus lock file: ${lockPath}`);
    }
    const repoLock = JSON.parse(fs.readFileSync(lockPath, "utf8")) as CorpusLockV1;
    if (
        repoLock.schemaVersion !== 1 ||
        !/^[a-f0-9]{64}$/.test(repoLock.merkleSha256) ||
        !/^[a-f0-9]{64}$/.test(repoLock.packSha256)
    ) {
        throw new Error(`Invalid corpus lock schema or SHA-256 in ${lockPath}`);
    }

    const approvedOfficialPath = path.join(repoRoot, "scripts/data/official-drop-rows.v1.json.gz");
    const currentOfficialPath = path.join(repoRoot, "scripts/data/official-drop-rows.current.v1.json.gz");
    const recipesPath = path.join(repoRoot, "src/data/_generated/farming-crafting-recipes.v1.auto.json");

    const approvedOfficial = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(approvedOfficialPath)).toString("utf8"),
    ) as {
        schemaVersion: number;
        sha256: string;
        rows: SnapshotDropRow[];
        sections: Record<string, number>;
    };
    const currentOfficial = JSON.parse(
        zlib.gunzipSync(fs.readFileSync(currentOfficialPath)).toString("utf8"),
    ) as {
        schemaVersion: number;
        sha256: string;
        rows: SnapshotDropRow[];
        sections: Record<string, number>;
    };

    // Validate the current official drop snapshot via our payload validator
    const currentOfficialValidation = validateRetrievedSourcePayload("de_official", {
        httpStatus: 200,
        contentType: "application/json",
        body: JSON.stringify(currentOfficial),
        expectedMinRows: 1000,
    });
    if (!currentOfficialValidation.valid) {
        throw new Error(`Current official drop-rows failed validation: ${currentOfficialValidation.reason}`);
    }

    // Check optional local unpacked corpus in .cache/online-acquisition-corpus if present
    const localCorpusDir = path.join(repoRoot, ".cache/online-acquisition-corpus");
    const localManifestPath = path.join(localCorpusDir, "corpus-manifest.v1.json");
    let localCorpusVerified = false;
    let corpusUpdatedAtUtc: string | null = null;
    let corpusDeDropSha: string | null = null;
    let corpusRawHtmlGzPath: string | null = null;

    if (fs.existsSync(localCorpusDir) && fs.existsSync(localManifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(localManifestPath, "utf8")) as CorpusManifestV1;
        corpusUpdatedAtUtc = manifest.updatedAtUtc ?? null;
        corpusDeDropSha = manifest.providers.de_official?.dropTables.sha256 ?? null;
        const candidateRawHtmlPath = path.join(localCorpusDir, "de_official/droptables.raw.html.gz");
        if (fs.existsSync(candidateRawHtmlPath)) {
            corpusRawHtmlGzPath = candidateRawHtmlPath;
        }

        const cacheLockPath = path.join(localCorpusDir, CORPUS_LOCK_FILENAME);
        if (fs.existsSync(cacheLockPath)) {
            const cacheLock = JSON.parse(fs.readFileSync(cacheLockPath, "utf8")) as CorpusLockV1;
            if (cacheLock.merkleSha256 === repoLock.merkleSha256) {
                const merkle = computeCorpusMerkleRoot(localCorpusDir);
                if (merkle.fileCount !== repoLock.fileCount || merkle.merkleSha256 !== repoLock.merkleSha256) {
                    throw new Error(
                        `Local online-acquisition-corpus Merkle mismatch: expected ${repoLock.fileCount}/${repoLock.merkleSha256}, got ${merkle.fileCount}/${merkle.merkleSha256}`,
                    );
                }
                localCorpusVerified = true;
            }
        }
    }

    // Reconcile the verified refresh baseline (approved / corpus DE HTML vs current official-drop-rows.current.v1.json.gz)
    const baselineOfficial: { sha256: string; rows: SnapshotDropRow[] } = (() => {
        if (
            approvedOfficial.sha256 === currentOfficial.sha256 &&
            (!corpusDeDropSha || corpusDeDropSha === currentOfficial.sha256)
        ) {
            return currentOfficial;
        }

        if (corpusDeDropSha && corpusDeDropSha !== currentOfficial.sha256 && corpusRawHtmlGzPath) {
            const corpusHtml = zlib.gunzipSync(fs.readFileSync(corpusRawHtmlGzPath)).toString("utf8");
            const actualCorpusHtmlSha = sha256Hex(corpusHtml);
            if (actualCorpusHtmlSha !== corpusDeDropSha) {
                throw new Error(
                    `Local corpus DE drop-table HTML SHA-256 mismatch: expected ${corpusDeDropSha}, got ${actualCorpusHtmlSha}`,
                );
            }
            const parsedCorpusDe = parseOfficialDropTables(corpusHtml);
            return {
                sha256: corpusDeDropSha,
                rows: parsedCorpusDe.rows as SnapshotDropRow[],
            };
        }

        try {
            const refreshed = refreshOfficialModTables(
                approvedOfficial as Parameters<typeof refreshOfficialModTables>[0],
                currentOfficial as Parameters<typeof refreshOfficialModTables>[1],
            );
            return {
                sha256: currentOfficial.sha256,
                rows: refreshed.rows as SnapshotDropRow[],
            };
        } catch {
            return approvedOfficial;
        }
    })();

    const labelToItemIds: Record<string, string[]> | undefined = (() => {
        if (baselineOfficial.sha256 === currentOfficial.sha256) {
            return undefined;
        }
        const map = new Map<string, Set<string>>();
        const addLabel = (rawLabel: string | undefined | null, canonicalId: string | undefined | null) => {
            if (!rawLabel || !canonicalId) return;
            const trimmed = rawLabel.trim();
            if (!trimmed) return;
            let set = map.get(trimmed);
            if (!set) {
                set = new Set();
                map.set(trimmed, set);
            }
            set.add(canonicalId);
        };

        const canonicalInventoryPath = path.join(
            repoRoot,
            "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz",
        );
        if (fs.existsSync(canonicalInventoryPath)) {
            const inv = JSON.parse(
                zlib.gunzipSync(fs.readFileSync(canonicalInventoryPath)).toString("utf8"),
            ) as {
                canonicalEntries?: Array<{
                    canonicalId: string;
                    displayName: string;
                    aliases?: string[];
                    localizedNames?: string[];
                }>;
            };
            for (const entry of inv.canonicalEntries ?? []) {
                addLabel(entry.displayName, entry.canonicalId);
                for (const alias of entry.aliases ?? []) addLabel(alias, entry.canonicalId);
                for (const loc of entry.localizedNames ?? []) addLabel(loc, entry.canonicalId);
            }
        } else {
            const fallbackMetaPath = path.join(repoRoot, "src/data/_generated/inventory-item-meta.auto.json");
            if (fs.existsSync(fallbackMetaPath)) {
                const meta = JSON.parse(fs.readFileSync(fallbackMetaPath, "utf8")) as Record<
                    string,
                    { name?: string; displayName?: string }
                >;
                for (const [id, rec] of Object.entries(meta)) {
                    const canonicalId = id.includes(":") ? id : `items:${id}`;
                    addLabel(rec?.displayName ?? rec?.name, canonicalId);
                }
            }
        }

        if (map.size === 0) return undefined;
        const out: Record<string, string[]> = {};
        for (const [label, ids] of map.entries()) {
            out[label] = [...ids].sort();
        }
        return out;
    })();

    const recipesByOutput = JSON.parse(
        fs.readFileSync(recipesPath, "utf8"),
    ) as Record<string, StoredRecipeFileRecord[]>;
    const snapshotRecipes: SnapshotRecipe[] = [];
    const dependencyRecipes: DependencyRecipeEdge[] = [];

    for (const [outputItemId, list] of Object.entries(recipesByOutput)) {
        for (const rec of list) {
            const bps: SnapshotBlueprintSpec[] = (rec.blueprints ?? []).map((bp) => ({
                itemId: bp.itemId,
                count: bp.count,
                consumeOnUse: (bp.consumption as SnapshotBlueprintSpec["consumeOnUse"]) ?? "unknown",
            }));
            snapshotRecipes.push({
                id: rec.id,
                resultItemId: rec.outputItemId || outputItemId,
                blueprintItemId: bps[0]?.itemId ?? null,
                blueprints: bps,
                ingredients: rec.ingredients.map((i) => ({ itemId: i.itemId, count: i.count })),
            });
            dependencyRecipes.push({
                resultItemId: rec.outputItemId || outputItemId,
                blueprintItemId: bps[0]?.itemId ?? null,
                blueprints: bps.map((b) => ({ itemId: b.itemId, count: b.count })),
                ingredients: rec.ingredients.map((i) => ({ itemId: i.itemId, count: i.count })),
            });
        }
    }

    const mapSnapshotDropRow = (r: SnapshotDropRow): SnapshotDropRow => ({
        section: r.section,
        sourceId: r.sourceId,
        pool: r.pool ?? null,
        rotation: r.rotation ?? null,
        stage: r.stage ?? null,
        refinement: r.refinement ?? null,
        gameMode: r.gameMode ?? null,
        isEvent: r.isEvent ?? null,
        label: r.label,
        chance: r.chance,
        quantity: r.quantity ?? null,
        trigger: r.trigger ?? null,
        itemId: r.itemId ?? null,
    });

    // Build baseline vs current snapshot comparison against the pinned lock & reconciled drop rows
    const baselineSnapshot: AcquisitionVerificationSnapshot = {
        retrievedAt: corpusUpdatedAtUtc ?? repoLock.generatedAtUtc,
        sha256: sha256Hex(`${repoLock.merkleSha256}:${baselineOfficial.sha256}`),
        dropRows: baselineOfficial.rows.map(mapSnapshotDropRow),
        recipes: snapshotRecipes,
        ...(labelToItemIds ? { labelToItemIds } : {}),
    };

    const currentSnapshot: AcquisitionVerificationSnapshot = {
        retrievedAt: corpusUpdatedAtUtc ?? repoLock.generatedAtUtc,
        sha256: sha256Hex(`${repoLock.merkleSha256}:${currentOfficial.sha256}`),
        dropRows: currentOfficial.rows.map(mapSnapshotDropRow),
        recipes: snapshotRecipes,
        ...(labelToItemIds ? { labelToItemIds } : {}),
    };

    const deltas = diffAcquisitionSnapshots(baselineSnapshot, currentSnapshot);
    const reopenedEntries = computeTransitiveReopenedEntries(deltas, {
        recipes: dependencyRecipes,
        routes: [],
    });

    return {
        schemaVersion: 1,
        mode,
        freshnessState: "fresh",
        corpusLockFile: "scripts/data/acquisition-verification-corpus-lock.v1.json",
        corpusLockMerkleSha256: repoLock.merkleSha256,
        localCorpusVerified,
        corpusUpdatedAtUtc,
        officialApprovedSha256: approvedOfficial.sha256,
        officialCurrentSha256: currentOfficial.sha256,
        recipeOutputCount: Object.keys(recipesByOutput).length,
        reopenedCount: reopenedEntries.length,
        reopenedEntries,
        deltasSummary: {
            addedEntryIds: deltas.addedEntryIds.length,
            removedEntryIds: deltas.removedEntryIds.length,
            renamedEntries: deltas.renamedEntries.length,
            changedDropSlots: deltas.changedDropSlots.length,
            silentlyRemovedMethods: deltas.silentlyRemovedMethods.length,
            changedWikiArticles: deltas.changedWikiArticles.length,
            missingWikiPages: deltas.missingWikiPages.length,
            changedRecipes: deltas.changedRecipes.length,
            returningEvents: deltas.returningEvents.length,
        },
    };
}

const isDirectCliExecution =
    process.argv[1] !== undefined &&
    pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectCliExecution) {
    const args = new Set(process.argv.slice(2));
    if (args.has("--help") || args.has("-h")) {
        console.log(
            "Usage: npx tsx scripts/refreshAcquisitionVerificationIncremental.ts [--check | --dry-run]",
        );
        process.exit(0);
    }
    const mode: "check" | "dry-run" = args.has("--dry-run") ? "dry-run" : "check";
    const summary = runIncrementalVerificationCheck({ mode });
    console.log(JSON.stringify(summary, null, 2));
    if (args.has("--check") && summary.reopenedCount > 0) {
        process.exitCode = 1;
    }
}
