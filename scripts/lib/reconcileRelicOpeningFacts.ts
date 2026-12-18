import { eternaEvidence } from "./requiemEterna";
import { createHash } from "node:crypto";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type RelicDefinition = { uniqueName: string; name: string; rewards?: Array<{
    chance: number; item?: { uniqueName?: string; name?: string };
}> };
type Exception = { routeId: string; sourceId: string; reason: string };
const sourceUrl = "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/Relics.json";
const costs = { intact: 0, exceptional: 25, flawless: 50, radiant: 100 };

/** Reconcile only exact relic definitions, reward identities and published chances.
 * Refinement is optional when a player already owns a refined copy. */
export function reconcileRelicOpeningFacts(routes: readonly AcquisitionRoute[], bytes: Buffer) {
    const raw: unknown = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(raw)) throw new Error("Expected pinned relic definitions.");
    const definitions = new Map<string, RelicDefinition>();
    for (const entry of raw as RelicDefinition[]) {
        if (!entry.uniqueName || definitions.has(entry.uniqueName)) throw new Error("Duplicate relic definition.");
        definitions.set(entry.uniqueName, entry);
    }
    const exceptions: Exception[] = [];
    let matched = 0;
    const result = routes.map(route => {
        if (route.sourceKind !== "relic") return route;
        const fail = (reason: string) => { exceptions.push({ routeId: route.id, sourceId: route.sourceId, reason }); return route; };
        const refinement = route.context.refinement;
        if (refinement === "unrefinable" && route.sourceId === "data:relic/requiem/eterna") {
            const path = "/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA";
            const definition = definitions.get(path);
            const slots = definition?.rewards ?? [];
            if (definition?.name !== "Requiem Eterna Relic" || slots.length !== 8
                || new Set(slots.map(slot => slot.item?.uniqueName)).size !== 8
                || !slots.some(slot => route.rewardItemId === "mods:" + slot.item?.uniqueName)
                || route.inputs.length !== 1 || route.inputs[0]?.itemId !== "items:" + path
                || route.chance.kind !== "known" || route.chance.value !== 0.125
                || !route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 42")) {
                return fail("unrefinable relic evidence needs review");
            }
            const evidence = [...route.evidence.filter(e => e.dataset !== "Warframe Wiki: Void Relics" && e.dataset !== eternaEvidence.dataset),
                eternaEvidence,
                { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Void Relics",
                    field: "Opening requirements and optional refinement costs", sourceUrl: "https://wiki.warframe.com/w/Void_Relics", confidence: "verified" as const }];
            const prerequisites = [...route.prerequisites.filter(gate => gate.id !== "activity/void-fissure"),
                { kind: "other" as const, id: "activity/void-fissure" }];
            matched++;
            return { ...route, quantityMin: 1, quantityMax: 1, prerequisites, prerequisitesDisposition: "partially-known" as const, evidence };
        }
        if (!refinement || !(refinement in costs)) return fail("unrefinable or unestablished refinement");
        const path = route.context.tableId?.startsWith("relic-opening/") ? route.context.tableId.slice("relic-opening/".length) : undefined;
        const definition = path ? definitions.get(path) : undefined;
        const variant = route.context.variant ?? definition?.name;
        const key = variant?.match(/^(Lith|Meso|Neo|Axi|Requiem|Vanguard) ([a-z0-9]+) (Intact|Exceptional|Flawless|Radiant)$/i);
        if (!key || route.sourceId !== "data:relic/" + key[1]!.toLowerCase() + "/" + key[2]!.toLowerCase()
            || key[3]!.toLowerCase() !== refinement) return fail("noncanonical relic source identity");
        if (!definition || definition.name !== variant) return fail("missing or mismatched relic definition");
        if (route.inputs.length !== 1 || route.inputs[0]?.itemId !== "items:" + definition.uniqueName || route.inputs[0]?.count !== 1
            || !route.context.baseRelicId || route.costs.length) return fail("unverified relic input or cost");
        const scopedForma = route.sourceId === "data:relic/meso/d1"
            && route.rewardItemId === "items:/Lotus/Types/Recipes/Components/FormaBlueprint"
            && route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Forma");
        const rewards = (definition.rewards ?? []).filter(reward => /^(items|mods|modsets|rivens):/.test(route.rewardItemId)
            && route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1) === reward.item?.uniqueName
            && (!scopedForma || (route.chance.kind === "known" && Math.abs(route.chance.value - reward.chance / 100) <= 1e-6)));
        if (rewards.length !== 1) return fail(rewards.length ? "ambiguous reward slot" : "reward identity missing from definition");
        const reward = rewards[0]!;
        if (route.chance.kind !== "known" || !Number.isFinite(reward.chance)
            || Math.abs(route.chance.value - reward.chance / 100) > 1e-6) return fail("chance differs from definition");
        if (!reward.item?.name) return fail("reward name missing");
        const quantity = scopedForma ? (route.quantityMin ?? 0) : Number(reward.item.name.match(/^(\d[\d,]*)\s*x\s+/i)?.[1]?.replace(/,/g, "") ?? 1);
        if (!Number.isSafeInteger(quantity) || quantity < 1
            || (route.quantityMin !== null && route.quantityMin !== quantity)
            || (route.quantityMax !== null && route.quantityMax !== quantity)) return fail("quantity differs from definition");
        if (route.availability === "retired" || route.availability === "temporarily-unavailable") return fail("opening availability needs review");
        const mechanics = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Void Relics",
            field: "Opening requirements and optional refinement costs", sourceUrl: "https://wiki.warframe.com/w/Void_Relics", confidence: "verified" as const };
        const definitionEvidence = { source: "wfcd" as const, dataset: "external/warframe-items/raw/Relics.json",
            recordPath: definition.uniqueName, field: scopedForma ? "Reward identity and chance; quantity corrected from Forma Wiki" : "Reward identity, chance and quantity label", sourceUrl, confidence: "inferred" as const };
        const evidence = [...route.evidence.filter(e => e.dataset !== mechanics.dataset
            && !(e.dataset === definitionEvidence.dataset && e.recordPath === definition.uniqueName)), definitionEvidence, mechanics];
        const prerequisites = [...route.prerequisites.filter(gate => gate.id !== "activity/void-fissure"),
            { kind: "other" as const, id: "activity/void-fissure" }];
        matched++;
        return { ...route, context: { ...route.context, variant }, quantityMin: quantity, quantityMax: quantity, costsDisposition: "none" as const,
            prerequisitesDisposition: "partially-known" as const, prerequisites, availability: "available" as const, evidence,
            ...(costs[refinement as keyof typeof costs] ? { refinementCostFromIntact: costs[refinement as keyof typeof costs] } : {}) };
    });
    return { routes: result, report: { schemaVersion: 1, sourceSha256: createHash("sha256").update(bytes).digest("hex"),
        matched, exceptions: exceptions.sort((a, b) => a.routeId.localeCompare(b.routeId)) } };
}
