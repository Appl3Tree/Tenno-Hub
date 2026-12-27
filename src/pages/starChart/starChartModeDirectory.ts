import type { StarChartActivity, StarChartActivityCategory } from "../../domain/catalog/starChart/starChartModeMetadata";
import { getStarChartRealm, type StarChartRealm } from "../../domain/catalog/starChart/starChartRealms";
import type { StarChartLiveActivity, StarChartLiveActivityKind } from "../../domain/logic/starChartWorldStateOverlay";
import { normalizeStarChartQuery } from "../../domain/logic/starChartSearchIndex";

export interface ActivityCategoryMeta {
    readonly id: StarChartActivityCategory;
    readonly label: string;
    readonly shortLabel: string;
    readonly description: string;
    readonly dotClass: string;
}

export const STAR_CHART_ACTIVITY_CATEGORIES: readonly ActivityCategoryMeta[] = [
    {
        id: "weekly",
        label: "Weekly & Endgame",
        shortLabel: "Weekly",
        description: "Reset-bound endgame tracks, Archimedeas, Circuit, and weekly hunts.",
        dotClass: "bg-[color:var(--wf-warning)]",
    },
    {
        id: "rotation",
        label: "Cycles & Rotations",
        shortLabel: "Rotating",
        description: "Fissures, Sorties, Arbitrations, Invasions, and open-world clocks.",
        dotClass: "bg-[color:var(--wf-accent-teal)]",
    },
    {
        id: "bounty",
        label: "Bounties",
        shortLabel: "Bounties",
        description: "Syndicate job boards across Cetus, Fortuna, Deimos, Zariman, Sanctum, and 1999.",
        dotClass: "bg-[color:var(--wf-success)]",
    },
    {
        id: "mission",
        label: "Missions & Modes",
        shortLabel: "Mission",
        description: "Repeatable mission types, boss fights, and specialized tileset encounters.",
        dotClass: "bg-[color:var(--wf-accent-primary)]",
    },
    {
        id: "landscape",
        label: "Open Worlds",
        shortLabel: "Open World",
        description: "Free-roam landscapes for gathering, fishing, conservation, and dynamic cycles.",
        dotClass: "bg-[color:var(--wf-success)]",
    },
    {
        id: "vendor",
        label: "Vendors & Shops",
        shortLabel: "Vendor",
        description: "Rotating traders, hub quartermasters, and dedicated currency exchanges.",
        dotClass: "bg-[color:var(--wf-accent-gold)]",
    },
    {
        id: "event",
        label: "Recurring Events",
        shortLabel: "Event",
        description: "Periodic world events, tactical alerts, and recurring operations.",
        dotClass: "bg-[color:var(--wf-danger)]",
    },
    {
        id: "pvp",
        label: "Conclave / PvP",
        shortLabel: "PvP",
        description: "Optional Tenno-versus-Tenno modes separate from PvE Star Chart progression.",
        dotClass: "bg-[color:var(--wf-text-muted)]",
    },
];

const CATEGORY_META_BY_ID = new Map<StarChartActivityCategory, ActivityCategoryMeta>(
    STAR_CHART_ACTIVITY_CATEGORIES.map((meta) => [meta.id, meta]),
);

export const ACTIVITY_REALM_LABELS: Record<StarChartRealm, string> = {
    origin: "Origin",
    proxima: "Proxima",
    duviri: "Duviri",
    hollvania: "1999",
    "dark-refractory": "Dark Refractory",
    tau: "Tau",
};

export const ACTIVITY_REALM_ORDER: readonly StarChartRealm[] = [
    "origin",
    "proxima",
    "duviri",
    "hollvania",
    "dark-refractory",
    "tau",
];

export function getActivityDisplayRealm(activity: Pick<StarChartActivity, "realm" | "hostPlanetIds">): StarChartRealm {
    for (const hostId of activity.hostPlanetIds) {
        const derived = getStarChartRealm(hostId);
        if (derived !== "origin" && derived !== "activities") return derived;
    }
    if (activity.realm === "tau") return "tau";
    if (activity.realm === "duviri") return "duviri";
    if (activity.realm === "proxima") return "proxima";
    return "origin";
}

export function getActivityCategoryMeta(category: StarChartActivityCategory): ActivityCategoryMeta {
    return CATEGORY_META_BY_ID.get(category) ?? STAR_CHART_ACTIVITY_CATEGORIES[3];
}

export function getActivityCategoryLabel(category: StarChartActivityCategory): string {
    return CATEGORY_META_BY_ID.get(category)?.label ?? category;
}

export function matchLiveRowsToActivities(
    activities: readonly StarChartActivity[],
    liveRows: readonly StarChartLiveActivity[],
): Map<string, StarChartLiveActivity[]> {
    const byId = new Map<string, StarChartLiveActivity[]>();
    const known = new Set<string>(activities.map((a) => a.id));
    const add = (activityId: string, row: StarChartLiveActivity) => {
        if (!known.has(activityId)) return;
        const list = byId.get(activityId) ?? [];
        if (!list.some((existing) => existing.id === row.id)) list.push(row);
        byId.set(activityId, list);
    };

    const byNodeId = new Map<string, StarChartActivity[]>();
    for (const activity of activities) {
        if (activity.nodeId) {
            const list = byNodeId.get(activity.nodeId) ?? [];
            list.push(activity);
            byNodeId.set(activity.nodeId, list);
        }
    }

    const archimedeaParentTarget = new Map<string, string>();
    for (const row of liveRows) {
        if (row.kind !== "archimedea" || row.parentId) continue;
        if (row.planetId === "region:hollvania" || /\btemporal archimedea\b/i.test(row.label)) {
            archimedeaParentTarget.set(row.id, "activity:temporal-archimedea");
        } else if (row.planetId === "planet:deimos" || /\bdeep archimedea\b/i.test(row.label)) {
            archimedeaParentTarget.set(row.id, "activity:deep-archimedea");
        }
    }

    for (const row of liveRows) {
        if (row.nodeId) {
            for (const activity of byNodeId.get(row.nodeId) ?? []) add(activity.id, row);
        }
        switch (row.kind) {
            case "fissure":
                add("activity:void-fissures", row);
                if (row.planetId?.startsWith("region:tau_") && /\bomnia\b/i.test(row.tier ?? row.label)) {
                    add("activity:tau-omnia-fissures", row);
                }
                break;
            case "void-storm":
                add("activity:void-storms", row);
                break;
            case "invasion":
                add("activity:invasions", row);
                break;
            case "sortie":
                add("activity:sortie", row);
                break;
            case "archon-hunt":
                add("activity:archon-hunt", row);
                break;
            case "arbitration":
                add("activity:arbitrations", row);
                break;
            case "kuva-siphon":
            case "kuva-flood":
                add("activity:kuva-siphons", row);
                break;
            case "sentient-outpost":
                add("activity:sentient-anomaly", row);
                break;
            case "baro":
                add("activity:baro-ki-teer", row);
                break;
            case "alert":
                add("activity:alerts", row);
                break;
            case "incursion":
                add("activity:steel-path-incursions", row);
                break;
            case "nightmare":
                add("activity:nightmare-missions", row);
                break;
            case "syndicate":
                if (/Syndicate Mission$/i.test(row.label)) add("activity:syndicate-missions", row);
                break;
            case "archimedea": {
                const target = row.parentId
                    ? archimedeaParentTarget.get(row.parentId)
                    : archimedeaParentTarget.get(row.id);
                if (target) add(target, row);
                break;
            }
            case "event": {
                add("activity:alerts", row);
                const text = normalizeStarChartQuery(`${row.label} ${row.details ?? ""}`);
                if (/\bthermia fractures?\b/.test(text)) add("activity:thermia-fractures", row);
                if (/\bghoul purge\b/.test(text)) add("activity:ghoul-purge", row);
                if (/\bplague star\b/.test(text)) add("activity:plague-star", row);
                break;
            }
            case "cycle":
                if (row.nodeId === "node:mr/earth/plains-of-eidolon" || /^Cetus\b/i.test(row.label)) {
                    add("activity:plains-of-eidolon", row);
                    if (/\bnight\b/i.test(`${row.label} ${row.details ?? ""}`)) add("activity:eidolon-hunts", row);
                } else if (row.nodeId === "node:mr/venus/orb-vallis" || /^Orb Vallis\b/i.test(row.label)) {
                    add("activity:orb-vallis", row);
                } else if (row.nodeId === "node:mr/deimos/cambion-drift" || /^Cambion Drift\b/i.test(row.label)) {
                    add("activity:cambion-drift", row);
                } else if (row.planetId === "region:duviri") {
                    add("activity:duviri-experience", row);
                }
                break;
            case "circuit":
                add("activity:the-circuit", row);
                break;
            case "calendar":
                add("activity:1999-calendar", row);
                break;
            case "descendia":
                add("activity:descendia", row);
                break;
        }
    }

    return byId;
}

export function activitySearchPriority(activity: Pick<StarChartActivity, "title">, rawQuery: string): number {
    const q = normalizeStarChartQuery(rawQuery);
    if (!q) return 0;
    const title = normalizeStarChartQuery(activity.title);
    if (title === q) return 0;
    if (title.startsWith(q)) return 1;
    if (title.includes(q)) return 2;
    return 3;
}

/** Persist the resolved filter so a returning kind doesn't override All. */
export function resolveLiveKindFilter(
    selected: StarChartLiveActivityKind | "all",
    availableCounts: ReadonlyMap<StarChartLiveActivityKind, number>,
): StarChartLiveActivityKind | "all" {
    return selected !== "all" && (availableCounts.get(selected) ?? 0) > 0 ? selected : "all";
}
