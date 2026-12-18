import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { PR } from "../../src/domain/ids/prereqIds";
import { parseQuantityLabel, type OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const phases = [1, 2, 4] as const;
export const profitTakerSource = (phase: number) => "data:bounty/solaris/level-" + (phase === 4 ? "50" : "40")
    + "-60-profittaker-phase-" + phase;
const field = "Profit-Taker phase reward table";
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field, confidence: "verified" };
const heist: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Heist",
    sourceUrl: "https://wiki.warframe.com/w/Heist", field: "Profit-Taker phases and Solaris United rank 5 access", confidence: "verified" };

export type HeistProjection = { removedId: string; itemId: string; fingerprint: string; evidence: SourceEvidence[];
    targetId: string | null; reason: string };

export function reconcileProfitTakerPhases124(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    record?: (entry: HeistProjection) => void) {
    const updates = new Map<string, AcquisitionRoute>();
    const removed = new Set<string>();
    for (const phase of phases) {
        const sourceId = profitTakerSource(phase);
        const published = rows.filter(r => r.sourceId === sourceId);
        if (published.length !== (phase === 4 ? 8 : 9) || published.some(r => r.section !== "Orb Vallis Bounty Rewards"
            || r.stage !== "Final Stage") || new Set(published.map(r => r.label)).size !== published.length)
            throw new Error("Profit-Taker phase table changed: " + phase);
        const canonical = new Map<string, AcquisitionRoute>();
        for (const row of published) {
            const views = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === row.label
                && r.chance.kind === "known" && Math.abs(r.chance.value - row.chance) < .00000001);
            const wfcd = views.filter(r => r.context.tableId?.startsWith("solarisBountyRewards/") && r.id.startsWith("route:"));
            const original = wfcd[0];
            if (wfcd.length !== 1 || !original || views.some(r => r.rewardItemId !== original.rewardItemId)
                || views.length !== 2) throw new Error("Profit-Taker phase reward views changed: " + phase + "/" + row.label);
            const quantity = parseQuantityLabel(row.label)?.quantity ?? 1;
            const extra = views.filter(r => r.id !== original.id);
            const evidence = [...original.evidence, ...extra.flatMap(r => r.evidence), official, heist];
            const uniqueEvidence = [...new Map(evidence.map(e => [researchFingerprint(e), e])).values()];
            const updated = AcquisitionRouteSchema.parse({ ...original, quantityMin: quantity, quantityMax: quantity,
                context: { tableId: original.context.tableId, locationLabel: "Profit-Taker Phase " + phase + ", Orb Vallis",
                    stageLabel: "Final Stage", ...(row.label.endsWith("(Radiant)") ? { refinement: "radiant" } : {}),
                    variant: phase === 1 ? "Access the Heist from the Fortuna backroom"
                        : "Unlock this phase by completing the preceding Profit-Taker phases." },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_SOLARIS_RANK5 }],
                availability: "available", evidence: uniqueEvidence,
            });
            updates.set(original.id, updated);
            canonical.set(original.rewardItemId, updated);
            for (const duplicate of extra) {
                removed.add(duplicate.id);
                record?.({ removedId: duplicate.id, itemId: duplicate.rewardItemId, fingerprint: researchFingerprint(duplicate),
                    evidence: duplicate.evidence, targetId: original.id, reason: "Official and WFCD views of the same exact phase reward slot." });
            }
        }
        for (const old of routes) {
            if (old.sourceId !== sourceId || !old.id.startsWith("local-route:") || old.chance.kind !== "unknown"
                || !old.evidence.every(e => e.source === "alecaframe") || !old.context.tableId) continue;
            const target = canonical.get(old.rewardItemId);
            const category = ["json/Resources.json", "json/Mods.json"].includes(old.context.tableId);
            const relic = old.context.tableId.startsWith("relic-location/") && old.context.refinement === "intact"
                && old.context.baseRelicId === old.rewardItemId;
            if (!(category && target || relic)) continue;
            removed.add(old.id);
            if (category && target) {
                const updated = updates.get(target.id)!;
                updates.set(target.id, { ...updated, evidence: [...updated.evidence, ...old.evidence] });
            }
            record?.({ removedId: old.id, itemId: old.rewardItemId, fingerprint: researchFingerprint(old), evidence: old.evidence,
                targetId: category && target ? target.id : null,
                reason: relic ? "Legacy intact-relic projection is unsupported by the complete current radiant-only phase table."
                    : "Unscoped category projection duplicates the exact published phase reward." });
        }
    }
    return routes.filter(r => !removed.has(r.id)).map(r => updates.get(r.id) ?? r);
}

export function buildProfitTakerPhases124Reviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => phases.some(p => r.sourceId === profitTakerSource(p)) && r.evidence.some(e => e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|profit-taker-phase", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "profit-taker-phase",
            status: "in progress", nextAction: "Verify remaining acquisition methods for this item.",
        }));
}

export function auditProfitTakerPhases124(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    for (const phase of phases) {
        const sourceId = profitTakerSource(phase);
        const published = rows.filter(r => r.sourceId === sourceId);
        const actual = routes.filter(r => r.sourceId === sourceId && r.evidence.some(e => e.field === field));
        if (actual.length !== (phase === 4 ? 8 : 9) || published.length !== actual.length)
            throw new Error("Incomplete Profit-Taker phase: " + phase);
        for (const row of published) {
            const matches = actual.filter(r => r.rewardAlias.value === row.label && r.chance.kind === "known" && r.chance.value === row.chance);
            const r = matches[0];
            const quantity = parseQuantityLabel(row.label)?.quantity ?? 1;
            if (matches.length !== 1 || !r || r.quantityMin !== quantity || r.quantityMax !== quantity || r.inputs.length
                || r.context.baseRelicId || r.costsDisposition !== "none" || classifyRouteAvailability(r) !== "permanent"
                || !r.prerequisites.some(p => p.id === PR.SYNDICATE_SOLARIS_RANK5))
                throw new Error("Invalid Profit-Taker phase reward: " + phase + "/" + row.label);
        }
    }
}
