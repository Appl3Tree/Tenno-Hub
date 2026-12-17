import { createHash } from "node:crypto";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Definition = { uniqueName: string; name: string; marketInfo?: { id?: string };
    rewards?: Array<{ chance: number; item?: { uniqueName?: string; name?: string } }> };
const stem = "/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrime";
const suffixes = { intact: "Bronze", exceptional: "Silver", flawless: "Gold", radiant: "Platinum" };
const source = "data:relic/lith/g12";

/** Two pinned paths describe the same named relic and identical reward tables.
 * Keep both inventory identities while presenting one opening per reward slot. */
export function reconcileLithG12Views(routes: readonly AcquisitionRoute[], bytes: Buffer, catalog: Readonly<Record<string, unknown>>) {
    const raw: unknown = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(raw)) throw new Error("Expected pinned relic definitions.");
    const defs = new Map((raw as Definition[]).map(d => [d.uniqueName, d]));
    const pairs = new Map<string, { primary: Definition; alternate: Definition }>();
    let marketId: string | undefined;
    for (const [refinement, suffix] of Object.entries(suffixes)) {
        const primary = defs.get(stem + "D" + suffix), alternate = defs.get(stem + "E" + suffix);
        const name = "Lith G12 " + refinement[0]!.toUpperCase() + refinement.slice(1);
        if (!primary || !alternate || primary.name !== name || alternate.name !== name
            || !primary.marketInfo?.id || primary.marketInfo.id !== alternate.marketInfo?.id
            || (marketId && marketId !== primary.marketInfo.id)
            || !catalog["items:" + primary.uniqueName] || !catalog["items:" + alternate.uniqueName]
            || researchFingerprint(primary.rewards) !== researchFingerprint(alternate.rewards)
            || primary.rewards?.length !== 6) throw new Error("Lith G12 identities changed: " + refinement);
        marketId = primary.marketInfo.id;
        pairs.set(refinement, { primary, alternate });
    }
    const base = "items:" + stem + "DBronze";
    const replacements = new Map<string, AcquisitionRoute>();
    const removed = new Set<string>();
    const entries: Array<{ originalId: string; originalSourceId: string; fingerprint: string; canonicalId: string; definitionPath: string }> = [];
    for (const [refinement, pair] of pairs) {
        const targets = routes.filter(r => r.sourceId === source && r.sourceKind === "relic" && r.context.refinement === refinement);
        if (targets.length !== 6) throw new Error("Lith G12 canonical slots changed: " + refinement);
        for (const target of targets) {
            const slots = pair.primary.rewards!.filter(r => target.rewardItemId.endsWith(":" + r.item?.uniqueName));
            if (slots.length !== 1 || target.chance.kind !== "known" || Math.abs(target.chance.value - slots[0]!.chance / 100) > 1e-6
                || target.costs.length || target.prerequisites.length
                || (target.quantityMin !== null && target.quantityMin !== Number(slots[0]!.item?.name?.match(/^(\d+)\s*x\s+/i)?.[1] ?? 1))
                || (target.quantityMax !== null && target.quantityMax !== Number(slots[0]!.item?.name?.match(/^(\d+)\s*x\s+/i)?.[1] ?? 1)))
                throw new Error("Lith G12 canonical reward changed: " + target.id);
            const donors = routes.filter(r => r.sourceKind === "relic" && r.sourceId.startsWith("data:alecaframe-relic-")
                && r.rewardItemId === target.rewardItemId && r.context.refinement === refinement
                && [pair.primary.uniqueName, pair.alternate.uniqueName].some(path => r.context.tableId === "relic-opening/" + path));
            if (donors.length !== 2) throw new Error("Lith G12 duplicate views changed: " + target.id);
            const evidence = [...target.evidence];
            for (const donor of donors) {
                const path = donor.context.tableId!.slice("relic-opening/".length);
                if (donor.inputs.length !== 1 || donor.inputs[0]?.itemId !== "items:" + path || donor.inputs[0]?.count !== 1
                    || donor.chance.kind !== "known" || Math.abs(donor.chance.value - slots[0]!.chance / 100) > 1e-6
                    || donor.costs.length || donor.prerequisites.length
                    || (donor.quantityMin !== null && donor.quantityMin !== target.quantityMin)
                    || (donor.quantityMax !== null && donor.quantityMax !== target.quantityMax))
                    throw new Error("Lith G12 duplicate facts changed: " + donor.id);
                removed.add(donor.id);
                entries.push({ originalId: donor.id, originalSourceId: donor.sourceId, fingerprint: researchFingerprint(donor),
                    canonicalId: target.id, definitionPath: path });
            }
            evidence.push({ source: "wfcd", dataset: "Pinned Lith G12 equivalent definitions", recordPath: pair.alternate.uniqueName,
                field: "Identical reward tables and market identity", sourceUrl: "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/Relics.json",
                confidence: "inferred" });
            replacements.set(target.id, { ...target, context: { ...target.context, tableId: "relic-opening/" + pair.primary.uniqueName,
                baseRelicId: base, variant: pair.primary.name }, inputDisposition: "known",
                inputs: [{ itemId: "items:" + pair.primary.uniqueName, count: 1 }], evidence });
        }
    }
    return { routes: routes.filter(r => !removed.has(r.id)).map(r => replacements.get(r.id) ?? r),
        inventoryIds: [...pairs.values()].flatMap(p => ["items:" + p.primary.uniqueName, "items:" + p.alternate.uniqueName]),
        report: { schemaVersion: 1, sourceSha256: createHash("sha256").update(bytes).digest("hex"), marketId,
            entries: entries.sort((a, b) => a.originalId.localeCompare(b.originalId)) } };
}
