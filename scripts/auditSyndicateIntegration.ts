import { readFileSync } from "node:fs";
import { SYNDICATE_VENDOR_CATALOG } from "../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { getOfferingOwnership, isConsumableOfferingName } from "../src/domain/syndicates/offeringOwnership";
import { getOfferingRankGate } from "../src/domain/syndicates/offeringRankGate";
import { getCodexScanDisposition } from "../src/domain/account/codexRequirements";

const inventory = { credits: 0, platinum: 0, counts: {} };
const ids = new Set<string>();
const counts = {
    offerings: 0, canonical: 0, automatic: 0, manual: 0, repeatable: 0, unresolved: 0,
    wallet: 0, excludedFromInventory: 0, rankKnown: 0, rankUnknown: 0
};
const bySyndicate: Array<{ syndicate: string; total: number; automatic: number; manual: number; repeatable: number; unknownRank: number }> = [];
for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
    const row = { syndicate: syndicate.name, total: 0, automatic: 0, manual: 0, repeatable: 0, unknownRank: 0 };
    const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", offerings: syndicate.offerings ?? [], rankRequired: undefined }];
    for (const vendor of vendors) for (const offering of vendor.offerings) {
        const ownership = getOfferingOwnership(offering, vendor.id, syndicate.id, inventory);
        const gate = getOfferingRankGate(offering, vendor.id, syndicate.id, vendor.rankRequired);
        counts.offerings++; row.total++;
        if (ownership.catalogId) { ids.add(ownership.catalogId); counts.canonical++; counts.automatic++; row.automatic++; }
        else if (ownership.wallet) counts.wallet++;
        else if (/^Trade-in:/i.test(offering.name) || /\b(bundle|cache|pack|armor set)\b|^\d+x\s|^Arcane Collection:|^Peely Pak$/i.test(offering.name)
            || isConsumableOfferingName(offering.name) || ["Conclave Loadout Slot", "Sanctum Simulacrum", "Entomologist Honoria"].includes(offering.name)) {
            counts.excludedFromInventory++;
        } else { counts.unresolved++; row.manual++; }
        if (ownership.repeatable) { counts.repeatable++; row.repeatable++; }
        if (gate.kind !== "unknown") counts.rankKnown++;
        else { counts.rankUnknown++; row.unknownRank++; }
    }
    bySyndicate.push(row);
}
console.log(JSON.stringify({ ...counts, uniqueCanonicalItems: ids.size, bySyndicate }, null, 2));
// Newly unresolved inventory offerings must be reviewed before release.
if (counts.unresolved > 0) process.exitCode = 1;

// Optional local-only account file. Never write its contents or identifying fields.
const accountPath = process.argv[2];
if (accountPath) {
    const raw = JSON.parse(readFileSync(accountPath, "utf8"));
    const dispositions = { "exact-path": 0, "verified-alias": 0, "provisional-name": 0, ambiguous: 0, unresolved: 0 };
    for (const scan of raw.Stats?.Scans ?? []) {
        if (typeof scan.type === "string") dispositions[getCodexScanDisposition(scan.type)]++;
    }
    console.log("Local account scan dispositions", JSON.stringify(dispositions));
}
