import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const CIPHER_BATCH_PATH = "/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint";
export const CIPHER_BATCH_ID = "items:" + CIPHER_BATCH_PATH;

/** The 100x blueprint is replicated from the Tenno Lab after clan research.
 * The recipe export establishes output; the Wiki documents replication cost. */
export function buildCipherResearchRoute(bytes: Buffer, catalog: Readonly<Record<string, { displayName?: string }>>): AcquisitionRoute {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, {
        resultType?: string; num?: number; consumeOnUse?: boolean; excludeFromMarket?: boolean }>;
    const recipe = recipes[CIPHER_BATCH_PATH];
    if (!recipe || recipe.resultType !== "/Lotus/Types/Restoratives/Cipher" || recipe.num !== 100
        || recipe.consumeOnUse !== false || recipe.excludeFromMarket !== true
        || catalog[CIPHER_BATCH_ID]?.displayName !== "100x Cipher Blueprint")
        throw new Error("Review 100x Cipher blueprint identity and recipe.");
    const official = { source: "official" as const, dataset: "Warframe Update 27.2",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/27-2-0",
        authorityLabel: "Update notes",
        field: "100x Cipher Blueprint available in the Clan Dojo Tenno Lab", confidence: "verified" as const };
    const exported = { source: "public-export" as const, dataset: "Warframe Public Export: Cipher recipe",
        recordPath: CIPHER_BATCH_PATH, recordKey: createHash("sha256").update(bytes).digest("hex"),
        sourceUrl: "https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/770729f942d238a431d9e75df816730dfaf30c1c/ExportRecipes.json",
        authorityLabel: "Public Export",
        field: "Result, quantity and reusable blueprint", confidence: "verified" as const };
    const price = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Cipher",
        sourceUrl: "https://wiki.warframe.com/w/Cipher?oldid=2772339",
        sourceRevision: "oldid=2772339",
        retrievedAt: "2026-12-22T23:42:59.591Z",
        locator: "Cipher#Acquisition (+100x Cipher)",
        authorityLabel: "Warframe Wiki",
        field: "100x blueprint replication costs 15,000 Credits after research", confidence: "verified" as const };
    const corroboration = { source: "maintainer" as const, dataset: "Warframe Fandom Wiki: Cipher",
        sourceUrl: "https://warframe.fandom.com/wiki/Cipher?oldid=2640797",
        sourceRevision: "oldid=2640797",
        retrievedAt: "2026-12-22T23:44:58.341Z",
        locator: "Cipher#Acquisition (+100x Cipher)",
        authorityLabel: "Fandom archive",
        field: "Independent Fandom archive corroboration of 15,000 Credits Tenno Lab replication price for 100x Cipher Blueprint",
        confidence: "verified" as const };
    return AcquisitionRouteSchema.parse({ id: "route:clan-research/cipher-100-blueprint", rewardItemId: CIPHER_BATCH_ID,
        rewardAlias: { value: "100x Cipher Blueprint", scope: "exact-source", sourceDataset: official.dataset,
            rationale: "The official Tenno Lab blueprint matches the exported 100-Cipher recipe.", evidence: official },
        sourceId: "data:clan/tenno-lab", sourceKind: "clan",
        context: { locationLabel: "Tenno Lab, Clan Dojo", variant: "Replicate after the clan completes research." },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 15000 }],
        prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }],
        availability: "available", evidence: [official, price, corroboration, exported] });
}
