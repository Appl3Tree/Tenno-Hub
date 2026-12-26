import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { readKavatScanPayout, readLaikaGrant, readResourceAndOperationPayouts } from "../buildIndependentSourcesToItemsInventory";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const BARO = "data:baro/void-trader";
const ANNIVERSARY = "data:events/anniversary";
const CURRENCY_KULLERVO = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem";

function wikiPage(slug: string, field: string, label?: string): SourceEvidence {
    const cleanSlug = slug.replace(/^\/+|\/+$/g, "");
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${label ?? cleanSlug.replace(/_/g, " ")}`,
        sourceUrl: `https://wiki.warframe.com/w/${cleanSlug}`,
        field,
        confidence: "verified",
    };
}

function unknownChance(reason: string, reasonCode?: "not-published" | "unresolved"): AcquisitionRoute["chance"] {
    return reasonCode ? { kind: "unknown", reason, reasonCode } : { kind: "unknown", reason };
}

function guaranteedChance(): AcquisitionRoute["chance"] {
    return { kind: "known", value: 1, semantics: "guaranteed" };
}

function routeId(rewardItemId: string, sourceId: string): string {
    return createHash("sha256").update(`${rewardItemId}|${sourceId}`).digest("hex").slice(0, 24);
}

/**
 * Default every route to honest unknown quantity and unknown probability;
 * callers MUST explicitly justify any known quantity or guaranteed chance.
 */
function makeRoute(
    catalog: Readonly<Record<string, unknown>>,
    rewardItemId: string,
    sourceId: string,
    alias: string,
    sourceKind: AcquisitionRoute["sourceKind"],
    evidence: readonly SourceEvidence[],
    details: Partial<AcquisitionRoute> = {},
): AcquisitionRoute | null {
    if (!catalog[rewardItemId] || evidence.length === 0) return null;
    const primaryEvidence = evidence[0]!;
    return AcquisitionRouteSchema.parse({
        id: `route:missing-player/${routeId(rewardItemId, sourceId)}`,
        rewardItemId,
        rewardAlias: {
            value: alias,
            scope: "exact-source",
            sourceDataset: primaryEvidence.dataset,
            rationale: "The cited primary acquisition source identifies this exact catalog item.",
            evidence: primaryEvidence,
        },
        sourceId,
        sourceKind,
        context: details.context ?? {},
        quantityMin: null,
        quantityMax: null,
        chance: unknownChance("Source probability is not published as a single official drop-table row."),
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: [],
        availability: "available",
        evidence: [...evidence],
        ...details,
    });
}

function namedCatalogId(catalog: Readonly<Record<string, unknown>>, name: string): string | null {
    const matches = Object.entries(catalog).filter(([, record]) => {
        if (!record || typeof record !== "object" || Array.isArray(record) || !("displayName" in record)) return false;
        return record.displayName === name;
    });
    return matches.length === 1 ? matches[0]![0] : null;
}

/** Add only exact identities whose source, availability, and probability semantics are verified. */
export function reconcileMissingPlayerAcquisitionRoutes(
    routes: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, unknown>>,
): AcquisitionRoute[] {
    const additions: AcquisitionRoute[] = [];
    const add = (
        rewardItemId: string,
        sourceId: string,
        alias: string,
        sourceKind: AcquisitionRoute["sourceKind"],
        evidence: readonly SourceEvidence[],
        details: Partial<AcquisitionRoute> = {},
    ) => {
        const route = makeRoute(catalog, rewardItemId, sourceId, alias, sourceKind, evidence, details);
        if (!route) return;
        const samePayout = (candidate: AcquisitionRoute) => candidate.rewardItemId === rewardItemId && candidate.sourceId === sourceId
            && (!details.id || candidate.id === details.id || !candidate.id.startsWith("route:missing-player/")
                && candidate.context.stageLabel === route.context.stageLabel && candidate.context.variant === route.context.variant);
        if (!routes.some(samePayout) && !additions.some(samePayout)) additions.push(route);
    };
    const byName = (name: string) => namedCatalogId(catalog, name);

    // 1. Baro Ki'Teer rotating Void Trader weapons (unknown per-visit appearance chance, variable Ducat/Credit cost)
    const baroEvidence = wikiPage("Baro_Ki%27Teer", "Rotating biweekly Void Trader weapon offerings", "Baro Ki'Teer");
    const baroWeapons: Array<[string, string]> = [
        ["Glaxion Vandal", "Glaxion_Vandal"],
        ["Quanta Vandal", "Quanta_Vandal"],
        ["Supra Vandal", "Supra_Vandal"],
        ["Vulkar Wraith", "Vulkar_Wraith"],
        ["Gotva Prime", "Gotva_Prime"],
        ["Viper Wraith", "Viper_Wraith"],
        ["Zylok", "Zylok"],
        ["Prova Vandal", "Prova_Vandal"],
        ["Machete Wraith", "Machete_Wraith"],
        ["Halikar Wraith", "Halikar_Wraith"],
    ];
    for (const [name, slug] of baroWeapons) {
        const id = byName(name);
        if (!id) continue;
        add(id, BARO, name, "vendor", [
            wikiPage(slug, "Baro Ki'Teer Void Trader offering"),
            baroEvidence,
        ], {
            context: { vendorId: BARO, availabilityWindow: "Rotating biweekly Void Trader stock" },
            quantityMin: 1,
            quantityMax: 1,
            chance: unknownChance("Baro Ki'Teer carries rotating biweekly stock; per-visit appearance probability is unpublished."),
            costsDisposition: "unknown",
            costs: [],
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "other", id: "hub_relay" }],
        });
    }

    // 2. Opticor Vandal — guaranteed 100-point Thermia Fractures milestone
    const opticorVandal = byName("Opticor Vandal");
    if (opticorVandal) {
        add(opticorVandal, "data:events/thermia-fractures", "Opticor Vandal", "event", [
            wikiPage("Opticor_Vandal", "Thermia Fractures 100-point milestone reward"),
            wikiPage("Thermia_Fractures", "100-point milestone weapon reward"),
        ], {
            context: {
                locationLabel: "Orb Vallis",
                stageLabel: "Reach the 100-point Thermia Fractures milestone",
                availabilityWindow: "Recurring Thermia Fractures event",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: guaranteedChance(),
        });
    }

    // 3. Annual Warframe Anniversary Dex weapons — guaranteed alert completion reward while active
    const anniversaryEvidence = wikiPage("Anniversary", "Annual Warframe Anniversary alert weapon rewards");
    const dexWeapons: Array<[string, string]> = [
        ["Dex Sybaris", "Dex_Sybaris"],
        ["Dex Furis", "Dex_Furis"],
        ["Dex Dakra", "Dex_Dakra"],
        ["Dex Nikana", "Dex_Nikana"],
    ];
    for (const [name, slug] of dexWeapons) {
        const id = byName(name);
        if (!id) continue;
        add(id, ANNIVERSARY, name, "event", [
            wikiPage(slug, "Warframe Anniversary alert reward"),
            anniversaryEvidence,
        ], {
            context: { availabilityWindow: "Recurring annual Warframe Anniversary event" },
            quantityMin: 1,
            quantityMax: 1,
            chance: guaranteedChance(),
        });
    }

    // 4. Founders Exclusives (retired)
    const foundersEvidence = wikiPage("Founders", "Founders-exclusive unobtainable item");
    for (const [name, slug] of [["Lato Prime", "Lato_Prime"], ["Skana Prime", "Skana_Prime"]] as const) {
        const id = byName(name);
        if (!id) continue;
        add(id, "data:unobtainable/founders", name, "other", [
            wikiPage(slug, "Founders Program exclusive (retired)"),
            foundersEvidence,
        ], {
            availability: "retired",
            quantityMin: null,
            quantityMax: null,
            chance: unknownChance("Founders-exclusive item; retired and no longer obtainable."),
        });
    }

    // 5. Rauta weapon parts — Acrithis vendor purchase for 6 Kullervo's Bane each
    const rautaEvidence = wikiPage("Rauta", "Acrithis Kullervo's Bane component blueprint offering");
    const rautaParts: Array<[string, string]> = [
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/PaxDuviricusShotgunBarrel", "Rauta Barrel"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/PaxDuviricusShotgunReceiver", "Rauta Receiver"],
        ["items:/Lotus/Types/Recipes/Weapons/WeaponParts/PaxDuviricusShotgunStock", "Rauta Stock"],
    ];
    for (const [id, alias] of rautaParts) {
        add(id, "data:vendor/duviri/acrithis", alias, "vendor", [
            rautaEvidence,
            wikiPage("Acrithis", "Kullervo's Bane weapon component offerings"),
        ], {
            context: { vendorId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis, Dormizone or Duviri" },
            quantityMin: 1,
            quantityMax: 1,
            chance: guaranteedChance(),
            costsDisposition: "known",
            costs: [{ currencyId: CURRENCY_KULLERVO, amount: 6 }],
            prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }],
            prerequisitesDisposition: "known",
        });
    }

    // Hex Treasures do not publish per-pickup probability.
    const variableResources: Array<[string, string, string, string, AcquisitionRoute["sourceKind"], string, string]> = [
        [
            "35mm Film",
            "data:1999/resources",
            "Höllvania",
            "Höllvania Hex Treasure pickup",
            "other",
            "35mm_Film",
            "Hex Treasure spawn and pickup probability are not published in the official drop tables.",
        ],
        [
            "Argon Burger Meal",
            "data:1999/resources",
            "Höllvania",
            "Höllvania Hex Treasure pickup",
            "other",
            "Argon_Burger_Meal",
            "Hex Treasure spawn and pickup probability are not published in the official drop tables.",
        ],
    ];
    for (const [name, sourceId, locationLabel, stageLabel, sourceKind, slug, reason] of variableResources) {
        const id = byName(name);
        if (!id) continue;
        add(id, sourceId, name, sourceKind, [
            wikiPage(slug, stageLabel),
        ], {
            context: { locationLabel, stageLabel },
            quantityMin: null,
            quantityMax: null,
            chance: unknownChance(reason),
        });
    }

    const corpusDir = fileURLToPath(new URL("../../.cache/online-acquisition-corpus/", import.meta.url));
    const kavatPath = "/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature";
    const laikaId = "items:/Lotus/Powersuits/Brysko/Hound/BryskoHoundSuit";
    const corpus = existsSync(`${corpusDir}/corpus-manifest.v1.json`) ? loadOnlineAcquisitionCorpus(corpusDir) : null;
    const scopedPayouts = readResourceAndOperationPayouts(corpus);
    const replaced = new Set<string>();
    const scopedIds = new Set<string>();
    for (const payout of scopedPayouts) {
        const { path, sourceId, rawReward, sourceKind, sourceLocation, stage, difficulty, primarySources } = payout;
        const id = `items:${path}`;
        if (!catalog[id]) continue;
        const scopedId = `route:missing-player/${routeId(id, `${sourceId}|${stage}|${difficulty ?? ""}`)}`;
        replaced.add(id);
        scopedIds.add(scopedId);
        add(id, sourceId, rawReward, sourceKind, primarySources.map(proof => ({
            ...wikiPage(proof.locator.split("#", 1)[0]!, proof.excerpt!), sourceUrl: proof.url,
            sourceRevision: `revid:${proof.revision}`, recordKey: proof.sha256, locator: proof.locator, retrievedAt: proof.retrievedAtUtc,
        })), {
            id: scopedId,
            context: { stageLabel: stage, locationLabel: sourceLocation, difficulty, variant: difficulty, isEvent: sourceKind === "mission" ? false : payout.isEvent,
                ...(sourceKind === "mission" ? { nodeId: sourceId } : {}), ...(sourceKind === "vendor" ? { vendorId: sourceId } : {}) },
            availability: payout.availability === "retired" ? "retired"
                : payout.availability === "unknown" ? "unknown" : sourceId === "data:events/belly-of-the-beast" ? "temporarily-unavailable" : "available",
            quantityMin: payout.quantity ?? null, quantityMax: payout.quantityMax ?? payout.quantity ?? null,
            chance: payout.chance === null ? unknownChance("The source does not publish the pickup probability.", "not-published")
                : payout.chanceSemantics === "independent_roll" ? { kind: "known", value: payout.chance, semantics: "independent-roll" } : guaranteedChance(),
            costs: (payout.costs ?? []).map(cost => ({ currencyId: cost.currencyOrItemId!, amount: cost.amount })),
            costsDisposition: payout.costs?.length ? "known" : "none",
            prerequisites: (payout.prerequisiteIds ?? []).map(sourcePrerequisiteGate),
            prerequisitesDisposition: payout.prerequisiteIds?.length ? "known" : "none",
        });
    }

    // 10. Fornax Alliance Cards (Tau) — unpublished drop probabilities
    for (const name of [
        "Fornax Alliance Ace Card",
        "Fornax Alliance Jack Card",
        "Fornax Alliance Joker Card",
        "Fornax Alliance King Card",
        "Fornax Alliance Queen Card",
    ]) {
        const id = byName(name);
        if (!id) continue;
        const slug = name.replace(/ /g, "_");
        add(id, "data:activity/tau/fornax-resources", name, "mission", [
            wikiPage(slug, "Tau (Fornax) syndicate medallion acquisition"),
        ], {
            context: { locationLabel: "Tau (Fornax)", stageLabel: "Collect in Tau (Fornax) missions for Fornax Alliance Standing" },
            quantityMin: null,
            quantityMax: null,
            chance: unknownChance("Mission pickup probability and quantity are not published in the official drop tables."),
        });
    }

    const scan = catalog[`items:${kavatPath}`] ? readKavatScanPayout(corpus) : undefined;
    if (scan) {
        const [proof] = scan.primarySources;
        add(`items:${kavatPath}`, scan.sourceId, scan.rawReward, "other", [{
            ...wikiPage("Kavat_Genetic_Code", proof.excerpt!, "Kavat Genetic Code"), sourceUrl: proof.url,
            sourceRevision: `revid:${proof.revision}`, recordKey: proof.sha256, locator: proof.locator, retrievedAt: proof.retrievedAtUtc,
        }], { context: { locationLabel: scan.sourceLocation, stageLabel: scan.stage }, quantityMin: scan.quantity,
            quantityMax: scan.quantity, chance: { kind: "known", value: scan.chance, semantics: "independent-roll" } });
    }

    // Hunhow sells the Trinket Blueprint, not the War Prime granted upon crafting it.

    const laika = catalog[laikaId] ? readLaikaGrant(corpus) : undefined;
    if (laika) {
        const [proof] = laika.primarySources;
        add(laikaId, laika.sourceId, laika.rawReward, "other", [{
            ...wikiPage("Brysko/Abilities/Passive", proof.excerpt!, "Brysko's passive"), sourceUrl: proof.url,
            sourceRevision: `revid:${proof.revision}`, recordKey: proof.sha256, locator: proof.locator, retrievedAt: proof.retrievedAtUtc,
        }], { context: { stageLabel: laika.stage }, quantityMin: 1, quantityMax: 1, chance: guaranteedChance() });
    }

    // Kuva & Tenet internal ExportRecipes "*Blueprint" wrappers are deliberately
    // NOT emitted as literal blueprint reward routes: vanquishing a Kuva Lich or
    // Sister of Parvos delivers the built weapon to the Foundry, and Ergo Glast
    // sells the built weapon directly (see src/domain/catalog/adversaryBlueprintWrappers.ts).
    const retained = routes.filter(route => !route.id.startsWith("route:missing-player/") || !replaced.has(route.rewardItemId) || scopedIds.has(route.id));
    return [...retained, ...additions].sort((a, b) => a.id.localeCompare(b.id));
}
