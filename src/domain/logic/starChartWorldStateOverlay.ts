import {
    alertCompletionKey,
    archonHuntCompletionKey,
    arbitrationCompletionKey,
    descendiaCompletionKey,
    eventCompletionKey,
    getArchimedeaMeta,
    getDescendiaRotationToken,
    getInvasionCompletionPercent,
    isWorldStateEntryActive,
    processInvasions,
    sortieCompletionKey,
    type WorldStateData,
} from "../../lib/worldStateCache";

export const STAR_CHART_LIVE_ACTIVITY_LABELS = {
    fissure: "Void Fissures",
    "void-storm": "Void Storms",
    invasion: "Invasions",
    sortie: "Sortie",
    "archon-hunt": "Archon Hunt",
    arbitration: "Arbitration",
    "kuva-siphon": "Kuva Siphons",
    "kuva-flood": "Kuva Floods",
    "sentient-outpost": "Sentient Outpost",
    baro: "Baro Ki'Teer",
    alert: "Alerts",
    incursion: "Steel Path Incursions",
    nightmare: "Nightmare Missions",
    syndicate: "Syndicate Missions",
    archimedea: "Archimedea",
    event: "Events",
    cycle: "Cycles",
    circuit: "Circuit Rewards",
    calendar: "1999 Calendar",
    descendia: "The Descendia",
} as const;

export type StarChartLiveActivityKind = keyof typeof STAR_CHART_LIVE_ACTIVITY_LABELS;

/** These node schedules are absent from the shared normalized snapshot. */
export const STAR_CHART_LIVE_FEED_LIMITS = {
    incursion: "World State doesn't list the daily Steel Path Incursion nodes. Only explicitly named alerts appear here; check in-game Navigation for the full rotation.",
    nightmare: "World State doesn't list Nightmare mission nodes. Only explicitly named alerts appear here; check in-game Navigation for the full rotation.",
} as const;

export type StarChartLiveCompletionScope = "activity" | "event" | "invasion";

export type StarChartLiveActivity = {
    id: string;
    kind: StarChartLiveActivityKind;
    label: string;
    expiry?: string;
    nodeId?: string;
    planetId?: string;
    /** False is specifically Normal; undefined means shared or unreported. */
    steelPath?: boolean;
    completionKey?: string;
    /** Selects the existing World State completion collection, not Star Chart progression. */
    completionScope?: StarChartLiveCompletionScope;
    /** Source display location; available even when there is no chart match. */
    location?: string;
    /** Original feed identity for links and opportunity badges, when retained by normalization. */
    sourceId?: string;
    missionType?: string;
    tier?: string;
    details?: string;
    parentId?: string;
    stage?: number;
};

/**
 * Resolve only exact canonical tags (preserving case, including `_HM`), normalized full
 * location labels, and exact region names. Return undefined for unknown or ambiguous names;
 * omit nodeId when the value identifies a region but not an individual node.
 */
export type StarChartLiveLocationLookup = (value: string) => { nodeId?: string; planetId: string } | undefined;

export type StarChartLiveActivityFilter = {
    kind?: StarChartLiveActivityKind;
    steelPath?: boolean;
    planetId?: string;
    nodeId?: string;
};

/** Unscoped Activities keeps unmapped entries; map filters require a real chart match. */
export function filterStarChartLiveActivities(
    rows: readonly StarChartLiveActivity[],
    { kind, steelPath, planetId, nodeId }: StarChartLiveActivityFilter,
): readonly StarChartLiveActivity[] {
    if (!kind && steelPath === undefined && !planetId && !nodeId) return rows;
    return rows.filter((row) =>
        (!kind || row.kind === kind) &&
        (steelPath === undefined || row.steelPath === undefined || row.steelPath === steelPath) &&
        (!planetId || row.planetId === planetId) &&
        (!nodeId || row.nodeId === nodeId),
    );
}

const WEEK_MS = 7 * 86_400_000;
const MONDAY_EPOCH = Date.UTC(1970, 0, 5);
const INCURSION_LABEL = /^steel path incursions?(?:\s*:\s*.+)?$/i;
const NIGHTMARE_LABEL = /^nightmare(?: (?:mode|missions?|alerts?))?(?:\s*:\s*.+)?$/i;

// Job rows are offered at these boards; the feed does not identify a mission node for them.
const BOUNTY_BOARDS: Partial<Record<string, { label: string; tag: string }>> = {
    Ostrons: { label: "Cetus (Earth)", tag: "CetusHub4" },
    "Solaris United": { label: "Fortuna (Venus)", tag: "SolarisUnitedHub1" },
    Entrati: { label: "Necralisk (Deimos)", tag: "DeimosHub" },
    "The Holdfasts": { label: "Chrysalith (Zariman)", tag: "ZarimanHub" },
    Cavia: { label: "Sanctum Anatomica (Deimos)", tag: "EntratiLabHub" },
    "The Hex": { label: "Höllvania Central Mall (Höllvania)", tag: "1999Hub" },
};

function activityId(kind: StarChartLiveActivityKind, ...parts: (string | number)[]): string {
    return `${kind}:${parts.map((part) => encodeURIComponent(part)).join(":")}`;
}

function describe(...parts: (string | undefined)[]): string | undefined {
    return parts.filter(Boolean).join(" · ") || undefined;
}

function enemyLevels(min?: number, max?: number): string | undefined {
    if (min && max && min !== max) return `Lv ${min}–${max}`;
    if (min) return `Lv ${min}${max ? "" : "+"}`;
    return max ? `Lv ≤${max}` : undefined;
}

function unwrapNodeTag(value: string): string {
    // World State can predate the chart catalog and wrap an otherwise exact new tag.
    return /^Unknown node \(([A-Za-z0-9_]+)\)$/.exec(value)?.[1] ?? value;
}

/** Both the 1999 season and Circuit rewards change at Monday 00:00 UTC, not at the Duviri spiral expiry. */
function getSnapshotWeeklyExpiry(snapshotTime: string, now: number): string | undefined {
    const observed = Date.parse(snapshotTime);
    if (!Number.isFinite(observed)) return undefined;
    const start = MONDAY_EPOCH + Math.floor((observed - MONDAY_EPOCH) / WEEK_MS) * WEEK_MS;
    return start <= now && now < start + WEEK_MS ? new Date(start + WEEK_MS).toISOString() : undefined;
}

/** Project the shared, spoiler-filtered World State snapshot. Callers pass null when it is stale. */
export function buildStarChartWorldStateOverlay(
    data: WorldStateData | null,
    now: number,
    lookup: StarChartLiveLocationLookup,
): StarChartLiveActivity[] {
    if (!data) return [];
    const rows: StarChartLiveActivity[] = [];
    const add = (row: StarChartLiveActivity, location?: string, tag?: string, regionOnly = false) => {
        const label = location?.trim();
        const key = tag?.trim();
        if (label || key) row.location = label || key;
        const match = (key ? lookup(unwrapNodeTag(key)) : undefined)
            ?? (label && label !== key ? lookup(unwrapNodeTag(label)) : undefined);
        if (match) {
            row.planetId = match.planetId;
            if (match.nodeId && !regionOnly) row.nodeId = match.nodeId;
        }
        rows.push(row);
    };
    const addStage = (parent: StarChartLiveActivity, stage: number, node: string, missionType: string, details?: string) => {
        add({
            id: `${parent.id}:stage:${stage}`,
            parentId: parent.id,
            stage,
            kind: parent.kind,
            label: `${parent.label} ${stage}${missionType ? ` · ${missionType}` : ""}`,
            missionType: missionType || undefined,
            details,
            expiry: parent.expiry,
        }, node);
    };

    for (const fissure of data.fissures) {
        if (!isWorldStateEntryActive(fissure, now)) continue;
        const kind = fissure.isStorm ? "void-storm" : "fissure";
        const variant = fissure.isHard ? "sp" : "normal";
        const id = fissure.id
            ? activityId(kind, fissure.id, variant)
            : activityId(kind, fissure.nodeKey || fissure.node, fissure.tier, fissure.missionType, variant, fissure.activation || fissure.expiry);
        add({
            id,
            kind,
            label: `${fissure.tier ? `${fissure.tier} ` : ""}${fissure.isStorm ? "Void Storm" : "Fissure"}`,
            expiry: fissure.expiry || undefined,
            steelPath: fissure.isHard,
            sourceId: fissure.id || undefined,
            missionType: fissure.missionType || undefined,
            tier: fissure.tier || undefined,
            details: fissure.enemy || undefined,
        }, fissure.node, fissure.nodeKey);
    }

    for (const invasion of processInvasions(data.invasions)) {
        add({
            id: invasion.id ? activityId("invasion", invasion.id) : activityId(
                "invasion", invasion.nodeKey || invasion.node, invasion.desc, invasion.attackingFaction, invasion.defendingFaction,
                invasion.attackerReward?.asString ?? "", invasion.defenderReward?.asString ?? "",
            ),
            kind: "invasion",
            label: invasion.desc || "Invasion",
            sourceId: invasion.id || undefined,
            completionKey: invasion.id || undefined,
            completionScope: invasion.id ? "invasion" : undefined,
            details: describe(
                [invasion.attackingFaction, invasion.defendingFaction].filter(Boolean).join(" vs "),
                `${Math.round(Math.min(100, Math.max(0, getInvasionCompletionPercent(invasion))))}% complete`,
                invasion.attackerReward?.asString,
                invasion.defenderReward?.asString,
            ),
        }, invasion.node, invasion.nodeKey);
    }

    for (const alert of data.alerts) {
        if (!isWorldStateEntryActive(alert, now)) continue;
        const description = alert.description.trim();
        const missionType = alert.missionType.trim();
        const kind = INCURSION_LABEL.test(description) || INCURSION_LABEL.test(missionType) ? "incursion"
            : NIGHTMARE_LABEL.test(description) || NIGHTMARE_LABEL.test(missionType) ? "nightmare" : "alert";
        const completionKey = alertCompletionKey(alert) ?? undefined;
        add({
            id: completionKey ?? activityId("alert", alert.id || alert.node, description, alert.activation || alert.expiry),
            kind,
            label: description || missionType || "Alert",
            expiry: alert.expiry || undefined,
            steelPath: kind === "incursion" ? true : kind === "nightmare" ? false : undefined,
            sourceId: alert.id || undefined,
            completionKey,
            completionScope: completionKey ? "activity" : undefined,
            missionType: missionType || undefined,
            details: describe(alert.faction, enemyLevels(alert.minEnemyLevel, alert.maxEnemyLevel), alert.reward || alert.items.join(", ")),
        }, alert.node);
    }

    for (const event of data.events) {
        if (!isWorldStateEntryActive(event, now)) continue;
        const node = event.node || event.victimNode;
        const completionKey = eventCompletionKey(event) ?? undefined;
        add({
            id: completionKey ?? activityId("event", event.id || event.tag || "", node ?? "", event.description, event.activation || event.expiry),
            kind: "event",
            label: event.description || event.tooltip || "Event",
            expiry: event.expiry || undefined,
            sourceId: event.id || undefined,
            completionKey,
            completionScope: completionKey ? "event" : undefined,
            details: describe(event.tooltip !== event.description ? event.tooltip : undefined, ...event.rewards.map((reward) => reward.asString)),
        }, node);
    }

    const sortie = data.sortie;
    if (sortie && isWorldStateEntryActive(sortie, now)) {
        const completionKey = sortieCompletionKey(sortie) ?? undefined;
        const parent: StarChartLiveActivity = {
            id: completionKey ?? activityId("sortie", sortie.activation, sortie.boss, sortie.faction),
            kind: "sortie",
            label: "Sortie",
            expiry: sortie.expiry || undefined,
            completionKey,
            completionScope: completionKey ? "activity" : undefined,
            details: describe(sortie.boss, sortie.faction, sortie.rewardPool),
        };
        rows.push(parent);
        sortie.variants.forEach((mission, index) => {
            addStage(parent, index + 1, mission.node, mission.missionType, describe(mission.modifier, mission.modifierDescription));
        });
    }

    const hunt = data.archonHunt;
    // WFCD currently supplies Archon Hunt timestamps without `active`; normalization coerces
    // missing to false and drops activation. Only accept a dated hunt in its weekly window.
    if (hunt && (hunt.expiry
        ? Date.parse(hunt.expiry) - now <= WEEK_MS && isWorldStateEntryActive({ expiry: hunt.expiry }, now)
        : isWorldStateEntryActive(hunt, now))) {
        const completionKey = archonHuntCompletionKey(hunt) ?? undefined;
        const parent: StarChartLiveActivity = {
            id: completionKey ?? activityId("archon-hunt", hunt.boss, hunt.faction),
            kind: "archon-hunt",
            label: "Archon Hunt",
            expiry: hunt.expiry || undefined,
            completionKey,
            completionScope: completionKey ? "activity" : undefined,
            details: describe(hunt.boss, hunt.faction),
        };
        rows.push(parent);
        hunt.missions.forEach((mission, index) => addStage(parent, index + 1, mission.node, mission.type, hunt.faction || undefined));
    }

    const arbitration = data.arbitration;
    if (arbitration && isWorldStateEntryActive(arbitration, now)) {
        const completionKey = arbitrationCompletionKey(arbitration) ?? undefined;
        add({
            id: completionKey ?? activityId("arbitration", arbitration.node, arbitration.type),
            kind: "arbitration",
            label: "Arbitration",
            expiry: arbitration.expiry || undefined,
            steelPath: arbitration.isSteel,
            completionKey,
            completionScope: completionKey ? "activity" : undefined,
            missionType: arbitration.type || undefined,
            details: arbitration.enemy || undefined,
        }, arbitration.node);
    }

    for (const mission of data.kuva) {
        if (!isWorldStateEntryActive(mission, now)) continue;
        const flood = mission.isFlood || /^(?:kuva )?flood$/i.test(mission.tier?.trim() ?? "");
        const kind = flood ? "kuva-flood" : "kuva-siphon";
        add({
            id: activityId(kind, mission.node, mission.type, mission.expiry),
            kind,
            label: flood ? "Kuva Flood" : "Kuva Siphon",
            expiry: mission.expiry || undefined,
            missionType: mission.type || undefined,
            tier: mission.tier || undefined,
        }, mission.node);
    }

    const outpost = data.sentientOutposts;
    if (outpost && isWorldStateEntryActive(outpost, now)) {
        const mission = outpost.mission;
        const missionType = mission?.type || outpost.missionType;
        add({
            id: activityId("sentient-outpost", mission?.node ?? "", outpost.activation || outpost.expiry || ""),
            kind: "sentient-outpost",
            label: "Sentient Outpost",
            expiry: outpost.expiry || undefined,
            missionType,
            details: mission?.faction || undefined,
        }, mission?.node);
    }

    const traders = data.voidTraders.length ? data.voidTraders : data.voidTrader ? [data.voidTrader] : [];
    for (const trader of traders) {
        if (!isWorldStateEntryActive(trader, now)) continue;
        add({
            id: activityId("baro", trader.character, trader.location, trader.activation || trader.expiry),
            kind: "baro",
            label: trader.character || "Baro Ki'Teer",
            expiry: trader.expiry || undefined,
            details: trader.inventory.length > 0 ? `${trader.inventory.length} offers` : undefined,
        }, trader.location);
    }

    for (const board of data.syndicateMissions) {
        if (!isWorldStateEntryActive(board, now)) continue;
        const syndicate = board.syndicate || board.syndicateKey;
        const boardId = board.id || syndicate;
        for (const node of board.nodes) {
            add({
                id: activityId("syndicate", boardId, node, board.activation || board.expiry),
                kind: "syndicate",
                label: syndicate ? `${syndicate} · Syndicate Mission` : "Syndicate Mission",
                expiry: board.expiry || undefined,
                sourceId: board.id || undefined,
            }, node);
        }
        const hub = BOUNTY_BOARDS[board.syndicateKey] ?? BOUNTY_BOARDS[syndicate];
        const boardEnd = board.expiry ? Date.parse(board.expiry) : Infinity;
        for (const job of board.jobs) {
            if (!isWorldStateEntryActive(job, now)) continue;
            const expiry = job.expiry && Date.parse(job.expiry) < boardEnd ? job.expiry : board.expiry;
            const min = job.enemyLevels[0];
            const max = job.enemyLevels.at(-1);
            add({
                // Isolation Vault variants in the same board can share an upstream job ID.
                id: activityId("syndicate", boardId, "job", job.id, job.type, min ?? "", max ?? "", expiry),
                kind: "syndicate",
                label: job.type || "Syndicate Bounty",
                expiry: expiry || undefined,
                sourceId: job.id || undefined,
                details: describe(syndicate, enemyLevels(min, max), job.minMR > 0 ? `MR ${job.minMR}+` : undefined),
            }, hub?.label, hub?.tag);
        }
    }

    for (const arch of data.archimedeas) {
        if (!isWorldStateEntryActive({ expiry: arch.endDate, expired: arch.expired }, now)) continue;
        const meta = getArchimedeaMeta(arch.tag);
        const hub = meta.key === "CT_LAB" ? BOUNTY_BOARDS.Cavia : meta.key === "CT_HEX" ? BOUNTY_BOARDS["The Hex"] : undefined;
        const parent: StarChartLiveActivity = {
            id: activityId("archimedea", arch.id || meta.key, arch.endDate),
            kind: "archimedea",
            label: meta.title,
            expiry: arch.endDate || undefined,
            sourceId: arch.id || undefined,
            details: arch.variants.length ? `${arch.variants.length} missions` : undefined,
        };
        add(parent, hub?.label, hub?.tag);
        arch.variants.forEach((mission, index) => {
            addStage(parent, index + 1, mission.node, mission.type, describe(
                mission.faction, mission.modifier, mission.modifierDescription,
                mission.risks?.map((risk) => risk.tag).filter(Boolean).join(", "),
            ));
        });
    }

    const addCycle = (cycle: { state: string; expiry: string } | null, name: string, location: string, tag?: string) => {
        if (!cycle?.state || !isWorldStateEntryActive(cycle, now)) return;
        const state = cycle.state.charAt(0).toUpperCase() + cycle.state.slice(1);
        add({
            id: activityId("cycle", name, cycle.expiry || cycle.state),
            kind: "cycle",
            label: `${name} · ${state}`,
            expiry: cycle.expiry || undefined,
        }, location, tag, !tag);
    };
    addCycle(data.cetusCycle, "Cetus", "Plains of Eidolon (Earth)", "SolNode228");
    addCycle(data.vallisCycle, "Orb Vallis", "Orb Vallis (Venus)", "SolNode129");
    addCycle(data.cambionCycle, "Cambion Drift", "Cambion Drift (Deimos)", "SolNode229");
    addCycle(data.zarimanCycle, "Zariman", "Zariman");
    addCycle(data.earthCycle, "Earth", "Earth");
    addCycle(data.duviriCycle, "Duviri", "Duviri");

    const calendar = data.calendar;
    const circuitChoices = data.duviriCycle?.choices;
    const weeklyExpiry = calendar || circuitChoices?.length ? getSnapshotWeeklyExpiry(data.apiTimestamp, now) : undefined;
    if (calendar && weeklyExpiry) {
        add({
            id: activityId("calendar", weeklyExpiry),
            kind: "calendar",
            label: "1999 Calendar",
            expiry: weeklyExpiry,
            details: describe(calendar.season, calendar.yearIteration === undefined ? undefined : `Year ${calendar.yearIteration}`),
        }, "Höllvania", undefined, true);
    }
    if (circuitChoices && weeklyExpiry) {
        for (const group of circuitChoices) {
            if (group.choices.length === 0) continue;
            const steelPath = group.categoryKey === "EXC_HARD" || group.category === "hard" ? true
                : group.categoryKey === "EXC_NORMAL" || group.category === "normal" ? false : undefined;
            add({
                id: activityId("circuit", group.categoryKey || group.category, weeklyExpiry),
                kind: "circuit",
                label: "Circuit Rewards",
                expiry: weeklyExpiry,
                steelPath,
                details: group.choices.join(", "),
            }, "The Circuit (Duviri)", "SolNode238");
        }
    }

    const descendia = data.descendiaRotation;
    if (descendia && isWorldStateEntryActive(descendia, now)) {
        const token = getDescendiaRotationToken(descendia);
        const details = descendia.isComplete21FloorSet ? "21 Infernums"
            : `${descendia.observedFloorCount} of ${descendia.expectedFloorCount} Infernums reported`;
        for (const difficulty of ["normal", "sp"] as const) {
            const completionKey = descendiaCompletionKey(token, difficulty);
            add({
                id: completionKey,
                kind: "descendia",
                label: "The Descendia",
                expiry: descendia.expiry || undefined,
                steelPath: difficulty === "sp",
                completionKey,
                completionScope: "activity",
                details,
            }, "Descend (Dark Refractory, Deimos)", "SolNode253");
        }
    }

    return rows;
}
