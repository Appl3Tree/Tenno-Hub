import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
    CINTA_ENIGMA_SOURCE, CINTA_ENIGMA_STAGE, readAridFearBlueprintOffer, readCintaEnigmaPayouts, readCompanionPayouts,
    readFlareTourPosterOffer, readGrustragBoltPayout, readHemocyteCystolithPayout, readKroniaPrexPickups, readNihilKeyOffer, readRetiredPlayerPayouts,
} from "../buildIndependentSourcesToItemsInventory";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { loadOnlineAcquisitionCorpus, type WikiLuaModuleObservation, type WikiPageObservation } from "./onlineAcquisitionCorpus";
import { readNightwaveBlueprintOffers, type PassBPrimarySourceRef } from "./passBRouteOpportunityBridge";
import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const WIKI = "https://wiki.warframe.com/w/";
const FOUNDERS_SOURCE = "data:unobtainable/founders";
const GLYPH_PRISM = /^items:\/Lotus\/Types\/Restoratives\/Consumable\/GlyphConsumable(?:NoCharges)?$/;
const SPECTER_REGIMENT = "items:/Lotus/Types/Game/SpectreArmies/";
const TETHRA_BUILT_KEY = "items:/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval";
const CETUS_BAIT_SOURCE = "data:vendor/cetus/hai-luk";
const CETUS_BAIT_RETIREMENT: SourceEvidence = {
    source: "official",
    dataset: "Digital Extremes: Plains of Eidolon Remaster (Update 24.6.0)",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/24-6-0",
    locator: "POE / CETUS ECONOMY REMASTER LITE",
    field: "Replaced Bait Blueprints with Baits in Fisher Hai-Luk's Offerings.",
    confidence: "verified",
};
const CORPUS_DIRECTORY = fileURLToPath(new URL("../../.cache/online-acquisition-corpus/", import.meta.url));
const CONSERVATION_REGIONS = {
    "Plains of Eidolon": ["cetus", "hub_cetus"],
    "Orb Vallis": ["fortuna", "hub_fortuna"],
    "Cambion Drift": ["deimos", "hub_necralisk"],
} as const;

function wiki(page: string, field: string): SourceEvidence {
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${page.replace(/_/g, " ")}`,
        sourceUrl: `${WIKI}${page}`,
        field,
        confidence: "verified",
    };
}

function questStageGrantEvidence(recordPath: string, stageIndex: number): SourceEvidence {
    return {
        source: "public-export",
        dataset: "Warframe Public Export Plus: ExportKeys.json",
        sourceRevision: "8ca032d0c3379476c8623d7361ad057a569d0ecc",
        recordPath,
        locator: `ExportKeys.json#${recordPath}.chainStages[${stageIndex}].itemsToGiveWhenTriggered`,
        field: `chainStages[${stageIndex}].itemsToGiveWhenTriggered`,
        confidence: "verified",
    };
}

function routeId(rewardItemId: string, sourceId: string, suffix = ""): string {
    return createHash("sha256").update(`${rewardItemId}|${sourceId}|${suffix}`).digest("hex").slice(0, 24);
}

function displayName(record: unknown, fallback: string): string {
    if (record && typeof record === "object" && !Array.isArray(record) && "displayName" in record
        && typeof record.displayName === "string" && record.displayName.length > 0) return record.displayName;
    return fallback;
}

function makeRoute(
    catalog: Readonly<Record<string, unknown>>,
    rewardItemId: string,
    sourceId: string,
    sourceKind: AcquisitionRoute["sourceKind"],
    alias: string,
    evidence: readonly SourceEvidence[],
    details: Partial<AcquisitionRoute> = {},
): AcquisitionRoute | null {
    if (!catalog[rewardItemId] || evidence.length === 0) return null;
    const primary = evidence[0]!;
    return AcquisitionRouteSchema.parse({
        id: `route:wave3-4/${routeId(rewardItemId, sourceId, details.context?.rotation ?? "")}`,
        rewardItemId,
        rewardAlias: {
            value: alias,
            scope: "exact-source",
            sourceDataset: primary.dataset,
            rationale: "The cited primary source identifies this exact catalog item.",
            evidence: primary,
        },
        sourceId,
        sourceKind,
        context: {},
        quantityMin: null,
        quantityMax: null,
        chance: { kind: "unknown", reason: "The primary source does not publish a single exact probability or quantity." },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: sourceKind === "vendor" || sourceKind === "nightwave" || sourceKind === "market" ? "unknown" : "none",
        costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: [],
        availability: "available",
        evidence: [...evidence],
        ...details,
    });
}

function wikiObservationEvidence(
    observation: WikiLuaModuleObservation | WikiPageObservation, locator: string, field: string,
): SourceEvidence {
    return { ...wiki(observation.resolvedTitle, field), sourceUrl: observation.permanentUrl!,
        sourceRevision: `revid:${observation.revid}`, retrievedAt: observation.retrievedAtUtc, locator, recordKey: observation.sha256! };
}

function pinnedWikiEvidence(proof: PassBPrimarySourceRef): SourceEvidence {
    return { ...wiki(proof.locator.split("#", 1)[0]!, proof.excerpt!), sourceUrl: proof.url,
        sourceRevision: `revid:${proof.revision}`, locator: proof.locator, recordKey: proof.sha256, retrievedAt: proof.retrievedAtUtc };
}

function reconcileConservationTags(
    routes: AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>, protectedItems: ReadonlySet<string>,
): void {
    if (!Object.keys(catalog).some(id => /^items:\/Lotus\/Types\/Items\/(?:Eidolon|Solaris|Deimos)\/AnimalTag/.test(id))
        || !existsSync(`${CORPUS_DIRECTORY}/corpus-manifest.v1.json`)) return;
    const corpus = loadOnlineAcquisitionCorpus(CORPUS_DIRECTORY);
    const animalsTitle = "Module:Conservation/data", itemsTitle = "Module:Resources/data";
    const animalsPage = corpus.getLuaModule("warframe_wiki", animalsTitle);
    const itemsPage = corpus.getLuaModule("warframe_wiki", itemsTitle);
    const page = corpus.getPageObservation("warframe_wiki", "Conservation");
    const pinned = (observation: WikiLuaModuleObservation | WikiPageObservation | null, title: string): boolean =>
        observation?.resolvedTitle === title && !!observation.permanentUrl && !!observation.revid && !!observation.sha256;
    if (!animalsPage || !itemsPage || !page || !pinned(animalsPage, animalsTitle) || !pinned(itemsPage, itemsTitle)
        || !pinned(page, "Conservation") || page.missing || page.isExternalOrInterwikiRedirect) return;
    const rewards = page.fullAcquisitionSections.find(section => section.headingPath === "Mechanics > Tranq Rifle > Rewards");
    const history = page.fullAcquisitionSections.find(section => section.headingPath === "Patch History");
    const rule = rewards?.wikitext.split("\n").find(line => line.includes("is awarded [[Standing]] (if applicable) and species-specific tags"));
    const counts = history?.wikitext.split("\n").find(line => line.includes("provide 2 animal capture Tags instead of 1") && line.includes("captures will award 3 Tags"));
    if (!rewards || !history || !rule || !counts) return;
    const payout = wikiObservationEvidence(page, rewards.locator, rule);
    const quantities = wikiObservationEvidence(page, history.locator, counts);
    const animals = corpus.getParsedLuaModule<{ Animals?: Record<string, { Origin?: string }> }>("warframe_wiki", animalsTitle)?.Animals;
    const resources = corpus.getParsedLuaModule<{ Resources?: Record<string, { Type?: string; InternalName?: string }> }>("warframe_wiki", itemsTitle)?.Resources;
    const routesByCapture = Map.groupBy(routes.filter(route => route.sourceKind === "other" && route.sourceId.endsWith("/conservation")),
        route => `${route.rewardItemId}|${route.sourceId}`);
    for (const [animal, { Origin: origin }] of Object.entries(animals ?? {})) {
        if (!origin || !Object.hasOwn(CONSERVATION_REGIONS, origin)) continue;
        const [region, hub] = CONSERVATION_REGIONS[origin as keyof typeof CONSERVATION_REGIONS];
        const tag = `${animal} Tag`;
        const resource = resources?.[tag];
        if (resource?.Type !== "Conservation" || !resource.InternalName) continue;
        const id = `items:${resource.InternalName}`;
        if (!catalog[id] || protectedItems.has(id)) continue;
        const source = `data:activity/${region}/conservation`;
        const stageLabel = `Capture a ${animal}`;
        const existing = routesByCapture.get(`${id}|${source}`);
        const prior = existing?.[0];
        if (prior && (existing?.length !== 1 || prior.inputs.length || prior.costs.length || prior.context.rotation || prior.context.isEvent
            || (prior.availability !== "available" && prior.availability !== "unknown")
            || (prior.context.stageLabel !== undefined && prior.context.stageLabel !== stageLabel)
            || (prior.chance.kind !== "unknown" && (prior.chance.kind !== "known" || prior.chance.value !== 1 || prior.chance.semantics !== "guaranteed"))
            || (prior.quantityMin !== null && prior.quantityMin !== 1) || (prior.quantityMax !== null && prior.quantityMax !== 1 && prior.quantityMax !== 3))) continue;
        const evidence = [wikiObservationEvidence(animalsPage, `${animalsTitle}#Animals[${animal}].Origin`, `${animal} — ${origin}`),
            wikiObservationEvidence(itemsPage, `${itemsTitle}#Resources[${tag}].InternalName`, `${tag} — ${resource.InternalName}`), payout, quantities];
        const prerequisites = prior?.prerequisites ?? [];
        const route = makeRoute(catalog, id, source, "other", tag, evidence, {
            ...(prior ? { id: prior.id } : {}),
            context: { ...prior?.context, stageLabel, locationLabel: origin }, quantityMin: 1, quantityMax: 3,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known", prerequisites: prerequisites.some(gate => gate.kind === "other" && gate.id === hub)
                ? prerequisites : [...prerequisites, { kind: "other", id: hub }],
        });
        if (!route) continue;
        if (prior) routes[routes.indexOf(prior)] = route;
        else routes.push(route);
    }
}

function unsupportedLegacyProjection(route: AcquisitionRoute): boolean {
    const { sourceId, sourceKind, rewardItemId, context } = route;
    const manual = route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts";
    if (manual && (
        sourceId === "data:pets/moa" && rewardItemId === "items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/HextraWeapon"
        || sourceId === "data:openworld/cetus/vasca" && rewardItemId === "items:/Lotus/Types/Game/CatbrowPet/VampireCatbrowPetPowerSuit"
        || sourceId === "data:junction/earth-mars" && (rewardItemId === "items:/Lotus/Types/Items/ShipFeatureItems/GeneticFoundryFeatureItem"
            || rewardItemId === "items:/Lotus/Types/Items/ShipFeatureItems/VoidProjectionFeatureItem")
        || sourceId === "data:nightwave/glassmaker" && (rewardItemId === "items:/Lotus/Types/Items/SyndicateDogTags/NoraGlassmakerDogTag"
            || rewardItemId === "items:/Lotus/Types/PickUps/Nightwave/CephalonFissureTimePointItem")
        || sourceId === "data:vendor/relay/varzia" && (rewardItemId === "items:/Lotus/Types/Recipes/Drones/AdvancedResourceDroneBlueprint"
            || rewardItemId === "items:/Lotus/Types/Recipes/Drones/AdvancedUcResourceDroneBlueprint")
        || sourceId === "data:activity/hollvania/scaldra-paratroopers" && rewardItemId === "items:/Lotus/Types/Restoratives/ThermianRPGSummon"
        || sourceId === "data:operator/amp-starter" && rewardItemId === "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingBarrel"
    )) return true;
    // The DE table triggers a regional resource selection, not a faction-wide Salvage payout.
    if (rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage" && sourceKind === "enemy"
        && route.rewardAlias.sourceDataset === "Warframe Wiki: Region Resource" && !context.nodeId && !context.locationLabel
        && /^data:resourcebyavatar\/(?:common|uncommon)-(?:grineer|corpus)-storage-container$/.test(sourceId)) return true;
    // Minerva sells these three recipes, not the completed weapon parts.
    if (manual && sourceId === "data:vendor/hollvania/the-hex"
        && /^items:\/Lotus\/Types\/Recipes\/Weapons\/WeaponParts\/LasrianNoxPlayerWeapon(?:Barrel|Receiver|Stock)$/.test(rewardItemId)) return true;
    if (manual && sourceId === "data:events/plague-star"
        && (rewardItemId === "items:/Lotus/Types/Items/Eidolon/InfestedEventIngredient"
            || /^items:\/Lotus\/Weapons\/Ostron\/Melee\/ModularMeleeInfested\/Tips\/PvPVariantInfestedTip(?:One|Two)$/.test(rewardItemId))) return true;
    // These are clan assets and crafting outputs, not personal event grants.
    if (route.id.startsWith("route:wave3-4/") && sourceId === "data:unobtainable/legacy"
        && (rewardItemId.startsWith(SPECTER_REGIMENT) || rewardItemId === TETHRA_BUILT_KEY)) return true;
    // Two excluded Public Export records share the name; neither is a live Platinum listing.
    if (route.id.startsWith("route:wave3-4/") && sourceId === "data:market/platinum" && GLYPH_PRISM.test(rewardItemId)) return true;
    // These are Foundry outputs. The cited quest or fight awards only the
    // blueprint (and Yareli's component blueprints come from Dojo research).
    if (manual && (sourceId === "data:quest/the-old-peace" && rewardItemId === "items:/Lotus/Powersuits/DemonFrame/DemonFrame"
        || sourceId === "data:quest/the-waverider" && /^items:\/Lotus\/(?:Powersuits\/Yareli\/Yareli|Types\/Recipes\/WarframeRecipes\/Yareli(?:Chassis|Helmet|Systems)Component)$/.test(rewardItemId)
        || sourceId === "data:duviri/kullervo" && /^items:\/Lotus\/(?:Powersuits\/PaxDuviricus\/PaxDuviricus|Types\/Recipes\/WarframeRecipes\/PaxDuviricus(?:Chassis|Helmet|Systems)Component)$/.test(rewardItemId))) return true;
    if (manual && sourceId === "data:quest/rising-tide"
        && /^items:\/Lotus\/Types\/Items\/ShipFeatureItems\/Railjack\/(?:DamagedRailjack(?:HoodBrace|Hood|Hull|NacelleLeft|NacelleRight|Tail)FeatureItem|Railjack(?:HoodBrace|Hood|Hull|NacelleLeft|NacelleRight|Tail)FeatureItemBlueprint)$/.test(rewardItemId)) return true;
    if (manual && sourceId === "data:quest/vors-prize"
        && /^items:\/Lotus\/Types\/Items\/ShipFeatureItems\/(?:Alerts|ModsFusion|ModsTransmute|Mods|EarthNavigation|Clan|SolarChart)FeatureItem$/.test(rewardItemId)) return true;
    // These quests, events and Invasions award recipes, not the crafted outputs.
    if (manual && (
        sourceId === "data:quest/veilbreaker" && rewardItemId === "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardFeatureItem"
        || sourceId === "data:quest/the-war-within" && rewardItemId === "items:/Lotus/Types/Items/ShipFeatureItems/PersonalQuartersFeatureItem"
        || sourceId === "data:events/razorback-armada" && rewardItemId === "items:/Lotus/Types/Restoratives/Consumable/RazorbackCipher"
        || sourceId === "data:invasion/rewards" && rewardItemId === "items:/Lotus/Weapons/Grineer/Pistols/WraithTwinVipers/WraithTwinVipers"
        || sourceId === "data:eidolon/hunts" && rewardItemId === "items:/Lotus/Types/Recipes/EidolonRecipes/SentientCoreConversionABlueprint"
    )) return true;
    // Air Support Charges are crafted; being granted the reusable recipe does
    // not also place built charges in the inventory.
    if (manual && sourceId === "data:foundry/air-support-blueprint" && rewardItemId === "items:/Lotus/Types/Restoratives/LisetAirSupport") return true;
    // Nightwave reputation is tracked as season progress; these two internal
    // counters are not a separately awarded inventory item.
    if (manual && sourceId === "data:nightwave/standing"
        && /^items:\/Lotus\/Types\/Items\/SyndicateDogTags\/Nora(?:Infested|Wolf)DogTag$/.test(rewardItemId)) return true;
    // Helminth#Metamorphosis identifies Sentient Appetite as a rank 8 feeding mechanic, not a resource award.
    if (manual && sourceId === "data:system/helminth"
        && rewardItemId === "items:/Lotus/Types/Items/InfestedFoundry/HelminthAppetiteCooldownReducer") return true;
    // The current DE Cetus tables award the generic Eidolon Lens Blueprint, not these school recipes.
    if (manual && route.availability === "unknown" && sourceId === "data:bounty/cetus/level-40-60-cetus-bounty"
        && /^items:\/Lotus\/Types\/Recipes\/Lens\/(?:Attack|Defense|Power|Tactic|Ward)LensOstronBlueprint$/.test(rewardItemId)) return true;
    if (manual && sourceId === "data:unobtainable/shelved"
        && /^items:\/Lotus\/Types\/(?:Items\/MiscItems\/UmbraEchoes|Recipes\/Components\/UmbraEchoesBlueprint)$/.test(rewardItemId)) return true;
    // Update 29.10 retired these resources; the historical record is a disposition,
    // not a generic route. The internal recipes were never separately awarded.
    if (/^data:legacy\/railjack-resource\/(?:general|copernics|pustrels)$/.test(sourceId)
        && /^items:\/Lotus\/Types\/(?:Items\/RailjackMiscItems\/(?:Bracoid|Copernics|Fresnels|Kesslers|Pustrels|Trachons)RailjackItem|Recipes\/RailjackResourceRecipes\/(?:Bracoid|Copernics|Fresnels|Kesslers|Pustrels|Trachons)Blueprint)$/.test(rewardItemId)) return true;
    if (sourceId === "data:unobtainable/legacy" && route.availability === "retired"
        && /^items:\/Lotus\/Types\/Items\/Fish\/Eidolon\/Boosters\/(?:AnglerVision|SoftTouch)Blueprint$/.test(rewardItemId)) return true;
    if (sourceKind === "nightwave") {
        // A general label cannot distinguish a priced offer from a rank in a specific series.
        if (sourceId === "data:nightwave/general") return true;
        if (sourceId === "data:nightwave/rank-reward" && !context.stageLabel
            && (route.id.startsWith("route:wave3-4/") || route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts")) return true;
        if (sourceId === "data:nightwave/cred-offerings" && (rewardItemId === "items:/Lotus/Powersuits/Trapper/Trapper"
            || /^items:\/Lotus\/Types\/Recipes\/(?:WarframeRecipes\/Trapper(?:Chassis|Helmet|Systems)Component|Helmets\/(?:MonkeyKing|Wukong)AltBHelmetBlueprint)$/.test(rewardItemId))) return true;
    }
    if (sourceId.startsWith("data:junction/") && /\/ShipFeatureItems\/[^/]+NavigationFeatureItem$/.test(rewardItemId)
        && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts") return true;
    if (sourceId === "data:legacy/railjack-resource/general" && route.availability === "retired"
        && /^items:\/Lotus\/Types\/Recipes\/RailjackResourceRecipes\/(?:Aucrux|Carbides|Cubics|Gallos|Isos|Komms)Blueprint$/.test(rewardItemId)) return true;
    if (sourceId === "data:node/jupiter/amalthea" && route.id.startsWith("route:verified-338/")
        && route.evidence.some(e => e.locator === "Corpus Gas City#Secret_Laboratories")) return true;
    if (sourceKind !== "mission" || route.rewardAlias.sourceDataset !== "Warframe Wiki: Region Resource") return false;
    // Do not substitute a different node's cache table for a pickup or an encounter.
    if (context.stageLabel !== "Regional enemy and container pickups" && sourceId !== "data:node/sedna/merrow") return false;
    const leaf = rewardItemId.split("/").at(-1);
    switch (sourceId) {
        case "data:node/eris-mortem/jordas-golem":
        case "data:node/eris-mortem/mutalist-alad-v":
        case "data:node/eris-mortem/naeglar":
            return leaf === "Nanospores" || leaf === "Neurode" || leaf === "Plastids" || leaf === "BioFragment";
        // In Archwing the regional Rare slot is Tellurium, not the planet's usual Rare.
        case "data:node/jupiter/galilea": return leaf === "NeuralSensor";
        case "data:node/neptune/salacia": return leaf === "ControlModule";
        case "data:node/mars/syrtis":
        case "data:node/uranus/caelus": return leaf === "Gallium";
        case "data:node/earth/erpo": return leaf === "Neurode";
        // Neither the region selector nor the boss's own pool proves generic arena pickups.
        case "data:node/jupiter/the-ropalolyst": return leaf === "ConcentratedGas" || leaf === "AlloyPlate" || leaf === "NeuralSensor";
        case "data:node/pluto/hades": return leaf === "Plastids" || leaf === "Rubedo" || leaf === "AlloyPlate" || leaf === "Morphic" || leaf === "EnergyFragment";
        case "data:node/sedna/merrow":
        case "data:node/sedna/tikoloshe": return leaf === "Rubedo" || leaf === "AlloyPlate" || leaf === "ChemFragment";
        case "data:node/uranus/trinculo": return leaf === "Gallium" || leaf === "Plastids" || leaf === "PolymerBundle" || leaf === "ChemFragment";
        default: return false;
    }
}

function nightwaveSkinBlueprints(catalog: Readonly<Record<string, unknown>>) {
    const prefix = "items:/Lotus/Types/Recipes/Weapons/Skins/";
    if (!Object.keys(catalog).some(id => id.startsWith(prefix)) || !existsSync(`${CORPUS_DIRECTORY}/corpus-manifest.v1.json`)) return [];
    const raw = new URL("../../external/warframe-public-export-plus/raw/", import.meta.url);
    const recipes = JSON.parse(readFileSync(new URL("ExportRecipes.json", raw), "utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const customs = JSON.parse(readFileSync(new URL("ExportCustoms.json", raw), "utf8")) as Record<string, { name?: string }>;
    const dict = JSON.parse(readFileSync(new URL("dict.en.json", raw), "utf8")) as Record<string, string>;
    const byName = new Map<string, string | null>();
    for (const [path, recipe] of Object.entries(recipes)) {
        if (!recipe.excludeFromMarket || !recipe.resultType) continue;
        const key = customs[recipe.resultType]?.name;
        const name = key && (dict[key] ?? (!key.startsWith("/Lotus/") ? key : undefined));
        if (name) byName.set(`${name} Blueprint`, byName.has(`${name} Blueprint`) ? null : `items:${path}`);
    }
    const corpus = loadOnlineAcquisitionCorpus(CORPUS_DIRECTORY);
    return Array.from(readNightwaveBlueprintOffers(corpus.getPageObservation("warframe_wiki", "Nightwave/Offerings"))).flatMap(offer => {
        const itemId = byName.get(offer.label);
        return itemId?.startsWith(prefix) && catalog[itemId] ? [{ ...offer, itemId }] : [];
    });
}

/**
 * Wave 3/4 exact-identity reconciliation. This intentionally handles only
 * families whose player-facing acquisition is established by a primary page;
 * all other catalog records remain unresolved rather than receiving guessed
 * routes.
 */
export function reconcileWave3And4Obtainability(
    routes: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, unknown>>,
    protectedItems: ReadonlySet<string> = new Set(),
): AcquisitionRoute[] {
    const conclaveRanks = ["mistral", "whirlwind", "tempest", "hurricane", "typhoon"];
    const verifiedConclave = new Set<string>();
    for (const route of routes) {
        if (route.sourceId !== "data:vendor/syndicate/conclave" || route.sourceKind !== "vendor"
            || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:standing/conclave"
            || !route.evidence.some(e => e.confidence === "verified" && (e.source === "public-export" && /ExportSyndicates\.json/.test(e.dataset)
                || e.source === "warframe-wiki" && e.locator?.startsWith("Module:Vendors/data#Vendors[Conclave].Offerings[")))) continue;
        for (const gate of route.prerequisites) {
            if (gate.kind !== "syndicate-rank") continue;
            const rank = gate.id === "syndicate_conclave" ? gate.minimum : Number(/^syndicate_conclave_rank([1-5])$/.exec(gate.id)?.[1]);
            const name = rank && conclaveRanks[rank - 1];
            if (name) verifiedConclave.add(`data:conclave/${name}|${route.rewardItemId}`);
        }
    }
    const needsPinnedPayouts = Object.keys(catalog).some(id => /\/(?:LoreCardItem\/|DaxDuviriAsymmetricalLongBow|BrandRemovalBlueprint|GlassmakerBossFightKey|RelayRebuild\/PhaseOne(?:FireElement|ClanItemBlueprint)|EntratiEvent(?:CurseItem[ABC]|OctopedeItem)|DataFragment$|NightmareRetrievalKeyBlueprint$|CreditChip(?:Large|Medium|Small)$|KubrowPet\/|CatbrowPet\/|Khora\/Kavat\/|ZanukaPetMeleeWeapon|ExaltedArtilleryWeapon$|ThanoTechLongGun$|LephantisShardItem$|1999FlareBandPoster$|KelaEventDogTag$)/.test(id));
    const corpus = needsPinnedPayouts && existsSync(`${CORPUS_DIRECTORY}/corpus-manifest.v1.json`)
        ? loadOnlineAcquisitionCorpus(CORPUS_DIRECTORY) : null;
    const prex = readKroniaPrexPickups(corpus);
    const prexIds = new Set(prex.map(pickup => `items:${pickup.path}`).filter(id => !protectedItems.has(id)));
    const bolt = readGrustragBoltPayout(corpus);
    const nihilsKey = readNihilKeyOffer(corpus);
    const hemocyte = readHemocyteCystolithPayout(corpus);
    const poster = readFlareTourPosterOffer(corpus);
    const cinta = readCintaEnigmaPayouts(corpus).filter(payout => catalog[`items:${payout.path}`] && !protectedItems.has(`items:${payout.path}`));
    const cintaIds = new Set(cinta.map(payout => `items:${payout.path}`));
    const retired = readRetiredPlayerPayouts(corpus).filter(payout => catalog[`items:${payout.path}`] && !protectedItems.has(`items:${payout.path}`));
    const retiredIds = new Set(retired.map(payout => `items:${payout.path}`));
    const pets = readCompanionPayouts(corpus).filter(payout => catalog[`items:${payout.path}`] && !protectedItems.has(`items:${payout.path}`));
    const petSources = new Map(pets.map(payout => [`items:${payout.path}`, payout.sourceId]));
    const result = routes.filter(route => !unsupportedLegacyProjection(route)
        && !(route.id.startsWith("route:wave3-4/") && route.sourceId === "data:unobtainable/legacy" && retiredIds.has(route.rewardItemId))
        && !(route.sourceKind === "other" && route.chance.kind === "unknown" && !route.context.stageLabel && !route.costs.length && !route.inputs.length
            && route.rewardAlias.sourceDataset === "src/catalog/items/manualAcquisitionByCatalogId.ts" && petSources.has(route.rewardItemId)
            && (route.sourceId === petSources.get(route.rewardItemId) || route.sourceId === "data:companions/hound-bhaira"
                || route.sourceId === "data:necramech/arquebex-archgun"))
        && !(route.sourceId === CINTA_ENIGMA_SOURCE && cintaIds.has(route.rewardItemId) && route.chance.kind === "unknown"
            && !route.context.variant && !route.costs.length && !route.inputs.length && route.evidence.some(e =>
                e.dataset === "src/catalog/items/manualAcquisitionByCatalogId.ts" || e.dataset === "Warframe Wiki: Enigma_Puzzles"
                    || e.dataset === "Warframe Wiki: Cinta"))
        && !(route.availability === "unknown" && route.chance.kind === "unknown" && !route.inputs.length && !route.costs.length
            && route.context.tableId?.startsWith("json/") && verifiedConclave.has(`${route.sourceId}|${route.rewardItemId}`))
        && !(route.id.startsWith("route:wave3-4/") && route.sourceId === "data:vendor/syndicate/cephalon-simaris" && prexIds.has(route.rewardItemId))
        && !(route.id.startsWith("route:wave3-4/") && !protectedItems.has(route.rewardItemId)
            && (bolt && route.sourceId === bolt.sourceId && route.rewardItemId === `items:${bolt.path}`
                || hemocyte && route.sourceId === hemocyte.sourceId && route.rewardItemId === `items:${hemocyte.path}`
                || poster && route.sourceId === poster.sourceId && route.rewardItemId === `items:${poster.path}`
                || nihilsKey && route.sourceId === "data:key/enter-nihils-oubliette" && route.rewardItemId === `items:${nihilsKey.path}`)));
    for (const payout of cinta) {
        const id = `items:${payout.path}`;
        if (result.some(route => route.rewardItemId === id && route.sourceId === CINTA_ENIGMA_SOURCE
            && route.context.variant === payout.sourceVariant)) continue;
        const route = makeRoute(catalog, id, CINTA_ENIGMA_SOURCE, "other", payout.rawReward, payout.primarySources.map(pinnedWikiEvidence), {
            id: `route:wave3-4/${routeId(id, CINTA_ENIGMA_SOURCE, payout.sourceVariant)}`,
            context: { locationLabel: "Duviri", stageLabel: CINTA_ENIGMA_STAGE, variant: payout.sourceVariant },
            quantityMin: 1, quantityMax: 1, chance: { kind: "conditional", value: payout.chance, semantics: "table-slot",
                condition: "The Enigma puzzle rolls a Cinta blueprint", trigger: { kind: "known", value: payout.triggerChance, semantics: "independent-roll" } },
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
        });
        if (route) result.push(route);
    }
    for (const payout of pets) {
        const id = `items:${payout.path}`;
        if (result.some(route => route.rewardItemId === id && route.sourceId === payout.sourceId && route.context.stageLabel === payout.stage)) continue;
        const inputs = (payout.costs ?? []).map(cost => ({ itemId: cost.currencyOrItemId!, count: cost.amount! }));
        const route = makeRoute(catalog, id, payout.sourceId, payout.sourceKind, payout.rawReward, payout.primarySources.map(pinnedWikiEvidence), {
            id: `route:wave3-4/${routeId(id, payout.sourceId, payout.stage)}`,
            context: { stageLabel: payout.stage, locationLabel: payout.sourceLocation }, quantityMin: 1, quantityMax: 1,
            chance: payout.chance === null ? { kind: "unknown", reasonCode: "not-published", reason: "Random incubation does not publish odds for this breed." }
                : payout.chance === 1 ? { kind: "known", value: 1, semantics: "guaranteed" }
                : { kind: "known", value: payout.chance, semantics: "table-slot" },
            inputDisposition: inputs.length ? "known" : "none", inputs,
            prerequisitesDisposition: payout.prerequisiteIds?.length ? "known" : "none",
            prerequisites: (payout.prerequisiteIds ?? []).map(sourcePrerequisiteGate),
        });
        if (route) result.push(route);
    }
    const initiallyRouted = new Set(result.map((route) => route.rewardItemId));
    const seen = new Set(result.map((route) => `${route.rewardItemId}|${route.sourceId}`));
    const add = (
        rewardItemId: string,
        sourceId: string,
        sourceKind: AcquisitionRoute["sourceKind"],
        alias: string,
        evidence: readonly SourceEvidence[],
        details: Partial<AcquisitionRoute> = {},
    ) => {
        if (protectedItems.has(rewardItemId) || initiallyRouted.has(rewardItemId)) return;
        const key = `${rewardItemId}|${sourceId}`;
        if (seen.has(key)) return;
        const route = makeRoute(catalog, rewardItemId, sourceId, sourceKind, alias, evidence, details);
        if (!route) return;
        result.push(route);
        seen.add(key);
    };

    // Duviri fish are fed to the Golden Maw; each exact fish identity shares
    // the same documented activity but receives its own exact route identity.
    const duviriFish: Array<[string, string, string]> = [
        ["DuviriFishAItem", "Inaak", "Inaak"], ["DuviriFishBItem", "Xiran", "Xiran"],
        ["DuviriFishCItem", "Haav", "Haav"], ["DuviriFishDItem", "Namaes", "Namaes"],
        ["DuviriFishEItem", "Seonn", "Seonn"], ["GenericDuviriFishPartAItem", "Nacreous Pebble", "Nacreous_Pebble"],
    ];
    for (const [path, alias, page] of duviriFish) {
        const id = `items:/Lotus/Types/Gameplay/Duviri/Resource/Fish/${path}`;
        add(id, "data:openworld/duviri", "other", alias,
            [wiki(page, "Duviri fish identity"), wiki("Feeding_the_Maw", "Duviri Golden Maw feeding")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }] });
    }

    // The weekly Circuit table awards the actual adapters, not their internal
    // UnlockerBlueprints records. The pinned weekly adapter builder owns those routes.

    // Founders exclusives are permanently retired. Keep an explicit exact page
    // plus the Founders overview as lineage, never an available route.
    const founders: Array<[string, string]> = [
        ["items:/Lotus/Weapons/Tenno/Pistol/LatoPrime", "Lato Prime"],
        ["items:/Lotus/Weapons/Tenno/Melee/LongSword/SkanaPrime", "Skana Prime"],
    ];
    for (const [id, alias] of founders) add(id, FOUNDERS_SOURCE, "other", alias,
        [wiki(alias.replace(/ /g, "_"), "Founders Program exclusive (retired)"), wiki("Founders", "Founders-exclusive unobtainable item")],
        { availability: "retired", chance: { kind: "unknown", reason: "Founders-exclusive item; retired and no longer obtainable." } });

    for (const payout of retired) {
        const id = `items:${payout.path}`;
        if (protectedItems.has(id) || initiallyRouted.has(id)) continue;
        const route = makeRoute(catalog, id, payout.sourceId, payout.sourceKind, payout.rawReward, payout.primarySources.map(pinnedWikiEvidence), {
            id: `route:wave3-4/${routeId(id, payout.sourceId, payout.stage)}`, availability: "retired",
            context: { stageLabel: payout.stage, isEvent: payout.isEvent },
            quantityMin: payout.quantity, quantityMax: payout.quantityMax ?? payout.quantity,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, costsDisposition: payout.costs?.length ? "known" : "none",
            costs: (payout.costs ?? []).map(cost => ({ currencyId: cost.currencyOrItemId!, amount: cost.amount })),
        });
        if (route) result.push(route);
    }

    const retiredEventItems: Array<[string, string, string, string]> = [
        ["items:/Lotus/Types/Items/Research/DataMassPlus", "data:events/arid-fear", "Corpus Datamass", "Corpus_Datamass"],
        ["items:/Lotus/Types/Items/Events/OperationsCredits", "data:events/scarlet-spear", "Scarlet Credits", "Operation:_Scarlet_Spear"],
    ];
    for (const [id, sourceId, alias, page] of retiredEventItems) {
        add(id, sourceId, "event", alias, [wiki(page, "Retired historical event item")],
            { context: { isEvent: true }, availability: "retired",
                chance: { kind: "unknown", reason: "Retired event item; no longer obtainable." } });
    }

    const voidKeyBp = "items:/Lotus/Types/Items/Research/CaptureKeyBlueprint";
    if (catalog[voidKeyBp] && existsSync(`${CORPUS_DIRECTORY}/corpus-manifest.v1.json`)) {
        const offer = readAridFearBlueprintOffer(loadOnlineAcquisitionCorpus(CORPUS_DIRECTORY));
        if (offer) {
            const { proof, amount } = offer;
            const evidence: SourceEvidence = { ...wiki("Corpus_Void_Key", proof.excerpt!), sourceUrl: proof.url,
                sourceRevision: `revid:${proof.revision}`, recordKey: proof.sha256, locator: proof.locator, retrievedAt: proof.retrievedAtUtc };
            add(voidKeyBp, "data:events/arid-fear", "market", "Corpus Void Key Blueprint", [evidence], {
                availability: "retired", context: { isEvent: true }, quantityMin: 1, quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount }],
            });
        }
    }

    // Verified permanent gameplay families.
    const amber = "items:/Lotus/Types/Recipes/Components/AmberStarBlueprint";
    add(amber, "data:vendor/arbitrations/galatea", "vendor", "Ayatan Amber Star Blueprint",
        [wiki("Ayatan_Amber_Star", "Blueprint sold by Arbitration Honors"), wiki("Arbitrations", "Arbitration Honors vendor")],
        { prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_arbitrations" }] });

    const oneTimeGrant = {
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" }, repeatability: "one-time",
    } as const;
    // The prerequisite tracker knows quest entry gates, not progress within a quest.
    add("items:/Lotus/Types/Recipes/Components/VorBoltRemoverBlueprint", "data:quest/vors-prize", "quest", "Ascaris Negator Blueprint",
        [wiki("Vor%27s_Prize?oldid=2801664#Interlude_III:_The_Orbiter,_Earth_Orbit", "Darvo grants the blueprint after his rescue at Mariana"),
            questStageGrantEvidence("/Lotus/Types/Keys/VorsPrize/VorsPrizeQuestKeyChain", 2)],
        { ...oneTimeGrant, context: { stageLabel: "Interlude III: Darvo's reward after Familiar Faces (Mariana, Earth)" },
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_awakening" }] });
    for (const [letter, name, stageIndex, anchor, stageLabel] of [
        ["A", "Scorched Beacon", 6, "Paying_with_Synthesis:_Mars", "Return to Cephalon Simaris after synthesizing three Arid Lancer targets on Mars"],
        ["B", "Chroma Signal", 9, "Investigate_the_source_of_the_transmission:_Morax,_Europa", "Complete the quest mission at Morax, Europa"],
        ["C", "Chroma Mark", 12, "Revisit_the_Derelict:_Alator,_Mars", "Complete Revisit the Derelict at Alator, Mars"],
    ] as const) {
        add(`items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeacon${letter}Blueprint`, "data:quest/the-new-strange", "quest", `${name} Blueprint`,
            [wiki(`The_New_Strange?oldid=2834353#${anchor}`, `${name} Blueprint granted at this stage`),
                questStageGrantEvidence("/Lotus/Types/Keys/DragonQuest/DragonQuestKeyChain", stageIndex)],
            { ...oneTimeGrant, context: { stageLabel }, prerequisitesDisposition: "partially-known", prerequisites: [
                { kind: "quest", id: "quest_stolen_dreams" }, { kind: "other", id: "junction_jupiter_europa" },
            ] });
    }
    // The first copy is already built; the separately sold blueprint crafts replacements.
    add("items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon", "data:operator/amp-starter", "other", "Mote Amp",
        [wiki("Mote_Amp?oldid=2798752", "The Quills grant a built Mote Amp on the first visit"),
            { source: "official", dataset: "Warframe Hotfix 40.0.2", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/40-0-2",
                field: "Mote Amp automatically equipped when received from Quill Onkko in Cetus", confidence: "verified" },
            { source: "official", dataset: "Warframe Update 39: Isleweaver", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
                field: "Saya's Vigil no longer required to visit Cetus or receive the Mote Amp from Onkko", confidence: "verified" }],
        { ...oneTimeGrant, context: { locationLabel: "Cetus", stageLabel: "First visit to Quill Onkko" },
            prerequisitesDisposition: "known", prerequisites: [
                { kind: "quest", id: "quest_the_war_within" }, { kind: "other", id: "hub_cetus" },
            ] });

    // Railjack quest unlocks. Armaments have distinct Dry Dock and salvage payouts.
    add("items:/Lotus/Types/Game/CrewShip/Ships/RailJack", "data:quest/rising-tide", "quest", "Railjack",
        [wiki("Railjack", "Unlocked by completing Rising Tide"), wiki("Rising_Tide", "Quest completion")],
        { quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_rising_tide" }] });

    // Verified weapon & part blueprint families.
    for (const bp of ["TnDagathBladeWhipBlueprint", "TnDagathBladeWhipBladeBlueprint", "TnDagathBladeWhipHiltBlueprint", "TnDagathBladeWhipHookBlueprint", "TnDagathBladeWhipStringBlueprint"]) {
        const id = `items:/Lotus/Types/Recipes/Weapons/WeaponParts/${bp}`;
        add(id, "data:dojo/dagaths-hollow", "clan", displayName(catalog[id], bp),
            [wiki("Dorrclave", "Researched in Dagath's Hollow")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "clan-research", id: "clan_room_dagaths_hollow" }] });
    }
    const hexWeapons: Array<[string, string]> = [
        ["items:/Lotus/Types/Recipes/Weapons/LasGooAKPlayerWeaponBlueprint", "EFV-5_Jupiter"],
        ["items:/Lotus/Types/Recipes/Weapons/LasGooPistolPlayerWeaponBlueprint", "EFV-8_Mars"],
        ["items:/Lotus/Types/Recipes/Weapons/LasGooSicklesPlayerWeaponBlueprint", "Dual_Viciss"],
        ["items:/Lotus/Types/Recipes/Weapons/LasrianNoxPlayerWeaponBlueprint", "Purgator_1"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/LasrianNoxPlayerWeaponBarrelBlueprint", "Purgator_1"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/LasrianNoxPlayerWeaponReceiverBlueprint", "Purgator_1"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/LasrianNoxPlayerWeaponStockBlueprint", "Purgator_1"],
    ];
    for (const [id, page] of hexWeapons) {
        add(id, "data:vendor/hollvania/the-hex", "vendor", displayName(catalog[id], page),
            [wiki(page, "Blueprint sold by Minerva (The Hex)"), wiki("The_Hex_(Syndicate)", "The Hex vendor")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });
    }

    // A recipe's exact exported result identifies the skin; the pinned gallery prices the blueprint, not that result.
    for (const { label, itemId, ref, amount, evergreen } of nightwaveSkinBlueprints(catalog)) {
        add(itemId, "data:nightwave/cred-offerings", "nightwave", label, [{
            ...wiki("Nightwave/Offerings", ref.excerpt!), sourceUrl: ref.url, sourceRevision: `revid:${ref.revision}`,
            locator: ref.locator, recordKey: ref.sha256, retrievedAt: ref.retrievedAtUtc,
        }], {
            context: { vendorId: "data:nightwave/cred-offerings", stageLabel: evergreen ? "Always available" : undefined,
                availabilityWindow: evergreen ? undefined : "Weekly Cred Offerings rotation" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "known", costs: [{ currencyId: "currency:nightwave-cred", amount }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
        });
    }

    // Höllvania decorations. KIM scenes are inbox rewards, and Kaya sells Peely Paks, not individual stickers.
    for (const [id, record] of Object.entries(catalog)) {
        if (!id.startsWith("items:/Lotus/Types/Items/ShipDecos/Hollvania/LASx")) continue;
        const isFlare = id.includes("LASxStadium");
        add(id, isFlare ? "data:vendor/hollvania/flare" : "data:vendor/hollvania/the-hex", "vendor", displayName(record, "Höllvania Decoration"),
            [wiki(isFlare ? "Flare" : "Velimir", "Höllvania Central Mall vendor decoration"), wiki("The_Hex_(Syndicate)", "The Hex vendor")],
            { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_hex" }] });
    }
    if (poster) add(`items:${poster.path}`, poster.sourceId, "vendor", poster.rawReward, [pinnedWikiEvidence(poster.proof)], {
        ...oneTimeGrant, repeatability: "repeatable", context: { vendorId: poster.sourceId, stageLabel: poster.stage }, costsDisposition: "unknown",
        prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.THE_HEX }],
    });

    reconcileConservationTags(result, catalog, protectedItems);

    // Exact gameplay identities whose primary pages document the activity but
    // do not publish a single roll probability or quantity.
    const addWikiActivity = (id: string, sourceId: string, sourceKind: AcquisitionRoute["sourceKind"], alias: string, pages: readonly string[], prerequisites: AcquisitionRoute["prerequisites"] = []) =>
        add(id, sourceId, sourceKind, alias, pages.map((page) => wiki(page, "Exact item acquisition and activity identity")),
            { prerequisitesDisposition: prerequisites.length ? "known" : "none", prerequisites });
    addWikiActivity("items:/Lotus/Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardBrilliantTierTwoItem", "data:eidolon/tridolon", "other", "Radiant Eidolon Shard", ["Radiant_Eidolon_Shard", "Eidolon_Hunt"], [{ kind: "other", id: "hub_cetus" }]);
    if (hemocyte) add(`items:${hemocyte.path}`, hemocyte.sourceId, "event", hemocyte.rawReward, hemocyte.primarySources.map(pinnedWikiEvidence), {
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        context: { isEvent: true, stageLabel: hemocyte.stage }, prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
    });
    for (const id of ["items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal", "items:/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalMythic"]) {
        addWikiActivity(id, "data:activity/archon-hunt", "mission", "Archon Shard", ["Archon_Shard", "Archon_Hunt"], [{ kind: "other", id: "activity_archon_hunt" }]);
    }
    addWikiActivity("items:/Lotus/Types/Game/KubrowPet/KubrowPetCollarItem", "data:pets/kubrow", "other", "Nai-Zhen Kubrow Collar", ["Howl_of_the_Kubrow", "Kubrow"], [{ kind: "quest", id: "quest_howl_of_the_kubrow" }]);
    addWikiActivity("items:/Lotus/Types/Keys/MummyQuest/MummyArtifact01GearItem", "data:quest/sands-of-inaros", "quest", "Sacred Vessel", ["Sands_of_Inaros"], [{ kind: "quest", id: "quest_sands_of_inaros" }]);
    if (nihilsKey) add(`items:${nihilsKey.path}`, nihilsKey.sourceId, "nightwave", nihilsKey.rawReward, [pinnedWikiEvidence(nihilsKey.proof)], {
        context: { stageLabel: nihilsKey.stage, vendorId: nihilsKey.sourceId }, quantityMin: 1, quantityMax: 1, costsDisposition: "unknown",
        chance: { kind: "known", value: 1, semantics: "guaranteed" }, prerequisitesDisposition: "known",
        prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
    });
    addWikiActivity("items:/Lotus/Types/Restoratives/Consumable/CameraConsumable", "data:market/credits", "market", "Remote Observer", ["Remote_Observer"]);
    addWikiActivity("items:/Lotus/Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint", "data:clan/tenno-lab", "clan", "Air Support Charges x100 Blueprint", ["Air_Support_Charges"], [{ kind: "clan-research", id: "clan_room_tenno_lab" }]);
    const dojoBlueprints: Array<[string, string]> = [
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/DamageDebuffKeyBlueprint", "Extinguished Dragon Key Blueprint"],
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/HealthDebuffKeyBlueprint", "Bleeding Dragon Key Blueprint"],
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/ShieldDebuffKeyBlueprint", "Decaying Dragon Key Blueprint"],
        ["items:/Lotus/Types/StoreItems/Consumables/Restoratives/SpeedDebuffKeyBlueprint", "Hobbled Dragon Key Blueprint"],
    ];
    for (const [id, alias] of dojoBlueprints) addWikiActivity(id, "data:dojo/orokin-lab", "clan", alias, ["Research", "Clan"], [{ kind: "clan-research", id: "clan_room_orokin_lab" }]);
    add(
        "items:/Lotus/Types/Items/FusionTreasures/OroFusexH",
        "data:vendor/arbitrations/galatea",
        "vendor",
        "Ayatan Zambuka Sculpture",
        [wiki("Ayatan_Treasures", "Sold exclusively by Arbitration Honors for 50 Vitus Essence")],
        {
            context: { vendorId: "data:vendor/arbitrations/galatea", locationLabel: "Arbitration Honors, Relay" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "known",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/Elitium", amount: 50 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity_arbitrations" }],
        },
    );
    for (const pickup of prex) add(`items:${pickup.path}`, pickup.sourceId, "other", pickup.rawReward, [pinnedWikiEvidence(pickup.proof)],
        { ...oneTimeGrant, context: { locationLabel: pickup.sourceLocation, stageLabel: pickup.stage }, prerequisitesDisposition: "none" });
    if (bolt) add(`items:${bolt.path}`, bolt.sourceId, "other", bolt.rawReward,
        [pinnedWikiEvidence(bolt.proof), {
            source: "official", dataset: "Warframe Hotfix 32.2.9", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-2-9",
            field: "Crafting the Grustrag Bolt Release removes the bolt", confidence: "verified",
        }], { context: { stageLabel: bolt.stage }, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" } });

    // Update 24.6 confirms the retired storefront, not the blueprints' former sale prices.
    for (const [recipe, name] of [
        ["GenericFishBaitBlueprint", "Peppered Bait"],
        ["BothUncommonFishBaitBlueprint", "Twilight Bait"],
        ["BothRareFishBaitABlueprint", "Murkray Bait"],
        ["NightRareFishBaitABlueprint", "Norg Bait"],
        ["NightRareFishBaitBBlueprint", "Cuthol Bait"],
        ["NightLegendaryFishBaitBlueprint", "Glappid Bait"],
    ] as const) {
        const id = `items:/Lotus/Types/Recipes/Fishing/FishBaits/${recipe}`;
        if (!catalog[id] || initiallyRouted.has(id) || protectedItems.has(id)) continue;
        add(id, CETUS_BAIT_SOURCE, "vendor", `${name} Blueprint`, [CETUS_BAIT_RETIREMENT], {
            availability: "retired", context: { vendorId: CETUS_BAIT_SOURCE, availabilityWindow: "Before Update 24.6" },
            costsDisposition: "unknown", costs: [],
        });
    }

    const legacyPayouts: Array<[string, string, string]> = [
        ["items:/Lotus/Types/Restoratives/Consumable/AlphaCorruptor", "Alpha Corruptor", "Operation_Sling-Stone"],
        ["items:/Lotus/Types/Restoratives/Consumable/BetaCorruptor", "Beta Corruptor", "Operation_Sling-Stone"],
        ["items:/Lotus/Types/Keys/ColonistRescueBonusKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Keys/ColonistRescueEasyKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Keys/ColonistRescueHardKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
        ["items:/Lotus/Types/Keys/ColonistRescueMediumKey", "THE PACIFISM DEFECT", "Operation:_The_Pacifism_Defect"],
    ];
    for (const [id, alias, page] of legacyPayouts) add(id, "data:unobtainable/legacy", "other", alias, [wiki(page, "Retired or historical item; no current acquisition")], { availability: "retired", chance: { kind: "unknown", reason: "Retired item; no current acquisition route." } });

    return result;
}
