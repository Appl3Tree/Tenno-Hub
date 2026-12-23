import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const cannon = "data:resourcebyavatar/cannon-battery";
const bladeswarm = "data:resourcebyavatar/bladeswarm-cannon-battery";
const dreg = "data:resourcebyavatar/dreg";
const mutalist = "data:resourcebyavatar/mutalist-cannon-battery";
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Cannon Battery resource table", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Turret",
    sourceUrl: "https://wiki.warframe.com/w/Senta_Turret", field: "Cannon Battery resource drops", confidence: "verified" };
const key = (r: OfficialRow) => JSON.stringify([r.label, Math.round(r.chance * 10000),
    r.trigger === undefined ? null : Math.round(r.trigger * 10000)]);

/** DE repeats Dreg, Bladeswarm and regional tables under Cannon Battery.
 * Verify the complete named counterparts before excluding the duplicate rows. */
export function normalizeCannonBatteryResourceRows(rows: OfficialRow[]): OfficialRow[] {
    const relevant = (id: string) => rows.filter(r => r.section === "Resource Drops by Source" && r.sourceId === id);
    const c = relevant(cannon);
    if (!c.length) return rows;
    const signature = (labels: string[], trigger: number, chances: number[]) => labels.map((label, i) =>
        JSON.stringify([label, Math.round(chances[i]! * 10000), Math.round(trigger * 10000)])).sort().join("|");
    const table = (group: OfficialRow[]) => group.map(key).sort().join("|");
    const bl = signature(["Cubic Diodes", "Ticor Plate", "Isos", "Aucrux Capacitors"], .75, [.3794, .3794, .2211, .0201]);
    const dr = signature(["Carbides", "Ticor Plate", "Gallos Rods", "Komms"], .75, [.3794, .3794, .2211, .0201]);
    const ca = signature(["Carbides", "Ticor Plate", "Isos", "Aucrux Capacitors"], .8, [.3794, .3794, .2211, .0201]);
    const region = signature(["Region Resource"], .07, [1]);
    const select = (group: OfficialRow[], sig: string) => group.filter(r => sig.split("|").includes(key(r)));
    const uniqueKeys = (group: OfficialRow[]) => [...new Map(group.map(r => [key(r), r])).values()];
    const blRows = select(c, bl), drRows = select(c, dr), caRows = select(c, ca), regions = select(c, region);
    const namedBl = relevant(bladeswarm), namedDr = relevant(dreg), namedMu = relevant(mutalist);
    if (blRows.length !== 5 || drRows.length !== 5 || caRows.length !== 4 || regions.length !== 2 || c.length !== 14
        || table(uniqueKeys(namedBl)) !== bl || namedBl.length !== 8
        || table(select(namedDr, dr)) !== dr || table(select(namedDr, region)) !== region
        || table(select(namedMu, region)) !== region || table(caRows) !== ca)
        throw new Error("Cannon Battery resource table identities changed: " + JSON.stringify({ counts: [c.length, blRows.length, drRows.length, caRows.length, regions.length, namedBl.length], checks: [table(uniqueKeys(namedBl)) === bl, table(select(namedDr, dr)) === dr, table(select(namedDr, region)) === region, table(select(namedMu, region)) === region, table(caRows) === ca] }));
    const suppress = new Set([...blRows, ...drRows, ...regions, ...namedBl.slice(4)]);
    return rows.map(r => suppress.has(r) ? { ...r, suppressedDuplicate: true } : r);
}

export type CannonResourceProjection = { removedId: string; targetId: string; itemId: string; fingerprint: string };
export function reconcileCannonBatteryResources(routes: AcquisitionRoute[], catalog: Readonly<Record<string, { displayName: string }>>) {
    const removed: CannonResourceProjection[] = [];
    const replacements = new Map<string, AcquisitionRoute>();
    const find = (source: string, label: string) => routes.filter(r => r.sourceId === source && r.rewardAlias.value === label);
    for (const [label, source] of [["Cubic Diodes", bladeswarm], ["Gallos Rods", dreg], ["Komms", dreg]] as const) {
        const wrong = find(cannon, label), targets = find(source, label);
        const a = wrong[0], b = targets[0];
        if (wrong.length !== 1 || targets.length !== 1 || !a || !b || a.rewardItemId !== b.rewardItemId)
            throw new Error("Cannon Battery resource projection changed: " + label);
        removed.push({ removedId: a.id, targetId: b.id, itemId: a.rewardItemId, fingerprint: researchFingerprint(a) });
    }
    const removedIds = new Set(removed.map(r => r.removedId));
    for (const [label, value] of [["Carbides", .3794], ["Ticor Plate", .3794], ["Aucrux Capacitors", .0201]] as const) {
        const matches = find(cannon, label), route = matches[0];
        if (matches.length !== 1 || !route) throw new Error("Cannon Battery resource route changed: " + label);
        replacements.set(route.id, AcquisitionRouteSchema.parse({ ...route,
            context: { ...route.context, locationLabel: "Cannon Battery" },
            chance: { kind: "conditional", value, semantics: "table-slot", condition: "Source drop roll",
                trigger: { kind: "known", value: .8, semantics: "independent-roll" } },
            evidence: [...route.evidence, official, wiki] }));
    }
    const isosId = "items:/Lotus/Types/Items/RailjackMiscItems/IsosRailjackItem";
    const existingIsos = find(cannon, "Isos");
    if (existingIsos.length > 1 || (existingIsos.length === 1 && existingIsos[0]!.rewardItemId !== isosId)) {
        throw new Error("Review existing Cannon Battery Isos route.");
    }
    const template = find(cannon, "Carbides")[0];
    if (!template || catalog[isosId]?.displayName !== "Isos") throw new Error("Cannon Battery Isos identity changed.");
    const id = "official-route:" + createHash("sha256").update(cannon + "/Isos/resource").digest("hex").slice(0, 24);
    const newRoute = AcquisitionRouteSchema.parse({ ...template, id, sourceId: cannon, rewardItemId: isosId,
        rewardAlias: { value: "Isos", scope: "exact-source", sourceDataset: official.dataset,
            rationale: "Published Cannon Battery resource table.", evidence: official },
        context: { enemyId: cannon, tableId: "official/Resource Drops by Source/" + cannon, locationLabel: "Cannon Battery" },
        chance: { kind: "conditional", value: .2211, semantics: "table-slot", condition: "Source drop roll",
            trigger: { kind: "known", value: .8, semantics: "independent-roll" } },
        evidence: [official, wiki] });
    for (const existing of existingIsos) removedIds.add(existing.id);
    return { routes: routes.filter(r => !removedIds.has(r.id)).map(r => replacements.get(r.id) ?? r).concat(newRoute), removed };
}

export function auditCannonBatteryResources(routes: readonly AcquisitionRoute[], rows: OfficialRow[], removed: CannonResourceProjection[]) {
    normalizeCannonBatteryResourceRows(rows);
    const expected = new Map([["Carbides", .3794], ["Ticor Plate", .3794], ["Isos", .2211], ["Aucrux Capacitors", .0201]]);
    const cannonRoutes = routes.filter(r => r.sourceId === cannon);
    const byId = new Map(routes.map(r => [r.id, r]));
    if (cannonRoutes.length !== expected.size || removed.length !== 3 || new Set(removed.map(r => r.removedId)).size !== 3)
        throw new Error("Invalid Cannon Battery resource count.");
    for (const [label, value] of expected) {
        const matches = cannonRoutes.filter(r => r.rewardAlias.value === label);
        const chance = matches[0]?.chance;
        if (matches.length !== 1 || chance?.kind !== "conditional" || Math.abs(chance.value - value) > 1e-8
            || chance.trigger.kind !== "known" || chance.trigger.value !== .8
            || !matches[0]!.evidence.some(e => e.source === "official"))
            throw new Error("Invalid Cannon Battery resource: " + label);
    }
    for (const projection of removed) {
        const target = byId.get(projection.targetId);
        if (byId.has(projection.removedId) || !/^[a-f0-9]{64}$/.test(projection.fingerprint)
            || target?.rewardItemId !== projection.itemId || ![dreg, bladeswarm].includes(target.sourceId))
            throw new Error("Invalid Cannon Battery resource projection.");
    }
}
