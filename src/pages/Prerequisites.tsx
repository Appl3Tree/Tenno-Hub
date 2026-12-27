import { useCallback, useEffect, useMemo, useState } from "react";
import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import {
    PREREQ_REGISTRY,
    describePrereqCondition,
    type PrereqCondition,
    type PrereqDef,
} from "../catalog/prereqs/prereqRegistry";
import {
    WorkspaceAction,
    WorkspaceFilterBar,
    WorkspaceFilterGroup,
    WorkspaceHero,
    WorkspaceSection,
    WorkspaceSegmented,
    WorkspaceSegmentedButton,
    WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import { PR, type PrereqId } from "../domain/ids/prereqIds";
import { buildPrereqIndex, computePrereqStatuses } from "../domain/logic/prereqEngine";
import { deriveCompletedMap, isAutoTrackedPrereq } from "../domain/logic/syndicatePrereqs";
import { computeUnlockGraphSnapshot } from "../domain/logic/unlockGraph";
import type { PageKey, UserStateV2 } from "../domain/models/userState";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useTrackerStore } from "../store/store";
import { TAU_PROLOGUE_PREREQUISITES } from "./starChart/starChartAccess";
import { CatalogThumb } from "../components/media/CatalogThumb";
import QUEST_PROFILE_MAP from "../data/_generated/quest-profile-map.auto.json";

type PrereqScope = "quests_key" | "all_gates" | "ready_now";
type StatusFilter = "all" | "incomplete" | "complete";

type BlockerPill = {
    key: string;
    label: string;
    href?: string;
    page?: PageKey;
    targetPrereqId?: string;
};

const EMPTY_COMPLETED_MAP: Record<string, boolean> = {};
const EMPTY_INVENTORY_COUNTS: Record<string, number> = {};
const EMPTY_INTRINSICS: Record<string, number> = {};
const EMPTY_SYNDICATES: UserStateV2["syndicates"] = [];

const QUEST_CATALOG_ID_BY_PREREQ_ID: Readonly<Record<string, string>> = (() => {
    const map: Record<string, string> = {};
    for (const [questPath, prereqId] of Object.entries(QUEST_PROFILE_MAP as Record<string, string>)) {
        if (!map[prereqId]) {
            map[prereqId] = `quest:${questPath}`;
        }
    }
    return map;
})();

const PREREQ_MEDIA_ID_BY_ID: Partial<Record<PrereqId, string>> = {
    [PR.PRELUDE_TO_WAR]: "quest:/Lotus/Types/Keys/NewWarIntroQuest/NewWarIntroKeyChain",
    [PR.THE_HEX_FINALE]: "quest:/Lotus/Types/Keys/1999Quest/1999QuestGoodEndKeyChain",
    [PR.HUB_CETUS]: "starchart:hub:cetus",
    [PR.HUB_FORTUNA]: "starchart:hub:fortuna",
    [PR.HUB_NECRALISK]: "starchart:hub:necralisk",
    [PR.HUB_ZARIMAN]: "starchart:hub:chrysalith",
    [PR.HUB_SANCTUM]: "starchart:hub:sanctum_anatomica",
    [PR.HUB_HOLLVANIA]: "starchart:region:hollvania",
    [PR.HUB_RELAY]: "starchart:hub:relay_larunda",
    [PR.CLAN_DOJO]: "quest:/Lotus/Types/Keys/DojoKey",
    [PR.JUNCTION_MERCURY_VENUS]: "starchart:planet:mercury",
    [PR.JUNCTION_VENUS_EARTH]: "starchart:planet:venus",
    [PR.JUNCTION_EARTH_MARS]: "starchart:planet:mars",
    [PR.JUNCTION_MARS_PHOBOS]: "starchart:planet:phobos",
    [PR.JUNCTION_MARS_CERES]: "starchart:planet:ceres",
    [PR.DEIMOS_ACCESS]: "starchart:planet:deimos",
    [PR.JUNCTION_CERES_JUPITER]: "starchart:planet:jupiter",
    [PR.JUNCTION_JUPITER_EUROPA]: "starchart:planet:europa",
    [PR.JUNCTION_EUROPA_SATURN]: "starchart:planet:saturn",
    [PR.JUNCTION_SATURN_URANUS]: "starchart:planet:uranus",
    [PR.JUNCTION_URANUS_NEPTUNE]: "starchart:planet:neptune",
    [PR.JUNCTION_NEPTUNE_PLUTO]: "starchart:planet:pluto",
    [PR.JUNCTION_PLUTO_SEDNA]: "starchart:planet:eris",
    [PR.JUNCTION_SEDNA_ERIS]: "starchart:planet:sedna",
    [PR.JUNCTION_EARTH_LUA]: "starchart:region:lua",
    [PR.KUVA_FORTRESS_ACCESS]: "starchart:region:kuva_fortress",
    [PR.SYSTEM_URANUS_PROXIMA]: "starchart:region:uranus_proxima",
    [PR.SYSTEM_PROXIMA_SATURN_ACCESS]: "starchart:region:saturn_proxima",
    [PR.SYSTEM_PROXIMA_NEPTUNE_ACCESS]: "starchart:region:neptune_proxima",
    [PR.SYSTEM_PROXIMA_PLUTO_ACCESS]: "starchart:region:pluto_proxima",
    [PR.SYSTEM_PROXIMA_VEIL_ACCESS]: "starchart:region:veil_proxima",
    [PR.ACTIVITY_NIGHTWAVE]: "syndicate:syndicate_nightwave",
    [PR.SYSTEM_ONKKO_VISITED]: "syndicate:syndicate_quills",
    [PR.SYSTEM_HEX_ALL_LIKED]: "syndicate:syndicate_hex_1999",
    [PR.ACTIVITY_CETUS_BOUNTY_COMPLETED]: "starchart:hub:cetus",
    [PR.ACTIVITY_NETRACELLS]: "starchart:hub:sanctum_anatomica",
    [PR.ACTIVITY_CIRCUIT]: "starchart:region:duviri",
    [PR.ACTIVITY_CIRCUIT_STEEL_PATH]: "starchart:region:duviri",
    [PR.ACTIVITY_DUVIRI_STEEL_PATH]: "starchart:region:duviri",
    [PR.ACTIVITY_DUVIRI_EXPERIENCE_COMPLETED]: "starchart:region:duviri",
    [PR.ACTIVITY_DUVIRI_LONE_STORY_COMPLETED]: "starchart:region:duviri",
    [PR.ACTIVITY_CIRCUIT_COMPLETED]: "starchart:region:duviri",
    [PR.SEGMENT_PERSONAL_QUARTERS]: "items:/Lotus/Types/Items/ShipFeatureItems/PersonalQuartersFeatureItem",
    [PR.SEGMENT_VOID_RELIC]: "items:/Lotus/Types/Items/ShipFeatureItems/VoidProjectionFeatureItem",
    [PR.SEGMENT_INCUBATOR]: "items:/Lotus/Types/Items/ShipFeatureItems/GeneticFoundryFeatureItem",
    [PR.SEGMENT_MELEE_UPGRADE]: "items:/Lotus/Types/Items/ShipFeatureItems/ArsenalMeleeFeatureItem",
    [PR.SEGMENT_HELMINTH]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryItem",
    [PR.SEGMENT_HELMINTH_SON_ACCESS]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryItem",
    [PR.HELMINTH_MARKET_BUNDLE]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryItem",
    [PR.SEGMENT_HELMINTH_INVIGORATION]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryUpgradeFeatureItem",
    [PR.SEGMENT_HELMINTH_INVIGORATION_SON_ACCESS]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryUpgradeFeatureItem",
    [PR.SEGMENT_HELMINTH_ARCHON_SHARD]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardFeatureItem",
    [PR.SEGMENT_HELMINTH_COALESCENT]: "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureItem",
    [PR.NECRAMECH_UNLOCKED]: "items:/Lotus/Powersuits/EntratiMech/NechroTech",
    [PR.NECRAMECH_VOIDRIG]: "items:/Lotus/Powersuits/EntratiMech/NechroTech",
    [PR.NECRAMECH_MARKET]: "items:/Lotus/Powersuits/EntratiMech/NechroTech",
    [PR.NECRAMECH_BONEWIDOW]: "items:/Lotus/Powersuits/EntratiMech/ThanoTech",
    [PR.AMP_MOTE]: "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
    [PR.SYSTEM_OPERATOR_AMP]: "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
};

function resolvePrereqThumbProps(def: PrereqDef): { catalogId: string; entityKind?: string } | null {
    const questId = QUEST_CATALOG_ID_BY_PREREQ_ID[def.id];
    if (questId) {
        return { catalogId: questId, entityKind: "quest" };
    }
    const directId = PREREQ_MEDIA_ID_BY_ID[def.id];
    if (directId) {
        return {
            catalogId: directId,
            entityKind: directId.startsWith("quest:") ? "quest" : directId.startsWith("syndicate:") ? "syndicate" : undefined,
        };
    }
    if (def.conditions) {
        for (const cond of def.conditions) {
            if (cond.type === "item_owned") {
                return { catalogId: cond.catalogId };
            }
            if (cond.type === "item_owned_any" && cond.catalogIds.length > 0) {
                return { catalogId: cond.catalogIds[0] };
            }
        }
    }
    if (def.category === "Quests" || def.category === "SideQuests") {
        return { catalogId: def.id, entityKind: "quest" };
    }
    if (def.category === "Railjack") {
        return { catalogId: "items:/Lotus/Types/Game/CrewShip/Ships/RailJack" };
    }
    if (def.category === "Hubs" || def.category === "Segments" || def.category === "Necramech") {
        return { catalogId: def.id };
    }
    return null;
}

function SpoilerLockedThumb({ className = "" }: { className?: string }) {
    return (
        <span
            data-catalog-thumb=""
            data-media-status="spoiler_concealed"
            data-media-treatment="spoiler_concealed"
            aria-hidden="true"
            className={[
                "relative inline-flex h-7 w-7 aspect-square shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-2)] select-none",
                className,
            ].join(" ")}
        >
            <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                className="h-1/2 w-1/2 text-[color:var(--wf-text-dim)]"
            >
                <rect x="5" y="11" width="14" height="9" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
        </span>
    );
}

const CATEGORY_LABELS: Record<string, string> = {
    Quests: "Main Story Quests",
    SideQuests: "Side & Warframe Quests",
    Segments: "Orbiter & Helminth Segments",
    Systems: "Core Systems & Modes",
    Hubs: "Open Worlds & Hubs",
    Necramech: "Necramech",
    Railjack: "Railjack",
};

const CATEGORY_ORDER = [
    "Quests",
    "SideQuests",
    "Segments",
    "Hubs",
    "Systems",
    "Necramech",
    "Railjack",
] as const;

const QUESTS_AND_KEY_CATEGORIES: Readonly<Record<string, true>> = {
    Quests: true,
    SideQuests: true,
    Segments: true,
};

const VISIBLE_PREREQUISITES = PREREQ_REGISTRY.filter((definition) => definition.category !== "Syndicates");
const VISIBLE_PREREQ_IDS: Readonly<Record<string, true>> = Object.fromEntries(
    VISIBLE_PREREQUISITES.map((d) => [d.id, true as const]),
);

function readPrerequisitesRoute() {
    const route = typeof window === "undefined" ? null : parseRouteHash(window.location.hash);
    const params = route?.page === "prereqs" ? route.params : null;
    const focus = params?.get("focus");
    const target = focus ? VISIBLE_PREREQUISITES.find((def) => def.id === focus) ?? null : null;
    return { target, unknownTarget: Boolean(focus && !target), fromDashboard: params?.get("from") === "dashboard" };
}

const SPOILER_ERA_BY_ID: Partial<Record<PrereqId, string>> = {
    [PR.SECOND_DREAM]: "Arc 2 Story Quest",
    [PR.WAR_WITHIN]: "Arc 2 Story Quest",
    [PR.CHAINS_HARROW]: "Arc 2 Story Quest",
    [PR.APOSTASY]: "Arc 2 Story Quest",
    [PR.SACRIFICE]: "Arc 2 Story Quest",
    [PR.JUNCTION_EARTH_LUA]: "Post-Second-Dream Location",
    [PR.KUVA_FORTRESS_ACCESS]: "Post-War-Within Location",
    [PR.SYSTEM_ONKKO_VISITED]: "Post-War-Within Unlock",
    [PR.AMP_MOTE]: "Post-War-Within Equipment",
    [PR.SYSTEM_OPERATOR_AMP]: "Post-War-Within Equipment",
    [PR.SEGMENT_PERSONAL_QUARTERS]: "Post-War-Within Segment",
    [PR.OCTAVIA_ANTHEM]: "Post-Second-Dream Side Quest",
    [PR.GLAST_GAMBIT]: "Post-War-Within Side Quest",
    [PR.SILVER_GROVE]: "Post-Second-Dream Side Quest",
    [PR.MASK_REVENANT]: "Post-War-Within Side Quest",
    [PR.ACTIVITY_KUVA_LICH]: "Post-War-Within System",
    [PR.CHIMERA_PROLOGUE]: "Prelude to War Quest",
    [PR.ERRA]: "Prelude to War Quest",
    [PR.PRELUDE_TO_WAR]: "Prelude to War Quest",
    [PR.NEW_WAR]: "The New War Story Quest",
    [PR.VEILBREAKER]: "Post-New-War Quest",
    [PR.JADE_SHADOWS]: "Post-New-War Story Quest",
    [PR.JADE_SHADOWS_CONSTELLATIONS]: "Post-New-War Story Quest",
    [PR.SYSTEM_URANUS_PROXIMA]: "Post-New-War Proxima",
    [PR.SEGMENT_HELMINTH_ARCHON_SHARD]: "Post-New-War Segment",
    [PR.ANGELS_ZARIMAN]: "Post-New-War Story Quest",
    [PR.HUB_ZARIMAN]: "Post-New-War Hub",
    [PR.WHISPERS_WALL]: "Whispers Era Story Quest",
    [PR.HUB_SANCTUM]: "Whispers Era Hub",
    [PR.ACTIVITY_NETRACELLS]: "Whispers Era System",
    [PR.SEGMENT_MELEE_UPGRADE]: "Whispers Era Segment",
    [PR.SEGMENT_HELMINTH_COALESCENT]: "Whispers Era Segment",
    [PR.THE_LOTUS_EATERS]: "1999 Prologue Story Quest",
    [PR.THE_HEX]: "1999 Story Quest",
    [PR.HUB_HOLLVANIA]: "1999 Hub",
    [PR.SYSTEM_HEX_ALL_LIKED]: "1999 Chemistry Milestone",
    [PR.THE_HEX_FINALE]: "1999 Epilogue Quest",
    [PR.ACTIVITY_TECHNOCYTE_CODA]: "1999 Adversary System",
    [PR.THE_OLD_PEACE]: "Update 41 Story Quest",
    [PR.TAU_PROLOGUE]: "Tau Prologue Series",
    [PR.TAU_PROLOGUE_LUA]: "Prologue to Tau Chapter 1",
    [PR.TAU_PROLOGUE_VESSEL]: "Prologue to Tau Chapter 2",
    [PR.TAU_PROLOGUE_ERIS_MORTEM]: "Prologue to Tau Chapter 3",
    [PR.TAU_QUEST]: "Tau System Story Quest",
};


function autoProvenanceLabel(def: PrereqDef): string {
    if (def.validatedBySyndicate || def.validatedByAnySyndicate) return "Auto · Syndicates";
    if (typeof def.validatedByMasteryRank === "number") return "Auto · Mastery Rank";
    if (def.conditions?.some((c) => c.type === "railjack_intrinsic_rank")) return "Auto · Intrinsics";
    if (def.conditions?.some((c) => c.type === "item_owned" || c.type === "item_owned_any" || c.type === "resource_owned")) {
        return "Auto · Inventory";
    }
    if (
        def.label.startsWith("Junction:") ||
        def.conditions?.some((c) => c.type === "star_chart_access" || c.type === "node_complete" || c.type === "junction_complete") ||
        def.id === PR.DEIMOS_ACCESS ||
        def.id === PR.JUNCTION_EARTH_LUA ||
        def.id === PR.KUVA_FORTRESS_ACCESS ||
        def.id === PR.SYSTEM_ERIS_FOCUS_LENS
    ) {
        return "Auto · Star Chart";
    }
    return "Auto-tracked";
}

function routeForCondition(cond: PrereqCondition): { href: string; page: PageKey } | null {
    switch (cond.type) {
        case "node_complete":
        case "junction_complete":
        case "planet_unlock":
        case "star_chart_access":
            return { href: "#/star-chart", page: "starchart" };
        case "syndicate_rank":
            return { href: "#/syndicates", page: "syndicates" };
        case "item_owned":
        case "item_owned_any":
        case "resource_owned":
            return { href: "#/inventory", page: "inventory" };
        case "mastery_rank":
            return { href: "#/mastery", page: "mastery" };
        case "railjack_intrinsic_rank":
            return { href: "#/intrinsics", page: "intrinsics" };
        case "quest_complete":
            return null;
    }
}

function routeForUpstreamPrereq(def: PrereqDef | undefined, id: string): { href: string; page: PageKey } | null {
    if (def?.category === "Syndicates" || def?.validatedBySyndicate || def?.validatedByAnySyndicate) {
        return { href: "#/syndicates", page: "syndicates" };
    }
    if (typeof def?.validatedByMasteryRank === "number") {
        return { href: "#/mastery", page: "mastery" };
    }
    if (id === PR.SYSTEM_ARCHWING_OWNED) {
        return { href: "#/inventory", page: "inventory" };
    }
    if (
        id.startsWith("junction_") ||
        id === PR.DEIMOS_ACCESS ||
        id === PR.ACTIVITY_STEEL_PATH ||
        id === PR.ACTIVITY_NIGHTMARE ||
        id === PR.SYSTEM_ERIS_FOCUS_LENS
    ) {
        return { href: "#/star-chart", page: "starchart" };
    }
    return null;
}

function Chevron({ open }: { open: boolean }) {
    return (
        <svg
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-[color:var(--wf-text-dim)] transition-transform duration-200 ${open ? "rotate-90" : ""}`}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <polyline points="6 3 11 8 6 13" />
        </svg>
    );
}

function ProgressBar({ done, total, className = "" }: { done: number; total: number; className?: string }) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return (
        <div
            aria-hidden="true"
            className={`h-1.5 overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)] ${className}`}
        >
            <div
                className="h-full rounded-full bg-[color:var(--wf-success)] transition-all duration-300"
                style={{ width: `${pct}%` }}
            />
        </div>
    );
}

export default function Prerequisites() {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const completedMap = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_COMPLETED_MAP);
    const setPrereqCompleted = useTrackerStore((s) => s.setPrereqCompleted);
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompletedMap = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_COMPLETED_MAP);
    const steelPathNodeCompleted = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_COMPLETED_MAP);
    const inventoryCounts = useTrackerStore((s) => s.state.inventory.counts ?? EMPTY_INVENTORY_COUNTS);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);
    const profileIntrinsics = useTrackerStore((s) => s.state.intrinsics?.duviri ?? EMPTY_INTRINSICS);
    const masteredItems = useTrackerStore((s) => s.state.mastery?.mastered ?? EMPTY_COMPLETED_MAP);
    const accountObservations = useTrackerStore((s) => s.state.accountObservations);
    const { spoilerProtection } = useFarmingPlannerPreferences();

    const [route, setRoute] = useState(readPrerequisitesRoute);
    const [requestedFocus, setRequestedFocus] = useState(() => route.target ? { id: route.target.id } : null);
    const [scope, setScope] = useState<PrereqScope>(() => route.target && !QUESTS_AND_KEY_CATEGORIES[route.target.category] ? "all_gates" : "quests_key");
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
    const [revealSpoilers, setRevealSpoilers] = useState(false);

    const mergedMap = useMemo(
        () =>
            deriveCompletedMap(
                completedMap,
                syndicates,
                masteryRank,
                nodeCompletedMap,
                railjackIntrinsics,
                inventoryCounts,
                accountObservations,
                steelPathNodeCompleted,
                profileIntrinsics,
                masteredItems,
            ),
        [
            accountObservations,
            completedMap,
            inventoryCounts,
            masteredItems,
            masteryRank,
            nodeCompletedMap,
            profileIntrinsics,
            railjackIntrinsics,
            steelPathNodeCompleted,
            syndicates,
        ],
    );

    const evalContext = useMemo(
        () => ({
            masteryRank,
            nodeCompletedMap,
            inventoryCounts,
            railjackIntrinsics,
            syndicateRankById: Object.fromEntries(syndicates.map((syndicate) => [syndicate.id, syndicate.rank])),
        }),
        [inventoryCounts, masteryRank, nodeCompletedMap, railjackIntrinsics, syndicates],
    );

    const index = useMemo(() => buildPrereqIndex(PREREQ_REGISTRY), []);
    const statuses = useMemo(
        () => computePrereqStatuses(PREREQ_REGISTRY, mergedMap, evalContext),
        [evalContext, mergedMap],
    );
    const snap = useMemo(
        () => computeUnlockGraphSnapshot(mergedMap, PREREQ_REGISTRY, evalContext),
        [evalContext, mergedMap],
    );

    const statusById = useMemo(() => {
        const map: Record<
            string,
            {
                completed: boolean;
                isUnlocked: boolean;
                missingPrereqs: string[];
                missingAnyPrerequisites: string[];
                missingConditions: PrereqCondition[];
            }
        > = {};
        for (const s of statuses) map[s.id] = s;
        return map;
    }, [statuses]);

    const isSpoilerVeiled = (id: string): boolean => {
        if (!spoilerProtection || revealSpoilers) return false;
        if (mergedMap[id] === true) return false;
        return Boolean(SPOILER_ERA_BY_ID[id as PrereqId]);
    };

    const safeLabelFor = (id: string): string => {
        if (isSpoilerVeiled(id)) {
            return `Redacted (${SPOILER_ERA_BY_ID[id as PrereqId] ?? "Spoiler"})`;
        }
        return index[id]?.label ?? id;
    };

    const isReadyNowDef = useMemo(() => {
        const readyIds = new Set<string>();
        for (const d of VISIBLE_PREREQUISITES) {
            const current = statusById[d.id];
            const missingProgression = snap.byId[d.id]?.missingProgressionAfter ?? [];
            const tauMissing =
                d.id === PR.TAU_QUEST &&
                TAU_PROLOGUE_PREREQUISITES.some((prerequisiteId) => mergedMap[prerequisiteId] !== true);
            if (
                current?.isUnlocked &&
                !current.completed &&
                !isAutoTrackedPrereq(d.id) &&
                current.missingPrereqs.length === 0 &&
                current.missingAnyPrerequisites.length === 0 &&
                current.missingConditions.length === 0 &&
                missingProgression.length === 0 &&
                !tauMissing
            ) {
                readyIds.add(d.id);
            }
        }
        return readyIds;
    }, [mergedMap, snap.byId, statusById]);

    const scopeCounts = useMemo(() => {
        const questsKey = VISIBLE_PREREQUISITES.filter((d) => Boolean(QUESTS_AND_KEY_CATEGORIES[d.category])).length;
        const allGates = VISIBLE_PREREQUISITES.length;
        const readyNow = isReadyNowDef.size;
        return { questsKey, allGates, readyNow };
    }, [isReadyNowDef]);

    const scopedPrerequisites = useMemo(() => {
        if (scope === "quests_key") {
            return VISIBLE_PREREQUISITES.filter((d) => Boolean(QUESTS_AND_KEY_CATEGORIES[d.category]));
        }
        if (scope === "ready_now") return VISIBLE_PREREQUISITES.filter((d) => isReadyNowDef.has(d.id));
        return VISIBLE_PREREQUISITES;
    }, [isReadyNowDef, scope]);

    const veiledCountInScope = useMemo(
        () =>
            spoilerProtection
                ? scopedPrerequisites.filter((d) => mergedMap[d.id] !== true && Boolean(SPOILER_ERA_BY_ID[d.id])).length
                : 0,
        [mergedMap, scopedPrerequisites, spoilerProtection],
    );

    const totals = useMemo(() => {
        const base =
            scope === "quests_key"
                ? VISIBLE_PREREQUISITES.filter((d) => Boolean(QUESTS_AND_KEY_CATEGORIES[d.category]))
                : VISIBLE_PREREQUISITES;
        const total = base.length;
        const done = base.filter((d) => mergedMap[d.id] === true).length;
        return { total, done };
    }, [mergedMap, scope]);

    const categoryTotals = useMemo(() => {
        const result: Record<string, { total: number; done: number }> = {};
        for (const d of scopedPrerequisites) {
            if (!result[d.category]) result[d.category] = { total: 0, done: 0 };
            result[d.category].total++;
            if (mergedMap[d.id]) result[d.category].done++;
        }
        return result;
    }, [mergedMap, scopedPrerequisites]);

    const grouped = useMemo(() => {
        const f = search.trim().toLowerCase();

        const items = scopedPrerequisites.filter((d) => {
            const veiled = !revealSpoilers && spoilerProtection && mergedMap[d.id] !== true && Boolean(SPOILER_ERA_BY_ID[d.id]);
            if (f) {
                const hay = veiled
                    ? `redacted spoiler ${SPOILER_ERA_BY_ID[d.id] ?? ""} ${d.category}`.toLowerCase()
                    : `${d.label} ${d.description} ${d.category} ${d.id}`.toLowerCase();
                if (!hay.includes(f)) return false;
            }
            if (statusFilter === "complete") return mergedMap[d.id] === true;
            if (statusFilter === "incomplete") return mergedMap[d.id] !== true;
            return true;
        });

        const groups: Record<string, PrereqDef[]> = {};
        for (const d of items) {
            if (!groups[d.category]) groups[d.category] = [];
            groups[d.category].push(d);
        }

        const rankOf = (id: string) => {
            const v = snap.rankById?.[id];
            return Number.isFinite(v) ? (v as number) : 1_000_000;
        };

        for (const k of Object.keys(groups)) {
            groups[k].sort((a, b) => {
                const diff = rankOf(a.id) - rankOf(b.id);
                return diff !== 0 ? diff : a.label.localeCompare(b.label);
            });
        }

        return groups;
    }, [mergedMap, revealSpoilers, scopedPrerequisites, search, snap.rankById, spoilerProtection, statusFilter]);

    const downstreamIdsById = useMemo(() => {
        const result: Record<string, string[]> = {};
        for (const definition of VISIBLE_PREREQUISITES) {
            result[definition.id] = VISIBLE_PREREQUISITES.filter(
                (candidate) =>
                    candidate.id !== definition.id &&
                    (candidate.prerequisites.includes(definition.id) ||
                        candidate.anyPrerequisites?.includes(definition.id) ||
                        candidate.progressionAfter?.includes(definition.id) ||
                        candidate.conditions?.some(
                            (condition) =>
                                (condition.type === "quest_complete" && condition.prereqId === definition.id) ||
                                (condition.type === "junction_complete" && condition.junctionId === definition.id),
                        )),
            )
                .map((candidate) => candidate.id)
                .slice(0, 5);
        }
        return result;
    }, []);

    const jumpToPrereqRow = useCallback((targetId: string) => {
        if (!Object.hasOwn(VISIBLE_PREREQ_IDS, targetId)) return;
        const targetDef = index[targetId];
        const targetInQuestsKey = Boolean(QUESTS_AND_KEY_CATEGORIES[targetDef.category]);
        setScope((current) => {
            if (current === "all_gates") return current;
            if (!targetInQuestsKey) return "all_gates";
            return current === "ready_now" && !isReadyNowDef.has(targetId) ? "quests_key" : current;
        });
        setStatusFilter("all");
        setSearch("");
        setCollapsed((prev) => prev[targetDef.category] ? { ...prev, [targetDef.category]: false } : prev);
        setRequestedFocus({ id: targetDef.id });
    }, [index, isReadyNowDef]);

    useEffect(() => {
        const applyRoute = () => {
            const nextRoute = readPrerequisitesRoute();
            setRoute(nextRoute);
            if (nextRoute.target) jumpToPrereqRow(nextRoute.target.id);
        };
        window.addEventListener("hashchange", applyRoute);
        return () => window.removeEventListener("hashchange", applyRoute);
    }, [jumpToPrereqRow]);

    useEffect(() => {
        if (!requestedFocus) return;
        const frame = window.requestAnimationFrame(() => {
            const row = document.getElementById(`prereq-row-${requestedFocus.id}`);
            row?.scrollIntoView({ block: "center" });
            row?.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [requestedFocus]);

    function buildBlockerPills(
        d: PrereqDef,
        st: {
            missingPrereqs: string[];
            missingAnyPrerequisites: string[];
            missingConditions: PrereqCondition[];
        },
        missingProgressionIds: string[],
    ): BlockerPill[] {
        const pills: BlockerPill[] = [];
        const seen = new Set<string>();
        const pushPill = (pill: BlockerPill) => {
            if (seen.has(pill.label)) return;
            seen.add(pill.label);
            pills.push(pill);
        };

        for (const upstreamId of st.missingPrereqs) {
            const upstreamDef = index[upstreamId];
            const route = routeForUpstreamPrereq(upstreamDef, upstreamId);
            pushPill({
                key: `pre-${upstreamId}`,
                label: safeLabelFor(upstreamId),
                ...(route ? route : VISIBLE_PREREQ_IDS[upstreamId] ? { targetPrereqId: upstreamId } : {}),
            });
        }

        if (st.missingAnyPrerequisites.length > 0) {
            for (const altId of st.missingAnyPrerequisites) {
                const altDef = index[altId];
                const route = routeForUpstreamPrereq(altDef, altId);
                pushPill({
                    key: `any-${altId}`,
                    label: `Option: ${safeLabelFor(altId)}`,
                    ...(route ? route : VISIBLE_PREREQ_IDS[altId] ? { targetPrereqId: altId } : {}),
                });
            }
        }

        for (let idx = 0; idx < st.missingConditions.length; idx++) {
            const cond = st.missingConditions[idx];
            const text = describePrereqCondition(cond, safeLabelFor);
            const route = routeForCondition(cond);
            pushPill({
                key: `cond-${idx}-${cond.type}`,
                label: text,
                ...(route
                    ? route
                    : cond.type === "quest_complete" && VISIBLE_PREREQ_IDS[cond.prereqId]
                      ? { targetPrereqId: cond.prereqId }
                      : {}),
            });
        }

        if (d.id === PR.TAU_QUEST) {
            for (const tauId of TAU_PROLOGUE_PREREQUISITES) {
                if (mergedMap[tauId] !== true) {
                    pushPill({
                        key: `tau-${tauId}`,
                        label: safeLabelFor(tauId),
                        targetPrereqId: tauId,
                    });
                }
            }
        }

        for (const progId of missingProgressionIds) {
            pushPill({
                key: `prog-${progId}`,
                label: `After ${safeLabelFor(progId)}`,
                ...(VISIBLE_PREREQ_IDS[progId] ? { targetPrereqId: progId } : {}),
            });
        }

        return pills;
    }

    const categories = CATEGORY_ORDER.filter((cat) => (grouped[cat]?.length ?? 0) > 0);
    const actionableCount = snap.actionable
        .filter((status) => Boolean(VISIBLE_PREREQ_IDS[status.id]))
        .filter((status) => snap.index[status.id]?.showInPlanner !== false).length;
    const lockedCount = snap.blocked.filter(
        (status) => !status.completed && Boolean(VISIBLE_PREREQ_IDS[status.id]),
    ).length;
    const queuedCount = snap.statuses.filter(
        (status) =>
            !status.completed &&
            status.unlocked &&
            !status.progressionReady &&
            Boolean(VISIBLE_PREREQ_IDS[status.id]),
    ).length;

    const readyToUnlock = useMemo(
        () =>
            snap.statuses
                .filter((status) => isReadyNowDef.has(status.id) && snap.index[status.id]?.showInPlanner !== false)
                .map((status) => {
                    const definition = snap.index[status.id];
                    const downstreamIds = downstreamIdsById[status.id] ?? [];
                    return { status, definition, downstreamIds };
                }),
        [downstreamIdsById, isReadyNowDef, snap],
    );

    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Prerequisites"
                description="Follow Warframe's story quests, Orbiter segments, and content gates in order—with automatic sync from Star Chart, Syndicates, Mastery, and Inventory."
                actions={
                    <>
                        {route.fromDashboard && (
                            <a href={buildRouteHash("dashboard")} className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)]">
                                Back to Dashboard
                            </a>
                        )}
                        <WorkspaceAction
                            className="min-h-10 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => setActivePage("syndicates")}
                        >
                            Open Syndicates
                        </WorkspaceAction>
                        <WorkspaceAction
                            className="min-h-10 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => setActivePage("starchart")}
                        >
                            Open Star Chart
                        </WorkspaceAction>
                    </>
                }
                stats={
                    <>
                        <WorkspaceStat
                            label={scope === "quests_key" ? "Quests & segments done" : "Completed"}
                            value={`${totals.done.toLocaleString()} / ${totals.total.toLocaleString()}`}
                            hint="Requirements marked or derived complete in current scope."
                        />
                        <WorkspaceStat
                            label="Ready now"
                            value={actionableCount.toLocaleString()}
                            hint="Actionable quests and unlocks whose upstream gates are met."
                        />
                        <WorkspaceStat
                            label="Blocked"
                            value={lockedCount.toLocaleString()}
                            hint="Gates awaiting an earlier quest, Junction, or rank."
                        />
                        <WorkspaceStat
                            label="Queued"
                            value={queuedCount.toLocaleString()}
                            hint="Standalone tracks introduced after onboarding."
                        />
                    </>
                }
            />

            {route.unknownTarget && (
                <p className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-sm text-[color:var(--wf-text-muted)]">
                    That unlock is not in this checklist. Use the filters below to find the prerequisite, or return to the Dashboard for an updated recommendation.
                </p>
            )}

            <WorkspaceSection
                title="Progression Checklist"
                subtitle="Focus on story quests and key Orbiter/Helminth segments, or inspect all 138 progression gates."
                actions={
                    <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            {totals.done}/{totals.total}
                        </div>
                        <div className="text-xs text-[color:var(--wf-text-dim)]">completed</div>
                    </div>
                }
            >
                <ProgressBar done={totals.done} total={totals.total} className="mt-3" />

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <WorkspaceSegmented className="max-w-full flex-wrap">
                        <WorkspaceSegmentedButton
                            active={scope === "quests_key"}
                            onClick={() => setScope("quests_key")}
                            className="min-h-11 text-xs sm:text-sm focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Quests & Key Unlocks ({scopeCounts.questsKey})
                        </WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton
                            active={scope === "all_gates"}
                            onClick={() => setScope("all_gates")}
                            className="min-h-11 text-xs sm:text-sm focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            All Gates ({scopeCounts.allGates})
                        </WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton
                            active={scope === "ready_now"}
                            onClick={() => setScope("ready_now")}
                            className="min-h-11 text-xs sm:text-sm focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Ready Now ({scopeCounts.readyNow})
                        </WorkspaceSegmentedButton>
                    </WorkspaceSegmented>

                    {spoilerProtection && veiledCountInScope > 0 ? (
                        <button
                            type="button"
                            aria-pressed={revealSpoilers}
                            onClick={() => setRevealSpoilers((prev) => !prev)}
                            className="min-h-10 rounded-xl border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-warning)] hover:border-[color:var(--wf-warning)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            {revealSpoilers
                                ? "Hide spoiler quests"
                                : `Reveal spoiler quests (${veiledCountInScope})`}
                        </button>
                    ) : null}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-info)]/30 bg-[color:var(--wf-info-soft)] px-3 py-2.5 text-xs text-[color:var(--wf-text)]">
                    <span>
                        Syndicate ranks, Star Chart Junctions, Mastery thresholds, and owned Archwings sync automatically.
                    </span>
                    <a
                        href="#/syndicates"
                        onClick={() => setActivePage("syndicates")}
                        className="inline-flex min-h-10 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Open Syndicates →
                    </a>
                </div>

                <WorkspaceFilterBar className="mt-3 sm:flex-nowrap">
                    <input
                        aria-label="Search prerequisites"
                        className="min-h-11 flex-1 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search quests, segments, hubs, or blockers…"
                    />
                    <WorkspaceFilterGroup className="shrink-0">
                        <WorkspaceSegmented>
                            {(["all", "incomplete", "complete"] as StatusFilter[]).map((s) => (
                                <WorkspaceSegmentedButton
                                    key={s}
                                    onClick={() => setStatusFilter(s)}
                                    active={statusFilter === s}
                                    className="min-h-11 capitalize focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {s}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>
                    </WorkspaceFilterGroup>
                </WorkspaceFilterBar>
            </WorkspaceSection>

            {scope !== "ready_now" ? (
                <WorkspaceSection
                    title="Ready to Unlock Next"
                    subtitle="All prerequisites are satisfied; mark the next quest or milestone complete once finished."
                    className="border-t-[color:var(--wf-accent-gold)]"
                >
                    {readyToUnlock.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 text-sm text-[color:var(--wf-text-muted)]">
                            No manual unlocks are waiting right now. Clear an upstream Star Chart Junction, quest, or
                            Syndicate rank below to open the next tier.
                        </div>
                    ) : (
                        <div className="grid gap-2.5 lg:grid-cols-2">
                            {readyToUnlock.map(({ status, definition, downstreamIds }) => {
                                const veiled = isSpoilerVeiled(status.id);
                                const thumb = resolvePrereqThumbProps(definition);
                                return (
                                    <div
                                        key={status.id}
                                        className="rounded-xl border border-[color:var(--wf-accent-gold)]/35 bg-[color:var(--wf-warning-soft)] p-3.5"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                                {veiled ? (
                                                    <SpoilerLockedThumb className="mt-0.5" />
                                                ) : thumb ? (
                                                    <CatalogThumb
                                                        catalogId={thumb.catalogId}
                                                        entityKind={thumb.entityKind}
                                                        name={definition.label}
                                                        spoilerRevealed={revealSpoilers}
                                                        size="sm"
                                                        className="mt-0.5"
                                                    />
                                                ) : null}
                                                <div className="min-w-0 flex-1">
                                                    <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                        {veiled
                                                            ? `Redacted ${SPOILER_ERA_BY_ID[status.id as PrereqId] ?? "Story Quest"}`
                                                            : definition.label}
                                                    </div>
                                                    <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                                        {CATEGORY_LABELS[definition.category] ?? definition.category} · all
                                                        prerequisites satisfied
                                                    </div>
                                                </div>
                                            </div>
                                            {veiled ? (
                                                <WorkspaceAction
                                                    className="min-h-11 shrink-0 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    onClick={() => setRevealSpoilers(true)}
                                                >
                                                    Reveal Spoiler
                                                </WorkspaceAction>
                                            ) : (
                                                <WorkspaceAction
                                                    variant="gold"
                                                    className="min-h-11 shrink-0 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    onClick={() => setPrereqCompleted(status.id, true)}
                                                >
                                                    Mark Complete
                                                </WorkspaceAction>
                                            )}
                                        </div>
                                        {downstreamIds.length > 0 ? (
                                            <div className="mt-3">
                                                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                                    Unlocks next
                                                </div>
                                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                    {downstreamIds.map((downId) => (
                                                        <span
                                                            key={downId}
                                                            className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-[11px] text-[color:var(--wf-accent-text)]"
                                                        >
                                                            {safeLabelFor(downId)}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </WorkspaceSection>
            ) : null}

            {categories.length === 0 ? (
                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-6 text-center text-sm text-[color:var(--wf-text-muted)]">
                    <div>No prerequisites match your current scope or filter.</div>
                    {scope !== "all_gates" || statusFilter !== "all" || search ? (
                        <button
                            type="button"
                            className="mt-3 min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => {
                                setScope("all_gates");
                                setStatusFilter("all");
                                setSearch("");
                            }}
                        >
                            Show All Gates ({scopeCounts.allGates})
                        </button>
                    ) : null}
                </div>
            ) : null}

            {categories.map((category) => {
                const defs = grouped[category];
                const cats = categoryTotals[category] ?? { total: 0, done: 0 };
                const isOpen = !(collapsed[category] ?? false);
                const allDone = cats.done === cats.total && cats.total > 0;
                const buttonId = `prereq-cat-btn-${category}`;
                const panelId = `prereq-cat-panel-${category}`;

                return (
                    <div
                        key={category}
                        className="overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                    >
                        <button
                            id={buttonId}
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={panelId}
                            className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => setCollapsed((prev) => ({ ...prev, [category]: !prev[category] }))}
                        >
                            <Chevron open={isOpen} />

                            <span
                                className={`flex-1 font-semibold ${
                                    allDone ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-strong)]"
                                }`}
                            >
                                {CATEGORY_LABELS[category] ?? category}
                            </span>

                            <span className="shrink-0 text-xs text-[color:var(--wf-text-muted)]">
                                {cats.done}/{cats.total}
                            </span>

                            <ProgressBar done={cats.done} total={cats.total} className="w-20 shrink-0" />
                        </button>

                        {isOpen ? (
                            <div
                                id={panelId}
                                role="region"
                                aria-labelledby={buttonId}
                                className="flex flex-col gap-2 px-4 pb-3.5"
                            >
                                {defs.map((d) => {
                                    const st = statusById[d.id] ?? {
                                        completed: false,
                                        isUnlocked: false,
                                        missingPrereqs: [],
                                        missingAnyPrerequisites: [],
                                        missingConditions: [],
                                    };
                                    const veiled = isSpoilerVeiled(d.id);
                                    const autoTracked = isAutoTrackedPrereq(d.id);
                                    const fromProfile =
                                        mergedMap[d.id] === true && completedMap[d.id] !== true && !autoTracked;
                                    const missingProgressionIds = snap.byId[d.id]?.missingProgressionAfter ?? [];
                                    const blockerPills = !st.completed
                                        ? buildBlockerPills(d, st, missingProgressionIds)
                                        : [];
                                    const locked = !st.isUnlocked || blockerPills.length > 0;
                                    const completionCheckboxDisabled = !st.completed && locked;

                                    if (veiled) {
                                        return (
                                            <div
                                                key={d.id}
                                                id={`prereq-row-${d.id}`}
                                                tabIndex={-1}
                                                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                                    <SpoilerLockedThumb />
                                                    <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-sm font-medium text-[color:var(--wf-text-muted)]">
                                                            Redacted · {SPOILER_ERA_BY_ID[d.id] ?? "Late-Game Milestone"}
                                                        </span>
                                                        {!locked ? (
                                                            <span className="rounded-full border border-[color:var(--wf-accent-gold)]/45 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-warning)]">
                                                                Ready to start
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                    <p className="mt-0.5 text-xs text-[color:var(--wf-text-dim)]">
                                                        Veiled by Spoiler Protection until completed or revealed.
                                                    </p>
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setRevealSpoilers(true)}
                                                    className="min-h-10 shrink-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                >
                                                    Reveal spoiler quests
                                                </button>
                                            </div>
                                        );
                                    }

                                    const requiredLabels = [
                                        ...new Set([
                                            ...d.prerequisites.map(safeLabelFor),
                                            ...(d.anyPrerequisites?.length
                                                ? [`Either ${d.anyPrerequisites.map(safeLabelFor).join(" or ")}`]
                                                : []),
                                            ...(d.conditions?.map((condition) =>
                                                describePrereqCondition(condition, safeLabelFor),
                                            ) ?? []),
                                        ]),
                                    ].slice(0, 5);

                                    const downstreamIds = downstreamIdsById[d.id] ?? [];
                                    const autoBadgeText = autoProvenanceLabel(d);
                                    const thumb = resolvePrereqThumbProps(d);

                                    return (
                                        <div
                                            key={d.id}
                                            id={`prereq-row-${d.id}`}
                                            tabIndex={-1}
                                            className={[
                                                "rounded-xl border px-3 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                st.completed
                                                    ? "border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                            ].join(" ")}
                                        >
                                            <div className="flex items-start gap-3">
                                                <div className="shrink-0">
                                                    {autoTracked ? (
                                                        <span
                                                            role="img"
                                                            aria-label={`${d.label}: ${
                                                                st.completed ? "Completed" : "Incomplete"
                                                            } (${autoBadgeText}, tracked automatically from account progress)`}
                                                            className="flex min-h-11 min-w-11 items-center justify-center"
                                                        >
                                                            <span
                                                                aria-hidden="true"
                                                                className={[
                                                                    "flex h-5 w-5 items-center justify-center rounded border text-xs font-bold",
                                                                    st.completed
                                                                        ? "border-[color:var(--wf-info)]/60 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                                                                        : "border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] text-transparent",
                                                                ].join(" ")}
                                                            >
                                                                ✓
                                                            </span>
                                                        </span>
                                                    ) : (
                                                        <label className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg hover:bg-[color:var(--wf-hover)]">
                                                            <input
                                                                type="checkbox"
                                                                aria-label={`Mark ${d.label} complete`}
                                                                checked={st.completed}
                                                                disabled={completionCheckboxDisabled}
                                                                onChange={(e) => setPrereqCompleted(d.id, e.target.checked)}
                                                                className="h-4 w-4 accent-[var(--wf-success)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                            />
                                                        </label>
                                                    )}
                                                </div>

                                                {thumb ? (
                                                    <CatalogThumb
                                                        catalogId={thumb.catalogId}
                                                        entityKind={thumb.entityKind}
                                                        name={d.label}
                                                        spoilerRevealed={revealSpoilers || st.completed}
                                                        size="sm"
                                                        className="mt-2"
                                                    />
                                                ) : null}

                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span
                                                                className={[
                                                                    "text-sm font-semibold leading-snug",
                                                                    st.completed
                                                                        ? "text-[color:var(--wf-text-muted)] line-through decoration-[color:var(--wf-text-dim)]"
                                                                        : "text-[color:var(--wf-text-strong)]",
                                                                ].join(" ")}
                                                            >
                                                                {d.label}
                                                            </span>

                                                            {d.partOf ? (
                                                                <span className="rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-2 py-0.5 text-[11px] leading-tight text-[color:var(--wf-info)]">
                                                                    {d.chapterIndex ? `Ch.${d.chapterIndex} · ` : ""}
                                                                    {d.partOf}
                                                                </span>
                                                            ) : null}

                                                            {autoTracked ? (
                                                                <span className="rounded-full border border-[color:var(--wf-info)]/35 bg-[color:var(--wf-info-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-info)]">
                                                                    {autoBadgeText}
                                                                </span>
                                                            ) : null}

                                                            {fromProfile ? (
                                                                <span className="rounded-full border border-[color:var(--wf-info)]/35 bg-[color:var(--wf-info-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-info)]">
                                                                    Imported from profile
                                                                </span>
                                                            ) : null}

                                                            {locked && !st.completed ? (
                                                                <span className="rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-warning)]">
                                                                    Locked
                                                                </span>
                                                            ) : null}
                                                        </div>

                                                        {!autoTracked && !st.completed && completionCheckboxDisabled ? (
                                                            <button
                                                                type="button"
                                                                className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                                onClick={() => setPrereqCompleted(d.id, true)}
                                                            >
                                                                Mark complete out of order
                                                            </button>
                                                        ) : null}
                                                    </div>

                                                    {d.description ? (
                                                        <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                                                            {d.description}
                                                        </p>
                                                    ) : null}

                                                    {requiredLabels.length > 0 ? (
                                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--wf-text-dim)]">
                                                                Requires:
                                                            </span>
                                                            {requiredLabels.map((label) => (
                                                                <span
                                                                    key={label}
                                                                    className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2.5 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]"
                                                                >
                                                                    {label}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    ) : null}

                                                    {downstreamIds.length > 0 ? (
                                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--wf-text-dim)]">
                                                                Unlocks:
                                                            </span>
                                                            {downstreamIds.map((downId) => (
                                                                <span
                                                                    key={downId}
                                                                    className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-[11px] text-[color:var(--wf-accent-text)]"
                                                                >
                                                                    {safeLabelFor(downId)}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    ) : null}

                                                    {!st.completed && blockerPills.length > 0 ? (
                                                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                                            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--wf-warning)]">
                                                                Blocked by:
                                                            </span>
                                                            {blockerPills.map((pill) =>
                                                                pill.href && pill.page ? (
                                                                    <a
                                                                        key={pill.key}
                                                                        href={pill.href}
                                                                        onClick={() => setActivePage(pill.page!)}
                                                                        className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-warning)] hover:border-[color:var(--wf-warning)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                                    >
                                                                        <span>{pill.label}</span>
                                                                        <span aria-hidden="true">→</span>
                                                                    </a>
                                                                ) : pill.targetPrereqId ? (
                                                                    <button
                                                                        key={pill.key}
                                                                        type="button"
                                                                        onClick={() => jumpToPrereqRow(pill.targetPrereqId!)}
                                                                        className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-warning)] hover:border-[color:var(--wf-warning)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                                    >
                                                                        <span>{pill.label}</span>
                                                                        <span aria-hidden="true">↗</span>
                                                                    </button>
                                                                ) : (
                                                                    <span
                                                                        key={pill.key}
                                                                        className="inline-flex min-h-10 items-center rounded-xl border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-warning)]"
                                                                    >
                                                                        {pill.label}
                                                                    </span>
                                                                ),
                                                            )}
                                                        </div>
                                                    ) : null}

                                                    {st.completed && !st.isUnlocked ? (
                                                        <p className="mt-1.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                                            Marked complete; one or more earlier prerequisites remain unmarked.
                                                        </p>
                                                    ) : null}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : null}
                    </div>
                );
            })}
        </div>
    );
}
