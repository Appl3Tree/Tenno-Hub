import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { InvasionRewardList } from "../components/worldState/InvasionRewardDisplay";
import { resolveCatalogMediaEntry, useCatalogMediaManifestReady } from "../domain/catalog/catalogMedia";
import { InfoHint } from "../ui/components/InfoHint";
import { useAccessibleDialog } from "../ui/hooks/useAccessibleDialog";
import { useTrackerStore } from "../store/store";
import { calendarEventCompletionKey } from "../domain/logic/calendarCompletionKey";
import { WorkspaceAction, WorkspaceHero, WorkspacePanel, WorkspacePillButton, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import {
    fetchWorldState,
    alertCompletionKey,
    archonHuntCompletionKey,
    arbitrationCompletionKey,
    eventCompletionKey,
    getArchimedeaMeta,
    getCurrentNightwaveChallenges,
    getCurrentOrNextVoidTrader,
    getCurrentWorldEvents,
    getInvasionCompletionPercent,
    isWorldStateEntryActive,
    processInvasions,
    sortieCompletionKey,
    type WorldStateData,
    type Fissure,
    type WsCycle,
    type DuviriCycle,
    type Archimedea,
    type Calendar,
    type CalendarEvent,
    type Nightwave,
    type VoidTrader,
    type WorldStateRecord,
} from "../lib/worldStateCache";
import { useBelowLgViewport } from "../lib/useIsMobileViewport";
import { useWorldStateNow, useWorldStateSnapshot } from "../lib/useWorldStateData";
import type { UserGoalV1, WorldStateCategoryKey } from "../domain/models/userState";
import { useEffectivePlayerProgress } from "../lib/useEffectivePlayerProgress";
import { useVisibleWorldActivitySummary, type VisibleWorldActivitySummary } from "../lib/useVisibleWorldActivitySummary";
import {
    compareInvasionRewardPrices,
    computePlatPer100Ducats,
    formatMarketPriceTooltip,
    formatPlatPrice,
    lookupMarketPrice,
    useInvasionMarketPrices,
    useMarketPrices,
} from "../lib/warframeMarket";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { consumePendingWorldStateTarget } from "../lib/worldStateNavigation";
import { buildLiveOpportunities, buildWorldStateOpportunityIndex, isItemOwned, type LiveOpportunityInventory, type WorldStateOpportunityIndex } from "../domain/logic/liveOpportunities";
import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import { getRelicsContainingItem, scoreRelicsForItems } from "../domain/catalog/relicCatalog";
import { buildCatalogSharedRequirementPlan } from "../domain/logic/sharedRequirementCatalog";
import { buildSearchDetailHash, parseSearchDetailHash, type SearchDetailRef } from "../domain/search/searchDetailHash";
import { getCatalogIdForPath, getSearchDetailRefForCatalogId } from "../domain/search/catalogDetailRef";
import { normalizeDescendia, type NormalizedDescendiaRotation } from "../domain/worldState/descendiaData";
import { WorldStatePulseRail } from "./worldState/WorldStatePulseRail";
import { WorldStateFissuresPanel } from "./worldState/WorldStateFissuresPanel";
import { WorldStateActivitiesPanel } from "./worldState/WorldStateActivitiesPanel";
import { WorldStateTradersPanel } from "./worldState/WorldStateTradersPanel";
import { DescendiaPulseSummaryCard, WorldStateDescendiaSection } from "./worldState/WorldStateDescendiaSection";
import { NightwaveChallengeOptimizer } from "./worldState/NightwaveChallengeOptimizer";

const EMPTY_COMPLETION_IDS: string[] = [];
const EMPTY_BOOL_RECORD: Record<string, boolean> = {};
const EMPTY_GOAL_LIST: UserGoalV1[] = [];
const EMPTY_CATEGORY_LIST: WorldStateCategoryKey[] = [];

function countArchimedeaModifiers(
    arch: Pick<Archimedea, "variants" | "personalModifiers" | "deviations" | "risks">,
): number {
    const topDeviations = arch.deviations?.length ?? 0;
    const variantDeviations = topDeviations > 0
        ? 0
        : arch.variants.reduce((sum, variant) => sum + (variant.modifier ? 1 : 0), 0);
    const variantRisks = arch.variants.reduce((sum, variant) => sum + (variant.risks?.length ?? 0), 0);
    return (
        (arch.personalModifiers?.length ?? 0) +
        topDeviations +
        variantDeviations +
        (arch.risks?.length ?? 0) +
        variantRisks
    );
}

export function QuestToConquerCancerCard({
    campaign,
}: {
    campaign: { count: number; goal: number };
}) {
    const qtccCount = Math.max(0, campaign.count);
    const qtccGoal = Math.max(0, campaign.goal);
    const qtccRawPct = qtccGoal > 0 ? (qtccCount / qtccGoal) * 100 : (qtccCount > 0 ? 100 : 0);
    const qtccBarPct = Math.max(0, Math.min(100, qtccRawPct));
    return (
        <section aria-label="Quest to Conquer Cancer" className="space-y-1.5">
            <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">
                Charity Campaign
            </h2>
            <div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)]/50 px-3 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                        Quest to Conquer Cancer
                    </span>
                    <span className="shrink-0 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-px font-mono text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                        {qtccRawPct.toFixed(1)}%
                    </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                    <span className="text-[color:var(--wf-text-muted)]">Community Progress</span>
                    <span className="font-mono font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                        ${qtccCount.toLocaleString()} / ${qtccGoal.toLocaleString()}
                    </span>
                </div>
                <div
                    role="progressbar"
                    aria-label="Quest to Conquer Cancer fundraising progress"
                    aria-valuenow={Math.round(qtccBarPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]"
                >
                    <div
                        className="h-full rounded-full bg-[color:var(--wf-accent-primary)] transition-all"
                        style={{ width: `${qtccBarPct}%` }}
                    />
                </div>
                <p className="text-[11px] leading-snug text-[color:var(--wf-text-dim)]">
                    Supporting The Princess Margaret Cancer Foundation — fundraising milestones unlock global Tenno rewards.
                </p>
            </div>
        </section>
    );
}
const GENERIC_BOUNTY_CURRENCIES: Record<string, true> = {
    credits: true,
    endo: true,
    kuva: true,
    aya: true,
    standing: true,
    "void traces": true,
    platinum: true,
};

function baroBadgeKey(itemName: string): string {
    return itemName.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function normalizeRewardMatchKey(raw: string): string {
    return raw
        .normalize("NFKC")
        .toLowerCase()
        .replace(/^\d[\d,]*\s*[×x]\s*/i, "")
        .replace(/\s*[×x]\s*\d[\d,]*$/i, "")
        .replace(/\s*\([^)]*%\)\s*$/i, "")
        .replace(/\s+/g, " ")
        .trim();
}

function resolveCatalogEntry(itemName: string, uniqueName?: string): { catalogId: CatalogId; ref: SearchDetailRef } | null {
    const cleanPath = typeof uniqueName === "string" ? uniqueName.trim() : "";
    if (cleanPath) {
        const pathCandidates = [cleanPath];
        if (cleanPath.startsWith("/Lotus/StoreItems/")) {
            pathCandidates.push(`/Lotus/${cleanPath.slice("/Lotus/StoreItems/".length)}`);
        }
        for (const candidate of pathCandidates) {
            const directId = getCatalogIdForPath(candidate);
            if (directId) {
                const ref = getSearchDetailRefForCatalogId(directId);
                if (ref) return { catalogId: directId, ref };
            }
        }
    }
    const cleanName = itemName.trim();
    if (!cleanName) return null;
    const lower = cleanName.toLowerCase();
    const stripped = normalizeRewardMatchKey(cleanName);
    const noBp = stripped.replace(/\s+blueprint$/i, "").trim();
    const nameCandidates = [...new Set([lower, stripped, noBp].filter(Boolean))];
    for (const candidate of nameCandidates) {
        const ids = FULL_CATALOG.nameIndex[candidate];
        if (!ids || ids.length === 0) continue;
        const preferred = ids.find((id) => FULL_CATALOG.recordsById[id]?.isDisplayable) ?? ids[0];
        const ref = getSearchDetailRefForCatalogId(preferred);
        if (ref) return { catalogId: preferred, ref };
    }
    return null;
}

function resolveWorldStateRewardThumb(
    rawLabel: string,
    uniqueName?: string,
): { name: string; catalogId?: string } | null {
    const cleanPath = typeof uniqueName === "string" ? uniqueName.trim() : "";
    const directResolved = resolveCatalogEntry(rawLabel, cleanPath || undefined);
    if (directResolved) {
        return { name: rawLabel, catalogId: directResolved.catalogId };
    }
    const primary = rawLabel
        .split(/\s*[+·,/]\s*/)[0]
        ?.replace(/\s*\([^)]*%\)\s*$/i, "")
        .replace(/\s*[×x]\s*\d[\d,]*/gi, "")
        .replace(/^\d[\d,]*\s*[×x]?\s+/i, "")
        .trim();
    if (!primary || primary.length < 2) {
        return cleanPath ? { name: rawLabel, catalogId: cleanPath } : null;
    }
    const primaryResolved = resolveCatalogEntry(primary, cleanPath || undefined);
    if (primaryResolved) {
        return { name: primary, catalogId: primaryResolved.catalogId };
    }
    const lower = primary.toLowerCase();
    if (/^no item/i.test(lower) || /^battle pay$/i.test(lower)) return null;
    if (/^riven cipher$/i.test(lower)) {
        return { name: "Veiled Riven Cipher", catalogId: "items:/Lotus/Types/Items/MiscItems/RivenIdentifier" };
    }
    if (/\bshotgun riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusShotgunRandomModRare" };
    if (/\brifle riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare" };
    if (/\bpistol riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusPistolRandomModRare" };
    if (/\bmelee riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare" };
    if (/\bzaw riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusModularMeleeRandomModRare" };
    if (/\bkitgun riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusModularPistolRandomModRare" };
    if (/\barchgun riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusArchgunRandomModRare" };
    if (/\b(companion|sentinel).*riven/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod" };
    if (/\briven mod\b/i.test(lower)) return { name: primary, catalogId: "rivens:/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare" };
    if (/\brelic pack\b/i.test(lower)) {
        const eraMatch = /\b(lith|meso|neo|axi|requiem|vanguard|omnia)\b/i.exec(primary);
        return { name: `${eraMatch?.[1] ?? "Axi"} Relic` };
    }
    if (/\bcredits?\b/i.test(lower) && !/\bnightwave\b/i.test(lower)) return { name: "Credits", catalogId: "currency:credits" };
    if (/\bendo\b/i.test(lower)) return { name: "Endo", catalogId: "currency:endo" };
    if (/\bkuva\b/i.test(lower) && !/\b(lich|weapon|bramma|nukor|hek|zarr|kohmak|tonkor|chakkhurr|karak|seers?|shildeg|ayanga|grattler|hind|drakgoon|kraken|quartakk|stubbas?|sobek|o?gris)\b/i.test(lower)) {
        return { name: "Kuva", catalogId: "items:/Lotus/Types/Items/MiscItems/Kuva" };
    }
    if (/\bsteel essence\b/i.test(lower)) return { name: "Steel Essence", catalogId: "items:/Lotus/Types/Items/MiscItems/SteelEssence" };
    if (/\bplatinum\b/i.test(lower)) return { name: "Platinum", catalogId: "currency:platinum" };
    if (/\bregal aya\b/i.test(lower)) return { name: "Regal Aya", catalogId: "currency:regal-aya" };
    if (/\baya\b/i.test(lower)) return { name: "Aya", catalogId: "items:/Lotus/Types/Items/MiscItems/SchismKey" };
    return { name: primary, catalogId: cleanPath || undefined };
}

function isOfferOwned(itemName: string, inventory: LiveOpportunityInventory, uniqueName?: string, catalogId?: CatalogId): boolean {
    const counts = inventory.counts ?? {};
    const checkPath = (path: string): boolean => {
        if (!path) return false;
        if (Number(counts[path] ?? counts[`items:${path}`] ?? counts[`mods:${path}`] ?? 0) > 0) return true;
        if ((inventory.modRanks?.[path] ?? -1) >= 0) return true;
        if ((inventory.modUnknownRankCounts?.[path] ?? 0) > 0) return true;
        if (Object.values(inventory.modRankCounts?.[path] ?? {}).some((c) => c > 0)) return true;
        if ((inventory.arcaneUnknownRankCounts?.[path] ?? 0) > 0) return true;
        if (Object.values(inventory.arcaneRanks?.[path] ?? {}).some((c) => c > 0)) return true;
        if (Object.values(inventory.arcaneRankCounts?.[path] ?? {}).some((c) => c > 0)) return true;
        return false;
    };
    if (catalogId) {
        if (Number(counts[catalogId] ?? 0) > 0) return true;
        const colon = catalogId.indexOf(":");
        if (colon >= 0 && checkPath(catalogId.slice(colon + 1))) return true;
    }
    if (uniqueName) {
        const trimmed = uniqueName.trim();
        if (checkPath(trimmed)) return true;
        if (trimmed.startsWith("/Lotus/StoreItems/")) {
            if (checkPath(`/Lotus/${trimmed.slice("/Lotus/StoreItems/".length)}`)) return true;
        }
    }
    return isItemOwned(itemName, inventory);
}

function msToHms(ms: number): string {
    if (ms <= 0) return "Expired";
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    if (d > 0) return `${d}d ${String(h % 24).padStart(2, "0")}h ${String(m % 60).padStart(2, "0")}m`;
    if (h > 0) return `${h}h ${String(m % 60).padStart(2, "0")}m ${String(s % 60).padStart(2, "0")}s`;
    return `${String(m).padStart(2, "0")}m ${String(s % 60).padStart(2, "0")}s`;
}

const LiveCountdown = memo(function LiveCountdown({ expiry, className }: { expiry: string; className?: string }) {
    const now = useWorldStateNow();
    const deadline = useMemo(() => Date.parse(expiry), [expiry]);
    return <span className={className}>{msToHms(deadline - now)}</span>;
});

function formatAge(timestamp: string | number, now: number): string {
    const ageMs = Math.max(0, now - new Date(timestamp).getTime());
    const minutes = Math.floor(ageMs / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    return `${Math.floor(minutes / 60)}h ago`;
}
function OpportunityBadges({ badge }: { badge: WorldStateOpportunityIndex["byFissureId"][string] | undefined }) {
    if (!badge) return null;
    return (
        <span className="inline-flex flex-wrap items-center gap-1">
            {badge.labels.map((label) => (
                <span key={label} className="rounded-full border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-1.5 py-px text-[9px] font-semibold text-[color:var(--wf-accent-text)]">
                    {label}
                </span>
            ))}
        </span>
    );
}

function WorldStateCompletionButton({ done, label, onToggle, compact = false }: {
    done: boolean;
    label: string;
    onToggle: () => void;
    compact?: boolean;
}) {
    const action = done ? "Mark as not done" : "Mark as done";
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-pressed={done}
            aria-label={`${action}: ${label}`}
            title={`${action}: ${label}`}
            className={[
                "shrink-0 rounded border transition-colors",
                compact ? "px-1 py-0.5 text-[10px]" : "px-1.5 py-1 text-xs",
                done
                    ? "border-[color:var(--wf-border-subtle)]/60 text-[color:var(--wf-text-disabled)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text)]"
                    : "border-transparent text-[color:var(--wf-text-disabled)] hover:border-emerald-800/50 hover:text-green-400",
            ].join(" ")}
        >
            {done ? "✕" : "✓"}
        </button>
    );
}

function CompletedActivitySummary({
    label,
    expiry,
    expiryLabel = "Ends",
    onUndo,
    trailing,
    embedded = false,
}: {
    label: string;
    expiry?: string;
    expiryLabel?: string;
    onUndo: () => void;
    trailing?: React.ReactNode;
    embedded?: boolean;
}) {
    return (
        <div
            className={[
                "flex items-center gap-2 px-3 py-2 bg-emerald-950/10",
                embedded ? "" : "rounded-xl border border-emerald-900/40",
            ].join(" ")}
        >
            <span className="text-green-500 text-sm shrink-0" aria-hidden="true">✓</span>
            <span className="min-w-0 flex-1 truncate text-xs text-[color:var(--wf-text-dim)] line-through">{label}</span>
            {trailing && <div className="shrink-0 flex items-center gap-1.5">{trailing}</div>}
            {expiry && <span className="shrink-0 text-[10px] text-[color:var(--wf-text-disabled)]">{expiryLabel && `${expiryLabel} `}<LiveCountdown expiry={expiry} className="font-mono" /></span>}
            <WorldStateCompletionButton done label={label} onToggle={onUndo} compact />
        </div>
    );
}

function worldStateRecord(value: unknown): WorldStateRecord | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as WorldStateRecord : null;
}

function sourceDisplayName(value: unknown): string {
    if (typeof value !== "string") return "";
    const tail = value.split("/").filter(Boolean).at(-1) ?? value;
    return tail
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function recordList(value: unknown): WorldStateRecord[] {
    return Array.isArray(value) ? value.map(worldStateRecord).filter((record): record is WorldStateRecord => !!record) : [];
}

// ── Visual lookups ─────────────────────────────────────────────────────────────

const CYCLE_VISUALS: Record<string, { label: string; color: string; dot: string }> = {
    day:     { label: "Day",             color: "text-amber-300",  dot: "bg-amber-400" },
    night:   { label: "Night",           color: "text-blue-300",   dot: "bg-blue-400" },
    warm:    { label: "Warm",            color: "text-orange-300", dot: "bg-orange-400" },
    cold:    { label: "Cold",            color: "text-cyan-300",   dot: "bg-cyan-400" },
    fass:    { label: "Fass",            color: "text-red-300",    dot: "bg-red-400" },
    vome:    { label: "Vome",            color: "text-violet-300", dot: "bg-violet-400" },
    grineer: { label: "Grineer Control", color: "text-red-300",    dot: "bg-red-400" },
    corpus:  { label: "Corpus Control",  color: "text-blue-300",   dot: "bg-blue-400" },
    anger:   { label: "Anger",           color: "text-red-300",    dot: "bg-red-400" },
    envy:    { label: "Envy",            color: "text-green-300",  dot: "bg-green-400" },
    fear:    { label: "Fear",            color: "text-violet-300", dot: "bg-violet-400" },
    joy:     { label: "Joy",             color: "text-yellow-300", dot: "bg-yellow-400" },
    sorrow:  { label: "Sorrow",          color: "text-[color:var(--wf-text)]",  dot: "bg-[color:var(--wf-text-disabled)]" },
    envy2:   { label: "Envy",            color: "text-teal-300",   dot: "bg-teal-400" },
};

function getVisual(state: string) {
    return CYCLE_VISUALS[state.toLowerCase()] ?? { label: state, color: "text-[color:var(--wf-text)]", dot: "bg-[color:var(--wf-text-disabled)]" };
}

const FACTION_COLORS: Record<string, string> = {
    Grineer:    "text-red-400",
    Corpus:     "text-blue-400",
    Infested:   "text-green-400",
    Infestation:"text-green-400",
    Corrupted:  "text-violet-400",
    Orokin:     "text-violet-400",
    Narmer:     "text-amber-400",
};

const TIER_COLORS: Record<string, string> = {
    Lith:    "bg-amber-900/40 text-amber-300 border-amber-700/50",
    Meso:    "bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] border-[color:var(--wf-border-subtle)]",
    Neo:     "bg-yellow-900/40 text-yellow-300 border-yellow-700/50",
    Axi:     "bg-violet-900/40 text-violet-300 border-violet-700/50",
    Requiem: "bg-red-900/40 text-red-300 border-red-700/50",
    Omnia:   "bg-pink-900/40 text-pink-300 border-pink-700/50",
};

const TIER_ORDER = ["Lith", "Meso", "Neo", "Axi", "Requiem", "Omnia"];

// ── Tab types ─────────────────────────────────────────────────────────────────

type Tab = "overview" | "fissures" | "missions" | "activities" | "traders" | "descendia";

const VALID_WORLD_STATE_TABS: Record<Tab, true> = {
    overview: true,
    fissures: true,
    missions: true,
    activities: true,
    traders: true,
    descendia: true,
};

function parseWorldStateHashParams(hash: string): { tab: Tab | null; floor: number | null } {
    const parsed = parseRouteHash(hash);
    if (!parsed || parsed.page !== "world_state") return { tab: null, floor: null };
    const rawTab = parsed.params.get("tab")?.trim().toLowerCase() ?? "";
    const tab = Object.prototype.hasOwnProperty.call(VALID_WORLD_STATE_TABS, rawTab) ? (rawTab as Tab) : null;
    const rawFloor = parsed.params.get("floor");
    const parsedFloor = rawFloor != null && rawFloor.trim() !== "" ? Number(rawFloor) : NaN;
    const floor = Number.isInteger(parsedFloor) && parsedFloor >= 1 && parsedFloor <= 21 ? parsedFloor : null;
    return { tab: tab ?? (floor !== null ? "descendia" : null), floor };
}

function resolveDescendiaRotation(data: WorldStateData, now: number): NormalizedDescendiaRotation | null {
    const candidate = data.descendiaRotation !== undefined
        ? data.descendiaRotation
        : data.descendia
          ? normalizeDescendia(data.descendia, { nowMs: now, includeExpired: true })
          : null;
    if (!candidate) return null;
    if (candidate.expiry && !isWorldStateEntryActive({ expiry: candidate.expiry }, now)) {
        return null;
    }
    return candidate;
}

function classifyConclaveCategory(challenge: WorldStateRecord): {
    group: "daily" | "weekly" | "other";
    label: string;
    isRoot: boolean;
} {
    const isRoot = challenge.rootChallenge === true || String(challenge.categoryKey ?? challenge.category ?? "").toLowerCase().includes("root");
    const categoryRaw = String(challenge.categoryKey ?? challenge.category ?? "").toLowerCase();
    if (challenge.daily === true || categoryRaw.includes("day") || categoryRaw.includes("daily")) {
        return { group: "daily", label: "Daily", isRoot };
    }
    if (categoryRaw.includes("week") || isRoot) {
        return { group: "weekly", label: isRoot ? "Weekly Root" : "Weekly", isRoot };
    }
    return { group: "other", label: categoryRaw ? sourceDisplayName(categoryRaw) : "Conclave", isRoot };
}

// ── Overview tab ──────────────────────────────────────────────────────────────

function CycleCard({ name, cycle, nextLabel }: { name: string; cycle: WsCycle; nextLabel: string }) {
    const vis = getVisual(cycle.state);
    return (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5 flex items-center justify-between gap-2">
            <div>
                <div className="text-[11px] text-[color:var(--wf-text-dim)] mb-0.5">{name}</div>
                <div className="flex items-center gap-1.5">
                    <span className={["w-2 h-2 rounded-full shrink-0", vis.dot].join(" ")} />
                    <span className={["text-sm font-semibold", vis.color].join(" ")}>{vis.label}</span>
                </div>
            </div>
            <div className="text-right">
                <div className="text-[10px] text-[color:var(--wf-text-dim)]">{nextLabel} in</div>
                <LiveCountdown expiry={cycle.expiry} className="font-mono text-xs text-[color:var(--wf-text)]" />
            </div>
        </div>
    );
}

function DuviriCircuitPanel({ cycle }: { cycle: DuviriCycle }) {
    const normalGroup = cycle.choices.find((g) => g.category === "normal" || g.categoryKey?.includes("NORMAL"));
    const hardGroup   = cycle.choices.find((g) => g.category === "hard"   || g.categoryKey?.includes("HARD"));

    return (
        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 px-2.5 py-2 space-y-2">
            {normalGroup && (
                <div>
                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mb-1">Normal — Warframe picks</div>
                    <div className="flex flex-wrap gap-1.5">
                        {normalGroup.choices.map((name, i) => {
                            const resolved = resolveCatalogEntry(name);
                            return (
                                <span key={i} className="inline-flex items-center gap-1 rounded-full border border-blue-700/50 bg-blue-950/30 py-0.5 pl-0.5 pr-2 text-[10px] font-medium text-blue-300">
                                    <CatalogThumb catalogId={resolved?.catalogId} name={name} entityKind="item" size="xs" />
                                    <span>{name}</span>
                                </span>
                            );
                        })}
                    </div>
                </div>
            )}
            {hardGroup && (
                <div>
                    <div className="text-[10px] text-red-400/70 mb-1">Steel Path — Incarnon picks</div>
                    <div className="flex flex-wrap gap-1.5">
                        {hardGroup.choices.map((name, i) => {
                            const incarnonName = /incarnon/i.test(name) ? name : `${name} Incarnon Genesis`;
                            const resolved = resolveCatalogEntry(incarnonName) ?? resolveCatalogEntry(name);
                            return (
                                <span key={i} className="inline-flex items-center gap-1 rounded-full border border-red-700/50 bg-red-950/20 py-0.5 pl-0.5 pr-2 text-[10px] font-medium text-red-300">
                                    <CatalogThumb catalogId={resolved?.catalogId} name={incarnonName} entityKind="item" size="xs" />
                                    <span>{name}</span>
                                </span>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── 1999 Calendar modal ────────────────────────────────────────────────────────

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const CAL_META: Record<string, { dot: string; label: string; textColor: string }> = {
    "To Do":      { dot: "bg-sky-400",    label: "To Do",      textColor: "text-sky-300"    },
    "Big Prize!": { dot: "bg-amber-400",  label: "Big Prize!", textColor: "text-amber-300"  },
    "Override":   { dot: "bg-violet-400", label: "Override",   textColor: "text-violet-300" },
    "Birthday":   { dot: "bg-pink-400",   label: "Birthday",   textColor: "text-pink-300"   },
};

type CalEntry = { dayIndex: number; date: Date; events: CalendarEvent[] };
type MonthGroup = { key: string; label: string; startDow: number; daysInMonth: number; entries: Map<number, CalEntry> };

function parseCalDate(dateStr: string): Date | null {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? null : d;
}

function groupCalendarByMonth(days: Calendar["days"]): MonthGroup[] {
    const groups = new Map<string, MonthGroup>();
    days.forEach((day, idx) => {
        const d = parseCalDate(day.date);
        if (!d) return;
        const year = d.getUTCFullYear();
        const month = d.getUTCMonth();
        const key = `${year}-${String(month + 1).padStart(2, "0")}`;
        if (!groups.has(key)) {
            const firstOfMonth = new Date(Date.UTC(year, month, 1));
            const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
            const label = firstOfMonth.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
            groups.set(key, { key, label, startDow: firstOfMonth.getUTCDay(), daysInMonth, entries: new Map() });
        }
        groups.get(key)!.entries.set(d.getUTCDate(), { dayIndex: idx, date: d, events: Array.isArray(day.events) ? day.events : [] });
    });
    return Array.from(groups.values()).sort((a, b) => a.key.localeCompare(b.key));
}

function CalEventCard({ ev, done, onToggle }: { ev: CalendarEvent; done: boolean; onToggle: () => void }) {
    useCatalogMediaManifestReady(Boolean(ev.reward));
    const meta = CAL_META[ev.type];
    if (ev.type === "Birthday") {
        return (
            <div className="rounded-lg border border-pink-900/40 bg-pink-950/20 px-3 py-2.5 flex items-center gap-2.5">
                <span className="text-xl leading-none">🎂</span>
                <div className="text-sm text-pink-200 font-medium">{ev.title}</div>
            </div>
        );
    }
    const rewardThumb = (() => {
        if (!ev.reward || ev.type === "Override") return null;
        const candidate = resolveWorldStateRewardThumb(ev.reward);
        if (!candidate) return null;
        if (candidate.catalogId) return candidate;
        const media = resolveCatalogMediaEntry({ name: candidate.name });
        return media.status === "resolved" || media.status === "spoiler_concealed" ? candidate : null;
    })();
    return (
        <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/60 px-3 py-2.5">
            <div className="flex items-center gap-1.5 mb-1.5">
                <div className={`w-2 h-2 rounded-full shrink-0 ${meta?.dot ?? "bg-[color:var(--wf-text-disabled)]"}`} />
                <div className={`text-xs font-semibold ${meta?.textColor ?? "text-[color:var(--wf-text-muted)]"}`}>{meta?.label ?? (ev.type || "Event")}</div>
            </div>
            {ev.title && <div className="text-sm text-[color:var(--wf-text)] font-medium leading-snug">{ev.title}</div>}
            {ev.description && <div className="text-xs text-[color:var(--wf-text-muted)] mt-1 leading-snug">{ev.description}</div>}
            {ev.reward && (
                <div className="mt-2 flex items-center gap-1.5">
                    <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">Reward:</span>
                    {rewardThumb ? (
                        <CatalogThumb catalogId={rewardThumb.catalogId} name={rewardThumb.name} size="xs" />
                    ) : null}
                    <span className="min-w-0 break-words text-[10px] font-medium text-amber-300">{ev.reward}</span>
                </div>
            )}
            {ev.standing && (
                <div className="mt-1 text-[10px] text-cyan-300">Standing: {ev.standing}</div>
            )}
            {(ev.type === "To Do" || ev.type === "Big Prize!") && (
                <button
                    type="button"
                    onClick={onToggle}
                    className={`mt-2 rounded border px-1.5 py-0.5 text-[10px] transition-colors ${done
                        ? "border-emerald-700/50 bg-emerald-950/20 text-emerald-300"
                        : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)]"}`}
                >
                    {done ? "✓ Done" : "To Do"}
                </button>
            )}
        </div>
    );
}


function CalendarModal({ calendar, onClose, doneActivityInstances, onToggleActivity }: {
    calendar: Calendar;
    onClose: () => void;
    doneActivityInstances: string[];
    onToggleActivity: (key: string, done: boolean) => void;
}) {
    const [selectedEntry, setSelectedEntry] = useState<CalEntry | null>(null);
    const months = useMemo(() => groupCalendarByMonth(calendar.days ?? []), [calendar.days]);
    const todayDayIndex = calendar.currentDay !== undefined ? Number(calendar.currentDay) : -1;
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);
    useAccessibleDialog({
        isOpen: true,
        onClose,
        dialogRef,
        initialFocusRef: closeButtonRef,
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
            <div className="absolute inset-0 bg-[color:var(--wf-backdrop)] backdrop-blur-sm" aria-hidden="true" />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label="1999 Calendar"
                tabIndex={-1}
                className="relative z-10 rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)] max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden focus:outline-none"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b border-[color:var(--wf-border-subtle)] sticky top-0 bg-[color:var(--wf-surface-dialog)] z-10">
                    <div>
                        <div className="text-base font-semibold text-[color:var(--wf-text-strong)]">1999 Calendar</div>
                        {(calendar.season || typeof calendar.yearIteration === "number") && (
                            <div className="text-xs text-[color:var(--wf-text-muted)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                {calendar.season && <span>{calendar.season}</span>}
                                {typeof calendar.yearIteration === "number" && (
                                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                                        {calendar.season ? "· " : ""}Year Iteration {calendar.yearIteration}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                    <button
                        ref={closeButtonRef}
                        type="button"
                        onClick={onClose}
                        aria-label="Close 1999 Calendar"
                        className="min-h-11 min-w-11 flex items-center justify-center text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] p-1 rounded-lg hover:bg-[color:var(--wf-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
                            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 sm:gap-5 px-4 sm:px-5 py-2.5 border-b border-[color:var(--wf-border-subtle)]/50 bg-[color:var(--wf-surface-1)]/80">
                    {Object.entries(CAL_META).filter(([key]) => key !== "Birthday").map(([key, meta]) => (
                        <div key={key} className="flex items-center gap-1.5">
                            <div className={`w-2 h-2 rounded-full ${meta.dot}`} />
                            <span className={`text-[11px] ${meta.textColor}`}>{meta.label}</span>
                        </div>
                    ))}
                    <div className="flex items-center gap-1.5">
                        <span className="text-[11px] leading-none">🎂</span>
                        <span className="text-[11px] text-pink-300">Birthday</span>
                    </div>
                    <span className="ml-auto text-[11px] text-[color:var(--wf-text-dim)]">Click a day for details</span>
                </div>

                <div className="flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden">
                    <div className="flex-1 p-5 overflow-y-auto">
                        {calendar.days.length === 0 ? (
                            <div className="text-xs text-[color:var(--wf-text-dim)] text-center py-8">No calendar data available.</div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                                {months.map((month) => (
                                    <div key={month.key}>
                                        <div className="text-sm font-semibold text-[color:var(--wf-text)] mb-3">{month.label}</div>
                                        <div className="grid grid-cols-7 mb-1">
                                            {DOW_LABELS.map((l) => (
                                                <div key={l} className="text-center text-[11px] text-[color:var(--wf-text-dim)] font-medium py-1">{l}</div>
                                            ))}
                                        </div>
                                        <div className="grid grid-cols-7 gap-0.5">
                                            {Array.from({ length: month.startDow }, (_, i) => (
                                                <div key={`blank-${i}`} />
                                            ))}
                                            {Array.from({ length: month.daysInMonth }, (_, i) => {
                                                const dayNum = i + 1;
                                                const entry = month.entries.get(dayNum);
                                                const isToday = entry?.dayIndex === todayDayIndex;
                                                const isSelected = selectedEntry != null && selectedEntry.dayIndex === entry?.dayIndex;
                                                const eventKeys = entry ? entry.events.map((ev) => ev.type) : [];
                                                return (
                                                    <button
                                                        key={dayNum}
                                                        type="button"
                                                        onClick={() => entry && setSelectedEntry(isSelected ? null : entry)}
                                                        disabled={!entry}
                                                        className={[
                                                            "relative flex flex-col items-center rounded-lg py-1 px-0.5 min-h-[40px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                            entry ? "hover:bg-[color:var(--wf-hover)] cursor-pointer" : "cursor-default",
                                                            isToday ? "ring-1 ring-[color:var(--wf-accent-primary)]/60 bg-[color:var(--wf-surface-strong)]" : "",
                                                            isSelected ? "bg-[color:var(--wf-selection)] ring-1 ring-[color:var(--wf-border-strong)]" : "",
                                                        ].join(" ")}
                                                    >
                                                        <span className={`text-[11px] font-medium ${isToday ? "text-blue-300" : entry ? "text-[color:var(--wf-text)]" : "text-[color:var(--wf-text-disabled)]"}`}>
                                                            {dayNum}
                                                        </span>
                                                        {eventKeys.length > 0 && (
                                                            <div className="flex gap-0.5 mt-0.5 flex-wrap justify-center">
                                                                {eventKeys.map((k, ki) =>
                                                                    k === "Birthday"
                                                                        ? <span key={ki} className="text-[11px] leading-none">🎂</span>
                                                                        : <div key={ki} className={`w-1.5 h-1.5 rounded-full ${CAL_META[k]?.dot ?? "bg-[color:var(--wf-text-disabled)]"}`} />
                                                                )}
                                                            </div>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className={[
                        "md:w-72 shrink-0 overflow-y-auto border-[color:var(--wf-border-subtle)]",
                        selectedEntry ? "block border-t md:border-t-0 md:border-l" : "hidden md:flex md:border-l",
                    ].join(" ")}>
                        {selectedEntry ? (
                            <div className="p-4">
                                <div className="text-xs font-medium text-[color:var(--wf-text-muted)] mb-3">
                                    {selectedEntry.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}
                                </div>
                                <div className="space-y-2">
                                    {selectedEntry.events.map((ev, i) => {
                                        const scopedKey = calendarEventCompletionKey(calendar, selectedEntry.dayIndex, i);
                                        const isDone = doneActivityInstances.includes(scopedKey);
                                        return (
                                            <CalEventCard
                                                key={i}
                                                ev={ev}
                                                done={isDone}
                                                onToggle={() => onToggleActivity(scopedKey, !isDone)}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 flex items-center justify-center text-xs text-[color:var(--wf-text-dim)] p-6 text-center">
                                Click a day to see event details
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function PulseRailContent({
    data,
    now,
    descendiaRotation,
    onOpenFullDescendia,
}: {
    data: WorldStateData;
    now: number;
    descendiaRotation: NormalizedDescendiaRotation | null;
    onOpenFullDescendia: (floorIndex?: number) => void;
}) {
    const [calendarOpen, setCalendarOpen] = useState(false);
    const [circuitOpen, setCircuitOpen] = useState(false);
    const [baroScheduleOpen, setBaroScheduleOpen] = useState(false);
    const [showAllBaroStops, setShowAllBaroStops] = useState(false);
    const [steelPathCalendarOpen, setSteelPathCalendarOpen] = useState(false);
    const [steelPathRewardFilter, setSteelPathRewardFilter] = useState("");
    const [steelPathShowEvergreens, setSteelPathShowEvergreens] = useState(true);
    const [showAllConclave, setShowAllConclave] = useState(false);
    const [showAllNews, setShowAllNews] = useState(false);
    const [sortieExpanded, setSortieExpanded] = useState(false);
    const [archonExpanded, setArchonExpanded] = useState(false);
    const [expandedArchs, setExpandedArchs] = useState<Record<string, boolean>>({});
    const doneActivityInstances = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_COMPLETION_IDS);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const sortieKey = data.sortie ? sortieCompletionKey(data.sortie) : null;
    const archonHuntKey = data.archonHunt ? archonHuntCompletionKey(data.archonHunt) : null;
    const arbitrationKey = data.arbitration ? arbitrationCompletionKey(data.arbitration) : null;
    const sortieDone = !!sortieKey && doneActivityInstances.includes(sortieKey);
    const archonHuntDone = !!archonHuntKey && doneActivityInstances.includes(archonHuntKey);
    const arbitrationDone = !!arbitrationKey && doneActivityInstances.includes(arbitrationKey);

    const cycles: Array<{ name: string; cycle: WsCycle; nextLabel: string }> = [
        data.cetusCycle   && { name: "Cetus",         cycle: data.cetusCycle,   nextLabel: data.cetusCycle.state   === "day"  ? "Night" : "Day"  },
        data.vallisCycle  && { name: "Orb Vallis",    cycle: data.vallisCycle,  nextLabel: data.vallisCycle.state  === "warm" ? "Cold"  : "Warm" },
        data.cambionCycle && { name: "Cambion Drift", cycle: data.cambionCycle, nextLabel: data.cambionCycle.state === "fass" ? "Vome"  : "Fass" },
        data.zarimanCycle && { name: "Zariman",       cycle: data.zarimanCycle, nextLabel: "Next" },
        data.earthCycle   && { name: "Earth",         cycle: data.earthCycle,   nextLabel: data.earthCycle.state   === "day"  ? "Night" : "Day"  },
    ].filter(Boolean) as Array<{ name: string; cycle: WsCycle; nextLabel: string }>;

    const baroWindow = getCurrentOrNextVoidTrader(data.voidTraders, now);
    const baro = baroWindow?.trader ?? data.voidTrader;
    const baroActive = baroWindow ? baroWindow.active : (baro ? isWorldStateEntryActive(baro, now) : false);
    const varziaActive = data.vaultTrader ? isWorldStateEntryActive(data.vaultTrader, now) : false;
    const baroDue = baro && !baroActive && new Date(baro.activation).getTime() > now;

    const cp = data.constructionProgress;
    const activeArchs = data.archimedeas.filter((a) =>
        isWorldStateEntryActive({ expiry: a.endDate, expired: a.expired }, now),
    );
    const activeKuva = data.kuva.filter((mission) => isWorldStateEntryActive(mission, now));
    const kuvaFloodCount = activeKuva.filter((mission) => mission.isFlood).length;
    const activeSyndicates = data.syndicateMissions.filter((m) => isWorldStateEntryActive(m, now) && (m.jobs.length > 0 || m.nodes.length > 0));
    const initiative = worldStateRecord(data.clanWeeklyInitiative);
    const initiativeRewards = recordList(initiative?.rewwards ?? initiative?.rewards);
    const faceoff = worldStateRecord(data.faceoffBonus);
    const conclave = data.conclaveChallenges.filter((challenge) => isWorldStateEntryActive(challenge, now));
    const sortedConclave = useMemo(() => {
        const rank = (entry: WorldStateRecord) => {
            const cls = classifyConclaveCategory(entry);
            return cls.group === "daily" ? 0 : cls.isRoot ? 1 : cls.group === "weekly" ? 2 : 3;
        };
        return conclave.slice().sort((a, b) => rank(a) - rank(b));
    }, [conclave]);
    const currentDeals = data.dailyDeals.filter((deal) => isWorldStateEntryActive(deal, now));
    const currentGlobalUpgrades = data.globalUpgrades.filter((upgrade) => isWorldStateEntryActive(upgrade, now));
    const sentientActive = !!(data.sentientOutposts && isWorldStateEntryActive(data.sentientOutposts, now));

    const hasPriorityMissions = Boolean(
        (data.sortie && isWorldStateEntryActive(data.sortie, now))
        || (data.archonHunt && isWorldStateEntryActive(data.archonHunt, now))
        || (data.arbitration && isWorldStateEntryActive(data.arbitration, now))
        || activeArchs.length > 0,
    );
    const hasSpecialRotations = Boolean(initiative || faceoff || conclave.length > 0);
    const hasNews = Boolean(data.news.length > 0 || (data.kinepage && typeof data.kinepage.message === "string"));
    const hasSecondary = activeKuva.length > 0 || activeSyndicates.length > 0 || hasSpecialRotations || hasNews;

    return (
        <div className="space-y-3">
            {calendarOpen && data.calendar && (
                <CalendarModal
                    calendar={data.calendar}
                    onClose={() => setCalendarOpen(false)}
                    doneActivityInstances={doneActivityInstances}
                    onToggleActivity={setWorldStateActivityInstanceDone}
                />
            )}

            {/* Open-world cycles — compact 2-col grid */}
            <section className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Open-World Cycles</h2>
                    {data.calendar && (
                        <button
                            type="button"
                            onClick={() => setCalendarOpen(true)}
                            className="inline-flex items-center gap-1 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text)] transition-colors"
                            title="1999 Calendar"
                        >
                            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                            </svg>
                            1999 Calendar
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                    {cycles.map(({ name, cycle, nextLabel }) => {
                        const vis = getVisual(cycle.state);
                        return (
                            <div
                                key={name}
                                className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5"
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">{name}</span>
                                    <span className="shrink-0 text-[9px] text-[color:var(--wf-text-disabled)]">→ {nextLabel}</span>
                                </div>
                                <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
                                    <span className="min-w-0 flex items-center gap-1.5">
                                        <span className={["w-1.5 h-1.5 rounded-full shrink-0", vis.dot].join(" ")} />
                                        <span className={["truncate text-xs font-semibold", vis.color].join(" ")}>{vis.label}</span>
                                    </span>
                                    <LiveCountdown expiry={cycle.expiry} className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text)]" />
                                </div>
                            </div>
                        );
                    })}

                    {data.duviriCycle && (() => {
                        const vis = getVisual(data.duviriCycle.state);
                        return (
                            <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                                <div className="flex items-center justify-between gap-1">
                                    <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">Duviri</span>
                                    {data.duviriCycle.choices.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setCircuitOpen((v) => !v)}
                                            aria-expanded={circuitOpen}
                                            className="shrink-0 text-[10px] font-medium text-violet-400 hover:text-violet-300 transition-colors"
                                        >
                                            Circuit {circuitOpen ? "▾" : "▸"}
                                        </button>
                                    )}
                                </div>
                                <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
                                    <span className="min-w-0 flex items-center gap-1.5">
                                        <span className={["w-1.5 h-1.5 rounded-full shrink-0", vis.dot].join(" ")} />
                                        <span className={["truncate text-xs font-semibold", vis.color].join(" ")}>{vis.label}</span>
                                    </span>
                                    <LiveCountdown expiry={data.duviriCycle.expiry} className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text)]" />
                                </div>
                            </div>
                        );
                    })()}

                    {circuitOpen && data.duviriCycle && data.duviriCycle.choices.length > 0 && (
                        <DuviriCircuitPanel cycle={data.duviriCycle} />
                    )}
                </div>

                {data.simaris && data.simaris.target && (
                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5">
                            <span className={["w-1.5 h-1.5 rounded-full shrink-0", data.simaris.isTargetActive ? "bg-green-400" : "bg-[color:var(--wf-text-disabled)]"].join(" ")} />
                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">Simaris:</span>
                            <span className={["truncate text-xs font-semibold", data.simaris.isTargetActive ? "text-green-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                {data.simaris.target}
                            </span>
                        </div>
                        <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">
                            {data.simaris.isTargetActive ? "Active" : "Onslaught"}
                        </span>
                    </div>
                )}
            </section>

            {/* Active global boosters & Sentient Outpost (only rendered when live) */}
            {(currentGlobalUpgrades.length > 0 || sentientActive) && (
                <section className="space-y-1.5">
                    {currentGlobalUpgrades.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {currentGlobalUpgrades.map((g, i) => (
                                <div key={i} className="inline-flex items-center gap-2 rounded-lg border border-green-800/40 bg-green-950/20 px-2.5 py-1">
                                    <span className="text-[11px] font-semibold text-green-300">{g.desc || `${g.operationSymbol}${g.upgradeOperationValue} ${g.upgrade}`}</span>
                                    {g.expiry && <LiveCountdown expiry={g.expiry} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />}
                                </div>
                            ))}
                        </div>
                    )}
                    {sentientActive && data.sentientOutposts && (
                        <div id="sentient-outpost" className="rounded-lg border border-rose-800/50 bg-rose-950/20 px-2.5 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[11px] font-semibold text-rose-300">● Sentient Outpost</span>
                            {data.sentientOutposts.mission && (
                                <span className="text-[11px] text-[color:var(--wf-text)] truncate">
                                    {data.sentientOutposts.mission.type} · {data.sentientOutposts.mission.node}
                                </span>
                            )}
                            {data.sentientOutposts.expiry && (
                                <LiveCountdown expiry={data.sentientOutposts.expiry} className="ml-auto font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* Priority Missions — single unified container */}
            {hasPriorityMissions && (
                <section className="space-y-1.5">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Priority Missions</h2>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 divide-y divide-[color:var(--wf-border-subtle)]/60 overflow-hidden">
                        {/* Daily Sortie */}
                        {data.sortie && isWorldStateEntryActive(data.sortie, now) && (
                            sortieDone ? (
                                <CompletedActivitySummary
                                    embedded
                                    label="Daily Sortie"
                                    expiry={data.sortie.expiry}
                                    expiryLabel="Resets"
                                    onUndo={() => { if (sortieKey) setWorldStateActivityInstanceDone(sortieKey, false); }}
                                />
                            ) : (
                                <div className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Sortie</span>
                                            <span className={["truncate text-xs font-semibold", FACTION_COLORS[data.sortie.faction] ?? "text-[color:var(--wf-text)]"].join(" ")}>
                                                {data.sortie.boss}
                                            </span>
                                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-muted)]">{data.sortie.faction}</span>
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1.5">
                                            <LiveCountdown expiry={data.sortie.expiry} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            {sortieKey && (
                                                <WorldStateCompletionButton
                                                    done={false}
                                                    label="Daily Sortie"
                                                    onToggle={() => setWorldStateActivityInstanceDone(sortieKey, true)}
                                                    compact
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                                {data.sortie.variants.map((v) => v.missionType).join(" · ")}
                                            </span>
                                            {data.sortie.rewardPool && (
                                                <span className="shrink-0 rounded-full border border-amber-700/50 bg-amber-950/30 px-1.5 py-px text-[9px] text-amber-300">
                                                    {data.sortie.rewardPool}
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setSortieExpanded((v) => !v)}
                                            aria-expanded={sortieExpanded}
                                            className="shrink-0 text-[10px] font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                        >
                                            {sortieExpanded ? "Hide ▾" : "Missions ▸"}
                                        </button>
                                    </div>
                                    {sortieExpanded && (
                                        <div className="mt-2 space-y-1.5 border-t border-[color:var(--wf-border-subtle)]/50 pt-2">
                                            {data.sortie.variants.map((v, i) => (
                                                <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)]/80 bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <div className="text-[11px] font-medium text-[color:var(--wf-text)]">{i + 1}. {v.missionType}</div>
                                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{v.node}</div>
                                                        </div>
                                                        {v.modifier && (
                                                            <span className="shrink-0 rounded-full border border-orange-700/50 bg-orange-950/20 px-1.5 py-px text-[9px] text-orange-300">
                                                                {v.modifier}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {v.modifierDescription && (
                                                        <div className="mt-1 text-[10px] leading-snug text-[color:var(--wf-text-muted)]">
                                                            {v.modifierDescription}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )
                        )}

                        {/* Weekly Archon Hunt */}
                        {data.archonHunt && isWorldStateEntryActive(data.archonHunt, now) && (
                            archonHuntDone ? (
                                <CompletedActivitySummary
                                    embedded
                                    label="Weekly Archon Hunt"
                                    expiry={data.archonHunt.expiry}
                                    expiryLabel="Resets"
                                    onUndo={() => { if (archonHuntKey) setWorldStateActivityInstanceDone(archonHuntKey, false); }}
                                />
                            ) : (
                                <div className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Archon</span>
                                            <span className={["truncate text-xs font-semibold", FACTION_COLORS[data.archonHunt.faction] ?? "text-[color:var(--wf-text)]"].join(" ")}>
                                                {data.archonHunt.boss}
                                            </span>
                                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-muted)]">{data.archonHunt.faction}</span>
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1.5">
                                            <LiveCountdown expiry={data.archonHunt.expiry} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            {archonHuntKey && (
                                                <WorldStateCompletionButton
                                                    done={false}
                                                    label="Weekly Archon Hunt"
                                                    onToggle={() => setWorldStateActivityInstanceDone(archonHuntKey, true)}
                                                    compact
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2">
                                        <span className="min-w-0 truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                            {data.archonHunt.missions.map((m) => m.type).join(" · ")}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setArchonExpanded((v) => !v)}
                                            aria-expanded={archonExpanded}
                                            className="shrink-0 text-[10px] font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                        >
                                            {archonExpanded ? "Hide ▾" : "Missions ▸"}
                                        </button>
                                    </div>
                                    {archonExpanded && (
                                        <div className="mt-2 space-y-1 border-t border-[color:var(--wf-border-subtle)]/50 pt-2">
                                            {data.archonHunt.missions.map((m, i) => (
                                                <div key={i} className="flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)]/80 bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-1.5">
                                                    <span className="w-4 h-4 shrink-0 rounded-full bg-[color:var(--wf-surface-strong)] border border-[color:var(--wf-border-subtle)] flex items-center justify-center text-[9px] font-bold text-[color:var(--wf-text-muted)]">
                                                        {i + 1}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="text-[11px] font-medium text-[color:var(--wf-text)]">{m.type}</div>
                                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{m.node}</div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )
                        )}

                        {/* Arbitration */}
                        {data.arbitration && isWorldStateEntryActive(data.arbitration, now) && (
                            arbitrationDone ? (
                                <CompletedActivitySummary
                                    embedded
                                    label="Arbitration"
                                    expiry={data.arbitration.expiry}
                                    expiryLabel="Rotates"
                                    onUndo={() => { if (arbitrationKey) setWorldStateActivityInstanceDone(arbitrationKey, false); }}
                                />
                            ) : (
                                <div className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Arbi</span>
                                            <span className="truncate text-xs font-semibold text-[color:var(--wf-text)]">{data.arbitration.type}</span>
                                            {data.arbitration.isSteel && (
                                                <span className="shrink-0 rounded-full border border-red-700/50 bg-red-950/20 px-1.5 py-px text-[9px] font-bold text-red-300">SP</span>
                                            )}
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1.5">
                                            <LiveCountdown expiry={data.arbitration.expiry} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            {arbitrationKey && (
                                                <WorldStateCompletionButton
                                                    done={false}
                                                    label="Arbitration"
                                                    onToggle={() => setWorldStateActivityInstanceDone(arbitrationKey, true)}
                                                    compact
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                                        <span className="truncate text-[color:var(--wf-text-dim)]">{data.arbitration.node}</span>
                                        <span className="text-[color:var(--wf-text-disabled)]">·</span>
                                        <span className={["shrink-0 font-medium", FACTION_COLORS[data.arbitration.enemy] ?? "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                            {data.arbitration.enemy}
                                        </span>
                                    </div>
                                </div>
                            )
                        )}

                        {/* Archimedeas — concise summaries with inline detail expand */}
                        {activeArchs.map((arch) => (
                            <ArchimedeaSummaryRow
                                key={arch.id}
                                arch={arch}
                                isOpen={!!expandedArchs[arch.id]}
                                onToggleOpen={() => setExpandedArchs((prev) => ({ ...prev, [arch.id]: !prev[arch.id] }))}
                            />
                        ))}
                    </div>
                </section>
            )}

            {descendiaRotation && (
                <section className="space-y-1.5">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">The Descendia</h2>
                    <DescendiaPulseSummaryCard
                        rotation={descendiaRotation}
                        onOpenFullDescendia={onOpenFullDescendia}
                    />
                </section>
            )}

            <section className="space-y-1.5">
                <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Traders & Status</h2>
                <div className="grid grid-cols-2 gap-1.5">
                    {baro && (
                        <div className={[
                            "min-w-0 rounded-lg border px-2.5 py-1.5",
                            baroActive
                                ? "border-[color:var(--wf-warning)]/60 bg-[color:var(--wf-warning-soft)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35",
                        ].join(" ")}>
                            <div className="flex items-center justify-between gap-1">
                                <span className="truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                    {baro.character || "Baro Ki'Teer"}
                                    {data.voidTraders.length > 1 ? ` (${data.voidTraders.length})` : ""}
                                </span>
                                <span className={["shrink-0 text-[11px] font-semibold", baroActive ? "text-[color:var(--wf-warning)]" : "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                    {baroActive ? "● Here" : "○ Away"}
                                </span>
                            </div>
                            <div className="mt-0.5 truncate text-xs text-[color:var(--wf-text)]">
                                {baro.location || "Relay"}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-[color:var(--wf-text-dim)]">
                                <span className="truncate">
                                    {baroActive
                                        ? <>Leaves <LiveCountdown expiry={baro.expiry} className="font-mono text-[color:var(--wf-text)]" /></>
                                        : baroDue
                                            ? <>In <LiveCountdown expiry={baro.activation} className="font-mono text-[color:var(--wf-text)]" /></>
                                            : "Scheduled"}
                                </span>
                                {baroActive && baro.inventory.length > 0 && (
                                    <span className="shrink-0 text-[color:var(--wf-warning)] font-medium">{baro.inventory.length}</span>
                                )}
                                {baro.schedule.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setBaroScheduleOpen((v) => !v)}
                                        aria-expanded={baroScheduleOpen}
                                        className="shrink-0 rounded px-1 text-[11px] font-medium text-[color:var(--wf-warning)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        {baroScheduleOpen ? "Stops ▾" : `Stops (${baro.schedule.length}) ▸`}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {data.vaultTrader && (
                        <div className={[
                            "min-w-0 rounded-lg border px-2.5 py-1.5",
                            varziaActive
                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35",
                        ].join(" ")}>
                            <div className="flex items-center justify-between gap-1">
                                <span className="truncate text-[11px] text-[color:var(--wf-text-dim)]">Varzia</span>
                                <span className={["shrink-0 text-[11px] font-semibold", varziaActive ? "text-[color:var(--wf-accent-text)]" : "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                    {varziaActive ? "● Active" : "○ Off"}
                                </span>
                            </div>
                            <div className="mt-0.5 truncate text-xs text-[color:var(--wf-text)]">
                                {data.vaultTrader.location || "Prime Resurgence"}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                {varziaActive && data.vaultTrader.expiry
                                    ? <>Ends <LiveCountdown expiry={data.vaultTrader.expiry} className="font-mono text-[color:var(--wf-text)]" /></>
                                    : data.vaultTrader.activation && new Date(data.vaultTrader.activation).getTime() > now
                                        ? <>Next <LiveCountdown expiry={data.vaultTrader.activation} className="font-mono text-[color:var(--wf-text)]" /></>
                                        : "Resurgence"}
                            </div>
                        </div>
                    )}

                    {baroScheduleOpen && baro && baro.schedule.length > 0 && (() => {
                        const visibleStops = showAllBaroStops ? baro.schedule : baro.schedule.slice(0, 3);
                        return (
                            <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/45 px-2.5 py-2 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="text-[11px] font-semibold text-[color:var(--wf-text-strong)]">
                                        Upcoming Baro Stops ({baro.schedule.length})
                                    </div>
                                </div>
                                {visibleStops.map((s, i) => (
                                    <div key={`${s.expiry}:${s.item}:${i}`} className="flex items-center justify-between gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                                        <span className="truncate text-[color:var(--wf-text)]">{s.item || "Scheduled visit"}</span>
                                        <LiveCountdown expiry={s.expiry} className="shrink-0 font-mono text-[color:var(--wf-text-muted)]" />
                                    </div>
                                ))}
                                {baro.schedule.length > 3 && (
                                    <button
                                        type="button"
                                        aria-expanded={showAllBaroStops}
                                        onClick={() => setShowAllBaroStops((v) => !v)}
                                        className="mt-1 inline-flex min-h-11 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7"
                                    >
                                        {showAllBaroStops ? "Show fewer" : `Show all ${baro.schedule.length} stops`}
                                    </button>
                                )}
                            </div>
                        );
                    })()}

                    {data.steelPath && (data.steelPath.currentReward || data.steelPath.rotation.length > 0 || data.steelPath.evergreens.length > 0) && (!data.steelPath.expiry || isWorldStateEntryActive({ expiry: data.steelPath.expiry }, now)) && (() => {
                        const sp = data.steelPath;
                        const hasCalendarDetails = sp.rotation.length > 0 || sp.evergreens.length > 0;
                        const currentThumb = sp.currentReward ? resolveWorldStateRewardThumb(sp.currentReward.name) : null;
                        return (
                            <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                                <div className="text-[11px] text-[color:var(--wf-text-dim)]">Steel Path Honor</div>
                                <div className="mt-1 flex min-w-0 items-center gap-2">
                                    {currentThumb ? (
                                        <CatalogThumb catalogId={currentThumb.catalogId} name={currentThumb.name} size="md" />
                                    ) : null}
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                            {sp.currentReward?.name ?? "Weekly Rotation"}
                                        </div>
                                        <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-[color:var(--wf-text-dim)]">
                                            {sp.currentReward ? <span className="shrink-0">{sp.currentReward.cost} SE</span> : <span />}
                                            {sp.expiry && <LiveCountdown expiry={sp.expiry} className="shrink-0 font-mono text-[color:var(--wf-text)]" />}
                                        </div>
                                    </div>
                                </div>
                                {hasCalendarDetails && (
                                    <button
                                        type="button"
                                        aria-expanded={steelPathCalendarOpen}
                                        onClick={() => setSteelPathCalendarOpen((v) => !v)}
                                        className="mt-1 inline-flex min-h-8 items-center text-left text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-6"
                                    >
                                        {steelPathCalendarOpen ? "Hide 8-week rotation ▾" : "8-week rotation & evergreens ▸"}
                                    </button>
                                )}
                            </div>
                        );
                    })()}

                    {data.nightwave && (
                        <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                            <div className="text-[11px] text-[color:var(--wf-text-dim)]">Nightwave</div>
                            <div className="mt-0.5 truncate text-xs font-semibold text-[color:var(--wf-info)]">
                                Season {data.nightwave.season}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-[color:var(--wf-text-dim)]">
                                {data.officialFallback ? "Last saved · read-only" : (
                                    <>
                                        <span className="shrink-0">{getCurrentNightwaveChallenges(data.nightwave, now).length} acts</span>
                                        <LiveCountdown expiry={data.nightwave.expiry} className="shrink-0 font-mono text-[color:var(--wf-text)]" />
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    {steelPathCalendarOpen && data.steelPath && (data.steelPath.rotation.length > 0 || data.steelPath.evergreens.length > 0) && (() => {
                        const sp = data.steelPath;
                        const rotation = sp.rotation;
                        const currentName = sp.currentReward?.name.trim().toLowerCase() ?? "";
                        const currentIndex = currentName
                            ? rotation.findIndex((item) => item.name.trim().toLowerCase() === currentName)
                            : -1;
                        const orderedRotation = currentIndex >= 0
                            ? rotation.map((_, offset) => ({
                                entry: rotation[(currentIndex + offset) % rotation.length]!,
                                offset,
                            }))
                            : rotation.map((entry, offset) => ({ entry, offset }));
                        const normalizedSpQuery = steelPathRewardFilter.trim().toLowerCase();
                        const visibleRotation = normalizedSpQuery
                            ? orderedRotation.filter(({ entry }) => entry.name.toLowerCase().includes(normalizedSpQuery))
                            : orderedRotation;
                        const visibleEvergreens = normalizedSpQuery
                            ? sp.evergreens.filter((item) => item.name.toLowerCase().includes(normalizedSpQuery))
                            : sp.evergreens;
                        const currentExpiryMs = sp.expiry ? Date.parse(sp.expiry) : NaN;
                        const weekMs = 7 * 24 * 60 * 60 * 1000;
                        return (
                            <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/45 px-2.5 py-2 space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <input
                                        type="search"
                                        aria-label="8-Week Rotation Reward Filter"
                                        placeholder="Filter Teshin Honors (e.g. Umbra)…"
                                        value={steelPathRewardFilter}
                                        onChange={(e) => setSteelPathRewardFilter(e.target.value)}
                                        className="min-w-0 flex-1 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[11px] text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    />
                                    {sp.evergreens.length > 0 && (
                                        <button
                                            type="button"
                                            aria-pressed={steelPathShowEvergreens}
                                            onClick={() => setSteelPathShowEvergreens((v) => !v)}
                                            className="shrink-0 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[11px] font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            {steelPathShowEvergreens ? "Hide Evergreens" : `Evergreens (${sp.evergreens.length})`}
                                        </button>
                                    )}
                                </div>
                                {orderedRotation.length > 0 && (
                                    <div>
                                        <div className="text-[11px] font-semibold text-[color:var(--wf-text-strong)] mb-1">
                                            Steel Path {orderedRotation.length}-Week Rotation
                                        </div>
                                        {visibleRotation.length > 0 ? (
                                            <ol className="space-y-1">
                                                {visibleRotation.map(({ entry, offset }, idx) => {
                                                    const isCurrent = currentIndex >= 0 && offset === 0;
                                                    const startsMs = currentIndex >= 0 && offset > 0 && Number.isFinite(currentExpiryMs)
                                                        ? currentExpiryMs + (offset - 1) * weekMs
                                                        : NaN;
                                                    const dateLabel = Number.isFinite(startsMs)
                                                        ? new Date(startsMs).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
                                                        : null;
                                                    const rotThumb = resolveWorldStateRewardThumb(entry.name);
                                                    return (
                                                        <li
                                                            key={`${entry.name}:${offset}:${idx}`}
                                                            className={[
                                                                "flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-[11px]",
                                                                isCurrent
                                                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] font-semibold"
                                                                    : "border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-1)]/60 text-[color:var(--wf-text)]",
                                                            ].join(" ")}
                                                        >
                                                            <span className="flex min-w-0 items-center gap-1.5">
                                                                {rotThumb ? (
                                                                    <CatalogThumb catalogId={rotThumb.catalogId} name={rotThumb.name} size="xs" />
                                                                ) : null}
                                                                <span className="truncate">
                                                                    {isCurrent
                                                                        ? "Now · "
                                                                        : currentIndex >= 0
                                                                            ? `+${offset}w${dateLabel ? ` (${dateLabel})` : ""} · `
                                                                            : `W${idx + 1} · `}
                                                                    {entry.name}
                                                                </span>
                                                            </span>
                                                            <span className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                                                {entry.cost} SE
                                                            </span>
                                                        </li>
                                                    );
                                                })}
                                            </ol>
                                        ) : (
                                            <div className="rounded border border-dashed border-[color:var(--wf-border-subtle)] px-2 py-1.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                                No rotation rewards match &ldquo;{steelPathRewardFilter}&rdquo;.
                                            </div>
                                        )}
                                    </div>
                                )}
                                {steelPathShowEvergreens && sp.evergreens.length > 0 && (
                                    <div className="border-t border-[color:var(--wf-border-subtle)]/60 pt-2">
                                        <div className="text-[11px] font-semibold text-[color:var(--wf-text-strong)] mb-1">
                                            Evergreen Offerings ({visibleEvergreens.length}/{sp.evergreens.length})
                                        </div>
                                        {visibleEvergreens.length > 0 ? (
                                            <div className="grid grid-cols-1 gap-1">
                                                {visibleEvergreens.map((item, idx) => {
                                                    const evThumb = resolveWorldStateRewardThumb(item.name);
                                                    return (
                                                        <div
                                                            key={`${item.name}:${idx}`}
                                                            className="flex items-center justify-between gap-2 rounded border border-[color:var(--wf-border-subtle)]/60 bg-[color:var(--wf-surface-1)]/40 px-2 py-1 text-[11px]"
                                                        >
                                                            <span className="flex min-w-0 items-center gap-1.5">
                                                                {evThumb ? (
                                                                    <CatalogThumb catalogId={evThumb.catalogId} name={evThumb.name} size="xs" />
                                                                ) : null}
                                                                <span className="truncate text-[color:var(--wf-text)]">{item.name}</span>
                                                            </span>
                                                            <span className="shrink-0 font-mono text-[color:var(--wf-text-muted)]">{item.cost} SE</span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <div className="rounded border border-dashed border-[color:var(--wf-border-subtle)] px-2 py-1.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                                No evergreen offerings match &ldquo;{steelPathRewardFilter}&rdquo;.
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                    {currentDeals.length > 0 && (
                        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-2 space-y-1.5">
                            <div className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">
                                Darvo Daily {currentDeals.length === 1 ? "Deal" : `Deals (${currentDeals.length})`}
                            </div>
                            <div className="space-y-1.5">
                                {currentDeals.map((deal, idx) => {
                                    const resolved = resolveCatalogEntry(deal.item, deal.uniqueName);
                                    const owned = isOfferOwned(deal.item, inventory, deal.uniqueName, resolved?.catalogId);
                                    const showOriginal = deal.originalPrice > 0 && deal.originalPrice > deal.salePrice;
                                    return (
                                        <div
                                            key={`${deal.uniqueName || deal.item}:${deal.expiry}:${idx}`}
                                            className={[
                                                "flex items-center gap-2.5",
                                                idx > 0 ? "border-t border-[color:var(--wf-border-subtle)]/60 pt-1.5" : "",
                                            ].filter(Boolean).join(" ")}
                                        >
                                            <CatalogThumb
                                                catalogId={resolved?.catalogId ?? deal.uniqueName}
                                                name={deal.item}
                                                size="md"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                                                        {resolved ? (
                                                            <a
                                                                href={buildSearchDetailHash(resolved.ref)}
                                                                className="truncate text-xs font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                            >
                                                                {deal.item}
                                                            </a>
                                                        ) : (
                                                            <span className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{deal.item}</span>
                                                        )}
                                                        {owned && (
                                                            <span className="rounded border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[11px] font-semibold text-[color:var(--wf-success)]">
                                                                Owned
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="shrink-0 flex items-center gap-1.5 text-[11px]">
                                                        {deal.discount > 0 && (
                                                            <span className="text-[color:var(--wf-success)] font-semibold">{deal.discount}% off</span>
                                                        )}
                                                        {showOriginal && (
                                                            <span className="font-mono text-[color:var(--wf-text-dim)] line-through">
                                                                {deal.originalPrice.toLocaleString()}
                                                            </span>
                                                        )}
                                                        <span className="font-mono font-semibold text-[color:var(--wf-warning)]">
                                                            {deal.salePrice.toLocaleString()} ◈
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                                                    <span>{deal.sold}/{deal.total} sold</span>
                                                    <LiveCountdown expiry={deal.expiry} className="font-mono text-[color:var(--wf-text)]" />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {cp && (
                        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                            <div className="grid grid-cols-2 gap-2.5">
                                {[
                                    { label: "Fomorian", value: cp.fomorianProgress, color: "bg-red-500/60", text: "text-red-400" },
                                    { label: "Razorback", value: cp.razorbackProgress, color: "bg-blue-500/60", text: "text-blue-400" },
                                    ...(parseFloat(cp.unknownProgress) > 0
                                        ? [{ label: "Unknown", value: cp.unknownProgress, color: "bg-[color:var(--wf-text-disabled)]/60", text: "text-[color:var(--wf-text-muted)]" }]
                                        : []),
                                ].map(({ label, value, color, text }) => (
                                    <div key={label} className="min-w-0">
                                        <div className="flex justify-between text-[10px] mb-0.5">
                                            <span className={text}>{label}</span>
                                            <span className="text-[color:var(--wf-text)] font-mono">{parseFloat(value).toFixed(1)}%</span>
                                        </div>
                                        <div className="h-1 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                            <div className={`h-full ${color} rounded-full`} style={{ width: `${Math.min(100, parseFloat(value))}%` }} />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </section>

            {data.questToConquerCancer && (
                <QuestToConquerCancerCard campaign={data.questToConquerCancer} />
            )}

            {/* Secondary Details — collapsible drawers so 1080p stays clutter-free while keeping every feed accessible */}
            {hasSecondary && (
                <section className="space-y-1.5">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Secondary Intel</h2>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/25 divide-y divide-[color:var(--wf-border-subtle)]/60 overflow-hidden">
                        {activeKuva.length > 0 && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors">
                                    <span className="flex items-center gap-1.5 min-w-0">
                                        <span>Kuva Missions</span>
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-px text-[10px] text-[color:var(--wf-text-muted)]">{activeKuva.length}</span>
                                        {kuvaFloodCount > 0 && (
                                            <span className="rounded-full border border-violet-700/50 bg-violet-950/30 px-1.5 py-px text-[9px] font-semibold text-violet-300">
                                                {kuvaFloodCount} Flood
                                            </span>
                                        )}
                                    </span>
                                    <span className="text-[10px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-3 pb-2.5 pt-1 space-y-1.5 border-t border-[color:var(--wf-border-subtle)]/40">
                                    {activeKuva.map((k, i) => (
                                        <div key={i} className={[
                                            "rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2",
                                            k.isFlood ? "border-violet-800/40 bg-violet-950/10" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35",
                                        ].join(" ")}>
                                            <div className="min-w-0">
                                                <div className={["text-[11px] font-medium", k.isFlood ? "text-violet-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                                    {k.isFlood ? "Kuva Flood" : "Kuva Siphon"} · {k.type}
                                                </div>
                                                <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{k.node}</div>
                                            </div>
                                            <LiveCountdown expiry={k.expiry} className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                        </div>
                                    ))}
                                </div>
                            </details>
                        )}

                        {activeSyndicates.length > 0 && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors">
                                    <span className="flex items-center gap-1.5 min-w-0">
                                        <span>Syndicate Bounties</span>
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-px text-[10px] text-[color:var(--wf-text-muted)]">{activeSyndicates.length}</span>
                                    </span>
                                    <span className="text-[10px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-2.5 pb-2.5 pt-2 border-t border-[color:var(--wf-border-subtle)]/40">
                                    <SyndicateBountiesSection missions={data.syndicateMissions} now={now} columns={1} showHeading={false} />
                                </div>
                            </details>
                        )}

                        {hasSpecialRotations && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                                        <span>Weekly & Special Rotations</span>
                                        <span className="truncate text-[11px] font-normal text-[color:var(--wf-text-dim)]">
                                            {[
                                                initiative && "Clan",
                                                faceoff && "Faceoff",
                                                conclave.length > 0 && `Conclave (${conclave.length})`,
                                            ].filter(Boolean).join(" · ")}
                                        </span>
                                    </span>
                                    <span className="text-[11px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-2.5 pb-2.5 pt-2 space-y-2 border-t border-[color:var(--wf-border-subtle)]/40">
                                    {initiative && (
                                        <div className="rounded-lg border border-[color:var(--wf-accent-border)]/50 bg-[color:var(--wf-accent-soft)]/50 px-2.5 py-2">
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">Clan Weekly Initiative</div>
                                                    <div className="text-[11px] text-[color:var(--wf-text-muted)]">Week {String(initiative.week ?? "")} · {String(initiative.bonusRegion ?? "Bonus region")}</div>
                                                </div>
                                                {typeof initiative.expiry === "string" && <LiveCountdown expiry={initiative.expiry} className="font-mono text-[11px] text-[color:var(--wf-text-muted)]" />}
                                            </div>
                                            <ul className="mt-1.5 space-y-1">
                                                {initiativeRewards.map((reward, index) => {
                                                    const rawReward = String(reward.Reward ?? "Reward");
                                                    const rewardDisplay = sourceDisplayName(rawReward);
                                                    const thumb = resolveWorldStateRewardThumb(rewardDisplay, rawReward.startsWith("/Lotus/") ? rawReward : undefined);
                                                    return (
                                                        <li key={`${String(reward.PointThreshold ?? index)}:${rawReward}`} className="flex items-center justify-between gap-2 text-[11px]">
                                                            <span className="shrink-0 text-[color:var(--wf-text-muted)]">{Number(reward.PointThreshold || 0).toLocaleString()} pts</span>
                                                            <span className="flex min-w-0 items-center justify-end gap-1.5 text-right text-[color:var(--wf-text)]">
                                                                {thumb ? (
                                                                    <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                ) : null}
                                                                <span className="truncate">{Number(reward.ItemCount || 1)}× {rewardDisplay}</span>
                                                            </span>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </div>
                                    )}

                                    {faceoff && (
                                        <div className="rounded-lg border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)]/60 px-2.5 py-2">
                                            <div className="text-xs font-semibold text-[color:var(--wf-warning)]">Faceoff Bonus</div>
                                            {isWorldStateEntryActive(faceoff, now) && typeof faceoff.expiry === "string"
                                                ? <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">Active · ends <LiveCountdown expiry={faceoff.expiry} className="font-mono text-[color:var(--wf-text)]" /></div>
                                                : typeof faceoff.next === "string" && <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">Next <LiveCountdown expiry={faceoff.next} className="font-mono text-[color:var(--wf-text)]" /></div>}
                                        </div>
                                    )}

                                    {sortedConclave.length > 0 && (() => {
                                        const visibleConclave = showAllConclave ? sortedConclave : sortedConclave.slice(0, 4);
                                        const dailyCount = sortedConclave.filter((c) => classifyConclaveCategory(c).group === "daily").length;
                                        const weeklyCount = sortedConclave.filter((c) => classifyConclaveCategory(c).group === "weekly").length;
                                        return (
                                            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 px-2.5 py-2">
                                                <div className="flex flex-wrap items-center justify-between gap-1">
                                                    <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                        Conclave Challenges <span className="font-normal text-[color:var(--wf-text-dim)]">({sortedConclave.length})</span>
                                                    </div>
                                                    {(dailyCount > 0 || weeklyCount > 0) && (
                                                        <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                                                            {[dailyCount > 0 && `${dailyCount} Daily`, weeklyCount > 0 && `${weeklyCount} Weekly`].filter(Boolean).join(" · ")}
                                                        </span>
                                                    )}
                                                </div>
                                                <ul className="mt-2 space-y-2">
                                                    {visibleConclave.map((challenge, index) => {
                                                        const cls = classifyConclaveCategory(challenge);
                                                        const mode = typeof challenge.mode === "string" && challenge.mode.trim() && challenge.mode !== "None"
                                                            ? challenge.mode.trim()
                                                            : null;
                                                        const standing = typeof challenge.standing === "number" && challenge.standing > 0 ? challenge.standing : null;
                                                        return (
                                                            <li
                                                                key={String(challenge.id ?? index)}
                                                                className="rounded-md border border-[color:var(--wf-border-subtle)]/70 bg-[color:var(--wf-surface-1)]/50 px-2 py-1.5"
                                                            >
                                                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                                    <div className="flex flex-wrap items-center gap-1">
                                                                        <span className={[
                                                                            "rounded border px-1.5 py-px text-[11px] font-semibold",
                                                                            cls.group === "daily"
                                                                                ? "border-[color:var(--wf-info)]/50 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                                                                                : cls.group === "weekly"
                                                                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text-muted)]",
                                                                        ].join(" ")}>
                                                                            {cls.label}
                                                                        </span>
                                                                        {mode && (
                                                                            <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-px text-[11px] text-[color:var(--wf-text-muted)]">
                                                                                {mode}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {typeof challenge.expiry === "string" && challenge.expiry && (
                                                                        <LiveCountdown expiry={challenge.expiry} className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text-muted)]" />
                                                                    )}
                                                                </div>
                                                                <div className="mt-1 flex items-baseline justify-between gap-2">
                                                                    <div className="text-xs font-medium text-[color:var(--wf-text)]">
                                                                        {String(challenge.title ?? "Challenge")}
                                                                        {typeof challenge.amount === "number" && challenge.amount > 0 ? ` · ${challenge.amount}` : ""}
                                                                    </div>
                                                                    {standing !== null && (
                                                                        <span className="shrink-0 font-mono text-[11px] text-[color:var(--wf-info)]">
                                                                            +{standing.toLocaleString()}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {typeof challenge.description === "string" && challenge.description && (
                                                                    <div className="mt-0.5 text-[11px] leading-snug text-[color:var(--wf-text-dim)]">{challenge.description}</div>
                                                                )}
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                                {sortedConclave.length > 4 && (
                                                    <button
                                                        type="button"
                                                        aria-expanded={showAllConclave}
                                                        onClick={() => setShowAllConclave((v) => !v)}
                                                        className="mt-2 inline-flex min-h-11 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7"
                                                    >
                                                        {showAllConclave ? "Show fewer" : `Show all ${sortedConclave.length} challenges`}
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </details>
                        )}

                        {hasNews && (() => {
                            const visibleNews = showAllNews ? data.news : data.news.slice(0, 5);
                            return (
                                <details className="group">
                                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                                        <span className="flex items-center gap-1.5 min-w-0">
                                            <span className="shrink-0">News & Kinepage</span>
                                            {data.news.length > 0 && (
                                                <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-px text-[11px] text-[color:var(--wf-text-muted)]">{data.news.length}</span>
                                            )}
                                            {data.news[0]?.message && (
                                                <span className="truncate text-[11px] font-normal text-[color:var(--wf-text-dim)]">· {data.news[0].message}</span>
                                            )}
                                        </span>
                                        <span className="shrink-0 text-[11px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                    </summary>
                                    <div className="px-2.5 pb-2.5 pt-2 space-y-1.5 border-t border-[color:var(--wf-border-subtle)]/40">
                                        {data.kinepage && typeof data.kinepage.message === "string" && (
                                            <div className="rounded-lg border border-[color:var(--wf-accent-border)]/50 bg-[color:var(--wf-accent-soft)]/50 px-2.5 py-2">
                                                <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-accent-text)]">Kinepage</div>
                                                <div className="mt-0.5 text-xs text-[color:var(--wf-text)]">{data.kinepage.message}</div>
                                                {typeof data.kinepage.timestamp === "string" && <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-dim)]">{new Date(data.kinepage.timestamp).toLocaleString()}</div>}
                                            </div>
                                        )}
                                        {visibleNews.map((n, i) => {
                                            const inner = (
                                                <>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            {n.update && <span className="rounded border border-[color:var(--wf-info)]/50 bg-[color:var(--wf-info-soft)] px-1.5 py-px text-[11px] font-bold text-[color:var(--wf-info)]">UPDATE</span>}
                                                            {n.primeAccess && <span className="rounded border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] px-1.5 py-px text-[11px] font-bold text-[color:var(--wf-warning)]">PRIME</span>}
                                                            {n.stream && <span className="rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-px text-[11px] font-bold text-[color:var(--wf-accent-text)]">STREAM</span>}
                                                            <span className="text-xs text-[color:var(--wf-text)] group-hover/link:text-[color:var(--wf-text-strong)] truncate">{n.message}</span>
                                                        </div>
                                                        {n.date && <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-dim)]">{new Date(n.date).toLocaleDateString()}</div>}
                                                    </div>
                                                    {n.link && (
                                                        <svg className="w-3.5 h-3.5 shrink-0 text-[color:var(--wf-text-disabled)] group-hover/link:text-[color:var(--wf-text-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
                                                        </svg>
                                                    )}
                                                </>
                                            );
                                            return n.link ? (
                                                <a
                                                    key={n.id || i}
                                                    href={n.link}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5 hover:bg-[color:var(--wf-hover)] transition-colors group/link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                >
                                                    {inner}
                                                </a>
                                            ) : (
                                                <div
                                                    key={n.id || i}
                                                    className="flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5"
                                                >
                                                    {inner}
                                                </div>
                                            );
                                        })}
                                        {data.news.length > 5 && (
                                            <button
                                                type="button"
                                                aria-expanded={showAllNews}
                                                onClick={() => setShowAllNews((v) => !v)}
                                                className="inline-flex min-h-11 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7"
                                            >
                                                {showAllNews ? "Show fewer" : `Show all ${data.news.length} news items`}
                                            </button>
                                        )}
                                    </div>
                                </details>
                            );
                        })()}
                    </div>
                </section>
            )}
        </div>
    );
}

// ── Fissures tab ──────────────────────────────────────────────────────────────

function FissuresTab({ fissures, now, opportunityIndex, matchesOnly }: { fissures: Fissure[]; now: number; opportunityIndex: WorldStateOpportunityIndex; matchesOnly: boolean }) {
    const [tierFilter, setTierFilter] = useState<string>("All");
    const [showSteel,  setShowSteel]  = useState(true);
    const [showStorm,  setShowStorm]  = useState(true);

    const active = fissures.filter((f) => isWorldStateEntryActive(f, now));
    const tiers  = ["All", ...TIER_ORDER.filter((t) => active.some((f) => f.tier === t))];

    const shown = active
        .filter((f) => {
            if (tierFilter !== "All" && f.tier !== tierFilter) return false;
            if (matchesOnly && !opportunityIndex.byFissureId[f.id]) return false;
            if (!showSteel && f.isHard) return false;
            if (!showStorm && f.isStorm) return false;
            return true;
        })
        .sort((a, b) => a.tierNum - b.tierNum || new Date(a.expiry).getTime() - new Date(b.expiry).getTime());

    return (
        <div>
            <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="flex flex-wrap gap-1">
                    {tiers.map((t) => (
                        <button
                            key={t}
                            onClick={() => setTierFilter(t)}
                            className={[
                                "rounded-full border px-2 py-px text-[11px] font-semibold transition-colors",
                                tierFilter === t
                                    ? "bg-[color:var(--wf-selection-text)] text-[color:var(--wf-bg-app)] border-[color:var(--wf-selection-text)]"
                                    : t === "All"
                                        ? "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"
                                        : `${TIER_COLORS[t] ?? "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text)]"} bg-transparent hover:opacity-80`,
                            ].join(" ")}
                        >
                            {t}
                        </button>
                    ))}
                </div>
                <div className="ml-auto flex items-center gap-3">
                    <label className="flex items-center gap-1 cursor-pointer text-[11px] text-[color:var(--wf-text-muted)]">
                        <input type="checkbox" checked={showStorm} onChange={e => setShowStorm(e.target.checked)} className="rounded" />
                        Storm
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer text-[11px] text-[color:var(--wf-text-muted)]">
                        <input type="checkbox" checked={showSteel} onChange={e => setShowSteel(e.target.checked)} className="rounded" />
                        Steel Path
                    </label>
                </div>
            </div>

            <div className="text-[11px] text-[color:var(--wf-text-dim)] mb-2">{active.length} active fissures · showing {shown.length}</div>

            {shown.length === 0 ? (
                <div className="text-xs text-[color:var(--wf-text-dim)] py-4 text-center">No fissures match the current filter.</div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {shown.map((f) => {
                        const ageMs = f.activation ? now - new Date(f.activation).getTime() : 0;
                        const ageMins = ageMs > 0 ? Math.floor(ageMs / 60000) : null;
                        return (
                            <div key={f.id} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5 flex items-start gap-2.5">
                                <span className={["shrink-0 mt-0.5 rounded-full border px-1.5 py-px text-[10px] font-bold uppercase tracking-wide", TIER_COLORS[f.tier] ?? "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)]"].join(" ")}>
                                    {f.tier}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1 text-xs text-[color:var(--wf-text)] font-medium">
                                        {f.missionType}
                                        <OpportunityBadges badge={opportunityIndex.byFissureId[f.id]} />
                                        {f.isStorm && <span className="text-[10px] text-cyan-400 font-semibold">STORM</span>}
                                        {f.isHard  && <span className="text-[10px] text-red-400 font-semibold">SP</span>}
                                    </div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5 truncate">{f.node}</div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">{f.enemy}</div>
                                    {ageMins !== null && ageMins >= 0 && (
                                        <div className="text-[10px] text-[color:var(--wf-text-disabled)] mt-0.5">
                                            up {ageMins >= 60 ? `${Math.floor(ageMins / 60)}h ${ageMins % 60}m` : `${ageMins}m`}
                                        </div>
                                    )}
                                </div>
                                <LiveCountdown expiry={f.expiry} className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-muted)] text-right" />
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

// ── Archimedea card ────────────────────────────────────────────────────────────

export function ArchimedeaSummaryRow({
    arch,
    isOpen,
    onToggleOpen,
}: {
    arch: Archimedea;
    isOpen: boolean;
    onToggleOpen: () => void;
}) {
    const meta = getArchimedeaMeta(arch.tag);
    const modCount = countArchimedeaModifiers(arch);
    return (
        <div className="px-3 py-2">
            <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{meta.title}</span>
                    <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">{meta.hub}</span>
                </div>
                {arch.endDate && (
                    <LiveCountdown expiry={arch.endDate} className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                )}
            </div>
            <div className="mt-1 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[10px] text-[color:var(--wf-text-dim)]">
                    {arch.variants.map((v) => v.type).join(" · ")}
                    {modCount > 0 ? ` (${modCount} mods)` : ""}
                </span>
                <button
                    type="button"
                    onClick={onToggleOpen}
                    aria-expanded={isOpen}
                    className="shrink-0 text-[10px] font-medium text-[color:var(--wf-accent-text)] hover:underline"
                >
                    {isOpen ? "Hide ▾" : "Details ▸"}
                </button>
            </div>
            {isOpen && (
                <div className="mt-2 border-t border-[color:var(--wf-border-subtle)]/50 pt-2">
                    <ArchimedeaDetails arch={arch} />
                </div>
            )}
        </div>
    );
}

function ArchimedeaDetails({ arch }: { arch: Archimedea }) {
    const meta = getArchimedeaMeta(arch.tag);
    const allModifiers = [
        ...(arch.personalModifiers ?? []),
        ...(arch.deviations ?? []),
        ...(arch.risks ?? []),
    ];

    return (
        <div className="space-y-2">
            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                <div>{meta.summary}</div>
                <div className="mt-0.5 text-[color:var(--wf-text-dim)]">Start: {meta.unlockHint}</div>
            </div>
            {arch.variants.length > 0 && (
                <div className="space-y-1">
                    {arch.variants.map((v, i) => (
                        <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)]/80 bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-medium text-[color:var(--wf-text-strong)]">{v.type}</div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">
                                        {v.node}{v.faction ? ` · ${v.faction}` : ""}
                                    </div>
                                </div>
                                {v.modifier && (
                                    <span className="shrink-0 rounded-full border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-1.5 py-px text-[9px] font-medium text-[color:var(--wf-warning)]">
                                        {v.modifier}
                                    </span>
                                )}
                            </div>
                            {v.modifierDescription && (
                                <div className="mt-1 text-[10px] text-[color:var(--wf-text-muted)] border-t border-[color:var(--wf-border-subtle)]/50 pt-1 leading-snug">
                                    {v.modifierDescription}
                                </div>
                            )}
                            {v.risks && v.risks.length > 0 && (
                                <div className="mt-1 space-y-0.5 border-t border-[color:var(--wf-border-subtle)]/50 pt-1">
                                    {v.risks.map((risk, ri) => (
                                        <div key={ri} className="text-[10px] text-[color:var(--wf-text-muted)]">
                                            <span className="mr-1 inline-block rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-1.5 py-px text-[9px] font-medium text-[color:var(--wf-danger)]">
                                                {risk.tag}
                                            </span>
                                            {risk.description ? <span>{risk.description}</span> : null}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
            {allModifiers.length > 0 && (
                <div className="space-y-1">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">Active Modifiers</div>
                    {allModifiers.map((m, i) => (
                        <div key={i} className="text-[10px] text-[color:var(--wf-text-muted)]">
                            <span className="mr-1 inline-block rounded-full border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-1.5 py-px text-[9px] font-medium text-[color:var(--wf-info)]">
                                {m.tag}
                            </span>
                            {m.description ? <span>{m.description}</span> : null}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Syndicate Bounties section ────────────────────────────────────────────────

function SyndicateBountiesSection({
    missions,
    now,
    columns = 2,
    showHeading = true,
}: {
    missions: WorldStateData["syndicateMissions"];
    now: number;
    columns?: 1 | 2;
    showHeading?: boolean;
}) {
    const [openSyndicates, setOpenSyndicates] = useState<Record<string, boolean>>({});
    const [expandedRewardPools, setExpandedRewardPools] = useState<Record<string, boolean>>({});
    const goals = useTrackerStore((s) => s.state.goals ?? EMPTY_GOAL_LIST);
    const inventoryCounts = useTrackerStore((s) => s.state.inventory.counts);
    const completedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_BOOL_RECORD);
    const { spoilerProtection } = useFarmingPlannerPreferences();

    const goalRewardMatchSet = useMemo(() => {
        const names = new Set<string>();
        const activeGoals = goals.filter((goal) => goal && goal.isActive !== false && goal.catalogId);
        if (activeGoals.length === 0) return names;

        const addName = (raw: string | undefined) => {
            if (!raw) return;
            const norm = normalizeRewardMatchKey(raw);
            if (!norm || GENERIC_BOUNTY_CURRENCIES[norm]) return;
            names.add(norm);
            const noBp = norm.replace(/\s+blueprint$/i, "").trim();
            if (noBp && noBp.length > 2 && !GENERIC_BOUNTY_CURRENCIES[noBp]) names.add(noBp);
        };

        const addRelic = (displayName: string | undefined) => {
            if (!displayName) return;
            const norm = normalizeRewardMatchKey(displayName);
            if (!norm) return;
            names.add(norm);
            names.add(`${norm} relic`);
        };

        const needIds = new Set<string>();
        try {
            const plan = buildCatalogSharedRequirementPlan({
                goals: activeGoals.map((goal) => ({
                    id: goal.id,
                    type: goal.type,
                    catalogId: goal.catalogId,
                    qty: Math.max(1, goal.qty || 1),
                    isActive: true,
                })),
                inventory: { counts: inventoryCounts ?? {} },
                completedPrereqs,
                explicitCompletedPrereqs: completedPrereqs,
                spoilerProtection,
            });
            for (const need of plan.itemNeeds) {
                if (need.remainingToPlan <= 0) continue;
                needIds.add(need.itemId);
                addName(need.name);
                addName(FULL_CATALOG.recordsById[need.itemId as CatalogId]?.displayName);
            }
            for (const scored of scoreRelicsForItems(needIds)) {
                addRelic(scored.relic.displayName);
            }
        } catch {
            // Fall through to direct goal names if catalog plan is unavailable.
        }

        for (const goal of activeGoals) {
            const record = FULL_CATALOG.recordsById[goal.catalogId as CatalogId];
            addName(record?.displayName);
            for (const relic of getRelicsContainingItem(goal.catalogId)) {
                addRelic(relic.displayName);
            }
            if (record?.displayName) {
                for (const relic of getRelicsContainingItem(record.displayName)) {
                    addRelic(relic.displayName);
                }
            }
        }
        return names;
    }, [completedPrereqs, goals, inventoryCounts, spoilerProtection]);

    const matchesActiveGoal = (reward: string): boolean => {
        if (goalRewardMatchSet.size === 0) return false;
        const norm = normalizeRewardMatchKey(reward);
        if (!norm || GENERIC_BOUNTY_CURRENCIES[norm]) return false;
        if (goalRewardMatchSet.has(norm)) return true;
        const noBp = norm.replace(/\s+blueprint$/i, "").trim();
        if (noBp && goalRewardMatchSet.has(noBp)) return true;
        const withoutRelicSuffix = norm.replace(/\s+relic$/i, "").trim();
        return withoutRelicSuffix !== norm && goalRewardMatchSet.has(withoutRelicSuffix);
    };

    const active = missions.filter((m) => isWorldStateEntryActive(m, now) && (m.jobs.length > 0 || m.nodes.length > 0));
    if (active.length === 0) return null;

    return (
        <div>
            {showHeading && (
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                    Open-World &amp; Syndicate Bounties ({active.length})
                </div>
            )}
            <div className={columns === 1 ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 md:grid-cols-2 gap-3"}>
                {active.map((m) => {
                    const key = m.id || m.syndicate;
                    const isOpen = !!openSyndicates[key];
                    const matchingJobsCount = goalRewardMatchSet.size > 0
                        ? m.jobs.filter((job) => job.rewardPool.some(matchesActiveGoal)).length
                        : 0;
                    return (
                        <div
                            key={key}
                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden"
                        >
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                onClick={() => setOpenSyndicates((prev) => ({ ...prev, [key]: !prev[key] }))}
                                className="w-full min-h-11 flex items-center justify-between gap-2 px-4 py-2.5 bg-[color:var(--wf-surface-soft)]/40 hover:bg-[color:var(--wf-surface-soft)]/60 transition-colors text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-xs font-semibold text-[color:var(--wf-text)] truncate">{m.syndicate}</span>
                                        {matchingJobsCount > 0 && (
                                            <span className="rounded-full border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-1.5 py-px text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                Goal match ({matchingJobsCount})
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-dim)]">
                                        {m.jobs.length > 0 ? `${m.jobs.length} bounties` : `${m.nodes.length} nodes`}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <LiveCountdown expiry={m.expiry} className="font-mono text-[11px] text-[color:var(--wf-text-muted)]" />
                                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">{isOpen ? "▾" : "▸"}</span>
                                </div>
                            </button>
                            {isOpen && (
                                <div className="p-3 space-y-2 border-t border-[color:var(--wf-border-subtle)]/60">
                                    {m.jobs.length > 0 ? (
                                        m.jobs.map((job, ji) => {
                                            const totalStanding = job.standingStages.reduce((sum, s) => sum + s, 0);
                                            const levelRange = job.enemyLevels.length >= 2
                                                ? `Lv ${job.enemyLevels[0]}–${job.enemyLevels[1]}`
                                                : null;
                                            const jobKey = `${key}:${job.id || ji}`;
                                            const isPoolExpanded = !!expandedRewardPools[jobKey];
                                            const shownRewards = isPoolExpanded ? job.rewardPool : job.rewardPool.slice(0, 6);
                                            const hiddenCount = job.rewardPool.length - 6;
                                            return (
                                                <div
                                                    key={job.id || ji}
                                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-2 space-y-1.5"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-medium text-[color:var(--wf-text)] truncate">
                                                            {job.type || `Tier ${ji + 1}`}
                                                        </span>
                                                        <div className="flex items-center gap-1.5 shrink-0 text-[11px]">
                                                            {levelRange && (
                                                                <span className="rounded bg-[color:var(--wf-surface-soft)] px-1.5 py-px text-[color:var(--wf-text-dim)]">
                                                                    {levelRange}
                                                                </span>
                                                            )}
                                                            {totalStanding > 0 && (
                                                                <span className="rounded bg-[color:var(--wf-info-soft)] border border-[color:var(--wf-info)]/40 px-1.5 py-px text-[color:var(--wf-info)] font-mono">
                                                                    +{totalStanding.toLocaleString()}
                                                                </span>
                                                            )}
                                                            {job.minMR > 0 && (
                                                                <span className="rounded bg-[color:var(--wf-surface-soft)] px-1.5 py-px text-[color:var(--wf-text-dim)]">
                                                                    MR {job.minMR}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {job.rewardPool.length > 0 && (
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            {shownRewards.map((reward, ri) => {
                                                                const isGoal = matchesActiveGoal(reward);
                                                                const isAya = /\baya\b/i.test(reward);
                                                                const thumb = resolveWorldStateRewardThumb(reward);
                                                                return (
                                                                    <span
                                                                        key={ri}
                                                                        className={`inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-[11px] border ${
                                                                            isGoal
                                                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] font-semibold"
                                                                                : isAya
                                                                                    ? "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)] font-medium"
                                                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 text-[color:var(--wf-text-muted)]"
                                                                        }`}
                                                                    >
                                                                        {thumb ? (
                                                                            <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                                        ) : null}
                                                                        <span className="truncate">{isGoal ? `★ ${reward}` : reward}</span>
                                                                    </span>
                                                                );
                                                            })}
                                                            {hiddenCount > 0 && (
                                                                <button
                                                                    type="button"
                                                                    aria-expanded={isPoolExpanded}
                                                                    onClick={() => setExpandedRewardPools((prev) => ({ ...prev, [jobKey]: !prev[jobKey] }))}
                                                                    className="inline-flex min-h-8 items-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-6"
                                                                >
                                                                    {isPoolExpanded ? "Show fewer" : `+${hiddenCount} more (${job.rewardPool.length} total)`}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="flex flex-wrap gap-1">
                                            {m.nodes.map((node, ni) => (
                                                <span
                                                    key={ni}
                                                    className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]"
                                                >
                                                    {node}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}


// ── Nightwave section (with optimizer) ────────────────────────────────────────

function NightwaveSection({ nightwave, activeChallenges }: { nightwave: Nightwave; activeChallenges: Nightwave["activeChallenges"] }) {
    const toggleNightwaveChallengeDone = useTrackerStore((s) => s.toggleNightwaveChallengeDone);
    const doneNightwaveChallenges = useTrackerStore((s) => s.state.worldState?.doneNightwaveChallenges ?? EMPTY_COMPLETION_IDS);
    const isNightwaveChallengeDone = (id: string) => doneNightwaveChallenges.includes(id);
    const [showOptimizer, setShowOptimizer] = useState(false);

    const sorted = activeChallenges.slice().sort((a, b) => {
        const aDone = isNightwaveChallengeDone(a.id) ? 1 : 0;
        const bDone = isNightwaveChallengeDone(b.id) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        if (a.isElite !== b.isElite) return a.isElite ? -1 : 1;
        if (a.isPermanent !== b.isPermanent) return a.isPermanent ? 1 : -1;
        if (a.isDaily !== b.isDaily) return a.isDaily ? 1 : -1;
        return b.reputation - a.reputation;
    });

    const doneCount = sorted.filter((act) => isNightwaveChallengeDone(act.id)).length;
    const totalRep  = sorted.reduce((sum, act) => sum + act.reputation, 0);
    const earnedRep = sorted.filter((act) => isNightwaveChallengeDone(act.id)).reduce((sum, act) => sum + act.reputation, 0);

    const possiblePool = nightwave.possibleChallenges ?? [];

    return (
        <section>
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-[color:var(--wf-border-subtle)]/60 bg-[color:var(--wf-surface-soft)]/40">
                    <div>
                        <div className="text-xs font-semibold text-[color:var(--wf-text)] uppercase tracking-wide">
                            Nightwave — Season {nightwave.season}
                            {nightwave.tag && <span className="normal-case font-normal text-[color:var(--wf-text-muted)] ml-1">· {nightwave.tag}</span>}
                        </div>
                        {nightwave.phase > 0 && (
                            <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">Phase {nightwave.phase + 1}</div>
                        )}
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setShowOptimizer((v) => !v)}
                            className={[
                                "text-[10px] font-semibold uppercase tracking-wide px-2 py-1 rounded border transition-colors",
                                showOptimizer
                                    ? "border-amber-700/60 bg-amber-950/30 text-amber-300 hover:bg-amber-950/50"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                            ].join(" ")}
                            title="Sort acts by reputation"
                        >
                            {showOptimizer ? "All Acts" : "Optimize"}
                        </button>
                        <div className="text-right">
                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                Ends <LiveCountdown expiry={nightwave.expiry} className="font-mono text-[color:var(--wf-text-muted)]" />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="p-3">
                    {showOptimizer ? (
                        <NightwaveChallengeOptimizer
                            challenges={activeChallenges}
                            doneIds={doneNightwaveChallenges}
                            onToggleDone={toggleNightwaveChallengeDone}
                        />
                    ) : (
                        /* ── Normal view ── */
                        <div>
                            <div className="mb-2 flex items-center justify-between text-[10px] text-[color:var(--wf-text-dim)]">
                                <span>{doneCount}/{sorted.length} completed · {earnedRep.toLocaleString()}/{totalRep.toLocaleString()} rep earned</span>
                                {doneCount > 0 && (
                                    <button
                                        className="text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)] transition-colors"
                                        onClick={() => sorted.filter((a) => isNightwaveChallengeDone(a.id)).forEach((a) => toggleNightwaveChallengeDone(a.id))}
                                    >
                                        Clear all
                                    </button>
                                )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {sorted.map((act) => {
                                    const done = isNightwaveChallengeDone(act.id);
                                    const typeBadge = act.isElite
                                        ? <span className="rounded border border-amber-700/50 bg-amber-950/30 px-1 py-px text-[9px] font-bold text-amber-300">ELITE</span>
                                        : act.isPermanent
                                            ? <span className="rounded border border-teal-700/50 bg-teal-950/30 px-1 py-px text-[9px] font-bold text-teal-300">STANDING</span>
                                            : act.isDaily
                                                ? <span className="rounded border border-sky-700/50 bg-sky-950/30 px-1 py-px text-[9px] font-bold text-sky-300">DAILY</span>
                                                : <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1 py-px text-[9px] font-bold text-[color:var(--wf-text-muted)]">WEEKLY</span>;
                                    if (done) {
                                        return <CompletedActivitySummary
                                            key={act.id}
                                            label={act.title}
                                            expiry={!act.isPermanent ? act.expiry : undefined}
                                            expiryLabel=""
                                            trailing={<>{typeBadge}<span className="text-[10px] text-[color:var(--wf-text-disabled)]">{act.reputation.toLocaleString()} rep</span></>}
                                            onUndo={() => toggleNightwaveChallengeDone(act.id)}
                                        />;
                                    }
                                    return (
                                        <div key={act.id} className={["rounded-lg border px-2.5 py-2 transition-colors", done ? "border-emerald-900/40 bg-emerald-950/10 opacity-60" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40"].join(" ")}>
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex items-start gap-1.5">
                                                    {done ? <span className="text-green-500 text-xs shrink-0 mt-0.5">✓</span> : null}
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-1 mb-0.5">
                                                            {act.isElite && <span className="rounded border border-amber-700/50 bg-amber-950/30 px-1 py-px text-[9px] font-bold text-amber-300">ELITE</span>}
                                                            {act.isPermanent && <span className="rounded border border-teal-700/50 bg-teal-950/30 px-1 py-px text-[9px] font-bold text-teal-300">STANDING</span>}
                                                            {act.isDaily && !act.isPermanent && <span className="rounded border border-sky-700/50 bg-sky-950/30 px-1 py-px text-[9px] font-bold text-sky-300">DAILY</span>}
                                                            {!act.isDaily && !act.isElite && !act.isPermanent && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1 py-px text-[9px] font-bold text-[color:var(--wf-text-muted)]">WEEKLY</span>}
                                                            <span className={["text-xs font-medium", done ? "line-through text-[color:var(--wf-text-dim)]" : "text-[color:var(--wf-text)]"].join(" ")}>{act.title}</span>
                                                        </div>
                                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">{act.desc}</div>
                                                        {!act.isPermanent && act.expiry && (
                                                            <div className="text-[10px] text-[color:var(--wf-text-disabled)] mt-0.5">
                                                                <LiveCountdown expiry={act.expiry} className="font-mono" />
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="shrink-0 text-right flex flex-col items-end gap-1">
                                                    <div className={["text-xs font-bold", done ? "text-emerald-600 line-through" : "text-blue-300"].join(" ")}>{act.reputation.toLocaleString()}</div>
                                                    <div className="text-[9px] text-[color:var(--wf-text-dim)]">rep</div>
                                                    <button
                                                        onClick={() => toggleNightwaveChallengeDone(act.id)}
                                                        className={["text-[9px] transition-colors px-0.5", done ? "text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)]" : "text-[color:var(--wf-text-disabled)] hover:text-green-400"].join(" ")}
                                                        title={done ? "Mark as not done" : "Mark as done"}
                                                    >{done ? "✕" : "✓"}</button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {possiblePool.length > 0 && (
                        <details className="mt-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-3 py-2">
                            <summary className="cursor-pointer text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]">
                                Season Act Pool Reference ({possiblePool.length} possible acts — not currently active)
                            </summary>
                            <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                {possiblePool.map((act) => (
                                    <div key={act.id} className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]/60 px-2.5 py-1.5 text-xs">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-medium text-[color:var(--wf-text)]">{act.title}</span>
                                            <span className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text-muted)]">{act.reputation.toLocaleString()} rep</span>
                                        </div>
                                        {act.desc && <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-dim)]">{act.desc}</div>}
                                    </div>
                                ))}
                            </div>
                        </details>
                    )}
                </div>
            </div>
        </section>
    );
}

// ── Activities tab ────────────────────────────────────────────────────────────

function SavedCommunityActivities({ data }: { data: WorldStateData }) {
    const hidden = useTrackerStore((s) => s.state.ui.hiddenWorldStateCategories ?? EMPTY_CATEGORY_LIST);
    const observedAt = Date.parse(data.apiTimestamp);
    if (!Number.isFinite(observedAt)) return null;
    const events = hidden.includes("events") ? [] : getCurrentWorldEvents(data.events, observedAt);
    const invasions = hidden.includes("invasions") ? [] : processInvasions(data.invasions);
    const acts = hidden.includes("nightwave") ? [] : getCurrentNightwaveChallenges(data.nightwave, observedAt);
    if (events.length + invasions.length + acts.length === 0) return null;
    return (
        <details className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5 text-xs">
            <summary className="cursor-pointer font-semibold text-[color:var(--wf-text-muted)]">Saved community activities (read-only)</summary>
            <ul className="mt-2 space-y-1 text-[color:var(--wf-text-dim)]">
                {events.map((event) => <li key={`event:${event.id}`}>Event · {event.description || event.tooltip}</li>)}
                {invasions.map((invasion) => <li key={`invasion:${invasion.id}`}>Invasion · {invasion.displayLabel}</li>)}
                {acts.map((act) => <li key={`nightwave:${act.id}`}>Nightwave · {act.title}</li>)}
            </ul>
        </details>
    );
}

function ActivitiesTab({ data, activitySummary, opportunityIndex, matchesOnly }: {
    data: WorldStateData;
    activitySummary: VisibleWorldActivitySummary;
    opportunityIndex: WorldStateOpportunityIndex;
    matchesOnly: boolean;
}) {
    const invasionMarketPrices = useInvasionMarketPrices(activitySummary.invasions.length > 0);
    const currentAlerts = matchesOnly ? activitySummary.alerts.filter((alert) => opportunityIndex.byActivityId[alert.id]) : activitySummary.alerts;
    const currentEvents = matchesOnly ? activitySummary.events.filter((event) => opportunityIndex.byActivityId[event.id]) : activitySummary.events;
    const currentNightwaveChallenges = activitySummary.nightwave;
    const processedInvasions = matchesOnly ? activitySummary.invasions.filter((invasion) => opportunityIndex.byInvasionId[invasion.id]) : activitySummary.invasions;
    const hasNightwave = currentNightwaveChallenges.length > 0;
    const hasEvents    = currentEvents.length > 0;
    const hasInvasions = processedInvasions.length > 0;
    const hasAcolytes  = data.persistentEnemies.length > 0;
    const toggleInvasionDone           = useTrackerStore((s) => s.toggleInvasionDone);
    const doneInvasions = useTrackerStore((s) => s.state.worldState?.doneInvasions ?? EMPTY_COMPLETION_IDS);
    const toggleEventInstanceDone = useTrackerStore((s) => s.toggleEventInstanceDone);
    const doneEventInstances = useTrackerStore((s) => s.state.worldState?.doneEventInstances ?? EMPTY_COMPLETION_IDS);
    const doneActivityInstances = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_COMPLETION_IDS);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const mastery = useTrackerStore((s) => s.state.mastery);
    const isInvasionDone = (id: string) => doneInvasions.includes(id);

    return (
        <div className="space-y-4">
            {/* Nightwave challenges */}
            {hasNightwave && data.nightwave && <NightwaveSection nightwave={data.nightwave} activeChallenges={currentNightwaveChallenges} />}

            {currentAlerts.length > 0 && (() => {
                const sortedAlerts = currentAlerts.slice().sort((a, b) => {
                    const aKey = alertCompletionKey(a);
                    const bKey = alertCompletionKey(b);
                    const aDone = aKey && doneActivityInstances.includes(aKey) ? 1 : 0;
                    const bDone = bKey && doneActivityInstances.includes(bKey) ? 1 : 0;
                    return aDone - bDone;
                });
                const doneAlertCount = sortedAlerts.filter((a) => {
                    const key = alertCompletionKey(a);
                    return key != null && doneActivityInstances.includes(key);
                }).length;
                const remainingAlertCount = sortedAlerts.length - doneAlertCount;
                return (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                        Alerts ({remainingAlertCount}
                        {doneAlertCount > 0 && <span className="text-green-500/80"> · {doneAlertCount} done</span>})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {sortedAlerts.map((alert) => {
                            const completionKey = alertCompletionKey(alert);
                            const done = completionKey != null && doneActivityInstances.includes(completionKey);
                            const label = alert.description || alert.missionType || "Alert mission";
                            if (done) {
                                return <CompletedActivitySummary
                                    key={alert.id}
                                    label={label}
                                    expiry={alert.expiry}
                                    onUndo={() => { if (completionKey) setWorldStateActivityInstanceDone(completionKey, false); }}
                                />;
                            }
                            return <article key={alert.id} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="text-xs font-medium text-[color:var(--wf-text)]">{label}</div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">{alert.missionType}{alert.node ? ` · ${alert.node}` : ""}{alert.faction ? ` · ${alert.faction}` : ""} <OpportunityBadges badge={opportunityIndex.byActivityId[alert.id]} /></div>
                                        {alert.minEnemyLevel != null && <div className="text-[10px] text-[color:var(--wf-text-dim)]">Enemy level {alert.minEnemyLevel}–{alert.maxEnemyLevel ?? alert.minEnemyLevel}</div>}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {alert.expiry && <LiveCountdown expiry={alert.expiry} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />}
                                        {completionKey && <WorldStateCompletionButton
                                            done={false}
                                            label={label}
                                            onToggle={() => setWorldStateActivityInstanceDone(completionKey, true)}
                                            compact
                                        />}
                                    </div>
                                </div>
                                {(alert.reward || alert.credits > 0 || alert.items.length > 0) && (() => {
                                    const alertRewardLabel = alert.reward || [...alert.items, ...(alert.credits ? [`${alert.credits.toLocaleString()} Credits`] : [])].join(", ");
                                    const thumb = resolveWorldStateRewardThumb(alert.items[0] || alertRewardLabel);
                                    return (
                                        <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-amber-300/80">
                                            {thumb ? (
                                                <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                            ) : null}
                                            <span className="min-w-0 break-words">{alertRewardLabel}</span>
                                        </div>
                                    );
                                })()}
                            </article>;
                        })}
                    </div>
                </section>
                );
            })()}

            {/* Active Events */}
            {hasEvents && (() => {
                const sortedEvs = currentEvents.slice().sort((a, b) => {
                    const aKey = eventCompletionKey(a);
                    const bKey = eventCompletionKey(b);
                    const aDone = aKey && doneEventInstances.includes(aKey) ? 1 : 0;
                    const bDone = bKey && doneEventInstances.includes(bKey) ? 1 : 0;
                    return aDone - bDone;
                });
                const doneEventCount = sortedEvs.filter((ev) => {
                    const key = eventCompletionKey(ev);
                    return key != null && doneEventInstances.includes(key);
                }).length;
                const remainingEventCount = sortedEvs.length - doneEventCount;
                return (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                        Active Events ({remainingEventCount}
                        {doneEventCount > 0 && <span className="text-green-500/80"> · {doneEventCount} done</span>})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {sortedEvs.map((ev) => {
                            const completionKey = eventCompletionKey(ev);
                            const done = completionKey != null && doneEventInstances.includes(completionKey);
                            const title = ev.description || ev.tooltip || "Active Event";
                            const subtitle = ev.tooltip && ev.description && ev.tooltip !== ev.description ? ev.tooltip : null;
                            const location = ev.node || ev.victimNode;
                            const hasProgress = ev.currentScore != null && ev.maximumScore != null && ev.maximumScore > 0;
                            const pct = hasProgress ? Math.min(100, (ev.currentScore! / ev.maximumScore!) * 100) : null;
                            if (completionKey && done) {
                                return <CompletedActivitySummary
                                    key={ev.id}
                                    label={title}
                                    expiry={ev.expiry}
                                    onUndo={() => toggleEventInstanceDone(completionKey)}
                                />;
                            }
                            return (
                                <div key={ev.id} className={["rounded-xl border px-3 py-2.5 transition-colors", done ? "border-emerald-900/40 bg-emerald-950/10 opacity-60" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40"].join(" ")}>
                                    {/* Header: title + countdown + done toggle */}
                                    <div className="flex items-start justify-between gap-2 mb-1">
                                        <div className="flex items-start gap-1.5 min-w-0">
                                            {done && <span className="text-green-500 text-xs shrink-0 mt-0.5">✓</span>}
                                            <div className="min-w-0">
                                                <div className={["text-xs font-medium leading-tight", done ? "line-through text-[color:var(--wf-text-dim)]" : "text-[color:var(--wf-text)]"].join(" ")}>{title}</div>
                                                {subtitle && (
                                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">{subtitle}</div>
                                                )}
                                                <OpportunityBadges badge={opportunityIndex.byActivityId[ev.id]} />
                                                {(ev.isPersonal || ev.isCommunity) && (
                                                    <div className="text-[9px] text-cyan-400/70 mt-0.5">
                                                        {ev.isPersonal && ev.isCommunity ? "Personal and community progress" : ev.isPersonal ? "Personal progress" : "Community progress"}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {ev.expiry && (
                                                <LiveCountdown expiry={ev.expiry} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            )}
                                            {completionKey && <button
                                                onClick={() => toggleEventInstanceDone(completionKey)}
                                                className={["text-[9px] transition-colors px-0.5", done ? "text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)]" : "text-[color:var(--wf-text-disabled)] hover:text-green-400"].join(" ")}
                                                title={done ? "Remove personal completion" : "Mark personally completed"}
                                            >{done ? "✕" : "✓"}</button>}
                                        </div>
                                    </div>

                                    {/* Location */}
                                    {location && (
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] mb-1">
                                            {ev.affiliatedWith && <span className="text-[color:var(--wf-text-muted)]">{ev.affiliatedWith} · </span>}
                                            {location}
                                        </div>
                                    )}

                                    {/* Score progress bar (e.g. Thermia Fractures) */}
                                    {hasProgress && (
                                        <div className="mb-1.5">
                                            <div className="flex justify-between text-[10px] text-[color:var(--wf-text-dim)] mb-0.5">
                                                <span>{ev.scoreLocTag || "Progress"}</span>
                                                <span className="font-mono">{ev.currentScore!.toLocaleString()} / {ev.maximumScore!.toLocaleString()}</span>
                                            </div>
                                            <div className="h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                                <div className="h-full bg-blue-500/70 rounded-full" style={{ width: `${pct}%` }} />
                                            </div>
                                        </div>
                                    )}

                                    {/* Health bar (e.g. Ghoul Purge) */}
                                    {!hasProgress && ev.health != null && (
                                        <div className="mb-1.5">
                                            <div className="flex justify-between text-[10px] text-[color:var(--wf-text-dim)] mb-0.5">
                                                <span>Progress</span>
                                                <span className="font-mono">{ev.health.toFixed(1)}%</span>
                                            </div>
                                            <div className="h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                                <div className="h-full bg-blue-500/70 rounded-full" style={{ width: `${Math.min(100, ev.health)}%` }} />
                                            </div>
                                        </div>
                                    )}

                                    {/* Final rewards */}
                                    {ev.rewards.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-amber-300/80 leading-snug">
                                            {ev.rewards.map((r, i) => {
                                                const label = r.asString || r.items.join(", ");
                                                const thumb = resolveWorldStateRewardThumb(r.items[0] || r.countedItems[0]?.type || label);
                                                return (
                                                    <span key={i} className="inline-flex max-w-full items-center gap-1">
                                                        {i > 0 ? <span className="text-[color:var(--wf-text-dim)]">·</span> : null}
                                                        {thumb ? (
                                                            <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                        ) : null}
                                                        <span className="min-w-0 break-words">{label}</span>
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* Interim milestone rewards */}
                                    {ev.interimSteps.length > 0 && (
                                        <div className="mt-1.5 space-y-1 border-t border-[color:var(--wf-border-subtle)]/60 pt-1.5">
                                            {ev.interimSteps.map((step, i) => {
                                                const stepLabel = step.reward.asString || step.reward.items.join(", ");
                                                const thumb = resolveWorldStateRewardThumb(step.reward.items[0] || step.reward.countedItems[0]?.type || stepLabel);
                                                return (
                                                    <div key={i} className="flex items-center gap-1.5 text-[10px]">
                                                        <span className="shrink-0 font-mono text-[color:var(--wf-text-dim)]">@{step.goal}</span>
                                                        {thumb ? (
                                                            <CatalogThumb catalogId={thumb.catalogId} name={thumb.name} size="xs" />
                                                        ) : null}
                                                        <span className="min-w-0 break-words text-[color:var(--wf-text-muted)]">{stepLabel}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
                );
            })()}

            {/* Invasions */}
            {hasInvasions && (() => {
                const sorted = processedInvasions.slice().sort((a, b) => {
                    const completion = getInvasionCompletionPercent(b) - getInvasionCompletionPercent(a);
                    const aDone = isInvasionDone(a.id) ? 1 : 0;
                    const bDone = isInvasionDone(b.id) ? 1 : 0;
                    return completion || aDone - bDone;
                });
                const doneCount = sorted.filter((inv) => isInvasionDone(inv.id)).length;
                const remainingCount = sorted.length - doneCount;
                return (
                    <section>
                        <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                            Invasions ({remainingCount}
                            {doneCount > 0 && <span className="text-green-500/80"> · {doneCount} done</span>})
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {sorted.map((inv) => {
                                const done = isInvasionDone(inv.id);
                                const runsCompleted = Math.abs(inv.count);
                                const pct = inv.requiredRuns > 0 ? (runsCompleted / inv.requiredRuns * 100) : inv.completion;
                                if (done) {
                                    return (
                                        <div key={inv.id} className="rounded-xl border border-green-900/40 bg-green-950/10 px-3 py-2 flex items-center gap-2">
                                            <span className="text-green-500 text-sm shrink-0">✓</span>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="text-xs text-[color:var(--wf-text-dim)] truncate">{inv.displayLabel}</span>
                                                    <span className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-disabled)]">{pct.toFixed(1)}%</span>
                                                    {inv.requiredRuns > 0 && (
                                                        <span className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-disabled)]">
                                                            {runsCompleted.toLocaleString()}/{inv.requiredRuns.toLocaleString()}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="h-1 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden mt-1">
                                                    <div
                                                        className={["h-full rounded-full opacity-40", inv.vsInfestation ? "bg-green-600" : "bg-red-600"].join(" ")}
                                                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                                    />
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => toggleInvasionDone(inv.id)}
                                                className="shrink-0 text-[10px] text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)] transition-colors px-1"
                                                title="Mark as not done"
                                            >
                                                ✕
                                            </button>
                                        </div>
                                    );
                                }
                                const atkText = inv.attackerReward?.items?.[0] || inv.attackerReward?.countedItems?.[0]?.type || inv.attackerReward?.asString;
                                const defText = inv.defenderReward?.items?.[0] || inv.defenderReward?.countedItems?.[0]?.type || inv.defenderReward?.asString;
                                const priceCmp = compareInvasionRewardPrices(atkText, defText, invasionMarketPrices);
                                const atkBetter = priceCmp.betterSide === "attacker";
                                const defBetter = priceCmp.betterSide === "defender";
                                return (
                                    <div key={inv.id} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5">
                                        <div className="flex items-center justify-between gap-2 mb-1.5">
                                            <div className="text-xs font-medium text-[color:var(--wf-text)] min-w-0">{inv.displayLabel}</div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <span className="font-mono text-[10px] text-[color:var(--wf-text-muted)]">{pct.toFixed(1)}%</span>
                                                {inv.requiredRuns > 0 && (
                                                    <span className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                                        {runsCompleted.toLocaleString()}/{inv.requiredRuns.toLocaleString()}
                                                    </span>
                                                )}
                                                <button
                                                    onClick={() => toggleInvasionDone(inv.id)}
                                                    className="text-[10px] text-[color:var(--wf-text-disabled)] hover:text-green-400 transition-colors px-1 py-0.5 rounded border border-transparent hover:border-green-800/50"
                                                    title="Mark as done"
                                                >
                                                    ✓
                                                </button>
                                            </div>
                                        </div>
                                        <div className="h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden mb-2">
                                            <div
                                                className={["h-full rounded-full", inv.vsInfestation ? "bg-green-600/70" : "bg-red-600/70"].join(" ")}
                                                style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                            />
                                        </div>
                                        {/* Attacker vs Defender with rewards */}
                                        <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
                                            {priceCmp.betterSide === "attacker" || priceCmp.betterSide === "defender" ? (
                                                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                                                    Best Plat: {priceCmp.betterSide === "attacker" ? inv.attackingFaction : inv.defendingFaction} (+{formatPlatPrice(priceCmp.deltaPlat)})
                                                </span>
                                            ) : <span />}
                                            <OpportunityBadges badge={opportunityIndex.byInvasionId[inv.id]} />
                                        </div>
                                        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-1.5 text-[10px]">
                                            <div className="min-w-0">
                                                <div className={["font-semibold flex items-center gap-1", FACTION_COLORS[inv.attackingFaction] ?? "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                                    {inv.isAttackerWinning && <span title="Winning">▲</span>}
                                                    <span className="truncate">{inv.attackingFaction}</span>
                                                </div>
                                                {inv.attackerReward?.asString ? (
                                                    <div className="space-y-1">
                                                        <InvasionRewardList
                                                            reward={inv.attackerReward}
                                                            inventory={inventory}
                                                            mastery={mastery}
                                                            align="left"
                                                            variant="card"
                                                            resolveFallbackThumb={resolveWorldStateRewardThumb}
                                                        />
                                                        {priceCmp.attackerPrice?.avgPrice != null ? (
                                                            <a
                                                                href={priceCmp.attackerPrice.marketUrl}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                title={formatMarketPriceTooltip(priceCmp.attackerPrice, invasionMarketPrices?.generatedAtIso)}
                                                                className={[
                                                                    "inline-flex items-center gap-1 rounded-full border px-1.5 py-px font-mono text-[10px] hover:underline",
                                                                    atkBetter
                                                                        ? "border-emerald-500/50 bg-emerald-500/15 font-semibold text-emerald-400"
                                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-cyan-400",
                                                                ].join(" ")}
                                                            >
                                                                WFM ~{formatPlatPrice(priceCmp.attackerPrice.avgPrice)} avg
                                                            </a>
                                                        ) : null}
                                                    </div>
                                                ) : inv.rewardTypes.length > 0 && (
                                                    <div className="mt-0.5 text-[color:var(--wf-text-dim)]">{inv.rewardTypes.join(", ")}</div>
                                                )}
                                            </div>
                                            <div className="pt-0.5 text-center text-[color:var(--wf-text-disabled)]">vs</div>
                                            <div className="min-w-0 text-right">
                                                <div className={["font-semibold flex items-center justify-end gap-1", FACTION_COLORS[inv.defendingFaction] ?? "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                                    <span className="truncate">{inv.defendingFaction}</span>
                                                    {!inv.isAttackerWinning && <span title="Winning">▲</span>}
                                                </div>
                                                {inv.defenderReward?.asString && (
                                                    <div className="space-y-1">
                                                        <InvasionRewardList
                                                            reward={inv.defenderReward}
                                                            inventory={inventory}
                                                            mastery={mastery}
                                                            align="right"
                                                            variant="card"
                                                            resolveFallbackThumb={resolveWorldStateRewardThumb}
                                                        />
                                                        {priceCmp.defenderPrice?.avgPrice != null ? (
                                                            <div className="flex justify-end">
                                                                <a
                                                                    href={priceCmp.defenderPrice.marketUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    title={formatMarketPriceTooltip(priceCmp.defenderPrice, invasionMarketPrices?.generatedAtIso)}
                                                                    className={[
                                                                        "inline-flex items-center gap-1 rounded-full border px-1.5 py-px font-mono text-[10px] hover:underline",
                                                                        defBetter
                                                                            ? "border-emerald-500/50 bg-emerald-500/15 font-semibold text-emerald-400"
                                                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-cyan-400",
                                                                    ].join(" ")}
                                                                >
                                                                    WFM ~{formatPlatPrice(priceCmp.defenderPrice.avgPrice)} avg
                                                                </a>
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        {inv.desc && (
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-1.5 border-t border-[color:var(--wf-border-subtle)]/60 pt-1">{inv.desc}</div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                );
            })()}

            {/* Acolytes */}
            {hasAcolytes && (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                        Acolytes ({data.persistentEnemies.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.persistentEnemies.map((enemy, i) => (
                            <div key={i} className={[
                                "rounded-xl border px-3 py-2.5",
                                enemy.isDiscovered
                                    ? "border-rose-800/50 bg-rose-950/10"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40",
                            ].join(" ")}>
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <span className={["w-2 h-2 rounded-full shrink-0", enemy.isDiscovered ? "bg-rose-400" : "bg-[color:var(--wf-text-disabled)]"].join(" ")} />
                                            <span className="text-xs font-semibold text-[color:var(--wf-text)]">{enemy.agentType}</span>
                                        </div>
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">
                                            {enemy.isDiscovered ? `Last seen: ${enemy.lastDiscoveredAt}` : "Not yet located"}
                                        </div>
                                        {enemy.region && (
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">{enemy.region}</div>
                                        )}
                                    </div>
                                    <div className="text-right shrink-0">
                                        <div className="text-xs font-bold text-rose-300">{enemy.healthPercent.toFixed(1)}%</div>
                                        <div className="text-[9px] text-[color:var(--wf-text-dim)]">health</div>
                                        {enemy.rank > 0 && (
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">Rank {enemy.rank}</div>
                                        )}
                                    </div>
                                </div>
                                {enemy.healthPercent > 0 && (
                                    <div className="mt-2 h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                        <div
                                            className="h-full bg-rose-600/70 rounded-full"
                                            style={{ width: `${Math.min(100, enemy.healthPercent)}%` }}
                                        />
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {data.officialFallback ? (
                <SavedCommunityActivities data={data} />
            ) : !hasNightwave && !hasEvents && !hasInvasions && !hasAcolytes && (
                <div className="py-8 text-center text-sm text-[color:var(--wf-text-dim)]">No active events, invasions, or Nightwave acts.</div>
            )}
        </div>
    );
}

// ── Traders tab ───────────────────────────────────────────────────────────────

function TradersTab({ data, now, opportunityIndex, matchesOnly }: { data: WorldStateData; now: number; opportunityIndex: WorldStateOpportunityIndex; matchesOnly: boolean }) {
    const marketIndex = useMarketPrices();
    const [baroSearchByKey, setBaroSearchByKey] = useState<Record<string, string>>({});
    const [expandedSchedules, setExpandedSchedules] = useState<Record<string, boolean>>({});
    const [varziaSearch, setVarziaSearch] = useState("");
    const [showAllFlashSales, setShowAllFlashSales] = useState(false);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const voidTradersList: VoidTrader[] = useMemo(() => {
        if (data.voidTraders.length > 0) return data.voidTraders;
        return data.voidTrader ? [data.voidTrader] : [];
    }, [data.voidTrader, data.voidTraders]);
    const varziaActive = data.vaultTrader ? isWorldStateEntryActive(data.vaultTrader, now) : false;
    const currentFlashSales = data.flashSales.filter((sale) => isWorldStateEntryActive(sale, now));
    const visibleFlashSales = showAllFlashSales ? currentFlashSales : currentFlashSales.slice(0, 6);

    return (
        <div className="space-y-4">
            {voidTradersList.length > 0 ? voidTradersList.map((trader, traderIndex) => {
                const traderKey = `${trader.character || "baro"}:${trader.location}:${trader.activation}:${traderIndex}`;
                const traderActive = isWorldStateEntryActive(trader, now);
                const traderSearch = baroSearchByKey[traderKey] ?? "";
                const scheduleExpanded = !!expandedSchedules[traderKey];
                const visibleStops = scheduleExpanded ? trader.schedule : trader.schedule.slice(0, 3);
                const traderName = trader.character || "Baro Ki'Teer";
                return (
                    <section key={traderKey} id={traderIndex === 0 ? "baro" : `baro-${traderIndex}`}>
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden">
                            <div className={[
                                "flex items-center justify-between px-4 py-2.5 border-b border-[color:var(--wf-border-subtle)]/60",
                                traderActive ? "bg-[color:var(--wf-warning-soft)]" : "bg-[color:var(--wf-surface-soft)]/40",
                            ].join(" ")}>
                                <div>
                                    <div className={["text-xs font-semibold uppercase tracking-wide", traderActive ? "text-[color:var(--wf-warning)]" : "text-[color:var(--wf-text)]"].join(" ")}>
                                        {traderActive ? `● ${traderName} — Here Now` : traderName}
                                    </div>
                                    {trader.location && (
                                        <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-0.5">{trader.location}</div>
                                    )}
                                </div>
                                <div className="text-[11px] text-[color:var(--wf-text-dim)] text-right">
                                    {traderActive
                                        ? <>Leaves <LiveCountdown expiry={trader.expiry} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                        : new Date(trader.activation).getTime() > now
                                            ? <>Arrives <LiveCountdown expiry={trader.activation} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                            : null
                                    }
                                </div>
                            </div>
                            <div className="p-3 space-y-3">
                                {traderActive && trader.inventory.length > 0 ? (() => {
                                    const allItems = trader.inventory;
                                    const q = traderSearch.trim().toLowerCase();
                                    const matchingItems = matchesOnly ? allItems.filter((item) => opportunityIndex.byBaroItem[baroBadgeKey(item.item)]) : allItems;
                                    const filtered = q ? matchingItems.filter((it) => it.item.toLowerCase().includes(q)) : matchingItems;
                                    const freeItems    = allItems.filter((it) => it.ducats === 0).length;
                                    const totalDucats  = allItems.reduce((s, it) => s + it.ducats, 0);
                                    const totalCredits = allItems.reduce((s, it) => s + it.credits, 0);
                                    return (
                                        <>
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="text-[11px] text-[color:var(--wf-text-dim)] flex items-center gap-2">
                                                    <span>{allItems.length} items</span>
                                                    {freeItems > 0 && (
                                                        <span className="rounded border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[11px] font-bold text-[color:var(--wf-success)]">
                                                            {freeItems} FREE
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-[color:var(--wf-text-dim)]">
                                                    <span className="text-[color:var(--wf-warning)]">{totalDucats.toLocaleString()} duc</span>
                                                    <span className="text-[color:var(--wf-text-disabled)] mx-1">+</span>
                                                    <span className="text-[color:var(--wf-accent-gold)]">{totalCredits.toLocaleString()} cr</span>
                                                    <span className="text-[color:var(--wf-text-disabled)] ml-1">total</span>
                                                </div>
                                            </div>
                                            <input
                                                className="w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                placeholder={`Filter ${traderName}'s inventory…`}
                                                value={traderSearch}
                                                onChange={(e) => setBaroSearchByKey((prev) => ({ ...prev, [traderKey]: e.target.value }))}
                                            />
                                            {filtered.length === 0 ? (
                                                <div className="text-xs text-[color:var(--wf-text-dim)] py-2">No items match "{traderSearch}".</div>
                                            ) : (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                                                    {filtered.map((item, i) => {
                                                        const free = item.ducats === 0;
                                                        const resolved = resolveCatalogEntry(item.item);
                                                        const marketPrice = lookupMarketPrice(marketIndex, {
                                                            catalogId: resolved?.catalogId,
                                                            name: item.item,
                                                        });
                                                        const ppd = computePlatPer100Ducats(marketPrice?.avgPrice, item.ducats);
                                                        return (
                                                            <div key={i} className={[
                                                                "rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5",
                                                                free
                                                                    ? "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)]"
                                                                    : "border-[color:var(--wf-warning)]/30 bg-[color:var(--wf-warning-soft)]/40",
                                                            ].join(" ")}>
                                                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                                                    <CatalogThumb
                                                                        catalogId={resolved?.catalogId}
                                                                        name={item.item}
                                                                        size="md"
                                                                    />
                                                                    <div className="min-w-0 flex-1 truncate">
                                                                        <div className={["text-xs truncate", free ? "text-[color:var(--wf-success)] font-medium" : "text-[color:var(--wf-text)]"].join(" ")}>{item.item}</div>
                                                                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                                                            {isOfferOwned(item.item, inventory, undefined, resolved?.catalogId) && (
                                                                                <span className="inline-block rounded border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-1 py-px text-[11px] font-semibold text-[color:var(--wf-success)]">Owned</span>
                                                                            )}
                                                                            {marketPrice && marketPrice.avgPrice !== null ? (
                                                                                <a
                                                                                    href={marketPrice.marketUrl}
                                                                                    target="_blank"
                                                                                    rel="noreferrer"
                                                                                    title={formatMarketPriceTooltip(marketPrice, marketIndex?.generatedAtIso)}
                                                                                    className="inline-flex items-center gap-0.5 rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1 py-px font-mono text-[10px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                                                                                >
                                                                                    ~{formatPlatPrice(marketPrice.avgPrice)}
                                                                                    {ppd !== null ? <span className="font-normal text-[color:var(--wf-text-muted)]">({formatPlatPrice(ppd)}/100D)</span> : null}
                                                                                </a>
                                                                            ) : null}
                                                                        </div>
                                                                        <OpportunityBadges badge={opportunityIndex.byBaroItem[baroBadgeKey(item.item)]} />
                                                                    </div>
                                                                </div>
                                                                <div className="shrink-0 text-right text-[11px] whitespace-nowrap">
                                                                    {free
                                                                        ? <span className="rounded border border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] px-1 py-px text-[11px] font-bold text-[color:var(--wf-success)] mr-1">FREE</span>
                                                                        : <><span className="text-[color:var(--wf-warning)]">{item.ducats.toLocaleString()} duc</span><span className="text-[color:var(--wf-text-disabled)] mx-0.5">+</span></>
                                                                    }
                                                                    <span className="text-[color:var(--wf-accent-gold)]">{item.credits.toLocaleString()} cr</span>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </>
                                    );
                                })() : (
                                    <div className="text-xs text-[color:var(--wf-text-dim)] py-2 text-center">
                                        {traderActive ? "No inventory listed for this visit." : `${traderName} is away`}
                                    </div>
                                )}

                                {trader.schedule.length > 0 && (
                                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2 space-y-1">
                                        <div className="text-[11px] font-semibold text-[color:var(--wf-text-strong)]">
                                            Upcoming Schedule ({trader.schedule.length} {trader.schedule.length === 1 ? "stop" : "stops"})
                                        </div>
                                        {visibleStops.map((stop, stopIndex) => (
                                            <div key={`${stop.expiry}:${stop.item}:${stopIndex}`} className="flex items-center justify-between gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                                                <span className="truncate text-[color:var(--wf-text)]">{stop.item || "Scheduled visit"}</span>
                                                <LiveCountdown expiry={stop.expiry} className="shrink-0 font-mono text-[color:var(--wf-text-muted)]" />
                                            </div>
                                        ))}
                                        {trader.schedule.length > 3 && (
                                            <button
                                                type="button"
                                                aria-expanded={scheduleExpanded}
                                                onClick={() => setExpandedSchedules((prev) => ({ ...prev, [traderKey]: !prev[traderKey] }))}
                                                className="mt-1 inline-flex min-h-11 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7"
                                            >
                                                {scheduleExpanded ? "Show fewer" : `Show all ${trader.schedule.length} stops`}
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </section>
                );
            }) : (
                <section id="baro">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 px-4 py-3 text-xs text-[color:var(--wf-text-dim)] text-center">
                        No Baro stock this rotation
                    </div>
                </section>
            )}

            {/* Varzia (Primed Resurgence) */}
            {data.vaultTrader && (
                <section id="varzia">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden">
                        <div className={[
                            "flex items-center justify-between px-4 py-2.5 border-b border-[color:var(--wf-border-subtle)]/60",
                            varziaActive ? "bg-violet-950/20" : "bg-[color:var(--wf-surface-soft)]/40",
                        ].join(" ")}>
                            <div>
                                <div className={["text-xs font-semibold uppercase tracking-wide", varziaActive ? "text-violet-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                    {varziaActive ? "● Varzia — Active" : "Varzia"} · Primed Resurgence
                                </div>
                                {data.vaultTrader.location && (
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">{data.vaultTrader.location}</div>
                                )}
                            </div>
                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                {varziaActive
                                    ? <>Ends <LiveCountdown expiry={data.vaultTrader.expiry} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                    : data.vaultTrader.activation && new Date(data.vaultTrader.activation).getTime() > now
                                        ? <>Returns <LiveCountdown expiry={data.vaultTrader.activation} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                        : null
                                }
                            </div>
                        </div>
                        <div className="p-3">
                            {varziaActive && data.vaultTrader.inventory.length > 0 ? (() => {
                                const allItems = data.vaultTrader.inventory;
                                const q = varziaSearch.trim().toLowerCase();
                                const matchingItems = matchesOnly
                                    ? allItems.filter((item) => opportunityIndex.byBaroItem[baroBadgeKey(item.item)])
                                    : allItems;
                                const filtered = q ? matchingItems.filter((it) => it.item.toLowerCase().includes(q)) : matchingItems;
                                const discountedItems = allItems.filter((it) => (it.discount ?? 0) > 0).length;
                                const totalRegalAya = allItems.reduce((s, it) => s + (it.ducats ?? 0), 0);
                                const totalAya = allItems.reduce((s, it) => s + (it.credits ?? 0), 0);

                                return (
                                    <>
                                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] flex items-center gap-2">
                                                <span>{allItems.length} items</span>
                                                {discountedItems > 0 && (
                                                    <span
                                                        className="rounded border border-cyan-600/60 bg-cyan-900/30 px-1.5 py-px text-[9px] font-bold text-cyan-300"
                                                        title="These items currently have a discount in Varzia's shop"
                                                    >
                                                        {discountedItems} DISCOUNTED
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                                {totalRegalAya > 0 && <span className="text-fuchsia-300">{totalRegalAya.toLocaleString()} Regal Aya</span>}
                                                {totalRegalAya > 0 && totalAya > 0 && <span className="text-[color:var(--wf-text-disabled)] mx-1">+</span>}
                                                {totalAya > 0 && <span className="text-amber-300">{totalAya.toLocaleString()} Aya</span>}
                                                {(totalRegalAya > 0 || totalAya > 0) && <span className="text-[color:var(--wf-text-disabled)] ml-1">total</span>}
                                            </div>
                                        </div>
                                        <input
                                            className="mb-2 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus:border-violet-700/60"
                                            placeholder="Filter Varzia's inventory…"
                                            value={varziaSearch}
                                            onChange={(e) => setVarziaSearch(e.target.value)}
                                        />
                                        {filtered.length === 0 ? (
                                            <div className="text-xs text-[color:var(--wf-text-dim)] py-2">No items match "{varziaSearch}".</div>
                                        ) : (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                                                {filtered.map((item, i) => {
                                                    const discounted = (item.discount ?? 0) > 0;
                                                    const resolved = resolveCatalogEntry(item.item, item.uniqueName);
                                                    return (
                                                        <div
                                                            key={i}
                                                            className={[
                                                                "rounded-xl border px-3 py-2 flex items-center justify-between gap-2.5",
                                                                discounted
                                                                        ? "border-cyan-700/50 bg-cyan-950/20"
                                                                        : "border-violet-800/30 bg-violet-950/10",
                                                            ].join(" ")}
                                                        >
                                                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                                                    <CatalogThumb
                                                                        catalogId={resolved?.catalogId ?? item.uniqueName}
                                                                        name={item.item}
                                                                        size="md"
                                                                    />
                                                                    <div className="min-w-0 flex-1 truncate">
                                                                        <div className="text-xs truncate text-[color:var(--wf-text)]">{item.item}</div>
                                                                        {isOfferOwned(item.item, inventory, item.uniqueName, resolved?.catalogId) && (
                                                                            <span className="mt-0.5 inline-block rounded border border-emerald-700/50 bg-emerald-950/20 px-1 py-px text-[9px] font-semibold text-emerald-300">Owned</span>
                                                                        )}
                                                                        <OpportunityBadges badge={opportunityIndex.byBaroItem[baroBadgeKey(item.item)]} />
                                                                    </div>
                                                            </div>
                                                            <div className="shrink-0 text-right text-[10px] whitespace-nowrap">
                                                                {(item.ducats ?? 0) > 0 && (
                                                                    <>
                                                                        <span className="text-fuchsia-300">{item.ducats?.toLocaleString()} Regal Aya</span>
                                                                        {(item.credits ?? 0) > 0 && <span className="text-[color:var(--wf-text-disabled)] mx-0.5">+</span>}
                                                                    </>
                                                                )}
                                                                {(item.credits ?? 0) > 0 && <span className="text-amber-200">{item.credits?.toLocaleString()} Aya</span>}
                                                                {discounted && (
                                                                    <span
                                                                        className="ml-1 rounded border border-cyan-600/60 bg-cyan-900/40 px-1 py-px text-[9px] font-bold text-cyan-300"
                                                                        title={`Discounted ${item.discount}%`}
                                                                    >
                                                                        -{item.discount}%
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </>
                                );
                            })() : (
                                <div className="text-xs text-[color:var(--wf-text-dim)] py-2 text-center">
                                    {varziaActive ? "No inventory available." : "Varzia is not currently active."}
                                </div>
                            )}
                        </div>
                    </div>
                </section>
            )}

            {voidTradersList.length === 0 && !data.vaultTrader && (
                <div className="py-4 text-center text-sm text-[color:var(--wf-text-dim)]">No trader data available.</div>
            )}

            <SyndicateBountiesSection missions={data.syndicateMissions} now={now} />

            {currentFlashSales.length > 0 && (
                <section>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">
                            Current Store Offers ({currentFlashSales.length})
                        </div>
                        {currentFlashSales.length > 6 && (
                            <button
                                type="button"
                                aria-expanded={showAllFlashSales}
                                onClick={() => setShowAllFlashSales((v) => !v)}
                                className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7"
                            >
                                {showAllFlashSales ? "Show fewer" : `Show all ${currentFlashSales.length} offers`}
                            </button>
                        )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {visibleFlashSales.map((sale, index) => {
                            const itemLabel = String(sale.item ?? "Store offer");
                            const uniqueName = typeof sale.uniqueName === "string" ? sale.uniqueName : undefined;
                            const premiumOverride = typeof sale.premiumOverride === "number" && sale.premiumOverride > 0 ? sale.premiumOverride : null;
                            const regularOverride = typeof sale.regularOverride === "number" && sale.regularOverride > 0 ? sale.regularOverride : null;
                            const discount = typeof sale.discount === "number" && sale.discount > 0 ? sale.discount : null;
                            const isFeatured = sale.isFeatured === true;
                            const isPopular = sale.isPopular === true;
                            const resolved = resolveCatalogEntry(itemLabel, uniqueName);
                            const owned = resolved ? isOfferOwned(itemLabel, inventory, uniqueName, resolved.catalogId) : false;
                            return (
                                <div key={String(sale.id ?? index)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5 flex flex-col justify-between gap-1.5">
                                    <div className="flex items-start gap-2.5">
                                        <CatalogThumb
                                            catalogId={resolved?.catalogId ?? uniqueName}
                                            name={itemLabel}
                                            size="sm"
                                        />
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {resolved ? (
                                                    <a
                                                        href={buildSearchDetailHash(resolved.ref)}
                                                        className="text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        {itemLabel}
                                                    </a>
                                                ) : (
                                                    <div className="text-xs font-medium text-[color:var(--wf-text)]">{itemLabel}</div>
                                                )}
                                                {owned && (
                                                    <span className="rounded border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[11px] font-semibold text-[color:var(--wf-success)]">
                                                        Owned
                                                    </span>
                                                )}
                                                {discount !== null && (
                                                    <span className="rounded border border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[11px] font-semibold text-[color:var(--wf-success)]">
                                                        -{discount}%
                                                    </span>
                                                )}
                                                {isFeatured && (
                                                    <span className="rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-px text-[11px] font-medium text-[color:var(--wf-accent-text)]">
                                                        Featured
                                                    </span>
                                                )}
                                                {isPopular && (
                                                    <span className="rounded border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] px-1.5 py-px text-[11px] font-medium text-[color:var(--wf-warning)]">
                                                        Popular
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                                                {premiumOverride !== null && (
                                                    <span className="font-mono font-semibold text-[color:var(--wf-warning)]">
                                                        {premiumOverride.toLocaleString()} Platinum
                                                    </span>
                                                )}
                                                {regularOverride !== null && (
                                                    <span className="font-mono text-[color:var(--wf-text)]">
                                                        {regularOverride.toLocaleString()} Credits
                                                    </span>
                                                )}
                                                {premiumOverride === null && regularOverride === null && (
                                                    <span className="text-[color:var(--wf-text-dim)]">
                                                        Limited availability · platform pricing may vary
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    {typeof sale.expiry === "string" && sale.expiry && (
                                        <div className="text-[11px] text-[color:var(--wf-text-dim)]">
                                            Ends in <LiveCountdown expiry={sale.expiry} className="font-mono text-[color:var(--wf-text-muted)]" />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {currentFlashSales.length > 6 && (
                        <div className="mt-2">
                            <button
                                type="button"
                                aria-expanded={showAllFlashSales}
                                onClick={() => setShowAllFlashSales((v) => !v)}
                                className="inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-8"
                            >
                                {showAllFlashSales ? "Show fewer" : `Show all ${currentFlashSales.length} offers`}
                            </button>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}

function DescendiaUnavailablePanel({ onRefresh, isRefreshing }: { onRefresh: () => void; isRefreshing: boolean }) {
    return (
        <WorkspacePanel className="p-5 space-y-3">
            <div className="text-base font-semibold text-[color:var(--wf-text-strong)]">The Descendia</div>
            <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                No active Descendia rotation is currently available in this World State snapshot. Rotations reset every Monday at 00:00 UTC or may be hidden when upstream feed data is temporarily unavailable.
            </p>
            <div>
                <WorkspaceAction onClick={onRefresh} disabled={isRefreshing} className="min-h-11 text-xs sm:min-h-9">
                    {isRefreshing ? "Refreshing…" : "Refresh World State"}
                </WorkspaceAction>
            </div>
        </WorkspacePanel>
    );
}

export default function WorldState() {
    const now = useWorldStateNow(30_000);
    const snapshot = useWorldStateSnapshot();
    const { data, fetchedAt, isLoading, isRefreshing, error } = snapshot;
    const [pendingTarget] = useState(consumePendingWorldStateTarget);
    const [initialHashParams] = useState(() => parseWorldStateHashParams(window.location.hash));
    const [activeTab, setActiveTab] = useState<Tab>(() => initialHashParams.tab ?? pendingTarget?.tab ?? "overview");
    const [descendiaInitialFloor, setDescendiaInitialFloor] = useState<number | null>(() => initialHashParams.floor);
    const [matchesOnly, setMatchesOnly] = useState(false);

    useEffect(() => {
        const syncFromHash = () => {
            if (parseSearchDetailHash(window.location.hash)) return;
            const parsed = parseWorldStateHashParams(window.location.hash);
            if (parsed.tab) setActiveTab(parsed.tab);
            if (parsed.floor !== null) setDescendiaInitialFloor(parsed.floor);
        };
        window.addEventListener("hashchange", syncFromHash);
        window.addEventListener("popstate", syncFromHash);
        return () => {
            window.removeEventListener("hashchange", syncFromHash);
            window.removeEventListener("popstate", syncFromHash);
        };
    }, []);

    useEffect(() => {
        if (!pendingTarget?.anchor) return;
        window.setTimeout(() => {
            document.getElementById(pendingTarget.anchor!)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 0);
    }, [pendingTarget]);

    const selectTab = useCallback((nextTab: Tab, floor?: number | null) => {
        setActiveTab(nextTab);
        const nextFloor = nextTab === "descendia" && typeof floor === "number" && Number.isInteger(floor) && floor >= 1 && floor <= 21
            ? floor
            : null;
        if (nextTab === "descendia") {
            setDescendiaInitialFloor(nextFloor);
        }
        const nextHash = nextTab === "descendia"
            ? buildRouteHash("world_state", { tab: "descendia", floor: nextFloor != null ? String(nextFloor) : null })
            : nextTab === "overview"
                ? buildRouteHash("world_state")
                : buildRouteHash("world_state", { tab: nextTab });
        if (window.location.hash !== nextHash) {
            window.history.replaceState(
                window.history.state,
                "",
                `${window.location.pathname}${window.location.search}${nextHash}`,
            );
        }
    }, []);

    const handleOpenFullDescendia = useCallback((floorIndex?: number) => {
        if (typeof floorIndex === "number" && Number.isInteger(floorIndex) && floorIndex >= 1 && floorIndex <= 21) {
            selectTab("descendia", floorIndex);
            return;
        }
        selectTab("descendia", null);
    }, [selectTab]);

    const completedPrereqs = useEffectivePlayerProgress();
    const starChartCompletedNodes = useTrackerStore((state) => state.state.missions?.nodeCompleted ?? EMPTY_BOOL_RECORD);
    const goals = useTrackerStore((state) => state.state.goals ?? EMPTY_GOAL_LIST);
    const inventory = useTrackerStore((state) => state.state.inventory);
    const masteryRank = useTrackerStore((state) => state.state.player?.masteryRank ?? null);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const liveOpportunities = useMemo(() => buildLiveOpportunities({
        snapshot, now, goals, inventory, completedPrereqs, starChartCompletedNodes,
        spoilerProtectionEnabled: spoilerProtection, masteryRank,
    }), [completedPrereqs, goals, inventory, masteryRank, now, snapshot, spoilerProtection, starChartCompletedNodes]);
    const opportunityIndex = useMemo(() => buildWorldStateOpportunityIndex(liveOpportunities), [liveOpportunities]);
    const matchCount = Object.keys(opportunityIndex.byFissureId).length
        + Object.keys(opportunityIndex.byInvasionId).length
        + Object.keys(opportunityIndex.byBaroItem).length
        + Object.keys(opportunityIndex.byActivityId).length;
    const loadState = !data ? (isLoading ? "loading" : "error") : "ok";
    const refresh = () => { void fetchWorldState(true).catch(() => {}); };

    const isBelowLg = useBelowLgViewport();
    const activeFissures = data?.fissures.filter((f) => isWorldStateEntryActive(f, now) && !f.isHard).length ?? 0;
    const activeSteelFissures = data?.fissures.filter((f) => isWorldStateEntryActive(f, now) && f.isHard).length ?? 0;
    const visibleActivitySummary = useVisibleWorldActivitySummary(data, now);
    const activeActivities = visibleActivitySummary.remainingTotal;
    const activeTraders = data
        ? (data.voidTraders.length > 0 ? data.voidTraders : (data.voidTrader ? [data.voidTrader] : [])).filter((trader) => isWorldStateEntryActive(trader, now))
        : [];
    const traderInventory = activeTraders.reduce((sum, trader) => sum + trader.inventory.length, 0);
    const descendiaRotation = useMemo(() => (data ? resolveDescendiaRotation(data, now) : null), [data, now]);

    return (
        <div className="mx-auto flex w-full max-w-[1760px] min-w-0 flex-col gap-4 pb-4">
            <WorkspaceHero
                eyebrow="Command Workspace"
                title="World State"
                description="Active fissures, cycles, traders, and events."
                actions={
                    <>
                        {fetchedAt && (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                Updated {formatAge(fetchedAt, now)}
                                <InfoHint label="About this update">
                                    World state refreshes from the community feed. Timers and event data may come from separate updates.
                                </InfoHint>
                            </span>
                        )}
                        <WorkspaceAction
                            onClick={refresh}
                            className="inline-flex items-center gap-1.5 text-xs disabled:opacity-40"
                        >
                            <svg
                                className={["h-3.5 w-3.5", isLoading || isRefreshing ? "animate-spin" : ""].join(" ")}
                                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                                strokeLinecap="round" strokeLinejoin="round"
                            >
                                <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 .49-4" />
                            </svg>
                            {isLoading || isRefreshing ? "Refreshing…" : "Refresh"}
                        </WorkspaceAction>
                        <WorkspaceAction onClick={() => { window.location.hash = "#/settings"; }} className="text-xs">
                            Settings
                        </WorkspaceAction>
                    </>
                }
                stats={
                    <>
                        <WorkspaceStat
                            label="Intel status"
                            value={
                                data?.officialFallback
                                    ? "Partial live data"
                                    : error
                                        ? "Live data temporarily unavailable"
                                        : loadState === "ok"
                                            ? "Live"
                                            : loadState === "loading"
                                                ? "Syncing"
                                                : "Live data temporarily unavailable"
                            }
                            hint={
                                data?.officialFallback
                                    ? (data.apiTimestamp
                                        ? "Live official alerts & fissures; other sections from last saved update."
                                        : "Live official alerts & fissures while community feed is down.")
                                    : error
                                        ? "Showing last saved update."
                                        : data?.buildLabel
                                            ? `Warframe ${data.buildLabel}; shared five-minute refresh.`
                                            : "Shared five-minute refresh cadence."
                            }
                        />
                        <WorkspaceStat
                            label="Active fissures"
                            value={`${activeFissures} Normal · ${activeSteelFissures} SP`}
                            hint="Normal and Steel Path fissures currently available for relic cracking."
                        />
                        <WorkspaceStat
                            label="Activities"
                            value={activeActivities}
                            hint={
                                visibleActivitySummary.doneTotal > 0
                                    ? `${visibleActivitySummary.doneTotal} completed · Remaining alerts, events, Nightwave acts, and invasions.`
                                    : "Current alerts, events, Nightwave acts, and open invasions."
                            }
                        />
                        <WorkspaceStat
                            label="Trader stock"
                            value={traderInventory}
                            hint="Void Trader inventory lines if Baro is currently present."
                        />
                    </>
                }
            />

            {/* Loading (first load) */}
            {loadState === "loading" && !data && (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-[color:var(--wf-text-dim)]">
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 .49-4" />
                    </svg>
                    Fetching world state…
                </div>
            )}

            {/* Error */}
            {loadState === "error" && (
                <div className="rounded-xl border border-rose-800/50 bg-rose-950/20 p-4 text-xs text-rose-300 space-y-2">
                    <div className="font-semibold">Failed to load world state</div>
                    <p className="text-rose-400/80">{error}</p>
                    <p className="text-rose-500">Live data temporarily unavailable.</p>
                    <button
                        onClick={refresh}
                        className="rounded-lg border border-rose-700/50 px-3 py-1.5 text-[11px] text-rose-300 hover:bg-rose-950/40 transition-colors"
                    >
                        Try again
                    </button>
                </div>
            )}

            {error && data && (
                <div className="rounded-lg border border-amber-800/40 bg-amber-950/15 px-3 py-2 text-xs text-amber-200">
                    {data.officialFallback
                        ? error
                        : `Showing last saved update · ${fetchedAt ? formatAge(fetchedAt, now) : "time unavailable"}. ${error}`}
                </div>
            )}

            {/* Content */}
            {data && (
                isBelowLg ? (
                    <>
                        {/* Mobile cycle strip: the pulse stays reachable without a wide layout. */}
                        <div className="min-w-0">
                            <WorldStatePulseRail compact>
                                <div className="flex min-w-max gap-2">
                                    {[
                                        data.cetusCycle && { name: "Cetus", cycle: data.cetusCycle, nextLabel: data.cetusCycle.state === "day" ? "Night" : "Day" },
                                        data.vallisCycle && { name: "Vallis", cycle: data.vallisCycle, nextLabel: data.vallisCycle.state === "warm" ? "Cold" : "Warm" },
                                        data.cambionCycle && { name: "Drift", cycle: data.cambionCycle, nextLabel: data.cambionCycle.state === "fass" ? "Vome" : "Fass" },
                                        data.zarimanCycle && { name: "Zariman", cycle: data.zarimanCycle, nextLabel: "Next" },
                                        data.duviriCycle && { name: "Duviri", cycle: { state: data.duviriCycle.state, expiry: data.duviriCycle.expiry, timeLeft: "" }, nextLabel: "Next" },
                                        data.earthCycle && { name: "Earth", cycle: data.earthCycle, nextLabel: data.earthCycle.state === "day" ? "Night" : "Day" },
                                    ].filter(Boolean).map((cycle) => {
                                        const item = cycle as { name: string; cycle: WsCycle; nextLabel: string };
                                        return <CycleCard key={item.name} {...item} />;
                                    })}
                                </div>
                            </WorldStatePulseRail>
                        </div>

                        <div className="min-w-0 space-y-3">
                            <WorkspaceSegmented className="flex w-full flex-wrap gap-1">
                                {([
                                    ["overview", "Pulse"],
                                    ["fissures", "Fissures"],
                                    ["activities", "Activities"],
                                    ["traders", "Traders"],
                                    ["descendia", "Descendia"],
                                ] as Array<[Tab, string]>).map(([key, label]) => (
                                    <WorkspaceSegmentedButton
                                        key={key}
                                        className="min-h-11 flex-1 basis-[calc(33.333%-4px)] sm:basis-0 px-2 text-center text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        active={(activeTab === key) || (key === "overview" && activeTab === "missions")}
                                        onClick={() => selectTab(key)}
                                    >
                                        {label}
                                    </WorkspaceSegmentedButton>
                                ))}
                            </WorkspaceSegmented>
                            {matchCount > 0 && activeTab !== "descendia" && activeTab !== "overview" && activeTab !== "missions" && (
                                <div className="flex justify-end">
                                    <WorkspacePillButton className="min-h-11" label={`Matches my goals (${matchCount})`} active={matchesOnly} onClick={() => setMatchesOnly((value) => !value)} />
                                </div>
                            )}
                            {activeTab === "overview" || activeTab === "missions" ? (
                                <WorldStatePulseRail>
                                    <PulseRailContent
                                        data={data}
                                        now={now}
                                        descendiaRotation={descendiaRotation}
                                        onOpenFullDescendia={handleOpenFullDescendia}
                                    />
                                </WorldStatePulseRail>
                            ) : null}
                            {activeTab === "fissures" && <WorldStateFissuresPanel><FissuresTab fissures={data.fissures} now={now} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateFissuresPanel>}
                            {activeTab === "activities" && <WorldStateActivitiesPanel><ActivitiesTab data={data} activitySummary={visibleActivitySummary} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateActivitiesPanel>}
                            {activeTab === "traders" && <WorldStateTradersPanel><TradersTab data={data} now={now} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateTradersPanel>}
                            {activeTab === "descendia" && (
                                descendiaRotation ? (
                                    <WorldStateDescendiaSection
                                        rotation={descendiaRotation}
                                        now={now}
                                        fetchedAt={fetchedAt}
                                        initialFloor={descendiaInitialFloor}
                                    />
                                ) : (
                                    <DescendiaUnavailablePanel onRefresh={refresh} isRefreshing={isLoading || isRefreshing} />
                                )
                            )}
                        </div>
                    </>
                ) : (
                    <div className="grid lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)] items-start gap-4">
                        <WorldStatePulseRail>
                            <PulseRailContent
                                data={data}
                                now={now}
                                descendiaRotation={descendiaRotation}
                                onOpenFullDescendia={handleOpenFullDescendia}
                            />
                        </WorldStatePulseRail>
                        <section className="min-w-0 space-y-3" aria-label="Active operations">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <WorkspaceSegmented className="flex-wrap">
                                    {([
                                        ["fissures", "Fissures & Storms"],
                                        ["activities", "Events, Invasions & Nightwave"],
                                        ["traders", "Traders & Bounties"],
                                        ["descendia", "Descendia"],
                                    ] as Array<[Tab, string]>).map(([key, label]) => (
                                        <WorkspaceSegmentedButton
                                            key={key}
                                            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            active={(activeTab === key) || ((activeTab === "overview" || activeTab === "missions") && key === "fissures")}
                                            onClick={() => selectTab(key)}
                                        >
                                            {label}
                                        </WorkspaceSegmentedButton>
                                    ))}
                                </WorkspaceSegmented>
                                {matchCount > 0 && activeTab !== "descendia" && (
                                    <WorkspacePillButton label={`Matches my goals (${matchCount})`} active={matchesOnly} onClick={() => setMatchesOnly((value) => !value)} />
                                )}
                            </div>
                            {activeTab === "activities" && <WorldStateActivitiesPanel><ActivitiesTab data={data} activitySummary={visibleActivitySummary} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateActivitiesPanel>}
                            {activeTab === "traders" && <WorldStateTradersPanel><TradersTab data={data} now={now} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateTradersPanel>}
                            {activeTab === "descendia" && (
                                descendiaRotation ? (
                                    <WorldStateDescendiaSection
                                        rotation={descendiaRotation}
                                        now={now}
                                        fetchedAt={fetchedAt}
                                        initialFloor={descendiaInitialFloor}
                                    />
                                ) : (
                                    <DescendiaUnavailablePanel onRefresh={refresh} isRefreshing={isLoading || isRefreshing} />
                                )
                            )}
                            {(activeTab === "fissures" || activeTab === "overview" || activeTab === "missions") && <WorldStateFissuresPanel><FissuresTab fissures={data.fissures} now={now} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateFissuresPanel>}
                        </section>
                    </div>
                )
            )}
        </div>
    );
}
