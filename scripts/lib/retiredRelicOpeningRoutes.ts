import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const MESO_V20_ID = "items:/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeABronze";
const snapshotHash = "5a1a897c04862790fdff4e1ab80292e5d7a56b62cd15a6bc285a54d50e3a0f4f";
const sourceUrl = "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/Relics.json";
type Row = { name: string; uniqueName: string; rewards: Array<{ chance: number; item: { name: string; uniqueName: string } }> };

/** Hotfix 45.0.2 retired V20 without changing existing copies. The pinned
 * WFCD relic definitions preserve the four opening tables for owned relics. */
export function buildRetiredRelicOpeningRoutes(raw: unknown, catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!Array.isArray(raw)) throw new Error("Expected WFCD relic definitions.");
    const rows = (raw as Row[]).filter(row => /^Meso V20 (Intact|Exceptional|Flawless|Radiant)$/.test(row.name))
        .sort((a, b) => a.name.localeCompare(b.name));
    const digest = createHash("sha256").update(JSON.stringify(rows.map(row => [
        row.name, row.uniqueName, row.rewards.map(reward => [reward.item.uniqueName, reward.item.name, reward.chance]),
    ]))).digest("hex");
    if (rows.length !== 4 || digest !== snapshotHash || !catalog[MESO_V20_ID]) {
        throw new Error("Meso V20 opening snapshot changed; review the retired relic evidence.");
    }
    const official = {
        source: "official" as const, dataset: "Warframe Hotfix 45.0.2",
        recordKey: "Meso V20 retirement", field: "existing relics retained",
        sourceUrl: "https://forums.warframe.com/topic/1535935-tau-hotfix-4502-45021/", confidence: "verified" as const,
    };
    return rows.flatMap(row => {
        const refinement = row.name.split(" ").at(-1)!.toLowerCase() as NonNullable<AcquisitionRoute["context"]["refinement"]>;
        if (!catalog["items:" + row.uniqueName] || row.rewards.length !== 6) throw new Error("Missing V20 refinement identity.");
        return row.rewards.map((reward, index) => {
            const rewardItemId = "items:" + reward.item.uniqueName;
            if (!catalog[rewardItemId]) throw new Error("Missing V20 reward identity: " + rewardItemId);
            const quantity = reward.item.name === "2X Forma Blueprint" ? 2 : 1;
            const evidence = {
                source: "wfcd" as const, dataset: "external/warframe-items/raw/Relics.json",
                recordPath: row.uniqueName, field: "rewards[" + index + "]", sourceUrl, confidence: "inferred" as const,
            };
            return AcquisitionRouteSchema.parse({
                id: "route:retired-meso-v20/" + refinement + "/" + index,
                rewardItemId, rewardAlias: { value: reward.item.name, scope: "exact-source",
                    sourceDataset: evidence.dataset, rationale: "The pinned relic definition supplies the exact reward Lotus path.", evidence },
                sourceId: "data:relic/meso/v20", sourceKind: "relic",
                context: { tableId: "relic-opening/" + row.uniqueName, baseRelicId: MESO_V20_ID, refinement,
                    availabilityWindow: "Owned copies only. Retired from drop tables in Hotfix 45.0.2." },
                quantityMin: quantity, quantityMax: quantity,
                chance: { kind: "known", value: reward.chance / 100, semantics: "table-slot" },
                inputDisposition: "known", inputs: [{ itemId: "items:" + row.uniqueName, count: 1 }],
                costsDisposition: refinement === "intact" ? "none" : "unknown", costs: [],
                prerequisitesDisposition: "unknown", prerequisites: [], availability: "available", evidence: [evidence, official],
            });
        });
    });
}
