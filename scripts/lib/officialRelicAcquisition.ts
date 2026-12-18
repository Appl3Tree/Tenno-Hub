import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { relicKeyFromRewardName } from "./relicData";

/** Join official mission rewards to the exact intact identities used by relic opening routes. */
export function buildOfficialRelicAcquisitionRoutes(rows: OfficialRow[], openingRoutes: AcquisitionRoute[],
    sources: Readonly<Record<string, unknown>>, vaulted: ReadonlySet<string>, baro: ReadonlySet<string>): AcquisitionRoute[] {
    type Identity = { itemId: string; baseId: string };
    const idsByKey = new Map<string, Map<string, Identity>>();
    for (const route of openingRoutes) {
        if (route.sourceKind !== "relic" || !route.context.baseRelicId) continue;
        const match = route.context.variant?.match(/^((?:Lith|Meso|Neo|Axi)\s+[a-z0-9]+)\s+(Intact|Exceptional|Flawless|Radiant)$/i);
        if (!match || route.context.refinement !== match[2]!.toLowerCase()) continue;
        const quality = match[2]!.toLowerCase();
        const path = route.context.tableId?.startsWith("relic-opening/")
            ? route.context.tableId.slice("relic-opening/".length) : undefined;
        const itemId = quality === "intact" ? route.context.baseRelicId : path ? "items:" + path : undefined;
        if (!itemId || (route.inputs?.length && route.inputs[0]?.itemId !== itemId)) continue;
        const key = match[1]!.toLowerCase() + "|" + quality;
        const group = idsByKey.get(key) ?? new Map<string, Identity>();
        const identity = { itemId, baseId: route.context.baseRelicId };
        group.set(JSON.stringify(identity), identity);
        idsByKey.set(key, group);
    }
    const resolve = (label: string) => {
        const family = relicKeyFromRewardName(label);
        const quality = label.match(/Relic\s*\((Intact|Exceptional|Flawless|Radiant)\)\s*$/i)?.[1]?.toLowerCase() ?? "intact";
        const group = family ? idsByKey.get(family + "|" + quality) : undefined;
        return family && group?.size === 1 ? { family, quality, identity: group.values().next().value! } : null;
    };
    const result: AcquisitionRoute[] = [];
    const seen = new Map<string, number>();
    const conflicting = new Set<string>();
    for (const row of rows) {
        const resolved = resolve(row.label);
        if (row.section !== "Missions" || !resolved || !Number.isFinite(row.chance)) continue;
        const identity = JSON.stringify([resolved.identity.itemId, row.sourceId, row.rotation, row.gameMode, row.isEvent ?? false]);
        if (seen.has(identity) && seen.get(identity) !== row.chance) conflicting.add(identity);
        seen.set(identity, row.chance);
    }
    const emitted = new Set<string>();
    for (const row of rows) {
        const resolved = resolve(row.label);
        if (row.section !== "Missions" || !row.sourceId.startsWith("data:node/") || !sources[row.sourceId]
            || !row.gameMode || !resolved || vaulted.has(resolved.family) || baro.has(resolved.family)
            || !Number.isFinite(row.chance) || row.chance <= 0 || row.chance > 1) continue;
        const { itemId: id, baseId } = resolved.identity;
        const identity = JSON.stringify([id, row.sourceId, row.rotation, row.gameMode, row.isEvent ?? false]);
        if (emitted.has(identity) || conflicting.has(identity)) continue;
        emitted.add(identity);
        const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: "Missions",
            field: "relic reward and chance", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" as const };
        result.push(AcquisitionRouteSchema.parse({
            id: `route:official-relic/${createHash("sha256").update(identity).digest("hex").slice(0, 24)}`,
            rewardItemId: id, rewardAlias: { value: row.label, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: resolved.quality === "intact" ? "Official relic label matches one exact intact identity in the reconciled opening tables."
                    : "Official relic label matches the exact family and quality in the opening definitions.", evidence },
            sourceId: row.sourceId, sourceKind: "mission", context: { nodeId: row.sourceId, gameMode: row.gameMode,
                isEvent: row.isEvent ?? false, ...(row.rotation ? { rotation: row.rotation } : {}),
                ...(resolved.quality === "intact" ? {} : { baseRelicId: baseId, refinement: resolved.quality as "exceptional" | "flawless" | "radiant" }) },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "unknown", prerequisites: [], availability: "available", evidence: [evidence],
        }));
    }
    return result.sort((a, b) => a.id.localeCompare(b.id));
}

/** Merge official mission relic rewards into their existing quality-specific location
 * opportunities. A matching source, mode, event and rotation are required. */
export function reconcileOfficialRelicLocations(existing: AcquisitionRoute[], official: AcquisitionRoute[]) {
    const byOpportunity = new Map<string, AcquisitionRoute[]>();
    for (const route of existing) {
        if (route.sourceKind !== "mission" || !route.context.baseRelicId
            || !(route.context.tableId?.startsWith("relic-location/") || route.context.tableId?.startsWith("missionRewards/"))) continue;
        const key = JSON.stringify([route.rewardItemId, route.sourceId]);
        const group = byOpportunity.get(key) ?? [];
        group.push(route); byOpportunity.set(key, group);
    }
    const updates = new Map<string, AcquisitionRoute>();
    const additions: AcquisitionRoute[] = [];
    const accepted: AcquisitionRoute[] = [];
    const ambiguous: string[] = [];
    for (const row of official) {
        const c = row.context;
        const matches = (byOpportunity.get(JSON.stringify([row.rewardItemId, row.sourceId])) ?? []).filter((route) => {
            const r = route.context;
            return r.refinement === (c.refinement ?? "intact")
                && (c.refinement ? r.baseRelicId === c.baseRelicId : r.baseRelicId === row.rewardItemId)
                && r.nodeId === c.nodeId && r.rotation === c.rotation
                && r.gameMode === c.gameMode && (r.isEvent ?? false) === (c.isEvent ?? false);
        });
        if (matches.length > 1 || matches.some(({ context: r }) => r.bountyTier || r.bountyStage || r.stageLabel || r.difficulty)) {
            ambiguous.push(row.id); continue;
        }
        const match = matches[0];
        if (!match) additions.push(row);
        else {
            const evidence = [...new Map([...match.evidence, ...row.evidence].map((e) => [JSON.stringify(e), e])).values()];
            updates.set(match.id, { ...match, chance: row.chance, quantityMin: 1, quantityMax: 1,
                ...(c.refinement ? { inputDisposition: row.inputDisposition, inputs: row.inputs,
                    costsDisposition: row.costsDisposition, costs: row.costs, availability: row.availability } : {}), evidence });
        }
        accepted.push(row);
    }
    return { routes: existing.map((route) => updates.get(route.id) ?? route), additions, accepted, ambiguous };
}

export function officialRelicRowKey(row: Pick<OfficialRow, "sourceId" | "label" | "rotation" | "gameMode" | "isEvent" | "chance">): string {
    return JSON.stringify([row.sourceId, row.label, row.rotation ?? null, row.gameMode ?? null, row.isEvent ?? false, row.chance]);
}

export function officialRelicRouteKey(route: AcquisitionRoute): string | null {
    if (route.chance.kind !== "known") return null;
    return officialRelicRowKey({ sourceId: route.sourceId, label: route.rewardAlias.value,
        rotation: route.context.rotation, gameMode: route.context.gameMode,
        isEvent: route.context.isEvent, chance: route.chance.value });
}


/** A relic rewarded by a mission is never an input to that same reward.
 * Legacy relic-location projections sometimes copied the reward into inputs.
 * Keep other inputs and leave non-mission access requirements unverified.
 */
export function removeCircularRelicMissionInputs(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    return routes.map(route => {
        if (route.sourceKind !== "mission" || route.context.baseRelicId !== route.rewardItemId
            || route.context.refinement !== "intact") return route;
        const inputs = route.inputs.filter(input => input.itemId !== route.rewardItemId);
        if (inputs.length === route.inputs.length) return route;
        const officialNode = route.sourceId.startsWith("data:node/")
            && route.evidence.some(e => e.source === "official" && e.recordKey === "Missions");
        return { ...route, inputs, inputDisposition: inputs.length ? "partially-known" : officialNode ? "none" : "unknown" };
    });
}
