import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { relicKeyFromRewardName } from "./relicData";
import { researchFingerprint } from "./researchFingerprint";

type Definition = { uniqueName: string; name: string };
export type VaultRelicSummary = {
    original: AcquisitionRoute;
    fingerprint: string;
    tableFingerprint: string;
    targetIds: string[];
    disposition: "published-stage-projection" | "absent-from-published-table";
};
const sourcePattern = /^data:bounty\/deimos\/level-\d+-\d+-(?:arcana-)?isolation-vault$/;
const keyForName = (name: string) => relicKeyFromRewardName(name.replace(/ Intact$/i, " Relic"));
const rowKey = (source: string, rotation: string) => JSON.stringify([source, rotation]);

// Verify whole published tables before using their contents to supersede a
// category-only location projection. Published percentages are rounded.
function publishedTables(rows: readonly OfficialRow[]) {
    const tables = new Map<string, OfficialRow[]>();
    for (const row of rows) {
        if (!sourcePattern.test(row.sourceId)) continue;
        if (row.section !== "Cambion Drift Bounty Rewards" || !row.rotation || !row.stage
            || !Number.isFinite(row.chance) || row.chance < 0 || row.chance > 1)
            throw new Error("Invalid Isolation Vault published row.");
        const key = rowKey(row.sourceId, row.rotation);
        tables.set(key, [...tables.get(key) ?? [], row]);
    }
    for (const [key, table] of tables) {
        const stages = new Map<string, number>();
        for (const row of table) stages.set(row.stage!, (stages.get(row.stage!) ?? 0) + row.chance);
        if ([...stages.values()].some(sum => Math.abs(sum - 1) > .001))
            throw new Error("Incomplete Isolation Vault reward table: " + key);
    }
    return tables;
}
function targetsFor(original: AcquisitionRoute, table: readonly OfficialRow[], routes: readonly AcquisitionRoute[]) {
    const key = keyForName(original.context.variant ?? "");
    const slots = table.filter(row => key && relicKeyFromRewardName(row.label) === key);
    const targets = slots.map(row => {
        const matches = routes.filter(route => route.rewardItemId === original.rewardItemId
            && route.sourceId === original.sourceId && route.context.rotation === original.context.rotation
            && route.context.stageLabel === row.stage && route.rewardAlias.value === row.label
            && route.chance.kind === "known" && Math.abs(route.chance.value - row.chance) < 1e-8
            && route.evidence.some(e => e.source === "official"));
        if (matches.length !== 1) throw new Error("Missing or ambiguous published relic stage: " + row.label);
        return matches[0]!.id;
    });
    return [...new Set(targets)].sort();
}

/** Archive unverified category locations when the complete official bounty
 * table already supplies the exact relic stages or lists other relics. */
export function reconcileIsolationVaultRelicSummaries(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    definitions: readonly Definition[], protectedItems: ReadonlySet<string>) {
    const tables = publishedTables(rows);
    const byPath = new Map(definitions.map(d => [d.uniqueName, d.name]));
    if (byPath.size !== definitions.length) throw new Error("Duplicate relic definition.");
    const entries: VaultRelicSummary[] = [];
    const kept = routes.filter(route => {
        const c = route.context;
        if (protectedItems.has(route.rewardItemId) || !sourcePattern.test(route.sourceId) || route.sourceKind !== "mission"
            || !route.id.startsWith("local-route:") || !route.rewardItemId.startsWith("items:")
            || c.baseRelicId !== route.rewardItemId || c.refinement !== "intact" || !c.rotation || c.stageLabel
            || c.tableId !== "relic-location/" + route.rewardItemId.slice(6)
            || byPath.get(route.rewardItemId.slice(6)) !== c.variant || !keyForName(c.variant ?? "")
            || route.chance.kind !== "unknown" || route.availability !== "unknown" || route.inputs.length
            || route.costs.length || route.prerequisites.length || route.evidence.some(e => e.source !== "alecaframe")) return true;
        const table = tables.get(rowKey(route.sourceId, c.rotation));
        if (!table?.length) return true;
        const targetIds = targetsFor(route, table, routes);
        entries.push({ original: route, fingerprint: researchFingerprint(route), tableFingerprint: researchFingerprint(table), targetIds,
            disposition: targetIds.length ? "published-stage-projection" : "absent-from-published-table" });
        return false;
    });
    return { routes: kept, entries: entries.sort((a, b) => a.original.id.localeCompare(b.original.id, "en")) };
}

export function auditIsolationVaultRelicSummaries(entries: readonly VaultRelicSummary[], routes: readonly AcquisitionRoute[],
    rows: readonly OfficialRow[], definitions: readonly Definition[]) {
    const tables = publishedTables(rows), ids = new Set(routes.map(r => r.id)), seen = new Set<string>();
    const names = new Map(definitions.map(d => [d.uniqueName, d.name]));
    for (const entry of entries) {
        const r = entry.original, c = r.context, table = tables.get(rowKey(r.sourceId, c.rotation ?? ""));
        if (seen.has(r.id) || ids.has(r.id) || !table || !c.variant || names.get(r.rewardItemId.slice(6)) !== c.variant
            || entry.fingerprint !== researchFingerprint(r) || entry.tableFingerprint !== researchFingerprint(table)
            || JSON.stringify(entry.targetIds) !== JSON.stringify(targetsFor(r, table, routes))
            || entry.disposition !== (entry.targetIds.length ? "published-stage-projection" : "absent-from-published-table"))
            throw new Error("Invalid Isolation Vault relic crosswalk: " + r.id);
        seen.add(r.id);
    }
    if (reconcileIsolationVaultRelicSummaries(routes, rows, definitions, new Set()).entries.length)
        throw new Error("Unreconciled Isolation Vault relic summaries.");
}
