import type {
    CodexReleaseFilter,
    CodexReleaseFilterMode,
    CodexReleasePrecision,
    CodexReleaseTargetKind,
} from "./releaseVersion";

export type CodexCategoryKey =
    | "warframes"
    | "weapons"
    | "companions"
    | "vehicles"
    | "mods"
    | "arcanes"
    | "blueprints"
    | "components"
    | "relics"
    | "resources"
    | "gear"
    | "railjack"
    | "skins"
    | "glyphs_sigils"
    | "decorations"
    | "honoria";

export type CodexOwnershipMode =
    | "equipment_mastery"
    | "rank_collection"
    | "stock_balance"
    | "cosmetic_untracked";

export interface CodexIndexEntry {
    cid: string;
    path: string;
    detailKind: "item" | "mod" | "arcane";
    name: string;
    subtitle: string;
    cat: CodexCategoryKey;
    subcat: string;
    ownMode: CodexOwnershipMode;
    groupKey: string;
    groupLabel: string;
    isGroupRoot: boolean;
    prec: CodexReleasePrecision;
    relId: string | null;
    major: number | null;
    minOrd: number | null;
    maxOrd: number | null;
    relLabel: string;
    relDate: string | null;
    mr: number | null;
    primeState: 0 | 1 | 2;
    goalEligible: boolean;
    spoilerPrereq: string | null;
    kw: string[];
}

export interface CodexProvenanceEntry {
    cid: string;
    precision: CodexReleasePrecision;
    releaseId: string | null;
    majorFamily: number | null;
    releaseLabel: string;
    updateTitle: string | null;
    releaseDate: string | null;
    sourceAuthority: "digital_extremes" | "warframe_wiki" | "public_export" | "wfcd";
    evidenceUrl: string;
    sourceSection: string;
    derivation: string;
    reviewDate: string;
    conflictResolution: string | null;
    investigationNote: string | null;
    fingerprint: string;
}

export interface CodexCategoryMeta {
    key: CodexCategoryKey;
    label: string;
    shortLabel: string;
    group: "equipment" | "upgrades" | "crafting" | "cosmetics";
    specialistPage?: "inventory" | "mods" | "arcanes" | "relic_planner";
}

export const CODEX_CATEGORIES: readonly CodexCategoryMeta[] = [
    { key: "warframes", label: "Warframes", shortLabel: "Warframes", group: "equipment", specialistPage: "inventory" },
    { key: "weapons", label: "Weapons", shortLabel: "Weapons", group: "equipment", specialistPage: "inventory" },
    { key: "companions", label: "Companions", shortLabel: "Companions", group: "equipment", specialistPage: "inventory" },
    { key: "vehicles", label: "Vehicles & Archwing", shortLabel: "Vehicles", group: "equipment", specialistPage: "inventory" },
    { key: "mods", label: "Mods", shortLabel: "Mods", group: "upgrades", specialistPage: "mods" },
    { key: "arcanes", label: "Arcanes", shortLabel: "Arcanes", group: "upgrades", specialistPage: "arcanes" },
    { key: "relics", label: "Void Relics", shortLabel: "Relics", group: "crafting", specialistPage: "relic_planner" },
    { key: "blueprints", label: "Blueprints", shortLabel: "Blueprints", group: "crafting", specialistPage: "inventory" },
    { key: "components", label: "Components & Parts", shortLabel: "Components", group: "crafting", specialistPage: "inventory" },
    { key: "resources", label: "Resources & Fish", shortLabel: "Resources", group: "crafting", specialistPage: "inventory" },
    { key: "gear", label: "Gear & Keys", shortLabel: "Gear", group: "crafting", specialistPage: "inventory" },
    { key: "railjack", label: "Railjack", shortLabel: "Railjack", group: "equipment", specialistPage: "inventory" },
    { key: "skins", label: "Skins & Cosmetics", shortLabel: "Skins", group: "cosmetics" },
    { key: "glyphs_sigils", label: "Glyphs & Sigils", shortLabel: "Glyphs", group: "cosmetics" },
    { key: "decorations", label: "Decorations & Scenes", shortLabel: "Decorations", group: "cosmetics" },
    { key: "honoria", label: "Honoria & Titles", shortLabel: "Honoria", group: "cosmetics" },
] as const;

export const VALID_CODEX_CATEGORY_KEYS = new Set<CodexCategoryKey>(CODEX_CATEGORIES.map((c) => c.key));

export type CodexOwnershipFilter = "all" | "owned" | "missing" | "unknown";
export type CodexMasteryFilter = "all" | "mastered" | "unmastered";
export type CodexAvailabilityFilter = "all" | "prime_available" | "prime_vaulted" | "non_prime";
export type CodexReleaseStatusFilter = "all" | "verified" | "interval" | "unverified";
export type CodexSortKey = "auto" | "newest" | "oldest" | "az" | "za" | "relevance";
export type CodexViewMode = "grid" | "list";

export interface CodexQueryState {
    q: string;
    releaseFilter: CodexReleaseFilter;
    includeCategories: CodexCategoryKey[];
    excludeCategories: CodexCategoryKey[];
    ownership: CodexOwnershipFilter;
    goalsOnly: boolean;
    mastery: CodexMasteryFilter;
    availability: CodexAvailabilityFilter;
    groupRelated: boolean;
    releaseStatus: CodexReleaseStatusFilter;
    sort: CodexSortKey;
    view: CodexViewMode;
}

export const CODEX_VIEW_STORAGE_KEY = "tnh.codex.viewMode";
export const CODEX_HANDOFF_STORAGE_KEY = "tnh.codex.handoffContext";
export const CODEX_RETURN_RESTORE_STORAGE_KEY = "tnh.codex.returnRestorePending";

export interface CodexHandoffContext {
    codexHash: string;
    summaryLabel: string;
    query: string;
    releaseFilter: CodexReleaseFilter;
}

export function loadPreferredCodexView(): CodexViewMode {
    if (typeof window === "undefined") return "grid";
    try {
        const raw = window.localStorage.getItem(CODEX_VIEW_STORAGE_KEY);
        return raw === "list" ? "list" : "grid";
    } catch {
        return "grid";
    }
}

export function savePreferredCodexView(view: CodexViewMode): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(CODEX_VIEW_STORAGE_KEY, view);
    } catch {
        // Ignore storage errors
    }
}

export function saveCodexHandoffContext(ctx: CodexHandoffContext | null): void {
    if (typeof window === "undefined") return;
    try {
        if (!ctx) window.sessionStorage.removeItem(CODEX_HANDOFF_STORAGE_KEY);
        else window.sessionStorage.setItem(CODEX_HANDOFF_STORAGE_KEY, JSON.stringify(ctx));
    } catch {
        // Ignore storage errors
    }
}

export function markCodexReturnRestorePending(): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(CODEX_RETURN_RESTORE_STORAGE_KEY, "1");
    } catch {
        // Ignore storage errors
    }
}

export function isCodexReturnRestorePending(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return window.sessionStorage.getItem(CODEX_RETURN_RESTORE_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

export function clearCodexReturnRestorePending(): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.removeItem(CODEX_RETURN_RESTORE_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
}

export function readCodexHandoffContext(): CodexHandoffContext | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.sessionStorage.getItem(CODEX_HANDOFF_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<CodexHandoffContext>;
        if (typeof parsed.codexHash !== "string" || !parsed.codexHash.startsWith("#/codex")) return null;
        return {
            codexHash: parsed.codexHash,
            summaryLabel: typeof parsed.summaryLabel === "string" ? parsed.summaryLabel : "Codex",
            query: typeof parsed.query === "string" ? parsed.query : "",
            releaseFilter: parsed.releaseFilter && typeof parsed.releaseFilter === "object"
                ? parsed.releaseFilter
                : { mode: "any" },
        };
    } catch {
        return null;
    }
}

export function createDefaultCodexQueryState(preferredView?: CodexViewMode): CodexQueryState {
    return {
        q: "",
        releaseFilter: { mode: "any" },
        includeCategories: [],
        excludeCategories: [],
        ownership: "all",
        goalsOnly: false,
        mastery: "all",
        availability: "all",
        groupRelated: false,
        releaseStatus: "all",
        sort: "auto",
        view: preferredView ?? loadPreferredCodexView(),
    };
}

function normalizeReleaseIdToken(raw: string): string {
    const cleaned = raw.trim().toLowerCase().replace(/^u/i, "");
    if (/^\d{1,3}(?:\.\d+)+$/.test(cleaned)) {
        const segs = cleaned.split(".").map((s) => Number.parseInt(s, 10));
        while (segs.length > 2 && segs[segs.length - 1] === 0) segs.pop();
        return `u${segs.join(".")}`;
    }
    if (/^\d{1,3}$/.test(cleaned)) {
        return `u${cleaned}.0`;
    }
    return `u${cleaned}`;
}

function parseEndpointToken(token: string | null): { kind: CodexReleaseTargetKind; value: string } | undefined {
    if (!token) return undefined;
    const trimmed = token.trim();
    if (!trimmed) return undefined;
    if (/^\d{1,3}$/.test(trimmed)) {
        return { kind: "family", value: trimmed };
    }
    const uMajor = trimmed.match(/^u(\d{1,3})$/i);
    if (uMajor) {
        return { kind: "family", value: uMajor[1]! };
    }
    if (trimmed.toLowerCase().startsWith("family:")) {
        return { kind: "family", value: trimmed.slice("family:".length).trim() };
    }
    if (trimmed.toLowerCase().startsWith("release:")) {
        return { kind: "release", value: normalizeReleaseIdToken(trimmed.slice("release:".length)) };
    }
    return { kind: "release", value: normalizeReleaseIdToken(trimmed) };
}

function serializeEndpointToken(ep: { kind: CodexReleaseTargetKind; value: string } | undefined): string | undefined {
    if (!ep || !ep.value.trim()) return undefined;
    if (ep.kind === "family") return ep.value.trim();
    return ep.value.trim();
}

export function parseCodexReleaseFilterFromParams(params: URLSearchParams): CodexReleaseFilter {
    const simpleUpdate = params.get("update");
    const op = params.get("op") as CodexReleaseFilterMode | null;
    const patch = params.get("patch");
    const fromParam = params.get("from");
    const toParam = params.get("to");

    if (op === "exact" && (patch || fromParam)) {
        const ep = parseEndpointToken(patch ?? fromParam);
        return {
            mode: "exact",
            from: ep ? { kind: "release", value: ep.kind === "family" ? `u${ep.value}.0` : ep.value } : undefined,
        };
    }

    if (op === "since" || op === "before" || op === "after") {
        return {
            mode: op,
            from: parseEndpointToken(fromParam ?? simpleUpdate ?? patch),
        };
    }

    if (op === "between") {
        return {
            mode: "between",
            from: parseEndpointToken(fromParam ?? simpleUpdate),
            to: parseEndpointToken(toParam),
        };
    }

    if (simpleUpdate && simpleUpdate.trim()) {
        const ep = parseEndpointToken(simpleUpdate);
        if (ep?.kind === "release") {
            return { mode: "exact", from: ep };
        }
        return { mode: "family", from: ep };
    }

    if (patch && patch.trim()) {
        const ep = parseEndpointToken(patch);
        return {
            mode: "exact",
            from: ep ? { kind: "release", value: ep.kind === "family" ? `u${ep.value}.0` : ep.value } : undefined,
        };
    }

    return { mode: "any" };
}

export function serializeCodexReleaseFilterToParams(filter: CodexReleaseFilter): Record<string, string | undefined> {
    if (filter.mode === "any") return {};
    if (filter.mode === "family" && filter.from) {
        return { update: filter.from.value };
    }
    if (filter.mode === "exact" && filter.from) {
        return { op: "exact", patch: filter.from.value };
    }
    if ((filter.mode === "since" || filter.mode === "before" || filter.mode === "after") && filter.from) {
        return { op: filter.mode, from: serializeEndpointToken(filter.from) };
    }
    if (filter.mode === "between") {
        return {
            op: "between",
            from: serializeEndpointToken(filter.from),
            to: serializeEndpointToken(filter.to),
        };
    }
    return {};
}

function parseCategoryList(raw: string | null): CodexCategoryKey[] {
    if (!raw) return [];
    const seen = new Set<CodexCategoryKey>();
    for (const part of raw.split(",")) {
        const k = part.trim() as CodexCategoryKey;
        if (VALID_CODEX_CATEGORY_KEYS.has(k)) seen.add(k);
    }
    return [...seen];
}

export function parseCodexUrlParams(params: URLSearchParams, preferredView?: CodexViewMode): CodexQueryState {
    const base = createDefaultCodexQueryState(preferredView);
    const q = (params.get("q") ?? "").slice(0, 160);
    const releaseFilter = parseCodexReleaseFilterFromParams(params);
    const includeCategories = parseCategoryList(params.get("cat"));
    const excludeCategories = parseCategoryList(params.get("xcat")).filter((k) => !includeCategories.includes(k));

    const ownParam = params.get("own");
    const ownership: CodexOwnershipFilter =
        ownParam === "owned" || ownParam === "missing" || ownParam === "unknown" ? ownParam : "all";

    const goalsOnly = params.get("goals") === "1";

    const masteryParam = params.get("mr_state");
    const mastery: CodexMasteryFilter =
        masteryParam === "mastered" || masteryParam === "unmastered" ? masteryParam : "all";

    const availParam = params.get("avail");
    const availability: CodexAvailabilityFilter =
        availParam === "prime_available" || availParam === "prime_vaulted" || availParam === "non_prime"
            ? availParam
            : "all";

    const groupRelated = params.get("group") === "1";

    const relStatusParam = params.get("rel");
    const releaseStatus: CodexReleaseStatusFilter =
        relStatusParam === "verified" || relStatusParam === "interval" || relStatusParam === "unverified"
            ? relStatusParam
            : "all";

    const sortParam = params.get("sort");
    const sort: CodexSortKey =
        sortParam === "newest" || sortParam === "oldest" || sortParam === "az" || sortParam === "za" || sortParam === "relevance"
            ? sortParam
            : "auto";

    const viewParam = params.get("view");
    const view: CodexViewMode = viewParam === "list" || viewParam === "grid" ? viewParam : base.view;

    return {
        q,
        releaseFilter,
        includeCategories,
        excludeCategories,
        ownership,
        goalsOnly,
        mastery,
        availability,
        groupRelated,
        releaseStatus,
        sort,
        view,
    };
}

export function serializeCodexUrlParams(state: CodexQueryState): Record<string, string | undefined> {
    const relParams = serializeCodexReleaseFilterToParams(state.releaseFilter);
    return {
        q: state.q.trim() || undefined,
        ...relParams,
        cat: state.includeCategories.length > 0 ? state.includeCategories.join(",") : undefined,
        xcat: state.excludeCategories.length > 0 ? state.excludeCategories.join(",") : undefined,
        own: state.ownership !== "all" ? state.ownership : undefined,
        goals: state.goalsOnly ? "1" : undefined,
        mr_state: state.mastery !== "all" ? state.mastery : undefined,
        avail: state.availability !== "all" ? state.availability : undefined,
        group: state.groupRelated ? "1" : undefined,
        rel: state.releaseStatus !== "all" ? state.releaseStatus : undefined,
        sort: state.sort !== "auto" ? state.sort : undefined,
        view: state.view === "list" ? "list" : undefined,
    };
}
