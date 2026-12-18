import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { STAR_CHART_NODES } from "../src/domain/catalog/starChart/nodes";
import { currencySourceForStarChartNode, type CurrencyReward } from "../src/domain/items/currencyRewardData";
import type { OfficialRow } from "./lib/officialDropTables";
import { parseOfficialCurrencyLabel } from "./lib/officialCurrencyRewards";

const readGz = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const official = readGz("scripts/data/official-drop-rows.v1.json.gz") as { sha256: string; rows: OfficialRow[] };
const grouped = new Map<string, { row: OfficialRow; chances: number[] }>();
const key = (source: string, rotation: string | undefined, event: boolean, label: string) =>
    JSON.stringify([source, rotation ?? null, event, label]);
for (const row of official.rows) {
    if (row.section !== "Missions" || row.gameMode !== "Caches" || !parseOfficialCurrencyLabel(row.label)) continue;
    const k = key(row.sourceId, row.rotation, row.isEvent ?? false, row.label);
    const group = grouped.get(k) ?? { row, chances: [] };
    group.chances.push(row.chance); grouped.set(k, group);
}
const actual = new Map<string, CurrencyReward>();
const dir = "public/data/currency-rewards/v1";
for (const file of readdirSync(dir).filter(f => f.endsWith(".json.gz"))) {
    const bucket = readGz(dir + "/" + file) as Record<string, CurrencyReward[]>;
    for (const reward of Object.values(bucket).flat()) {
        if (reward.context.gameMode !== "Caches") continue;
        const k = key(reward.sourceId, reward.context.rotation, reward.context.isEvent ?? false, reward.sourceLabel);
        if (actual.has(k)) throw new Error("Duplicate cache currency payout: " + k);
        actual.set(k, reward);
    }
}
if (actual.size !== grouped.size) throw new Error("Cache currency payout coverage changed.");
for (const [k, { row, chances }] of grouped) {
    const reward = actual.get(k);
    const parsed = parseOfficialCurrencyLabel(row.label)!;
    if (!reward || reward.currencyId !== parsed.currencyId || reward.unitsPerBundle !== parsed.unitsPerBundle
        || reward.bundleCount !== parsed.bundleCount || reward.chance.kind !== "known"
        || Math.abs(reward.chance.value - chances.reduce((a,b) => a+b, 0)) > 1e-9
        || (chances.length > 1 && JSON.stringify(reward.publishedSlotChances) !== JSON.stringify(chances)))
        throw new Error("Stale cache currency payout: " + k);
}
const chartSources = new Set(STAR_CHART_NODES.filter(n => n.id.endsWith("-(caches)"))
    .map(n => currencySourceForStarChartNode(n.id)).filter((id): id is string => !!id));
const sources = [...new Set([...grouped.values()].map(g => g.row.sourceId))].sort();
const rows = [...grouped.values()].reduce((sum, g) => sum + g.chances.length, 0);
const report = { schemaVersion: 1, officialSha256: official.sha256, publishedRows: rows, payoutGroups: grouped.size,
    combinedGroups: [...grouped.values()].filter(g => g.chances.length > 1).length,
    redundantPayoutProjectionsRemoved: rows - grouped.size, sourceCount: sources.length,
    chartMappedSources: sources.filter(id => chartSources.has(id)).length,
    chartUnconfirmedSources: sources.filter(id => !chartSources.has(id)),
    eventSources: sources.filter(id => [...grouped.values()].some(g => g.row.sourceId === id && g.row.isEvent)),
    evidence: ["https://www.warframe.com/droptables", "https://wiki.warframe.com/w/Resource_Cache?oldid=2787973", "https://wiki.warframe.com/w/Empyrean?oldid=2801308"],
    scope: "Currency payouts are tracked separately from Lotus catalog identities. Event access remains unconfirmed." };
const output = "scripts/data/acquisition-overhaul/cache-currency-audit.v1.json";
const serialized = JSON.stringify(report, null, 2) + "\n";
if (process.argv.includes("--write")) writeFileSync(output, serialized);
else if (readFileSync(output, "utf8") !== serialized) throw new Error("Cache currency audit is stale.");
console.log(JSON.stringify({ publishedRows: rows, payoutGroups: grouped.size, chartMappedSources: report.chartMappedSources,
    chartUnconfirmedSources: report.chartUnconfirmedSources.length }));
