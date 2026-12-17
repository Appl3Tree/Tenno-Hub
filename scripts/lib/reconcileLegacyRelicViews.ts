import { createHash } from "node:crypto";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Definition = { uniqueName: string; name: string; rewards?: Array<{ chance: number; item?: { uniqueName?: string } }> };
export type RelicCrosswalkEntry = {
    originalId: string; originalSourceId: string; originalFingerprint: string;
    canonicalId: string; canonicalSourceId: string; definitionPath: string; rewardItemId: string;
    refinement: string; chance: number;
};

/** Collapse duplicate display-name relic tables into the existing canonical source route.
 * The pinned definition, both input identities and the exact reward slot must agree. */
export function reconcileLegacyRelicViews(routes: readonly AcquisitionRoute[], bytes: Buffer, catalog: Readonly<Record<string, unknown>>) {
    const raw: unknown = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(raw)) throw new Error("Expected pinned relic definitions.");
    const definitions = new Map((raw as Definition[]).map(d => [d.uniqueName, d]));
    if (definitions.size !== raw.length) throw new Error("Duplicate relic definition.");
    const intactByName = new Map<string, Definition[]>();
    for (const d of definitions.values()) {
        if (!d.name.endsWith(" Intact")) continue;
        intactByName.set(d.name, [...intactByName.get(d.name) ?? [], d]);
    }
    const canonical = new Map<string, AcquisitionRoute[]>();
    for (const r of routes) {
        if (r.sourceKind !== "relic" || !r.context.tableId?.startsWith("relics/")) continue;
        const key = r.sourceId + "|" + r.rewardItemId + "|" + r.context.refinement;
        canonical.set(key, [...canonical.get(key) ?? [], r]);
    }
    const replacements = new Map<string, AcquisitionRoute>();
    const removed = new Set<string>();
    const entries: RelicCrosswalkEntry[] = [];
    for (const donor of routes) {
        if (donor.sourceKind !== "relic" || !donor.sourceId.startsWith("data:alecaframe-relic-")) continue;
        const path = donor.context.tableId?.startsWith("relic-opening/") ? donor.context.tableId.slice("relic-opening/".length) : undefined;
        const definition = path ? definitions.get(path) : undefined;
        const name = definition?.name.match(/^(Lith|Meso|Neo|Axi|Vanguard) ([a-z0-9]+) (Intact|Exceptional|Flawless|Radiant)$/i);
        if (!definition || !path || !name || donor.context.variant !== definition.name
            || donor.context.refinement !== name[3]!.toLowerCase() || donor.chance.kind !== "known"
            || donor.inputs.length !== 1 || donor.inputs[0]?.itemId !== "items:" + path || donor.inputs[0]?.count !== 1
            || donor.costs.length || donor.prerequisites.length
            || donor.quantityMin !== null || donor.quantityMax !== null) continue;
        const bases = intactByName.get(name[1] + " " + name[2] + " Intact") ?? [];
        const baseId = bases.length === 1 ? "items:" + bases[0]!.uniqueName : undefined;
        if (!baseId || !catalog[baseId] || (donor.context.baseRelicId && donor.context.baseRelicId !== baseId)) continue;
        const slots = definition.rewards?.filter(slot => "items:" + slot.item?.uniqueName === donor.rewardItemId) ?? [];
        if (slots.length !== 1 || Math.abs(slots[0]!.chance / 100 - donor.chance.value) > 1e-6) continue;
        const sourceId = "data:relic/" + name[1]!.toLowerCase() + "/" + name[2]!.toLowerCase();
        const chance = donor.chance;
        const candidates = (canonical.get(sourceId + "|" + donor.rewardItemId + "|" + donor.context.refinement) ?? [])
            .filter(r => r.chance.kind === "known" && r.chance.semantics === chance.semantics
                && Math.abs(r.chance.value - chance.value) <= 1e-6
                && (!r.context.baseRelicId || r.context.baseRelicId === baseId)
                && (r.inputs.length === 0 || (r.inputs.length === 1
                    && (r.inputs[0]?.itemId === donor.inputs[0]?.itemId || r.inputs[0]?.itemId === baseId)
                    && r.inputs[0]?.count === 1))
                && !r.costs.length && !r.prerequisites.length && r.quantityMin === null && r.quantityMax === null
                && r.availability === donor.availability && !replacements.has(r.id));
        if (candidates.length !== 1) continue;
        const target = candidates[0]!;
        const evidence = [...target.evidence];
        for (const e of donor.evidence.filter(e => e.dataset === "json/Relics.json")) {
            if (!evidence.some(existing => researchFingerprint(existing) === researchFingerprint(e))) evidence.push(e);
        }
        replacements.set(target.id, { ...target, context: { ...target.context, tableId: donor.context.tableId,
            variant: donor.context.variant, baseRelicId: baseId }, inputs: donor.inputs, inputDisposition: "known", evidence });
        removed.add(donor.id);
        entries.push({ originalId: donor.id, originalSourceId: donor.sourceId, originalFingerprint: researchFingerprint(donor),
            canonicalId: target.id, canonicalSourceId: target.sourceId, definitionPath: path, rewardItemId: donor.rewardItemId,
            refinement: donor.context.refinement!, chance: donor.chance.value });
    }
    return { routes: routes.filter(r => !removed.has(r.id)).map(r => replacements.get(r.id) ?? r),
        report: { schemaVersion: 1, sourceSha256: createHash("sha256").update(bytes).digest("hex"),
            entries: entries.sort((a, b) => a.originalId.localeCompare(b.originalId)) } };
}
