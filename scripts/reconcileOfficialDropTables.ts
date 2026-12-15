import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { buildOfficialRouteAdditions, parseOfficialDropTables, reconcileOfficialDropTables, type OfficialRoutePatch } from "./lib/officialDropTables";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { FULL_CATALOG_BASE } from "../src/domain/catalog/loadFullCatalog";

// Download the public HTML separately from https://www.warframe.com/droptables.
// The raw page is deliberately not checked in. Regenerate against the unpatched route snapshot.
const htmlPath = process.argv[process.argv.indexOf("--official-html") + 1];
if (!process.argv.includes("--official-html") || !htmlPath) throw new Error("Pass --official-html <downloaded public HTML>.");
const html = await readFile(htmlPath, "utf8");
const dataset = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString()) as NormalizedAcquisitionRouteDataset;
// Recover the original mirror values when auditing an already reconciled snapshot.
const previous = JSON.parse(await readFile("scripts/data/officialDropReconciliation.v1.json", "utf8")) as { patches: OfficialRoutePatch[]; additions?: Array<{ id: string }> };
const previousAdditions = new Set((previous.additions ?? []).map((route) => route.id));
dataset.acquisitionRoutes = dataset.acquisitionRoutes.filter((route) => !previousAdditions.has(route.id));
const previousById = new Map(previous.patches.filter((p) => p.previousChance).map((p) => [p.id, p]));
dataset.acquisitionRoutes = dataset.acquisitionRoutes.map((route) => {
    const patch = previousById.get(route.id);
    if (!patch || !route.evidence.some((e) => e.source === "official" && e.dataset === "Digital Extremes published drop tables")) return route;
    return { ...route, ...patch.previousQuantity, chance: patch.previousChance, evidence: route.evidence.filter((e) => !(e.source === "official" && e.dataset === "Digital Extremes published drop tables")) };
});
const parsed = parseOfficialDropTables(html);
const aliases = new Map<string, Map<string, { id: string; evidence: import("../src/domain/items/normalizedFarmingData").SourceEvidence }>>();
for (const record of Object.values(FULL_CATALOG_BASE.recordsById)) {
    if (!record.isDisplayable || !["items", "mods"].includes(record.source) || record.path.startsWith("/Lotus/StoreItems/")) continue;
    const raw = record.raw as { rawWfcd?: { uniqueName?: string; name?: string }; rawLotus?: { path?: string; uniqueName?: string; name?: string } };
    const wfcd = raw?.rawWfcd;
    const lotus = raw?.rawLotus;
    const source = wfcd?.uniqueName === record.path && wfcd.name === record.displayName ? "wfcd"
        : (lotus?.path === record.path || lotus?.uniqueName === record.path) && lotus.name === record.displayName ? "overframe" : null;
    if (!source) continue;
    const key = record.displayName.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const mod = FULL_CATALOG_BASE.recordsById[`mods:${record.path}`];
    const canonicalId = mod?.isDisplayable && mod.displayName === record.displayName ? mod.id : record.id;
    const paths = aliases.get(key) ?? new Map();
    const existing = paths.get(record.path);
    if (!existing || record.source === "mods") paths.set(record.path, { id: canonicalId, evidence: {
        source, dataset: "Tenno-Hub canonical catalog", recordPath: record.path, field: "displayName", confidence: "verified",
    } });
    aliases.set(key, paths);
}
const additions = buildOfficialRouteAdditions(dataset.acquisitionRoutes, parsed.rows, (name) => {
    const candidates = aliases.get(name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase());
    return candidates?.size === 1 ? candidates.values().next().value ?? null : null;
});
const additionIds = new Set(additions.map((route) => route.id));
const reconciled = reconcileOfficialDropTables([...dataset.acquisitionRoutes, ...additions], parsed.rows);
const { report, gaps } = reconciled;
const patches = reconciled.patches.filter((patch) => !additionIds.has(patch.id));
const verified = reconciled.verified.filter(([id]) => !additionIds.has(id));
const sha256 = createHash("sha256").update(html).digest("hex");
await writeFile("scripts/data/officialDropReconciliation.v1.json", JSON.stringify({ schemaVersion: 1, source: "https://www.warframe.com/droptables", sha256, patches, verified, additions }) + "\n");
await writeFile("src/data/_generated/official-drop-reconciliation-audit.v1.auto.json", JSON.stringify({ schemaVersion: 1, source: "https://www.warframe.com/droptables", sha256, parsedBySection: parsed.sections, ...report, limitations: ["Only exact source, context and reward label matches are compared.", "Unmatched and ambiguous rows require review; absence does not establish unavailability.", "Reverse tables, unsupported source types and unknown contexts are excluded."] }, null, 2) + "\n");
await writeFile("scripts/data/officialDropGaps.v1.json", JSON.stringify({ schemaVersion: 1, source: "https://www.warframe.com/droptables", sha256, gaps }) + "\n");
console.log(JSON.stringify({ parsed: parsed.rows.length, patches: patches.length, additions: additions.length, ...report }, null, 2));
