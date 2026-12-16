import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export type WikiCircuitSnapshot = { schemaVersion: 1; revision: number; rewards: Array<{ name: string; week: number }> };
const normalize = (name: string) => name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

/** Read the explicit reward names and week labels from the Wiki's Circuit table. */
export function parseWikiCircuitRewards(text: string, revision: number): WikiCircuitSnapshot {
    const start = text.indexOf("|+The Steel Path Incarnon Genesis Reward Rotation");
    const end = text.indexOf("|}", start);
    if (start < 0 || end < 0 || !Number.isSafeInteger(revision) || revision < 1) throw new Error("Invalid Circuit table or revision.");
    const rewards: WikiCircuitSnapshot["rewards"] = [];
    let week = 0;
    for (const line of text.slice(start, end).split("\n")) {
        const heading = line.match(/\|Week (\d+) \([A-Z]+\)/);
        if (heading) week = Number(heading[1]);
        const reward = line.match(/^\*\{\{Resource\|([^{}|]+ Incarnon Genesis)\}\}/);
        if (reward && week > 0) rewards.push({ name: reward[1]!, week });
    }
    if (rewards.length < 45 || new Set(rewards.map((r) => normalize(r.name))).size !== rewards.length) {
        throw new Error("Circuit reward table is incomplete or contains duplicate names.");
    }
    return { schemaVersion: 1, revision, rewards };
}

/** Resolve only the actual adapter identity, excluding similarly named blueprint records. */
export function buildWikiCircuitRoutes(snapshot: WikiCircuitSnapshot, items: Array<{ catalogId: string; displayName: string | null }>) {
    const byName = new Map<string, string[]>();
    for (const item of items) {
        if (!item.displayName || !/^items:\/Lotus\/Types\/Items\/MiscItems\/IncarnonAdapters\/(?:Melee|Primary|Secondary)\//.test(item.catalogId)) continue;
        const key = normalize(item.displayName);
        byName.set(key, [...(byName.get(key) ?? []), item.catalogId]);
    }
    const routes: AcquisitionRoute[] = [];
    const unresolved: string[] = [];
    const url = `https://wiki.warframe.com/w/The_Circuit?oldid=${snapshot.revision}`;
    for (const reward of snapshot.rewards) {
        const ids = byName.get(normalize(reward.name));
        if (ids?.length !== 1) { unresolved.push(reward.name); continue; }
        const id = ids[0]!;
        const evidence = { source: "warframe-wiki" as const, dataset: "The Circuit", recordKey: `Steel Path week ${reward.week}`,
            field: "Incarnon Genesis reward", sourceUrl: url, confidence: "verified" as const };
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:${createHash("sha256").update(`wiki-circuit/${id}`).digest("hex").slice(0, 24)}`,
            rewardItemId: id, rewardAlias: { value: reward.name, scope: "exact-source", sourceDataset: "The Circuit",
                rationale: "Exact adapter name in the Steel Path Circuit reward table.", evidence },
            sourceId: "data:duviri/circuit/steel-path", sourceKind: "circuit",
            context: { rotation: `Week ${reward.week}`, gameMode: "The Circuit", difficulty: "Steel Path", stageLabel: "Selected reward at tier 5 or 10" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [
                { kind: "quest", id: "quest_the_duviri_paradox" }, { kind: "quest", id: "quest_angels_of_the_zariman" },
                { kind: "steel-path", id: "activity_circuit_steel_path" },
            ],
            availability: "unknown", evidence: [evidence],
        }));
        const marketEvidence = { ...evidence, dataset: "Incarnon", recordKey: "Acquisition", field: "Incarnon market",
            sourceUrl: "https://wiki.warframe.com/w/Incarnon?oldid=2824949" };
        const circuit = routes[routes.length - 1]!;
        routes.push(AcquisitionRouteSchema.parse({ ...circuit,
            id: `route:${createHash("sha256").update(`wiki-incarnon-market/${id}`).digest("hex").slice(0, 24)}`,
            sourceId: "data:vendor/zariman/cavalero/incarnon-market", sourceKind: "vendor",
            context: { vendorId: "data:vendor/zariman/cavalero/incarnon-market", rotation: `Week ${reward.week}`,
                stageLabel: "Current weekly offer, one purchase per adapter" },
            costsDisposition: "known", costs: [{ currencyId: "currency:platinum", amount: 120 }],
            rewardAlias: { ...circuit.rewardAlias, sourceDataset: "Incarnon", evidence: marketEvidence }, evidence: [marketEvidence],
        }));
    }
    return { routes, unresolved };
}
