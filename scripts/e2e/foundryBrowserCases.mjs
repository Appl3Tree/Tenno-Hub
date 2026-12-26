// Fixed browser oracles, not generated from the candidate. The pinned Public
// Export Plus ExportRecipes.json (040fcc3e) identifies most IDs; WFCD All.json
// supplies the Tau IDs missing from that snapshot. References point to relevant
// game-side claims. These DOM checks aren't a recipe availability evidence ledger.
const item = (path, name) => ({ path: `/Lotus/${path}`, name });
const misc = (key, name) => item(`Types/Items/MiscItems/${key}`, name);
const weapon = (path, name) => item(`Weapons/${path}`, name);
const warframe = (path, name) => item(`Powersuits/${path}`, name);
const gear = (key, name) => item(`Types/Restoratives/${key}`, name);
const ship = (key, name) => item(`Types/Items/ShipFeatureItems/${key}`, name);
const weaponPart = (key, name) => item(`Types/Recipes/Weapons/WeaponParts/${key}`, name);
const framePart = (key, name) => item(`Types/Recipes/WarframeRecipes/${key}`, name);
const bp = (path) => `/Lotus/${path}`;
const weaponBp = (key) => bp(`Types/Recipes/Weapons/${key}Blueprint`);
const frameBp = (key) => bp(`Types/Recipes/WarframeRecipes/${key}Blueprint`);
const gearBp = (key) => bp(`Types/StoreItems/Consumables/${key}Blueprint`);
const active = "orbiter-foundry";
const wiki = (name) => `https://wiki.warframe.com/w/${encodeURIComponent(name.replaceAll(" ", "_"))}#Acquisition`;

const ferrite = misc("Ferrite", "Ferrite");
const salvage = misc("Salvage", "Salvage");
const polymer = misc("PolymerBundle", "Polymer Bundle");
const nanos = misc("Nanospores", "Nano Spores");
const cells = misc("OrokinCell", "Orokin Cell");
const neurodes = misc("Neurode", "Neurodes");
const neural = misc("NeuralSensor", "Neural Sensors");
const plastics = misc("Plastids", "Plastids");
const alloy = misc("AlloyPlate", "Alloy Plate");
const morphics = misc("Morphic", "Morphics");
const forma = misc("Forma", "Forma");
const gallium = misc("Gallium", "Gallium");
const circuits = misc("Circuits", "Circuits");
const cryotic = misc("Cryotic", "Cryotic");
const argon = misc("ArgonCrystal", "Argon Crystal");
const mutagenMass = item("Types/Items/Research/BioComponent", "Mutagen Mass");
const resource = (key, name) => item(`Types/Items/Research/${key}Fragment`, name);
const lato = weapon("Tenno/Pistol/Pistol", "Lato");
const furis = weapon("Tenno/Pistol/AutoPistol", "Furis");
const lexPrime = weapon("Tenno/Pistols/PrimeLex/PrimeLex", "Lex Prime");
const bolto = weapon("Tenno/Pistol/CrossBow", "Bolto");
const akbolto = weapon("Tenno/Akimbo/AkimboBolto", "Akbolto");
const dualSkana = weapon("Tenno/Melee/DualShortSword/DualShortSword", "Dual Skana");
const galatine = weapon("Tenno/Melee/Swords/GreatSword/TennoGreatSword", "Galatine");
const magistar = weapon("Tenno/Melee/Maces/PaladinMace/PaladinMaceWeapon", "Magistar");
const cernos = weapon("Tenno/Bows/AntlerBow/AntlerBow", "Cernos");
const mutalistCernos = weapon("Infested/Bow/InfCernosBow/InfCernos", "Mutalist Cernos");
const boltor = weapon("Tenno/Rifle/BoltoRifle", "Boltor");
const kronen = weapon("Tenno/Melee/Tonfa/TonfaContestWinner/TennoTonfa", "Kronen");
const bo = weapon("Tenno/Melee/Staff/Staff", "Bo");
const kunai = weapon("Tenno/ThrowingWeapons/Kunai", "Kunai");
const tipedo = weapon("Tenno/Melee/Staff/MonkSpade/TnoMonkStaff", "Tipedo");
const vasto = weapon("Tenno/Pistol/RevolverPistol", "Vasto");
const akvasto = weapon("Tenno/Akimbo/DualVastos", "Akvasto");
const redeemer = weapon("Tenno/Melee/Gunblade/TnoGunblade", "Redeemer");
const dayAspect = framePart("AnimusComponent", "Day Aspect");
const nightAspect = framePart("AnimaComponent", "Night Aspect");
const voltNeuroptics = framePart("VOLTHelmetComponent", "Volt Neuroptics");
const parts = (key, name = key) => [
    framePart(`${key}HelmetComponent`, `${name} Neuroptics`),
    framePart(`${key}ChassisComponent`, `${name} Chassis`),
    framePart(`${key}SystemsComponent`, `${name} Systems`),
];
const voidrigParts = [
    ["Chassis", "Casing"], ["Engine", "Engine"], ["Systems", "Capsule"], ["WeaponPod", "Weapon Pod"],
].map(([key, label]) => item(`Types/Gameplay/InfestedMicroplanet/Resources/Mechs/NecromechPart${key}Item`, `Voidrig ${label}`));
const tau = (key, name) => item(`Types/Gameplay/TauFornax/Resources/TauFornaxResource${key}`, name);
const hiveCore = tau("HiveDrownedCore", "Hive-Drowned Core");

function recipe(blueprintPath, credits, seconds, ingredients, { yield: outputQuantity = 1, consumption = "consumed", dispute } = {}) {
    return { blueprintPath, credits, seconds, ingredients, outputQuantity, consumption, dispute };
}
const batch = (path, qty, credits, ingredients, seconds = 60, dispute) =>
    recipe(path, credits, seconds, ingredients, { yield: qty, consumption: "reusable", dispute });
const single = (id, output, r, extra = {}) => ({ id, output, recipes: [r], reference: wiki(output.name), ...extra });
const noFoundry = (id, output, blueprintPath, context, source, extra = {}) => ({
    id, output, recipes: [], exclusions: [{ blueprintPath, context }], source, reference: wiki(output.name), ...extra,
});
const soldIngredient = (ingredient, count) => ({ ingredient, count, sell: true });

const brakk = weapon("Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon", "Brakk");
const detron = weapon("Corpus/Pistols/CorpusHandShotgun/CorpusHandCannon", "Detron");
const assassinRecipe = (name) => recipe(weaponBp(name), 15000, 43200, [
    [weaponPart(`${name}Barrel`, `${name} Barrel`), 1], [weaponPart(`${name}Receiver`, `${name} Receiver`), 1], [cells, 10],
]);
const brakkRecipe = assassinRecipe("Brakk");
const detronRecipe = assassinRecipe("Detron");
const cipher = gear("Cipher", "Cipher");
const cipher1 = batch(gearBp("Cipher"), 1, 100, [[ferrite, 400], [salvage, 400]]);
const cipher10 = batch(gearBp("TenCipher"), 10, 9000, [[ferrite, 3600], [nanos, 3600]]);
const cipher100 = batch(gearBp("HundredCipher"), 100, 90000, [[ferrite, 36000], [nanos, 36000]]);
const brysko = warframe("Brysko/Brysko", "Brysko");
const bryskoRecipe = recipe(frameBp("Brysko/Brysko"), 25000, 259200, [
    ...parts("Brysko/Brysko", "Brysko").map((part) => [part, 1]), [tau("ChimericDistillate", "Chimeric Distillate"), 10],
]);
const excludedSmall = bp("Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint");
const restoreUrl = "https://wiki.warframe.com/w/Squad_Energy_Restore?oldid=2694628";
const risingTide = "https://www.warframe.com/en/guides/quest-guide/rising-tide";

export const CASES = [
    single("equinox", warframe("YinYang/YinYang", "Equinox"), recipe(frameBp("AnimaAnimus"), 25000, 259200, [[nightAspect, 1], [dayAspect, 1], [forma, 1]]), {
        deep: [[framePart("AnimaChassisComponent", "Equinox Night Chassis"), 1], [framePart("AnimusHelmetComponent", "Equinox Day Neuroptics"), 1]],
        reverse: [{ ingredient: dayAspect, count: 1 }],
    }),
    single("chroma", warframe("Dragon/Dragon", "Chroma"), recipe(frameBp("Chroma"), 25000, 259200, [...parts("Chroma").map((p) => [p, 1]), [voltNeuroptics, 1]]), {
        deep: [[framePart("FrostChassisComponent", "Frost Chassis"), 1], [framePart("EmberHelmetComponent", "Ember Neuroptics"), 1], [framePart("SarynSystemsComponent", "Saryn Systems"), 1]],
        reverse: [{ ingredient: voltNeuroptics, count: 1 }],
    }),
    single("voidrig", warframe("EntratiMech/NechroTech", "Voidrig"), recipe(bp("Types/Recipes/DeimosRecipes/Mechs/NecromechBlueprint"), 25000, 259200, voidrigParts.map((p) => [p, 1])), {
        deep: [[item("Types/Items/Gems/Deimos/DeimosCommonOreAAlloyItem", "Adramal Alloy"), 60], [item("Types/Gameplay/InfestedMicroplanet/Resources/OrbStoneItem", "Lucent Teroglobe"), 140]],
        reverse: [{ ingredient: voidrigParts[0], count: 1 }],
    }),
    single("akjagara", weapon("Tenno/Pistols/TigrisRedeemerSetPistol/TnoBladedPistols", "Akjagara"), recipe(weaponBp("TnoBladedPistols"), 20000, 43200, [[akbolto, 1], [dualSkana, 1], [cells, 2]]), {
        deep: [[bolto, 2], [lato, 2]], reverse: [{ ingredient: akbolto, count: 1 }],
    }),
    single("proboscis-cernos", weapon("Tenno/Bows/PrimeDerelictCernos/DerelictCernos", "Proboscis Cernos"), recipe(weaponBp("DerelictCernos"), 15000, 43200, [[mutalistCernos, 1], [polymer, 1600], [misc("Alertium", "Nitain Extract"), 5], [nanos, 25000]]), {
        deep: [[cernos, 1], [cryotic, 1200]], reverse: [{ ingredient: mutalistCernos, count: 1 }],
    }),
    single("sibear", weapon("Tenno/Melee/Hammer/IceHammer/IceHammer", "Sibear"), recipe(weaponBp("IceHammer"), 30000, 43200, [[magistar, 1], [cryotic, 30000], [alloy, 50000]]), {
        deep: [[gallium, 3], [ferrite, 750]], reverse: [{ ingredient: magistar, count: 1 }],
    }),
    single("hema", weapon("Infested/LongGuns/InfWFAccompanyingPri/InfestedBurstRifle", "Hema"), recipe(bp("Weapons/ClanTech/Bio/InfestedBurstRifleBlueprint"), 30000, 86400, [[mutagenMass, 5], [salvage, 50000], [circuits, 5000], [forma, 1]]), {
        deep: [[resource("Bio", "Mutagen Sample"), 50]], reverse: [{ ingredient: mutagenMass, count: 5 }],
    }),
    single("paracesis", weapon("Orokin/BallasSword/BallasSwordWeapon", "Paracesis"), recipe(weaponBp("BallasSword"), 30000, 43200, [[misc("PrimeBucks", "Orokin Ducats"), 1000], [galatine, 1], [item("Types/Gameplay/Eidolon/Resources/SentientShards/SentientShardCommonItem", "Eidolon Shard"), 5], [cells, 15]]), {
        deep: [[gallium, 4], [alloy, 200]], reverse: [{ ingredient: galatine, count: 1 }],
    }),
    single("afuris", weapon("Tenno/Akimbo/AkimboAutoPistols", "Afuris"), recipe(weaponBp("AFuris"), 20000, 43200, [[furis, 2], [cells, 1]]), { reverse: [{ ingredient: furis, count: 2 }] }),
    single("aklex-prime", weapon("Tenno/Akimbo/AkLexPrimePistols", "Aklex Prime"), recipe(weaponBp("AklexPrime"), 15000, 43200, [[lexPrime, 2], [weaponPart("AklexPrimeLink", "Aklex Prime Link"), 1]]), { reverse: [{ ingredient: lexPrime, count: 2 }] }),
    single("akbolto", akbolto, recipe(weaponBp("AkBolto"), 20000, 43200, [[bolto, 2], [cells, 1]]), { reverse: [{ ingredient: bolto, count: 2 }] }),
    {
        id: "small-energy-restore", output: gear("TeamEnergyTotem", "Squad Energy Restore (Small)"), reference: restoreUrl,
        recipes: [
            batch(gearBp("Restoratives/TeamEnergyTotem"), 1, 1000, [[polymer, 25], [ferrite, 250]]),
            batch(gearBp("Restoratives/TenTeamEnergyTotem"), 10, 9000, [[polymer, 225], [nanos, 2250]], 60),
        ],
        exclusions: [{ blueprintPath: excludedSmall, context: "internal" }],
    },
    {
        id: "medium-energy-restore", output: gear("ClanTeamEnergyTotem", "Squad Energy Restore (Medium)"), reference: restoreUrl,
        recipes: [
            batch(bp("Weapons/ClanTech/Energy/ClanTeamEnergyBlueprint"), 1, 4000, [[ferrite, 600], [alloy, 150]]),
            batch(bp("Weapons/ClanTech/Energy/ClanTenTeamEnergyBlueprint"), 10, 9000, [[polymer, 225], [nanos, 2250]]),
        ],
    },
    {
        id: "large-energy-restore", output: gear("SyndicateTeamEnergyTotem", "Squad Energy Restore (Large)"), reference: restoreUrl,
        recipes: [
            batch(gearBp("Restoratives/SyndicateTeamEnergyTenPack"), 10, 9000, [[polymer, 500], [nanos, 3000]]),
            batch(bp("Weapons/ClanTech/Energy/LargeHundredTeamEnergyBlueprint"), 100, 90000, [[polymer, 5000], [nanos, 30000]]),
        ],
    },
    {
        id: "air-support", output: gear("LisetAirSupport", "Air Support Charges"), reference: "https://wiki.warframe.com/w/Air_Support_Charges?oldid=2818541#Acquisition",
        recipes: [
            batch(gearBp("LisetAirSupport"), 10, 4000, [[ferrite, 1200], [salvage, 2000], [plastics, 700], [morphics, 1]]),
            batch(gearBp("LisetAirSupportHundred"), 100, 40000, [[ferrite, 12000], [salvage, 20000], [plastics, 7000], [morphics, 10]]),
        ],
    },
    { id: "cipher", output: cipher, reference: wiki("Cipher"), recipes: [cipher1, cipher10, cipher100] },
    single("brakk", brakk, brakkRecipe, {
        source: /Vem Tabook|Grustrag Three/i, reverse: [{ ingredient: brakkRecipe.ingredients[0][0], count: 1 }],
        exclusions: [{ blueprintPath: weaponBp("GrineerHandcannon"), context: "foundry-historical", dossierName: "Brakk Blueprint", forbiddenSource: /Vem Tabook|Grustrag Three/i }],
    }),
    single("detron", detron, detronRecipe, {
        source: /Zanuka Hunter/i, reverse: [{ ingredient: detronRecipe.ingredients[0][0], count: 1 }],
        exclusions: [{ blueprintPath: weaponBp("CorpusHandcannon"), context: "internal", dossierName: "Detron Blueprint", forbiddenSource: /Zanuka Hunter/i }],
    }),
    single("koumei", warframe("Koumei/Koumei", "Koumei"), recipe(frameBp("Koumei"), 25000, 86400, [...parts("Koumei").map((p) => [p, 1]), [misc("ShrineFragment", "Fate Pearl"), 30]])),
    single("rhino", warframe("Rhino/Rhino", "Rhino"), recipe(frameBp("Rhino"), 25000, 86400, [...parts("Rhino").map((p) => [p, 1]), [neurodes, 1]])),
    // Tau exact identities from WFCD, cross-checkable against the Wiki manufacturing tables.
    single("brysko", brysko, bryskoRecipe, {
        prereqs: { quest_tau: false },
        stock: [[hiveCore, 250]],
        deep: [[hiveCore, 250], [hiveCore, 150], [hiveCore, 200]],
        plan: { recipe: bryskoRecipe, phases: [{ qty: 1, resource: hiveCore, need: 600, have: 250, left: 350, updateTo: 251 }] },
    }),
    single("kullervo-prime", warframe("PaxDuviricus/KullervoPrime", "Kullervo Prime"), recipe(frameBp("KullervoPrime"), 25000, 259200, [...parts("KullervoPrime", "Kullervo Prime").map((p) => [p, 1]), [cells, 5]])),
    single("vondar", weapon("Sentients/SentBryskoShotgun/SentBryskoShotgunPlayer", "Vondar"), recipe(weaponBp("SentBryskoShotgun"), 25000, 86400, [
        [weaponPart("SentBryskoShotgunBarrel", "Vondar Barrel"), 1], [weaponPart("SentBryskoShotgunReceiver", "Vondar Receiver"), 1], [weaponPart("SentBryskoShotgunStock", "Vondar Stock"), 1],
    ])),
    single("rain-and-shine", weapon("Sentients/SentEntBryskoFists/SentEntBryskoFistWeaponPlayer", "Rain & Shine"), recipe(weaponBp("SentEntBryskoFist"), 25000, 43200, [
        [weaponPart("SentEntBryskoFistLeftGauntlet", "Rain & Shine Left Gauntlet"), 1], [weaponPart("SentEntBryskoFistRightGauntlet", "Rain & Shine Right Gauntlet"), 1],
    ])),
    single("dabormu", weapon("Sentients/SentEntTonfa/SentEntTonfaWeapon", "Dabormu"), recipe(weaponBp("SentEntTonfa"), 25000, 43200, [
        [weaponPart("SentEntTonfaBlade", "Dabormu Blade"), 2], [weaponPart("SentEntTonfaHandle", "Dabormu Handle"), 2],
    ])),
    single("rauta-prime", weapon("Tenno/LongGuns/PrimeRauta/PrimeRauta", "Rauta Prime"), recipe(weaponBp("RautaPrime"), 15000, 43200, [
        [weaponPart("RautaPrimeBarrel", "Rauta Prime Barrel"), 1], [weaponPart("RautaPrimeReceiver", "Rauta Prime Receiver"), 1], [weaponPart("RautaPrimeStock", "Rauta Prime Stock"), 1], [cells, 10],
    ])),
    single("vitrica-prime", weapon("Tenno/Melee/Swords/PrimeVitrica/PrimeVitrica", "Vitrica Prime"), recipe(weaponBp("VitricaPrime"), 15000, 43200, [
        [weaponPart("VitricaPrimeBlade", "Vitrica Prime Blade"), 1], [weaponPart("VitricaPrimeHandle", "Vitrica Prime Handle"), 1], [cells, 15],
    ])),
    noFoundry("lato", lato, weaponBp("Lato"), "market-prebuilt", /Market/i),
    noFoundry("braton", weapon("Tenno/Rifle/Rifle", "Braton"), weaponBp("Braton"), "market-prebuilt", /Market/i),
    noFoundry("tenet-arca-plasmor", weapon("Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor", "Tenet Arca Plasmor"), weaponBp("LawyerWeapons/CrpBEArcaPlasmor"), "adversary-delivery", /Sister(?:s)? of Parvos/i),
    noFoundry("kuva-hek", weapon("Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon", "Kuva Hek"), weaponBp("KuvaWeapons/KuvaHek"), "adversary-delivery", /Kuva Lich/i),
    ...[
        ["fuselage", "Hull", "Fuselage"], ["propulsion-systems", "HoodBrace", "Propulsion Systems"],
        ["port-nacelle", "NacelleLeft", "Port Nacelle"], ["starboard-nacelle", "NacelleRight", "Starboard Nacelle"],
        ["tail-section", "Tail", "Tail Section"], ["engine-cowling", "Hood", "Engine Cowling"],
    ].map(([id, key, name]) => noFoundry(`rising-tide-${id}`, ship(`Railjack/Railjack${key}FeatureItem`, name), bp(`Types/Items/ShipFeatureItems/Railjack/Railjack${key}FeatureItemBlueprint`), "dry-dock-quest-repair", /Rising Tide|Dry Dock/i, { reference: risingTide })),
    single("railjack-cephalon", ship("RailjackCephalonShipFeatureItem", "Railjack Cephalon"), recipe(bp("Types/Recipes/Railjack/RailjackCephalonBlueprint"), 0, 10, [
        [resource("Bio", "Mutagen Sample"), 15],
        [resource("Chem", "Detonite Ampule"), 15],
        [resource("Energy", "Fieldron Sample"), 15],
    ]), {
        reference: "https://wiki.warframe.com/w/Rising_Tide?oldid=2830201",
    }),
    single("boltor-boltace", weapon("Tenno/Melee/Tonfa/Boltonfa/Boltonfa", "Boltace"), recipe(weaponBp("Boltonfa"), 20000, 43200, [[boltor, 1], [kronen, 1], [gallium, 2]]), {
        stock: [[boltor, 1]], reverse: [soldIngredient(boltor, 1)],
    }),
    single("bo-kunai-tipedo", tipedo, recipe(weaponBp("TnoMonkStaff"), 20000, 43200, [[neural, 2], [polymer, 1600], [kunai, 1], [bo, 1]]), {
        stock: [[bo, 1], [kunai, 1]], reverse: [soldIngredient(bo, 1), soldIngredient(kunai, 1)],
    }),
    single("tipedo-lesion", weapon("Infested/Melee/TipedoStaff/InfTipedoStaff", "Lesion"), recipe(weaponBp("InfTipedo"), 15000, 43200, [[tipedo, 1], [plastics, 1400], [neurodes, 4], [nanos, 2300]]), {
        stock: [[tipedo, 1]], reverse: [soldIngredient(tipedo, 1)],
    }),
    single("vasto-akvasto", akvasto, recipe(weaponBp("DualVastos"), 20000, 43200, [[vasto, 2], [cells, 2]]), {
        stock: [[vasto, 1]], reverse: [soldIngredient(vasto, 2)],
    }),
    single("vasto-redeemer", redeemer, recipe(weaponBp("TennoGunblade"), 20000, 43200, [[vasto, 1], [dualSkana, 1], [argon, 2]]), {
        stock: [[vasto, 1], [akvasto, 1]], reverse: [soldIngredient(vasto, 1), { ingredient: akvasto, count: 0, sell: true }],
    }),
    {
        id: "consumed-quantity", output: brakk, reference: wiki("Brakk"),
        stock: [[{ path: brakkRecipe.blueprintPath }, 1], [brakkRecipe.ingredients[0][0], 5], [brakkRecipe.ingredients[1][0], 5], [cells, 6]],
        plan: { recipe: brakkRecipe, blueprintNames: ["Brakk Blueprint"], phases: [
            { qty: 1, blueprintNeed: 1, resource: cells, need: 10, have: 6, left: 4, credits: 15000 },
            { qty: 5, blueprintNeed: 5, resource: cells, need: 50, have: 6, left: 44, credits: 75000, updateTo: 7 },
        ] },
    },
    {
        id: "reusable-quantity", output: cipher, reference: wiki("Cipher"),
        stock: [[{ path: cipher1.blueprintPath }, 1], [ferrite, 100], [salvage, 2000]],
        plan: { recipe: cipher1, blueprintNames: ["Cipher Blueprint"], phases: [
            { qty: 1, blueprintNeed: 1, resource: ferrite, need: 400, have: 100, left: 300, credits: 100, hiddenInFarming: true },
            { qty: 5, blueprintNeed: 1, resource: ferrite, need: 2000, have: 100, left: 1900, credits: 500, updateTo: 101, hiddenInFarming: true },
        ] },
    },
    {
        id: "cipher-100-demand", output: cipher, reference: wiki("Cipher"),
        stock: [[{ path: cipher100.blueprintPath }, 1], [ferrite, 35999], [nanos, 108000]],
        // At these targets 10× runs would use exactly the same material totals,
        // so the owned 100× blueprint distinguishes the preferred recipe.
        plan: { recipe: cipher100, blueprintNames: ["100x Cipher Blueprint"], phases: [
            { qty: 100, blueprintNeed: 1, resource: ferrite, need: 36000, have: 35999, left: 1, credits: 90000, hiddenInFarming: true },
            { qty: 299, blueprintNeed: 1, resource: ferrite, need: 108000, have: 35999, left: 72001, credits: 270000, updateTo: 36000, hiddenInFarming: true },
        ] },
    },
];

export const catalogId = (path) => `items:${path}`;
export function recipeKey(c, r) {
    return { blueprintId: catalogId(r.blueprintPath), outputItemId: catalogId(c.output.path), context: r.context ?? active };
}

export function caseRecipeKeys(c) {
    return [...(c.recipes ?? [c.plan.recipe]), ...(c.exclusions ?? [])].map((r) => recipeKey(c, r));
}
