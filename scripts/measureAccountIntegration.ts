import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { parseProfileImportText } from "../src/utils/profileImport";
import { decryptAlecaFrameDat, parseAlecaFrameInventory } from "../src/utils/alecaFrameImport";
import { exactAlecaFrameCatalogMatch } from "../src/utils/alecaFrameCatalogMatch";
import { parseAlecaFrameRiven } from "../src/domain/rivenFingerprint";
import { buildAlecaFrameReview, reconcileAlecaFrameInventory } from "../src/utils/alecaFrameReconcile";
import { makeDefaultState, ProgressPackSchemaV2 } from "../src/store/progressPack";
import { SYNDICATE_VENDOR_CATALOG } from "../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { getOfferingOwnership } from "../src/domain/syndicates/offeringOwnership";

const [profilePath, inventoryPath] = process.argv.slice(2);
if (!profilePath || !inventoryPath) throw new Error("Provide local profile and AlecaFrame file paths.");
const timings: Record<string, number> = {};
function measure<T>(label: string, operation: () => T): T {
    const start = performance.now();
    const result = operation();
    timings[label] = Math.round((performance.now() - start) * 100) / 100;
    return result;
}
async function measureAsync<T>(label: string, operation: () => Promise<T>): Promise<T> {
    const start = performance.now();
    const result = await operation();
    timings[label] = Math.round((performance.now() - start) * 100) / 100;
    return result;
}
const profileText = readFileSync(profilePath, "utf8");
const profile = measure("profileParseMs", () => parseProfileImportText(profileText));
const bytes = readFileSync(inventoryPath);
const buffer = Uint8Array.from(bytes).buffer;
const decrypted = await measureAsync("alecaframeDecryptMs", () => decryptAlecaFrameDat(buffer));
const snapshot = await measureAsync("alecaframeParseMs", () => parseAlecaFrameInventory(decrypted,
    exactAlecaFrameCatalogMatch, async (entry, path, id, index) => {
        const result = await parseAlecaFrameRiven(entry, path, id, index);
        return { record: result.record, warnings: result.warnings };
    }));
const state = makeDefaultState();
measure("inventoryReviewMs", () => buildAlecaFrameReview(snapshot, state.inventory));
state.inventory = measure("inventoryReconcileMs", () => reconcileAlecaFrameInventory(state.inventory, snapshot, "merge"));
state.accountObservations = profile.accountObservations;
state.player.masteryRank = profile.masteryRank;
state.syndicates = profile.syndicates;
state.mastery = { ...state.mastery, ...profile.mastery };
const vendorOwnership = { owned: 0, missing: 0, unknown: 0, repeatable: 0 };
measure("allVendorOwnershipMs", () => {
    for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
        const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", offerings: syndicate.offerings ?? [] }];
        for (const vendor of vendors) for (const offering of vendor.offerings) {
            const ownership = getOfferingOwnership(offering, vendor.id, syndicate.id, state.inventory);
            if (ownership.repeatable) vendorOwnership.repeatable++;
            else vendorOwnership[ownership.status]++;
        }
    }
});
const serialized = measure("serializePackMs", () => JSON.stringify(state));
measure("validatePackMs", () => ProgressPackSchemaV2.parse(JSON.parse(serialized)));
// Match the application's exportProgressPackJson formatting.
const exported = measure("exportProgressPackMs", () => JSON.stringify(state, null, 2));
console.log(JSON.stringify({ timings, vendorOwnership, representativeStateBytes: Buffer.byteLength(serialized),
    progressPackBytes: Buffer.byteLength(exported),
    inputProfileBytes: Buffer.byteLength(profileText), inventoryFileBytes: bytes.byteLength,
    note: "In-process timings after module initialization. State includes imported observations and inventory. No UI render timing." }, null, 2));
