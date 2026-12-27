// ===== FILE: src/pages/Requirements.tsx =====
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { InvasionRewardStatusPills } from "../components/worldState/InvasionRewardDisplay";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import { useTrackerStore } from "../store/store";
import { useShallow } from "zustand/react/shallow";
import { setPendingStarChartNodeId, sourceIdToStarChartNodeId } from "../store/starChartNav";
import { formatSourceDisplayLabel } from "../utils/sourceLabels";
import {
    buildRequirementsSnapshot,
    buildFarmingSnapshot,
    type CurrencyRequirementLine,
    type FarmingItemLine,
    type FarmingPendingItem,
    type RequirementsResult,
    type RequirementViewMode,
    isUsefulUnverifiedFarmingSource,
} from "../domain/logic/requirementEngine";
import { getPrimeAvailabilityStatus } from "../domain/catalog/vaultedItems";
import { createCatalogSourceAccessEvaluator } from "../domain/logic/sharedRequirementCatalog";
import { useBelowLgViewport } from "../lib/useIsMobileViewport";
import { useWorldStateData, useWorldStateNow } from "../lib/useWorldStateData";
import { SessionTimePlannerPanel } from "../components/SessionTimePlannerPanel";
import type { SessionFarmingSourceInput, SessionJumpHash } from "../domain/logic/sessionTimePlanner";
import type { WorldStateData } from "../lib/worldStateCache";
import { hasOpenAccessibleDialogs } from "../ui/hooks/useAccessibleDialog";
import {
    WorkspaceAction,
    WorkspaceCommandBar,
    WorkspaceEmptyState,
    WorkspaceFilterBar,
    WorkspaceFilterGroup,
    WorkspaceHero,
    WorkspacePanel,
    WorkspacePillButton,
    WorkspaceSection,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import { InfoHint } from "../ui/components/InfoHint";
import { FULL_CATALOG } from "../domain/catalog/loadFullCatalog";
import { resolveCatalogMediaEntry } from "../domain/catalog/catalogMedia";
import { getAcquisitionByCatalogId, getAcquisitionRoutesByCatalogId } from "../catalog/items/itemAcquisition";
import { getGoalCatalogKind, getOwnedCountForGoal } from "../domain/goals/catalogGoals";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { PREREQ_REGISTRY } from "../catalog/prereqs/prereqRegistry";
import { SOURCE_INDEX } from "../catalog/sources/sourceCatalog";
import { canShowFarmingCatalogItem, canShowFarmingSource } from "../domain/logic/farmingPlannerAccess";
import { isEntitySpoilerConcealed } from "../domain/logic/spoilerVisibility";
import { getVisibleFarmingGoalLabelsById } from "../domain/logic/farmingGoalLabels";
import { isAdversaryHuntOnlyCatalogId } from "../domain/catalog/adversaryBlueprintWrappers";
import { isGoalActive, normalizeSharedCatalogGoals } from "../domain/logic/goalLeafPlan";
import { openSearchDetailFromWorkspace } from "../domain/search/searchDetailNavigation";
import { getSearchDetailRefForCatalogId } from "../domain/search/catalogDetailRef";
import type { AcquisitionRoute } from "../domain/items/normalizedFarmingData";
import { expectedEligibleRolls } from "../domain/items/expectedAcquisitionRolls";
import type { CatalogId } from "../domain/catalog/loadFullCatalog";
import type { buildFarmRightNowMatches, FarmRightNowInput, FarmRightNowMatch } from "../domain/logic/farmRightNow";
import {
    FARMING_METHOD_FAMILY_LABELS,
    getFarmingMethodFamily,
    groupRelicOverlapByExactItemSet,
    partitionSingleItemOverlapTails,
    partitionUnverifiedRelicGroups,
    type FarmingMethodFamily,
    type RelicOverlapSummaryGroup,
} from "../domain/logic/farmingSourceGrouping";

function normalize(s: string): string {
    return s.trim().toLowerCase();
}

function Section(props: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
    return <WorkspaceSection title={props.title} subtitle={props.subtitle} actions={props.actions}>{props.children}</WorkspaceSection>;
}

function PillButton(props: { label: string; active: boolean; onClick: () => void }) {
    return <WorkspacePillButton label={props.label} active={props.active} onClick={props.onClick} className="min-h-10" />;
}

const FOCUS_CLASS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const FARMING_METHOD_FAMILIES = Object.keys(FARMING_METHOD_FAMILY_LABELS) as FarmingMethodFamily[];
const FARMING_SOURCE_FILTER_STORAGE_KEY = "tnh.requirements.hiddenSourceFilters";
const FARMING_SOURCE_FILTER_GRANULARITY_STORAGE_KEY = "tnh.requirements.sourceFilterGranularity";
const EMPTY_LIST: never[] = [];
const EMPTY_BOOLEAN_MAP: Record<string, boolean> = {};
const EMPTY_NUMBER_MAP: Record<string, number> = {};

type SourceFilterGranularity = "category" | "source";
type FarmingRouteFamily = "all" | "direct" | "relic" | "vendor-quest";
type SourceFilterOption = {
    key: string;
    label: string;
    count: number;
};

type WantedSideGoal = {
    key: string;
    name: string;
    type: "mod" | "arcane";
    remaining: number;
};

function loadHiddenSourceFilters(): Set<string> {
    if (typeof window === "undefined") return new Set();
    try {
        const raw = window.localStorage.getItem(FARMING_SOURCE_FILTER_STORAGE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set();
        return new Set(parsed.filter((value): value is string => typeof value === "string" && value.length > 0));
    } catch {
        return new Set();
    }
}

function loadSourceFilterGranularity(): SourceFilterGranularity {
    if (typeof window === "undefined") return "category";
    const raw = window.localStorage.getItem(FARMING_SOURCE_FILTER_GRANULARITY_STORAGE_KEY);
    return raw === "source" ? "source" : "category";
}

function getSourceCategory(sourceId: string, sourceLabel: string): string {
    const normalized = String(sourceId ?? "").toLowerCase();
    const label = String(sourceLabel ?? "").toLowerCase();

    if (normalized.startsWith("data:conclave") || label.includes("conclave")) return "Conclave";
    if (normalized.includes("cache") || label.includes("cache")) return "Caches";
    if (normalized.includes("bounty") || label.includes("bounty")) return "Bounties";
    if (normalized.includes("syndicate") || label.includes("syndicate") || label.includes("new loka") || label.includes("steel meridian") || label.includes("red veil") || label.includes("cephalon suda") || label.includes("arbiters of hexis") || label.includes("perrin")) return "Syndicates";
    if (normalized.includes("relic") || label.includes("relic")) return "Relics";
    if (normalized.includes("sortie") || label.includes("sortie")) return "Sorties";
    if (normalized.includes("invasion") || label.includes("invasion")) return "Invasions";
    if (normalized.includes("circuit") || label.includes("circuit")) return "Circuit";
    if (normalized.includes("duviri") || label.includes("duviri")) return "Duviri";
    if (normalized.includes("railjack") || normalized.includes("proxima") || label.includes("railjack") || label.includes("proxima")) return "Railjack";
    if (normalized.includes("crafting") || label.includes("foundry")) return "Crafting";
    if (normalized.includes("missionreward") || normalized.includes("drop:node") || normalized.includes("node/")) return "Missions";
    return "Other";
}

function getSourceFilterKey(sourceId: string, sourceLabel: string, granularity: SourceFilterGranularity): string {
    if (granularity === "category") {
        return `category:${getSourceCategory(sourceId, sourceLabel)}`;
    }
    return `source:${String(sourceId)}`;
}

function getSourceFilterLabel(sourceId: string, sourceLabel: string, granularity: SourceFilterGranularity): string {
    if (granularity === "category") return getSourceCategory(sourceId, sourceLabel);
    return formatSourceDisplayLabel(sourceLabel || String(sourceId));
}

function sourceMatchesHiddenFilter(sourceId: string, sourceLabel: string, hiddenFilters: Set<string>): boolean {
    return (
        hiddenFilters.has(getSourceFilterKey(sourceId, sourceLabel, "category")) ||
        hiddenFilters.has(getSourceFilterKey(sourceId, sourceLabel, "source"))
    );
}

function getFarmingRouteFamily(sourceId: string, sourceLabel: string): Exclude<FarmingRouteFamily, "all"> {
    const id = sourceId.toLowerCase();
    const label = sourceLabel.toLowerCase();
    if (id.includes("relic") || label.includes("relic") || label.includes("void fissure")) return "relic";
    if (id.includes("vendor") || id.includes("market") || id.includes("store") || id.includes("quest")
        || /vendor|market|store|baro|varzia|quest|syndicate/.test(label)) return "vendor-quest";
    return "direct";
}

function getSourceNavigationTarget(sourceId: string, sourceLabel: string): "relic_planner" | "prereqs" | "syndicates" | null {
    const id = sourceId.toLowerCase();
    const label = sourceLabel.toLowerCase();
    if (getFarmingRouteFamily(sourceId, sourceLabel) === "relic") return "relic_planner";
    if (id.includes("quest") || /quest/.test(label)) return "prereqs";
    if (id.includes("vendor") && /syndicate/.test(label)) return "syndicates";
    return null;
}

function MiniStat(props: { label: string; value: string }) {
    return <WorkspaceStat label={props.label} value={props.value} className="p-3 [&>div:nth-child(2)]:mt-0.5 [&>div:nth-child(2)]:text-sm" />;
}

function getHiddenReasonLabel(
    item: { key: unknown; name: string; reason: string; blockedBySources?: readonly unknown[] },
    evaluateAccess: (id: string) => { state: string },
): string {
    const id = String(item.key);
    const isBlueprint = /blueprint/i.test(item.name) || id.includes("/Types/Recipes/");
    const state = evaluateAccess(id).state;
    if (item.reason === "unknown-acquisition" || item.reason === "unknown-recipe-acquisition") {
        if (state === "retired") return "Retired or unavailable";
        if (state === "vaulted") return "Vaulted (no owned relic)";
        if (state === "limited") return "Rotating or event-limited";
        return isBlueprint ? "Blueprint source missing" : "No verified drop route";
    }
    if (item.reason === "no-accessible-sources") {
        if (state === "retired") return "Retired or unavailable";
        if (state === "vaulted") return "Vaulted (no owned relic)";
        if (state === "limited") return "Rotating or event-limited";
        return "No accessible sources";
    }
    const labels: Record<string, string> = {
        "out-of-scope": "Out of scope",
        "internal-record": "No drop data",
        "missing-prereqs": "Missing prerequisites",
        "unconfirmed-prereqs": "Check progression",
    };
    return labels[item.reason] ?? item.reason;
}

const PREREQUISITE_LABEL_BY_ID = new Map<string, string>(PREREQ_REGISTRY.map((definition) => [definition.id, definition.label]));

function getSourceLockSummary(missingPrereqs: string[] | undefined): string {
    if (!missingPrereqs?.length) return "Progression-locked";
    const labels = missingPrereqs.map((id) => PREREQUISITE_LABEL_BY_ID.get(id) ?? id);
    return `Locked until ${labels.join(", ")}`;
}

function getVisibleHiddenSourceDetails(
    sourceIds: string[] | undefined,
    completedPrereqs: Record<string, boolean>,
    spoilerProtection: boolean,
): { labels: string[]; canShowPrerequisites: boolean } {
    const ids = sourceIds ?? [];
    const visible = ids.filter((sourceId) => {
        const label = SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX]?.label ?? sourceId;
        return canShowFarmingSource(sourceId, label, completedPrereqs, spoilerProtection);
    });
    return {
        labels: visible.map((sourceId) => SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX]?.label ?? sourceId),
        canShowPrerequisites: ids.length === 0 || visible.length === ids.length,
    };
}

function formatRouteChance(chance: AcquisitionRoute["chance"]): string {
    if (chance.kind === "unknown") return `Chance unknown: ${chance.reason}`;
    const percent = `${(chance.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })}%`;
    if (chance.kind === "conditional") {
        const trigger = chance.trigger.kind === "known"
            ? ` Trigger: ${(chance.trigger.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })}%.`
            : ` Trigger chance unknown: ${chance.trigger.reason}`;
        return `${percent} ${chance.semantics}; ${chance.condition}.${trigger}`;
    }
    if (chance.semantics === "guaranteed") return "Guaranteed reward";
    if (chance.semantics === "independent-roll") return `${percent} per drop`;
    return `${percent} of this reward table`;
}

function ExpectedRolls({ chance }: { chance: AcquisitionRoute["chance"] }) {
    const rolls = expectedEligibleRolls(chance);
    if (rolls === null || rolls <= 1) return null;
    return <div className="mt-1 flex items-center gap-1 text-[color:var(--wf-text-muted)]">
        <span>~{Math.round(rolls)} runs expected</span>
        <InfoHint label="Expected runs details">Assumes independent repeats of this reward table.</InfoHint>
    </div>;
}

function formatRouteContext(route: AcquisitionRoute): string[] {
    const context = route.context;
    return [
        context.locationLabel,
        context.rotation ? `Rotation ${context.rotation.replace(/^rotation\s*/i, "")}` : undefined,
        context.stageLabel ?? (context.bountyStage ? `Stage ${context.bountyStage}` : undefined),
        context.bountyTier,
        context.difficulty,
        context.variant,
        context.gameMode,
        context.refinement ? `${context.refinement[0].toUpperCase()}${context.refinement.slice(1)} refinement` : undefined,
        context.availabilityWindow,
    ].filter((value): value is string => Boolean(value));
}


function resolveRelicSourceCatalogId(sourceId: string, sourceLabel: string): string | null {
    const rawId = String(sourceId ?? "").trim();
    if (rawId.startsWith("data:relic/")) return rawId;
    const match = /\b(lith|meso|neo|axi|vanguard|requiem)\s+([a-z0-9]+)\b/i.exec(`${rawId} ${sourceLabel}`);
    return match ? `data:relic/${match[1].toLowerCase()}/${match[2].toLowerCase()}` : null;
}

function TargetedRoutePill(props: {
    source: { sourceId: string; sourceLabel: string; progressionLocked?: boolean; missingPrereqs?: string[]; availability?: string; bestChance?: number | null };
    onStarChart: (nodeId: string) => void;
    onPage: (page: "relic_planner" | "prereqs" | "syndicates") => void;
}) {
    const { source } = props;
    const sourceIdStr = String(source.sourceId);
    const nodeId = sourceIdToStarChartNodeId(sourceIdStr);
    const navigationTarget = getSourceNavigationTarget(sourceIdStr, source.sourceLabel);
    const mayBeRelic =
        sourceIdStr.includes("relic") ||
        /\b(?:lith|meso|neo|axi|vanguard|requiem)\b/i.test(source.sourceLabel);
    const relicId =
        mayBeRelic && getFarmingRouteFamily(sourceIdStr, source.sourceLabel) === "relic"
            ? resolveRelicSourceCatalogId(sourceIdStr, source.sourceLabel)
            : null;
    const lockSummary = source.progressionLocked ? getSourceLockSummary(source.missingPrereqs) : "";
    const availabilityLabel = source.availability && source.availability !== "permanent" ? ` · ${source.availability.replaceAll("-", " ")}` : "";
    const chanceLabel = source.bestChance !== undefined && source.bestChance !== null && source.bestChance >= 0
        ? ` · ${(source.bestChance * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`
        : "";
    const displayLabel = formatSourceDisplayLabel(source.sourceLabel || sourceIdStr);
    const className = [
        "inline-flex items-center rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[10px] text-[color:var(--wf-text)] hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] transition-colors",
        relicId ? "py-0.5 pl-1 pr-2" : "px-2 py-0.5",
    ].join(" ");
    const content = (
        <span className="inline-flex items-center gap-1.5">
            {relicId ? <CatalogThumb catalogId={relicId} name={displayLabel} size="xs" /> : null}
            <span>{displayLabel}{chanceLabel}{availabilityLabel}{source.progressionLocked ? " · Locked" : ""}</span>
            {!source.progressionLocked ? <JumpArrowIcon /> : null}
        </span>
    );
    const buttonClassName = `${className} min-h-11 sm:min-h-6 ${FOCUS_CLASS}`;
    if (nodeId) return <button type="button" className={buttonClassName} title={lockSummary || "Open in Star Chart"} onClick={() => props.onStarChart(nodeId)}>{content}</button>;
    if (navigationTarget) return <button type="button" className={buttonClassName} title={lockSummary || `Open ${navigationTarget === "relic_planner" ? "Relic Planner" : navigationTarget === "prereqs" ? "Prerequisites" : "Syndicates"}`} onClick={() => props.onPage(navigationTarget)}>{content}</button>;
    return <span className={className} title={lockSummary || undefined}>{content}</span>;
}

function collectBestRouteChances(chances: Map<string, number>, routes: readonly AcquisitionRoute[], allowedSources?: ReadonlySet<string>) {
    for (const { sourceId, chance } of routes) {
        if (chance.kind === "unknown" || (allowedSources && !allowedSources.has(sourceId))) continue;
        const previous = chances.get(sourceId);
        if (previous === undefined || chance.value > previous) chances.set(sourceId, chance.value);
    }
}

function bestVisibleChance(sources: readonly { bestChance: number | null }[]): number | null {
    let best: number | null = null;
    for (const { bestChance } of sources) {
        if (bestChance !== null && (best === null || bestChance > best)) best = bestChance;
    }
    return best;
}

function TargetedMethodFamily(props: {
    family: FarmingMethodFamily;
    sources: readonly FarmingItemLine["sources"][number][];
    chanceBySource: ReadonlyMap<string, number> | null;
    onStarChart: (nodeId: string) => void;
    onPage: (page: "relic_planner" | "prereqs" | "syndicates") => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const sourcesId = useId();
    const { sources, chanceBySource } = props;
    const orderedSources = useMemo(() => {
        const uniqueSources = new Map<string, FarmingItemLine["sources"][number]>();
        for (const source of sources) uniqueSources.set(source.sourceId, source);
        return Array.from(uniqueSources.values(), (source) => ({ ...source, bestChance: chanceBySource?.get(source.sourceId) ?? null }))
            .sort((a, b) => {
                const lockedDiff = Number(Boolean(a.progressionLocked)) - Number(Boolean(b.progressionLocked));
                if (lockedDiff !== 0) return lockedDiff;
                const chanceDiff = (b.bestChance ?? -1) - (a.bestChance ?? -1);
                if (chanceDiff !== 0) return chanceDiff;
                return a.sourceLabel.localeCompare(b.sourceLabel);
            });
    }, [sources, chanceBySource]);

    const bestChance = bestVisibleChance(orderedSources);
    const visible = expanded ? orderedSources : orderedSources.slice(0, 3);

    return (
        <section className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                    {FARMING_METHOD_FAMILY_LABELS[props.family]} ({orderedSources.length}{props.family === "relic" ? " relics" : " routes"}
                    {bestChance !== null ? ` · best ${(bestChance * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}% chance` : ""})
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {props.family === "relic" && (
                        <button
                            type="button"
                            className={`min-h-11 rounded text-[11px] font-medium text-[color:var(--wf-accent-text)] underline ${FOCUS_CLASS}`}
                            onClick={() => props.onPage("relic_planner")}
                        >
                            Open Relic Planner
                        </button>
                    )}
                    {orderedSources.length > 3 && (
                        <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={sourcesId}
                            className={`min-h-11 rounded text-[11px] font-medium text-[color:var(--wf-accent-text)] underline ${FOCUS_CLASS}`}
                            onClick={() => setExpanded((value) => !value)}
                        >
                            {expanded ? "Show top 3" : `Show all ${orderedSources.length} ${props.family === "relic" ? "relics" : "routes"}`}
                        </button>
                    )}
                </div>
            </div>
            <div id={sourcesId} className="mt-1.5 flex flex-wrap gap-1">{visible.map((source) => <TargetedRoutePill key={source.sourceId} source={source} onStarChart={props.onStarChart} onPage={props.onPage} />)}</div>
        </section>
    );
}

function RouteDisclosure({ label, children }: { label: string; children: ReactNode }) {
    const [expanded, setExpanded] = useState(false);
    const routesId = useId();
    return (
        <div className="mt-2">
            <button
                type="button"
                aria-expanded={expanded}
                aria-controls={routesId}
                className={`min-h-11 rounded text-left text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-2 ${FOCUS_CLASS}`}
                onClick={() => setExpanded((open) => !open)}
            >
                {expanded ? "Hide" : "Show"} {label}
            </button>
            <div id={routesId} hidden={!expanded} className="mt-2 space-y-2">
                {expanded ? children : null}
            </div>
        </div>
    );
}

function TargetedRoutes({ catalogId, sources, onStarChart, onPage }: {
    catalogId: CatalogId;
    sources: FarmingItemLine["sources"];
    onStarChart: (nodeId: string) => void;
    onPage: (page: "relic_planner" | "prereqs" | "syndicates") => void;
}) {
    const [chanceBySource, setChanceBySource] = useState<Map<string, number> | null>(null);
    useEffect(() => {
        let cancelled = false;
        void getAcquisitionRoutesByCatalogId(catalogId).then((routes) => {
            if (cancelled) return;
            const chances = new Map<string, number>();
            collectBestRouteChances(chances, routes);
            setChanceBySource(chances);
        }).catch(() => { if (!cancelled) setChanceBySource(null); });
        return () => { cancelled = true; };
    }, [catalogId]);

    const sourcesByFamily = useMemo(() => {
        const groups = new Map<FarmingMethodFamily, FarmingItemLine["sources"]>();
        for (const source of sources) {
            const family = getFarmingMethodFamily(source.sourceId, source.sourceLabel);
            const group = groups.get(family);
            if (group) group.push(source);
            else groups.set(family, [source]);
        }
        return groups;
    }, [sources]);
    const sourceIds = useMemo(() => sources.map((source) => source.sourceId), [sources]);

    return (
        <>
            {FARMING_METHOD_FAMILIES.map((family) => {
                const familySources = sourcesByFamily.get(family);
                return familySources ? (
                    <TargetedMethodFamily
                        key={family}
                        family={family}
                        sources={familySources}
                        chanceBySource={chanceBySource}
                        onStarChart={onStarChart}
                        onPage={onPage}
                    />
                ) : null;
            })}
            {sources.some((source) => source.progressionLocked) && (
                <span className="text-[10px] text-amber-300/80">
                    {Array.from(new Set(sources.flatMap((source) => source.missingPrereqs ?? [])))
                        .map((id) => PREREQUISITE_LABEL_BY_ID.get(id) ?? id)
                        .join(" · ") || "Progression gate not met"}
                </span>
            )}
            <ItemAcquisitionMethods catalogId={catalogId} sourceIds={sourceIds} />
        </>
    );
}

function RelicOverlapSummary(props: {
    summary: RelicOverlapSummaryGroup;
    onStarChart: (nodeId: string) => void;
    onPage: (page: "relic_planner" | "prereqs" | "syndicates") => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const [chanceBySource, setChanceBySource] = useState<Map<string, number> | null>(null);
    const routesId = useId();
    const { items, sources } = props.summary;

    useEffect(() => {
        if (!expanded) return;
        let cancelled = false;
        void Promise.all(items.slice(0, 6).map((item) => getAcquisitionRoutesByCatalogId(item.key as CatalogId))).then((allRoutes) => {
            if (cancelled) return;
            const ids = new Set(sources.map((source) => source.sourceId));
            const chances = new Map<string, number>();
            for (const routes of allRoutes) collectBestRouteChances(chances, routes, ids);
            setChanceBySource(chances);
        }).catch(() => { if (!cancelled) setChanceBySource(null); });
        return () => { cancelled = true; };
    }, [expanded, items, sources]);

    const orderedSources = useMemo(() => {
        return [...sources]
            .map((source) => ({ ...source, bestChance: chanceBySource?.get(source.sourceId) ?? null }))
            .sort((a, b) => {
                const lockedDiff = Number(Boolean(a.progressionLocked)) - Number(Boolean(b.progressionLocked));
                if (lockedDiff !== 0) return lockedDiff;
                const chanceDiff = (b.bestChance ?? -1) - (a.bestChance ?? -1);
                if (chanceDiff !== 0) return chanceDiff;
                return a.sourceLabel.localeCompare(b.sourceLabel);
            });
    }, [sources, chanceBySource]);

    const bestChance = bestVisibleChance(orderedSources);

    return (
        <div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        Void Fissures · Relic Drops ({orderedSources.length} relics)
                    </div>
                    <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                        Advances {items.map((item) => `${item.name} (${item.remaining.toLocaleString()} left)`).join(", ")}
                        {bestChance !== null ? ` · best ${(bestChance * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}% drop chance` : ""}
                    </div>
                    {!expanded && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                            {orderedSources.slice(0, 3).map((source) => (
                                <TargetedRoutePill key={source.sourceId} source={source} onStarChart={props.onStarChart} onPage={props.onPage} />
                            ))}
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    className="shrink-0 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-xs font-medium text-[color:var(--wf-accent-text)] hover:text-[color:var(--wf-text-strong)] transition-colors"
                    onClick={() => props.onPage("relic_planner")}
                >
                    Open Relic Planner
                </button>
            </div>
            <button
                type="button"
                aria-expanded={expanded}
                aria-controls={routesId}
                className={`mt-1 min-h-11 rounded text-[11px] font-medium text-[color:var(--wf-accent-text)] underline ${FOCUS_CLASS}`}
                onClick={() => setExpanded((value) => !value)}
            >
                {expanded ? "Hide relic list" : orderedSources.length > 3 ? `Show all ${orderedSources.length} relics` : "Show relic drop chances"}
            </button>
            <div id={routesId} hidden={!expanded}>
                {expanded && (
                    <div className="mt-2 flex flex-wrap gap-1">
                        {orderedSources.map((source) => (
                            <TargetedRoutePill key={source.sourceId} source={source} onStarChart={props.onStarChart} onPage={props.onPage} />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

function OverlapRouteDetails(props: {
    sourceId: string;
    items: Array<{ catalogId: string; name: string }>;
}) {
    const [expanded, setExpanded] = useState(false);
    const [loading, setLoading] = useState(false);
    const [routes, setRoutes] = useState<Array<{ itemName: string; route: AcquisitionRoute }> | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [showAllRoutes, setShowAllRoutes] = useState(false);

    async function toggle() {
        const nextExpanded = !expanded;
        setExpanded(nextExpanded);
        if (!nextExpanded || routes || loading) return;
        setLoading(true);
        setError(null);
        try {
            const byItem = await Promise.all(props.items.map(async (item) => ({
                item,
                routes: await getAcquisitionRoutesByCatalogId(item.catalogId as CatalogId),
            })));
            setRoutes(byItem.flatMap(({ item, routes: itemRoutes }) => itemRoutes
                .filter((route) => route.sourceId === props.sourceId)
                .map((route) => ({ itemName: item.name, route }))));
        } catch (error) {
            console.error("Failed to load overlapping route evidence.", error);
            setError("Route evidence could not be loaded.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="mt-2">
            <button
                type="button"
                aria-expanded={expanded}
                onClick={toggle}
                className="text-[11px] text-[color:var(--wf-accent-text)] underline decoration-[color:var(--wf-accent-border)] underline-offset-2 hover:text-[color:var(--wf-text-strong)]"
            >
                {expanded ? "Hide route evidence" : "Show drop chance, rotation, and evidence"}
            </button>
            {expanded && (
                <div className="mt-2 space-y-1.5">
                    {loading && <div className="text-xs text-[color:var(--wf-text-muted)]">Loading route evidence…</div>}
                    {error && <div className="text-xs text-[color:var(--wf-danger)]">{error}</div>}
                    {routes?.length === 0 && !loading && <div className="text-xs text-[color:var(--wf-text-muted)]">No detailed route records are available for this source.</div>}
                    {(showAllRoutes ? routes : routes?.slice(0, 12))?.map(({ itemName, route }) => {
                        const context = formatRouteContext(route);
                        const evidence = route.evidence.slice(0, 3);
                        return (
                            <div key={`${route.id}:${itemName}`} className="rounded-lg border border-[color:var(--wf-border-strong)]/80 bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs">
                                <div className="font-medium text-[color:var(--wf-text-strong)]">{itemName}</div>
                                <div className="mt-1 text-[color:var(--wf-text)]">{formatRouteChance(route.chance)}</div>
                                <ExpectedRolls chance={route.chance} />
                                {context.length > 0 && <div className="mt-1 text-[color:var(--wf-text-muted)]">{context.join(" · ")}</div>}
                                <div className="mt-1 text-[color:var(--wf-text-dim)]">Availability: {route.availability.replaceAll("-", " ")}</div>
                                {evidence.length > 0 && (
                                    <div className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">
                                        {evidence.map((entry, index) => (
                                            <span key={`${entry.source}:${entry.dataset}:${index}`} className="mr-2 inline-block">
                                                {entry.source} · {entry.dataset} · {entry.confidence}
                                                {entry.sourceUrl && <a className="ml-1 text-[color:var(--wf-accent-text)] underline" href={entry.sourceUrl} target="_blank" rel="noreferrer">Evidence</a>}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {routes && routes.length > 12 && (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
                            <span>Showing {showAllRoutes ? routes.length : 12} of {routes.length} route records.</span>
                            <button
                                type="button"
                                onClick={() => setShowAllRoutes((v) => !v)}
                                className="font-medium text-[color:var(--wf-accent-text)] underline hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] rounded px-1"
                            >
                                {showAllRoutes ? "Show fewer" : `Show all ${routes.length} routes`}
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

// Inline count editor for farming items
function InlineCountEditor(props: {
    catalogId: string;
    have: number;
    totalNeed: number;
}) {
    const setCount = useTrackerStore(s => s.setCount);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");

    function commit() {
        const n = parseInt(draft, 10);
        if (!isNaN(n) && n >= 0) {
            setCount(props.catalogId, n);
        }
        setEditing(false);
    }

    if (editing) {
        return (
            <div className="flex items-center gap-1">
                <input
                    autoFocus
                    type="number"
                    min={0}
                    aria-label="Owned item count"
                    className="min-h-9 w-20 rounded border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-xs font-mono text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === "Enter") commit();
                        if (e.key === "Escape") setEditing(false);
                    }}
                    onBlur={commit}
                />
                <span className="text-[11px] text-[color:var(--wf-text-dim)]">/ {props.totalNeed.toLocaleString()}</span>
            </div>
        );
    }

    return (
        <button
            className="flex items-center gap-1 group"
            onClick={() => { setDraft(String(props.have)); setEditing(true); }}
            title="Click to update your count"
        >
            <span className="text-[11px] text-[color:var(--wf-text-muted)] font-mono group-hover:text-[color:var(--wf-text)] transition-colors">
                {props.have.toLocaleString()} / {props.totalNeed.toLocaleString()}
            </span>
            <svg className="w-3 h-3 text-[color:var(--wf-text-dim)] group-hover:text-[color:var(--wf-text-muted)] transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
        </button>
    );
}

function CurrencyCostChip(props: { line: CurrencyRequirementLine }) {
    const { line: cl } = props;
    const remaining = cl.remaining ?? cl.totalNeed;
    const isMet = remaining <= 0;
    const isPlatinum = cl.key === "platinum";
    const currencyId = `currency:${cl.key}`;

    return (
        <div className={[
            "rounded-xl border px-4 py-3 flex items-center gap-3",
            isMet
                ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)]"
                : isPlatinum
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)]"
                    : "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)]"
        ].join(" ")}>
            <CatalogThumb catalogId={currencyId} name={cl.name} size="sm" />
            <div>
                <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{cl.name}</div>
                <div className={["text-xs font-mono", isMet ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text)]"].join(" ")}>
                    {isMet
                        ? `✓ ${cl.totalNeed.toLocaleString()} (covered)`
                        : `Need ${cl.totalNeed.toLocaleString()}${cl.have > 0 ? ` · Have ${cl.have.toLocaleString()} · Still need ${remaining.toLocaleString()}` : ""}`}
                </div>
                {cl.sources.length > 0 && (
                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">
                        {cl.sources.slice(0, 3).map(s => s.name).join(", ")}
                        {cl.sources.length > 3 && ` +${cl.sources.length - 3} more`}
                    </div>
                )}
            </div>
        </div>
    );
}

function formatFarmMatchTime(milliseconds: number | null): string {
    if (milliseconds === null) return "Live";
    const minutes = Math.max(0, Math.floor(milliseconds / 60000));
    if (minutes < 60) return `${minutes}m left`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m left`;
}

function JumpArrowIcon() {
    return (
        <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="M5 11L11 5M6 5h5v5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

function getFarmRightNowMediaProps(match: FarmRightNowMatch): { catalogId?: string; name: string } {
    if (match.kind === "fissure") {
        const eraMatch = /\b(lith|meso|neo|axi|vanguard|requiem|omnia)\b/i.exec(`${match.badge} ${match.title}`);
        const era = eraMatch?.[1]?.toLowerCase() ?? "lith";
        const capEra = era.charAt(0).toUpperCase() + era.slice(1);
        return { catalogId: `data:relic/${era}`, name: `${capEra} Relic` };
    }
    if (match.kind === "invasion" || match.kind === "alert") {
        const reward = match.why.replace(/^Drops\s+/i, "").trim();
        return { catalogId: match.rewardCatalogId, name: reward || match.title };
    }
    if (match.kind === "bounty") {
        const reward = match.why.replace(/^Matches\s+/i, "").trim();
        return { name: reward || match.title };
    }
    if (match.kind === "circuit") {
        const specific = /^Weekly pool includes\s+(.+)$/i.exec(match.why)?.[1]?.trim();
        const firstChoice = /^Weekly pool:\s*([^,]+)/i.exec(match.why)?.[1]?.trim();
        return { name: specific || firstChoice || "Braton" };
    }
    if (match.kind === "baro") {
        const sold = /^Sells\s+(.+)$/i.exec(match.why)?.[1]?.trim();
        return sold
            ? { name: sold }
            : { catalogId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", name: "Orokin Ducats" };
    }
    if (match.kind === "varzia") {
        const offered = /^Offers\s+(.+)$/i.exec(match.why)?.[1]?.trim();
        return offered
            ? { name: offered }
            : { catalogId: "items:/Lotus/Types/Items/MiscItems/SchismKey", name: "Aya" };
    }
    if (match.kind === "arbitration") {
        return { catalogId: "items:/Lotus/Types/Items/MiscItems/Elitium", name: "Vitus Essence" };
    }
    if (match.kind === "sortie") {
        return { catalogId: "items:/Lotus/Types/Items/FusionTreasures/OroFusexF", name: "Ayatan Anasa Sculpture" };
    }
    return { name: match.title };
}

function FarmRightNowPanel(props: {
    worldState: WorldStateData | null;
    itemLines: RequirementsResult["itemLines"];
    targeted: FarmingItemLine[];
    inventory: FarmRightNowInput["inventory"];
    mastery: FarmRightNowInput["mastery"];
    onWorldState: () => void;
    onStarChart: (nodeId: string) => void;
}) {
    const { worldState, itemLines, targeted, inventory, mastery } = props;
    const [expanded, setExpanded] = useState(false);
    const [matcher, setMatcher] = useState<typeof buildFarmRightNowMatches | null>(null);
    const worldStateLoaded = Boolean(worldState);
    const now = useWorldStateNow(30_000);
    useEffect(() => {
        if (!worldState || matcher) return;
        let cancelled = false;
        const timerId = window.setTimeout(() => {
            void import("../domain/logic/farmRightNow").then((mod) => {
                if (!cancelled) setMatcher(() => mod.buildFarmRightNowMatches);
            }).catch(() => undefined);
        }, 250);
        return () => {
            cancelled = true;
            window.clearTimeout(timerId);
        };
    }, [worldState, matcher]);

    const matchTargets = useMemo(() => {
        if (!matcher) return null;
        const farmableItemLines = itemLines.filter(
            (line) => !isAdversaryHuntOnlyCatalogId(String(line.key)) && (line.remainingToPlan ?? line.remaining) > 0,
        );
        return {
            goalItems: farmableItemLines.map((line) => ({
                name: line.name,
                catalogId: String(line.key),
                remaining: line.remainingToPlan ?? line.remaining,
            })),
            requiredSources: [
                ...farmableItemLines.flatMap((line) => line.sources.map((source) => ({ sourceId: source.id, sourceLabel: source.label }))),
                ...targeted.flatMap((line) => line.sources),
            ],
        };
    }, [matcher, itemLines, targeted]);
    const matches = useMemo(
        () => matcher && worldState && matchTargets
            ? matcher({ snapshot: worldState, ...matchTargets, inventory, mastery, now, maxResults: 8 })
            : EMPTY_LIST,
        [matcher, worldState, matchTargets, inventory, mastery, now],
    );

    if (matches.length === 0) {
        return (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-2.5 text-xs text-[color:var(--wf-text-muted)]">
                <span>
                    <span className="font-semibold text-[color:var(--wf-text-strong)]">Farm Right Now</span>
                    <span className="mx-1.5 text-[color:var(--wf-text-dim)]">·</span>
                    {worldStateLoaded
                        ? "No active World State matches for your current goals right now."
                        : "World State feed offline or loading — live fissure and invasion matches appear when synced."}
                </span>
                <button
                    type="button"
                    className="inline-flex items-center gap-1 font-medium text-[color:var(--wf-accent-text)] hover:text-[color:var(--wf-text-strong)] transition-colors"
                    onClick={props.onWorldState}
                >
                    Open World State
                    <JumpArrowIcon />
                </button>
            </div>
        );
    }

    const visibleMatches = expanded ? matches : matches.slice(0, 3);
    const hasMore = matches.length > 3;

    return (
        <WorkspacePanel className="border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-4 py-3 sm:px-5" aria-labelledby="farm-right-now-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-accent-primary)]">Live World State Match</div>
                        <h2 id="farm-right-now-title" className="mt-0.5 text-base font-semibold text-[color:var(--wf-text-strong)]">
                            Farm Right Now
                            <span className="ml-2 text-xs font-normal tabular-nums text-[color:var(--wf-text-muted)]">
                                {matches.length} active
                            </span>
                        </h2>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    {hasMore && (
                        <WorkspaceAction onClick={() => setExpanded((value) => !value)}>
                            {expanded ? "Show top 3" : `Show all (${matches.length})`}
                        </WorkspaceAction>
                    )}
                    <WorkspaceAction onClick={props.onWorldState}>Open World State</WorkspaceAction>
                </div>
            </div>
            <div className="mt-2.5 space-y-1.5">
                {visibleMatches.map((match) => {
                    const mediaProps = getFarmRightNowMediaProps(match);
                    return (
                    <div key={match.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                        <CatalogThumb catalogId={mediaProps.catalogId} name={mediaProps.name} size="xs" />
                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-text)]">
                            {match.badge}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{match.title}</span>
                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">{match.why}</span>
                        <InvasionRewardStatusPills
                            ownedCount={match.inventoryCount}
                            parentWeaponStatus={match.parentWeaponStatus}
                            tooltip={match.inventoryTooltip}
                        />
                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--wf-text-dim)]">{formatFarmMatchTime(match.timeRemainingMs)}</span>
                        {match.starChartNodeId ? (
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-text-strong)] transition-colors"
                                onClick={() => props.onStarChart(match.starChartNodeId!)}
                            >
                                Star Chart
                                <JumpArrowIcon />
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text)] hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-text-strong)] transition-colors"
                                onClick={props.onWorldState}
                            >
                                World State
                                <JumpArrowIcon />
                            </button>
                        )}
                    </div>
                    );
                })}
            </div>
        </WorkspacePanel>
    );
}

type PlannerSummaryRailProps = {
    variant: "mobile" | "desktop";
    craftableNow: Array<{ key: CatalogId; name: string; quantity: number; goalId: string }>;
    pending: FarmingPendingItem[];
    currencyLines: CurrencyRequirementLine[];
    counts: Record<string, number>;
    hidden: Array<{ key: unknown; name: string; reason: string; remaining: number; blockedBySources?: readonly unknown[] }>;
    evaluateAccess: (id: string) => { state: string };
    platView: "farming" | "platinum";
    onPlatViewChange: (view: "farming" | "platinum") => void;
};

function PlannerSummaryRail(props: PlannerSummaryRailProps) {
    const setCount = useTrackerStore((state) => state.setCount);
    const claimFoundryItem = useTrackerStore((state) => state.claimFoundryItem);
    const creditLine = props.currencyLines.find((line) => line.key === "credits");
    const platinumLine = props.currencyLines.find((line) => line.key === "platinum");

    const content = (
        <div className="space-y-4">
            <WorkspaceSection
                title="Craftable Now"
                subtitle="Inputs are recorded in your inventory. Recording a craft does not change ingredients or Credits."
                bodyClassName="space-y-2"
            >
                {props.craftableNow.length === 0 ? (
                    <WorkspaceEmptyState
                        title="Nothing ready to craft"
                        description="When all planned components are owned, craftable outputs appear here."
                        className="px-4 py-6"
                    />
                ) : props.craftableNow.map((task) => {
                    const catalogId = String(task.key);
                    const owned = props.counts[catalogId] ?? 0;
                    return (
                        <div key={`${task.goalId}:${catalogId}`} className="rounded-xl border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-3 py-2">
                            <div className="flex min-w-0 items-start justify-between gap-2">
                                <div className="flex min-w-0 items-start gap-2.5">
                                    <CatalogThumb
                                        catalogId={catalogId}
                                        name={task.name}
                                        size="sm"
                                        className="mt-0.5 shrink-0"
                                    />
                                    <div className="min-w-0">
                                        <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{task.name}</div>
                                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{task.quantity.toLocaleString()} ready · {owned.toLocaleString()} owned</div>
                                    </div>
                                </div>
                                <span className="shrink-0 rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-mono text-[color:var(--wf-success)]">READY</span>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                                <WorkspaceAction
                                    variant="primary"
                                    className="min-h-11 flex-1 px-2 text-xs sm:min-h-10"
                                    onClick={() => setCount(catalogId, owned + task.quantity)}
                                >
                                    Mark Crafted
                                </WorkspaceAction>
                                <WorkspaceAction
                                    className="min-h-11 flex-1 px-2 text-xs sm:min-h-10"
                                    onClick={() => setCount(catalogId, Math.max(owned, 1))}
                                >
                                    Mark Owned
                                </WorkspaceAction>
                            </div>
                        </div>
                    );
                })}
            </WorkspaceSection>

            <WorkspaceSection
                title="Foundry In Progress"
                subtitle="Recorded builds stay separate from owned inventory until claimed here."
                bodyClassName="space-y-2"
            >
                {props.pending.length === 0 ? (
                    <WorkspaceEmptyState
                        title="Foundry queue is clear"
                        description="Record builds started in Warframe from an item's Codex Dossier or Inventory, or import from AlecaFrame."
                        className="px-4 py-6"
                    />
                ) : props.pending.map((task) => {
                    const catalogId = String(task.key);
                    const detailRef = getSearchDetailRefForCatalogId(task.key);
                    return (
                        <div key={catalogId} className="rounded-xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-3 py-2">
                            <div className="flex min-w-0 items-start gap-2.5">
                                <CatalogThumb
                                    catalogId={catalogId}
                                    name={task.name}
                                    size="sm"
                                    className="mt-0.5 shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                    {detailRef ? (
                                        <button
                                            type="button"
                                            onClick={() => openSearchDetailFromWorkspace(detailRef)}
                                            className={`max-w-full truncate rounded text-left text-sm font-semibold text-[color:var(--wf-accent-text)] hover:underline ${FOCUS_CLASS}`}
                                        >
                                            {task.name}
                                        </button>
                                    ) : (
                                        <div className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{task.name}</div>
                                    )}
                                    <div className="mt-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                        {task.quantity.toLocaleString()} in Foundry · not counted as owned
                                    </div>
                                </div>
                            </div>
                            <div className="mt-2">
                                <button
                                    type="button"
                                    aria-label={`Record claiming ${task.quantity.toLocaleString()} ${task.name} to owned inventory`}
                                    title="Record claiming this completed build to your owned inventory (does not affect Warframe)."
                                    className={`wf-touch-target inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-2 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] sm:min-h-10 ${FOCUS_CLASS}`}
                                    onClick={() => claimFoundryItem(catalogId)}
                                >
                                    Claim {task.quantity.toLocaleString()} to Owned
                                </button>
                            </div>
                        </div>
                    );
                })}
            </WorkspaceSection>

            <WorkspaceSection
                title="Platinum / Currency Summary"
                subtitle="Tracked costs and quick links for currencies managed elsewhere."
                actions={
                    <WorkspaceSegmented>
                        <WorkspaceSegmentedButton active={props.platView === "farming"} onClick={() => props.onPlatViewChange("farming")}>Farming</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={props.platView === "platinum"} onClick={() => props.onPlatViewChange("platinum")}>Platinum</WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                }
                bodyClassName="grid grid-cols-2 gap-2"
            >
                <WorkspaceStat label="Credits" value={creditLine ? (creditLine.remaining > 0 ? `${creditLine.remaining.toLocaleString()} needed` : "Covered") : "No costs"} />
                <WorkspaceStat label="Platinum" value={platinumLine ? (platinumLine.remaining > 0 ? `${platinumLine.remaining.toLocaleString()} needed` : "Covered") : "No costs"} />
                <WorkspaceStat label="Standing" value="Syndicates" hint="View balances in Syndicates." />
                <WorkspaceStat label="Ducats" value="Relics" hint="Plan conversions in Relic Planner." />
            </WorkspaceSection>

            <WorkspaceSection title="Hidden / Unobtainable Items" subtitle="Locked, unavailable, or incomplete acquisition records." bodyClassName="space-y-2">
                {props.hidden.length === 0 ? (
                    <div className="text-sm text-[color:var(--wf-text-muted)]">No hidden items in the current plan.</div>
                ) : props.hidden.slice(0, 8).map((item) => (
                    <div key={String(item.key)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                        <div className="flex min-w-0 items-start justify-between gap-2">
                            <div className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{item.name}</div>
                            <span className="shrink-0 text-xs font-mono text-[color:var(--wf-text-muted)]">×{item.remaining.toLocaleString()}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-[color:var(--wf-text-muted)]">{getHiddenReasonLabel(item, props.evaluateAccess)}</div>
                    </div>
                ))}
                {props.hidden.length > 8 ? <div className="text-xs text-[color:var(--wf-text-dim)]">Showing 8 of {props.hidden.length}; use “Show hidden items” for the full list.</div> : null}
            </WorkspaceSection>
        </div>
    );

    if (props.variant === "desktop") {
        return <aside aria-label="Planner summary" className="sticky top-3 max-h-[calc(100dvh-110px)] min-w-0 overflow-y-auto">{content}</aside>;
    }

    return (
        <div className="sticky top-2 z-20">
            <details className="group rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-overlay)] backdrop-blur">
                <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold text-[color:var(--wf-text-strong)] [&::-webkit-details-marker]:hidden ${FOCUS_CLASS}`}>
                    <span>Planner summary</span>
                    <span className="text-xs font-normal text-[color:var(--wf-text-muted)]">
                        {props.craftableNow.length} craft · {props.pending.length} foundry · {props.hidden.length} hidden
                    </span>
                </summary>
                <div className="max-h-[70dvh] overflow-y-auto border-t border-[color:var(--wf-border-subtle)] p-3">{content}</div>
            </details>
        </div>
    );
}

export default function Requirements() {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const { accessibilityMode, spoilerProtection } = useFarmingPlannerPreferences();
    const isBelowLg = useBelowLgViewport();

    const { syndicates, goals, completedPrereqs, inventory, mastery, masteryRank, nodeCompletedMap, railjackIntrinsics } = useTrackerStore(
        useShallow((s) => ({
            syndicates: s.state.syndicates ?? EMPTY_LIST,
            goals: s.state.goals ?? EMPTY_LIST,
            completedPrereqs: s.state.prereqs?.completed ?? EMPTY_BOOLEAN_MAP,
            inventory: s.state.inventory,
            mastery: s.state.mastery,
            masteryRank: s.state.player?.masteryRank ?? null,
            nodeCompletedMap: s.state.missions?.nodeCompleted ?? EMPTY_BOOLEAN_MAP,
            railjackIntrinsics: s.state.intrinsics?.railjack ?? EMPTY_NUMBER_MAP,
        }))
    );
    const effectiveCompletedPrereqs = useMemo(
        () => deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventory.counts ?? {}),
        [completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventory.counts],
    );

    const activePlanGoals = useMemo(
        () => normalizeSharedCatalogGoals(goals, completedPrereqs, spoilerProtection).filter(isGoalActive),
        [goals, completedPrereqs, spoilerProtection],
    );
    const visibleGoalLabelsById = useMemo(
        () => getVisibleFarmingGoalLabelsById(activePlanGoals, completedPrereqs, spoilerProtection),
        [activePlanGoals, completedPrereqs, spoilerProtection],
    );

    const [mode, setMode] = useState<RequirementViewMode>("overlap");
    const [query, setQuery] = useState("");
    const deferredQuery = normalize(useDeferredValue(query));
    const [showHidden, setShowHidden] = useState(false);
    const worldState = useWorldStateData();
    const evaluateSourceAccess = useMemo(
        () => createCatalogSourceAccessEvaluator({
            completedPrereqs: effectiveCompletedPrereqs,
            counts: inventory.counts ?? {},
            vaultTrader: worldState?.vaultTrader,
        }),
        [effectiveCompletedPrereqs, inventory.counts, worldState?.vaultTrader],
    );
    const [storedHiddenSourceFilters, setHiddenSourceFilters] = useState<Set<string>>(() => loadHiddenSourceFilters());
    const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
    const sourceMenuId = useId();
    const sourceMenuPanelRef = useRef<HTMLDivElement>(null);
    const sourceMenuTriggerRef = useRef<HTMLButtonElement>(null);
    const [sourceFilterGranularity, setSourceFilterGranularity] = useState<SourceFilterGranularity>(() => loadSourceFilterGranularity());
    const [targetFamily, setTargetFamily] = useState<FarmingRouteFamily>("all");
    const [expandedOverlapItems, setExpandedOverlapItems] = useState<Set<string>>(new Set());
    // "farming" = default farming view (platinum excluded from overlap/targeted display)
    // "platinum" = platinum cost summary view
    const [platView, setPlatView] = useState<"farming" | "platinum">("farming");

    useEffect(() => {
        if (!sourceMenuOpen) return;
        const focusTrigger = () => sourceMenuTriggerRef.current?.focus({ preventScroll: true });
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented || hasOpenAccessibleDialogs()) return;
            event.preventDefault();
            setSourceMenuOpen(false);
            focusTrigger();
        };
        const onClick = (event: MouseEvent) => {
            const panel = sourceMenuPanelRef.current;
            const { target } = event;
            if (!panel || !(target instanceof Node) || panel.contains(target) || sourceMenuTriggerRef.current?.contains(target)) return;
            setSourceMenuOpen(false);
            // Keep focus on another control if the user deliberately clicked it.
            if (document.activeElement === document.body || panel.contains(document.activeElement)) focusTrigger();
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("click", onClick);
        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("click", onClick);
        };
    }, [sourceMenuOpen]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        window.localStorage.setItem(
            FARMING_SOURCE_FILTER_GRANULARITY_STORAGE_KEY,
            sourceFilterGranularity,
        );
    }, [sourceFilterGranularity]);

    const requirements = useMemo(() => {
        return buildRequirementsSnapshot({
            syndicates,
            goals: activePlanGoals,
            completedPrereqs: effectiveCompletedPrereqs,
            inventory,
            accessibilityMode,
            spoilerProtection,
            explicitCompletedPrereqs: completedPrereqs,
            vaultTrader: worldState?.vaultTrader,
            // Farming page always shows all remaining rank requirements so players can
            // plan their full farming runs, not just the immediate next rank.
            syndicateScope: "allRemaining"
        });
    }, [syndicates, activePlanGoals, effectiveCompletedPrereqs, completedPrereqs, inventory, accessibilityMode, spoilerProtection, worldState?.vaultTrader]);

    const farming = useMemo(() => {
        return buildFarmingSnapshot({
            requirements,
            completedPrereqs: effectiveCompletedPrereqs,
            explicitCompletedPrereqs: completedPrereqs,
            accessibilityMode,
            spoilerProtection,
        });
    }, [requirements, effectiveCompletedPrereqs, completedPrereqs, accessibilityMode, spoilerProtection]);

    const playerHiddenItems = useMemo(() => farming.hidden.filter((item) => item.reason !== "internal-record"), [farming.hidden]);
    const visiblePending = useMemo(() => {
        if (!spoilerProtection || farming.pending.length === 0) return farming.pending;
        return farming.pending.filter((item) => {
            const media = resolveCatalogMediaEntry({
                id: String(item.key),
                name: item.name,
                spoilerProtection,
                completedPrereqs: effectiveCompletedPrereqs,
            });
            return media.status !== "spoiler_concealed" && !isEntitySpoilerConcealed({
                catalogId: String(item.key),
                spoilerPrereq: media.spoilerPrereq,
                spoilerProtection,
                completedPrereqs: effectiveCompletedPrereqs,
            });
        });
    }, [farming.pending, spoilerProtection, effectiveCompletedPrereqs]);

    const sourceOptions = useMemo(() => {
        const seen = new Map<string, SourceFilterOption>();

        for (const line of farming.targeted) {
            for (const source of line.sources ?? []) {
                const sourceId = String(source.sourceId);
                const key = getSourceFilterKey(sourceId, source.sourceLabel, sourceFilterGranularity);
                const existing = seen.get(key);
                if (existing) {
                    existing.count += 1;
                    continue;
                }
                seen.set(key, {
                    key,
                    label: getSourceFilterLabel(sourceId, source.sourceLabel, sourceFilterGranularity),
                    count: 1,
                });
            }
        }

        for (const item of farming.hidden) for (const source of item.unverifiedSources ?? []) {
            if (!canShowFarmingCatalogItem(String(item.key), completedPrereqs, spoilerProtection)
                || !canShowFarmingSource(source.sourceId, source.label, completedPrereqs, spoilerProtection)) continue;
            const key = getSourceFilterKey(source.sourceId, source.label, sourceFilterGranularity);
            const existing = seen.get(key);
            if (existing) existing.count += 1;
            else seen.set(key, { key, label: getSourceFilterLabel(source.sourceId, source.label, sourceFilterGranularity), count: 1 });
        }

        return Array.from(seen.values()).sort((a, b) => a.label.localeCompare(b.label));
    }, [farming.targeted, farming.hidden, sourceFilterGranularity, completedPrereqs, spoilerProtection]);

    const allValidSourceFilterKeys = useMemo(() => {
        const keys = new Set<string>();
        for (const line of farming.targeted) {
            for (const source of line.sources ?? []) {
                const sourceId = String(source.sourceId);
                keys.add(getSourceFilterKey(sourceId, source.sourceLabel, "category"));
                keys.add(getSourceFilterKey(sourceId, source.sourceLabel, "source"));
            }
        }
        for (const item of farming.hidden) for (const source of item.unverifiedSources ?? []) {
            keys.add(getSourceFilterKey(source.sourceId, source.label, "category"));
            keys.add(getSourceFilterKey(source.sourceId, source.label, "source"));
        }
        return keys;
    }, [farming.targeted, farming.hidden]);

    const hiddenSourceFilters = useMemo(() => new Set([...storedHiddenSourceFilters]
        .filter((key) => allValidSourceFilterKeys.has(key))), [storedHiddenSourceFilters, allValidSourceFilterKeys]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        window.localStorage.setItem(FARMING_SOURCE_FILTER_STORAGE_KEY, JSON.stringify(Array.from(hiddenSourceFilters)));
    }, [hiddenSourceFilters]);

    const sourceFilteredTargeted = useMemo(() => {
        return farming.targeted
            .map((line) => ({
                ...line,
                sources: (line.sources ?? []).filter(
                    (source) => !sourceMatchesHiddenFilter(String(source.sourceId), source.sourceLabel, hiddenSourceFilters),
                ),
            }))
            .filter((line) => line.sources.length > 0);
    }, [farming.targeted, hiddenSourceFilters]);

    const sourceFilteredOverlap = useMemo(() => {
        return farming.overlap.filter(
            (group) => !sourceMatchesHiddenFilter(String(group.sourceId), group.sourceLabel, hiddenSourceFilters),
        );
    }, [farming.overlap, hiddenSourceFilters]);

    const unverifiedGroups = useMemo(() => {
        const groups = new Map<string, { label: string; goalIds: Set<string>; items: Map<string, { name: string; remaining: number }> }>();
        const q = deferredQuery;
        for (const item of farming.hidden) {
            if (item.reason !== "unknown-acquisition" || !canShowFarmingCatalogItem(String(item.key), completedPrereqs, spoilerProtection)) continue;
            for (const source of item.unverifiedSources ?? []) {
                if (!canShowFarmingSource(source.sourceId, source.label, completedPrereqs, spoilerProtection)
                    || !isUsefulUnverifiedFarmingSource(source.sourceId, source.label)
                    || sourceMatchesHiddenFilter(source.sourceId, source.label, hiddenSourceFilters)) continue;
                if (q && !normalize(item.name).includes(q) && !normalize(source.label).includes(q) && !normalize(source.sourceId).includes(q)) continue;
                const group = groups.get(source.sourceId) ?? { label: source.label, goalIds: new Set<string>(), items: new Map() };
                group.items.set(String(item.key), { name: item.name, remaining: item.remaining });
                for (const id of item.goalIds ?? []) group.goalIds.add(id);
                groups.set(source.sourceId, group);
            }
        }
        return [...groups.entries()].sort((a, b) => b[1].goalIds.size - a[1].goalIds.size
            || b[1].items.size - a[1].items.size || a[1].label.localeCompare(b[1].label));
    }, [farming.hidden, completedPrereqs, spoilerProtection, hiddenSourceFilters, deferredQuery]);

    // Build a lookup map from requirements so targeted cards can show have/totalNeed.
    const reqLineByKey = useMemo(() => {
        const m = new Map<string, { have: number; totalNeed: number; catalogId?: string }>();
        for (const l of requirements.itemLines) {
            m.set(String(l.key), { have: l.have, totalNeed: l.totalNeed, catalogId: String(l.key) });
        }
        return m;
    }, [requirements.itemLines]);

    const wantedSideGoalsBySource = useMemo(() => {
        const map = new Map<string, WantedSideGoal[]>();

        for (const goal of activePlanGoals) {
            const goalKind = getGoalCatalogKind(goal);
            if (goalKind === "item") continue;

            const qty = Math.max(1, Number(goal.qty ?? 1) || 1);
            const have = getOwnedCountForGoal(goal, inventory);
            const remaining = Math.max(0, qty - have);
            if (remaining <= 0) continue;

            const cid = String(goal.catalogId);
            const name = FULL_CATALOG.recordsById[cid as keyof typeof FULL_CATALOG.recordsById]?.displayName ?? cid;
            const acquisition = getAcquisitionByCatalogId(cid as never);
            for (const sourceId of acquisition?.sources ?? []) {
                const sourceLabel = SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX]?.label ?? String(sourceId);
                if (!canShowFarmingSource(String(sourceId), sourceLabel, completedPrereqs, spoilerProtection)) continue;
                const key = String(sourceId);
                const rows = map.get(key) ?? [];
                rows.push({ key: cid, name, type: goalKind, remaining });
                map.set(key, rows);
            }
        }

        for (const [sourceId, rows] of map.entries()) {
            const deduped = new Map<string, WantedSideGoal>();
            for (const row of rows) deduped.set(row.key, row);
            map.set(
                sourceId,
                Array.from(deduped.values()).sort((a, b) => {
                    if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                    return a.name.localeCompare(b.name);
                }),
            );
        }

        return map;
    }, [activePlanGoals, inventory, completedPrereqs, spoilerProtection]);

    const filteredTargeted = useMemo(() => {
        const q = deferredQuery;
        if (!q) return sourceFilteredTargeted;

        return sourceFilteredTargeted.filter((l) => {
            if (normalize(l.name).includes(q)) return true;
            if (normalize(String(l.key)).includes(q)) return true;

            return (l.sources ?? []).some(
                (s) => normalize(s.sourceLabel).includes(q) || normalize(String(s.sourceId)).includes(q)
            );
        });
    }, [sourceFilteredTargeted, deferredQuery]);

    const visibleTargeted = useMemo(() => {
        if (targetFamily === "all") return filteredTargeted;
        return filteredTargeted.flatMap((line) => {
            const sources = line.sources.filter((source) => getFarmingRouteFamily(String(source.sourceId), source.sourceLabel) === targetFamily);
            return sources.length > 0 ? [{ ...line, sources }] : [];
        });
    }, [filteredTargeted, targetFamily]);

    const routeFamilyCounts = useMemo(() => {
        const counts: Record<FarmingRouteFamily, number> = { all: 0, direct: 0, relic: 0, "vendor-quest": 0 };
        for (const line of sourceFilteredTargeted) {
            if (line.sources.length > 0) counts.all += 1;
            const families = new Set(line.sources.map((source) => getFarmingRouteFamily(String(source.sourceId), source.sourceLabel)));
            for (const family of families) counts[family] += 1;
        }
        return counts;
    }, [sourceFilteredTargeted]);

    const filteredOverlap = useMemo(() => {
        const q = deferredQuery;
        if (!q) return sourceFilteredOverlap;

        return sourceFilteredOverlap.filter((g) => {
            if (normalize(g.sourceLabel).includes(q)) return true;
            if (normalize(String(g.sourceId)).includes(q)) return true;

            return (g.items ?? []).some((it) => normalize(it.name).includes(q) || normalize(String(it.key)).includes(q));
        });
    }, [sourceFilteredOverlap, deferredQuery]);

    const filteredHidden = useMemo(() => {
        if (!showHidden) return [];
        const q = deferredQuery;
        if (!q) return playerHiddenItems;

        return playerHiddenItems.filter((h) => {
            if (normalize(h.name).includes(q)) return true;
            if (normalize(String(h.key)).includes(q)) return true;
            return normalize(h.reason).includes(q);
        });
    }, [playerHiddenItems, deferredQuery, showHidden]);

    const relicOverlapSummaries = useMemo(
        () => groupRelicOverlapByExactItemSet(filteredTargeted),
        [filteredTargeted],
    );

    const singleOverlapTails = useMemo(
        () => partitionSingleItemOverlapTails(filteredOverlap),
        [filteredOverlap],
    );

    const partitionedUnverified = useMemo(
        () => partitionUnverifiedRelicGroups(unverifiedGroups),
        [unverifiedGroups],
    );
    const platinumLine = requirements.currencyLines.find((cl) => cl.key === "platinum");
    const topSessionFarmingSources = useMemo<SessionFarmingSourceInput[]>(
        () =>
            sourceFilteredOverlap.slice(0, 3).map((group) => ({
                sourceId: String(group.sourceId),
                sourceLabel: formatSourceDisplayLabel(group.sourceLabel || String(group.sourceId)),
                goalCount: group.goalCount,
                itemCount: group.itemCount,
                jumpHash: sourceIdToStarChartNodeId(String(group.sourceId)) ? "#/star-chart" : "#/farming",
            })),
        [sourceFilteredOverlap],
    );
    const handleSessionPlannerNavigate = (hash: SessionJumpHash) => {
        if (hash === "#/world-state") setActivePage("world_state");
        else if (hash === "#/syndicates") setActivePage("syndicates");
        else if (hash === "#/star-chart") setActivePage("starchart");
        else setActivePage("requirements");
    };
    const plannerSummary = (
        <PlannerSummaryRail
            variant={isBelowLg ? "mobile" : "desktop"}
            craftableNow={farming.craftableNow}
            pending={visiblePending}
            currencyLines={requirements.currencyLines}
            counts={inventory.counts ?? EMPTY_NUMBER_MAP}
            hidden={playerHiddenItems}
            evaluateAccess={evaluateSourceAccess}
            platView={platView}
            onPlatViewChange={setPlatView}
        />
    );

    return (
        <div className="mx-auto w-full max-w-[1760px] min-w-0 space-y-6">
            <WorkspaceHero
                eyebrow="Planning Workspace"
                title="Farming Planner"
                description="Farm missions that advance multiple goals at once."
                actions={
                    <>
                        <WorkspaceAction onClick={() => setActivePage("goals")}>Open Goals</WorkspaceAction>
                        <WorkspaceAction onClick={() => setActivePage("starchart")}>Open Star Chart</WorkspaceAction>
                        <WorkspaceAction onClick={() => setActivePage("relic_planner")}>Open Relic Planner</WorkspaceAction>
                    </>
                }
                stats={
                    <>
                        <MiniStat label="Active goals" value={activePlanGoals.length.toLocaleString()} />
                        <MiniStat
                            label="Plat gap"
                            value={platinumLine && (platinumLine.remaining ?? platinumLine.totalNeed) > 0
                                ? `${(platinumLine.remaining ?? platinumLine.totalNeed).toLocaleString()} ◈`
                                : "Covered"}
                        />
                    </>
                }
            />

            {isBelowLg ? plannerSummary : null}

            <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
                <div className="min-w-0 space-y-4">
                    <FarmRightNowPanel
                        worldState={worldState}
                        itemLines={requirements.itemLines}
                        targeted={farming.targeted}
                        inventory={inventory}
                        mastery={mastery}
                        onWorldState={() => setActivePage("world_state")}
                        onStarChart={(nodeId) => {
                            setPendingStarChartNodeId(nodeId);
                            setActivePage("starchart");
                        }}
                    />

                    <SessionTimePlannerPanel
                        activeGoalCount={activePlanGoals.length}
                        topFarmingSources={topSessionFarmingSources}
                        onNavigate={handleSessionPlannerNavigate}
                    />

            {activePlanGoals.length === 0 ? (
                <WorkspacePanel className="border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-4 py-4 sm:px-5" aria-labelledby="requirements-empty-title">
                    <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">Start with a target</div>
                        <h2 id="requirements-empty-title" className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">No active goals yet</h2>
                        <p className="mt-1 max-w-2xl text-sm leading-6 text-[color:var(--wf-text-muted)]">Add an item, mod, or arcane in Goals to build a farming plan, or use Mastery to find your next unlock.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            <WorkspaceAction onClick={() => setActivePage("goals")}>Open Goals</WorkspaceAction>
                            <WorkspaceAction onClick={() => setActivePage("mastery")}>Open Mastery Planner</WorkspaceAction>
                        </div>
                    </div>
                </WorkspacePanel>
            ) : null}

            <Section
                title="Farming"
                subtitle="Farm routes that advance your active goals."
            >
                <WorkspaceCommandBar className="mt-4">
                    {/* Targeting and overlap views use the same shared recursive plan. */}
                <WorkspaceFilterBar>
                    <WorkspaceSegmented className="max-w-full flex-wrap">
                        <WorkspaceSegmentedButton
                            active={mode === "overlap"}
                            onClick={() => setMode("overlap")}
                            className="min-h-10"
                        >
                            Overlap & Top Routes
                        </WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton
                            active={mode === "targeted"}
                            onClick={() => setMode("targeted")}
                            className="min-h-10"
                        >
                            Targeted Farming
                        </WorkspaceSegmentedButton>
                    </WorkspaceSegmented>

                    <WorkspaceFilterGroup>
                        <WorkspaceAction
                            className="min-h-10 rounded-lg border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-surface-strong)]"
                            onClick={() => setActivePage("inventory")}
                        >
                            Open Inventory
                        </WorkspaceAction>
                        <div className="relative max-sm:w-full">
                            <button
                                ref={sourceMenuTriggerRef}
                                type="button"
                                aria-expanded={sourceMenuOpen}
                                aria-controls={sourceMenuId}
                                className={`min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-surface-strong)] ${FOCUS_CLASS}`}
                                onClick={() => setSourceMenuOpen((open) => !open)}
                            >
                                {hiddenSourceFilters.size > 0
                                    ? `Customize Sources (${hiddenSourceFilters.size} hidden)`
                                    : "Customize Sources"}
                            </button>
                            <div ref={sourceMenuPanelRef} id={sourceMenuId} role="group" aria-label="Source Filters" hidden={!sourceMenuOpen} className="wf-popover absolute left-0 top-[calc(100%+0.5rem)] z-20 w-72 max-w-full rounded-2xl border p-3 backdrop-blur sm:left-auto sm:right-0 sm:max-w-[calc(100vw-2rem)]">
                                {sourceMenuOpen && <>
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                                            Source Filters
                                        </div>
                                        <button
                                            type="button"
                                            className={`min-h-11 rounded px-1 text-xs text-[color:var(--wf-text)] underline hover:text-[color:var(--wf-text-strong)] disabled:no-underline disabled:opacity-40 ${FOCUS_CLASS}`}
                                            disabled={hiddenSourceFilters.size === 0}
                                            onClick={() => setHiddenSourceFilters(new Set())}
                                        >
                                            Show all
                                        </button>
                                    </div>
                                    <div role="group" aria-label="Filter sources by" className="mt-3 flex gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-1">
                                        <button
                                            type="button"
                                            aria-pressed={sourceFilterGranularity === "category"}
                                            className={[
                                                `min-h-11 flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${FOCUS_CLASS}`,
                                                sourceFilterGranularity === "category"
                                                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)]",
                                            ].join(" ")}
                                            onClick={() => setSourceFilterGranularity("category")}
                                        >
                                            Categories
                                        </button>
                                        <button
                                            type="button"
                                            aria-pressed={sourceFilterGranularity === "source"}
                                            className={[
                                                `min-h-11 flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${FOCUS_CLASS}`,
                                                sourceFilterGranularity === "source"
                                                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)]",
                                            ].join(" ")}
                                            onClick={() => setSourceFilterGranularity("source")}
                                        >
                                            Individual
                                        </button>
                                    </div>
                                    <div className="mt-3 max-h-80 space-y-2 overflow-auto pr-1">
                                        {sourceOptions.length === 0 ? (
                                            <div className="text-sm text-[color:var(--wf-text-muted)]">No actionable farming sources yet.</div>
                                        ) : (
                                            sourceOptions.map((option) => {
                                                const visible = !hiddenSourceFilters.has(option.key);
                                                return (
                                                    <label key={option.key} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-[color:var(--wf-text)]">
                                                        <input
                                                            type="checkbox"
                                                            checked={visible}
                                                            className={`accent-[color:var(--wf-accent-primary)] ${FOCUS_CLASS}`}
                                                            onChange={(e) => {
                                                                const checked = e.currentTarget.checked;
                                                                setHiddenSourceFilters((current) => {
                                                                    const next = new Set(current);
                                                                    if (checked) next.delete(option.key);
                                                                    else next.add(option.key);
                                                                    return next;
                                                                });
                                                            }}
                                                        />
                                                        <span className="flex-1">
                                                            {option.label}
                                                            <span className="ml-2 text-xs text-[color:var(--wf-text-dim)]">{option.count}</span>
                                                        </span>
                                                    </label>
                                                );
                                            })
                                        )}
                                    </div>
                                </>}
                            </div>
                        </div>
                    </WorkspaceFilterGroup>
                </WorkspaceFilterBar>

                {/* Credit costs — always shown when non-zero (not platinum) */}
                {requirements.currencyLines.some(cl => cl.key === "credits" && cl.totalNeed > 0) && (
                    <div className="mt-4 space-y-2">
                        <div className="text-xs uppercase tracking-wide text-[color:var(--wf-text-dim)] font-semibold">Credit costs (rank-ups)</div>
                        <div className="flex flex-wrap gap-3">
                            {requirements.currencyLines
                                .filter(cl => cl.key === "credits")
                                .map(cl => <CurrencyCostChip key={cl.key} line={cl} />)}
                        </div>
                    </div>
                )}

                {/* Search */}
                <div className="mt-4">
                    <input
                        aria-label="Search items or farming sources"
                        className="min-h-11 w-full rounded-lg bg-[color:var(--wf-surface-1)] border border-[color:var(--wf-border-strong)] px-3 py-2 text-[color:var(--wf-text-strong)] text-sm placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="Search items or sources…"
                    />
                </div>

                <WorkspaceFilterGroup className="mt-3">
                    <PillButton
                        label={showHidden ? "Hide hidden items" : `Show hidden items (${playerHiddenItems.length})`}
                        active={showHidden}
                        onClick={() => setShowHidden(v => !v)}
                    />
                    <PillButton
                        label="Farming View"
                        active={platView === "farming"}
                        onClick={() => setPlatView("farming")}
                    />
                    <PillButton
                        label={`Platinum View${requirements.currencyLines.some(cl => cl.key === "platinum" && cl.totalNeed > 0) ? ` (${(requirements.currencyLines.find(cl => cl.key === "platinum")?.remaining ?? 0).toLocaleString()} ◈ needed)` : ""}`}
                        active={platView === "platinum"}
                        onClick={() => setPlatView("platinum")}
                    />
                </WorkspaceFilterGroup>
                <WorkspaceFilterGroup className="mt-3">
                    {([
                        ["all", "All sources"],
                        ["direct", "Direct"],
                        ["relic", "Relic"],
                        ["vendor-quest", "Vendors / quests"],
                    ] as Array<[FarmingRouteFamily, string]>).map(([family, label]) => (
                        <PillButton
                            key={family}
                            label={`${label} (${routeFamilyCounts[family]})`}
                            active={targetFamily === family}
                            onClick={() => setTargetFamily(family)}
                        />
                    ))}
                </WorkspaceFilterGroup>
                </WorkspaceCommandBar>
            </Section>

            {/* Platinum view */}
            {platView === "platinum" && (
                <Section
                    title="Platinum Cost Summary"
                    subtitle="Platinum purchase price for each goal item (from the in-game Market), plus any syndicate rank-up platinum costs."
                >
                    {requirements.currencyLines.filter(cl => cl.key === "platinum" && cl.totalNeed > 0).length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No platinum costs found. Add warframes, weapons, or other purchasable items as goals to see their market prices here.
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {requirements.currencyLines
                                .filter(cl => cl.key === "platinum")
                                .map(cl => {
                                    const remaining = cl.remaining ?? cl.totalNeed;
                                    const isMet = remaining <= 0;
                                    return (
                                        <div key={cl.key}>
                                            <div className={[
                                                "rounded-xl border px-4 py-3 flex items-center gap-4 mb-3",
                                                isMet ? "border-green-800/40 bg-green-950/20" : "border-indigo-800/40 bg-indigo-950/20"
                                            ].join(" ")}>
                                                <div className="text-3xl">◈</div>
                                                <div className="flex-1">
                                                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Total Platinum</div>
                                                    <div className={["text-sm font-mono font-semibold", isMet ? "text-green-400" : "text-indigo-300"].join(" ")}>
                                                        {isMet
                                                            ? `✓ Covered (have ${cl.have.toLocaleString()} ◈)`
                                                            : `${remaining.toLocaleString()} ◈ still needed`}
                                                    </div>
                                                    {!isMet && cl.have > 0 && (
                                                        <div className="text-xs text-[color:var(--wf-text-muted)] mt-0.5">
                                                            Have {cl.have.toLocaleString()} ◈ · Total required {cl.totalNeed.toLocaleString()} ◈
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Per-source breakdown */}
                                            {cl.sources.length > 0 && (
                                                <div className="space-y-1.5">
                                                    <div className="text-xs uppercase tracking-wide text-[color:var(--wf-text-dim)] font-semibold px-1">Breakdown by item / rank-up</div>
                                                    {cl.sources.map((s, i) => (
                                                        <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 flex items-center justify-between gap-2">
                                                            <div className="text-xs text-[color:var(--wf-text)] min-w-0">
                                                                <span className="font-semibold">{s.name}</span>
                                                                {s.label && <span className="text-[color:var(--wf-text-dim)]"> · {s.label}</span>}
                                                            </div>
                                                            <div className="text-xs font-mono text-indigo-300 shrink-0">{s.need.toLocaleString()} ◈</div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                        </div>
                    )}
                </Section>
            )}

            {/* Hidden items */}
            {showHidden && (
                <Section title="Locked, unavailable & unknown" subtitle="Needs with locked or incomplete sources.">
                    {filteredHidden.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No hidden items match the search.
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {filteredHidden.map((h) => {
                                const sourceDetails = getVisibleHiddenSourceDetails(h.blockedBySources?.map(String), completedPrereqs, spoilerProtection);
                                return (
                                    <div key={String(h.key)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="text-sm font-semibold break-words">{h.name}</div>
                                            {!spoilerProtection && (h.blockedByRecipeComponents?.length ?? 0) > 0 && (
                                                <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-0.5 break-words">
                                                    Blocked components: {h.blockedByRecipeComponents?.map((component) => component.name).join(", ")}
                                                </div>
                                            )}
                                            {sourceDetails.labels.length > 0 && (
                                                <div className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">Possible routes: {sourceDetails.labels.join(", ")}</div>
                                            )}
                                            {sourceDetails.canShowPrerequisites && (h.missingPrereqs?.length ?? 0) > 0 && (
                                                <div className="mt-1 text-[11px] text-amber-200/80">
                                                    {h.reason === "unconfirmed-prereqs" ? "Progress not recorded: " : "Missing: "}{h.missingPrereqs?.map((id) => PREREQUISITE_LABEL_BY_ID.get(String(id)) ?? String(id)).join(", ")}
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-xs text-[color:var(--wf-text-muted)]">Need {h.remaining.toLocaleString()}</span>
                                            <span className="text-[10px] rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[color:var(--wf-text-muted)] font-mono">
                                                {getHiddenReasonLabel(h, evaluateSourceAccess)}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Section>
            )}

            {/* Targeted farming */}
            {platView === "farming" && mode === "targeted" && (
                <Section
                    title="Targeted Farming"
                    subtitle={`${visibleTargeted.length.toLocaleString()} item${visibleTargeted.length !== 1 ? "s" : ""} in ${targetFamily === "all" ? "all source types" : targetFamily === "direct" ? "direct farming" : targetFamily === "relic" ? "relic opening" : "vendors and quests"}`}
                >
                    {visibleTargeted.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                            {deferredQuery ? "No items match the search." : targetFamily !== "all" ? "No items have sources in this group." : "No actionable items. Add goals or syndicate rank-ups to get started."}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {visibleTargeted.map((l) => {
                                const detail = reqLineByKey.get(String(l.key));
                                const have = detail?.have ?? 0;
                                const totalNeed = detail?.totalNeed ?? l.remaining;
                                const pct = totalNeed > 0 ? Math.min(100, Math.round((have / totalNeed) * 100)) : 0;
                                const catalogId = String(l.key);
                                const primeAvailability = getPrimeAvailabilityStatus(catalogId, worldState);
                                const beneficiaryGoalNames = (l.goalIds ?? [])
                                    .map((goalId) => visibleGoalLabelsById.get(goalId))
                                    .filter((name): name is string => Boolean(name));

                                return (
                                    <div key={String(l.key)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <CatalogThumb
                                                        catalogId={catalogId}
                                                        name={l.name}
                                                        size="sm"
                                                        className="shrink-0"
                                                    />
                                                    <span className="text-sm font-semibold break-words">{l.name}</span>
                                                    {primeAvailability === "vaulted" && (
                                                        <span
                                                            className="text-[10px] px-1.5 py-0.5 rounded border border-red-700/50 bg-red-950/40 text-red-400 font-semibold shrink-0"
                                                            title="This prime item is vaulted — obtain via trading or Prime Resurgence (Varzia)"
                                                        >
                                                            VAULTED
                                                        </span>
                                                    )}
                                                    {primeAvailability === "prime_resurgence" && (
                                                        <span
                                                            className="text-[10px] px-1.5 py-0.5 rounded border border-violet-700/50 bg-violet-950/40 text-violet-300 font-semibold shrink-0"
                                                            title="This prime item is currently obtainable through Varzia's Prime Resurgence relics"
                                                        >
                                                            PRIME RESURGENCE
                                                        </span>
                                                    )}
                                                </div>

                                                {/* Progress bar */}
                                                <div className="mt-1.5 flex items-center gap-2">
                                                    <div className="flex-1 h-1.5 rounded-full bg-[color:var(--wf-surface-strong)] overflow-hidden">
                                                        <div
                                                            className="h-full rounded-full bg-sky-500 transition-all"
                                                            style={{ width: `${pct}%` }}
                                                        />
                                                    </div>
                                                    <InlineCountEditor
                                                        catalogId={catalogId}
                                                        have={have}
                                                        totalNeed={totalNeed}
                                                    />
                                                </div>
                                                {beneficiaryGoalNames.length > 0 && (
                                                    <div className="mt-1 text-[10px] text-cyan-200/80">
                                                        Advances: {beneficiaryGoalNames.join(", ")}
                                                    </div>
                                                )}

                                                <RouteDisclosure label={`farming sources for ${l.name}`}>
                                                    <TargetedRoutes
                                                        catalogId={l.key}
                                                        sources={l.sources}
                                                        onStarChart={(nodeId) => {
                                                            setPendingStarChartNodeId(nodeId);
                                                            setActivePage("starchart");
                                                        }}
                                                        onPage={setActivePage}
                                                    />
                                                </RouteDisclosure>
                                                {(() => {
                                                    const seen = new Map<string, WantedSideGoal>();
                                                    for (const source of l.sources ?? []) {
                                                        for (const row of wantedSideGoalsBySource.get(String(source.sourceId)) ?? []) {
                                                            if (row.key === String(l.key)) continue;
                                                            seen.set(row.key, row);
                                                        }
                                                    }
                                                    const matches = Array.from(seen.values()).sort((a, b) => {
                                                        if (a.type !== b.type) return a.type.localeCompare(b.type);
                                                        if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                                                        return a.name.localeCompare(b.name);
                                                    });
                                                    if (matches.length === 0) return null;
                                                    return (
                                                        <div className="mt-2">
                                                            <div className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Also wanted here</div>
                                                            <div className="mt-1 flex flex-wrap gap-1">
                                                                {matches.slice(0, 6).map((match) => (
                                                                    <span
                                                                        key={match.key}
                                                                        className={[
                                                                            "text-[10px] rounded-full border px-2 py-0.5",
                                                                            match.type === "arcane"
                                                                                ? "border-amber-700/50 bg-amber-950/20 text-amber-300"
                                                                                : "border-cyan-700/50 bg-cyan-950/20 text-cyan-300",
                                                                        ].join(" ")}
                                                                    >
                                                                        {match.name} · {match.remaining} left
                                                                    </span>
                                                                ))}
                                                                {matches.length > 6 && (
                                                                    <span className="text-[10px] rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">
                                                                        +{matches.length - 6} more
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })()}
                                            </div>

                                            <div className="shrink-0 text-right">
                                                <div className="text-xs font-mono text-[color:var(--wf-text-strong)] font-semibold">
                                                    {l.remaining.toLocaleString()} remaining
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Section>
            )}

            {/* Overlap farming */}
            {platView === "farming" && mode === "overlap" && (
                <Section
                    title="Overlap & Top Routes"
                    subtitle={`${(filteredOverlap.length + relicOverlapSummaries.length).toLocaleString()} route groups · ${filteredOverlap.filter((group) => group.itemCount >= 2).length.toLocaleString()} cover 2+ needed items; repetitive relic and single-item routes are grouped`}
                >
                    <div className="mb-3 flex items-center gap-1 text-xs text-[color:var(--wf-text-muted)]">
                        <span>Ranked routes</span>
                        <InfoHint label="Route ranking details">Sources rank by accessible item needs, active goals served, distinct items, then total quantity. Mission times are not estimated; each reward’s chance and drop semantics stay attached to its source evidence.</InfoHint>
                    </div>
                    {filteredOverlap.length === 0 && relicOverlapSummaries.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-sm text-[color:var(--wf-text-muted)]">
                            {deferredQuery ? "No sources match the search." : "No known direct farming routes yet. Try Targeted Farming to review relic, vendor, and quest routes, or inspect the unknown and locked requirements."}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {relicOverlapSummaries.map((summary) => (
                                <RelicOverlapSummary
                                    key={summary.signature}
                                    summary={summary}
                                    onStarChart={(nodeId) => {
                                        setPendingStarChartNodeId(nodeId);
                                        setActivePage("starchart");
                                    }}
                                    onPage={setActivePage}
                                />
                            ))}
                            {filteredOverlap.filter((group) => !singleOverlapTails.hiddenSourceIds.has(String(group.sourceId))).map((g) => {
                                const visibleGoalCount = new Set((g.items ?? []).flatMap((item) => item.goalIds ?? [])
                                    .filter((goalId) => visibleGoalLabelsById.has(goalId))).size;
                                const tailEntry = singleOverlapTails.tailsByAnchorSourceId.get(String(g.sourceId));
                                const tailExpanded = tailEntry ? expandedOverlapItems.has(tailEntry.itemKey) : false;
                                return (
                                <div key={g.sourceId} className="space-y-2">
                                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            {sourceIdToStarChartNodeId(String(g.sourceId)) ? (
                                                <button
                                                    type="button"
                                                    className="text-left text-sm font-semibold text-cyan-200 underline decoration-cyan-800 underline-offset-2 hover:text-cyan-100"
                                                    onClick={() => {
                                                        setPendingStarChartNodeId(sourceIdToStarChartNodeId(String(g.sourceId))!);
                                                        setActivePage("starchart");
                                                    }}
                                                >
                                                    <span className="inline-flex items-center gap-1">{formatSourceDisplayLabel(g.sourceLabel)}<JumpArrowIcon /></span>
                                                </button>
                                            ) : <div className="text-sm font-semibold">{g.sourceLabel}</div>}
                                            {(() => {
                                                const wanted = (wantedSideGoalsBySource.get(String(g.sourceId)) ?? []).filter((row) =>
                                                    !(g.items ?? []).some((it) => String(it.key) === row.key),
                                                );
                                                if (wanted.length === 0) return null;
                                                const modCount = wanted.filter((row) => row.type === "mod").length;
                                                const arcaneCount = wanted.filter((row) => row.type === "arcane").length;
                                                const parts = [
                                                    modCount > 0 ? `${modCount} wanted mod${modCount === 1 ? "" : "s"}` : "",
                                                    arcaneCount > 0 ? `${arcaneCount} wanted arcane${arcaneCount === 1 ? "" : "s"}` : "",
                                                ].filter(Boolean);
                                                return <div className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">Also rewards {parts.join(" and ")}</div>;
                                            })()}
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <div className="text-xs font-mono text-[color:var(--wf-text-muted)]">
                                                {g.itemCount} item{g.itemCount !== 1 ? "s" : ""}
                                            </div>
                                            <div className="text-xs font-mono text-[color:var(--wf-text)] font-semibold">
                                                {g.totalRemaining.toLocaleString()} total remaining
                                            </div>
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                                {g.accessibleItemCount} accessible now
                                                {g.lockedItemCount > 0 ? ` · ${g.lockedItemCount} locked` : ""}
                                                {visibleGoalCount > 0 ? ` · ${visibleGoalCount} active goal${visibleGoalCount === 1 ? "" : "s"}` : ""}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1">
                                        {(g.items ?? []).map((it) => {
                                            const detail = reqLineByKey.get(String(it.key));
                                            const have = detail?.have ?? 0;
                                            const totalNeed = detail?.totalNeed ?? it.remaining;
                                            const itemCatalogId = String(it.key);
                                            const beneficiaryGoalNames = (it.goalIds ?? [])
                                                .map((goalId) => visibleGoalLabelsById.get(goalId))
                                                .filter((name): name is string => Boolean(name));

                                            return (
                                                <div
                                                    key={itemCatalogId}
                                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 flex items-center justify-between gap-2"
                                                >
                                                    <CatalogThumb
                                                        catalogId={itemCatalogId}
                                                        name={it.name}
                                                        size="xs"
                                                        className="shrink-0"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="truncate text-xs text-[color:var(--wf-text)]">
                                                            {it.name}
                                                            {it.progressionLocked && <span className="ml-1 text-[10px] text-amber-300">· locked</span>}
                                                        </div>
                                                        {beneficiaryGoalNames.length > 0 && (
                                                            <div className="mt-0.5 truncate text-[10px] text-cyan-200/75">
                                                                For: {beneficiaryGoalNames.join(", ")}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <InlineCountEditor
                                                        catalogId={String(it.key)}
                                                        have={have}
                                                        totalNeed={totalNeed}
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <OverlapRouteDetails
                                        sourceId={String(g.sourceId)}
                                        items={g.items.map((item) => ({ catalogId: String(item.key), name: item.name }))}
                                    />
                                </div>
                                {tailEntry && (
                                    <details
                                        open={tailExpanded}
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2"
                                    >
                                        <summary
                                            className="cursor-pointer list-none text-xs font-medium text-[color:var(--wf-accent-text)] hover:text-[color:var(--wf-text-strong)]"
                                            onClick={(event) => {
                                                event.preventDefault();
                                                setExpandedOverlapItems((current) => {
                                                    const next = new Set(current);
                                                    if (next.has(tailEntry.itemKey)) next.delete(tailEntry.itemKey);
                                                    else next.add(tailEntry.itemKey);
                                                    return next;
                                                });
                                            }}
                                        >
                                            {tailExpanded ? "Hide extra routes" : `More routes (+${tailEntry.groups.length}) · ${tailEntry.itemName}`}
                                        </summary>
                                        {tailExpanded && (
                                            <div className="mt-2 space-y-2">
                                                {tailEntry.groups.map((tailGroup) => {
                                                    const tailNodeId = sourceIdToStarChartNodeId(String(tailGroup.sourceId));
                                                    return (
                                                        <div key={tailGroup.sourceId} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2 text-xs text-[color:var(--wf-text)]">
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div>
                                                                    {tailNodeId ? (
                                                                        <button
                                                                            type="button"
                                                                            className="text-left font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)]"
                                                                            onClick={() => {
                                                                                setPendingStarChartNodeId(tailNodeId);
                                                                                setActivePage("starchart");
                                                                            }}
                                                                        >
                                                                            <span className="inline-flex items-center gap-1">{formatSourceDisplayLabel(tailGroup.sourceLabel)}<JumpArrowIcon /></span>
                                                                        </button>
                                                                    ) : (
                                                                        <div className="font-semibold text-[color:var(--wf-text-strong)]">{formatSourceDisplayLabel(tailGroup.sourceLabel)}</div>
                                                                    )}
                                                                    <div className="mt-0.5 text-[color:var(--wf-text-muted)]">
                                                                        {tailGroup.totalRemaining.toLocaleString()} remaining · {tailGroup.accessibleItemCount} accessible now
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <OverlapRouteDetails
                                                                sourceId={String(tailGroup.sourceId)}
                                                                items={tailGroup.items.map((item) => ({ catalogId: String(item.key), name: item.name }))}
                                                            />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </details>
                                )}
                                </div>
                                );
                            })}
                        </div>
                    )}
                </Section>
            )}
            {platView === "farming" && farming.adversaryHunts.length > 0 && (
                <details
                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5"
                    data-testid="adversary-weapons-excluded-note"
                >
                    <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[color:var(--wf-text-strong)]">
                            Adversary hunts excluded from immediate farming ({farming.adversaryHunts.length})
                        </span>
                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                            Opportunistic hunts · acquisition still shown in Goals &amp; Dossier
                        </span>
                    </summary>
                    <div className="mt-2.5 space-y-2 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                        <p className="text-xs text-[color:var(--wf-text-muted)]">
                            Kuva, Tenet, and Coda weapons and hunt currencies depend on spawned Adversaries or rotating vendor stock rather than repeatable mission drops, so they are omitted from immediate farming and overlap routes.
                        </p>
                        <div className="space-y-1.5">
                            {farming.adversaryHunts.map((item) => {
                                const catalogId = String(item.key);
                                const detail = reqLineByKey.get(catalogId);
                                const have = detail?.have ?? 0;
                                const totalNeed = detail?.totalNeed ?? item.remaining;
                                return (
                                    <div
                                        key={catalogId}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2"
                                    >
                                        <div className="flex min-w-0 items-center gap-2">
                                            <CatalogThumb catalogId={catalogId} name={item.name} size="sm" className="shrink-0" />
                                            <div className="min-w-0">
                                                <div className="text-xs font-semibold text-[color:var(--wf-text-strong)] break-words">
                                                    {item.name}
                                                </div>
                                                <div className="text-[11px] text-[color:var(--wf-text-muted)] break-words">
                                                    {item.sources.map((s) => formatSourceDisplayLabel(s.sourceLabel)).join(" · ")}
                                                </div>
                                            </div>
                                        </div>
                                        <InlineCountEditor catalogId={catalogId} have={have} totalNeed={totalNeed} />
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </details>
            )}
            {platView === "farming" && mode === "overlap" && accessibilityMode !== "accessible-only" && unverifiedGroups.length > 0 && (
                <Section title="Sources to verify" subtitle="Alternatives to check before farming.">
                    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                        <span>Record your progress to check access:</span>
                        <WorkspaceAction onClick={() => setActivePage("prereqs")}>Prerequisites</WorkspaceAction>
                        <WorkspaceAction onClick={() => setActivePage("starchart")}>Star Chart</WorkspaceAction>
                        <WorkspaceAction onClick={() => setActivePage("syndicates")}>Syndicates</WorkspaceAction>
                    </div>
                    {partitionedUnverified.relicSummaries.length > 0 && (
                        <div className="mb-3 space-y-2">
                            {partitionedUnverified.relicSummaries.map((summary) => (
                                <RelicOverlapSummary
                                    key={`unverified:${summary.signature}`}
                                    summary={{
                                        signature: summary.signature,
                                        items: summary.items,
                                        sources: summary.relics.map((relic) => ({
                                            sourceId: relic.sourceId,
                                            sourceLabel: relic.label,
                                        })),
                                    }}
                                    onStarChart={(nodeId) => {
                                        setPendingStarChartNodeId(nodeId);
                                        setActivePage("starchart");
                                    }}
                                    onPage={setActivePage}
                                />
                            ))}
                        </div>
                    )}
                    {partitionedUnverified.otherGroups.length > 0 && (
                        <>
                            <div className="grid gap-2 sm:grid-cols-2">
                                {partitionedUnverified.otherGroups.slice(0, showHidden ? undefined : 8).map(([sourceId, group]) => (
                                    <div key={sourceId} className="rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                                        <div className="text-sm font-semibold">{formatSourceDisplayLabel(group.label)}</div>
                                        <div className="mt-1 text-xs text-amber-200/80">{sourceId.startsWith("data:relic/") ? "Check relic ownership and availability" : "Access unverified"} · {group.goalIds.size} goal{group.goalIds.size === 1 ? "" : "s"}</div>
                                        {[...group.items].map(([id, item]) => (
                                            <div key={id} className="mt-1 text-xs text-[color:var(--wf-text)]">
                                                {item.name} · need {item.remaining.toLocaleString()}
                                                <RouteDisclosure label={`acquisition methods for ${item.name}`}>
                                                    <ItemAcquisitionMethods catalogId={id} sourceIds={[sourceId]} />
                                                </RouteDisclosure>
                                            </div>
                                        ))}
                                    </div>
                                ))}
                            </div>
                            {!showHidden && partitionedUnverified.otherGroups.length > 8 && (
                                <div className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                                    Showing 8 of {partitionedUnverified.otherGroups.length} sources. Show hidden items to see all.
                                </div>
                            )}
                        </>
                    )}
                </Section>
            )}
                </div>
                {isBelowLg ? null : plannerSummary}
            </div>
        </div>
    );
}
