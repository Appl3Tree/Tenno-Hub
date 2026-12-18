// Run locally with a private profile path. Only aggregate counts are printed.
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { parseProfileImportText, missionTagToNodeId } from "../src/utils/profileImport";
import { getEquipmentMasteryThreshold } from "../src/domain/catalog/masteryEquipment";
import { SYNDICATE_VENDOR_CATALOG } from "../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { resolveOfferingIdentity } from "../src/domain/syndicates/offeringOwnership";
import { FULL_CATALOG, type CatalogId } from "../src/domain/catalog/loadFullCatalog";
import { resolveStatisticIdentity } from "../src/domain/account/statisticIdentities";
import { getCodexScanDisposition } from "../src/domain/account/codexRequirements";

if (!process.argv[2]) throw new Error("Provide a local profile JSON path.");
let raw = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (typeof raw === "string") raw = JSON.parse(raw);
const start = performance.now();
const parsed = parseProfileImportText(JSON.stringify(raw));
const elapsedMs = performance.now() - start;
const obs = parsed.accountObservations;
const affiliations = obs?.affiliations ?? [];
const missions = obs?.missions ?? [];
const challenges = obs?.challenges ?? [];
const xp = Object.keys(parsed.mastery.xpByItem);
const vendors = SYNDICATE_VENDOR_CATALOG.flatMap(s => (s.vendors?.length
    ? s.vendors : [{ id: "main", name: s.name, offerings: s.offerings ?? [] }])
    .map(v => ({ ...v, syndicateId: s.id })));
const offerings = vendors.flatMap(v => v.offerings.map(o => ({ ...o, vendorId: v.id, syndicateId: v.syndicateId })));
const count = (n: number, resolved: number) => ({ observed: n, resolved, unresolved: n - resolved });
const knownAffiliations = affiliations.filter(a => a.kind !== "unknown").length;
const equipment = obs?.statistics?.equipment ?? [];
const equipmentResolved = equipment.filter(row => ["items:", "mods:"].some(prefix =>
    !!FULL_CATALOG.recordsById[(prefix + row.type) as CatalogId])).length;
const scanDispositions = { "exact-path": 0, "verified-alias": 0, "provisional-name": 0, ambiguous: 0, unresolved: 0 };
for (const row of obs?.statistics?.scans ?? []) scanDispositions[getCodexScanDisposition(row.type)]++;
console.log(JSON.stringify({
    importMilliseconds: Math.round(elapsedMs),
    affiliations: { ...count(affiliations.length, knownAffiliations), seasonal: affiliations.filter(a => a.kind === "nightwave").length },
    missions: count(missions.length, missions.filter(m => !!missionTagToNodeId(m.tag)).length),
    challenges: count(challenges.length, challenges.filter(c => !!c.id).length),
    masteryThresholds: count(xp.length, xp.filter(p => getEquipmentMasteryThreshold(p) !== undefined).length),
    equipmentIdentities: count(equipment.length, equipmentResolved),
    codexEntityNames: count(obs?.statistics?.scans.length ?? 0,
        obs?.statistics?.scans.filter(row => !!resolveStatisticIdentity(row.type, "scans")).length ?? 0),
    codexScanRequirements: scanDispositions,
    enemyIdentities: count(obs?.statistics?.enemies.length ?? 0,
        obs?.statistics?.enemies.filter(row => !!resolveStatisticIdentity(row.type, "enemies")).length ?? 0),
    abilityIdentities: count(obs?.statistics?.abilities.length ?? 0,
        obs?.statistics?.abilities.filter(row => !!resolveStatisticIdentity(row.type, "abilities")).length ?? 0),
    statistics: Object.fromEntries(Object.entries(obs?.statistics ?? {}).filter(([k]) => k !== "totals")
        .map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])),
    vendorCatalog: {
        vendorsWithOfferings: vendors.filter(v => v.offerings.length).length,
        offerings: offerings.length,
        sourceLinkedTauOfferings: offerings.filter(o => !!o.sourceUrl).length,
        detailsUnverified: offerings.filter(o => o.detailsUnverified).length,
        inventoryResolvable: offerings.filter(o => !!resolveOfferingIdentity(o, o.vendorId, o.syndicateId)).length
    }
}, null, 2));
