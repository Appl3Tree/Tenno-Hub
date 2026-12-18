import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { PROFIT_TAKER_PHASE3 } from "./profitTakerPhase3";
import { profitTakerSource } from "./profitTakerPhases124";

type Definition = { name: string; uniqueName: string };
type RawReward = { _id: string; itemName: string; chance: number; stage: string };
type RawBounty = { _id: string; bountyLevel: string; rewards: Record<string, RawReward[]> };

/** Link each Radiant reward to the exact phase table and the official published slot.
 * Phase 3 uses the shared subsequent-completions heading in the official table. */
export function reconcileProfitTakerRadiantRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    definitions: readonly Definition[], raw: { solarisBountyRewards: RawBounty[] }) {
    const updates = new Map<string, AcquisitionRoute>();
    for (const phase of [1, 2, 3, 4]) {
        const sourceId = phase === 3 ? PROFIT_TAKER_PHASE3 : profitTakerSource(phase);
        const title = `Level ${phase === 4 ? "50" : "40"} - 60 PROFIT-TAKER - PHASE ${phase}`;
        const tables = raw.solarisBountyRewards.filter(t => t.bountyLevel === title);
        const table = tables[0];
        const rewards = (table?.rewards.C ?? []).filter(r => r.itemName.endsWith(" Relic (Radiant)"));
        if (tables.length !== 1 || !table || rewards.length !== 2) throw new Error("Review Profit-Taker phase table: " + phase);
        for (const reward of rewards) {
            const officialSource = phase === 3 ? "data:bounty/solaris/subsequent-completions" : sourceId;
            const published = rows.filter(r => r.sourceId === officialSource && r.section === "Orb Vallis Bounty Rewards"
                && r.label === reward.itemName && r.stage === "Final Stage" && Math.abs(r.chance - reward.chance / 100) < 1e-9);
            const name = reward.itemName.replace(" Relic (Radiant)", " Radiant");
            const identities = definitions.filter(d => d.name === name);
            const matches = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === reward.itemName);
            const route = matches[0];
            if (published.length !== 1 || identities.length !== 1 || matches.length !== 1 || !route
                || route.rewardItemId !== "items:" + identities[0]!.uniqueName || route.context.refinement !== "radiant"
                || route.context.stageLabel !== (phase === 3 ? "Subsequent Completions" : "Final Stage")
                || route.chance.kind !== "known" || Math.abs(route.chance.value - reward.chance / 100) > 1e-9
                || route.quantityMin !== 1 || route.quantityMax !== 1 || route.inputs.length || route.costs.length
                || !route.prerequisites.some(g => g.id === PR.SYNDICATE_SOLARIS_RANK5))
                throw new Error("Review Profit-Taker Radiant identity: " + reward.itemName);
            const evidence: SourceEvidence[] = [
                { source: "wfcd", dataset: "WFCD: Profit-Taker phase reward slots", recordKey: reward._id,
                    field: title + " / " + reward.stage, sourceUrl: "https://github.com/WFCD/warframe-drop-data", confidence: "verified" },
                { source: "wfcd", dataset: "WFCD: Relic definitions", recordPath: identities[0]!.uniqueName,
                    field: "Exact Radiant relic identity", sourceUrl: "https://github.com/WFCD/warframe-items/blob/63945b254a005924b225d6c2f5638b00eb6d78a4/data/json/Relics.json", confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: Heist", recordKey: "revision:2746912",
                    field: "Profit-Taker phase access and progression", sourceUrl: "https://wiki.warframe.com/w/Heist?oldid=2746912", confidence: "verified" },
            ];
            updates.set(route.id, { ...route, evidence: [...route.evidence.filter(e => !evidence.some(x => x.dataset === e.dataset
                && x.field === e.field)), ...evidence] });
        }
    }
    if (updates.size !== 8) throw new Error("Incomplete Profit-Taker Radiant rewards.");
    return routes.map(r => updates.get(r.id) ?? r);
}

export function auditProfitTakerRadiantRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    definitions: readonly Definition[], raw: { solarisBountyRewards: RawBounty[] }) {
    const expected = reconcileProfitTakerRadiantRewards(routes, rows, definitions, raw);
    if (expected.some((r, i) => r !== routes[i] && JSON.stringify(r) !== JSON.stringify(routes[i])))
        throw new Error("Profit-Taker Radiant reward evidence changed.");
}
