import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { hasWikiVendorListingEvidence, WIKI_VENDOR_DATASET, wikiVendorListingLocator, wikiVendorTableId } from "../../src/domain/items/wikiVendorOfferFacts";
import type { OfficialRow } from "./officialDropTables";

const prefix = "items:/Lotus/Types/";
export const VESSEL_CAPILLARIES = prefix + "Gameplay/EntratiLab/Resources/VesselCapillaries";
export const RESEARCH_DANTE = "data:vendor/sanctum/loid";
const armatus = "data:node/deimos/armatus";
const enemies = ["bonewidow", "voidrig"].map(name => "data:activity/armatus/demolisher-" + name);
const offerings = [
    ["dante", "WarframeRecipes/PagemasterBlueprint", "Dante Blueprint", "C", .0682, 270, 1],
    ["dante-chassis", "WarframeRecipes/PagemasterChassisBlueprint", "Dante Chassis Blueprint", "C", .0455, 90, 2],
    ["dante-neuroptics", "WarframeRecipes/PagemasterHelmetBlueprint", "Dante Neuroptics Blueprint", "C", .0455, 90, 3],
    ["dante-systems", "WarframeRecipes/PagemasterSystemsBlueprint", "Dante Systems Blueprint", "C", .0455, 90, 4],
    ["onos", "Weapons/EntratiWristGunBlueprint", "Onos Blueprint", "B", .05, 360, 5],
    ["ruvox", "Weapons/EntFistIncarnonBlueprint", "Ruvox Blueprint", "B", .05, 180, 6],
    ["ruvox-blade", "Weapons/WeaponParts/EntFistIncarnonBladeBlueprint", "Ruvox Blade Blueprint", "B", .05, 45, 7],
    ["ruvox-glove", "Weapons/WeaponParts/EntFistIncarnonGloveBlueprint", "Ruvox Glove Blueprint", "B", .05, 45, 8],
] as const;
const extra = [
    ["riven-transmuter", "Gameplay/Eidolon/Resources/SentientSecretItem", "Riven Transmuter", 180, 9, "Resource"],
    ["dantes-retreat", "Items/PhotoBooth/Entrati/PhotoboothTileDeadEndSecret", "Dante's Retreat Scene", 100, 10, "Captura"],
    ["abandoned-vessel", "Items/PhotoBooth/Entrati/PhotoboothTileIntFailureMITW", "The Abandoned Vessel Scene", 100, 11, "Captura"],
    ["sanctum-simulacrum", "Items/DangerRoom/DangerRoomTileEntrati", "Sanctum Simulacrum", 75, 12, "Key"],
] as const;
const storefront = "Research Dante";
const vendorRevision = 2834596;
const vendorModule: SourceEvidence = {source: "warframe-wiki", dataset: WIKI_VENDOR_DATASET,
    sourceUrl: `https://wiki.warframe.com/w/Module:Vendors/data?oldid=${vendorRevision}`, sourceRevision: `revid:${vendorRevision}`,
    recordKey: "a04874d2bd3414effaddfd37361baa84986f39d5c714331ed0f2473328747181", confidence: "verified"};
const simulacrumTrade: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Simulacrum",
    sourceUrl: "https://wiki.warframe.com/w/Simulacrum?oldid=2821896", sourceRevision: "revid:2821896",
    recordKey: "e1a8d9181a6723137e51de3bc9ae44950cf574cc61b8bd294ea5120eeb946c09",
    locator: "Simulacrum#Patch_History", confidence: "verified",
    field: "These new Simulacrum Rooms and the Sanctum Simulacrum Room are also tradeable and sellable! This is so that players can trade between one another without having to switch around their Syndicate Pledges/acquire from Loid for Vessel Capillaries. The Citadel room remains untradeable as it is the default, as well as the Ballroom as it is an event-specific reward."};
const wiki = (page: string, revision: number, field: string, dataset: string): SourceEvidence => ({
    source: "warframe-wiki", dataset, sourceUrl: "https://wiki.warframe.com/w/index.php?title=" + page + "&oldid=" + revision,
    field, confidence: "verified",
});
const vendorEvidence = () => wiki("Loid_(Original)", 2829422, "Vessel Capillaries offerings", "Warframe Wiki: Research Dante");
const resourceEvidence = () => wiki("Vessel_Capillaries", 2817242, "Demolisher resource quantities and restrictions", "Warframe Wiki: Vessel Capillaries");
const patch = (): SourceEvidence => ({ source: "official", dataset: "Warframe Update 35.5: Dante Unbound",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/35-5-0", field: "Armatus and Research Dante acquisition", confidence: "verified" });
const alias = (label: string, evidence: SourceEvidence) => ({ value: label, scope: "exact-source" as const,
    sourceDataset: evidence.dataset, rationale: "The source identifies this exact reward.", evidence });
const guaranteed = { kind: "known", value: 1, semantics: "guaranteed" } as const;
const questGates = [{ kind: "quest", id: PR.DEADLOCK_PROTOCOL }, { kind: "quest", id: PR.WHISPERS_WALL }] as const;

/** Reconcile the documented Armatus drops and the permanent Research Dante offerings. */
export function reconcileResearchDante(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], hash: string,
    catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[VESSEL_CAPILLARIES]) throw new Error("Missing Vessel Capillaries identity");
    const changes = new Map<string, AcquisitionRoute>();
    const added: AcquisitionRoute[] = [];
    const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
        sourceUrl: "https://www.warframe.com/droptables", recordKey: hash, field: "Armatus reward and rotation", confidence: "verified" };
    for (const [slug, path, label, rotation, chance] of offerings) {
        const item = prefix + "Recipes/" + path;
        if (!catalog[item]) throw new Error("Missing Research Dante identity " + item);
        const published = rows.filter(r => r.section === "Missions" && r.sourceId === armatus && r.label === label);
        if (published.length !== 1 || published[0]!.rotation !== rotation || published[0]!.chance !== chance
            || published[0]!.gameMode !== "Disruption" || published[0]!.isEvent !== false)
            throw new Error("Review Armatus official reward " + label);
        const existing = routes.filter(r => r.rewardItemId === item && r.sourceId === armatus);
        if (existing.length > 1 || (!existing.length && slug !== "ruvox-glove")) throw new Error("Unexpected Armatus routes " + label);
        const old = existing[0];
        if (old && (old.chance.kind !== "known" || old.chance.value !== chance)) throw new Error("Armatus chance changed " + label);
        const evidence = old ? [...old.evidence, official, patch()] : [official, patch()];
        const route = AcquisitionRouteSchema.parse({
            ...(old ?? { id: "route:research-dante/armatus/" + slug, rewardItemId: item, sourceId: armatus, sourceKind: "mission" }),
            rewardAlias: alias(label, official),
            context: { nodeId: armatus, rotation, gameMode: "Disruption", isEvent: false, locationLabel: "Armatus, Deimos" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [...questGates], availability: "available", evidence,
        });
        if (old) changes.set(old.id, route); else added.push(route);
    }
    for (const [slug, path, label, , , price, listingIndex] of offerings) {
        addVendor(slug, prefix + "Recipes/" + path, label, price, listingIndex, "Blueprint");
    }
    for (const [slug, path, label, price, listingIndex, type] of extra) addVendor(slug, prefix + path, label, price, listingIndex, type);
    function addVendor(slug: string, item: string, label: string, price: number, listingIndex: number, type: string) {
        if (!catalog[item]) throw new Error("Missing Research Dante offering " + item);
        const matches = routes.filter(r => r.rewardItemId === item && r.sourceId === RESEARCH_DANTE);
        if (matches.length > 1 || (matches.length && slug !== "riven-transmuter")
            || (slug === "riven-transmuter" && matches[0]?.id !== "route:892f69102ed19ae5f0d03496"))
            throw new Error("Unexpected Loid offering " + label);
        const old = matches[0];
        const listing: SourceEvidence = { ...vendorModule, locator: wikiVendorListingLocator(storefront, listingIndex),
            field: `${label} (${type}), quantity 1; ${price} Vessel Capillaries` };
        const route = AcquisitionRouteSchema.parse({
            ...(old ?? { id: "route:research-dante/vendor/" + slug, rewardItemId: item, sourceId: RESEARCH_DANTE, sourceKind: "vendor" }),
            rewardAlias: alias(label, listing), context: { tableId: wikiVendorTableId(storefront, listingIndex),
                vendorId: RESEARCH_DANTE, locationLabel: "Loid (Research Dante, Sanctum Anatomica)", variant: storefront },
            quantityMin: 1, quantityMax: 1, chance: guaranteed,
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: VESSEL_CAPILLARIES, amount: price }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_SANCTUM }],
            // This offer sells a tradeable room, not a direct, one-time access grant.
            availability: "available", evidence: [...(old?.evidence.filter(e => e.locator !== listing.locator) ?? []), listing,
                vendorEvidence(), patch(), ...(slug === "sanctum-simulacrum" ? [simulacrumTrade] : [])],
        });
        if (old) changes.set(old.id, route); else added.push(route);
    }
    for (const sourceId of enemies) {
        if (routes.some(r => r.rewardItemId === VESSEL_CAPILLARIES && r.sourceId === sourceId))
            throw new Error("Duplicate Demolisher resource route " + sourceId);
        for (const steel of [false, true]) {
            const evidence = resourceEvidence();
            added.push(AcquisitionRouteSchema.parse({
                id: "route:research-dante/capillaries/" + sourceId.split("-").at(-1) + "/" + (steel ? "steel-path" : "normal"),
                rewardItemId: VESSEL_CAPILLARIES, sourceId, sourceKind: "enemy",
                rewardAlias: alias("Vessel Capillaries", evidence),
                context: { enemyId: sourceId, nodeId: armatus, locationLabel: "Armatus, Deimos",
                    gameMode: "Disruption", difficulty: steel ? "Steel Path" : "Normal",
                    stageLabel: "Destroy the Demolisher before it reaches the Conduit" },
                quantityMin: steel ? 5 : 2, quantityMax: steel ? 7 : 4, chance: guaranteed,
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [...questGates, ...(steel ? [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] : [])],
                availability: "available", evidence: [evidence, patch()],
            }));
        }
    }
    const result = routes.map(r => changes.get(r.id) ?? r).concat(added);
    if (new Set(result.map(r => r.id)).size !== result.length) throw new Error("Duplicate Research Dante route ID");
    return result;
}

/** Validate the published snapshot independently of the generation pass. */
export function auditResearchDante(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], hash: string): void {
    const assert = (condition: unknown, message: string) => { if (!condition) throw new Error("Research Dante audit: " + message); };
    const find = (item: string, source: string) => routes.filter(r => r.rewardItemId === item && r.sourceId === source
        && (source !== RESEARCH_DANTE || r.context.variant === "Research Dante"));
    for (const [, path, label, rotation, chance, price, listingIndex] of offerings) {
        const item = prefix + "Recipes/" + path;
        const matches = find(item, armatus);
        const official = rows.filter(r => r.section === "Missions" && r.sourceId === armatus && r.label === label);
        const r = matches[0];
        assert(matches.length === 1 && r && official.length === 1 && official[0]!.rotation === rotation
            && official[0]!.chance === chance && r.context.rotation === rotation && r.context.gameMode === "Disruption"
            && r.quantityMin === 1 && r.quantityMax === 1 && r.chance.kind === "known" && r.chance.value === chance
            && r.chance.semantics === "table-slot" && r.availability === "available"
            && r.prerequisitesDisposition === "known" && questGates.every(g => r.prerequisites.some(p => p.kind === g.kind && p.id === g.id))
            && r.evidence.some(e => e.field === "Armatus reward and rotation" && e.recordKey === hash), "mission " + label);
        checkVendor(item, label, price, listingIndex);
    }
    for (const [, path, label, price, listingIndex] of extra) checkVendor(prefix + path, label, price, listingIndex);
    function checkVendor(item: string, label: string, price: number, listingIndex: number) {
        const matches = find(item, RESEARCH_DANTE);
        const r = matches[0];
        assert(matches.length === 1 && r && r.sourceKind === "vendor" && r.quantityMin === 1 && r.quantityMax === 1
            && r.chance.kind === "known" && r.chance.semantics === "guaranteed" && r.chance.value === 1
            && r.costsDisposition === "known" && r.costs.length === 1 && r.costs[0]?.currencyId === VESSEL_CAPILLARIES
            && r.costs[0]?.amount === price && r.prerequisites.some(p => p.id === PR.HUB_SANCTUM)
            && r.context.tableId === wikiVendorTableId(storefront, listingIndex)
            && hasWikiVendorListingEvidence(r.evidence, storefront, listingIndex, vendorRevision)
            && (label !== "Sanctum Simulacrum" || !r.context.availabilityWindow)
            && r.evidence.some(e => e.dataset === "Warframe Wiki: Research Dante" && e.sourceUrl?.includes("oldid=2829422")),
        "vendor " + label);
    }
    for (const source of enemies) {
        const matches = find(VESSEL_CAPILLARIES, source);
        assert(matches.length === 2, "Demolisher count " + source);
        for (const steel of [false, true]) {
            const r = matches.find(x => x.context.difficulty === (steel ? "Steel Path" : "Normal"));
            assert(r && r.sourceKind === "enemy" && r.context.enemyId === source && r.context.nodeId === armatus
                && r.quantityMin === (steel ? 5 : 2) && r.quantityMax === (steel ? 7 : 4)
                && r.chance.kind === "known" && r.chance.value === 1 && r.chance.semantics === "guaranteed"
                && r.prerequisites.some(p => p.kind === "steel-path") === steel
                && r.evidence.some(e => e.dataset === "Warframe Wiki: Vessel Capillaries" && e.sourceUrl?.includes("oldid=2817242")),
            "Demolisher difficulty " + source);
        }
    }
}
