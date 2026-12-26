import path from "node:path";
import { PR } from "../../src/domain/ids/prereqIds";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import { BANNED_EVIDENCE_URL_RE } from "./judgementPointsAcquisition";
import type { OfficialRow } from "./officialDropTables";
import { DEFAULT_CORPUS_OUT_DIR, loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { researchFingerprint } from "./researchFingerprint";

const scorch = "mods:/Lotus/Upgrades/Mods/Pistol/DualStat/FireEventPistolMod";
const seeker = "mods:/Lotus/Upgrades/Mods/Pistol/WeaponPunctureDepthMod";
const retribution = "mods:/Lotus/Upgrades/Mods/Warframe/AvatarRevengeDamageMelee";
const steadfast = "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast";

const specs = [
    { source: "data:node/sedna/tikoloshe", id: scorch, label: "Scorch", chance: 0.086, tier: 0 },
    { source: "data:node/mars/tyana-pass", id: steadfast, label: "Arcane Steadfast", chance: 0.0528, tier: 0 },
    ...[4, 6].flatMap((tier) =>
        [
            { id: seeker, label: "Seeker" },
            { id: retribution, label: "Retribution" },
        ].map((mod) => ({
            ...mod,
            source: "data:node/duviri/endless-tier-" + tier,
            chance: tier === 4 ? 0.0149 : 0.0103,
            tier,
        })),
    ),
];

const otak = "data:vendor/deimos/otak";
const tyanaNode = "data:node/mars/tyana-pass";
const fragmentInputs = [
    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", count: 60 },
    { itemId: "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal", count: 60 },
];
const fragmentNames = ["Belric Crystal Fragment", "Rania Crystal Fragment"] as const;
const remnantVariant = (quantity: number) =>
    `Collect 50 Citrine's Remnants to earn ${quantity} fragments. Awarded fragment type alternates between Belric and Rania.`;
const remnantCondition = (name: string) => `The next alternating fragment reward is ${name}.`;

interface VerifiedTyanaFragmentCorpusEvidence {
    deDropTableEvidence: SourceEvidence;
    circuitPatchEvidence: SourceEvidence;
    tyanaPatchEvidence: SourceEvidence;
    fragmentPatchEvidence: SourceEvidence;
    wfCrystalFragmentEvidence: SourceEvidence;
    fandomCrystalFragmentEvidence: SourceEvidence;
    wfOtakEvidence: SourceEvidence;
    wfSteadfastEvidence: SourceEvidence;
    fandomSteadfastEvidence: SourceEvidence;
}

const fragmentCorpusCache = new Map<string, VerifiedTyanaFragmentCorpusEvidence>();

function loadVerifiedTyanaFragmentCorpusEvidence(
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): VerifiedTyanaFragmentCorpusEvidence {
    const resolvedDir = path.resolve(corpusDir);
    const cached = fragmentCorpusCache.get(resolvedDir);
    if (cached) return cached;

    const corpus = loadOnlineAcquisitionCorpus(resolvedDir);
    const deManifest = corpus.getDeManifest();
    const update323 = corpus.getDePatchNotes().find((pn) => pn.slug === "32-3-0");
    const update330 = corpus.getDePatchNotes().find((pn) => pn.slug === "33-0-0");

    const wfCrystal = corpus.getPageObservation("warframe_wiki", "Crystal Fragment");
    const wfMirror = corpus.getPageObservation("warframe_wiki", "Mirror Defense");
    const wfOtak = corpus.getPageObservation("warframe_wiki", "Otak");
    const wfSteadfast = corpus.getPageObservation("warframe_wiki", "Arcane Steadfast");

    const fandomCrystal = corpus.getPageObservation("fandom_wiki", "Crystal Fragment");
    const fandomMirror = corpus.getPageObservation("fandom_wiki", "Mirror Defense");
    const fandomSteadfast = corpus.getPageObservation("fandom_wiki", "Arcane Steadfast");

    if (
        !deManifest?.dropTables.sha256 ||
        !deManifest.dropTables.publishedDateHeader ||
        !update323?.finalUrl ||
        !update323.sha256 ||
        !wfCrystal?.permanentUrl ||
        !wfMirror?.permanentUrl ||
        !wfOtak?.permanentUrl ||
        !wfSteadfast?.permanentUrl ||
        !fandomCrystal?.permanentUrl ||
        !fandomMirror?.permanentUrl ||
        !fandomSteadfast?.permanentUrl
    ) {
        throw new Error("Missing Crystal Fragment / Mirror Defense / Arcane Steadfast records in online acquisition corpus.");
    }

    for (const [providerLabel, crystalObs] of [
        ["Warframe Wiki", wfCrystal],
        ["Warframe Fandom Wiki", fandomCrystal],
    ] as const) {
        const acqSection = crystalObs.fullAcquisitionSections.find((s) => s.heading === "Acquisition");
        if (
            !acqSection ||
            !/\b5\b/.test(acqSection.plainText) ||
            !/\b7\b/.test(acqSection.plainText) ||
            !/\b10\b/.test(acqSection.plainText) ||
            !/\b15\b/.test(acqSection.plainText)
        ) {
            throw new Error(
                `${providerLabel} Crystal Fragment#Acquisition did not confirm 5/7 Remnants and 10/15 Rotation quantities.`,
            );
        }
    }

    const deRevision = `${deManifest.dropTables.publishedDateHeader} (sha256:${deManifest.dropTables.sha256})`;
    const u323Revision = `sha256:${update323.sha256}`;

    const verified: VerifiedTyanaFragmentCorpusEvidence = {
        deDropTableEvidence: {
            source: "official",
            dataset: "Identified mod reward tables",
            recordKey: deManifest.dropTables.sha256,
            field: "Named mission and Circuit tier reward slots",
            sourceUrl: "https://www.warframe.com/droptables",
            sourceRevision: deRevision,
            retrievedAt: deManifest.dropTables.retrievedAtUtc,
            locator: "Missions :: Mars/Tyana Pass (Defense), Sedna/Tikoloshe, and Duviri/Endless",
            authorityLabel: "DE drop table",
            confidence: "verified",
        },
        circuitPatchEvidence: {
            source: "official",
            dataset: "Warframe Update 33: Circuit",
            field: "Randomized weekly Normal Circuit tiers",
            sourceUrl: update330?.finalUrl ?? "https://www.warframe.com/en/patch-notes/pc/33-0-0",
            ...(update330?.sha256 ? { sourceRevision: `sha256:${update330.sha256}` } : {}),
            ...(update330?.retrievedAtUtc ? { retrievedAt: update330.retrievedAtUtc } : {}),
            locator: "Update 33.0: The Duviri Paradox :: Normal Circuit weekly reward tiers",
            authorityLabel: "Update notes",
            confidence: "verified",
        },
        tyanaPatchEvidence: {
            source: "official",
            dataset: "Warframe Update 32.3: Tyana Pass",
            field: "Mirror Defense and Heart of Deimos access",
            sourceUrl: update323.finalUrl,
            sourceRevision: u323Revision,
            retrievedAt: update323.retrievedAtUtc,
            locator: "Update 32.3: Citrine's Last Wish (pc/32-3-0) :: Tyana Pass Mirror Defense",
            authorityLabel: "Update notes",
            confidence: "verified",
        },
        fragmentPatchEvidence: {
            source: "official",
            dataset: "Warframe Update 32.3: Tyana Pass",
            field: "Guaranteed rotation and Citrine Remnant fragment rewards",
            sourceUrl: update323.finalUrl,
            sourceRevision: u323Revision,
            retrievedAt: update323.retrievedAtUtc,
            locator:
                "Update 32.3: Citrine's Last Wish (pc/32-3-0) :: Tyana Pass Mirror Defense rotation & Citrine's Remnants Crystal Fragment rewards",
            authorityLabel: "Update notes",
            confidence: "verified",
        },
        wfCrystalFragmentEvidence: {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Crystal Fragment / Mirror Defense",
            field: "5 Normal / 7 Steel Path from 50 Citrine's Remnants (alternating) and 10 Normal / 15 Steel Path per completed rotation",
            sourceUrl: wfCrystal.permanentUrl,
            sourceRevision: `oldid:${wfCrystal.revid} (Mirror_Defense oldid:${wfMirror.revid})`,
            retrievedAt: wfCrystal.retrievedAtUtc,
            locator: "Crystal Fragment#Acquisition & Mirror Defense#Tyana_Pass (Rewards)",
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        },
        fandomCrystalFragmentEvidence: {
            source: "fandom-wiki",
            dataset: "Warframe Fandom Wiki: Crystal Fragment / Mirror Defense",
            field: "10 Normal / 15 Steel Path guaranteed per completed rotation and 5 Normal / 7 Steel Path per 50 Citrine's Remnants (alternating)",
            sourceUrl: fandomCrystal.permanentUrl,
            sourceRevision: `oldid:${fandomCrystal.revid} (Mirror_Defense oldid:${fandomMirror.revid})`,
            retrievedAt: fandomCrystal.retrievedAtUtc,
            locator: "Crystal Fragment#Acquisition & Mirror Defense#Tyana_Pass (Rewards)",
            authorityLabel: "Fandom archive",
            confidence: "verified",
        },
        wfOtakEvidence: {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Otak",
            field: "Arcane Steadfast exchange for 60 of each crystal fragment",
            sourceUrl: wfOtak.permanentUrl,
            sourceRevision: `oldid:${wfOtak.revid}`,
            retrievedAt: wfOtak.retrievedAtUtc,
            locator: "Otak#Wares -> Module:Vendors/data :: Otak['Unearth Citrine']",
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        },
        wfSteadfastEvidence: {
            source: "warframe-wiki",
            dataset: "Warframe Wiki: Arcane Steadfast",
            field: "Otak exchange and fragment costs",
            sourceUrl: wfSteadfast.permanentUrl,
            sourceRevision: `oldid:${wfSteadfast.revid}`,
            retrievedAt: wfSteadfast.retrievedAtUtc,
            locator: "Arcane Steadfast#Acquisition",
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        },
        fandomSteadfastEvidence: {
            source: "fandom-wiki",
            dataset: "Warframe Fandom Wiki: Arcane Steadfast",
            field: "Otak exchange for 60 Belric and 60 Rania Crystal Fragments",
            sourceUrl: fandomSteadfast.permanentUrl,
            sourceRevision: `oldid:${fandomSteadfast.revid}`,
            retrievedAt: fandomSteadfast.retrievedAtUtc,
            locator: "Arcane Steadfast#Acquisition",
            authorityLabel: "Fandom archive",
            confidence: "verified",
        },
    };

    fragmentCorpusCache.set(resolvedDir, verified);
    return verified;
}

export function reconcileIdentifiedModRewards(
    routes: readonly AcquisitionRoute[],
    rows: readonly OfficialRow[],
    corpusDir = DEFAULT_CORPUS_OUT_DIR,
): AcquisitionRoute[] {
    const corpus = loadVerifiedTyanaFragmentCorpusEvidence(corpusDir);
    const replacements = new Map<string, AcquisitionRoute>();

    for (const spec of specs) {
        const published = rows.filter(
            (r) => r.section === "Missions" && r.sourceId === spec.source && r.label === spec.label,
        );
        const matches = routes.filter((r) => r.sourceId === spec.source && r.rewardItemId === spec.id);
        if (published.length !== 1 || matches.length !== 1 || Math.abs(published[0]!.chance - spec.chance) > 1e-9) {
            throw new Error("Identified mod reward changed: " + spec.source + "/" + spec.label);
        }
        const r = matches[0]!;
        const cleanedEvidence = r.evidence.filter(
            (ev) => !ev.sourceUrl || !BANNED_EVIDENCE_URL_RE.test(ev.sourceUrl),
        );
        const cleanedAlias =
            r.rewardAlias.evidence.sourceUrl && BANNED_EVIDENCE_URL_RE.test(r.rewardAlias.evidence.sourceUrl)
                ? {
                      ...r.rewardAlias,
                      sourceDataset: corpus.deDropTableEvidence.dataset,
                      evidence: corpus.deDropTableEvidence,
                  }
                : r.rewardAlias;
        const common: AcquisitionRoute = {
            ...r,
            rewardAlias: cleanedAlias,
            quantityMin: 1,
            quantityMax: 1,
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            evidence: [...cleanedEvidence, corpus.deDropTableEvidence],
        };
        if (spec.tier) {
            replacements.set(
                r.id,
                AcquisitionRouteSchema.parse({
                    ...common,
                    sourceKind: "circuit",
                    availability: "available",
                    context: {
                        tableId: "circuit/normal/tier-" + spec.tier,
                        difficulty: "Normal",
                        locationLabel: "The Circuit, Duviri",
                        availabilityWindow: "Weekly reward track",
                        stageLabel: "Tier " + spec.tier,
                        variant:
                            "Randomized when the weekly track is generated. Earn the reward by reaching its tier when it appears on the track.",
                    },
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "other", id: PR.ACTIVITY_CIRCUIT }],
                    evidence: [...common.evidence, corpus.circuitPatchEvidence],
                }),
            );
        } else if (spec.id === steadfast) {
            replacements.set(
                r.id,
                AcquisitionRouteSchema.parse({
                    ...common,
                    availability: "available",
                    context: {
                        nodeId: spec.source,
                        gameMode: "Mirror Defense",
                        isEvent: false,
                        rotation: "C",
                        locationLabel: "Tyana Pass, Mars",
                        variant: "Complete a Mirror Defense rotation.",
                    },
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
                    evidence: [
                        ...common.evidence,
                        corpus.tyanaPatchEvidence,
                        corpus.wfSteadfastEvidence,
                        corpus.fandomSteadfastEvidence,
                    ],
                }),
            );
        } else {
            replacements.set(
                r.id,
                AcquisitionRouteSchema.parse({
                    ...common,
                    availability: "unknown",
                    context: {
                        ...r.context,
                        variant: "The published table is labeled Event. Current access to this event version is unverified.",
                    },
                    prerequisitesDisposition: "unknown",
                }),
            );
        }
    }

    const template = routes.find((r) => r.sourceId === tyanaNode && r.rewardItemId === steadfast);
    if (!template || routes.some((r) => r.sourceId === otak && r.rewardItemId === steadfast)) {
        throw new Error("Arcane Steadfast exchange template changed.");
    }

    const exchange = AcquisitionRouteSchema.parse({
        id: "route:arcane-steadfast/otak",
        rewardItemId: steadfast,
        rewardAlias: {
            value: "Arcane Steadfast",
            scope: "exact-source",
            sourceDataset: corpus.wfSteadfastEvidence.dataset,
            rationale: "Otak exchanges the equippable Arcane for Belric and Rania fragments.",
            evidence: corpus.wfSteadfastEvidence,
        },
        sourceId: otak,
        sourceKind: "vendor",
        context: { vendorId: otak, locationLabel: "Otak, Necralisk, Deimos", variant: "Unearth Citrine" },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "known",
        inputs: fragmentInputs,
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "known",
        prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
        availability: "available",
        evidence: [
            corpus.tyanaPatchEvidence,
            corpus.wfOtakEvidence,
            corpus.wfSteadfastEvidence,
            corpus.fandomSteadfastEvidence,
        ],
    });

    if (routes.some((r) => fragmentInputs.some((f) => f.itemId === r.rewardItemId) && r.sourceId === tyanaNode)) {
        throw new Error("Tyana fragment routes already exist.");
    }

    const fragmentEvidenceList: SourceEvidence[] = [
        corpus.fragmentPatchEvidence,
        corpus.wfCrystalFragmentEvidence,
        corpus.fandomCrystalFragmentEvidence,
    ];

    const fragments: AcquisitionRoute[] = fragmentInputs.flatMap(({ itemId }, index) => {
        const name = fragmentNames[index]!;
        const alias = {
            value: name,
            scope: "exact-source" as const,
            sourceDataset: corpus.fragmentPatchEvidence.dataset,
            rationale:
                "Tyana Pass Mirror Defense awards both Crystal Fragment types on each completed rotation and alternates between Belric and Rania every 50 Citrine's Remnants collected.",
            evidence: corpus.fragmentPatchEvidence,
        };

        const rotationRoutes = (["Normal", "Steel Path"] as const).map((difficulty) => {
            const quantity = difficulty === "Normal" ? 10 : 15;
            const idSuffix = difficulty === "Normal" ? "rotation" : "rotation-steel-path";
            return AcquisitionRouteSchema.parse({
                id: `route:tyana-fragment/${index}/${idSuffix}`,
                rewardItemId: itemId,
                rewardAlias: alias,
                sourceId: tyanaNode,
                sourceKind: "mission",
                context: {
                    nodeId: tyanaNode,
                    gameMode: "Mirror Defense",
                    isEvent: false,
                    difficulty,
                    locationLabel: "Tyana Pass, Mars",
                    stageLabel: "Completed rotation",
                    variant: `Defend both Rania's and Belric's crystals once (1 full rotation) to receive ${quantity} of both Belric and Rania Crystal Fragments.`,
                },
                quantityMin: quantity,
                quantityMax: quantity,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [
                    { kind: "quest", id: PR.HEART_OF_DEIMOS },
                    ...(difficulty === "Steel Path"
                        ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }]
                        : []),
                ],
                availability: "available",
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                evidence: fragmentEvidenceList,
            });
        });

        const remnantRoutes = (["Normal", "Steel Path"] as const).map((difficulty) => {
            const quantity = difficulty === "Normal" ? 5 : 7;
            return AcquisitionRouteSchema.parse({
                id: `route:tyana-fragment/${index}/remnants-${difficulty.toLowerCase().replace(" ", "-")}`,
                rewardItemId: itemId,
                rewardAlias: alias,
                sourceId: tyanaNode,
                sourceKind: "mission",
                context: {
                    nodeId: tyanaNode,
                    gameMode: "Mirror Defense",
                    isEvent: false,
                    difficulty,
                    locationLabel: "Tyana Pass, Mars",
                    stageLabel: "Citrine's Remnants",
                    variant: remnantVariant(quantity),
                },
                quantityMin: quantity,
                quantityMax: quantity,
                chance: {
                    kind: "conditional",
                    value: 1,
                    semantics: "independent-roll",
                    condition: remnantCondition(name),
                    trigger: { kind: "unknown", reason: "The awarded type depends on the collection sequence." },
                },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [
                    { kind: "quest", id: PR.HEART_OF_DEIMOS },
                    ...(difficulty === "Steel Path"
                        ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }]
                        : []),
                ],
                availability: "available",
                tradeEligibility: "untradable",
                repeatability: "repeatable",
                evidence: fragmentEvidenceList,
            });
        });

        return [...rotationRoutes, ...remnantRoutes];
    });

    return routes.map((r) => replacements.get(r.id) ?? r).concat(exchange, fragments);
}

export function buildIdentifiedModReviews(routes: readonly AcquisitionRoute[]) {
    return routes
        .filter(
            (r) =>
                specs.some((s) => s.id === r.rewardItemId && s.source === r.sourceId) ||
                (r.sourceId === otak && r.rewardItemId === steadfast) ||
                r.id.startsWith("route:tyana-fragment/"),
        )
        .sort((a, b) => a.id.localeCompare(b.id, "en"))
        .map((r) => ({
            key: r.rewardItemId + "|" + r.sourceId + "|" + r.id + "|identified-mod-reward",
            itemId: r.rewardItemId,
            sourceId: r.sourceId,
            routeIds: [r.id],
            fingerprint: researchFingerprint([r]),
            scope: "identified-mod-reward",
            status: r.id.startsWith("route:tyana-fragment/") ? "verified" : "in progress",
            nextAction: r.id.startsWith("route:tyana-fragment/")
                ? "Recheck Tyana Pass rotation and Citrine's Remnants fragment quantities when Mirror Defense patch notes change."
                : "Verify other acquisition methods and event availability.",
        }));
}

export function auditIdentifiedModRewards(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const exchanges = routes.filter((r) => r.sourceId === otak && r.rewardItemId === steadfast);
    if (
        exchanges.length !== 1 ||
        JSON.stringify(exchanges[0]!.inputs) !== JSON.stringify(fragmentInputs) ||
        exchanges[0]!.sourceKind !== "vendor" ||
        exchanges[0]!.chance.kind !== "known" ||
        exchanges[0]!.chance.value !== 1
    ) {
        throw new Error("Invalid Arcane Steadfast exchange.");
    }

    for (const [index, fragment] of fragmentInputs.entries()) {
        const found = routes.filter((r) => r.rewardItemId === fragment.itemId && r.sourceId === tyanaNode);
        if (found.length !== 4) {
            throw new Error(`Invalid Tyana fragment route count for index ${index}: expected 4, got ${found.length}`);
        }
        for (const difficulty of ["Normal", "Steel Path"] as const) {
            const expectedRotationQty = difficulty === "Normal" ? 10 : 15;
            const expectedRemnantQty = difficulty === "Normal" ? 5 : 7;

            const rotationMatch = found.find(
                (r) => r.context.difficulty === difficulty && r.context.stageLabel === "Completed rotation",
            );
            const remnantMatch = found.find(
                (r) => r.context.difficulty === difficulty && r.context.stageLabel === "Citrine's Remnants",
            );

            if (
                !rotationMatch ||
                rotationMatch.quantityMin !== expectedRotationQty ||
                rotationMatch.quantityMax !== expectedRotationQty ||
                rotationMatch.chance.kind !== "known" ||
                rotationMatch.chance.semantics !== "guaranteed" ||
                rotationMatch.chance.value !== 1 ||
                (difficulty === "Steel Path" &&
                    !rotationMatch.prerequisites.some((p) => p.id === PR.ACTIVITY_STEEL_PATH))
            ) {
                throw new Error(`Invalid Tyana ${difficulty} rotation fragment route: ${index}`);
            }

            // The pinned reward is certain at its own alternating milestone, not at every collection for either item.
            const remnantChance = remnantMatch?.chance;
            const exactMilestone = remnantChance && remnantChance.kind !== "unknown" && remnantChance.value === 1
                && (remnantChance.kind === "known" ? remnantChance.semantics === "guaranteed"
                    : remnantChance.semantics === "independent-roll"
                        && remnantChance.condition === remnantCondition(fragmentNames[index]!) && remnantChance.trigger.kind === "unknown");
            if (
                !remnantMatch ||
                remnantMatch.quantityMin !== expectedRemnantQty ||
                remnantMatch.quantityMax !== expectedRemnantQty ||
                remnantMatch.context.variant !== remnantVariant(expectedRemnantQty) ||
                !exactMilestone ||
                (difficulty === "Steel Path" &&
                    !remnantMatch.prerequisites.some((p) => p.id === PR.ACTIVITY_STEEL_PATH))
            ) {
                throw new Error(`Invalid Tyana ${difficulty} Citrine's Remnants fragment route: ${index}`);
            }

            for (const route of [rotationMatch, remnantMatch]) {
                const authorities = new Set(route.evidence.map((e) => e.authorityLabel).filter(Boolean));
                for (const reqAuth of ["Update notes", "Warframe Wiki", "Fandom archive"]) {
                    if (!authorities.has(reqAuth)) {
                        throw new Error(`Tyana fragment route ${route.id} missing authority "${reqAuth}".`);
                    }
                }
            }
        }
    }

    for (const spec of specs) {
        const found = routes.filter((r) => r.sourceId === spec.source && r.rewardItemId === spec.id);
        const r = found[0];
        const published = rows.filter(
            (row) => row.section === "Missions" && row.sourceId === spec.source && row.label === spec.label,
        );
        if (
            found.length !== 1 ||
            published.length !== 1 ||
            !r ||
            r.quantityMin !== 1 ||
            r.quantityMax !== 1 ||
            r.chance.kind !== "known" ||
            Math.abs(r.chance.value - spec.chance) > 1e-9 ||
            Math.abs(published[0]!.chance - spec.chance) > 1e-9
        ) {
            throw new Error("Invalid identified mod route: " + spec.source + "/" + spec.label);
        }
    }
}
