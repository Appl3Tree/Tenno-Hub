import { beforeAll, describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { CETUS_DAYLIGHT_WINDOW } from "../../src/domain/items/thumperResourceAccess";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import {
    buildIndependentSourcesToItemsInventory,
    readCodaWeaponOffer,
    readKavatScanPayout,
    type IndependentOpportunityOccurrence,
} from "../buildIndependentSourcesToItemsInventory";

describe("Primary Pass A payout extraction", () => {
    let occurrences: IndependentOpportunityOccurrence[];

    beforeAll(() => {
        ({ occurrences } = buildIndependentSourcesToItemsInventory());
    }, 30_000);

    it("distinguishes live aquarium fish from the earlier Maw Feeding material reward", () => {
        const fish = occurrences.filter(occ => occ.section === "DuviriMawFeeding" && /\/DuviriFish[A-Z]Item$/.test(occ.canonicalId ?? ""));
        expect(fish.map(occ => occ.rawReward).sort()).toEqual(["Haav", "Inaak", "Namaes", "Seonn", "Xiran"]);
        for (const occ of fish) {
            expect(occ).toMatchObject({ stage: "Catch 15 fish on the first Maw Feeding attempt of the run", parsed: { quantity: 1 }, chance: null,
                canonicalId: expect.stringContaining("/Gameplay/Duviri/Resource/Fish/"),
                primarySources: [expect.objectContaining({ excerpt: expect.stringContaining("is a species of fish in [[Duviri]]") }),
                    expect.objectContaining({ excerpt: expect.stringContaining("live version of the fish") })],
            });
        }
    });

    it("identifies the Deepmines interaction plans rather than selling finished decorations at Nightcap", () => {
        const art = occurrences.filter(occ => occ.section === "DeepminesCaveArt");
        expect(art.map(occ => occ.rawReward).sort()).toEqual([
            "Adventure Walk Cave Art Blueprint", "Deep Roots Cave Art Blueprint", "Fairy Ring Cave Art Blueprint", "Lookout Cave Art Blueprint",
            "Root Maze Cave Art Blueprint", "The Prince Cave Art Blueprint", "Undermind Whispers Cave Art Blueprint",
        ]);
        expect(art.find(occ => occ.rawReward === "Deep Roots Cave Art Blueprint")).toMatchObject({
            sourceId: "data:deepmines/gathering", sourceLocation: "Deepmines Entrance", stage: "Interact with the Sprodling",
            canonicalId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlABlueprint", chance: 1,
        });
    });

    it("keeps earned Reactant Traces, teammate bonuses, container pickups and Varzia's exchange distinct", () => {
        const sources = occurrences.filter(occ => occ.rawReward === "Void Traces"
            && (occ.section === "VoidTracePayouts" || occ.section === "NamedEquipmentOffers"));
        expect(sources.map(occ => [occ.sourceId, occ.unknownQuantity ? null : occ.parsed.quantity, occ.parsed.quantityMax, occ.chance, occ.costs?.[0]?.amount]).sort()).toEqual([
            ["data:activity/void-fissure", 6, 30, 1, undefined],
            ["data:activity/void-fissure/relic-selection", 5, undefined, 1, undefined],
            ["data:container/deimos/isolation-vault", null, undefined, null, undefined],
            ["data:vendor/relay/varzia", 5, undefined, 1, 1],
        ]);
    });

    it("rejects a similar wrong-variant item page or a missing corpus", () => {
        const corpus = loadOnlineAcquisitionCorpus();
        expect(readCodaWeaponOffer(corpus, "Coda Hema")).toMatchObject({ locator: "Adversary System/Weapons#Coda_Acquisition",
            excerpt: expect.stringContaining("purchased from [[Eleanor]]"),
        });
        expect(readCodaWeaponOffer(corpus, "Coda Synapse")).toMatchObject({ locator: "Adversary System/Weapons#Coda_Acquisition" });
        expect(readCodaWeaponOffer(corpus, "Hema")).toBeUndefined();
        expect(readCodaWeaponOffer(null, "Coda Hema")).toBeUndefined();
        expect(readKavatScanPayout(null)).toBeUndefined();
    });

    it("uses the complete published Roathe deck, not a guaranteed melee-weapon drop", () => {
        const rewards = occurrences.filter(occ => occ.sourceId === "data:transient/the-descendia-roathe");
        expect(rewards.map(occ => occ.rawReward).sort()).toEqual([
            "Uriel Chassis Blueprint", "Uriel Neuroptics Blueprint", "Uriel Systems Blueprint", "Vinquibus Barrel Blueprint",
            "Vinquibus Blade Blueprint", "Vinquibus Blueprint", "Vinquibus Receiver Blueprint", "Vinquibus Stock Blueprint",
        ]);
        expect(rewards.every(occ => occ.chance === .125 && occ.chanceSemantics === "table_slot" && occ.stage === "Defeat Roathe on Infernium 21"
            && occ.prerequisiteIds?.includes(PR.THE_OLD_PEACE))).toBe(true);
    });

    it("does not treat the duration of an Icebind booster as a quantity", () => {
        expect(occurrences.filter(occ => occ.sourceId === "data:transient/the-icebind-frozen-chests" && occ.rawReward === "3 Day Resource Booster")).toEqual([
            expect.objectContaining({ canonicalId: "items:/Lotus/Types/Boosters/ResourceAmountBooster", rewardDurationSeconds: 259_200,
                chance: 0.056299999999999996, rotation: "A", parsed: { baseLabel: "3 Day Resource Booster", quantity: 1 } }),
        ]);
    });

    it("does not transplant normal Abyssal Beacon odds into the Steel Path quantity slots", () => {
        const payouts = occurrences.filter(occ => occ.section === "AbyssalSteelPathPayouts");
        expect(payouts.map(occ => [occ.parsed.quantity, occ.chance, occ.prerequisiteIds])).toEqual([
            [8, null, [PR.ACTIVITY_ABYSSAL_ZONE, PR.ACTIVITY_STEEL_PATH]],
            [11, null, [PR.ACTIVITY_ABYSSAL_ZONE, PR.ACTIVITY_STEEL_PATH]],
            [12, null, [PR.ACTIVITY_ABYSSAL_ZONE, PR.ACTIVITY_STEEL_PATH]],
        ]);
    });

    it("does not mistake earned Standing or credit values for the amount of a collectible", () => {
        const cards = occurrences.filter(occ => occ.section === "FornaxPortauCards");
        expect(cards.map(occ => occ.rawReward).sort()).toEqual(["Ace", "Jack", "Joker", "King", "Queen"].map(type => `Fornax Alliance ${type} Card`));
        expect(cards.every(occ => occ.unknownQuantity && occ.chance === null && !occ.costs?.length)).toBe(true);
        const revivification = occurrences.filter(occ => occ.section === "CambionCompanionRevivification");
        expect(revivification.map(occ => occ.rawReward).sort()).toEqual([
            "Crescent Vulpaphyla", "Medjay Predasite", "Panzer Vulpaphyla", "Pharaoh Predasite", "Sly Vulpaphyla", "Vizier Predasite",
        ]);
        expect(revivification.every(occ => occ.sourceId === "data:vendor/deimos/son" && occ.costsDisposition === "unknown"
            && occ.primarySources?.[0]?.excerpt?.includes("Weakened Subspecies"))).toBe(true);
    });

    it("identifies the one-use death squad blueprint, not the purchasable Specter bundle", () => {
        const payouts = occurrences.filter(occ => occ.section === "FactionDeathSquadBlueprints");
        expect(payouts.map(occ => occ.sourceId).sort()).toEqual([
            "arbiters-of-hexis", "cephalon-suda", "new-loka", "red-veil", "steel-meridian", "the-perrin-sequence",
        ].map(faction => `data:syndicate/death-squad/${faction}`));
        expect(payouts.find(occ => occ.sourceId === "data:syndicate/death-squad/new-loka")).toMatchObject({
            canonicalId: "items:/Lotus/Types/Recipes/Components/AncientHealerBallBlueprint", parsed: { quantity: 1 },
            chance: null, prerequisiteIds: ["syndicate_new_loka_disfavor"],
        });
    });

    it("keeps the already retired Arid Fear blueprint separate from the built key", () => {
        expect(occurrences.filter(occ => occ.section === "ArchivedOperationPayouts" && occ.sourceId === "data:events/arid-fear")).toEqual([
            expect.objectContaining({ rawReward: "Corpus Cipher", availability: "retired", unknownQuantity: true }),
            expect.objectContaining({ rawReward: "Corpus Void Key Blueprint", availability: "retired", chance: 1,
                costs: [expect.objectContaining({ currencyOrItemId: "currency:credits", amount: 2_000 })] }),
        ]);
    });

    it("does not conflate normal and Extra mission reward pools", () => {
        const atramentum = occurrences.filter(occ => occ.canonicalId === "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource"
            && occ.rotation === "B" && occ.sourceId.startsWith("data:node/venus/vesper-relay") && !occ.duplicateOfOccurrenceId);
        expect(atramentum.map(occ => [occ.sourceId, occ.gameMode, occ.parsed.quantity, occ.chance]).sort()).toEqual([
            ["data:node/venus/vesper-relay", "Follie's Hunt", 15, 1],
            ["data:node/venus/vesper-relay-extra", "Follie's Hunt", 25, 1],
        ]);
    });

    it("preserves the exact resource identity when an Extra Skirmish reward shares its name with a node", () => {
        const isos = occurrences.find(occ => occ.sourceId === "data:node/pluto/seven-sirens-extra" && occ.rawReward === "5X Isos");
        expect(isos).toMatchObject({
            canonicalId: "items:/Lotus/Types/Items/RailjackMiscItems/IsosRailjackItem",
            parsed: { quantity: 5 }, chance: 0.1429, chanceSemantics: "table_slot",
        });
    });

    it("counts one shared Conclave match payout rather than one per repeated mode table", () => {
        const drops = occurrences.filter(occ => occ.section === "ConclaveMatchRewards" && occ.rawReward === "Hydraulic Gauge");
        expect(drops).toHaveLength(1);
        expect(drops[0]).toMatchObject({ sourceId: "data:conclave", rotation: "A", chance: 0.0248, slotCount: 1 });
    });

    it("does not treat an identical complete DE Sigil table as a second drop", () => {
        const vor = occurrences.filter(occ => occ.sourceId === "data:sigilbyavatar/corrupted-vor" && occ.rawReward === "Vor Sigil");
        expect(vor).toHaveLength(2);
        const [primary, copy] = vor;
        expect(primary).toMatchObject({ sourceLabel: "Corrupted Vor", chance: 1, triggerChance: 1, slotCount: 1 });
        expect(copy?.duplicateOfOccurrenceId).toBe(primary?.occurrenceId);
    });

    it("keeps Mirror Defense rotation rewards separate from its alternating collection rewards", () => {
        const payout = occurrences.filter(occ => occ.section === "MirrorDefenseCrystalFragments"
            && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal");
        expect(payout.map(occ => [occ.stage, occ.parsed.quantity, occ.chance, occ.prerequisiteIds])).toEqual([
            ["Completed rotation", 10, 1, [PR.HEART_OF_DEIMOS, PR.MR_3]],
            ["Citrine's Remnants", 5, 1, [PR.HEART_OF_DEIMOS, PR.MR_3]],
            ["Completed rotation", 15, 1, [PR.HEART_OF_DEIMOS, PR.MR_3, PR.ACTIVITY_STEEL_PATH]],
            ["Citrine's Remnants", 7, 1, [PR.HEART_OF_DEIMOS, PR.MR_3, PR.ACTIVITY_STEEL_PATH]],
        ]);
    });

    it("retains concluded operation payouts without treating a permanent exchange as historical", () => {
        const taubound = occurrences.find(occ => occ.wikiVendorOffer?.vendorKey === "Taubound" && occ.canonicalId?.endsWith("/LegendaryModFuser"));
        expect(taubound).toMatchObject({ archiveOnly: "ended_operation", availability: "historical",
            rawSection: expect.stringContaining("Taubound"),
            primarySources: [{ locator: "Epoch Operation: Taubound#Lead", excerpt: "{{EventOver}}" }],
        });
        const live = occurrences.find(occ => occ.wikiVendorOffer?.vendorKey === "Unearth Citrine" && occ.canonicalId);
        expect(live?.archiveOnly).toBeUndefined();
    });

    it("preserves the Nightwave export favour flag without confusing it with the season's actual rank reward", () => {
        const row = occurrences.find(occ => occ.sourceId === "RadioLegionIntermission16Syndicate" && occ.rankUpReward);
        expect(row).toMatchObject({ archiveOnly: "legacy_nightwave_favour", availability: "historical", rankRequired: 3,
            canonicalId: "items:/Lotus/Upgrades/Skins/Camo/DesertMarelokSkin", exportLocator: expect.stringContaining(".titles[level=3]") });
        expect(occurrences.some(occ => occ.sourceId === "data:nightwave/cred-offerings" && occ.archiveOnly)).toBe(false);
    });

    it("keeps the deployed Extractor and its documented region separate without inventing expected quantity or odds", () => {
        const gallium = occurrences.filter(occ => occ.section === "ExtractorRegionPayouts" && occ.rawReward === "Gallium" && occ.sourceLocation === "Mars");
        expect(gallium.map(occ => [occ.sourceVariant, occ.availabilityWindow, occ.prerequisiteIds, occ.chance, occ.unknownQuantity])).toEqual([
            ["Titan Extractor", "4-hour deployment", ["items:/Lotus/Types/Ship/BasicResourceDrone", PR.JUNCTION_EARTH_MARS], null, true],
            ["Distilling Extractor", "8-hour deployment", ["items:/Lotus/Types/Ship/BasicUcResourceDrone", PR.JUNCTION_EARTH_MARS], null, true],
        ]);
        const deimos = occurrences.find(occ => occ.section === "ExtractorRegionPayouts" && occ.sourceId === "data:extractor/deimos" && occ.sourceVariant === "Titan Extractor");
        expect(deimos?.prerequisiteIds).toEqual(["items:/Lotus/Types/Ship/BasicResourceDrone", PR.DEIMOS_ACCESS]);
    });

    it("binds a boss payout to its assassination node and retains the outer and receiving slot odds separately", () => {
        const payoff = occurrences.find(occ => occ.section === "RegionalRaptorResourceSlots" && occ.sourceId === "data:resourcebyavatar/raptor-mt" && occ.rawReward === "Morphics");
        expect(payoff).toMatchObject({ sourceNodeId: "data:node/europa/naamah", sourceLocation: "Europa",
            triggerChance: 0.1, chanceSemantics: "enemy_trigger_x_conditional_slot", parsed: { quantity: 1 },
            regionalResourceEvidence: { outerRoll: { excerpt: expect.stringContaining("Region Resource — Common (50.00%)") } },
        });
        expect(payoff?.effectiveChance).toBeCloseTo((payoff?.chance ?? 0) * 0.1);
    });

    it("records an exact nonconsumed Sentinel parent and a separate one-time quest blueprint", () => {
        const weapon = occurrences.find(occ => occ.section === "SentinelDefaultWeapons" && occ.rawReward === "Deconstructor Prime");
        expect(weapon).toMatchObject({ acquisitionParentId: "items:/Lotus/Types/Sentinels/SentinelPowersuits/PrimeHeliosPowerSuit",
            canonicalId: "items:/Lotus/Types/Sentinels/SentinelWeapons/DeconstructorPrime/PrimeHeliosGlaiveWeapon", chance: 1 });
        expect(weapon?.costs).toBeUndefined();
        const multron = "items:/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/HextraWeapon";
        const oxylus = "items:/Lotus/Types/Sentinels/SentinelPowersuits/RadarPowerSuit";
        expect(occurrences.filter(occ => occ.canonicalId === multron && occ.primarySources?.length && !occ.duplicateOfOccurrenceId)).toEqual([
            expect.objectContaining({ section: "SentinelDefaultWeapons", rawReward: "Multron", sourceId: "data:sentinel/inherent",
                acquisitionParentId: oxylus, chance: 1, primarySources: [expect.objectContaining({ locator: "Multron#Acquisition", revision: 2677624,
                    excerpt: "The Multron is automatically acquired upon obtaining {{Companion|Oxylus}}. Note that this weapon also takes up one Companion inventory slot." })] }),
        ]);
        expect(occurrences.find(occ => occ.section === "SentinelDefaultWeapons" && occ.rawReward === "Prisma Burst Laser")).toMatchObject({
            acquisitionParentId: "items:/Lotus/Types/Sentinels/SentinelPowersuits/PrismaShadePowerSuit", chance: 1,
            primarySources: [{ revision: 2677620, excerpt: expect.stringContaining("automatically acquired upon purchasing {{Companion|Prisma Shade}}") }],
        });
        const atlas = occurrences.find(occ => occ.section === "QuestBlueprintRewards" && occ.rawReward === "Atlas Blueprint");
        expect(atlas).toMatchObject({ sourceId: "data:quest/the-jordas-precept", availabilityWindow: "First quest completion",
            canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/BrawlerBlueprint", chance: 1 });
    });

    it("identifies Omni as a first-time Archwing inventory grant, not a Rising Tide reward", () => {
        const path = "/Lotus/Types/Restoratives/Consumable/RepairTool";
        expect(occurrences.filter(occ => occ.canonicalId === `items:${path}` && !occ.duplicateOfOccurrenceId)).toEqual([
            expect.objectContaining({ rawReward: "Omni", sourceId: "data:quest/the-archwing", stage: "Complete The Archwing", chance: 1,
                availability: "current", prerequisiteIds: [PR.ARCHWING], exportLocator: `ExportGear.json#${path}.name`,
                primarySources: [expect.objectContaining({ revision: 2675252, excerpt: expect.stringContaining("Archwing Quest completion required") })],
            }),
        ]);
    });

    it.each([
        ["AdvancedResourceDrone", "Titan Extractor Prime Blueprint", "Ember Prime", "Frost Prime"],
        ["AdvancedUcResourceDrone", "Distilling Extractor Prime Blueprint", "Mag Prime", "Rhino Prime"],
    ])("separates %s reusable blueprint slots from built Extractor offers", (drone, reward, first, second) => {
        const path = `/Lotus/Types/Recipes/Drones/${drone}Blueprint`;
        const relevant = occurrences.filter(occ => occ.canonicalId === `items:${path}` && !occ.duplicateOfOccurrenceId);
        expect(relevant.map(occ => occ.stage)).toEqual([`${first} Accessories Pack`, `${first} Complete Pack`, `${second} Accessories Pack`, `${second} Complete Pack`]);
        for (const occ of relevant) {
            expect(occ).toMatchObject({ sourceId: "data:vendor/relay/varzia", sourceVariant: "Prime Legends", rawReward: reward,
                availability: "current", chance: 1, costsDisposition: "unknown", exportLocator: `ExportRecipes.json#${path}.resultType`,
                primarySources: [expect.objectContaining({ locator: "Prime Legends#Varzia", revision: 2835000,
                    excerpt: expect.stringContaining("their blueprints") }), expect.objectContaining({ locator: "Prime Legends#Prime_Legends" })],
            });
            expect(occ.costs).toBeUndefined();
        }
    });

    it.each([["Small", "Humble", 1_000], ["Medium", "Faithful", 10_000], ["Large", "Passionate", 100_000]])(
        "distinguishes the retired %s False Profit blueprint from its charge", (tier, name, amount) => {
            const leaf = `CreditChip${tier}Blueprint`;
            const id = `items:/Lotus/Types/StoreItems/Consumables/Restoratives/${leaf}`;
            expect(occurrences.filter(occ => occ.canonicalId === id && !occ.duplicateOfOccurrenceId)).toEqual([
                expect.objectContaining({ sourceId: "data:market/credits", rawReward: `${name} Void Offering Blueprint`, availability: "retired",
                    availabilityWindow: "Operation: False Profit (retired)", parsed: { baseLabel: `${name} Void Offering Blueprint`, quantity: 1 },
                    costs: [expect.objectContaining({ currencyOrItemId: "currency:credits", amount })],
                    patchSource: expect.objectContaining({ url: "https://www.warframe.com/en/news/operation-false-profit-0" }),
                }),
            ]);
        },
    );

    it("does not turn default arena access or inherent equipment into independent drops", () => {
        const inherent: Readonly<Record<string, true>> = {
            "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDefault": true,
            "items:/Lotus/Types/Restoratives/ThermianRPGSummon": true,
            "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingBarrel": true,
        };
        expect(occurrences.filter(occ => occ.canonicalId && inherent[occ.canonicalId] && !occ.duplicateOfOccurrenceId)).toEqual([]);
    });

    it("retains the exact assassinations and gates without expanding a group boss or low-trigger quest boss into the regular pool", () => {
        const regular = occurrences.filter(occ => occ.section === "RegionalBossResourceSlots");
        expect(regular.some(occ => occ.sourceNodeId === "data:node/neptune/psamathe" || occ.sourceNodeId === "data:node/deimos/exequias")).toBe(false);
        expect(regular.find(occ => occ.sourceNodeId === "data:node/phobos/iliad" && occ.rawReward === "Morphics"))
            .toMatchObject({ sourceId: "data:resourcebyavatar/the-sergeant", triggerChance: 1 });
        expect(regular.find(occ => occ.sourceId === "data:resourcebyavatar/janus-captain-vor" && occ.rawReward === "Ferrite"))
            .toMatchObject({ sourceNodeId: "data:node/mercury/tolstoj", regionalResourceEvidence: { prerequisiteIds: [PR.JUNCTION_MERCURY_VENUS, PR.ACTIVITY_STEEL_PATH] } });
        expect(regular.find(occ => occ.sourceNodeId === "data:node/sedna/merrow" && occ.rawReward === "Salvage"))
            .toMatchObject({ entryFee: { count: 25, consumed: false }, costs: [{ amount: 12, consumed: true }] });
    });

    it("retains geographically separate region pickup tables without assuming a published outer roll", () => {
        const a = occurrences.find(occ => occ.regionalMissionEvidence?.nodeTag === "SolNode2" && occ.rawReward === "Fieldron Sample");
        expect(a).toMatchObject({ sourceId: "data:node/venus/aphrodite", gameMode: "Mobile Defense", chanceSemantics: "table_slot",
            effectiveChance: null, regionalMissionEvidence: { prerequisiteIds: [PR.JUNCTION_VENUS_EARTH] } });
        const b = occurrences.find(occ => occ.regionalMissionEvidence?.nodeTag === "SettlementNode1" && occ.rawReward === "Morphics");
        expect(b).toMatchObject({ sourceId: "data:node/phobos/roche", regionalMissionEvidence: { prerequisiteIds: [PR.JUNCTION_MARS_PHOBOS] } });
        const c = occurrences.find(occ => occ.regionalMissionEvidence?.nodeTag === "SolNode409" && occ.rawReward === "Argon Crystal");
        expect(c).toMatchObject({ sourceId: "data:node/void/mot", triggerChance: null,
            regionalMissionEvidence: { prerequisiteIds: [PR.JUNCTION_SEDNA_ERIS] } });
    });

    it("keeps Effervo's ended Operation range distinct from current laboratory gatherings", () => {
        const splinter = occurrences.find(occ => occ.section === "GargoyleCryBossPayouts" && occ.rawReward === "Grotesque Splinter" && occ.sourceVariant === "Steel Path");
        expect(splinter).toMatchObject({ availability: "historical", archiveOnly: "ended_operation", isEvent: true,
            parsed: { quantity: 3, quantityMax: 5 }, stage: "Defeat The Fragmented" });
        const obols = occurrences.find(occ => occ.section === "LaboratoryResourcePickups" && occ.rawReward === "Entrati Obols");
        expect(obols).toMatchObject({ availability: "current", chance: null, unknownQuantity: true,
            prerequisiteIds: [PR.WHISPERS_WALL] });
    });

    it("does not confuse Amir's separate Somachord tracks or claim the ended Praghasa listing is current", () => {
        const songs = occurrences.filter(occ => occ.section === "SomachordVendorOffers" && occ.sourceId === "data:vendor/hollvania/amir");
        expect(songs.map(occ => [occ.rawReward, occ.canonicalId?.split("/").at(-1), occ.costs?.[0]?.amount])).toEqual([
            ["A Byte-Sized Adventure", "NightwaveFablesSongByteSizeItem", 5000],
            ["Running Late", "NightwaveRunningLateSongItem", 5000],
            ["What Fables Are Made Of", "NightwaveFablesSongItem", 5000],
        ]);
        const devourer = occurrences.find(occ => occ.section === "SomachordVendorOffers" && occ.rawReward === "Devourer");
        expect(devourer).toMatchObject({ availability: "historical", archiveOnly: "ended_operation", costs: [{ rawLabel: "Moonflesh", amount: 125 }] });
    });

    it("counts a direct Railjack completion grant without conflating it with a quest-unlocked purchasable feature", () => {
        const railjack = occurrences.find(occ => occ.section === "QuestExportedCompletionRewards" && occ.rawReward === "Railjack");
        expect(railjack).toMatchObject({ sourceId: "data:quest/rising-tide", availabilityWindow: "First quest completion", chance: 1,
            canonicalId: "items:/Lotus/Types/Game/CrewShip/Ships/RailJack", exportLocator: expect.stringContaining(".rewards[0]") });
        expect(occurrences.filter(occ => occ.sourceId === "data:quest/the-new-strange" && occ.rawReward === "Chroma Blueprint")).toHaveLength(1);
    });

    it("keeps the exact mining vein and landscape without using vein frequency as item odds", () => {
        const op = occurrences.find(occ => occ.section === "LandscapeMiningPayouts" && occ.rawReward === "Adramalium");
        expect(op).toMatchObject({ sourceLocation: "Cambion Drift", sourceId: "data:openworld/deimos/mining", stage: "Yellow Mining Lesions",
            chance: null, unknownQuantity: true, canonicalId: "items:/Lotus/Types/Items/Gems/Deimos/DeimosCommonOreAItem" });
    });

    it("retains the exact printed Fornax bounty levels rather than relabeling them from an unrelated table", () => {
        const payout = occurrences.find(occ => occ.section === "TauFornaxBounties" && occ.sourceLabel === "Level 55 - 60 Tau Fornax Docks Bounty"
            && occ.rawReward === "10X Universal Amniotika");
        expect(payout).toMatchObject({ stage: "Final stage", parsed: { quantity: 10 }, chance: 21.05 / 100,
            publishedRows: [{ locator: "Tau Fornax Bounty Rewards :: Level 55 - 60 Tau Fornax Docks Bounty :: Final stage :: row[1]" }],
        });
    });

    it("retains repeated DE bounty tables without counting a second tutorial payout", () => {
        const ids = new Set(occurrences.map(occ => occ.occurrenceId));
        expect(ids.size).toBe(occurrences.length);
        for (const location of ["Docks", "Junkyard", "Casino"]) {
            const rows = occurrences.filter(occ => occ.section === "TauFornaxBounties"
                && occ.sourceLabel === `Level 55 - 60 Tau Fornax ${location} Bounty`);
            const ordinary = rows.find(occ => occ.rawReward === "1500 Endo");
            const chips = rows.filter(occ => occ.rawReward === "270000X Chips");
            expect(chips).toHaveLength(2);
            const [first, duplicate] = chips;
            expect(first).toMatchObject({ chance: 1, parsed: { quantity: 270_000 }, slotCount: 1,
                availability: "conditional", availabilityWindow: expect.stringContaining("Tau quest") });
            expect(ordinary?.poolKey).not.toBe(first!.poolKey);
            expect(duplicate).toMatchObject({ duplicateOfOccurrenceId: first!.occurrenceId, poolKey: first!.poolKey });
        }
    });

    it("does not infer a particular date scene rotation from a guaranteed weekly inbox", () => {
        const amir = occurrences.filter(occ => occ.section === "KinematicDateScenes" && occ.sourceId === "data:kim/date-scene/amir");
        expect(amir).toHaveLength(5);
        expect(amir.find(occ => occ.rawReward === "Amir's Orbit Arcade Date")).toMatchObject({
            stage: "Loved", availabilityWindow: "One inbox scene per week", chance: null, effectiveChance: null,
            patchSource: { excerpt: expect.stringContaining("Loved (Rank 7 in the KIM)") },
        });
    });

    it("keeps exact Tusk resource rolls in the daylight cycle and Narmer rolls available all day", () => {
        const slot = occurrences.find(occ => occ.sourceId === "data:resourcebyavatar/tusk-thumper-doma" && occ.rawReward === "Charc Electroplax");
        expect(slot).toMatchObject({ chance: null, effectiveChance: null, unknownQuantity: true,
            publishedResourceRolls: { count: 8, slotChance: 4.17 / 100 },
            publishedRows: [{ excerpt: expect.stringContaining("Resource Drop Chance: 800.00%") }],
            availability: "rotating", availabilityWindow: CETUS_DAYLIGHT_WINDOW, prerequisiteIds: [PR.HUB_CETUS],
            primarySources: expect.arrayContaining([expect.objectContaining({ excerpt: expect.stringContaining("during daytime") })]),
        });
        const narmer = occurrences.find(occ => occ.sourceId === "data:resourcebyavatar/narmer-thumper-doma" && occ.rawReward === "Charc Electroplax");
        expect(narmer).toMatchObject({ availability: "current", prerequisiteIds: [PR.HUB_CETUS, PR.NEW_WAR],
            primarySources: expect.arrayContaining([expect.objectContaining({ excerpt: expect.stringContaining("regardless of what time of day") })]),
        });
        expect(narmer?.availabilityWindow).toBeUndefined();
    });

    it("records an exact DirectGiftz purchase without mistaking Chemistry for a price", () => {
        const gift = occurrences.find(occ => occ.section === "KinematicGiftOffers" && occ.canonicalId === "items:/Lotus/Types/Gameplay/1999Wf/Gifts/AirHockeyTable");
        expect(gift).toMatchObject({ chanceSemantics: "vendor_offer", availability: "current", costsDisposition: "unknown", prerequisiteIds: [PR.THE_HEX] });
        expect(gift?.costs).toBeUndefined();
    });

    it("distinguishes the permanent Nightwave ship blueprint offers from past season rank rewards", () => {
        const parts = occurrences.filter(occ => occ.section === "NightwaveCraftOfferings");
        expect(parts.map(occ => [occ.rawReward, occ.costs?.[0]?.amount, occ.availability]).sort()).toEqual([
            ["Nightwave Avionics Blueprint", 35, "current"], ["Nightwave Blueprint", 35, "current"],
            ["Nightwave Engines Blueprint", 35, "current"], ["Nightwave Fuselage Blueprint", 35, "current"],
        ]);
    });

    it("separates Dagath's Hollow's replication prices from the higher Foundry costs", () => {
        for (const [label, canonicalId] of [
            ["Dorrclave Blueprint", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/TnDagathBladeWhipBlueprint"],
            ["Dagath Blueprint", "items:/Lotus/Types/Recipes/WarframeRecipes/DagathBlueprint"],
        ]) {
            const replication = occurrences.find(occ => occ.sourceId === "data:dojo/dagaths-hollow" && occ.rawReward === label);
            expect(replication).toMatchObject({ canonicalId, costs: [{ currencyOrItemId: "currency:credits", amount: 15_000 }],
                prerequisiteIds: [PR.CLAN_DOJO] });
        }
    });

    it("retains the separate Catulast Aya bundle prices and quantities", () => {
        const bundles = occurrences.filter(occ => occ.section === "CatulastAyaOffers");
        expect(bundles.map(occ => [occ.parsed.quantity, occ.costs?.[0]?.amount]).sort((a, b) => a[0]! - b[0]!))
            .toEqual([[5, 75], [10, 150], [15, 225]]);
    });

    it("records Vyathan's ranked blueprint stand separately from the finished weapon", () => {
        const offer = occurrences.find(occ => occ.section === "TauStandingOffers" && occ.rawReward === "Vondar Blueprint");
        expect(offer).toMatchObject({ sourceId: "data:vendor/tau/vyathan", prerequisiteIds: [PR.TAU_QUEST, "syndicate_fornax_alliance_rank4"],
            costs: [{ currencyOrItemId: "currency:standing/fornax-alliance", amount: 15_000 }] });
    });

    it("does not confuse Sigma player installation costs with clan research contributions or House drops", () => {
        const sigma = occurrences.find(occ => occ.section === "SigmaRailjackArmaments" && occ.rawReward === "Vort MK I");
        expect(sigma).toMatchObject({ canonicalId: "items:/Lotus/Weapons/CrewShip/ElectricTether/ElectricTetherCannonTierA",
            sourceId: "data:dojo/dry-dock", chance: 1, chanceSemantics: "vendor_offer" });
        expect(sigma?.costs?.map(({ rawLabel, amount }) => [rawLabel, amount])).toEqual([
            ["Credits", 10_000], ["Gallos Rods", 20], ["Carbides", 1_000], ["Titanium", 300],
        ]);
    });

    it("records guaranteed starter equipment separately from a priced Sigma installation", () => {
        const starter = occurrences.find(occ => occ.section === "RailjackQuestArmaments" && occ.rawReward === "Tycho Seeker");
        expect(starter).toMatchObject({ sourceId: "data:quest/rising-tide", chance: 1, chanceSemantics: "deterministic" });
        expect(starter?.costs).toBeUndefined();
        const galvarc = occurrences.find(occ => occ.section === "SigmaRailjackArmaments" && occ.rawReward === "Galvarc MK III");
        expect(galvarc?.costs?.map(({ rawLabel, amount }) => [rawLabel, amount])).toEqual([
            ["Credits", 10_000], ["Isos", 40], ["Titanium", 2_000], ["Carbides", 600],
        ]);
    });

    it("distinguishes dropped Brakk and Detron blueprints from their legacy recipe records", () => {
        const brakk = occurrences.find(occ => occ.sourceId === "data:enemydrop/vem-tabook" && occ.rawReward === "Brakk Blueprint");
        expect(brakk).toMatchObject({ canonicalId: "items:/Lotus/Types/Recipes/Weapons/BrakkBlueprint", chance: 0.5, triggerChance: 0.25 });
        const detron = occurrences.find(occ => occ.sourceId === "data:enemydrop/zanuka-hunter" && occ.rawReward === "Detron Blueprint");
        expect(detron).toMatchObject({ canonicalId: "items:/Lotus/Types/Recipes/Weapons/DetronBlueprint", chance: 17.65 / 100, triggerChance: 1,
            primarySources: [{ revision: 2785526, excerpt: expect.stringContaining("Blueprint and components are dropped by the [[Zanuka Hunter]]") }],
        });
    });

    it("retains the permanent Teshin Captura offers at their listed Steel Essence price", () => {
        const scene = occurrences.find(occ => occ.section === "SteelPathSceneOffers" && occ.rawReward === "The Teacher Dojo Scene");
        expect(scene).toMatchObject({ sourceId: "data:vendor/steel-path/teshin", availability: "current", chance: 1,
            costs: [{ rawLabel: "Steel Essence", amount: 50 }], prerequisiteIds: [PR.ACTIVITY_STEEL_PATH] });
    });

    it("reads the event-directory Nightwave augment price from current rotating stock", () => {
        const mod = occurrences.find(occ => occ.section === "NightwaveCredOfferings" && occ.rawReward === "Critical Mutation");
        expect(mod).toMatchObject({ availability: "rotating", costs: [{ currencyOrItemId: "currency:nightwave-cred", amount: 20 }] });
    });

    it("maps all twelve printed Brysko tier rows to blueprint identities without changing Endo", () => {
        const deckSlots = [["Docks", "Systems", "Systems"], ["Junkyard", "Chassis", "Chassis"], ["Casino", "Neuroptics", "Helmet"]] as const;
        const fornax = occurrences.filter(occ => occ.section === "TauFornaxBounties");
        for (const [deck, label, suffix] of deckSlots) {
            const drops = fornax.filter(occ => occ.sourceLabel?.endsWith(` ${deck} Bounty`) && occ.rawReward.startsWith("Brysko"));
            expect(drops.map(occ => [occ.rawReward, occ.canonicalId, occ.chance, occ.parsed.quantity])).toEqual(
                [.1316, .1316, .1389, .1389].map(chance => [`Brysko ${label} Blueprint`,
                    `items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko${suffix}Blueprint`, chance, 1]),
            );
        }
        const endo = fornax.filter(occ => occ.parsed.baseLabel === "Endo");
        expect(endo).toHaveLength(12);
        expect(endo.every(occ => !occ.canonicalId && occ.unmatchedReason === "currency_endo")).toBe(true);
        for (const [, label, suffix] of deckSlots) {
            const offer = occurrences.find(occ => occ.section === "TauStandingOffers" && occ.sourceId === "data:vendor/tau/takkatamma"
                && occ.rawReward === `Brysko ${label} Blueprint`);
            expect(offer).toMatchObject({ canonicalId: `items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko${suffix}Blueprint`,
                costs: [{ currencyOrItemId: "currency:standing/fornax-alliance", amount: 20_000 }], prerequisiteIds: [PR.TAU_QUEST] });
        }
    });

    it("keeps the first heist visit out of the subsequent Phase 3 reward pool", () => {
        const source = "data:bounty/solaris/level-40-60-profittaker-phase-3";
        const repeated = occurrences.find(occ => occ.sourceId === source && occ.rawReward === "5X Atmo Systems");
        expect(repeated).toMatchObject({ stage: "Final Stage", chance: .10, parsed: { quantity: 5 },
            availabilityWindow: "Subsequent Completions", prerequisiteIds: [PR.SYNDICATE_SOLARIS_RANK5],
            publishedRows: [{ excerpt: expect.stringContaining("5X Atmo Systems — Uncommon (10.00%)") }],
        });
        const deployer = occurrences.find(occ => occ.sourceId === source && occ.rawReward === "Archgun Deployer");
        expect(deployer).toMatchObject({ stage: "First completion inbox", chance: 1, chanceSemantics: "deterministic" });
        expect(occurrences.some(occ => occ.sourceId === source && occ.rawReward === "Gravimag")).toBe(false);
    });

    it("distinguishes the one random Sister part reward from a whole Hound or guaranteed specific part", () => {
        const parts = occurrences.filter(occ => occ.section === "SisterHoundBlueprints");
        expect(parts).toHaveLength(12);
        const adlet = parts.find(occ => occ.rawReward === "Adlet Core Blueprint");
        expect(adlet).toMatchObject({ sourceId: "data:lich/tenet", stage: "Vanquish the Sister", chance: null,
            canonicalId: "items:/Lotus/Types/Recipes/ZanukaPetParts/ZanukaPetPartBodyABlueprint", parsed: { quantity: 1 },
            prerequisiteIds: [PR.ACTIVITY_SISTER_PARVOS] });
        expect(parts.some(occ => occ.canonicalId?.includes("ZanukaPetComplete"))).toBe(false);
    });

    it("does not price the first faction sigil at the separate standing offer price", () => {
        const sigil = occurrences.find(occ => occ.sourceId === "data:syndicate/first-initiation/steel-meridian"
            && occ.rawReward === "Steel Meridian Sigil");
        expect(sigil).toMatchObject({ availabilityWindow: "First initiation", chance: 1, costs: [
            { currencyOrItemId: "currency:credits", amount: 10_000 },
            { currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/Salvage", amount: 1_000 },
        ] });
    });
    it("keeps guaranteed uncommon medallions separate from the five extra slot rolls", () => {
        const defender = occurrences.filter(occ => occ.section === "FactionMedallionSpawns" && occ.rawReward === "Defender Insignia");
        expect(defender.map(occ => [occ.stage, occ.parsed.quantity, occ.chance])).toEqual([
            ["Two guaranteed uncommon medallions", 2, 1],
            ...[1, 2, 3, 4, 5].map(slot => [`Additional medallion ${slot} of 5`, 1, .25]),
        ]);
        expect(defender.every(occ => occ.availabilityWindow === "In an alert with eight medallion spawns"
            && occ.canonicalId?.endsWith("/SteelMeridianUncommonDogTag"))).toBe(true);
    });

    it("does not relabel a hybrid Uranus node as a space node or infer its overall pickup chance", () => {
        const puck = occurrences.find(occ => occ.regionalMissionEvidence?.nodeTag === "SolNode114" && occ.rawReward === "Polymer Bundle");
        expect(puck).toMatchObject({ sourceId: "data:node/uranus/puck", gameMode: "Exterminate", triggerChance: null,
            effectiveChance: null, regionalMissionEvidence: { prerequisiteIds: [PR.JUNCTION_SATURN_URANUS] } });
        const caelus = occurrences.filter(occ => occ.regionalMissionEvidence?.nodeTag === "SolNode907");
        expect(caelus.map(occ => occ.rawReward).sort()).toEqual(["Detonite Ampule", "Plastids", "Polymer Bundle"]);
        expect(caelus[0]).toMatchObject({ sourceId: "data:node/uranus/caelus", gameMode: "Interception", effectiveChance: null,
            regionalMissionEvidence: { prerequisiteIds: [PR.JUNCTION_SATURN_URANUS, PR.ARCHWING] },
        });
    });

    it("uses the host's key requirement for Mutalist Alad V rather than copying the Jordas quest gate", () => {
        const drops = occurrences.filter(occ => occ.section === "RegionalQuestBossResourceSlots" && occ.rawReward === "Nano Spores");
        const jordas = drops.find(occ => occ.sourceId === "data:resourcebyavatar/jordas-golem");
        const mutalist = drops.find(occ => occ.sourceId === "data:resourcebyavatar/mutalist-alad-v");
        expect(jordas).toMatchObject({ sourceNodeId: "data:node/eris/jordas-golem-assassinate", triggerChance: 1,
            regionalResourceEvidence: { prerequisiteIds: [PR.JUNCTION_PLUTO_SEDNA, PR.JORDAS_PRECEPT] } });
        expect(jordas?.entryFee).toBeUndefined();
        expect(mutalist).toMatchObject({ sourceNodeId: "data:node/eris/mutalist-alad-v-assassinate", triggerChance: 1,
            entryFee: { count: 1, consumed: true }, availabilityWindow: "Host supplies and consumes one Mutalist Alad V Assassinate Key",
            regionalResourceEvidence: { prerequisiteIds: [PR.JUNCTION_PLUTO_SEDNA] } });
        expect(mutalist?.chance).toBeCloseTo(.9742 * .7588);
    });

    it("uses separate variants and preserves a roll count, not an overall rate, for reinforced storage containers", () => {
        const komms = occurrences.find(occ => occ.sourceId === "data:resourcebyavatar/reinforced-grineer-storage-container" && occ.rawReward === "Komms");
        expect(komms).toMatchObject({ sourceVariant: "Reinforced Grineer Storage Container (2)", chance: null, effectiveChance: null,
            unknownQuantity: true, publishedResourceRolls: { count: 4, slotChance: 2.01 / 100 } });
        const tusk = occurrences.find(occ => occ.sourceId === "data:enemydrop/tusk-thumper-bull" && occ.rawReward === "Nyth");
        expect(tusk).toMatchObject({ chance: .25, effectiveChance: .25, triggerChance: 1, unknownQuantity: true,
            chanceSemantics: "enemy_trigger_x_conditional_slot", publishedResourceRolls: { count: 1, slotChance: .25 } });
        expect(occurrences.some(occ => occ.sourceId === "data:sigilbyavatar/tusk-thumper-bull" && occ.rawReward === "Nyth")).toBe(false);
    });

    it("separates a one-time junction task payout from a guardian reward and a normal mission rotation", () => {
        const task = occurrences.find(occ => occ.section === "JunctionTaskRewards" && occ.rawReward === "Orokin Cell");
        expect(task).toMatchObject({ sourceId: "data:junction/task/uranus/survival-titan", availabilityWindow: "Once per task",
            parsed: { quantity: 10 }, chance: 1, chanceSemantics: "deterministic" });
        expect(task).not.toHaveProperty("rotation");
    });

    it("keeps a season tier tied to its exact rank, not the evergreen Nightwave offerings", () => {
        const gear = occurrences.find(occ => occ.section === "NightwaveSeasonRankRewards" && occ.rawReward === "Prototype Shock Coils");
        expect(gear).toMatchObject({ sourceId: "data:nightwave/rank-reward", sourceVariant: "Amir's Shockwave", stage: "Rank 10",
            exportLocator: expect.stringContaining("ExportSyndicates.json#RadioLegionIntermission16Syndicate.titles["), chance: 1 });
        expect(gear?.costs).toBeUndefined();
    });

    it("keeps the three-day Steel Path Circuit reward separate from its quantity and later repeats", () => {
        const booster = occurrences.filter(occ => occ.rawReward === "3 Day Affinity Booster" && occ.sourceId.startsWith("data:node/duviri/"));
        expect(booster.map(occ => [occ.sourceId, occ.parsed.quantity, occ.rewardDurationSeconds, occ.chance])).toEqual([
            ["data:node/duviri/endless-tier-6-hard", 1, 259_200, .08],
            ["data:node/duviri/endless-tier-7", 1, 259_200, .08],
        ]);
        expect(booster[0]).toMatchObject({ canonicalId: "items:/Lotus/Types/Boosters/AffinityBooster",
            gameMode: "Hard", publishedRows: [{ excerpt: expect.stringContaining("3 Day Affinity Booster") }] });
    });

    it("distinguishes Duviri's guaranteed Orowyrm chest from an unquantified Maw Feeding result", () => {
        const clamp = occurrences.filter(occ => occ.section === "DuviriLandscapePayouts" && occ.rawReward === "Pathos Clamp");
        expect(clamp.map(occ => [occ.stage, occ.sourceVariant, occ.parsed.quantity, occ.chance])).toEqual([
            ["Orowyrm reward chest", "Normal", 10, 1], ["Orowyrm reward chest", "Steel Path", 15, 1],
        ]);
        const scale = occurrences.find(occ => occ.section === "DuviriMawFeeding" && occ.rawReward === "Ariette Scale");
        expect(scale).toMatchObject({ gameMode: "The Duviri Experience", stage: "Catch at least 10 fish", chance: null, unknownQuantity: true });
    });

    it("does not turn a purchased Drifter unlock into a grant of a built Warframe weapon", () => {
        const syam = occurrences.filter(occ => occ.sourceId === "data:vendor/duviri/teshins-cave" && occ.rawReward.startsWith("Syam"));
        expect(syam.map(occ => [occ.canonicalId?.split("/").at(-1), occ.costs?.[0]?.rawLabel, occ.costs?.[0]?.amount])).toEqual([
            ["DaxDuviriKatanaBlueprint", "Pathos Clamp", 50],
        ]);
    });

    it("keeps seasonal direct and bundle prices distinct", () => {
        const salix = occurrences.filter(occ => occ.canonicalId?.endsWith("/WinterSolsticeSalix") && occ.availabilityWindow === "During Tennobaum");
        expect(salix.map(occ => [occ.marketBundleTitle, occ.costs?.[0]?.amount, occ.availability])).toEqual([
            [undefined, 95, "rotating"], ["Winter Solstice Skin Bundle", 350, "rotating"],
        ]);
        expect(occurrences.find(occ => occ.rawReward === "Imperator Festive Syandana" && occ.marketBundleTitle === "Winter Accessories Bundle")).toMatchObject({
            costs: [{ kind: "platinum", amount: 280 }], availability: "historical",
        });
        expect(occurrences.find(occ => occ.rawReward === "Aculea Syandana" && occ.marketBundleTitle === "Lavos Khymia Collection")).toMatchObject({
            costs: [{ kind: "platinum", amount: 425 }], availability: "current",
            primarySources: expect.arrayContaining([expect.objectContaining({ locator: "Lavos Khymia Collection#Acquisition", revision: 2793204 })]),
        });
    });

    it("replays Varzia's standalone built Extractor price once, separately from Prime Legends packs", () => {
        const primeExtractor = occurrences.filter(occ => occ.section === "VarziaEquipmentOffers"
            && occ.sourceVariant !== "Prime Legends" && occ.rawReward.startsWith("Titan Extractor"));
        expect(primeExtractor.map(occ => [occ.canonicalId, occ.costs?.[0]?.currencyOrItemId, occ.costs?.[0]?.amount])).toEqual([
            ["items:/Lotus/Types/Ship/AdvancedResourceDrone", "currency:regal-aya", 1],
        ]);
    });

    it("retains the correct currency and form in Melica's and Zorba's priced wares", () => {
        const upperLimb = occurrences.find(occ => occ.section === "MelicaWeaponOffers" && occ.rawReward === "Nunchasa Upper Limb Blueprint");
        expect(upperLimb).toMatchObject({ sourceId: "data:vendor/zariman/cephalon-melica",
            canonicalId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/DuelistBowUpperLimbBlueprint",
            costs: [{ rawLabel: "Entropic Kuva", amount: 50 }], prerequisiteIds: [PR.ANGELS_ZARIMAN, PR.WHISPERS_WALL] });
        const narin = occurrences.find(occ => occ.section === "MelicaNarinOffers" && occ.rawReward === "Narin Blueprint");
        expect(narin?.costs).toEqual([expect.objectContaining({ rawLabel: "Entropic Kuva", amount: 400 })]);
        const follie = occurrences.find(occ => occ.section === "AspirantZorbaOffers" && occ.rawReward === "Follie Neuroptics Blueprint");
        expect(follie).toMatchObject({ canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/FollieHelmetBlueprint",
            costs: [{ rawLabel: "Atramentum", amount: 400 }] });
    });

    it("distinguishes the wounded conservation reward from the revived companion with the same name", () => {
        const panzer = occurrences.find(occ => occ.sourceId === "data:activity/deimos/conservation" && occ.rawReward === "Weakened Panzer Vulpaphyla");
        expect(panzer).toMatchObject({ canonicalId: "items:/Lotus/Types/Items/Deimos/WoundedInfestedCritterRareRewardItem",
            parsed: { quantity: 1 }, stage: "Capture the wounded animal" });
        expect(occurrences.some(occ => occ.sourceId === "data:activity/deimos/conservation"
            && occ.canonicalId?.endsWith("/ArmoredInfestedCatbrowPetPowerSuit"))).toBe(false);
    });

    it("requires the named daily race rather than paying a K-Drive blueprint from any Cambion race", () => {
        const decks = occurrences.filter(occ => occ.section === "CambionRaceBlueprints");
        expect(decks.map(occ => [occ.rawReward, occ.stage, occ.availability])).toEqual([
            ["Feverspine Blueprint", "Dead Drop", "rotating"], ["Gristlebuck Blueprint", "Muck and Mire", "rotating"],
            ["Nodulite Blueprint", "Exocrine Flow", "rotating"], ["Steeba Blueprint", "Pride Before a Fall", "rotating"],
        ]);
    });

    it("attributes the Nightwave Cred offer to the published Macak recipe, not the same-output sibling", () => {
        const offers = occurrences.filter(occ => occ.sourceId === "data:nightwave/cred-offerings" && occ.rawReward === "Wukong Macak Helmet Blueprint"
            && !occ.duplicateOfOccurrenceId && occ.resolutionStatus === "resolved_exact");
        expect(offers).toEqual([expect.objectContaining({
            canonicalId: "items:/Lotus/Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint", availability: "rotating",
            costs: [expect.objectContaining({ currencyOrItemId: "currency:nightwave-cred", amount: 35 })],
        })]);
    });

    it("binds the Incubator Segment to the Unda quest payout, not a Junction reward", () => {
        const grants = occurrences.filter(occ => occ.canonicalId === "items:/Lotus/Types/Items/ShipFeatureItems/GeneticFoundryFeatureItem"
            && (occ.section === "QuestStageGrants" || occ.section === "JunctionRewards"));
        expect(grants).toEqual([expect.objectContaining({
            section: "QuestStageGrants", sourceId: "data:quest/howl-of-the-kubrow", stage: "Acquire the Incubator Segment",
            rawReward: "Incubator Segment", parsed: { baseLabel: "Incubator Segment", quantity: 1 }, chance: 1, chanceSemantics: "deterministic",
            exportLocator: "ExportKeys.json#/Lotus/Types/Keys/KubrowQuest/MissionOne.rewards[0]",
            primarySources: [expect.objectContaining({ revision: 2824310,
                locator: "Howl of the Kubrow#Acquire_the_Incubator_Segment:_Unda,_Venus" })],
        })]);
    });

    it("does not backfill obsolete Orbiter modules or treat a post-Rising Tide key as a completion grant", () => {
        const stages = occurrences.filter(occ => occ.section === "QuestStageGrants" && occ.sourceId === "data:quest/vors-prize");
        expect(stages.map(occ => occ.rawReward)).toEqual(["Arsenal Segment", "Comms Segment", "Foundry Segment", "Galleon Nav Coordinates",
            "Ascaris Negator Blueprint", "Burston Blueprint"]);
        const key = occurrences.find(occ => occ.rawReward === "Reliquary Key" && occ.sourceId === "data:quest/rising-tide");
        expect(key).toMatchObject({ stage: "Railjack Key Mission", prerequisiteIds: [PR.RISING_TIDE],
            exportLocator: "ExportKeys.json#/Lotus/Types/Keys/RailjackKeyHuntMission.missionReward.items[0]" });
    });

    it("keeps the Technocyte Coda Heartcell range and random inbox loot separate from purchased Coda weapons", () => {
        const rewards = occurrences.filter(occ => occ.sourceId === "data:lich/infested-coda");
        expect(rewards.map(occ => [occ.rawReward, occ.parsed.quantity, occ.parsed.quantityMax, occ.chance]).sort()).toEqual([
            ["Live Heartcell", 10, 15, 1], ["Technocyte Coda Stadium Scene", 1, undefined, null],
        ]);
        const ultimatum = occurrences.find(occ => occ.sourceId === "data:lich/tenet" && occ.rawReward === "Requiem Ultimatum");
        expect(ultimatum).toMatchObject({ chance: .25, chanceSemantics: "independent_roll",
            stage: "Convert or vanquish your own Adversary" });
    });

    it("distinguishes Eris Hive resource pickups from the Infested Salvage enemy payout", () => {
        const plastics = occurrences.find(occ => occ.regionalMissionEvidence?.nodeTag === "SolNode175" && occ.rawReward === "Plastids");
        expect(plastics).toMatchObject({ sourceId: "data:node/eris-mortem/naeglar", gameMode: "Hive", parsed: { quantity: 15, quantityMax: 25 },
            triggerChance: null, effectiveChance: null });
        const fragment = occurrences.find(occ => occ.sourceId === "data:node/eris-mortem/oestrus" && occ.rawReward === "Antiserum Injector Fragment");
        expect(fragment).toMatchObject({ gameMode: "Infested Salvage", chance: null, chanceSemantics: "independent_roll", parsed: { quantity: 7 } });
    });

    it("uses the pinned Riven identity instead of the identically named Raw* variant", () => {
        const rows = occurrences.filter(occ => occ.wikiVendorOffer?.vendorKey === "Acrithis"
            && /^(Melee|Pistol|Rifle|Kitgun|Zaw|Shotgun) Riven Mod$/.test(occ.rawReward));
        expect(rows.map(occ => occ.rawReward).sort()).toEqual(["Kitgun", "Melee", "Pistol", "Rifle", "Shotgun", "Zaw"].map(kind => `${kind} Riven Mod`));
        for (const occ of rows) expect(occ).toMatchObject({ resolutionStatus: "resolved_exact",
            canonicalId: expect.stringMatching(/^mods:\/Lotus\/Upgrades\/Mods\/Randomized\/(Lotus|Player).+RandomModRare$/),
            costs: [{ rawLabel: "Pathos Clamp", amount: 15 }], primarySources: expect.arrayContaining([
                expect.objectContaining({ locator: `Module:Mods/data#Mods[${occ.rawReward}].InternalName` }),
            ]),
        });
    });

    it("cites the location and Hex gate only for the Scuttler Husk Kuva exchange", () => {
        const exchange = occurrences.find(occ => occ.section === "AcrithisFixedOffers" && occ.rawReward === "Kuva" && occ.parsed.quantity === 14_000);
        expect(exchange).toMatchObject({ sourceLocation: "Dormizone", availabilityWindow: "Weekly limit 3", prerequisiteIds: [PR.THE_HEX],
            costs: [{ rawLabel: "Scuttler Husk", amount: 25 }], primarySources: [
                expect.objectContaining({ locator: "Acrithis#Exchange_Scuttler_Husks", excerpt: expect.stringContaining("Kuva (14,000)|Scuttler Husk|25") }),
                expect.objectContaining({ revision: 2836788, excerpt: expect.stringContaining("purchase limit of 3 per week") }),
            ],
        });
        expect(occurrences.find(occ => occ.section === "AcrithisFixedOffers" && occ.rawReward === "Scholar's Landing Scene")?.prerequisiteIds).toEqual([PR.DUVIRI_PARADOX]);
    });

    it("keeps the three Odonata quest components distinct from the quest start inbox blueprint", () => {
        const parts = occurrences.filter(occ => occ.section === "QuestStageGrants" && occ.sourceId === "data:quest/the-archwing");
        expect(parts.map(occ => [occ.rawReward, occ.exportLocator?.split("/").at(-1)]).sort()).toEqual([
            ["Odonata Blueprint", expect.stringContaining("ArchwingQuestKeyChain.chainStages[0]")],
            ["Odonata Harness Blueprint", "MissionThree.rewards[0]"], ["Odonata Systems Blueprint", "MissionFour.rewards[0]"],
            ["Odonata Wings Blueprint", "MissionTwo.rewards[0]"],
        ]);
    });

    it("distinguishes Isolation Vaults and a quest unlock from Little Duck's priced Captura wares", () => {
        const scenes = occurrences.filter(occ => occ.section === "CapturaContainerPickups" || occ.section === "CapturaQuestUnlocks" || occ.section === "CapturaExoticGoods");
        expect(scenes.filter(occ => occ.sourceId === "data:container/deimos/isolation-vault").map(occ => occ.rawReward).sort()).toEqual([
            "Deimos Cenote Scene", "Deimos Crypt Scene", "Deimos Depths Scene", "Deimos Forsaken Scene", "Deimos Heart Scene", "Deimos Membrane Scene", "Deimos Verge Scene",
        ]);
        expect(scenes.find(occ => occ.rawReward === "Deimos Necralisk Scene")).toMatchObject({ sourceId: "data:quest/heart-of-deimos", chance: 1 });
        const littleDuck = scenes.filter(occ => occ.sourceId === "data:vendor/fortuna/vox-solaris");
        expect(littleDuck.map(occ => occ.rawReward).sort()).toEqual(["Altar", "Balcony", "Basin", "Concourse", "Fountain"].map(name => `Sentient ${name} Scene`));
        for (const scene of littleDuck) expect(scene).toMatchObject({ costs: [{ rawLabel: "Anomaly Shard", amount: 10 }],
            prerequisiteIds: [PR.WAR_WITHIN, PR.RISING_TIDE, PR.SYSTEM_PROXIMA_VEIL_ACCESS],
            primarySources: [expect.objectContaining({ revision: 2836881, locator: `Captura#Scenes[${scene.rawReward}]` })],
        });
    });

    it("does not transfer the Hades boss's resource behavior to Condor-deployed Ambulas", () => {
        const loot = occurrences.filter(occ => occ.sourceId === "data:resourcebyavatar/ambulas"
            && occ.section === "RegionalEnemyResources");
        expect(loot.map(occ => occ.rawReward).sort()).toEqual(["Alloy Plate", "Fieldron Sample", "Morphics", "Plastids", "Rubedo"]);
        expect(loot.find(occ => occ.rawReward === "Morphics")).toMatchObject({ triggerChance: .5, regionalResourceEvidence: {
            encounter: expect.objectContaining({ locator: "Ambulas#Notes", excerpt: expect.stringContaining("Hades Pluto do not drop items") }),
            outerRoll: expect.objectContaining({ excerpt: expect.stringContaining("97.42%") }),
        } });
    });

    it("prices exact Teshin blueprints in Steel Essence and retains the rotating bundle count", () => {
        const offers = occurrences.filter(occ => occ.sourceId === "data:vendor/steel-path/teshin" && occ.section === "NamedEquipmentOffers");
        const armor = offers.filter(occ => occ.rawReward.startsWith("Bishamo "));
        expect(armor.map(occ => [occ.rawReward, occ.costs?.[0]?.amount]).sort()).toEqual([
            ["Bishamo Cuirass Blueprint", 25], ["Bishamo Greaves Blueprint", 25], ["Bishamo Helmet Blueprint", 20], ["Bishamo Pauldrons Blueprint", 15],
        ]);
        expect(offers.find(occ => occ.rawReward === "Forma")).toMatchObject({ parsed: { quantity: 3 }, availability: "rotating",
            costs: [{ currencyOrItemId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 75 }],
            availabilityWindow: "Once during the Forma week of the 8-week rotation",
        });
    });

    it("uses the repeatable Conclave pool rather than the same-named tutorial resource records", () => {
        const drops = occurrences.filter(occ => occ.section === "ConclaveMatchRewards" && /(?:Polymer Bundle|Salvage)$/.test(occ.rawReward));
        expect(drops.map(occ => [occ.canonicalId, occ.parsed.quantity, occ.chance, occ.publishedRows?.length]).sort()).toEqual([
            ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", 500, .1265, 4],
            ["items:/Lotus/Types/Items/MiscItems/Salvage", 600, .1265, 4],
        ]);
    });

    it("does not transplant a planet's Rare resource into an Archwing mission", () => {
        const galilea = occurrences.filter(occ => occ.section === "RegionalMissionPickups" && occ.sourceId === "data:node/jupiter/galilea");
        expect(galilea.map(occ => occ.rawReward).sort()).toEqual(["Alloy Plate", "Hexenon", "Salvage"]);
        expect(galilea[0]).toMatchObject({ regionalMissionEvidence: { nodeTag: "SolNode905", prerequisiteIds: [PR.JUNCTION_CERES_JUPITER, PR.ARCHWING] },
            primarySources: [{ revision: 2774735, excerpt: expect.stringContaining("in place of their \"Rare\" region resource") }],
        });
    });

    it("separates Requiem Eterna adversary drops from the six-relic Market pack", () => {
        const eterna = occurrences.filter(occ => ["EternaAdversaryDrops", "EternaMarketPack"].includes(occ.section));
        expect(eterna.map(occ => [occ.sourceId, occ.parsed.quantity, occ.chanceSemantics, occ.chance, occ.costs?.[0]?.amount])).toEqual([
            ["data:activity/requiem/thralls", 1, "independent_roll", .05, undefined],
            ["data:activity/requiem/hounds", 1, "independent_roll", .05, undefined],
            ["data:market/platinum", 6, "market_offer", 1, 85],
        ]);
        expect(eterna.at(-1)).toMatchObject({ marketBundleTitle: "Requiem Eterna Relic Pack", primarySources: [
            { revision: 2834373, excerpt: expect.stringContaining("containing 6 Requiem Eterna Relics") },
        ] });
    });

    it("distinguishes harvested Kuva from survival conversion income and weekly Teshin stock", () => {
        const kuva = occurrences.filter(occ => occ.section === "KuvaHarvestRewards");
        expect(kuva.map(occ => [occ.sourceId, occ.parsed.quantity, occ.parsed.quantityMax, occ.prerequisiteIds, occ.chance])).toEqual([
            ["data:activity/kuva-siphon", 1_100, 1_400, [PR.WAR_WITHIN, PR.MR_5], 1],
            ["data:activity/kuva-flood", 2_000, 2_800, [PR.WAR_WITHIN, PR.MR_5], 1],
            ["data:activity/kuva-survival", 500, undefined, [PR.WAR_WITHIN], 1],
        ]);
        expect(occurrences.find(occ => occ.section === "AspirantZorbaOffers" && occ.rawReward === "Kuva")).toMatchObject({
            sourceId: "data:vendor/relay/aspirant-zorba", availabilityWindow: "Weekly limit 7", parsed: { quantity: 6_000 },
            costs: [{ rawLabel: "Atramentum", amount: 500 }], primarySources: expect.arrayContaining([
                expect.objectContaining({ revision: 2836788, excerpt: expect.stringContaining("purchase limit of 7 per week") }),
            ]),
        });
    });

    it("keeps the coffer Lanthorn guaranteed after the weekly main reward limit and parses the separate Archon Hunt pool", () => {
        expect(occurrences.find(occ => occ.section === "NetracellCofferGrants")).toMatchObject({
            sourceId: "data:additionalitembyavatar/entrati-netracell-coffer", rawReward: "Entrati Lanthorn", parsed: { quantity: 1 }, chance: 1,
            publishedRows: [{ locator: "Additional Item Drops by Source :: Entrati Netracell Coffer :: row[0]", excerpt: expect.stringContaining("100.00%") }],
            primarySources: [{ revision: 2827118, excerpt: expect.stringContaining("after the limit of 5 weekly runs") }],
        });
        expect(occurrences.find(occ => occ.section === "ArchonHuntCompletionRewards")).toMatchObject({
            sourceId: "data:activity/archon-hunt", rawReward: "Forma", parsed: { quantity: 3 }, chance: .025, chanceSemantics: "table_slot",
            availabilityWindow: "Weekly reward", prerequisiteIds: [PR.VEILBREAKER],
        });
    });

    it("does not use a quest reward's temporary duplicate as the Phobos Refinement payout", () => {
        const salvage = occurrences.find(occ => occ.section === "JunctionTaskRewards" && occ.sourceId === "data:junction/task/phobos/refine-relic");
        expect(salvage).toMatchObject({ canonicalId: "items:/Lotus/Types/Items/MiscItems/Salvage", parsed: { quantity: 1_000 },
            stage: "Refine a Void Relic at the console in the Orbiter", primarySources: [
                expect.objectContaining({ revision: 2818306, excerpt: expect.stringContaining("*1,000 {{Resource|Salvage}}") }),
                expect.objectContaining({ locator: "Junction#Mechanics" }),
                expect.objectContaining({ revision: 2836811, excerpt: 'InternalName = "/Lotus/Types/Items/MiscItems/Salvage"' }),
            ],
        });
    });

    it("keeps the two Shrine Defense completion ranges separate and does not reuse the old Perita Essence amount", () => {
        const pearls = occurrences.filter(occ => occ.section === "ShrineDefensePearls");
        expect(pearls.map(occ => [occ.sourceVariant, occ.parsed.quantity, occ.parsed.quantityMax, occ.chance])).toEqual([
            ["Normal", 14, 18, 1], ["Steel Path", 20, 24, 1],
        ]);
        expect(occurrences.find(occ => occ.sourceId === "data:activity/steel-path/perita-commandeered")).toMatchObject({
            rawReward: "Steel Essence", parsed: { quantity: 2 }, prerequisiteIds: [PR.ACTIVITY_STEEL_PATH, PR.THE_OLD_PEACE],
        });
    });

    it("preserves the fully qualified container and Entrati storefront IDs without inventing yields", () => {
        const containers = occurrences.filter(occ => occ.section === "LandscapeContainerPickups");
        expect(containers.filter(occ => occ.sourceId === "data:container/deimos/cambion-drift").map(occ => [occ.rawReward, occ.stage])).toEqual([
            ["Pustulite", "Break a Gravid Blastema"], ["Ganglion", "Break a Haptic Frond"], ["Lucent Teroglobe", "Break a Vitrific Outcrop"],
        ]);
        expect(containers.filter(occ => occ.sourceId === "data:container/fortuna/resource-containers").map(occ => occ.rawReward).sort()).toEqual([
            "Amarast", "Axidite", "Hesperon", "Noctrul", "Phasmin", "Travoride", "Venerol",
        ]);
        const tokens = occurrences.filter(occ => occ.section === "EntratiTokenTrades");
        expect(tokens.map(occ => [occ.rawReward, occ.sourceId, occ.unknownQuantity, occ.costsDisposition])).toEqual([
            ["Otak Token", "data:vendor/deimos/otak", true, "unknown"], ["Son Token", "data:vendor/deimos/son", true, "unknown"],
            ["Daughter Token", "data:vendor/deimos/daughter", true, "unknown"], ["Father Token", "data:vendor/deimos/father", true, "unknown"],
        ]);
    });

    it("unlocks air-support abilities with the associated craft rather than granting Air Support Charges", () => {
        const unlocked = occurrences.filter(occ => occ.section === "LandingCraftAirSupportUnlocks");
        expect(unlocked.map(occ => [occ.sourceId, occ.canonicalId?.split("/").at(-1)]).sort()).toEqual([
            ["data:landing-craft/liset", "LisetAutoHack"], ["data:landing-craft/mantis", "LisetMedStation"],
            ["data:landing-craft/nightwave", "LisetStun"], ["data:landing-craft/parallax", "LisetGoldenInstinct"],
            ["data:landing-craft/scimitar", "LisetBarrage"], ["data:landing-craft/skaut", "LisetKahl"],
            ["data:landing-craft/xiphos", "LisetTurret"],
        ]);
    });

    it("reads the finished third-weekend inbox items, not catalyst/reactor blueprints or a repeat pool", () => {
        const inbox = occurrences.filter(occ => occ.section === "GalleonOfGhoulsInbox" && occ.stage === "Weekend 3");
        expect(inbox.map(occ => [occ.rawReward, occ.parsed.quantity, occ.availability])).toEqual([
            ["Orokin Catalyst", 1, "conditional"], ["Orokin Reactor", 1, "conditional"],
        ]);
        expect(occurrences.find(occ => occ.section === "GalleonOfGhoulsInbox" && occ.rawReward === "Stratos Emblem")).toMatchObject({
            canonicalId: "items:/Lotus/Upgrades/Skins/Clan/BountyHunterBadgeItem", sourceVariant: "Complete any weekend", chance: 1,
        });
        expect(inbox[0]?.primarySources?.[0]).toMatchObject({ revision: 2815585, excerpt: expect.stringContaining("Attached: {{Resource|Orokin Catalyst}} & {{Resource|Orokin Reactor}}") });
    });

    it("keeps Pride's blade as a Pride component when used by both scythes", () => {
        const blade = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SiriusScytheBladeBlueprint";
        const reward = occurrences.find(occ => occ.sourceId === "data:node/uranus/the-kuva-wytch" && occ.rawReward === "Pride Blade Blueprint");
        expect(reward).toMatchObject({ canonicalId: blade, chance: .1429, exportLocator: expect.stringContaining("SiriusScytheBladeBlueprint.resultType") });
        const offers = occurrences.filter(occ => occ.section === "HunhowTalentOffers" && occ.canonicalId === blade);
        expect(offers.map(occ => occ.costs?.map(cost => [cost.rawLabel, cost.amount]))).toEqual([[["Emerald Talent", 45]]]);
    });

    it("does not reissue an ended rank reward as evergreen Nightwave stock", () => {
        const stalker = occurrences.find(occ => occ.section === "NightwaveSeasonRankRewards" && occ.rawReward === "Stalker Specter Blueprint");
        expect(stalker).toMatchObject({ sourceId: "data:nightwave/rank-reward", sourceVariant: "Nora's Mix Volume 7", stage: "Rank 6",
            availability: "historical", archiveOnly: "ended_nightwave_season", canonicalId: "items:/Lotus/Types/Recipes/Components/StalkerBallBlueprint" });
    });

    it("keeps the 2019 Wolf Hunt inbox and closed Scarlet Spear storefront historical", () => {
        const wolf = occurrences.find(occ => occ.sourceId === "data:alert/wolf-hunt-2019-1");
        expect(wolf).toMatchObject({ rawReward: "Nitain Extract", parsed: { quantity: 10 }, availability: "retired", chance: 1,
            availabilityWindow: "2019-05-10 – 2019-05-13", primarySources: [{ revision: 2815585, excerpt: expect.stringContaining("Completing the first mission") }],
        });
        expect(occurrences.find(occ => occ.sourceId === "data:events/scarlet-spear" && occ.rawReward === "OpLink")).toMatchObject({
            costs: [{ kind: "credits", amount: 1_000, consumed: true }], availability: "retired",
            primarySources: [expect.objectContaining({ locator: "OpLink#Acquisition" }), expect.objectContaining({ excerpt: expect.stringContaining("ended on April 28, 2020") })],
        });
    });

    it("does not manufacture an exact percentage for the occasional Repair Kit drop", () => {
        const repairKit = occurrences.find(occ => occ.sourceId === "data:enemy/domestik-drone"
            && occ.canonicalId === "mods:/Lotus/Upgrades/Mods/Sentinel/SentinelRepairKitMod");
        expect(repairKit).toMatchObject({ chance: null, effectiveChance: null, chanceSemantics: "independent_roll" });
    });
});
