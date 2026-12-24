import { resolveWorldStateNode } from "./worldStateNodeNames";

export type RawOfficialDateLike =
    | { $date?: { $numberLong?: string | number }; $numberLong?: string | number }
    | string
    | number
    | null
    | undefined;

export interface RawOfficialActiveMission {
    _id?: { $oid?: string };
    id?: string;
    Node?: string;
    MissionType?: string;
    Modifier?: string;
    Hard?: boolean;
    Activation?: RawOfficialDateLike;
    Expiry?: RawOfficialDateLike;
}

export interface RawOfficialVoidStorm {
    _id?: { $oid?: string };
    id?: string;
    Node?: string;
    ActiveMissionTier?: string;
    Activation?: RawOfficialDateLike;
    Expiry?: RawOfficialDateLike;
}

export interface OfficialNormalizedFissure {
    id: string;
    node: string;
    nodeKey: string;
    missionType: string;
    missionTypeKey: string;
    enemy: string;
    enemyKey: string;
    tier: string;
    tierNum: number;
    activation: string;
    expiry: string;
    eta: string;
    isStorm: boolean;
    isHard: boolean;
    expired: boolean;
}

export interface CyclePhaseSpec {
    readonly state: string;
    readonly durationMs: number;
}

const VOID_TIER_MAP: Record<string, { tier: string; tierNum: number }> = {
    VoidT1: { tier: "Lith", tierNum: 1 },
    VoidT2: { tier: "Meso", tierNum: 2 },
    VoidT3: { tier: "Neo", tierNum: 3 },
    VoidT4: { tier: "Axi", tierNum: 4 },
    VoidT5: { tier: "Requiem", tierNum: 5 },
    VoidT6: { tier: "Omnia", tierNum: 6 },
};

const OFFICIAL_MISSION_TYPE_MAP: Record<string, string> = {
    MT_SURVIVAL: "Survival",
    MT_DEFENSE: "Defense",
    MT_EXTERMINATION: "Exterminate",
    MT_CAPTURE: "Capture",
    MT_SABOTAGE: "Sabotage",
    MT_MOBILE_DEFENSE: "Mobile Defense",
    MT_RESCUE: "Rescue",
    MT_INTEL: "Spy",
    MT_TERRITORY: "Interception",
    MT_EXCAVATE: "Excavation",
    MT_ARTIFACT: "Disruption",
    MT_HIVE: "Hive",
    MT_ASSAULT: "Assault",
    MT_DEFECT: "Defection",
    MT_VOID_CASCADE: "Void Cascade",
    MT_CORRUPTION: "Void Flood",
    MT_ARMAGEDDON: "Void Armageddon",
    MT_ALCHEMY: "Alchemy",
    MT_RETRIEVAL: "Hijack",
    MT_ASSASSINATION: "Assassination",
    MT_LANDSCAPE: "Free Roam",
    MT_SHRINE_DEFENSE: "Shrine Defense",
    MT_ENDLESS_CAPTURE: "Legacyte Harvest",
    MT_SKIRMISH: "Skirmish",
    MT_VOLATILE: "Volatile",
    MT_ORPHIX: "Orphix",
};

const MINUTE_MS = 60 * 1000;

export const CETUS_CYCLE_PHASES: readonly CyclePhaseSpec[] = [
    { state: "day", durationMs: 100 * MINUTE_MS },
    { state: "night", durationMs: 50 * MINUTE_MS },
];

export const CAMBION_CYCLE_PHASES: readonly CyclePhaseSpec[] = [
    { state: "fass", durationMs: 100 * MINUTE_MS },
    { state: "vome", durationMs: 50 * MINUTE_MS },
];

export const VALLIS_CYCLE_PHASES: readonly CyclePhaseSpec[] = [
    { state: "warm", durationMs: 400 * 1000 },
    { state: "cold", durationMs: 1200 * 1000 },
];

export const ZARIMAN_CYCLE_PHASES: readonly CyclePhaseSpec[] = [
    { state: "corpus", durationMs: 150 * MINUTE_MS },
    { state: "grineer", durationMs: 150 * MINUTE_MS },
];

export const EARTH_CYCLE_PHASES: readonly CyclePhaseSpec[] = [
    { state: "day", durationMs: 240 * MINUTE_MS },
    { state: "night", durationMs: 240 * MINUTE_MS },
];

export const DUVIRI_CYCLE_PHASES: readonly CyclePhaseSpec[] = [
    { state: "joy", durationMs: 120 * MINUTE_MS },
    { state: "anger", durationMs: 120 * MINUTE_MS },
    { state: "envy", durationMs: 120 * MINUTE_MS },
    { state: "sorrow", durationMs: 120 * MINUTE_MS },
    { state: "fear", durationMs: 120 * MINUTE_MS },
];

export function parseOfficialEpochIso(value: RawOfficialDateLike): string {
    const rawObj = value && typeof value === "object" ? value : null;
    const ms = Number(rawObj?.$date?.$numberLong ?? rawObj?.$numberLong ?? value);
    return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : "";
}

export function formatShortDuration(ms: number): string {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${seconds}s`;
    return `${seconds}s`;
}

export function humanizeOfficialMissionType(rawType: unknown): string {
    if (typeof rawType !== "string" || !rawType.trim()) return "";
    const trimmed = rawType.trim();
    const mapped = OFFICIAL_MISSION_TYPE_MAP[trimmed];
    if (mapped) return mapped;
    return trimmed
        .replace(/^MT_/, "")
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/**
 * Advance a deterministic Warframe open-world cycle forward from its last known
 * state + expiry anchor whenever the anchor has already expired.
 */
export function rollForwardCycle<T extends { state: string; expiry: string; timeLeft?: string }>(
    cycle: T | null,
    phases: readonly CyclePhaseSpec[],
    nowMs: number,
): T | null {
    if (!cycle || phases.length === 0) return cycle;
    const anchorExpiryMs = Date.parse(cycle.expiry);
    if (!Number.isFinite(anchorExpiryMs)) return cycle;
    if (anchorExpiryMs > nowMs) {
        return {
            ...cycle,
            timeLeft: cycle.timeLeft || formatShortDuration(anchorExpiryMs - nowMs),
        };
    }

    const normalizedState = cycle.state.trim().toLowerCase();
    const startIndex = phases.findIndex((phase) => phase.state === normalizedState);
    if (startIndex === -1) return cycle;

    const totalCycleMs = phases.reduce((sum, phase) => sum + phase.durationMs, 0);
    if (totalCycleMs <= 0) return cycle;

    const elapsedAfterAnchor = nowMs - anchorExpiryMs;
    const completedFullCycles = Math.floor(elapsedAfterAnchor / totalCycleMs);
    let cursorExpiryMs = anchorExpiryMs + completedFullCycles * totalCycleMs;
    let index = startIndex;

    for (let step = 0; step <= phases.length * 2; step += 1) {
        index = (index + 1) % phases.length;
        cursorExpiryMs += phases[index].durationMs;
        if (cursorExpiryMs > nowMs) {
            return {
                ...cycle,
                state: phases[index].state,
                expiry: new Date(cursorExpiryMs).toISOString(),
                timeLeft: formatShortDuration(cursorExpiryMs - nowMs),
            };
        }
    }

    return cycle;
}

export function normalizeOfficialFissuresAndStorms(
    rawActiveMissions: unknown,
    rawVoidStorms: unknown,
    existingFissures: ReadonlyArray<{ nodeKey?: string; enemy?: string; enemyKey?: string; missionType?: string }>,
    nowMs: number,
): OfficialNormalizedFissure[] {
    const hintsByNodeKey = new Map<string, { enemy: string; enemyKey: string; missionType: string }>();
    for (const f of existingFissures) {
        if (!f.nodeKey) continue;
        if (!hintsByNodeKey.has(f.nodeKey)) {
            hintsByNodeKey.set(f.nodeKey, {
                enemy: f.enemy ?? "",
                enemyKey: f.enemyKey ?? "",
                missionType: f.missionType ?? "",
            });
        }
    }

    const results: OfficialNormalizedFissure[] = [];

    if (Array.isArray(rawActiveMissions)) {
        for (const item of rawActiveMissions) {
            if (!item || typeof item !== "object") continue;
            const raw = item as RawOfficialActiveMission;
            const nodeKey = typeof raw.Node === "string" ? raw.Node.trim() : "";
            const activation = parseOfficialEpochIso(raw.Activation);
            const expiry = parseOfficialEpochIso(raw.Expiry);
            const expiryMs = Date.parse(expiry);
            if (!nodeKey || !Number.isFinite(expiryMs) || expiryMs <= nowMs) continue;

            const modifier = typeof raw.Modifier === "string" ? raw.Modifier.trim() : "";
            const tierInfo = VOID_TIER_MAP[modifier] ?? { tier: modifier || "Void", tierNum: 0 };
            const missionType = humanizeOfficialMissionType(raw.MissionType) || hintsByNodeKey.get(nodeKey)?.missionType || "";
            const hint = hintsByNodeKey.get(nodeKey);

            results.push({
                id: String(raw._id?.$oid ?? raw.id ?? `${nodeKey}:${expiry}`),
                node: resolveWorldStateNode(nodeKey),
                nodeKey,
                missionType,
                missionTypeKey: missionType,
                enemy: hint?.enemy ?? "",
                enemyKey: hint?.enemyKey ?? "",
                tier: tierInfo.tier,
                tierNum: tierInfo.tierNum,
                activation,
                expiry,
                eta: formatShortDuration(expiryMs - nowMs),
                isStorm: false,
                isHard: Boolean(raw.Hard),
                expired: false,
            });
        }
    }

    if (Array.isArray(rawVoidStorms)) {
        for (const item of rawVoidStorms) {
            if (!item || typeof item !== "object") continue;
            const raw = item as RawOfficialVoidStorm;
            const nodeKey = typeof raw.Node === "string" ? raw.Node.trim() : "";
            const activation = parseOfficialEpochIso(raw.Activation);
            const expiry = parseOfficialEpochIso(raw.Expiry);
            const expiryMs = Date.parse(expiry);
            if (!nodeKey || !Number.isFinite(expiryMs) || expiryMs <= nowMs) continue;

            const modifier = typeof raw.ActiveMissionTier === "string" ? raw.ActiveMissionTier.trim() : "";
            const tierInfo = VOID_TIER_MAP[modifier] ?? { tier: modifier || "Void", tierNum: 0 };
            const hint = hintsByNodeKey.get(nodeKey);
            const missionType = hint?.missionType || "Skirmish";

            results.push({
                id: String(raw._id?.$oid ?? raw.id ?? `storm:${nodeKey}:${expiry}`),
                node: resolveWorldStateNode(nodeKey),
                nodeKey,
                missionType,
                missionTypeKey: missionType,
                enemy: hint?.enemy ?? "",
                enemyKey: hint?.enemyKey ?? "",
                tier: tierInfo.tier,
                tierNum: tierInfo.tierNum,
                activation,
                expiry,
                eta: formatShortDuration(expiryMs - nowMs),
                isStorm: true,
                isHard: false,
                expired: false,
            });
        }
    }

    return results;
}
