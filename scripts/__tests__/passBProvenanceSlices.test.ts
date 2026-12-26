import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../../src/domain/catalog/adversaryBlueprintWrappers";
import { REPO_ROOT, runIndependentPassBReview, type RunPassBReviewResult } from "../runIndependentPassBReview";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import { readQuotedDropChances, readRegionalTableRoll, readRegionResourceSlot } from "../lib/validateReauditReceipts";

const prefix = "items:/Lotus/";
const ids = {
    scene: `${prefix}Types/Items/PhotoBooth/TauFornax/PhotoboothTileHubCasino`,
    secretEmote: `${prefix}Types/Items/Emotes/LNY2027RamEmote`,
    marketBackground: `${prefix}Interface/Graphics/CustomUI/Backgrounds/BaruukBackground`,
    marketBlueprint: `${prefix}Types/Recipes/Drones/BasicUcResourceDroneBlueprint`,
    excludedMarketBackground: `${prefix}Interface/Graphics/CustomUI/Backgrounds/ZephyrDeluxeBackground`,
    bundledOperatorBoots: `${prefix}Upgrades/Skins/Operator/Leggings/LeggingsOperatorLasrianB`,
    unpublishedBatchBlueprint: `${prefix}Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint`,
    set: "modsets:/Lotus/Upgrades/Mods/Sets/Augur/AugurSetMod",
    hub: "starchart:hub:cetus",
    syndicate: "syndicate:syndicate_cavia",
    rank: "prereq:syndicate_cavia_rank1",
    junction: "prereq:junction_ceres_jupiter",
    achievement: "challenge:/Lotus/Types/Challenges/StayFrosty",
    steamAchievement: "challenge:/Lotus/Types/Challenges/Alchemist",
    quest: "quest:/Lotus/Types/Keys/TauFornaxQuest/TauFornaxQuestKeyChain",
    scan: "scan:/Lotus/Types/Enemies/Acolytes/DuellistAcolyteAgent",
    secretScan: "scan:/Lotus/Types/Enemies/Corpus/Dropship/CorpusDropshipTurretAgent",
    founders: `${prefix}Powersuits/Excalibur/ExcaliburPrime`,
    retiredBrakkBlueprint: `${prefix}Types/Recipes/Weapons/GrineerHandcannonBlueprint`,
    incursionLensConversion: `${prefix}Types/Recipes/Lens/TacticLensOstronConvertBlueprint`,
    cred: `${prefix}Types/Items/MiscItems/NoraIntermissionEightCreds`,
    prime: `${prefix}Characters/Tenno/Accessory/Scarves/PrimeScarfD/Cloth/PrimeScarfDItem`,
    solstice: `${prefix}Upgrades/Skins/Scarves/SolsticeGrnHoodedCape`,
    sensors: `${prefix}Types/Items/MiscItems/NeuralSensor`,
    cell: `${prefix}Types/Items/MiscItems/OrokinCell`,
    salvage: `${prefix}Types/Items/MiscItems/Salvage`,
    fragment: `${prefix}Types/Items/MiscItems/LastWishItems/BlueCrystal`,
};

const releaseCode = "missing_affirmative_release_evidence";
const retirementCode = "retired_requires_prior_distribution_and_retirement_evidence";
const materialCode = "evidence_excerpt_omits_material_value";
const corpus = loadOnlineAcquisitionCorpus(path.join(REPO_ROOT, ".cache/online-acquisition-corpus"));
const deliveries = [...ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.values()];
let review: RunPassBReviewResult;

beforeAll(() => {
    const entryIdFilter = new Set([...Object.values(ids), ...deliveries.flatMap(({ wrapperId, parentWeaponId }) => [wrapperId, parentWeaponId])]);
    review = runIndependentPassBReview({ repoRoot: REPO_ROOT, entryIdFilter });
}, 45_000);

function receiptFor(canonicalId: string) {
    const receipt = review.receipts.find((entry) => entry.canonicalId === canonicalId);
    expect(receipt).toBeDefined();
    return receipt!;
}

function releaseRecords(canonicalId: string) {
    const receipt = receiptFor(canonicalId);
    const wanted = new Set(receipt.passA.firstDistribution.evidenceIds);
    return receipt.providerChecks.filter((record) => wanted.has(record.evidenceId));
}

function failuresFor(canonicalId: string, code: string, claimId?: string) {
    return review.validationFailures.filter((failure) => failure.canonicalId === canonicalId && failure.code === code
        && (claimId === undefined || failure.claimId === claimId));
}

function claimFor(canonicalId: string, routeId: string) {
    const receipt = receiptFor(canonicalId);
    const claim = receipt.claims.find(({ claimId }) => claimId === `claim:${routeId}`);
    expect(claim).toBeDefined();
    return { receipt, claim: claim!, records: receipt.providerChecks.filter(({ evidenceId }) => claim!.evidenceIds.includes(evidenceId)) };
}

describe("Pass B affirmative release", () => {
    it.each([
        [ids.set, "ExportUpgrades.json", '"modSet": "/Lotus/Upgrades/Mods/Sets/Augur/AugurSetMod"'],
        [ids.hub, "ExportRegions.json", '"CetusHub4": {'],
        [ids.syndicate, "ExportSyndicates.json", '"EntratiLabSyndicate": {'],
        [ids.rank, "ExportSyndicates.json", '"level": 1'],
        [ids.junction, "ExportRegions.json", '"CeresToJupiterJunction": {'],
    ])("validates the pinned export row for %s", (id, file, token) => {
        const bytes = readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw", file));
        const record = releaseRecords(id).find((entry) => entry.provider === "public_export");
        expect(record).toMatchObject({ contentSha256: createHash("sha256").update(bytes).digest("hex"), evidenceRole: "supports_release" });
        expect(record!.excerpt).toContain(token);
        expect(bytes.toString("utf8")).toContain(token);
        expect(failuresFor(id, releaseCode)).toEqual([]);
    });

    it("quotes Helamek’s published Lastbloom Lounge offer rather than the datamined name alone", () => {
        const page = corpus.getPageObservation("warframe_wiki", "Helamek")!;
        const record = releaseRecords(ids.scene).find((entry) => entry.locator === "Helamek#Offerings");
        const line = "LastbloomLoungeScene.png|[[Captura|Lastbloom Lounge Scene]]<br>'''{{Resource|Chips|100,000}}'''";
        expect(record).toMatchObject({ provider: "warframe_wiki", permanentUrl: page.permanentUrl, contentSha256: page.sha256,
            excerpt: expect.stringContaining(line) });
        expect(page.fullAcquisitionSections.find(section => section.locator === "Helamek#Offerings")?.wikitext).toContain(line);
        expect(failuresFor(ids.scene, releaseCode)).toEqual([]);
    });

    it("corroborates a Steam unlock only for the exact exported achievement objective", () => {
        const page = corpus.getPageObservation("warframe_wiki", "Challenges")!;
        const checks = releaseRecords(ids.achievement);
        const record = checks.find((entry) => entry.permanentUrl === page.permanentUrl);
        expect(record?.excerpt).toContain("Fall into Orb Vallis coolant from 275 meters while on a K-Drive.");
        expect(page.fullAcquisitionSections[0]!.wikitext).toContain(record!.excerpt);
        expect(checks.some(({ revision }) => revision.startsWith("steam-achievements:230410:"))).toBe(false);
        expect(failuresFor(ids.achievement, releaseCode)).toEqual([]);

        const steam = releaseRecords(ids.steamAchievement).find(({ revision }) => revision.startsWith("steam-achievements:230410:"));
        expect(steam).toMatchObject({ provider: "corroborating", evidenceRole: "supports_release", matchedEntityName: "Alchemist" });
        expect(steam!.excerpt).toContain("Complete 10 successful Mod Transmutes.");
        expect(steam!.excerpt).toMatch(/global unlocks: [\d.]+%/);
        expect(failuresFor(ids.steamAchievement, releaseCode)).toEqual([]);
    });

    it("uses the Tau quest rather than the disambiguation page", () => {
        const page = corpus.getPageObservation("warframe_wiki", "Tau (Quest)")!;
        expect(releaseRecords(ids.quest)).toContainEqual(expect.objectContaining({ permanentUrl: page.permanentUrl, contentSha256: page.sha256 }));
        expect(failuresFor(ids.quest, releaseCode)).toEqual([]);
    });

    it("requires affirmative scan evidence for the exact path and refuses secret-only data", () => {
        const record = releaseRecords(ids.scan).find(({ locator }) => locator.startsWith("Module:Enemies/data/stalker#"));
        const lua = corpus.getLuaModule("warframe_wiki", "Module:Enemies/data/stalker")!;
        expect(lua.content).toContain(record!.excerpt);
        expect(record!.excerpt).toMatch(/CodexSecret = false,[\s\S]*DuellistAcolyteAgent[\s\S]*Scans = 3,/);
        expect(failuresFor(ids.scan, releaseCode)).toEqual([]);
        for (const id of [ids.secretScan, ids.secretEmote]) {
            expect(receiptFor(id).passA.releaseStatus).toBe("unresolved_release");
            expect(releaseRecords(id)).toEqual([]);
            expect(review.report.unresolvedCanonicalIds).toContain(id);
        }
        expect(failuresFor(ids.secretScan, "unreleased_item_in_shipped_surface")).toEqual([]);
        expect(failuresFor(ids.secretEmote, "unreleased_item_in_shipped_surface")).toEqual([]);
        expect(failuresFor(ids.secretEmote, releaseCode)).not.toHaveLength(0);
    });

    it("quotes exact non-Codex Market listings with pinned file digest and rejects excluded or ambiguous rows", () => {
        for (const [id, file, pathToken, priceToken, label] of [
            [
                ids.marketBackground,
                "ExportFlavour.json",
                '"/Lotus/Interface/Graphics/CustomUI/Backgrounds/BaruukBackground": {',
                '"platinumCost": 50',
                "Baruuk Background",
            ],
            [
                ids.marketBlueprint,
                "ExportRecipes.json",
                '"/Lotus/Types/Recipes/Drones/BasicUcResourceDroneBlueprint": {',
                '"creditsCost": 50000',
                '"resultType": "/Lotus/Types/Ship/BasicUcResourceDrone"',
            ],
        ] as const) {
            const bytes = readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw", file));
            const record = releaseRecords(id).find(
                (entry) => entry.evidenceId === `check:public_export:release:${id}`,
            );
            expect(record).toMatchObject({
                provider: "public_export",
                contentSha256: createHash("sha256").update(bytes).digest("hex"),
                evidenceRole: "supports_release",
                section: file,
                locator: `${file}#${id.slice(prefix.length - "/Lotus/".length)}`,
            });
            expect(record!.revision).toMatch(/^commit:[0-9a-f]{40}$/i);
            expect(record!.excerpt).toContain(label);
            expect(record!.excerpt).toContain(pathToken);
            expect(record!.excerpt).toContain(priceToken);
            expect(bytes.toString("utf8")).toContain(pathToken);
            expect(bytes.toString("utf8")).toContain(priceToken);
            expect(failuresFor(id, releaseCode)).toEqual([]);
        }

        const zephyrRelease = releaseRecords(ids.excludedMarketBackground);
        expect(zephyrRelease.some(({ provider }) => provider === "public_export")).toBe(false);
        expect(zephyrRelease).toContainEqual(expect.objectContaining({
            permanentUrl: "https://wiki.warframe.com/w/Zephyr_Harrier_Collection?oldid=2793801",
            excerpt: expect.stringContaining("[[Settings/Interface|Zephyr Harrier Background]]"),
        }));
        expect(failuresFor(ids.excludedMarketBackground, releaseCode)).toEqual([]);

        const boots = releaseRecords(ids.bundledOperatorBoots).find((entry) => entry.provider === "public_export");
        const operatorPath = ids.bundledOperatorBoots.slice("items:".length);
        expect(boots?.locator).toBe(`ExportCustoms.json#/Lotus/Upgrades/Skins/Operator/Leggings/LeggingsAdultOperatorLasrianB → ${operatorPath}`);
        expect(boots?.excerpt).toMatch(/"additionalItems": \[\s*"\/Lotus\/Upgrades\/Skins\/Operator\/Leggings\/LeggingsOperatorLasrianB"\s*\]/);

        expect(releaseRecords(ids.unpublishedBatchBlueprint)).toEqual([]);
        expect(receiptFor(ids.unpublishedBatchBlueprint).passA.releaseStatus).toBe("unresolved_release");
        expect(failuresFor(ids.unpublishedBatchBlueprint, "unreleased_item_in_shipped_surface")).toEqual([]);
        expect(failuresFor(ids.unpublishedBatchBlueprint, releaseCode)).not.toHaveLength(0);
    });
});

describe("Pass B adversary delivery identity", () => {
    it("checks the exact recipe keys without using them as release evidence for a blueprint", () => {
        const file = "ExportRecipes.json";
        const bytes = readFileSync(path.join(REPO_ROOT, "external/warframe-public-export-plus/raw", file));
        const contentSha256 = createHash("sha256").update(bytes).digest("hex");
        const text = bytes.toString("utf8");
        for (const { wrapperId, parentWeaponId } of deliveries) {
            const { claims, passA, providerChecks, verifiedTradable } = receiptFor(wrapperId);
            const recipe = providerChecks.find(({ evidenceId }) => evidenceId === `check:public_export:delivery-wrapper:${wrapperId}`);
            expect(recipe).toMatchObject({ contentSha256, evidenceRole: "supports_identity_only", section: file,
                locator: `${file}#${wrapperId.slice("items:".length)}` });
            expect(text).toContain(recipe!.excerpt);
            expect(recipe!.excerpt).toContain(`"resultType": "${parentWeaponId.slice("items:".length)}"`);
            expect(claims).toEqual([]);
            expect(passA).toMatchObject({ inclusionDecision: "redirected_wrapper", releaseStatus: "internal_engine_record",
                firstDistribution: { updateName: null, methodSummary: null, evidenceIds: [], corroboratedByItemMention: false } });
            expect(failuresFor(wrapperId, releaseCode)).toEqual([]);
            expect(failuresFor(wrapperId, "unreleased_item_in_shipped_surface")).toEqual([]);
            expect(failuresFor(wrapperId, "unreleased_item_has_active_route")).toEqual([]);
            expect(verifiedTradable).toBe(false);
            const parent = receiptFor(parentWeaponId);
            expect(parent.claims.length).toBeGreaterThan(0);
            expect(parent.claims.every(claim => claim.canonicalId === parentWeaponId && claim.rewardForm === "built_item")).toBe(true);
            expect(failuresFor(parentWeaponId, releaseCode)).toEqual([]);
        }
    });

    it("uses the publisher's exact Agendus offer identity for the nonempty recipe", () => {
        const agendus = deliveries.find(({ weaponName }) => weaponName === "Tenet Agendus")!;
        const checks = receiptFor(agendus.wrapperId).providerChecks;
        const recipe = checks.find(({ evidenceId }) => evidenceId === `check:public_export:delivery-wrapper:${agendus.wrapperId}`);
        expect(recipe?.excerpt).toContain('"ItemType": "/Lotus/Types/Items/MiscItems/Salvage"');
        const publisher = checks.find(({ evidenceId }) => evidenceId === `check:de_patch_notes:delivery-wrapper:${agendus.wrapperId}`);
        expect(publisher).toMatchObject({ evidenceRole: "supports_identity_only", exactEntityMatched: false, matchedEntityName: "Tenet Agendus" });
        expect(publisher?.excerpt).toContain("the other Tenet Melee weapons available from Ergo Glast");
    });
});

describe("Pass B historical routes", () => {
    it("verifies retirement of the original Brakk blueprint without a synthetic acquisition claim", () => {
        const id = ids.retiredBrakkBlueprint;
        const receipt = receiptFor(id);
        expect(receipt.passA.releaseStatus).toBe("released_retired");
        expect(releaseRecords(id)).toContainEqual(expect.objectContaining({
            section: "Tier 3", excerpt: expect.stringContaining("{{Weapon|Brakk}} Blueprint"),
        }));
        expect(receipt.passA.endOrReturnDates.retirementEvidenceIds.length).toBeGreaterThan(0);
        expect(receipt.claims.some(claim => claim.availability === "current")).toBe(false);
        expect(failuresFor(id, retirementCode)).toEqual([]);
    });

    it("uses the independently reviewed Incursion proof for a retired lens conversion blueprint", () => {
        const id = ids.incursionLensConversion;
        const receipt = receiptFor(id);
        expect(receipt.passA.releaseStatus).toBe("released_retired");
        expect(receipt.passA.endOrReturnDates.retiredUpdate).toBe("Update 24.4");
        expect(releaseRecords(id).some(record => record.locator.startsWith("Incursion#"))).toBe(true);
        expect(failuresFor(id, retirementCode)).toEqual([]);
    });
    it("binds a retired Founders claim to both original distribution and the explicit program ending", () => {
        const { receipt, claim, records } = claimFor(ids.founders, "route:b6a98c8599a749b53c43dbc9");
        expect(receipt.passA.releaseStatus).toBe("released_rotating_or_event");
        expect(claim.availability).toBe("retired");
        const retirement = records.find(({ evidenceRole }) => evidenceRole === "historical_only")!;
        const page = corpus.getPageObservation("warframe_wiki", "Founders")!;
        expect(retirement.permanentUrl).toBe(page.permanentUrl);
        expect(retirement.excerpt).toContain("The Founders program has ended on November 1st 2013.");
        for (const line of retirement.excerpt.split("\n").slice(1)) {
            expect(page.fullAcquisitionSections.some((section) => section.wikitext.includes(line))).toBe(true);
        }
        expect(failuresFor(ids.founders, retirementCode, claim.claimId)).toEqual([]);
    });

    it("keeps the exact old Nightwave currency without a current Cred acquisition", () => {
        const receipt = receiptFor(ids.cred);
        expect(releaseRecords(ids.cred)).toContainEqual(expect.objectContaining({
            locator: "Module:Resources/data#Nora's Mix Vol. 4 Cred", excerpt: expect.stringContaining(ids.cred.slice("items:".length)),
        }));
        expect(receipt.claims.some(claim => claim.availability === "current")).toBe(false);
        expect(failuresFor(ids.cred, releaseCode)).toEqual([]);
    });

    it("does not confuse Prime Access purchase history with explicit retirement or Varzia availability", () => {
        const { receipt, claim, records } = claimFor(ids.prime, "route:prime-syandana/f05635cd41be8480b3357ba5");
        expect(records).toContainEqual(expect.objectContaining({ locator: "Cycuta Prime Syandana#Acquisition:line[0]",
            excerpt: expect.stringContaining("Saryn Prime Access") }));
        expect(claim.availability).toBe("rotating_inactive");
        const resurgence = receipt.claims.find(({ sourceId }) => sourceId === "data:vendor/relay/varzia");
        expect(resurgence).toMatchObject({ methodKind: "vendor_purchase", availability: "rotating_inactive" });
        expect(failuresFor(ids.prime, retirementCode, claim.claimId)).toEqual([]);
    });

    it("quotes the actual Solstice event name in a concrete claim without inventing its closing text", () => {
        const { claim, records } = claimFor(ids.solstice, "route:solstice-reward/b965622ae20960235c4ded98");
        const original = records.find(({ evidenceId }) => evidenceId.includes(":prior:"));
        expect(claim.sourceName).toBe("Tennobaum 2020");
        expect(original?.excerpt).toContain("Obtained as [[Tennobaum#2020|Tennobaum 2020]] Ultimate Goal Reward.");
        expect(failuresFor(ids.solstice, materialCode, claim.claimId)).toEqual([]);
        expect(failuresFor(ids.solstice, retirementCode, claim.claimId)).toEqual([]);
    });
});

describe("Pass B material values", () => {
    it("keeps the exact DE enemy row and separate trigger when the route has access instructions", () => {
        const { claim, records } = claimFor(ids.sensors, "route:3ac636484a644077ecbb4ff5");
        const row = records.find(({ section, locator }) => section === "Resource Drops by Source" && locator.includes("Raptor"))!;
        const actual = corpus.getDeDropRows().find(({ locator }) => locator === row.locator)!;
        expect(row.excerpt).toBe([actual.section, actual.sourceHeader, actual.sourceDropChanceText, `${actual.rawItemCell} — ${actual.rarityAndChanceCell}`].join(" | "));
        expect(readQuotedDropChances(row.excerpt)).toEqual({ trigger: 0.1, slot: 0.5 });
        expect(claim.conditionalChance?.effectiveChance).toBeCloseTo(0.05);
        expect(failuresFor(ids.sensors, materialCode, claim.claimId)).toEqual([]);
    });

    it("quotes the pinned Arid Lancer roll and both Mars Salvage endpoints", () => {
        const { claim, records } = claimFor(ids.salvage, "route:regional-enemy-resource/734fc697c2f3f438b47d1f93");
        expect(claim).toMatchObject({ sourceId: "data:resourcebyavatar/arid-lancer", location: "Mars", quantityMin: 75, quantityMax: 150 });
        const cell = records.find(({ locator }) => locator === "Region Resource#Calculated_Drop_Chances")!;
        const page = corpus.getPageObservation("warframe_wiki", "Region Resource")!;
        expect(cell.permanentUrl).toBe(page.permanentUrl);
        expect(cell.excerpt).toBe("| Mars || {{Resource|Salvage}} || 75-150x || Common || 75.88%");
        expect(page.fullAcquisitionSections.find(({ heading }) => heading === "Calculated Drop Chances")?.wikitext.split("\n")).toContain(cell.excerpt);
        const regional = readRegionResourceSlot(cell.excerpt);
        expect(regional).toMatchObject({ region: "Mars", reward: "Salvage", quantityMin: 75, quantityMax: 150 });
        expect(regional!.chance).toBeCloseTo(.7588, 12);
        const outer = records.find(({ evidenceRole }) => evidenceRole === "supports_table_trigger")!;
        const row = corpus.getDeDropRows().find(({ locator }) => locator === outer.locator)!;
        expect(outer.excerpt).toBe([row.section, row.sourceHeader, row.sourceDropChanceText, `${row.rawItemCell} — ${row.rarityAndChanceCell}`].join(" | "));
        expect(readRegionalTableRoll(outer, claim.sourceId)).toEqual({ trigger: .07, slot: 1 });
        expect(claim.conditionalChance?.effectiveChance).toBeCloseTo(.053116, 12);
        expect(failuresFor(ids.salvage, materialCode, claim.claimId)).toEqual([]);
    });

    it("quotes the direct and regional rows as separate exact payout slots", () => {
        const directRoute = claimFor(ids.cell, "route:regional-boss-resource/5aa868a1fe7f23f2c415ff71");
        const directRow = directRoute.records.find(({ provider, evidenceRole }) => provider === "de_official" && evidenceRole === "supports_acquisition")!;
        expect(readQuotedDropChances(directRow.excerpt)).toEqual({ trigger: 1, slot: 0.0258 });
        expect(directRoute.claim.conditionalChance?.effectiveChance).toBeCloseTo(0.0258, 12);
        expect(failuresFor(ids.cell, materialCode, directRoute.claim.claimId)).toEqual([]);

        const regionalRoute = claimFor(ids.cell, "route:regional-boss-resource/5aa868a1fe7f23f2c415ff71/regional");
        const cell = regionalRoute.records.find(({ locator }) => locator === "Region Resource#Calculated_Drop_Chances")!;
        const trigger = regionalRoute.records.find(({ evidenceRole }) => evidenceRole === "supports_table_trigger")!;
        const regional = readRegionResourceSlot(cell.excerpt);
        expect(regional).toMatchObject({ region: "Ceres", reward: "Orokin Cell" });
        expect(regional!.chance).toBeCloseTo(0.0201, 12);
        const roll = readRegionalTableRoll(trigger, regionalRoute.claim.sourceId);
        expect(roll?.trigger).toBe(1);
        expect(roll?.slot).toBeCloseTo(0.9742, 12);
        expect(regionalRoute.claim.conditionalChance?.effectiveChance).toBeCloseTo(0.9742 * 0.0201, 12);
        expect(failuresFor(ids.cell, materialCode, regionalRoute.claim.claimId)).toEqual([]);
    });

    it("retains the Tyana fragment quantities and alternating condition without manufacturing a percent quote", () => {
        const { claim, records } = claimFor(ids.fragment, "route:tyana-fragment/0/remnants-steel-path");
        const record = records.find(({ evidenceId }) => evidenceId.includes(":material:"))!;
        const page = corpus.getPageObservation("warframe_wiki", "Mirror Defense")!;
        expect(record.excerpt).toContain("Collecting 50 Citrine's Remnants awards 5 fragments (7 on [[The Steel Path]]), cycling between the two types.");
        expect(page.fullAcquisitionSections.some((section) =>
            section.locator === record.locator
            && record.excerpt.split("\n").every((line) => section.wikitext.includes(line)),
        )).toBe(true);
        expect(claim).toMatchObject({ quantityMin: 7, quantityMax: 7, chance: 1, chanceSemantics: "guaranteed" });
        expect(claim.conditionalChance).toBeUndefined();
        expect(failuresFor(ids.fragment, materialCode, claim.claimId)).toEqual([]);
    });
});
