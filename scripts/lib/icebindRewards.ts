import { createHash } from "node:crypto";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const ICEBIND_FROZEN = "data:transient/the-icebind-frozen-chests";
export const ICEBIND_CRESTED = "data:transient/the-icebind-crested-frozen-chests";
export const ICEBIND_COMPLETION = "data:activity/the-icebind";
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Icebind independent chest reward distributions", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 44.1: The Icebind",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/44-1-0", field: "Chest keys, guaranteed rewards and weekly access", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: The Icebind",
    sourceUrl: "https://wiki.warframe.com/w/The_Icebind", field: "Icebind access and chest rewards", confidence: "verified" };
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const kuva = "items:/Lotus/Types/Items/MiscItems/Kuva";
const archgun = "mods:/Lotus/Upgrades/Mods/Randomized/LotusArchgunRandomModRare";
const splicer = "items:/Lotus/Types/Items/MiscItems/RivenSplicer";
const sumdali = "items:/Lotus/Upgrades/Skins/Liset/CryobellHoodOrnament";
const access: AcquisitionRoute["prerequisites"] = [
    { kind: "quest", id: "quest_angels_of_the_zariman" }, { kind: "quest", id: "quest_whispers_in_the_walls" }
];
const sources = [ICEBIND_FROZEN, ICEBIND_CRESTED];
const unrepresented = new Set(["Forma Bundle"]);
const icebindBoosters = TIMED_BOOSTER_EFFECTS.filter(effect => effect.label !== "Mod Drop Chance Booster");
const boosterForLabel = (label: string) => icebindBoosters.find(effect => "3 Day " + effect.label === label);

function published(rows: readonly OfficialRow[]) {
    const selected = rows.filter(r => sources.includes(r.sourceId));
    if (selected.length !== 32 || selected.some(r => r.section !== "Dynamic Location Rewards" || !["A", "B"].includes(r.rotation ?? "")))
        throw new Error("Icebind published rows changed.");
    for (const source of sources) for (const rotation of ["A", "B"]) {
        const group = selected.filter(r => r.sourceId === source && r.rotation === rotation);
        if (group.length !== (rotation === "A" ? 13 : 3)
            || new Set(group.map(r => r.label)).size !== group.length
            || Math.abs(group.reduce((n, r) => n + r.chance, 0) - 1) > .001)
            throw new Error("Icebind distribution changed: " + source + "/" + rotation);
    }
    const fingerprint = createHash("sha256").update(JSON.stringify(selected.map(r =>
        [r.sourceId, r.rotation, r.label, Math.round(r.chance * 1e8)]))).digest("hex");
    if (fingerprint !== "e9027eee9007c449e6e04aa563af74342f30e07b359d9991db1e278231314107")
        throw new Error("Icebind reward fingerprint changed.");
    return selected;
}

/** These slots are rebuilt explicitly, so the generic importer must not report them as unresolved. */
export function normalizeIcebindRows(rows: OfficialRow[]) {
    published(rows);
    return rows.map(r => sources.includes(r.sourceId) && (r.rotation === "B" || r.label === "Archgun Riven Mod" || boosterForLabel(r.label))
        ? { ...r, handledCurated: true as const } : r);
}

export function reconcileIcebind(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    catalog: Readonly<Record<string, unknown>>) {
    const slots = published(rows);
    const old = routes.filter(r => sources.includes(r.sourceId));
    const additions: AcquisitionRoute[] = [];
    const make = (sourceId: string, label: string, itemId: string, quantity: number,
        chance: AcquisitionRoute["chance"], context: AcquisitionRoute["context"], template?: AcquisitionRoute) => {
        if (!(itemId in catalog)) throw new Error("Missing Icebind catalog identity: " + itemId);
        const r = template ?? old[0];
        if (!r) throw new Error("Missing Icebind template.");
        return AcquisitionRouteSchema.parse({ ...r, id: template?.id ?? "route:icebind/" + hash(sourceId + "/" + label),
            rewardItemId: itemId, sourceId, sourceKind: "other",
            rewardAlias: { value: label, scope: "exact-source", sourceDataset: sourceId === ICEBIND_COMPLETION ? patch.dataset : official.dataset,
                rationale: "Exact published Icebind reward and catalog identity.", evidence: sourceId === ICEBIND_COMPLETION ? patch : official },
            context, quantityMin: quantity, quantityMax: quantity, chance,
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: access, availability: "available",
            evidence: [...(template?.evidence ?? []), official, patch, wiki] });
    };
    for (const row of slots) {
        if (unrepresented.has(row.label)) continue;
        const matches = old.filter(r => r.sourceId === row.sourceId && r.rewardAlias.value === row.label);
        const identities = [...new Set(matches.map(r => r.rewardItemId))];
        const booster = boosterForLabel(row.label);
        let itemId: string, quantity = 1;
        if (row.rotation === "B") {
            const m = row.label.match(/^(\d+)X Kuva$/);
            if (!m) throw new Error("Unexpected Icebind Kuva slot.");
            itemId = kuva; quantity = Number(m[1]);
        } else if (booster) itemId = "items:" + booster.path;
        else if (row.label === "Archgun Riven Mod") itemId = archgun;
        else {
            if (identities.length !== 1) throw new Error("Unresolved Icebind identity: " + row.label);
            itemId = identities[0]!;
            if (row.label === "200X Vosfor") quantity = 200;
        }
        const template = matches.find(r => r.id.startsWith("route:")) ?? matches[0];
        const chest = row.sourceId === ICEBIND_FROZEN ? "Frozen Chest" : "Crested Frozen Chest";
        const roll = row.rotation === "B" ? "Guaranteed Kuva roll" : "Additional reward roll";
        const route = make(row.sourceId, row.label, itemId, quantity,
            { kind: "known", value: row.chance, semantics: "table-slot" },
            { tableId: "icebind/" + chest.toLowerCase().replaceAll(" ", "-") + "/" + (row.rotation === "B" ? "kuva" : "additional"),
                locationLabel: "Yuvan Peak, Earth", availabilityWindow: "3 Cryobells weekly, up to 6 stored; spent on successful extraction",
                variant: chest + ". " + roll + ". " + (row.sourceId === ICEBIND_FROZEN
                    ? "Earn a Frozen Key from a squad side objective." : "Earn a Crested Key by completing the mission.")
                    + " Requires Elite Deep or Temporal Archimedea access." }, template);
        additions.push(booster ? AcquisitionRouteSchema.parse({ ...route, rewardDurationSeconds: 259200 }) : route);
    }
    for (const [label, itemId, first] of [["Riven Splicer", splicer, false], ["Cryobell Sumdali", sumdali, true]] as const) {
        additions.push(make(ICEBIND_COMPLETION, label, itemId, 1, { kind: "known", value: 1, semantics: "guaranteed" },
            { tableId: first ? "icebind/first-completion" : "icebind/completion", locationLabel: "Yuvan Peak, Earth",
                stageLabel: first ? "First completion" : "Successful completion", availabilityWindow: "3 Cryobells weekly, up to 6 stored; spent on successful extraction",
                variant: "Requires Elite Deep or Temporal Archimedea access." }));
    }
    const removed = old.filter(r => !additions.some(a => a.id === r.id)).map(r => ({
        removedId: r.id, itemId: r.rewardItemId, fingerprint: researchFingerprint(r),
        targetIds: additions.filter(a => a.sourceId === r.sourceId && a.rewardItemId === r.rewardItemId).map(a => a.id).sort()
    }));
    if (removed.some(r => !r.targetIds.length) || new Set(additions.map(r => r.id)).size !== additions.length)
        throw new Error("Invalid Icebind projection crosswalk.");
    return { routes: [...routes.filter(r => !sources.includes(r.sourceId)), ...additions], removed };
}

export function buildIcebindReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => sources.includes(r.sourceId) || r.sourceId === ICEBIND_COMPLETION)
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|" + r.context.tableId + "|" + r.quantityMin, itemId: r.rewardItemId,
            sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "icebind-reward",
            status: "in progress", nextAction: "Verify other acquisition methods for this item."
        }));
}

export function auditIcebind(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], removed: Array<{removedId: string; itemId: string; fingerprint: string; targetIds: string[]}>) {
    const slots = published(rows).filter(r => !unrepresented.has(r.label));
    const actual = routes.filter(r => sources.includes(r.sourceId) || r.sourceId === ICEBIND_COMPLETION);
    if (actual.length !== slots.length + 2 || actual.filter(r => r.sourceId === ICEBIND_COMPLETION).length !== 2)
        throw new Error("Incomplete Icebind rewards.");
    for (const row of slots) {
        const matches = actual.filter(r => r.sourceId === row.sourceId && r.rewardAlias.value === row.label);
        const r = matches[0];
        const booster = boosterForLabel(row.label);
        if (matches.length !== 1 || !r || r.chance.kind !== "known" || r.chance.value !== row.chance
            || (booster && (r.rewardItemId !== "items:" + booster.path || r.rewardDurationSeconds !== 259200))
            || !r.context.tableId?.endsWith(row.rotation === "B" ? "/kuva" : "/additional")
            || !r.prerequisites.some(p => p.id === "quest_whispers_in_the_walls"))
            throw new Error("Invalid Icebind reward: " + row.label);
    }
    const reviews = buildIcebindReviews(actual);
    if (new Set(reviews.map(r => r.key)).size !== reviews.length) throw new Error("Duplicate Icebind review keys.");
    const byId = new Map(actual.map(r => [r.id, r]));
    if (removed.some(r => byId.has(r.removedId) || !/^[a-f0-9]{64}$/.test(r.fingerprint)
        || !r.targetIds.length || r.targetIds.some(id => byId.get(id)?.rewardItemId !== r.itemId)))
        throw new Error("Invalid Icebind crosswalk.");
}
