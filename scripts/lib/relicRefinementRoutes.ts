import { sha256SourceText } from "./sourceTextHash";
import { researchFingerprint } from "./researchFingerprint";
import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type Definition = { name: string; uniqueName: string; marketInfo?: { id?: string }; rewards?: Array<{ item?: { uniqueName?: string } }> };
type Quality = "intact" | "exceptional" | "flawless" | "radiant";
const qualities: readonly Quality[] = ["intact", "exceptional", "flawless", "radiant"];
const traces: Record<Quality, number> = { intact: 0, exceptional: 25, flawless: 50, radiant: 100 };
const definitionUrl = "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/Relics.json";
export const RELIC_REFINEMENT_SOURCE = "data:relic-refinement";
export const VOID_TRACES_ID = "items:/Lotus/Types/Items/MiscItems/VoidTearDrop";

/** Refinement consumes one lower-quality copy and the difference in Void Traces.
 * Only complete families with identical reward identities and exact catalog IDs qualify. */
export function buildRelicRefinementRoutes(bytes: Buffer, catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const raw: unknown = JSON.parse(bytes.toString("utf8"));
    if (!Array.isArray(raw) || !catalog[VOID_TRACES_ID]) throw new Error("Missing relic definitions or Void Traces.");
    const groups = new Map<string, Map<Quality, Definition>>();
    for (const row of raw as Definition[]) {
        const match = row.name?.match(/^((?:Lith|Meso|Neo|Axi|Requiem|Vanguard) [a-z0-9]+) (Intact|Exceptional|Flawless|Radiant)$/i);
        if (!match) continue;
        const family = match[1]!, quality = match[2]!.toLowerCase() as Quality;
        const group = groups.get(family) ?? new Map<Quality, Definition>();
        const existing = group.get(quality);
        if (existing) {
            // The two Lith G12 paths share a market identity and reward table.
            // Use the same primary D identity as reconcileLithG12Views.
            const stem = "/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrime";
            const suffix = { intact: "Bronze", exceptional: "Silver", flawless: "Gold", radiant: "Platinum" }[quality];
            const primary = stem + "D" + suffix, alternate = stem + "E" + suffix;
            if (family !== "Lith G12" || ![primary, alternate].includes(existing.uniqueName)
                || ![primary, alternate].includes(row.uniqueName) || existing.uniqueName === row.uniqueName
                || !existing.marketInfo?.id || existing.marketInfo.id !== row.marketInfo?.id
                || JSON.stringify(existing.rewards) !== JSON.stringify(row.rewards))
                throw new Error("Duplicate relic quality: " + row.name);
            group.set(quality, existing.uniqueName === primary ? existing : row);
        } else group.set(quality, row);
        groups.set(family, group);
    }
    const routes: AcquisitionRoute[] = [];
    const used = new Set<string>();
    for (const [family, group] of groups) {
        if (group.size !== 4) continue;
        const definitions = qualities.map(q => group.get(q)!);
        const rewards = definitions.map(row => JSON.stringify((row.rewards ?? []).map(r => r.item?.uniqueName).sort()));
        if (new Set(rewards).size !== 1 || definitions.some(row => !row.uniqueName?.startsWith("/Lotus/")
            || !catalog["items:" + row.uniqueName] || !row.rewards?.length || row.rewards.some(r => !r.item?.uniqueName))) continue;
        for (const row of definitions) {
            if (used.has(row.uniqueName)) throw new Error("Relic identity reused: " + row.uniqueName);
            used.add(row.uniqueName);
        }
        for (let to = 1; to < qualities.length; to++) {
            const target = qualities[to]!, targetRow = definitions[to]!;
            for (let from = 0; from < to; from++) {
                const start = qualities[from]!, input = definitions[from]!;
                const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Void Relics",
                    field: "Refinement costs and segment", sourceUrl: "https://wiki.warframe.com/w/Void_Relics", confidence: "verified" as const };
                const identity = createHash("sha256").update(targetRow.uniqueName + "|" + input.uniqueName).digest("hex").slice(0, 24);
                routes.push(AcquisitionRouteSchema.parse({
                    id: "route:relic-refinement/" + identity, rewardItemId: "items:" + targetRow.uniqueName,
                    rewardAlias: { value: targetRow.name, scope: "exact-source", sourceDataset: "WFCD: Relic definitions",
                        rationale: "The pinned relic definition identifies this exact quality and family.", evidence: {
                            source: "wfcd", dataset: "WFCD: Relic definitions", recordPath: targetRow.uniqueName,
                            sourceUrl: definitionUrl, confidence: "verified" } },
                    sourceId: RELIC_REFINEMENT_SOURCE, sourceKind: "crafting",
                    context: { variant: family + " · " + start + " to " + target, refinement: target },
                    quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                    inputDisposition: "known", inputs: [{ itemId: "items:" + input.uniqueName, count: 1 }],
                    costsDisposition: "known", costs: [{ currencyId: VOID_TRACES_ID, amount: traces[target] - traces[start] }],
                    prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.SEGMENT_VOID_RELIC }],
                    availability: "available", evidence: [evidence],
                }));
            }
        }
    }
    return routes.sort((a, b) => a.id.localeCompare(b.id, "en"));
}

/** Check the published subset against the source definitions, including costs and gates. */
export function auditRelicRefinementRoutes(routes: readonly AcquisitionRoute[], bytes: Buffer, catalog: Readonly<Record<string, unknown>>) {
    const actual = routes.filter(r => r.sourceId === RELIC_REFINEMENT_SOURCE).sort((a, b) => a.id.localeCompare(b.id, "en"));
    const expected = buildRelicRefinementRoutes(bytes, catalog);
    if (!expected.length || JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("Relic refinement routes differ from pinned definitions.");
}

/** A scoped review covers the refinement action only, not other acquisition methods. */
export function buildRelicRefinementReviewLedger(routes: readonly AcquisitionRoute[], bytes: Buffer) {
    const byItem = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (route.sourceId !== RELIC_REFINEMENT_SOURCE) continue;
        const group = byItem.get(route.rewardItemId) ?? [];
        group.push(route);
        byItem.set(route.rewardItemId, group);
    }
    const reviews = [...byItem].sort(([a], [b]) => a.localeCompare(b, "en")).map(([itemId, group]) => {
        const facts = [...group].sort((a, b) => a.id.localeCompare(b.id, "en"));
        return { key: itemId + "|" + RELIC_REFINEMENT_SOURCE + "|refinement", itemId,
            sourceId: RELIC_REFINEMENT_SOURCE, scope: "relic-refinement", status: "in progress",
            routeIds: facts.map(r => r.id), fingerprint: researchFingerprint(facts),
            disposition: "Exact family identities, upward refinement costs and segment requirement",
            nextAction: "Verify other acquisition methods and source availability." };
    });
    return { schemaVersion: 1, definitionsSha256: sha256SourceText(bytes.toString("utf8")),
        evidence: ["https://wiki.warframe.com/w/Void_Relics", definitionUrl], reviews };
}

export type RelicRefinementFamily = [string, string, string, string];

/** Intern shared identities once for the client planner. */
export function buildRelicRefinementFamilies(routes: readonly AcquisitionRoute[]): RelicRefinementFamily[] {
    const families = new Map<string, Map<Quality, string>>();
    for (const route of routes) {
        if (route.sourceId !== RELIC_REFINEMENT_SOURCE) continue;
        const match = route.context.variant?.match(/^(.+) · (intact|exceptional|flawless|radiant) to (exceptional|flawless|radiant)$/);
        if (!match || route.inputs.length !== 1 || route.context.refinement !== match[3])
            throw new Error("Invalid refinement family: " + route.id);
        const group = families.get(match[1]!) ?? new Map<Quality, string>();
        for (const [quality, id] of [[match[2] as Quality, route.inputs[0]!.itemId], [match[3] as Quality, route.rewardItemId]] as const) {
            if (group.has(quality) && group.get(quality) !== id) throw new Error("Conflicting refinement identity: " + route.id);
            group.set(quality, id);
        }
        families.set(match[1]!, group);
    }
    return [...families].sort(([a], [b]) => a.localeCompare(b, "en")).map(([name, group]) => {
        if (group.size !== 4) throw new Error("Incomplete refinement family: " + name);
        return qualities.map(q => group.get(q)!) as RelicRefinementFamily;
    });
}
