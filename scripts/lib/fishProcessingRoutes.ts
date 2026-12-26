import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const FISH_PATH = "/Lotus/Types/Items/Fish/";
const REGION = {
    Eidolon: { sourceId: "data:fishing/cetus/processing", place: "Cetus", vendor: "Hai-Luk", table: "Plains of Eidolon Fish Products", hub: PR.HUB_CETUS },
    Solaris: { sourceId: "data:fishing/fortuna/processing", place: "Fortuna", vendor: "The Business", table: "Orb Vallis Fish Products", hub: PR.HUB_FORTUNA },
    Deimos: { sourceId: "data:fishing/deimos/processing", place: "Necralisk", vendor: "Daughter", table: "Cambion Drift Fish Products", hub: PR.HUB_NECRALISK },
} as const;
const SIZE_GRADES = ["Small", "Medium", "Large"] as const;
const ORNATE_GRADES = ["Basic", "Adorned", "Magnificent"] as const;
const FISH_ROW = /^\/Lotus\/Types\/Items\/Fish\/(Eidolon|Solaris|Deimos)\/([^/]+)$/;

type Region = keyof typeof REGION;
interface ResourceRecord {
    name?: string;
    dissectionParts?: readonly { ItemType: string; ItemCount: number }[];
}
export interface FishDissectionSlot {
    region: Region;
    fishPath: string;
    rewardPath: string;
    species: string;
    product: string;
    grade: (typeof SIZE_GRADES | typeof ORNATE_GRADES)[number];
    sizeCode: string;
    quantity: number;
    slotIndex: number;
}

/** Project exact dissection slots from the client data, not standing turn-ins or Trophy recipes. */
export function projectFishDissectionSlots(
    resources: Readonly<Record<string, ResourceRecord>>,
    dictionary: Readonly<Record<string, string>>,
): FishDissectionSlot[] {
    const slots: FishDissectionSlot[] = [];
    for (const fishPath of Object.keys(resources).sort()) {
        const fish = resources[fishPath]!;
        if (!fish.dissectionParts?.length) continue;
        const row = FISH_ROW.exec(fishPath);
        if (!row) continue;
        const region = row[1] as Region;
        const leaf = row[2]!;
        const variant = (region === "Solaris" ? /^([A-Za-z]+?)(Medium|Large)?Item$/ : /^([A-Za-z]+?)Item(Medium|Large)?$/).exec(leaf);
        const species = fish.name && dictionary[fish.name];
        if (!variant || !species) throw new Error(`Unmapped fish size or label: ${fishPath}`);
        const size = variant[2] === "Medium" ? 1 : variant[2] === "Large" ? 2 : 0;
        const ornate = region === "Solaris" || (region === "Deimos" && /^(?:Hybrid|Orokin)/.test(leaf));
        const grade = (ornate ? ORNATE_GRADES : SIZE_GRADES)[size];
        const sizeCode = (ornate ? "BAM" : "SML").charAt(size);
        const prefix = `${FISH_PATH}${region}/FishParts/`;
        const seen = new Set<string>();
        for (const [slotIndex, { ItemType: rewardPath, ItemCount: quantity }] of fish.dissectionParts.entries()) {
            const label = resources[rewardPath]?.name;
            const product = label && dictionary[label];
            if (!rewardPath.startsWith(prefix) || !product || !Number.isSafeInteger(quantity) || quantity <= 0 || seen.has(rewardPath)) {
                throw new Error(`Invalid fish product at ${fishPath}.dissectionParts[${slotIndex}]: ${rewardPath}`);
            }
            seen.add(rewardPath);
            slots.push({ region, fishPath, rewardPath, species, product, grade, sizeCode, quantity, slotIndex });
        }
    }
    return slots;
}

const FISHING_URL = "https://wiki.warframe.com/w/Fishing?oldid=2822651";
const FISHING_RETRIEVED = "2026-12-22T23:43:04.759Z";
const SUMMARY_CONFLICTS = ["Warframe Wiki: Fishing (Products)", "Fandom archive: Fishing (Products)"];
const MEAT_CONFLICTS = [...SUMMARY_CONFLICTS, "Warframe Wiki: Fish Meat (Acquisition)", "Fandom archive: Fish Meat (Acquisition)"];
const SCALES_CONFLICTS = ["Warframe Wiki: Fish Scales (Acquisition)", "Fandom archive: Fish Scales (Acquisition)"];

// Conflicting summary pins: Fishing 2822651 / 2660887, Fish Meat 2815521 / 2656826,
// Fish Scales 2815694 / 2656843 (Warframe Wiki / Fandom respectively).
const WIKI_DISAGREEMENTS = new Map<string, {
    revision: number; retrievedAt: string; competing: number; sources: string[];
}>([
    ["Eidolon/BothCommonFishAItemMedium|EidolonFishMeatItem", {
        revision: 2703409, retrievedAt: "2026-12-22T23:43:07.663Z", competing: 3, sources: MEAT_CONFLICTS,
    }],
    ["Eidolon/DayCommonFishBItemLarge|EidolonFishMeatItem", {
        revision: 2703419, retrievedAt: "2026-12-22T23:43:44.461Z", competing: 3, sources: MEAT_CONFLICTS,
    }],
    ["Eidolon/DayCommonFishAItemMedium|EidolonFishScalesItem", {
        revision: 2703407, retrievedAt: "2026-12-22T23:43:49.034Z", competing: 3, sources: SCALES_CONFLICTS,
    }],
    ["Solaris/OrokinBothRareFishAItem|GenericFishScrapItem", {
        revision: 2794685, retrievedAt: "2026-12-22T23:43:07.057Z", competing: 3, sources: SUMMARY_CONFLICTS,
    }],
    ["Solaris/OrokinBothRareFishAMediumItem|GenericFishScrapItem", {
        revision: 2794685, retrievedAt: "2026-12-22T23:43:07.057Z", competing: 4, sources: SUMMARY_CONFLICTS,
    }],
    ["Solaris/SolarisCoolUncommonFishAMediumItem|GenericFishScrapItem", {
        revision: 2703430, retrievedAt: "2026-12-22T23:44:07.884Z", competing: 4, sources: SUMMARY_CONFLICTS,
    }],
    ["Solaris/SolarisCoolUncommonFishALargeItem|GenericFishScrapItem", {
        revision: 2703430, retrievedAt: "2026-12-22T23:44:07.884Z", competing: 5, sources: SUMMARY_CONFLICTS,
    }],
]);

const SERVOFISH_SCOPE: SourceEvidence = {
    source: "official", dataset: "Fortuna: Update 24.0", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/24-0-0",
    sourceRevision: "Update 24.0", locator: "Vox Solaris Quest; EMP Spearfishing (undamaged Servofish)",
    field: "Vox Solaris unlocks The Business. Ostron spears damage Servofish.",
    authorityLabel: "Digital Extremes", confidence: "verified",
};

// All 366 slots in the retained client snapshot (8ca032d0c3379476c8623d7361ad057a569d0ecc)
// match the pinned Warframe Wiki species tables. The public DE manifest confirms the paths,
// not the dissection counts. Pin the scoped facts, not unrelated records in the export.
const REVIEWED_SLOT_SHA256 = "8d5c724968d0f2a6a3afa86feafde963b0da10653913fdf835200437256f2cca";
const EXPORT_DIR = new URL("../../external/warframe-public-export-plus/raw/", import.meta.url);

export function buildFishProcessingRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const slots = projectFishDissectionSlots(
        JSON.parse(readFileSync(new URL("ExportResources.json", EXPORT_DIR), "utf8")),
        JSON.parse(readFileSync(new URL("dict.en.json", EXPORT_DIR), "utf8")),
    );
    if (createHash("sha256").update(JSON.stringify(slots)).digest("hex") !== REVIEWED_SLOT_SHA256) {
        throw new Error("Fish dissection slots changed; check the cited size tables before publishing new yields.");
    }
    const routes: AcquisitionRoute[] = [];
    for (const slot of slots) {
        const { region, fishPath, rewardPath, species, product, grade, sizeCode, quantity } = slot;
        const fishId = `items:${fishPath}`;
        const rewardItemId = `items:${rewardPath}`;
        if (!Object.hasOwn(catalog, fishId) || !Object.hasOwn(catalog, rewardItemId)) continue;
        const { sourceId, place, vendor, table, hub } = REGION[region];
        const servofish = region === "Solaris";
        const variant = servofish ? `${grade} · undamaged` : grade;
        const disagreement = WIKI_DISAGREEMENTS.get(`${fishPath.slice(FISH_PATH.length)}|${rewardPath.split("/").at(-1)}`);
        const title = disagreement ? species : "Fishing";
        const yieldEvidence: SourceEvidence = {
            source: "warframe-wiki", dataset: `Warframe Wiki: ${title}`,
            sourceUrl: disagreement ? `https://wiki.warframe.com/w/${species.replaceAll(" ", "_")}?oldid=${disagreement.revision}` : `${FISHING_URL}#Products`,
            sourceRevision: `revid:${disagreement?.revision ?? 2822651}`,
            retrievedAt: disagreement?.retrievedAt ?? FISHING_RETRIEVED,
            recordKey: `${species} (${sizeCode}) — ${product}`,
            locator: disagreement ? `${species} · ${grade} yield · ${product}` : `Products · ${table} · ${species} (${sizeCode}) · ${product}`,
            field: `${quantity} ${product} per ${variant} ${species}`,
            authorityLabel: "Warframe Wiki", confidence: "verified",
        };
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:fish-processing/${createHash("sha256").update(`${fishPath}\0${rewardPath}`).digest("hex").slice(0, 24)}`,
            rewardItemId, sourceId, sourceKind: "other",
            rewardAlias: { value: product, scope: "exact-source", sourceDataset: yieldEvidence.dataset,
                rationale: "This is the named part in the dissection table for this exact fish size.", evidence: yieldEvidence },
            context: { stageLabel: `Process ${species} with ${vendor}`, locationLabel: place, variant },
            quantityMin: quantity, quantityMax: quantity,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: servofish
                ? [{ kind: "other", id: hub }, { kind: "quest", id: PR.VOX_SOLARIS }]
                : [{ kind: "other", id: hub }],
            availability: "available", repeatability: "repeatable",
            ...(disagreement && { disagreements: [{
                field: "quantity", acceptedValue: String(quantity), acceptedAuthority: `${species} size table (Warframe Wiki)`,
                competingValue: String(disagreement.competing), competingSources: disagreement.sources,
                rationale: `The ${grade} species table agrees with the fish's dissection data; the summaries list a different amount.`,
                reviewedDate: "2026-12-25",
            }] }),
            evidence: servofish ? [yieldEvidence, SERVOFISH_SCOPE] : [yieldEvidence],
        }));
    }
    return routes;
}
