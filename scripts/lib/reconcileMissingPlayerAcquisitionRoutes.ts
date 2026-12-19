import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const BARO = "data:baro/void-trader";
const ANNIVERSARY = "data:events/anniversary";
const CURRENCY_KULLERVO = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem";
const CURRENCY_MOONFLESH = "items:/Lotus/Types/Gameplay/Events/RoadToTauEvent/RoadToTauEventResource";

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
        if (route
            && !routes.some((candidate) => candidate.rewardItemId === rewardItemId && candidate.sourceId === sourceId)
            && !additions.some((candidate) => candidate.rewardItemId === rewardItemId && candidate.sourceId === sourceId)) {
            additions.push(route);
        }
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

    // 6. Pathos Clamp — guaranteed Orowyrm defeat reward (10 Normal / 15 Steel Path)
    const pathosClamp = byName("Pathos Clamp");
    if (pathosClamp) {
        add(pathosClamp, "data:openworld/duviri", "Pathos Clamp", "enemy", [
            wikiPage("Pathos_Clamp", "Orowyrm defeat reward (10 Normal / 15 Steel Path)"),
            wikiPage("Orowyrm", "Pathos Clamp chest reward on defeat"),
        ], {
            context: { locationLabel: "Duviri", stageLabel: "Defeat the Orowyrm (10 Normal / 15 Steel Path)" },
            quantityMin: 10,
            quantityMax: 15,
            chance: guaranteedChance(),
            prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }],
            prerequisitesDisposition: "known",
        });
    }

    // 7. Flawless Sentient Core — Eidolon capture drop (1 Teralyst / 2 Gantulyst / 4 Hydrolyst; not on kill)
    const flawlessCore = byName("Flawless Sentient Core");
    if (flawlessCore) {
        add(flawlessCore, "data:eidolon/tridolon", "Flawless Sentient Core", "enemy", [
            wikiPage("Flawless_Sentient_Core", "Eidolon capture drop quantity (1 Teralyst / 2 Gantulyst / 4 Hydrolyst)"),
        ], {
            context: { locationLabel: "Plains of Eidolon", stageLabel: "Capture an Eidolon (1 Teralyst / 2 Gantulyst / 4 Hydrolyst)" },
            quantityMin: 1,
            quantityMax: 4,
            chance: unknownChance("Guaranteed on Eidolon capture (1/2/4 by tier), not on kill; combined Tridolon source does not separate capture vs kill."),
        });
    }

    // 8. Live resources with variable or unpublished drop-table quantities/probabilities
    const variableResources: Array<[string, string, string, string, AcquisitionRoute["sourceKind"], string, string]> = [
        [
            "Vestigial Motes",
            "data:node/uranus/brutus",
            "Brutus, Uranus",
            "Ascension mission reward (varies by difficulty and Sister bonus)",
            "mission",
            "Vestigial_Motes",
            "Ascension reward quantity varies by Normal vs Steel Path and optional Sister of Parvos bonus; not published as a single drop-table row.",
        ],
        [
            "Beating Heartstrings",
            "data:node/hollvania/solstice-square",
            "Solstice Square, Höllvania",
            "Stage Defense rotation reward (varies by Normal vs Steel Path)",
            "mission",
            "Beating_Heartstrings",
            "Stage Defense rotation reward quantity varies by Normal vs Steel Path difficulty.",
        ],
        [
            "Cryptographic Alu",
            "data:events/razorback-armada",
            "Corpus Archwing missions",
            "Enemy drop during Razorback Armada",
            "event",
            "Cryptographic_ALU",
            "Corpus Archwing enemy drop chance during Razorback Armada is not published in the official drop tables.",
        ],
        [
            "Entropic Kuva",
            "data:openworld/zariman",
            "Zariman Ten Zero",
            "Entropic Eximus drop in Zariman missions",
            "enemy",
            "Entropic_Kuva",
            "Enemy drop probability and quantity are not published in the official drop tables.",
        ],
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

    // 9. Retired event-only currencies
    const retiredEventCurrencies: Array<[string, string, string]> = [
        ["Marks Of Valiance", "Operation: Blood of Perita (concluded)", "Marks_of_Valiance"],
        ["Volatile Motes", "Operation: Belly of the Beast (concluded)", "Volatile_Motes"],
        ["Dominus Aureus", "Operation: Eight Claw / Isleweaver (concluded)", "Dominus_Aureus"],
    ];
    for (const [name, stageLabel, slug] of retiredEventCurrencies) {
        const id = byName(name);
        if (!id) continue;
        add(id, "data:unobtainable/legacy", name, "other", [
            wikiPage(slug, stageLabel),
        ], {
            context: { stageLabel },
            availability: "retired",
            quantityMin: null,
            quantityMax: null,
            chance: unknownChance("Retired event-only currency; no current acquisition probability applies."),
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

    // 11. Kavat Genetic Code — Feral Kavat scan on Deimos (non-guaranteed scan chance; unpublished in official DE drop tables)
    add("items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature", "data:activity/deimos/conservation", "Kavat Genetic Code", "other", [
        wikiPage("Kavat_Genetic_Code", "Scanning Feral Kavats on Deimos (non-guaranteed scan drop)"),
    ], {
        context: { locationLabel: "Deimos", stageLabel: "Scan Feral Kavats" },
        quantityMin: 1,
        quantityMax: 1,
        chance: unknownChance("Feral Kavat scan drop chance is not guaranteed and is not published in the official DE drop tables."),
    });

    // 12. War Prime — Hunhow vendor blueprint purchase
    const warPrime = byName("War Prime");
    if (warPrime) {
        add(warPrime, "data:vendor/uranus-proxima/hunhow", "War Prime", "vendor", [
            wikiPage("War_Prime", "Hunhow vendor offering at Pontis Tower"),
        ], {
            context: { vendorId: "data:vendor/uranus-proxima/hunhow", locationLabel: "Hunhow, Pontis Tower", variant: "Hunhow's Trinket Blueprint" },
            quantityMin: 1,
            quantityMax: 1,
            chance: guaranteedChance(),
            costsDisposition: "known",
            costs: [
                { currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor", amount: 12 },
                { currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 12 },
            ],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "quest_jade_shadows_constellations" }],
        });
    }

    // 13. Vinquibus (Melee) — dual-mode bayonet paired with Vinquibus primary
    add("items:/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon", "data:activity/the-descendia/oblivion-on-infernium-21", "Vinquibus (Melee)", "mission", [
        wikiPage("Vinquibus", "Dual-mode bayonet melee component unlocked with Vinquibus"),
    ], {
        context: { locationLabel: "The Descendia", stageLabel: "Unlocked together with the Vinquibus primary weapon" },
        quantityMin: 1,
        quantityMax: 1,
        chance: unknownChance("Granted alongside the Vinquibus primary weapon; separate melee drop probability is not applicable."),
    });

    // 14. Laika — companion hound granted with Brysko
    add("items:/Lotus/Powersuits/Brysko/Hound/BryskoHoundSuit", "data:companions/precept-tau-pet", "Laika", "other", [
        wikiPage("Brysko", "Paired companion hound granted with Brysko"),
    ], {
        context: { stageLabel: "Granted with Brysko" },
        quantityMin: 1,
        quantityMax: 1,
        chance: guaranteedChance(),
    });

    // 15. Moonflesh & Haalvu (Epoch Operation: Taubound)
    add(CURRENCY_MOONFLESH, "data:events/taubound", "Moonflesh", "event", [
        wikiPage("Moonflesh", "Epoch Operation: Taubound mission currency drop"),
    ], {
        context: { locationLabel: "Eris (Epoch Operation: Taubound)", stageLabel: "Complete Infested nodes on Eris during Epoch Operation: Taubound" },
        quantityMin: null,
        quantityMax: null,
        chance: unknownChance("Event currency drop quantity and probability are not published in the official drop tables."),
        prerequisitesDisposition: "known",
        prerequisites: [{ kind: "quest", id: "quest_vors_prize" }],
    });
    add("items:/Lotus/Weapons/Sentients/SentOctaMiniGun/SentOctaMiniGun", "data:vendor/tau/praghasa", "Haalvu", "vendor", [
        wikiPage("Haalvu", "Praghasa vendor offering during Epoch Operation: Taubound (150 Moonflesh)"),
    ], {
        context: { vendorId: "data:vendor/tau/praghasa", locationLabel: "Praghasa, Epoch Operation: Taubound" },
        quantityMin: 1,
        quantityMax: 1,
        chance: guaranteedChance(),
        costsDisposition: "known",
        costs: [{ currencyId: CURRENCY_MOONFLESH, amount: 150 }],
        prerequisitesDisposition: "known",
        prerequisites: [{ kind: "quest", id: "quest_tau" }],
    });

    // 16. Kuva & Tenet weapon blueprint records (mirroring parent adversary / Ergo Glast sources with honest unknown probability)
    const ergoMeleeBps = new Set([
        "Tenet Agendus Blueprint",
        "Tenet Exec Blueprint",
        "Tenet Ferrox Blueprint",
        "Tenet Grigori Blueprint",
        "Tenet Livia Blueprint",
    ]);
    for (const [id, record] of Object.entries(catalog)) {
        if (!record || typeof record !== "object" || Array.isArray(record) || !("displayName" in record)) continue;
        const name = record.displayName;
        if (typeof name !== "string" || !/^(?:Kuva|Tenet) .+ Blueprint$/.test(name)) continue;
        if (name.startsWith("Kuva ")) {
            add(id, "data:lich/kuva", name, "other", [
                wikiPage("Kuva_Lich/Rewards", "Kuva weapon granted on vanquishing a Kuva Lich"),
            ], {
                context: { locationLabel: "Kuva Lich", stageLabel: "Vanquish a Kuva Lich carrying this weapon" },
                quantityMin: 1,
                quantityMax: 1,
                chance: unknownChance("Weapon offered by a Kuva Larvling is drawn from the active Kuva Lich weapon pool; exact per-run probability depends on player progenitor rejections."),
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: "activity_kuva_lich" }],
            });
        } else if (ergoMeleeBps.has(name)) {
            add(id, "data:vendor/relay/ergo-glast", name, "vendor", [
                wikiPage("Ergo_Glast", "Rotating Tenet weapon offering for Corrupted Holokeys"),
            ], {
                context: { vendorId: "data:vendor/relay/ergo-glast", availabilityWindow: "Rotating 4-day Ergo Glast stock" },
                quantityMin: 1,
                quantityMax: 1,
                chance: unknownChance("Ergo Glast rotates weapon elemental bonuses every 4 days; direct blueprint purchase cost/probability is not separately published."),
                costsDisposition: "unknown",
                costs: [],
                prerequisitesDisposition: "partially-known",
                prerequisites: [{ kind: "other", id: "hub_relay" }],
            });
        } else {
            add(id, "data:lich/tenet", name, "other", [
                wikiPage("Sisters_of_Parvos/Rewards", "Tenet weapon granted on vanquishing a Sister of Parvos"),
            ], {
                context: { locationLabel: "Sisters of Parvos", stageLabel: "Vanquish a Sister of Parvos carrying this weapon" },
                quantityMin: 1,
                quantityMax: 1,
                chance: unknownChance("Weapon offered by a Candidate is drawn from the active Sister of Parvos weapon pool; exact per-run probability depends on player rejections."),
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: "activity_sister_of_parvos" }],
            });
        }
    }

    return [...routes, ...additions].sort((a, b) => a.id.localeCompare(b.id));
}
