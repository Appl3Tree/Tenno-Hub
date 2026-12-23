import { describe, expect, it } from "vitest";

import { acquisitionBucketForId } from "../../src/domain/items/acquisitionRouteBuckets";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildSharedRequirementPlan } from "../../src/domain/logic/sharedRequirementEngine";
import {
    verifyCompleteAcquisitionCandidate,
    type AcquisitionVerificationCandidateBundle,
    type CanonicalExpectedEntry,
    type ExpectedIndependentOpportunity,
    type MandatoryOnlineProvider,
    type SourceCheckLedgerRecord,
} from "../auditCompleteAcquisitionVerification";

const JUDGEMENT_POINTS_ID = "items:/Lotus/Types/Items/MiscItems/KelaArenaToken";
const SARYN_SYSTEMS_BP_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/SarynSystemsBlueprint";
const CITRINE_ID = "items:/Lotus/Powersuits/Geode/Geode";
const CITRINE_BP_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint";
const CITRINE_CHASSIS_BP_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisBlueprint";
const CITRINE_NEURO_BP_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetBlueprint";
const CITRINE_SYSTEMS_BP_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsBlueprint";
const CITRINE_CHASSIS_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeChassisComponent";
const CITRINE_NEURO_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeHelmetComponent";
const CITRINE_SYSTEMS_ID = "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeSystemsComponent";
const BELRIC_ID = "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
const RANIA_ID = "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal";
const OROKIN_CELL_ID = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const BRATON_ID = "items:/Lotus/Weapons/Tenno/Rifle/Braton";
const BRATON_PRIME_ID = "items:/Lotus/Weapons/Tenno/Rifle/PrimeBraton";
const BRATON_PRIME_BARREL_ID = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeBratonBarrel";
const LITH_T4_RELIC_ID = "items:/Lotus/Types/Game/Projections/T1VoidProjectionNezhaPrimeGBronze";
const AXI_A1_VAULTED_RELIC_ID = "items:/Lotus/Types/Game/Projections/T4VoidProjectionA";
const KUVA_ID = "items:/Lotus/Types/Items/MiscItems/Kuva";
const RIVEN_SLIVER_ID = "items:/Lotus/Types/Items/MiscItems/RivenSliver";
const LARGE_ENERGY_RESTORE_ID = "items:/Lotus/Types/Restoratives/LargeEnergyRestore";
const LARGE_ENERGY_RESTORE_BP_ID = "items:/Lotus/Types/Recipes/Restoratives/LargeEnergyRestore100Blueprint";
const BROKEN_WAR_ID = "items:/Lotus/Weapons/Sentients/SingleSword/SentLightSword";
const CONDITION_OVERLOAD_ID = "mods:/Lotus/Upgrades/Mods/Melee/WeaponStatusDamageMod";
const UNPUBLISHED_CACHE_ITEM_ID = "items:/Lotus/Types/Items/MiscItems/ScuttlerHuskSample";
const OSTRON_LENS_ID = "items:/Lotus/Types/Items/MiscItems/FocusLensOstron";
const EXCALIBUR_PRIME_ID = "items:/Lotus/Powersuits/Excalibur/ExcaliburPrime";
const SCARLET_SPEAR_EMBLEM_ID = "items:/Lotus/Upgrades/Skins/Clan/ScarletSpearEmblem";
const PRIMED_CONTINUITY_ID = "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert";

const DE_REV = "16 December, 2026 (sha256:2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb)";
const WF_WIKI_REV = "oldid:2814551";
const FANDOM_REV = "oldid:2697818";
const NOW_ISO = "2026-12-22T18:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);

function makeVerifiedEvidence(
    itemSlug: string,
    locator: string,
    includeOfficialDropTable = true,
): AcquisitionRoute["evidence"] {
    const wikiUrl = `https://wiki.warframe.com/w/${itemSlug}?oldid=2814551`;
    const fandomUrl = `https://warframe.fandom.com/wiki/${itemSlug}?oldid=2697818`;
    const list: AcquisitionRoute["evidence"] = [];
    if (includeOfficialDropTable) {
        list.push({
            source: "official",
            dataset: "Digital Extremes published drop tables",
            sourceUrl: "https://www.warframe.com/droptables",
            sourceRevision: DE_REV,
            retrievedAt: NOW_ISO,
            locator,
            authorityLabel: "DE drop table",
            confidence: "verified",
        });
    } else {
        list.push({
            source: "official",
            dataset: "Warframe Patch Notes",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0",
            sourceRevision: DE_REV,
            retrievedAt: NOW_ISO,
            locator,
            authorityLabel: "Update notes",
            confidence: "verified",
        });
    }
    list.push(
        {
            source: "warframe-wiki",
            dataset: `Warframe Wiki: ${itemSlug}`,
            sourceUrl: wikiUrl,
            sourceRevision: WF_WIKI_REV,
            retrievedAt: NOW_ISO,
            locator: `${itemSlug}#Acquisition`,
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        },
        {
            source: "fandom-wiki",
            dataset: `Warframe Fandom Wiki: ${itemSlug}`,
            sourceUrl: fandomUrl,
            sourceRevision: FANDOM_REV,
            retrievedAt: NOW_ISO,
            locator: `${itemSlug}#Acquisition`,
            authorityLabel: "Fandom archive",
            confidence: "verified",
        },
    );
    return list;
}

function makeRoute(
    partial: Omit<AcquisitionRoute, "rewardAlias" | "evidence"> & {
        aliasLabel: string;
        wikiSlug: string;
        locator: string;
        includeOfficialDropTable?: boolean;
        evidence?: AcquisitionRoute["evidence"];
    },
): AcquisitionRoute {
    const { aliasLabel, wikiSlug, locator, includeOfficialDropTable = true, evidence, ...rest } = partial;
    const ev = evidence ?? makeVerifiedEvidence(wikiSlug, locator, includeOfficialDropTable);
    return {
        ...rest,
        rewardAlias: {
            value: aliasLabel,
            scope: "exact-source",
            sourceDataset: ev[0]!.dataset,
            rationale: `Exact verified match for ${aliasLabel}.`,
            evidence: ev[0]!,
        },
        evidence: ev,
    };
}

function buildBucketsFromRoutes(routes: readonly AcquisitionRoute[]): Record<number, AcquisitionRoute[]> {
    const shards: Record<number, AcquisitionRoute[]> = {};
    for (const r of routes) {
        const b = acquisitionBucketForId(r.rewardItemId);
        const list = shards[b] ?? [];
        list.push(structuredClone(r));
        shards[b] = list;
    }
    return shards;
}

function buildCleanBaselineBundle(): AcquisitionVerificationCandidateBundle {
    const canonicalEntries: CanonicalExpectedEntry[] = [
        { canonicalId: JUDGEMENT_POINTS_ID, displayName: "Judgement Points", scopeDecision: "acquisition_bearing", aliasIds: ["currency:judgement-points"] },
        { canonicalId: SARYN_SYSTEMS_BP_ID, displayName: "Saryn Systems Blueprint", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_ID, displayName: "Citrine", scopeDecision: "acquisition_bearing", previouslyCertified: true },
        { canonicalId: CITRINE_BP_ID, displayName: "Citrine Blueprint", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_CHASSIS_BP_ID, displayName: "Citrine Chassis Blueprint", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_NEURO_BP_ID, displayName: "Citrine Neuroptics Blueprint", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_SYSTEMS_BP_ID, displayName: "Citrine Systems Blueprint", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_CHASSIS_ID, displayName: "Citrine Chassis", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_NEURO_ID, displayName: "Citrine Neuroptics", scopeDecision: "acquisition_bearing" },
        { canonicalId: CITRINE_SYSTEMS_ID, displayName: "Citrine Systems", scopeDecision: "acquisition_bearing" },
        { canonicalId: BELRIC_ID, displayName: "Belric Crystal Fragment", scopeDecision: "acquisition_bearing" },
        { canonicalId: RANIA_ID, displayName: "Rania Crystal Fragment", scopeDecision: "acquisition_bearing" },
        { canonicalId: OROKIN_CELL_ID, displayName: "Orokin Cell", scopeDecision: "acquisition_bearing" },
        { canonicalId: BRATON_ID, displayName: "Braton", scopeDecision: "acquisition_bearing" },
        { canonicalId: BRATON_PRIME_ID, displayName: "Braton Prime", scopeDecision: "acquisition_bearing" },
        { canonicalId: BRATON_PRIME_BARREL_ID, displayName: "Braton Prime Barrel", scopeDecision: "acquisition_bearing" },
        { canonicalId: LITH_T4_RELIC_ID, displayName: "Lith T4 Relic", scopeDecision: "acquisition_bearing" },
        { canonicalId: AXI_A1_VAULTED_RELIC_ID, displayName: "Axi A1 Relic", scopeDecision: "acquisition_bearing" },
        { canonicalId: KUVA_ID, displayName: "Kuva", scopeDecision: "acquisition_bearing" },
        { canonicalId: RIVEN_SLIVER_ID, displayName: "Riven Sliver", scopeDecision: "acquisition_bearing" },
        { canonicalId: LARGE_ENERGY_RESTORE_ID, displayName: "Squad Energy Restore (Large)", scopeDecision: "acquisition_bearing" },
        { canonicalId: LARGE_ENERGY_RESTORE_BP_ID, displayName: "100x Squad Energy Restore (Large) Blueprint", scopeDecision: "acquisition_bearing" },
        { canonicalId: BROKEN_WAR_ID, displayName: "Broken War", scopeDecision: "acquisition_bearing", expectedRepeatability: "one-time" },
        { canonicalId: CONDITION_OVERLOAD_ID, displayName: "Condition Overload", scopeDecision: "acquisition_bearing" },
        { canonicalId: UNPUBLISHED_CACHE_ITEM_ID, displayName: "Scuttler Husk", scopeDecision: "acquisition_bearing" },
        { canonicalId: OSTRON_LENS_ID, displayName: "Ostron Lens", scopeDecision: "acquisition_bearing" },
        { canonicalId: EXCALIBUR_PRIME_ID, displayName: "Excalibur Prime", scopeDecision: "acquisition_bearing", previouslyCertified: true },
        { canonicalId: SCARLET_SPEAR_EMBLEM_ID, displayName: "Scarlet Spear Emblem", scopeDecision: "acquisition_bearing" },
        { canonicalId: PRIMED_CONTINUITY_ID, displayName: "Primed Continuity", scopeDecision: "acquisition_bearing" },
    ];

    const wikiSlugByItemId: Record<string, string> = {
        [JUDGEMENT_POINTS_ID]: "Rathuum",
        [SARYN_SYSTEMS_BP_ID]: "Saryn",
        [CITRINE_ID]: "Citrine",
        [CITRINE_BP_ID]: "Citrine",
        [CITRINE_CHASSIS_BP_ID]: "Citrine",
        [CITRINE_NEURO_BP_ID]: "Citrine",
        [CITRINE_SYSTEMS_BP_ID]: "Citrine",
        [CITRINE_CHASSIS_ID]: "Citrine",
        [CITRINE_NEURO_ID]: "Citrine",
        [CITRINE_SYSTEMS_ID]: "Citrine",
        [BELRIC_ID]: "Belric_Crystal_Fragment",
        [RANIA_ID]: "Rania_Crystal_Fragment",
        [OROKIN_CELL_ID]: "Orokin_Cell",
        [BRATON_ID]: "Braton",
        [BRATON_PRIME_ID]: "Braton_Prime",
        [BRATON_PRIME_BARREL_ID]: "Braton_Prime",
        [LITH_T4_RELIC_ID]: "Lith_T4",
        [AXI_A1_VAULTED_RELIC_ID]: "Axi_A1",
        [KUVA_ID]: "Kuva",
        [RIVEN_SLIVER_ID]: "Riven_Sliver",
        [LARGE_ENERGY_RESTORE_ID]: "Squad_Energy_Restore",
        [LARGE_ENERGY_RESTORE_BP_ID]: "Squad_Energy_Restore",
        [BROKEN_WAR_ID]: "Broken_War",
        [CONDITION_OVERLOAD_ID]: "Condition_Overload",
        [UNPUBLISHED_CACHE_ITEM_ID]: "Scuttler_Husk",
        [OSTRON_LENS_ID]: "Focus_Lens",
        [EXCALIBUR_PRIME_ID]: "Excalibur_Prime",
        [SCARLET_SPEAR_EMBLEM_ID]: "Operation:_Scarlet_Spear",
        [PRIMED_CONTINUITY_ID]: "Primed_Continuity",
    };

    const normalizedRoutes: AcquisitionRoute[] = [
        // 1. Judgement Points: 3 Rathuum arenas (0->10, 10->15, 15->25)
        makeRoute({
            id: "route:judgement-points/sedna-nakki",
            rewardItemId: JUDGEMENT_POINTS_ID,
            aliasLabel: "Judgement Points",
            wikiSlug: "Rathuum",
            locator: "Sedna / Nakki (Arena)",
            includeOfficialDropTable: false,
            sourceId: "data:node/sedna/nakki",
            sourceKind: "mission",
            context: { nodeId: "data:node/sedna/nakki", locationLabel: "Nakki, Sedna", gameMode: "Arena" },
            quantityMin: 10,
            quantityMax: 10,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "node", id: "junction_sedna_eris" }],
            availability: "available",
            repeatability: "repeatable",
        }),
        makeRoute({
            id: "route:judgement-points/sedna-yam",
            rewardItemId: JUDGEMENT_POINTS_ID,
            aliasLabel: "Judgement Points",
            wikiSlug: "Rathuum",
            locator: "Sedna / Yam (Arena)",
            includeOfficialDropTable: false,
            sourceId: "data:node/sedna/yam",
            sourceKind: "mission",
            context: { nodeId: "data:node/sedna/yam", locationLabel: "Yam, Sedna", gameMode: "Arena" },
            quantityMin: 15,
            quantityMax: 15,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "node", id: "junction_sedna_eris" },
                { kind: "item-balance", id: JUDGEMENT_POINTS_ID, minimum: 10 },
            ],
            availability: "available",
            repeatability: "repeatable",
        }),
        makeRoute({
            id: "route:judgement-points/sedna-vodyanoi",
            rewardItemId: JUDGEMENT_POINTS_ID,
            aliasLabel: "Judgement Points",
            wikiSlug: "Rathuum",
            locator: "Sedna / Vodyanoi (Arena)",
            includeOfficialDropTable: false,
            sourceId: "data:node/sedna/vodyanoi",
            sourceKind: "mission",
            context: { nodeId: "data:node/sedna/vodyanoi", locationLabel: "Vodyanoi, Sedna", gameMode: "Arena" },
            quantityMin: 25,
            quantityMax: 25,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "node", id: "junction_sedna_eris" },
                { kind: "item-balance", id: JUDGEMENT_POINTS_ID, minimum: 15 },
            ],
            availability: "available",
            repeatability: "repeatable",
        }),
        // Merrow Saryn Systems BP (25 held, 12 consumed)
        makeRoute({
            id: "route:merrow/saryn-systems-bp",
            rewardItemId: SARYN_SYSTEMS_BP_ID,
            aliasLabel: "Saryn Systems Blueprint",
            wikiSlug: "Saryn",
            locator: "Missions › Sedna/Merrow (Assassination) › Saryn Systems Blueprint",
            sourceId: "data:node/sedna/merrow",
            sourceKind: "mission",
            context: {
                nodeId: "data:node/sedna/merrow",
                locationLabel: "Merrow, Sedna",
                gameMode: "Assassination",
                stageLabel: "Completion",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.2256, semantics: "table-slot" },
            inputDisposition: "known",
            inputs: [{ itemId: JUDGEMENT_POINTS_ID, count: 12 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "node", id: "junction_sedna_eris" },
                { kind: "item-balance", id: JUDGEMENT_POINTS_ID, minimum: 25 },
            ],
            availability: "available",
            repeatability: "repeatable",
        }),
        // 2. Citrine finished Warframe Market + Bundle, plus 4 Blueprints (Tyana Pass + Otak) & Fragments
        makeRoute({
            id: "route:market-platinum/citrine-standalone",
            rewardItemId: CITRINE_ID,
            aliasLabel: "Citrine",
            wikiSlug: "Citrine",
            locator: "Update 32.3 › Market",
            includeOfficialDropTable: false,
            sourceId: "data:market/platinum",
            sourceKind: "market",
            context: { locationLabel: "In-Game Market", variant: "Standalone Warframe" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:platinum", amount: 325 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        makeRoute({
            id: "route:market-bundle/crystal-bastion-collection-citrine",
            rewardItemId: CITRINE_ID,
            aliasLabel: "Citrine",
            wikiSlug: "Citrine",
            locator: "Update 32.3 › Crystal Bastion Collection",
            includeOfficialDropTable: false,
            sourceId: "data:market/platinum",
            sourceKind: "market",
            context: { locationLabel: "In-Game Market", variant: "Crystal Bastion Collection" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:platinum", amount: 740 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        makeRoute({
            id: "route:tyana-pass/citrine-bp",
            rewardItemId: CITRINE_BP_ID,
            aliasLabel: "Citrine Blueprint",
            wikiSlug: "Citrine",
            locator: "Missions › Mars/Tyana Pass (Defense) › Rotation C › Citrine Blueprint",
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense", rotation: "C" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0862, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
            disagreements: [{
                field: "chance",
                acceptedValue: "8.62%",
                acceptedAuthority: "DE drop table (16 December, 2026)",
                competingValue: "9.30%",
                competingSources: ["Warframe Wiki", "Fandom archive"],
                rationale: "Prefer current official DE PC drop table over legacy rounded wiki tables.",
                reviewedDate: "2026-12-22",
            }],
        }),
        makeRoute({
            id: "route:otak/citrine-bp",
            rewardItemId: CITRINE_BP_ID,
            aliasLabel: "Citrine Blueprint",
            wikiSlug: "Citrine",
            locator: "Update 32.3 › Otak Unearthed Citrine",
            includeOfficialDropTable: false,
            sourceId: "data:vendor/deimos/otak",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/otak", locationLabel: "Necralisk, Deimos", variant: "Unearthed Citrine" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [
                { itemId: BELRIC_ID, count: 500 },
                { itemId: RANIA_ID, count: 500 },
            ],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:tyana-pass/citrine-chassis-bp",
            rewardItemId: CITRINE_CHASSIS_BP_ID,
            aliasLabel: "Citrine Chassis Blueprint",
            wikiSlug: "Citrine",
            locator: "Missions › Mars/Tyana Pass (Defense) › Rotation C › Citrine Chassis Blueprint",
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense", rotation: "C" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0565, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:otak/citrine-chassis-bp",
            rewardItemId: CITRINE_CHASSIS_BP_ID,
            aliasLabel: "Citrine Chassis Blueprint",
            wikiSlug: "Citrine",
            locator: "Update 32.3 › Otak Unearthed Citrine",
            includeOfficialDropTable: false,
            sourceId: "data:vendor/deimos/otak",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/otak", locationLabel: "Necralisk, Deimos", variant: "Unearthed Citrine" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [
                { itemId: BELRIC_ID, count: 350 },
                { itemId: RANIA_ID, count: 350 },
            ],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:tyana-pass/citrine-neuro-bp",
            rewardItemId: CITRINE_NEURO_BP_ID,
            aliasLabel: "Citrine Neuroptics Blueprint",
            wikiSlug: "Citrine",
            locator: "Missions › Mars/Tyana Pass (Defense) › Rotation C › Citrine Neuroptics Blueprint",
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense", rotation: "C" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0565, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:otak/citrine-neuro-bp",
            rewardItemId: CITRINE_NEURO_BP_ID,
            aliasLabel: "Citrine Neuroptics Blueprint",
            wikiSlug: "Citrine",
            locator: "Update 32.3 › Otak Unearthed Citrine",
            includeOfficialDropTable: false,
            sourceId: "data:vendor/deimos/otak",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/otak", locationLabel: "Necralisk, Deimos", variant: "Unearthed Citrine" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [
                { itemId: BELRIC_ID, count: 350 },
                { itemId: RANIA_ID, count: 350 },
            ],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:tyana-pass/citrine-systems-bp",
            rewardItemId: CITRINE_SYSTEMS_BP_ID,
            aliasLabel: "Citrine Systems Blueprint",
            wikiSlug: "Citrine",
            locator: "Missions › Mars/Tyana Pass (Defense) › Rotation C › Citrine Systems Blueprint",
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense", rotation: "C" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0565, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:otak/citrine-systems-bp",
            rewardItemId: CITRINE_SYSTEMS_BP_ID,
            aliasLabel: "Citrine Systems Blueprint",
            wikiSlug: "Citrine",
            locator: "Update 32.3 › Otak Unearthed Citrine",
            includeOfficialDropTable: false,
            sourceId: "data:vendor/deimos/otak",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/otak", locationLabel: "Necralisk, Deimos", variant: "Unearthed Citrine" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [
                { itemId: BELRIC_ID, count: 300 },
                { itemId: RANIA_ID, count: 350 },
            ],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "heart_of_deimos" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:tyana-pass/belric-crystal",
            rewardItemId: BELRIC_ID,
            aliasLabel: "Belric Crystal Fragment",
            wikiSlug: "Belric_Crystal_Fragment",
            locator: "Update 32.3 › Tyana Pass",
            includeOfficialDropTable: false,
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense" },
            quantityMin: 5,
            quantityMax: 5,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        makeRoute({
            id: "route:tyana-pass/rania-crystal",
            rewardItemId: RANIA_ID,
            aliasLabel: "Rania Crystal Fragment",
            wikiSlug: "Rania_Crystal_Fragment",
            locator: "Update 32.3 › Tyana Pass",
            includeOfficialDropTable: false,
            sourceId: "data:node/mars/tyana-pass",
            sourceKind: "mission",
            context: { nodeId: "data:node/mars/tyana-pass", locationLabel: "Mars / Tyana Pass", gameMode: "Mirror Defense" },
            quantityMin: 5,
            quantityMax: 5,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        // 3. Orokin Cell: 2 distinct mission nodes (common boss + less common regional survival, grouped in regional UI)
        makeRoute({
            id: "route:orokin-cell/saturn-tethys",
            rewardItemId: OROKIN_CELL_ID,
            aliasLabel: "Orokin Cell",
            wikiSlug: "Orokin_Cell",
            locator: "Resource Drops › General Sargas Ruk",
            sourceId: "data:node/saturn/tethys",
            sourceKind: "mission",
            context: { nodeId: "data:node/saturn/tethys", locationLabel: "Saturn", gameMode: "Assassination" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.5, semantics: "independent-roll" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            evidence: [
                ...makeVerifiedEvidence("Orokin_Cell", "Resource Drops › General Sargas Ruk"),
                {
                    source: "warframe-wiki",
                    dataset: "Warframe Wiki: Region Resource",
                    sourceUrl: "https://wiki.warframe.com/w/Orokin_Cell?oldid=2814551",
                    sourceRevision: WF_WIKI_REV,
                    retrievedAt: NOW_ISO,
                    locator: "Orokin_Cell#Locations",
                    authorityLabel: "Warframe Wiki",
                    confidence: "verified",
                },
            ],
        }),
        makeRoute({
            id: "route:orokin-cell/saturn-piscinas",
            rewardItemId: OROKIN_CELL_ID,
            aliasLabel: "Orokin Cell",
            wikiSlug: "Orokin_Cell",
            locator: "Resource Drops › Saturn Survival",
            sourceId: "data:node/saturn/piscinas",
            sourceKind: "mission",
            context: { nodeId: "data:node/saturn/piscinas", locationLabel: "Saturn", gameMode: "Survival" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.5, semantics: "independent-roll" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            evidence: [
                ...makeVerifiedEvidence("Orokin_Cell", "Resource Drops › Saturn Survival"),
                {
                    source: "warframe-wiki",
                    dataset: "Warframe Wiki: Region Resource",
                    sourceUrl: "https://wiki.warframe.com/w/Orokin_Cell?oldid=2814551",
                    sourceRevision: WF_WIKI_REV,
                    retrievedAt: NOW_ISO,
                    locator: "Orokin_Cell#Locations",
                    authorityLabel: "Warframe Wiki",
                    confidence: "verified",
                },
            ],
        }),
        // 4. Braton vs Braton Prime + all 4 Lith T4 refinements + owned vaulted Axi A1 opening
        makeRoute({
            id: "route:market-credits/braton",
            rewardItemId: BRATON_ID,
            aliasLabel: "Braton",
            wikiSlug: "Braton",
            locator: "Market › Credits",
            includeOfficialDropTable: false,
            sourceId: "data:market/credits",
            sourceKind: "market",
            context: { locationLabel: "In-Game Market" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 25000 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        makeRoute({
            id: "route:relic-lith-t4/braton-prime-barrel-intact",
            rewardItemId: BRATON_PRIME_BARREL_ID,
            aliasLabel: "Braton Prime Barrel",
            wikiSlug: "Braton_Prime",
            locator: "Relics › Lith T4 Relic (Intact)",
            sourceId: "data:relic/lith/t4",
            sourceKind: "relic",
            context: { baseRelicId: LITH_T4_RELIC_ID, refinement: "intact", variant: "Lith T4 Intact" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.2533, semantics: "table-slot" },
            inputDisposition: "known",
            inputs: [{ itemId: LITH_T4_RELIC_ID, count: 1 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:relic-lith-t4/braton-prime-barrel-exceptional",
            rewardItemId: BRATON_PRIME_BARREL_ID,
            aliasLabel: "Braton Prime Barrel",
            wikiSlug: "Braton_Prime",
            locator: "Relics › Lith T4 Relic (Exceptional)",
            sourceId: "data:relic/lith/t4",
            sourceKind: "relic",
            context: { baseRelicId: LITH_T4_RELIC_ID, refinement: "exceptional", variant: "Lith T4 Exceptional" },
            quantityMin: 1,
            quantityMax: 1,
            refinementCostFromIntact: 25,
            chance: { kind: "known", value: 0.2333, semantics: "table-slot" },
            inputDisposition: "known",
            inputs: [{ itemId: LITH_T4_RELIC_ID, count: 1 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:relic-lith-t4/braton-prime-barrel-flawless",
            rewardItemId: BRATON_PRIME_BARREL_ID,
            aliasLabel: "Braton Prime Barrel",
            wikiSlug: "Braton_Prime",
            locator: "Relics › Lith T4 Relic (Flawless)",
            sourceId: "data:relic/lith/t4",
            sourceKind: "relic",
            context: { baseRelicId: LITH_T4_RELIC_ID, refinement: "flawless", variant: "Lith T4 Flawless" },
            quantityMin: 1,
            quantityMax: 1,
            refinementCostFromIntact: 50,
            chance: { kind: "known", value: 0.2, semantics: "table-slot" },
            inputDisposition: "known",
            inputs: [{ itemId: LITH_T4_RELIC_ID, count: 1 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
            availability: "available",
        }),
        makeRoute({
            id: "route:relic-lith-t4/braton-prime-barrel-radiant",
            rewardItemId: BRATON_PRIME_BARREL_ID,
            aliasLabel: "Braton Prime Barrel",
            wikiSlug: "Braton_Prime",
            locator: "Relics › Lith T4 Relic (Radiant)",
            sourceId: "data:relic/lith/t4",
            sourceKind: "relic",
            context: { baseRelicId: LITH_T4_RELIC_ID, refinement: "radiant", variant: "Lith T4 Radiant" },
            quantityMin: 1,
            quantityMax: 1,
            refinementCostFromIntact: 100,
            chance: { kind: "known", value: 0.1667, semantics: "table-slot" },
            inputDisposition: "known",
            inputs: [{ itemId: LITH_T4_RELIC_ID, count: 1 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
            availability: "available",
        }),
        // Owned vaulted Axi A1 opening route + Lith T4 unvaulted mission drop + Axi A1 vaulted mission drop
        makeRoute({
            id: "route:relic-axi-a1/braton-prime-barrel-intact",
            rewardItemId: BRATON_PRIME_BARREL_ID,
            aliasLabel: "Braton Prime Barrel",
            wikiSlug: "Braton_Prime",
            locator: "Relics › Axi A1 Relic (Intact)",
            sourceId: "data:relic/axi/a1",
            sourceKind: "relic",
            context: { baseRelicId: AXI_A1_VAULTED_RELIC_ID, refinement: "intact", variant: "Axi A1 Intact" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.2533, semantics: "table-slot" },
            inputDisposition: "known",
            inputs: [{ itemId: AXI_A1_VAULTED_RELIC_ID, count: 1 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity/void-fissure" }],
            availability: "temporarily-unavailable",
        }),
        makeRoute({
            id: "route:mission/void-hepit-lith-t4",
            rewardItemId: LITH_T4_RELIC_ID,
            aliasLabel: "Lith T4 Relic",
            wikiSlug: "Lith_T4",
            locator: "Missions › Void/Hepit (Capture) › Lith T4 Relic",
            sourceId: "data:node/void/hepit",
            sourceKind: "mission",
            context: { nodeId: "data:node/void/hepit", locationLabel: "Hepit, Void", gameMode: "Capture" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.1429, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        makeRoute({
            id: "route:mission/pluto-hieracon-axi-a1-vaulted",
            rewardItemId: AXI_A1_VAULTED_RELIC_ID,
            aliasLabel: "Axi A1 Relic",
            wikiSlug: "Axi_A1",
            locator: "Historical › Pluto/Hieracon (Excavation)",
            includeOfficialDropTable: false,
            sourceId: "data:node/pluto/hieracon",
            sourceKind: "mission",
            context: { nodeId: "data:node/pluto/hieracon", locationLabel: "Hieracon, Pluto", gameMode: "Excavation", rotation: "C" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.0833, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "retired",
        }),
        // 5. Multi-offer vendor (Palladino selling Kuva via 2 distinct currencies: Riven Sliver vs Nightwave Cred)
        makeRoute({
            id: "route:palladino/kuva-riven-sliver",
            rewardItemId: KUVA_ID,
            aliasLabel: "Kuva",
            wikiSlug: "Kuva",
            locator: "Palladino › Riven Sliver Exchange",
            includeOfficialDropTable: false,
            sourceId: "data:vendor/iron-wake/palladino",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/iron-wake/palladino", locationLabel: "Iron Wake, Earth", variant: "Palladino (Riven Slivers)" },
            quantityMin: 35000,
            quantityMax: 35000,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known",
            inputs: [{ itemId: RIVEN_SLIVER_ID, count: 10 }],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            repeatability: "weekly",
        }),
        makeRoute({
            id: "route:palladino/kuva-nightwave-cred",
            rewardItemId: KUVA_ID,
            aliasLabel: "Kuva",
            wikiSlug: "Kuva",
            locator: "Palladino › Cred Exchange",
            includeOfficialDropTable: false,
            sourceId: "data:vendor/iron-wake/palladino",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/iron-wake/palladino", locationLabel: "Iron Wake, Earth", variant: "Palladino (Nightwave Cred)" },
            quantityMin: 10000,
            quantityMax: 10000,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            repeatability: "weekly",
        }),
        makeRoute({
            id: "route:eximus/riven-sliver",
            rewardItemId: RIVEN_SLIVER_ID,
            aliasLabel: "Riven Sliver",
            wikiSlug: "Riven_Sliver",
            locator: "Additional Item Drops › Eximus",
            sourceId: "data:additionalitembyavatar/eximus",
            sourceKind: "enemy",
            context: { enemyId: "data:additionalitembyavatar/eximus", locationLabel: "Eximus Units" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.02, semantics: "independent-roll" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        // 6. Reusable blueprint replication
        makeRoute({
            id: "route:clan/large-energy-restore-100-bp",
            rewardItemId: LARGE_ENERGY_RESTORE_BP_ID,
            aliasLabel: "100x Squad Energy Restore (Large) Blueprint",
            wikiSlug: "Squad_Energy_Restore",
            locator: "Energy Lab › Research",
            includeOfficialDropTable: false,
            sourceId: "data:clan/energy-lab",
            sourceKind: "clan",
            context: { locationLabel: "Clan Dojo Energy Lab" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 250000 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "clan-research", id: "clan_research_energy_restore_100" }],
            availability: "available",
        }),
        // 7. One-time quest grant (Broken War)
        makeRoute({
            id: "route:quest/second-dream-broken-war",
            rewardItemId: BROKEN_WAR_ID,
            aliasLabel: "Broken War",
            wikiSlug: "Broken_War",
            locator: "The Second Dream › Completion Reward",
            includeOfficialDropTable: false,
            sourceId: "data:quest/the-second-dream",
            sourceKind: "quest",
            context: { locationLabel: "The Second Dream", availabilityWindow: "One-time quest completion" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "the_second_dream" }],
            availability: "available",
            repeatability: "one-time",
        }),
        // 8. Conditional enemy drop (Condition Overload: 3% trigger * 2% table slot)
        makeRoute({
            id: "route:enemy/drekar-butcher-condition-overload",
            rewardItemId: CONDITION_OVERLOAD_ID,
            aliasLabel: "Condition Overload",
            wikiSlug: "Condition_Overload",
            locator: "Mod Drops by Source › Drekar Butcher",
            sourceId: "data:enemymod/drekar-butcher",
            sourceKind: "enemy",
            context: { enemyId: "data:enemymod/drekar-butcher", locationLabel: "Drekar Butcher" },
            quantityMin: 1,
            quantityMax: 1,
            chance: {
                kind: "conditional",
                value: 0.02,
                semantics: "table-slot",
                condition: "Drekar Butcher mod drop table",
                trigger: { kind: "known", value: 0.03, semantics: "independent-roll" },
            },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        // 9. Genuinely unpublished container rate (chance.kind === "unknown", reasonCode === "not-published")
        makeRoute({
            id: "route:container/scuttler-husk",
            rewardItemId: UNPUBLISHED_CACHE_ITEM_ID,
            aliasLabel: "Scuttler Husk",
            wikiSlug: "Scuttler_Husk",
            locator: "Scuttler Husk › Container Drops",
            includeOfficialDropTable: false,
            sourceId: "data:activity/tau/fornax-resources",
            sourceKind: "mission",
            context: { locationLabel: "Tau Fornax Containers" },
            quantityMin: 1,
            quantityMax: 2,
            chance: {
                kind: "unknown",
                reason: "Digital Extremes does not publish per-container spawn weights for Scuttler Husk.",
                reasonCode: "not-published",
            },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        // 10. Two distinct identical-looking reward slots in the same Cetus Bounty Stage 2 pool
        makeRoute({
            id: "route:bounty/cetus-ostron-lens-slot-0",
            rewardItemId: OSTRON_LENS_ID,
            aliasLabel: "Ostron Lens",
            wikiSlug: "Focus_Lens",
            locator: "Cetus Bounty Rewards › Level 20-40 › Stage 2 (Slot 1)",
            sourceId: "data:bounty/cetus/level-20-40-cetus-bounty",
            sourceKind: "mission",
            context: {
                tableId: "cetus-20-40-stage-2-slot-0",
                bountyTier: "Level 20–40",
                bountyStage: 2,
                stageLabel: "Stage 2",
                rotation: "A",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.125, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        makeRoute({
            id: "route:bounty/cetus-ostron-lens-slot-1",
            rewardItemId: OSTRON_LENS_ID,
            aliasLabel: "Ostron Lens",
            wikiSlug: "Focus_Lens",
            locator: "Cetus Bounty Rewards › Level 20-40 › Stage 2 (Slot 2)",
            sourceId: "data:bounty/cetus/level-20-40-cetus-bounty",
            sourceKind: "mission",
            context: {
                tableId: "cetus-20-40-stage-2-slot-1",
                bountyTier: "Level 20–40",
                bountyStage: 2,
                stageLabel: "Stage 2",
                rotation: "A",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 0.125, semantics: "table-slot" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
        }),
        // 11. Expired event route (Scarlet Spear) — historical / retired
        makeRoute({
            id: "route:event/scarlet-spear-emblem",
            rewardItemId: SCARLET_SPEAR_EMBLEM_ID,
            aliasLabel: "Scarlet Spear Emblem",
            wikiSlug: "Operation:_Scarlet_Spear",
            locator: "Operation: Scarlet Spear › Little Duck",
            includeOfficialDropTable: false,
            sourceId: "data:event/scarlet-spear",
            sourceKind: "event",
            context: { isEvent: true, locationLabel: "Flotilla Relay", availabilityWindow: "Ended April 2020" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 5000 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "retired",
            repeatability: "event-limited",
        }),
        // 12. Rotating Baro Ki'Teer vendor route (temporarily-unavailable while Baro is away)
        makeRoute({
            id: "route:baro/primed-continuity",
            rewardItemId: PRIMED_CONTINUITY_ID,
            aliasLabel: "Primed Continuity",
            wikiSlug: "Primed_Continuity",
            locator: "Baro Ki'Teer › Offerings",
            includeOfficialDropTable: false,
            sourceId: "data:baro/void-trader",
            sourceKind: "vendor",
            context: { vendorId: "data:baro/void-trader", locationLabel: "Tenno Relay", availabilityWindow: "Baro Ki'Teer rotation" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 100000 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "temporarily-unavailable",
        }),
    ];

    const sectionForRouteId: Record<string, { dataset: string; section: string; poolKey?: string; triggerChance?: number; isExpiredEvent?: boolean }> = {
        "route:merrow/saryn-systems-bp": { dataset: "official_drop_tables", section: "Missions" },
        "route:tyana-pass/citrine-bp": { dataset: "official_drop_tables", section: "Missions" },
        "route:tyana-pass/citrine-chassis-bp": { dataset: "official_drop_tables", section: "Missions" },
        "route:tyana-pass/citrine-neuro-bp": { dataset: "official_drop_tables", section: "Missions" },
        "route:tyana-pass/citrine-systems-bp": { dataset: "official_drop_tables", section: "Missions" },
        "route:orokin-cell/saturn-tethys": { dataset: "official_drop_tables", section: "Resource Drops by Source" },
        "route:orokin-cell/saturn-piscinas": { dataset: "official_drop_tables", section: "Dynamic Location Rewards" },
        "route:relic-lith-t4/braton-prime-barrel-intact": { dataset: "official_drop_tables", section: "Relics" },
        "route:relic-lith-t4/braton-prime-barrel-exceptional": { dataset: "official_drop_tables", section: "Relics" },
        "route:relic-lith-t4/braton-prime-barrel-flawless": { dataset: "official_drop_tables", section: "Relics" },
        "route:relic-lith-t4/braton-prime-barrel-radiant": { dataset: "official_drop_tables", section: "Relics" },
        "route:relic-axi-a1/braton-prime-barrel-intact": { dataset: "official_drop_tables", section: "Relics" },
        "route:mission/void-hepit-lith-t4": { dataset: "official_drop_tables", section: "Keys" },
        "route:eximus/riven-sliver": { dataset: "official_drop_tables", section: "Sorties" },
        "route:enemy/drekar-butcher-condition-overload": {
            dataset: "official_drop_tables",
            section: "Mod Drops by Source",
            triggerChance: 0.03,
        },
        "route:bounty/cetus-ostron-lens-slot-0": {
            dataset: "official_drop_tables",
            section: "Cetus Bounty Rewards",
            poolKey: "cetus-20-40-stage-2-ostron-lens",
        },
        "route:bounty/cetus-ostron-lens-slot-1": {
            dataset: "official_drop_tables",
            section: "Cetus Bounty Rewards",
            poolKey: "cetus-20-40-stage-2-ostron-lens",
        },
        "route:event/scarlet-spear-emblem": {
            dataset: "wiki_events",
            section: "Events",
            isExpiredEvent: true,
        },
    };

    const independentOpportunities: ExpectedIndependentOpportunity[] = normalizedRoutes.map((route, idx) => {
        const meta = sectionForRouteId[route.id] ?? { dataset: "public_export_regions", section: "Export" };
        const balanceReqs = route.prerequisites
            .filter((p) => p.kind === "item-balance" && p.minimum != null && p.minimum > 0)
            .map((p) => ({ itemId: p.id, minimum: p.minimum! }));
        return {
            opportunityId: `opp:${idx}:${route.id}`,
            canonicalId: route.rewardItemId,
            rawLabel: route.rewardAlias.value,
            aliases: route.rewardItemId === JUDGEMENT_POINTS_ID ? ["currency:judgement-points"] : [],
            resolutionStatus: "resolved_exact",
            dataset: meta.dataset,
            section: meta.section,
            sourceId: route.sourceId,
            sourceKind: route.sourceKind,
            rotation: route.context.rotation,
            bountyStage: route.context.bountyStage,
            stageLabel: route.context.stageLabel,
            gameMode: route.context.gameMode,
            refinement: route.context.refinement,
            poolKey: meta.poolKey,
            slotIndex: idx,
            quantityMin: route.quantityMin,
            quantityMax: route.quantityMax,
            chance: route.chance.kind === "known" || route.chance.kind === "conditional" ? route.chance.value : null,
            triggerChance: meta.triggerChance ?? null,
            costs: structuredClone(route.costs),
            inputs: structuredClone(route.inputs),
            balanceRequirements: balanceReqs.length > 0 ? balanceReqs : undefined,
            availability: route.availability,
            repeatability: route.repeatability,
            isExpiredEvent: meta.isExpiredEvent,
        };
    });

    const sourceCheckLedger: SourceCheckLedgerRecord[] = [];
    for (const entry of canonicalEntries) {
        const slug = wikiSlugByItemId[entry.canonicalId] ?? "Warframes";
        const providers: Array<{ provider: MandatoryOnlineProvider; url: string; rev: string }> = [
            { provider: "de_official", url: "https://www.warframe.com/droptables", rev: DE_REV },
            { provider: "warframe_wiki", url: `https://wiki.warframe.com/w/${slug}?oldid=2814551`, rev: WF_WIKI_REV },
            { provider: "fandom_wiki", url: `https://warframe.fandom.com/wiki/${slug}?oldid=2697818`, rev: FANDOM_REV },
        ];
        for (const p of providers) {
            sourceCheckLedger.push({
                checkId: `check:${entry.canonicalId}:${p.provider}`,
                entryId: entry.canonicalId,
                provider: p.provider,
                url: p.url,
                finalUrl: p.url,
                sourceRevision: p.rev,
                retrievedAtUtc: NOW_ISO,
                locator: `${slug}#Acquisition`,
                status: p.provider === "de_official" && entry.canonicalId === EXCALIBUR_PRIME_ID ? "outside_scope" : "supports",
                httpStatus: 200,
                extractedFacts: [`Verified ${entry.displayName} via ${p.provider}`],
            });
        }
    }

    const expectedRecipes = [
        {
            id: "recipe:citrine",
            outputItemId: CITRINE_ID,
            outputQuantity: 1,
            ingredients: [
                { itemId: CITRINE_CHASSIS_ID, count: 1 },
                { itemId: CITRINE_NEURO_ID, count: 1 },
                { itemId: CITRINE_SYSTEMS_ID, count: 1 },
                { itemId: OROKIN_CELL_ID, count: 3 },
            ],
            blueprints: [{ itemId: CITRINE_BP_ID, count: 1, consumption: "consumed" as const }],
            buildCredits: 25000,
            buildTimeSeconds: 259200,
        },
        {
            id: "recipe:citrine-chassis",
            outputItemId: CITRINE_CHASSIS_ID,
            outputQuantity: 1,
            ingredients: [{ itemId: OROKIN_CELL_ID, count: 1 }],
            blueprints: [{ itemId: CITRINE_CHASSIS_BP_ID, count: 1, consumption: "consumed" as const }],
            buildCredits: 15000,
            buildTimeSeconds: 43200,
        },
        {
            id: "recipe:citrine-neuro",
            outputItemId: CITRINE_NEURO_ID,
            outputQuantity: 1,
            ingredients: [{ itemId: OROKIN_CELL_ID, count: 1 }],
            blueprints: [{ itemId: CITRINE_NEURO_BP_ID, count: 1, consumption: "consumed" as const }],
            buildCredits: 15000,
            buildTimeSeconds: 43200,
        },
        {
            id: "recipe:citrine-systems",
            outputItemId: CITRINE_SYSTEMS_ID,
            outputQuantity: 1,
            ingredients: [{ itemId: OROKIN_CELL_ID, count: 1 }],
            blueprints: [{ itemId: CITRINE_SYSTEMS_BP_ID, count: 1, consumption: "consumed" as const }],
            buildCredits: 15000,
            buildTimeSeconds: 43200,
        },
        {
            id: "recipe:braton-prime",
            outputItemId: BRATON_PRIME_ID,
            outputQuantity: 1,
            ingredients: [
                { itemId: BRATON_PRIME_BARREL_ID, count: 1 },
                { itemId: OROKIN_CELL_ID, count: 10 },
            ],
            blueprints: [],
            buildCredits: 25000,
            buildTimeSeconds: 43200,
        },
        {
            id: "recipe:large-energy-restore-100",
            outputItemId: LARGE_ENERGY_RESTORE_ID,
            outputQuantity: 100,
            ingredients: [{ itemId: OROKIN_CELL_ID, count: 1 }],
            blueprints: [{ itemId: LARGE_ENERGY_RESTORE_BP_ID, count: 1, consumption: "reusable" as const }],
            buildCredits: 9000,
            buildTimeSeconds: 60,
        },
    ];

    const recipesByOutput: AcquisitionVerificationCandidateBundle["recipesByOutput"] = {};
    for (const r of expectedRecipes) {
        recipesByOutput[r.outputItemId] = [structuredClone(r)];
    }

    const sharedPlannerInput = {
        goals: [
            { id: "goal-citrine", itemId: CITRINE_ID, quantity: 1 },
            { id: "goal-braton-prime", itemId: BRATON_PRIME_ID, quantity: 1 },
        ],
        items: {
            [CITRINE_ID]: { itemId: CITRINE_ID, name: "Citrine", acquisitions: [] },
            [BRATON_PRIME_ID]: { itemId: BRATON_PRIME_ID, name: "Braton Prime", acquisitions: [] },
            [CITRINE_BP_ID]: {
                itemId: CITRINE_BP_ID,
                name: "Citrine Blueprint",
                isBlueprint: true,
                acquisitions: [{ sourceId: "data:node/mars/tyana-pass", label: "Tyana Pass", state: "available" as const, availability: "permanent" as const }],
            },
            [CITRINE_CHASSIS_BP_ID]: {
                itemId: CITRINE_CHASSIS_BP_ID,
                name: "Citrine Chassis Blueprint",
                isBlueprint: true,
                acquisitions: [{ sourceId: "data:node/mars/tyana-pass", label: "Tyana Pass", state: "available" as const, availability: "permanent" as const }],
            },
            [CITRINE_NEURO_BP_ID]: {
                itemId: CITRINE_NEURO_BP_ID,
                name: "Citrine Neuroptics Blueprint",
                isBlueprint: true,
                acquisitions: [{ sourceId: "data:node/mars/tyana-pass", label: "Tyana Pass", state: "available" as const, availability: "permanent" as const }],
            },
            [CITRINE_SYSTEMS_BP_ID]: {
                itemId: CITRINE_SYSTEMS_BP_ID,
                name: "Citrine Systems Blueprint",
                isBlueprint: true,
                acquisitions: [{ sourceId: "data:node/mars/tyana-pass", label: "Tyana Pass", state: "available" as const, availability: "permanent" as const }],
            },
            [BRATON_PRIME_BARREL_ID]: {
                itemId: BRATON_PRIME_BARREL_ID,
                name: "Braton Prime Barrel",
                acquisitions: [{ sourceId: "data:relic/lith/t4", label: "Lith T4", state: "available" as const, availability: "permanent" as const }],
            },
            [OROKIN_CELL_ID]: {
                itemId: OROKIN_CELL_ID,
                name: "Orokin Cell",
                acquisitions: [{ sourceId: "data:node/saturn/tethys", label: "Saturn / Tethys", state: "available" as const, availability: "permanent" as const }],
            },
            [SCARLET_SPEAR_EMBLEM_ID]: {
                itemId: SCARLET_SPEAR_EMBLEM_ID,
                name: "Scarlet Spear Emblem",
                acquisitions: [{
                    sourceId: "data:event/scarlet-spear",
                    label: "Operation: Scarlet Spear",
                    state: "unavailable" as const,
                    availability: "retired" as const,
                }],
            },
        },
        recipesByOutput: structuredClone(recipesByOutput),
        inventory: {
            counts: { [OROKIN_CELL_ID]: 5 },
            credits: 40000,
            hasInventorySnapshot: true,
        },
        planPreferenceByItem: {
            [CITRINE_ID]: "craft" as const,
            [BRATON_PRIME_ID]: "craft" as const,
            [CITRINE_CHASSIS_ID]: "craft" as const,
            [CITRINE_NEURO_ID]: "craft" as const,
            [CITRINE_SYSTEMS_ID]: "craft" as const,
        },
    };

    return {
        candidateRevision: "feat/verify-all-acquisitions-test",
        corpusLock: {
            releaseTag: "acquisition-research-corpus-v1",
            merkleSha256: "66b88554dcb937df4388722686bade5bc888f8fd8217bf15b593a146c6f2ceb5",
            deDropTablesSha256: "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb",
            dePublishedDate: "16 December, 2026",
            validSourceRevisions: {
                de_official: [DE_REV],
                warframe_wiki: [WF_WIKI_REV],
                fandom_wiki: [FANDOM_REV],
            },
        },
        canonicalEntries,
        aliases: {
            "currency:judgement-points": JUDGEMENT_POINTS_ID,
        },
        expectedOfficialSections: [
            "Missions",
            "Relics",
            "Keys",
            "Dynamic Location Rewards",
            "Sorties",
            "Cetus Bounty Rewards",
            "Mod Drops by Source",
            "Resource Drops by Source",
        ],
        independentOpportunities,
        entryLedger: canonicalEntries.map((e) => ({
            canonicalId: e.canonicalId,
            displayName: e.displayName,
            scopeDecision: e.scopeDecision,
            verifiedCurrentMethodIds: normalizedRoutes.filter((r) => r.rewardItemId === e.canonicalId).map((r) => r.id),
            unresolvedWork: [],
        })),
        sourceCheckLedger,
        opportunityLedger: independentOpportunities.map((opp, idx) => ({
            opportunityId: opp.opportunityId,
            canonicalId: opp.canonicalId,
            routeId: normalizedRoutes[idx]!.id,
            sourceId: opp.sourceId,
            section: opp.section,
            rotation: opp.rotation,
            bountyStage: opp.bountyStage,
            stageLabel: opp.stageLabel,
            refinement: opp.refinement,
            poolKey: opp.poolKey,
            slotIndex: opp.slotIndex,
            outcome: opp.isExpiredEvent || opp.availability === "retired" ? "historical" : "accepted_current",
        })),
        decisionLedger: [
            {
                decisionId: "decision:citrine-bp-odds",
                targetId: CITRINE_BP_ID,
                decisionKind: "disagreement_resolution",
                justification: "Official DE PC drop table (16 December, 2026) lists 8.62% vs legacy 9.30% on Wiki/Fandom.",
                field: "chance",
                acceptedValue: "0.0862",
                competingSources: ["Warframe Wiki", "Fandom archive"],
            },
        ],
        verificationLedger: canonicalEntries.map((e) => ({
            entryId: e.canonicalId,
            expectedOpportunityIds: independentOpportunities.filter((o) => o.canonicalId === e.canonicalId).map((o) => o.opportunityId),
            shippedRouteIds: normalizedRoutes.filter((r) => r.rewardItemId === e.canonicalId).map((r) => r.id),
            renderedRouteIds: normalizedRoutes.filter((r) => r.rewardItemId === e.canonicalId).map((r) => r.id),
            missingOpportunityIds: [],
            extraRouteIds: [],
            unresolved: false,
        })),
        normalizedRoutes,
        bucketsByShard: buildBucketsFromRoutes(normalizedRoutes),
        recipesByOutput,
        expectedRecipes,
        dispositionsById: {
            [EXCALIBUR_PRIME_ID]: {
                status: "entitlement",
                label: "Founders Exclusive (Retired)",
                reason: "Excalibur Prime was permanently exclusive to the 2012–2013 Founders program and cannot be farmed or traded.",
                wikiUrl: "https://wiki.warframe.com/w/Excalibur_Prime?oldid=2814551",
                originalRoute: "Warframe Founders Program (Hunter tier and above)",
                changedIn: "November 1, 2013",
            },
        },
        remainingDispositions: [],
        plannerCheckInputs: [
            {
                label: "shared-orokin-cell-goals",
                input: sharedPlannerInput,
                forbiddenActionableRouteIds: ["data:event/scarlet-spear"],
            },
        ],
        vendorSynthesisChecks: [
            {
                catalogId: KUVA_ID,
                vendorId: "data:vendor/iron-wake/palladino",
                sourceId: "data:vendor/iron-wake/palladino",
                offers: [
                    {
                        offerId: "riven-sliver-offer",
                        quantity: 35000,
                        costs: [],
                        inputs: [{ itemId: RIVEN_SLIVER_ID, count: 10 }],
                    },
                    {
                        offerId: "nightwave-cred-offer",
                        quantity: 10000,
                        costs: [{ currencyId: "currency:nightwave-cred", amount: 50 }],
                        inputs: [],
                    },
                ],
            },
        ],
        relicStates: [
            {
                relicKey: "lith t4",
                relicCatalogIds: [LITH_T4_RELIC_ID],
                vaultStatus: "available",
                ownedCount: 1,
                hasActiveMissionDrop: true,
                nowMs: NOW_MS,
            },
            {
                relicKey: "axi a1",
                relicCatalogIds: [AXI_A1_VAULTED_RELIC_ID],
                vaultStatus: "vaulted",
                ownedCount: 2,
                hasActiveMissionDrop: false,
                nowMs: NOW_MS,
            },
        ],
        liveVendorStates: [
            {
                vendorId: "data:baro/void-trader",
                sourceId: "data:baro/void-trader",
                rewardItemIds: [PRIMED_CONTINUITY_ID],
                markedActive: false,
                snapshot: {
                    active: false,
                    activation: "2026-12-18T14:00:00.000Z",
                    expiry: "2026-12-20T14:00:00.000Z",
                    observedAt: "2026-12-22T17:55:00.000Z",
                },
                nowMs: NOW_MS,
            },
        ],
    };
}

describe("Baseline Candidate Verification", () => {
    it("passes verifyCompleteAcquisitionCandidate with 0 violations on the clean baseline bundle", async () => {
        const baseline = buildCleanBaselineBundle();
        const result = await verifyCompleteAcquisitionCandidate(baseline);
        expect(result.violations).toEqual([]);
        expect(result.ok).toBe(true);
    });
});

describe("Fault Class 1 — Removing one method from an otherwise valid multi-method item", () => {
    it("fails naming the exact missing node route when a less common mission node is removed while preserving another node", async () => {
        const mutated = buildCleanBaselineBundle();
        const removedRouteId = "route:orokin-cell/saturn-piscinas";
        mutated.normalizedRoutes = mutated.normalizedRoutes.filter((r) => r.id !== removedRouteId);
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    entityId: OROKIN_CELL_ID,
                    routeOrRowId: removedRouteId,
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the exact missing vendor offer when an alternative payment method is removed", async () => {
        const mutated = buildCleanBaselineBundle();
        const removedOtakId = "route:otak/citrine-bp";
        const removedPalladinoAltId = "route:palladino/kuva-nightwave-cred";
        mutated.normalizedRoutes = mutated.normalizedRoutes.filter(
            (r) => r.id !== removedOtakId && r.id !== removedPalladinoAltId,
        );
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.entityId === CITRINE_BP_ID && v.routeOrRowId === removedOtakId)).toBe(true);
        expect(failed.violations.some((v) => v.entityId === KUVA_ID && (v.routeOrRowId === removedPalladinoAltId || v.routeOrRowId?.includes("nightwave-cred-offer")))).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the exact missing refinement route when 1 of 4 relic refinements is removed", async () => {
        const mutated = buildCleanBaselineBundle();
        const removedRefinementRouteId = "route:relic-lith-t4/braton-prime-barrel-flawless";
        mutated.normalizedRoutes = mutated.normalizedRoutes.filter((r) => r.id !== removedRefinementRouteId);
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "missing_or_mismatched_relic_refinement_route",
                    entityId: BRATON_PRIME_BARREL_ID,
                    routeOrRowId: removedRefinementRouteId,
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 2 — Omitting a source section, zero-route entry, unmatched alias, stage drift, or duplicate replacement", () => {
    it("fails naming the omitted section when an entire official drop-table section is omitted", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.independentOpportunities = mutated.independentOpportunities.filter((o) => o.section !== "Sorties");

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "missing_official_source_section",
                    entityId: "section:Sorties",
                    routeOrRowId: "Sorties",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the missing canonical ID when an entry with no previous route is dropped", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.entryLedger = mutated.entryLedger.filter((e) => e.canonicalId !== EXCALIBUR_PRIME_ID);
        delete mutated.dispositionsById![EXCALIBUR_PRIME_ID];

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.entityId === EXCALIBUR_PRIME_ID && v.code === "missing_canonical_entry_in_ledger")).toBe(true);
        expect(failed.violations.some((v) => v.entityId === EXCALIBUR_PRIME_ID && v.code === "dropped_canonical_entry_without_coverage")).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the unmatched alias when an unresolved source alias is introduced", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.independentOpportunities.push({
            opportunityId: "opp:unmatched-geode-alias",
            canonicalId: null,
            rawLabel: "Geode Neuroptics BP (Typo Alias)",
            resolutionStatus: "unmatched_label",
            dataset: "official_drop_tables",
            section: "Missions",
            sourceId: "data:node/mars/tyana-pass",
            chance: 0.0565,
        });

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "unmatched_source_alias_or_occurrence",
                    entityId: "Geode Neuroptics BP (Typo Alias)",
                    routeOrRowId: "opp:unmatched-geode-alias",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the drifted route ID when a slot's stage or rotation changes without changing its name", async () => {
        const mutated = buildCleanBaselineBundle();
        const target = mutated.normalizedRoutes.find((r) => r.id === "route:bounty/cetus-ostron-lens-slot-0")!;
        target.context.bountyStage = 4;
        target.context.stageLabel = "Stage 4";
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "slot_rotation_or_stage_mismatch",
                    entityId: OSTRON_LENS_ID,
                    routeOrRowId: "route:bounty/cetus-ostron-lens-slot-0",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming both missing and duplicate routes when one method is replaced with a duplicate keeping total count constant", async () => {
        const mutated = buildCleanBaselineBundle();
        const tyanaRoute = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        const duplicateOfTyana: AcquisitionRoute = {
            ...structuredClone(tyanaRoute),
            id: "route:tyana-pass/citrine-bp-duplicate",
        };
        mutated.normalizedRoutes = mutated.normalizedRoutes.map((r) =>
            r.id === "route:otak/citrine-bp" ? duplicateOfTyana : r,
        );
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:otak/citrine-bp")).toBe(true);
        expect(failed.violations.some((v) => v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:tyana-pass/citrine-bp-duplicate")).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 3 — Variant swaps, blueprint-on-finished-item, balance-as-charge, reusable-as-consumed & repeatable quest", () => {
    it("fails naming both variants when base and Prime variants are given each other's rewards", async () => {
        const mutated = buildCleanBaselineBundle();
        const bratonMarket = mutated.normalizedRoutes.find((r) => r.id === "route:market-credits/braton")!;
        bratonMarket.rewardItemId = BRATON_PRIME_ID;
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.code === "variant_reward_swap" && v.entityId === BRATON_PRIME_ID && v.routeOrRowId === "route:market-credits/braton")).toBe(true);
        expect(failed.violations.some((v) => v.entityId === BRATON_ID)).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming both IDs when a blueprint drop chance is assigned to the finished Warframe", async () => {
        const mutated = buildCleanBaselineBundle();
        const citrineBpDrop = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        citrineBpDrop.rewardItemId = CITRINE_ID;
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        const bpMismatch = failed.violations.find(
            (v) => v.code === "blueprint_finished_item_mismatch" && v.routeOrRowId === "route:tyana-pass/citrine-bp",
        );
        expect(bpMismatch).toBeDefined();
        expect(bpMismatch!.entityId).toBe(CITRINE_ID);
        expect(bpMismatch!.message).toContain(CITRINE_BP_ID);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the arena route when a non-consumed minimum balance is treated as a consumed charge", async () => {
        const mutated = buildCleanBaselineBundle();
        const yamRoute = mutated.normalizedRoutes.find((r) => r.id === "route:judgement-points/sedna-yam")!;
        yamRoute.inputDisposition = "known";
        yamRoute.inputs = [{ itemId: JUDGEMENT_POINTS_ID, count: 10 }];
        yamRoute.prerequisites = [{ kind: "node", id: "junction_sedna_eris" }];
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "minimum_balance_treated_as_consumed",
                    entityId: JUDGEMENT_POINTS_ID,
                    routeOrRowId: "route:judgement-points/sedna-yam",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the blueprint ID when a reusable blueprint is marked as consumed", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.recipesByOutput[LARGE_ENERGY_RESTORE_ID]![0]!.blueprints[0]!.consumption = "consumed";

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "reusable_blueprint_marked_consumed",
                    entityId: LARGE_ENERGY_RESTORE_ID,
                    routeOrRowId: LARGE_ENERGY_RESTORE_BP_ID,
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the quest route when a one-time quest reward is marked repeatable", async () => {
        const mutated = buildCleanBaselineBundle();
        const questRoute = mutated.normalizedRoutes.find((r) => r.id === "route:quest/second-dream-broken-war")!;
        questRoute.repeatability = "repeatable";
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "one_time_quest_marked_repeatable",
                    entityId: BROKEN_WAR_ID,
                    routeOrRowId: "route:quest/second-dream-broken-war",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 4 — 100x probability error, double-applied conditional roll, certainty for unpublished rate & collapsed slots", () => {
    it("fails naming the route when a published probability is scaled by a factor of 100 or 0.01", async () => {
        const mutated = buildCleanBaselineBundle();
        const citrineBpRoute = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        citrineBpRoute.chance = { kind: "known", value: 0.000862, semantics: "table-slot" };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "probability_value_mismatch",
                    entityId: CITRINE_BP_ID,
                    routeOrRowId: "route:tyana-pass/citrine-bp",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the route when a conditional roll multiplies its trigger chance twice", async () => {
        const mutated = buildCleanBaselineBundle();
        const condRoute = mutated.normalizedRoutes.find((r) => r.id === "route:enemy/drekar-butcher-condition-overload")!;
        condRoute.chance = {
            kind: "conditional",
            value: 0.02 * 0.03,
            semantics: "table-slot",
            condition: "Drekar Butcher mod drop table",
            trigger: { kind: "known", value: 0.03, semantics: "independent-roll" },
        };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "double_applied_conditional_roll",
                    entityId: CONDITION_OVERLOAD_ID,
                    routeOrRowId: "route:enemy/drekar-butcher-condition-overload",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the route when an unpublished drop rate is replaced with guaranteed certainty", async () => {
        const mutated = buildCleanBaselineBundle();
        const unpublishedRoute = mutated.normalizedRoutes.find((r) => r.id === "route:container/scuttler-husk")!;
        unpublishedRoute.chance = { kind: "known", value: 1, semantics: "guaranteed" };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "unpublished_chance_marked_guaranteed",
                    entityId: UNPUBLISHED_CACHE_ITEM_ID,
                    routeOrRowId: "route:container/scuttler-husk",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the pool and item when distinct identical-looking reward slots are collapsed into one", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.normalizedRoutes = mutated.normalizedRoutes.filter(
            (r) => r.id !== "route:bounty/cetus-ostron-lens-slot-1",
        );
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "collapsed_reward_pool_slots",
                    entityId: OSTRON_LENS_ID,
                    routeOrRowId: "cetus-20-40-stage-2-ostron-lens",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 5 — Generic pages, unrelated citations, stale revisions, guessed URLs, blocked responses, unreviewed labels & missing 3-source check", () => {
    it("fails naming the route when a generic root homepage or repository/mirror URL is substituted for evidence", async () => {
        const mutated = buildCleanBaselineBundle();
        const target = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        target.evidence[1] = {
            ...target.evidence[1]!,
            sourceUrl: "https://wiki.warframe.com/",
        };
        target.evidence.push({
            source: "overframe",
            dataset: "Mirror",
            sourceUrl: "https://github.com/Appl3Tree/Tenno-Hub",
            confidence: "inferred",
        });
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.code === "generic_homepage_evidence_url" && v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:tyana-pass/citrine-bp")).toBe(true);
        expect(failed.violations.some((v) => v.code === "banned_repo_or_mirror_evidence_url" && v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:tyana-pass/citrine-bp")).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the route when an unrelated item's citation or a guessed unbacked URL is substituted", async () => {
        const mutated = buildCleanBaselineBundle();
        const citrineBpRoute = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        citrineBpRoute.evidence[1] = {
            ...citrineBpRoute.evidence[1]!,
            sourceUrl: "https://wiki.warframe.com/w/Broken_War?oldid=2814551",
        };
        const otakRoute = mutated.normalizedRoutes.find((r) => r.id === "route:otak/citrine-bp")!;
        otakRoute.evidence[1] = {
            ...otakRoute.evidence[1]!,
            sourceUrl: "https://wiki.warframe.com/w/Citrine_Guessed_Unchecked_Slug",
        };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.code === "unrelated_evidence_citation" && v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:tyana-pass/citrine-bp")).toBe(true);
        expect(failed.violations.some((v) => v.code === "unbacked_guessed_evidence_url" && v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:otak/citrine-bp")).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the route and check when a stale revision or blocked Cloudflare wiki response is recorded", async () => {
        const mutated = buildCleanBaselineBundle();
        const target = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        target.evidence[1] = {
            ...target.evidence[1]!,
            sourceRevision: "oldid:1000001",
        };
        const fandomCheck = mutated.sourceCheckLedger.find(
            (c) => c.entryId === JUDGEMENT_POINTS_ID && c.provider === "fandom_wiki",
        )!;
        fandomCheck.status = "cloudflare_challenge";
        fandomCheck.httpStatus = 403;
        fandomCheck.responseExcerpt = "Just a moment... Enable JavaScript and cookies to continue";
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.code === "stale_evidence_revision" && v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:tyana-pass/citrine-bp")).toBe(true);
        expect(failed.violations.some((v) => v.code === "blocked_or_failed_source_check" && v.entityId === JUDGEMENT_POINTS_ID && v.routeOrRowId === fandomCheck.checkId)).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the entity when catch-all 'Wiki' or unresolved 'Special Gameplay' / 'verified-unproven' labels appear", async () => {
        const mutated = buildCleanBaselineBundle();
        const target = mutated.normalizedRoutes.find((r) => r.id === "route:tyana-pass/citrine-bp")!;
        target.evidence[1] = {
            ...target.evidence[1]!,
            authorityLabel: "Wiki",
        };
        mutated.dispositionsById![EXCALIBUR_PRIME_ID] = {
            status: "gameplay-unverified",
            label: "Special Gameplay",
            reason: "Assumed route; verified-unproven-gameplay.",
            wikiUrl: "https://wiki.warframe.com/w/Excalibur_Prime?oldid=2814551",
        };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.code === "catchall_wiki_authority_label" && v.entityId === CITRINE_BP_ID && v.routeOrRowId === "route:tyana-pass/citrine-bp")).toBe(true);
        expect(failed.violations.some((v) => v.code === "unresolved_placeholder_disposition" && v.entityId === EXCALIBUR_PRIME_ID)).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the item and missing provider when 1 mandatory source check is deleted from a previously certified item", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.sourceCheckLedger = mutated.sourceCheckLedger.filter(
            (c) => !(c.entryId === CITRINE_ID && c.provider === "fandom_wiki"),
        );

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "missing_mandatory_provider_check",
                    entityId: CITRINE_ID,
                    routeOrRowId: "fandom_wiki",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 6 — Dropped recipe branch, self-funding cycle, overallocated shared ingredient & suppressed vendor alternative", () => {
    it("fails naming the output item and dropped ingredient when one branch is dropped from a Foundry recipe", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.recipesByOutput[CITRINE_ID]![0]!.ingredients = mutated.recipesByOutput[CITRINE_ID]![0]!.ingredients.filter(
            (ing) => ing.itemId !== CITRINE_SYSTEMS_ID,
        );

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "dropped_recipe_ingredient_branch",
                    entityId: CITRINE_ID,
                    routeOrRowId: CITRINE_SYSTEMS_ID,
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the cyclic item when an ungrounded self-funding cycle (A -> B -> A) is introduced", async () => {
        const mutated = buildCleanBaselineBundle();
        const cycleItemA = "items:/Lotus/Types/Items/MiscItems/CycleItemA";
        const cycleItemB = "items:/Lotus/Types/Items/MiscItems/CycleItemB";
        mutated.canonicalEntries.push(
            { canonicalId: cycleItemA, displayName: "Cycle Item A", scopeDecision: "acquisition_bearing" },
            { canonicalId: cycleItemB, displayName: "Cycle Item B", scopeDecision: "acquisition_bearing" },
        );
        for (const id of [cycleItemA, cycleItemB]) {
            mutated.entryLedger.push({ canonicalId: id, scopeDecision: "acquisition_bearing", unresolvedWork: [] });
            mutated.verificationLedger.push({ entryId: id, unresolved: false });
            for (const provider of ["de_official", "warframe_wiki", "fandom_wiki"] as const) {
                mutated.sourceCheckLedger.push({
                    checkId: `check:${id}:${provider}`,
                    entryId: id,
                    provider,
                    url: provider === "de_official"
                        ? "https://www.warframe.com/droptables"
                        : provider === "warframe_wiki"
                            ? "https://wiki.warframe.com/w/Foundry?oldid=2814551"
                            : "https://warframe.fandom.com/wiki/Foundry?oldid=2697818",
                    sourceRevision: provider === "de_official" ? DE_REV : provider === "warframe_wiki" ? WF_WIKI_REV : FANDOM_REV,
                    retrievedAtUtc: NOW_ISO,
                    status: "outside_scope",
                    httpStatus: 200,
                });
            }
        }
        mutated.recipesByOutput[cycleItemA] = [{
            id: "recipe:cycle-a",
            outputItemId: cycleItemA,
            outputQuantity: 1,
            ingredients: [{ itemId: cycleItemB, count: 1 }],
            blueprints: [],
            buildCredits: 1000,
            buildTimeSeconds: 60,
        }];
        mutated.recipesByOutput[cycleItemB] = [{
            id: "recipe:cycle-b",
            outputItemId: cycleItemB,
            outputQuantity: 1,
            ingredients: [{ itemId: cycleItemA, count: 1 }],
            blueprints: [],
            buildCredits: 1000,
            buildTimeSeconds: 60,
        }];

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations.some((v) => v.code === "ungrounded_recipe_cycle" && v.entityId === cycleItemA)).toBe(true);
        expect(failed.violations.some((v) => v.code === "ungrounded_recipe_cycle" && v.entityId === cycleItemB)).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the shared ingredient when simultaneous goals overallocate/double-credit owned stock", async () => {
        const mutated = buildCleanBaselineBundle();
        const plannerScenario = mutated.plannerCheckInputs![0]!;
        const validPlan = buildSharedRequirementPlan(plannerScenario.input);

        // Inject double-credited owned allocation on Orokin Cell (5 owned, crediting 6 + 5 = 11 > 5)
        const brokenPlan = structuredClone(validPlan);
        const cellNeed = brokenPlan.itemNeeds.find((n) => n.itemId === OROKIN_CELL_ID)!;
        cellNeed.ownedAllocated = 11;
        cellNeed.remainingToPlan = 5;
        const cellAcq = brokenPlan.acquisitionNeeds.find((n) => n.itemId === OROKIN_CELL_ID)!;
        cellAcq.quantity = 5;
        plannerScenario.candidatePlan = brokenPlan;

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "shared_ingredient_overallocation",
                    entityId: OROKIN_CELL_ID,
                    routeOrRowId: "shared-orokin-cell-goals",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the item and vendor offer when a second vendor alternative with distinct currency is suppressed", async () => {
        const mutated = buildCleanBaselineBundle();
        // Collapse Palladino's second offer onto the exact same payment terms so UI grouping deduplicates/suppresses it
        const secondOffer = mutated.normalizedRoutes.find((r) => r.id === "route:palladino/kuva-nightwave-cred")!;
        secondOffer.quantityMin = 35000;
        secondOffer.quantityMax = 35000;
        secondOffer.inputDisposition = "known";
        secondOffer.inputs = [{ itemId: RIVEN_SLIVER_ID, count: 10 }];
        secondOffer.costsDisposition = "none";
        secondOffer.costs = [];
        secondOffer.context = {
            vendorId: "data:vendor/iron-wake/palladino",
            locationLabel: "Iron Wake, Earth",
            variant: "Palladino (Riven Slivers)",
        };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "suppressed_vendor_alternative"
                    && v.entityId === KUVA_ID
                    && v.routeOrRowId === "data:vendor/iron-wake/palladino::nightwave-cred-offer",
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 7 — Vaulted relic marked farmable, hidden owned relic opening, actionable expired event & active vendor on stale data", () => {
    it("fails naming the vaulted relic and mission route when a vaulted relic is marked currently farmable", async () => {
        const mutated = buildCleanBaselineBundle();
        const hieraconAxiA1 = mutated.normalizedRoutes.find((r) => r.id === "route:mission/pluto-hieracon-axi-a1-vaulted")!;
        hieraconAxiA1.availability = "available";
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "vaulted_relic_marked_farmable",
                    entityId: AXI_A1_VAULTED_RELIC_ID,
                    routeOrRowId: "route:mission/pluto-hieracon-axi-a1-vaulted",
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the owned vaulted relic when its valid Void Fissure opening path is hidden", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.normalizedRoutes = mutated.normalizedRoutes.filter(
            (r) => r.id !== "route:relic-axi-a1/braton-prime-barrel-intact",
        );
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) => v.code === "owned_vaulted_relic_opening_hidden" && v.entityId === AXI_A1_VAULTED_RELIC_ID,
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the item and event route when an expired event is marked actionable (including under ignore-prerequisites)", async () => {
        const mutated = buildCleanBaselineBundle();
        const eventRoute = mutated.normalizedRoutes.find((r) => r.id === "route:event/scarlet-spear-emblem")!;
        eventRoute.availability = "available";
        mutated.plannerCheckInputs![0]!.input.accessibilityMode = "ignore-prerequisites";
        mutated.plannerCheckInputs![0]!.input.items[SCARLET_SPEAR_EMBLEM_ID] = {
            itemId: SCARLET_SPEAR_EMBLEM_ID,
            name: "Scarlet Spear Emblem",
            acquisitions: [{
                sourceId: "data:event/scarlet-spear",
                label: "Operation: Scarlet Spear",
                state: "progression-locked",
                availability: "event-limited",
                availabilityConfirmed: true,
            }],
        };
        mutated.bucketsByShard = buildBucketsFromRoutes(mutated.normalizedRoutes);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "expired_event_or_retired_route_actionable"
                    && v.entityId === SCARLET_SPEAR_EMBLEM_ID
                    && v.routeOrRowId === "route:event/scarlet-spear-emblem",
            ),
        ).toBe(true);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "forbidden_route_actionable_in_planner"
                    && v.entityId === SCARLET_SPEAR_EMBLEM_ID
                    && v.routeOrRowId === "data:event/scarlet-spear",
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming Baro Ki'Teer when a rotating vendor is shown as active on stale (>15m) or expired live World State data", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.liveVendorStates![0] = {
            vendorId: "data:baro/void-trader",
            sourceId: "data:baro/void-trader",
            rewardItemIds: [PRIMED_CONTINUITY_ID],
            markedActive: true,
            // Observed 3 hours ago (> 15m WORLD_STATE_MAX_AGE_MS)
            snapshot: {
                active: true,
                activation: "2026-12-21T14:00:00.000Z",
                expiry: "2026-12-23T14:00:00.000Z",
                observedAt: "2026-12-22T15:00:00.000Z",
            },
            nowMs: NOW_MS,
        };

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "stale_live_vendor_marked_active"
                    && v.entityId === PRIMED_CONTINUITY_ID
                    && v.routeOrRowId === "data:baro/void-trader",
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});

describe("Fault Class 8 — Route left in generator while lost in shipped bucket, rejected lookup, default filter, collapsed section, or mobile layout", () => {
    it("fails naming the exact lost route ID when a route exists in normalizedRoutes but is omitted from its shipped bucket shard", async () => {
        const mutated = buildCleanBaselineBundle();
        const lostRouteId = "route:otak/citrine-systems-bp";
        const shard = acquisitionBucketForId(CITRINE_SYSTEMS_BP_ID);
        mutated.bucketsByShard[shard] = (mutated.bucketsByShard[shard] ?? []).filter((r) => r.id !== lostRouteId);

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(failed.violations).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "route_missing_from_shipped_bucket",
                    entityId: CITRINE_SYSTEMS_BP_ID,
                    routeOrRowId: lostRouteId,
                }),
            ]),
        );

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the lost blueprint route IDs when a blueprint bucket lookup rejects while surfacing role=alert + Retry", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.rejectedBlueprintLookups = {
            [CITRINE_ID]: [CITRINE_BP_ID],
        };

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "route_lost_in_rejected_lookup"
                    && v.entityId === CITRINE_ID
                    && v.routeOrRowId === "route:tyana-pass/citrine-bp",
            ),
        ).toBe(true);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "route_lost_in_rejected_lookup"
                    && v.entityId === CITRINE_ID
                    && v.routeOrRowId === "route:otak/citrine-bp",
            ),
        ).toBe(true);
        // ItemAcquisitionMethodsBody renders role="alert" + Retry so ui_missing_partial_failure_alert must NOT trigger
        expect(failed.violations.some((v) => v.code === "ui_missing_partial_failure_alert")).toBe(false);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the exact lost route ID when a restrictive default filter hides Market or vaulted methods", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.uiCheckOverridesByItem = {
            [CITRINE_ID]: { filterMode: "farmable_only" },
        };

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "route_lost_in_default_filter"
                    && v.entityId === CITRINE_ID
                    && v.routeOrRowId === "route:market-platinum/citrine-standalone",
            ),
        ).toBe(true);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "route_lost_in_default_filter"
                    && v.entityId === CITRINE_ID
                    && v.routeOrRowId === "route:market-bundle/crystal-bastion-collection-citrine",
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the exact lost route IDs when routes are omitted inside an unexpanded collapsed section", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.uiCheckOverridesByItem = {
            [OROKIN_CELL_ID]: { forceCollapsedGroup: true },
        };

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "route_lost_in_collapsed_section"
                    && v.entityId === OROKIN_CELL_ID
                    && v.routeOrRowId === "route:orokin-cell/saturn-piscinas",
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });

    it("fails naming the exact hidden route ID when desktop-only CSS (hidden sm:block) hides a route on 320px mobile", async () => {
        const mutated = buildCleanBaselineBundle();
        mutated.uiCheckOverridesByItem = {
            [JUDGEMENT_POINTS_ID]: {
                viewportWidthPx: 320,
                mobileHiddenRouteIds: ["route:judgement-points/sedna-vodyanoi"],
                renderedHtmlTransform: (html) => `<div class="hidden sm:block">${html}</div>`,
            },
        };

        const failed = await verifyCompleteAcquisitionCandidate(mutated);
        expect(failed.ok).toBe(false);
        expect(
            failed.violations.some(
                (v) =>
                    v.code === "ui_mobile_layout_hides_route"
                    && v.entityId === JUDGEMENT_POINTS_ID
                    && v.routeOrRowId === "route:judgement-points/sedna-vodyanoi",
            ),
        ).toBe(true);

        const restored = await verifyCompleteAcquisitionCandidate(buildCleanBaselineBundle());
        expect(restored.violations).toEqual([]);
    });
});
