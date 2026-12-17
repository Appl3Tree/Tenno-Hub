import { PR } from "../../src/domain/ids/prereqIds";
import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

/** Special frame acquisition methods documented by Digital Extremes and the Wiki. */
export function buildSpecialWarframeRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const official = (version: number, field: string) => ({
        source: "official" as const, dataset: `Warframe Update ${version}`, field,
        sourceUrl: `https://www.warframe.com/en/patch-notes/pc/${version}-0-0`, confidence: "verified" as const,
    });
    const add = (itemId: string, sourceId: string, sourceKind: "mission" | "vendor" | "quest",
        evidence: SourceEvidence, details: Partial<AcquisitionRoute> = {}) => {
        if (!catalog[itemId]) return;
        const record = catalog[itemId] as { displayName?: unknown };
        const label = typeof record.displayName === "string" && record.displayName.trim()
            ? record.displayName : itemId.split("/").pop()!;
        const key = `${itemId}|${sourceId}|${JSON.stringify(details.context ?? {})}|${JSON.stringify(details.inputs ?? [])}`;
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:special-frame/${createHash("sha256").update(key).digest("hex").slice(0, 24)}`,
            rewardItemId: itemId, rewardAlias: { value: label, scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "Exact component blueprint identity for the named Warframe.", evidence },
            sourceId, sourceKind, context: {}, quantityMin: 1, quantityMax: 1,
            chance: { kind: "unknown", reason: "The source does not specify the reward probability." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence], ...details,
        }));
    };
    const bry = "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko";
    const tauGate = [{ kind: "quest" as const, id: "quest_tau" }];
    const standing = [{ currencyId: "currency:standing/fornax-alliance", amount: null }];
    const bryParts = [
        ["HelmetComponent", "Lastbloom Lounge", "data:bounty/tau/lastbloom-lounge"],
        ["SystemsComponent", "Manifold 90-BF", "data:bounty/tau/manifold-90bf"],
        ["ChassisComponent", "Elder Rustgarden", "data:bounty/tau/elder-rustgarden"],
    ] as const;
    for (const [part, hub, source] of bryParts) {
        add(bry + part, source, "mission", official(45, `Brysko: ${hub} bounty`),
            { context: { locationLabel: hub, gameMode: "Fornax Bounty" },
                prerequisitesDisposition: "partially-known", prerequisites: tauGate });
    }
    for (const suffix of ["Blueprint", ...bryParts.map(([part]) => part)]) {
        add(bry + suffix, "data:vendor/tau/takkatamma", "vendor", official(45, "Brysko: Takkatamma offerings"),
            { context: { vendorId: "takkatamma", locationLabel: "Lastbloom Lounge" },
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                costsDisposition: "partially-known", costs: standing,
                prerequisitesDisposition: "partially-known", prerequisites: tauGate });
    }
    const weapons = [
        ["items:/Lotus/Types/Recipes/Weapons/SentBryskoShotgunBlueprint", "Vondar"],
        ...["Barrel", "Receiver", "Stock"].map(part => [
            "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SentBryskoShotgun" + part + "Blueprint", "Vondar"]),
        ["items:/Lotus/Types/Recipes/Weapons/SentEntBryskoFistBlueprint", "Rain & Shine"],
        ...["Left", "Right"].map(side => [
            "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntBryskoFist" + side + "GauntletBlueprint", "Rain & Shine"]),
        ["items:/Lotus/Types/Recipes/Weapons/SentEntTonfaBlueprint", "Dabormu"],
        ...["Blade", "Handle"].map(part => [
            "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SentEntTonfa" + part + "Blueprint", "Dabormu"]),
    ];
    for (const [itemId, weapon] of weapons) {
        add(itemId!, "data:vendor/tau/vyathan", "vendor", official(45, `${weapon}: Vyathan offerings`),
            { context: { vendorId: "vyathan", locationLabel: "Manifold 90-BF" },
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                costsDisposition: "partially-known", costs: standing,
                prerequisitesDisposition: "partially-known", prerequisites: tauGate });
    }
    const arcaneRoot = "items:/Lotus/Upgrades/CosmeticEnhancers/";
    const fornaxArcanes = [
        "Utility/ConvertHealthIntoEnergy", "Offensive/RandomProcsOnCombo",
        "Offensive/ConsumeOGtoIncreaseDamage", "Offensive/ShotgunCrossBuff",
    ];
    const peritaArcanes = [
        "Offensive/HealthRegenOnAbilitySlash", "Offensive/OnColdVulnerabilityAndDamage",
        "Offensive/CompanionDamageOnAbilityBlast", "Offensive/DamageOGWhileInvisIncreaseCrit",
    ];
    for (const [paths, source, vendor, location, currency] of [
        [fornaxArcanes, "data:vendor/tau/vyathan", "vyathan", "Manifold 90-BF", "fornax-alliance"],
        [peritaArcanes, "data:vendor/tau/catulast/arcanes", "catulast", "World-Seeder Oasis", "cleaving-glaive"],
    ] as const) {
        for (const path of paths) add(arcaneRoot + path, source, "vendor", official(45, `${vendor}: Tau Arcane offerings`),
            { context: { vendorId: vendor, locationLabel: location },
                chance: { kind: "known", value: 1, semantics: "guaranteed" }, costsDisposition: "partially-known",
                costs: [{ currencyId: "currency:standing/" + currency, amount: null }],
                prerequisitesDisposition: "partially-known", prerequisites: tauGate });
    }
    add("items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrionBlueprint", "data:quest/jade-shadows-constellations", "quest",
        official(43, "Sirius & Orion quest acquisition"),
        { chance: { kind: "known", value: 1, semantics: "guaranteed" }, prerequisitesDisposition: "known" });
    const hunhowEvidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Hunhow",
        field: "Pontis Tower offerings and Talent costs", sourceUrl: "https://wiki.warframe.com/w/Hunhow", confidence: "verified" };
    const currencies = [
        "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor",
        "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor",
    ];
    for (const suffix of ["Blueprint", "ChassisBlueprint", "HelmetBlueprint", "SystemsBlueprint"]) {
        for (const currency of currencies) {
            if (!catalog[currency]) continue;
            add("items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion" + suffix,
                "data:vendor/uranus-proxima/hunhow", "vendor", hunhowEvidence,
                { rewardAlias: { value: "Sirius & Orion " + (suffix === "Blueprint" ? "" : suffix === "HelmetBlueprint" ? "Neuroptics " : suffix.replace("Blueprint", "") + " ") + "Blueprint", scope: "exact-source", sourceDataset: hunhowEvidence.dataset, rationale: "Documented Pontis Tower blueprint offering.", evidence: hunhowEvidence }, context: { vendorId: "hunhow", locationLabel: "Pontis Tower", variant: currency.endsWith("AshFavor") ? "Emerald Talent" : "Crimson Talent" },
                    chance: { kind: "known", value: 1, semantics: "guaranteed" }, costsDisposition: "known", costs: [{ currencyId: currency, amount: suffix === "Blueprint" ? 275 : 90 }], prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] });
        }
    }

    const scytheRoot = "items:/Lotus/Types/Recipes/Weapons/";
    const scytheParts = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/";
    const offerings: Array<{ id: string; currency: string; price: number }> = [
        { id: scytheRoot + "OrionScytheBlueprint", currency: currencies[1]!, price: 90 },
        { id: scytheParts + "OrionScytheHandleBlueprint", currency: currencies[1]!, price: 45 },
        { id: scytheParts + "OrionScytheBladeBlueprint", currency: currencies[1]!, price: 45 },
        { id: scytheRoot + "SiriusScytheBlueprint", currency: currencies[0]!, price: 90 },
        { id: scytheParts + "SiriusScytheHandleBlueprint", currency: currencies[0]!, price: 45 },
        { id: scytheParts + "SiriusScytheBladeBlueprint", currency: currencies[0]!, price: 45 },
        { id: scytheParts + "SiriusScytheBladeBlueprint", currency: currencies[1]!, price: 45 },
        { id: scytheParts + "OrionScytheBladeBlueprint", currency: currencies[0]!, price: 45 },
    ];
    const arcaneOfferings = [
        ["Utility/ConvergeRadialAttackOnAim", 315], ["Utility/AbilityEfficiencyOnAbilityObjectCreation", 210],
        ["Offensive/SecondaryColdOnPuncture", 210], ["Offensive/HeavyAttackDamageAndShieldOnShieldBreak", 210],
    ] as const;
    for (const [path, price] of arcaneOfferings) for (const currency of currencies) offerings.push({
        id: "mods:/Lotus/Upgrades/CosmeticEnhancers/" + path, currency, price,
    });
    const labels: Record<string, string> = {
        [scytheRoot + "OrionScytheBlueprint"]: "Wrath Blueprint",
        [scytheParts + "OrionScytheHandleBlueprint"]: "Wrath Handle Blueprint",
        [scytheParts + "OrionScytheBladeBlueprint"]: "Wrath Blade Blueprint",
        [scytheRoot + "SiriusScytheBlueprint"]: "Pride Blueprint",
        [scytheParts + "SiriusScytheHandleBlueprint"]: "Pride Handle Blueprint",
        [scytheParts + "SiriusScytheBladeBlueprint"]: "Pride Blade Blueprint",
        "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/ConvergeRadialAttackOnAim": "Primary Compression",
        "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/AbilityEfficiencyOnAbilityObjectCreation": "Arcane Sculptor",
        "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/SecondaryColdOnPuncture": "Secondary Cryogenic",
        "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/HeavyAttackDamageAndShieldOnShieldBreak": "Melee Assimilation",
    };
    for (const offering of offerings) {
        if (!catalog[offering.id]) continue;
        if (!catalog[offering.currency]) throw new Error("Missing Talent identity: " + offering.currency);
        add(offering.id, "data:vendor/uranus-proxima/hunhow", "vendor", hunhowEvidence, {
            rewardAlias: { value: labels[offering.id] ?? "Scythe Blueprint", scope: "exact-source", sourceDataset: hunhowEvidence.dataset, rationale: "Documented Pontis Tower offering.", evidence: hunhowEvidence },
            context: { vendorId: "hunhow", locationLabel: "Pontis Tower",
                variant: offering.currency === currencies[0] ? "Emerald Talent" : "Crimson Talent" },
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "known", costs: [{ currencyId: offering.currency, amount: offering.price }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }],
        });
    }
    return routes;
}
