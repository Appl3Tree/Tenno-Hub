import type { NodeId } from "../../models/starChart";

const LASTBLOOM = "node:hub/fornax/lastbloom-lounge";
const MANIFOLD = "node:hub/fornax/manifold-90-bf";
const RUSTGARDEN = "node:hub/fornax/elder-rustgarden";

/** Hub tags and route identities: https://wiki.warframe.com/w/Fornax?oldid=2838008#Missions */
export const FORNAX_HUBS = {
    [LASTBLOOM]: { id: LASTBLOOM, name: "Lastbloom Lounge", sourceUniqueName: "FornaxCasinoHub" },
    [MANIFOLD]: { id: MANIFOLD, name: "Manifold 90-BF", sourceUniqueName: "FornaxDocksHub1" },
    [RUSTGARDEN]: { id: RUSTGARDEN, name: "Elder Rustgarden", sourceUniqueName: "FornaxJunkyardHub2" },
} as const;

export type FornaxHubId = keyof typeof FORNAX_HUBS;
export type FornaxRotationSet = "A" | "B";

export interface FornaxRouteMeta {
    id: NodeId;
    sourceUniqueName: string;
    missionType: string;
    fromHubId: FornaxHubId;
    fromHubName: string;
    toHubId: FornaxHubId;
    toHubName: string;
    routeName: string;
    set: FornaxRotationSet;
    masteryExp: number;
    /** The standard mission reward table only, not local drops, bounties or Nightwalks. */
    rewardNodeId: NodeId;
}

function route(
    id: NodeId,
    sourceUniqueName: string,
    missionType: string,
    fromHubId: FornaxHubId,
    toHubId: FornaxHubId,
    set: FornaxRotationSet,
    masteryExp: number,
    rewardNodeId: NodeId = id,
): FornaxRouteMeta {
    const fromHubName = FORNAX_HUBS[fromHubId].name;
    const toHubName = FORNAX_HUBS[toHubId].name;
    return { id, sourceUniqueName, missionType, fromHubId, fromHubName, toHubId, toHubName,
        routeName: `${fromHubName} to ${toHubName} ${missionType}`, set, masteryExp, rewardNodeId };
}

/**
 * A retains the six existing acquisition IDs. B has independent completion IDs;
 * only the standard mission-reward tables are shared. DE's two regular Fornax
 * tables per mode have identical rows and the Wiki associates both directions
 * with that same table. The separately printed Event tables are not aliases.
 * https://www.warframe.com/droptables#missionRewards
 */
export const FORNAX_ROUTE_LIST: readonly FornaxRouteMeta[] = [
    route("node:mr/fornax/assassination", "TauNode102", "Assassination", LASTBLOOM, MANIFOLD, "A", 250),
    route("node:mr/fornax/mayhem", "TauNode112", "Mayhem", LASTBLOOM, RUSTGARDEN, "A", 150),
    route("node:mr/fornax/racket", "TauNode120", "Racket", MANIFOLD, RUSTGARDEN, "A", 150),
    route("node:mr/fornax/spy", "TauNode122", "Spy", MANIFOLD, LASTBLOOM, "A", 150),
    route("node:mr/fornax/survival", "TauNode124", "Survival", LASTBLOOM, RUSTGARDEN, "A", 150),
    route("node:mr/fornax/void-cascade", "TauNode104", "Void Cascade", LASTBLOOM, MANIFOLD, "A", 150),
    route("node:fornax/elder-rustgarden-to-manifold-90-bf-assassination", "TauNode103", "Assassination", RUSTGARDEN, MANIFOLD, "B", 0, "node:mr/fornax/assassination"),
    route("node:fornax/manifold-90-bf-to-lastbloom-lounge-mayhem", "TauNode113", "Mayhem", MANIFOLD, LASTBLOOM, "B", 0, "node:mr/fornax/mayhem"),
    route("node:fornax/elder-rustgarden-to-lastbloom-lounge-racket", "TauNode121", "Racket", RUSTGARDEN, LASTBLOOM, "B", 0, "node:mr/fornax/racket"),
    route("node:fornax/elder-rustgarden-to-lastbloom-lounge-spy", "TauNode123", "Spy", RUSTGARDEN, LASTBLOOM, "B", 0, "node:mr/fornax/spy"),
    route("node:fornax/manifold-90-bf-to-elder-rustgarden-survival", "TauNode125", "Survival", MANIFOLD, RUSTGARDEN, "B", 0, "node:mr/fornax/survival"),
    route("node:fornax/elder-rustgarden-to-manifold-90-bf-void-cascade", "TauNode105", "Void Cascade", RUSTGARDEN, MANIFOLD, "B", 0, "node:mr/fornax/void-cascade"),
];

export const FORNAX_ROUTES: Readonly<Record<string, FornaxRouteMeta>> = Object.fromEntries(
    FORNAX_ROUTE_LIST.map((entry) => [entry.id, entry]),
);

export function getFornaxRouteByNodeId(nodeId: NodeId): FornaxRouteMeta | undefined {
    return Object.hasOwn(FORNAX_ROUTES, nodeId) ? FORNAX_ROUTES[nodeId] : undefined;
}

export const FORNAX_ROTATION_WINDOW_MS = 2 * 60 * 60 * 1_000;

/** Orbiter missions rotate at even UTC hours, with Set A starting at 00:00 UTC. */
export function getFornaxRotation(nowMs: number): { activeSet: FornaxRotationSet; nextAt: number } {
    const windowIndex = Math.floor(nowMs / FORNAX_ROTATION_WINDOW_MS);
    return {
        activeSet: windowIndex % 2 === 0 ? "A" : "B",
        nextAt: (windowIndex + 1) * FORNAX_ROTATION_WINDOW_MS,
    };
}
