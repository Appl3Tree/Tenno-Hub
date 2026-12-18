import { readFileSync } from "node:fs";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { VOID_SURPLUS_REWARDS } from "../../src/domain/items/voidSurplus";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "./officialDropTables";
import { BARO_FORMA_SOURCE } from "./reconcileFormaActivities";
import { researchFingerprint } from "./researchFingerprint";

export const VOID_TABLE = "data:additionalitembyavatar/void-surplus";
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 39: Void Surplus",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
    field: "Price, visit limit and reward table", confidence: "verified" };
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Void Surplus reward table", confidence: "verified" };
const specs = [
    ["10X Aya", "items:/Lotus/Types/Items/MiscItems/SchismKey", 10, .1],
    ["Orokin Catalyst Blueprint", "items:/Lotus/Types/Recipes/Components/OrokinCatalystBlueprint", 1, .08],
    ["Orokin Reactor Blueprint", "items:/Lotus/Types/Recipes/Components/OrokinReactorBlueprint", 1, .08],
    ["Exilus Warframe Adapter", "items:/Lotus/Types/Items/MiscItems/UtilityUnlocker", 1, .08],
    ["Exilus Weapon Adapter", "items:/Lotus/Types/Items/MiscItems/WeaponUtilityUnlocker", 1, .08],
    ["35000X Kuva", "items:/Lotus/Types/Items/MiscItems/Kuva", 35000, .02],
    ["1000X Ducats", "items:/Lotus/Types/Items/MiscItems/PrimeBucks", 1000, .02],
    ["10X Universal Medallions", "items:/Lotus/Types/Items/SyndicateDogTags/UniversalSyndicateDogTag", 10, .04],
    ["Legendary Core", "items:/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser", 1, .005],
] as const;
const boosterPackPath = "/Lotus/Types/BoosterPacks/BaroTreasureBox";
const boosterExport: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export Plus: ExportBoosterPacks.json",
    recordPath: boosterPackPath, field: "components.Item, Amount and Probability",
    sourceUrl: "https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/770729f942d238a431d9e75df816730dfaf30c1c/ExportBoosterPacks.json", confidence: "verified" };
export function validateVoidSurplusBoosterExport(raw: unknown) {
    const pack = (raw as Record<string, { components?: Array<{ Item: string; Amount: number; Probability: number }> }>)[boosterPackPath];
    for (const effect of TIMED_BOOSTER_EFFECTS) {
        const matching = pack?.components?.filter(component => component.Item === effect.path) ?? [];
        if (matching.length !== 1 || matching[0]?.Amount !== 86400 || matching[0]?.Probability !== .07)
            throw new Error("Void Surplus booster export changed: " + effect.path);
    }
}
let boosterExportChecked = false;
function checkBoosterExport() {
    if (!boosterExportChecked) {
        validateVoidSurplusBoosterExport(JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportBoosterPacks.json", "utf8")));
        boosterExportChecked = true;
    }
}
const signaId = "items:/Lotus/Upgrades/Skins/Crowns/KiTeerSignaCrown";
const signaIdRoute = "route:void-surplus/nobilis-signa";
const context = { vendorId: BARO_FORMA_SOURCE, locationLabel: "Baro Ki’Teer, Relay",
    availabilityWindow: "Once per Baro visit" };
const costs = [{ currencyId: "currency:credits", amount: 50000 }];
const prerequisites: AcquisitionRoute["prerequisites"] = [{ kind: "other", id: "hub_relay" }];

export function buildVoidSurplusReport(rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    checkBoosterExport();
    const table = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.sourceId === VOID_TABLE);
    const expected = VOID_SURPLUS_REWARDS.map(([label, , , chance]) => [label, chance] as const);
    if (table.length !== expected.length || expected.some(([label, chance]) => table.filter(({ row }) =>
        row.section === "Additional Item Drops by Source" && row.label === label && row.chance === chance && row.trigger === 1).length !== 1)
        || [...specs.map(([, id]) => id), signaId, ...TIMED_BOOSTER_EFFECTS.map(e => "items:" + e.path)].some(id => !catalog[id])
        || TIMED_BOOSTER_EFFECTS.some(e => {
            const item = catalog["items:" + e.path] as { isInventoryItem?: boolean; displayName?: string };
            return item.isInventoryItem !== false || item.displayName !== e.label;
        }))
        throw new Error("Void Surplus table or catalog changed. Review all rewards.");
    const additions = specs.slice(6).map(([label, id, quantity, chance], index) => AcquisitionRouteSchema.parse({
        id: "route:void-surplus/reward-" + index, rewardItemId: id,
        rewardAlias: { value: label, scope: "exact-source", sourceDataset: official.dataset,
            rationale: "The published reward corresponds to this exact catalog item.", evidence: patch },
        sourceId: BARO_FORMA_SOURCE, sourceKind: "vendor", context, quantityMin: quantity, quantityMax: quantity,
        chance: { kind: "known", value: chance, semantics: "table-slot" }, inputDisposition: "none", inputs: [],
        costsDisposition: "known", costs, prerequisitesDisposition: "known", prerequisites, availability: "available",
        evidence: [official, patch],
    }));
    for (const effect of TIMED_BOOSTER_EFFECTS) {
        const suffix = effect.path.slice(effect.path.lastIndexOf("/") + 1).toLowerCase();
        additions.push(AcquisitionRouteSchema.parse({
            id: "route:void-surplus/booster-" + suffix, rewardItemId: "items:" + effect.path,
            rewardAlias: { value: effect.label, scope: "exact-source", sourceDataset: official.dataset,
                rationale: "The booster pack grants this exact applied effect for 24 hours.", evidence: boosterExport },
            sourceId: BARO_FORMA_SOURCE, sourceKind: "vendor", context,
            quantityMin: 1, quantityMax: 1, rewardDurationSeconds: 86400,
            chance: { kind: "known", value: .07, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs,
            prerequisitesDisposition: "known", prerequisites, availability: "available",
            evidence: [official, patch, boosterExport],
        }));
    }
    additions.push(AcquisitionRouteSchema.parse({
        id: signaIdRoute, rewardItemId: signaId,
        rewardAlias: { value: "Ki’Teer Nobilis Signa", scope: "exact-source", sourceDataset: patch.dataset,
            rationale: "The official update identifies the additional one-time Signa reward.", evidence: patch },
        sourceId: BARO_FORMA_SOURCE, sourceKind: "vendor",
        context: { ...context, variant: "Additional reward alongside the table roll. One per account. Base chance increases by 4 percentage points per opened Void Surplus." },
        quantityMin: 1, quantityMax: 1, chance: { kind: "conditional", value: .05, semantics: "independent-roll",
            condition: "Base chance before increases of 4 percentage points per opened Void Surplus; obtainable once",
            trigger: { kind: "known", value: 1, semantics: "guaranteed" } },
        inputDisposition: "none", inputs: [], costsDisposition: "known", costs, prerequisitesDisposition: "known",
        prerequisites, availability: "available", evidence: [patch],
    }));
    return { additions, coveredRowIndexes: new Set(table.filter(({ row }) => (specs.slice(6).some(([label]) => label === row.label) || TIMED_BOOSTER_EFFECTS.some(e => e.label === row.label))).map(x => x.index)) };
}

export function reconcileVoidSurplus(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    const report = buildVoidSurplusReport(rows, catalog);
    const updates = new Map<string, AcquisitionRoute>();
    for (const [label, itemId, quantity, chance] of specs.slice(0, 6)) {
        const matches = routes.filter(r => r.sourceId === VOID_TABLE && r.rewardItemId === itemId);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.chance.kind === "unknown" || r.chance.value !== chance)
            throw new Error("Void Surplus route changed: " + label);
        updates.set(r.id, AcquisitionRouteSchema.parse({ ...r, sourceId: BARO_FORMA_SOURCE, sourceKind: "vendor", context,
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs, prerequisitesDisposition: "known",
            prerequisites, availability: "available", evidence: [...r.evidence, official, patch] }));
    }
    if (report.additions.some(a => routes.some(r => r.id === a.id || r.sourceId === BARO_FORMA_SOURCE && r.rewardItemId === a.rewardItemId)))
        throw new Error("Duplicate Void Surplus reward.");
    return routes.map(r => updates.get(r.id) ?? r).concat(report.additions);
}

export function buildVoidSurplusReviews(routes: readonly AcquisitionRoute[]) {
    const ids = new Set<string>([...specs.map(([, id]) => id), signaId, ...TIMED_BOOSTER_EFFECTS.map(e => "items:" + e.path)]);
    return routes.filter(r => r.sourceId === BARO_FORMA_SOURCE && ids.has(r.rewardItemId)
        && r.evidence.some(e => e.dataset === patch.dataset)).sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + BARO_FORMA_SOURCE + "|void-surplus", itemId: r.rewardItemId,
            sourceId: BARO_FORMA_SOURCE, routeIds: [r.id], fingerprint: researchFingerprint([r]),
            scope: "void-surplus-reward", status: "in progress", nextAction: "Verify remaining acquisition methods for this item.",
        }));
}

export function auditVoidSurplus(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    buildVoidSurplusReport(rows, catalog);
    for (const [, id, quantity, chance] of specs) {
        const matches = routes.filter(r => r.sourceId === BARO_FORMA_SOURCE && r.rewardItemId === id);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.quantityMin !== quantity || r.quantityMax !== quantity
            || r.chance.kind !== "known" || r.chance.value !== chance || r.costs[0]?.amount !== 50000
            || classifyRouteAvailability(r) !== "rotational") throw new Error("Invalid Void Surplus reward: " + id);
    }
    for (const effect of TIMED_BOOSTER_EFFECTS) {
        const matches = routes.filter(r => r.sourceId === BARO_FORMA_SOURCE && r.rewardItemId === "items:" + effect.path);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.quantityMin !== 1 || r.quantityMax !== 1 || r.rewardDurationSeconds !== 86400
            || r.chance.kind !== "known" || r.chance.value !== .07 || r.costs[0]?.amount !== 50000
            || !r.evidence.some(e => e.dataset === boosterExport.dataset)
            || classifyRouteAvailability(r) !== "rotational") throw new Error("Invalid Void Surplus booster: " + effect.path);
    }
    const signa = routes.filter(r => r.sourceId === BARO_FORMA_SOURCE && r.rewardItemId === signaId);
    if (signa.length !== 1 || signa[0]?.chance.kind !== "conditional" || signa[0].chance.value !== .05
        || !signa[0].context.variant?.includes("4 percentage points") || classifyRouteAvailability(signa[0]) !== "rotational"
        || buildVoidSurplusReviews(routes).length !== specs.length + TIMED_BOOSTER_EFFECTS.length + 1) throw new Error("Invalid Void Surplus Signa or reviews.");
}
