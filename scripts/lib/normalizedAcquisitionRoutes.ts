import { resolveNamedModIdentity, resolveVerifiedStandardModIdentity, type NamedModIndex } from "./officialRewardIdentityOverrides";
import { createHash } from "node:crypto";
import vendorIdentityOverrides from "../data/farmingPlannerVendorIdentityOverrides.v1.json";
import { PREREQ_REGISTRY } from "../../src/catalog/prereqs/prereqRegistry";
import { SYNDICATE_DISPLAY_NAME } from "../../src/domain/ids/syndicateIds";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type FarmingSource,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";

export type CatalogAliasCandidate = {
    catalogId: string;
    lotusPath: string;
    alias: string;
    evidence: SourceEvidence;
};

export type AliasResolution =
    | { kind: "resolved"; candidate: CatalogAliasCandidate }
    | { kind: "missing" }
    | { kind: "ambiguous"; candidateCount: number; candidateIds: string[] };

/** Scope verified same-name blueprint corrections to syndicate listings. */
export function vendorListingAliasCandidates(
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>, name: string,
): CatalogAliasCandidate[] | undefined {
    const target = (vendorIdentityOverrides.byLabel as Record<string, string>)[name];
    if (!target) return undefined;
    const candidates = aliasIndex.get(normalizeAlias(name)) ?? [];
    const matches = candidates.filter((candidate) => candidate.catalogId === target);
    if (matches.length !== 1) throw new Error(`Stale syndicate identity override for ${name}.`);
    return matches;
}

export type RouteDatasetDiagnostic = {
    rows: number;
    resolved: number;
    missing: number;
    ambiguous: number;
    missingLabelCounts: Record<string, number>;
    ambiguousLabelCounts: Record<string, number>;
};

export type NormalizedRouteBuildResult = {
    acquisitionRoutes: AcquisitionRoute[];
    diagnosticsByDataset: Record<string, RouteDatasetDiagnostic>;
};

export type RouteReconciliationResult = {
    acquisitionRoutes: AcquisitionRoute[];
    duplicateRowsRemoved: number;
    probabilityConflicts: number;
    probabilityConflictsResolvedByPriority: number;
    costConflicts: number;
    costConflictsResolvedByPriority: number;
    prerequisiteConflicts: number;
    prerequisiteConflictsResolvedByPriority: number;
    availabilityConflicts: number;
    availabilityConflictsResolvedByPriority: number;
};

type RawRecord = Record<string, unknown>;

type RouteSeed = {
    rewardName: string;
    resolutionAlias?: string;
    rewardField: string;
    dataset: string;
    row: RawRecord;
    rowIndex: number;
    sourceId: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    context: AcquisitionRoute["context"];
    chance: AcquisitionRoute["chance"];
    chanceField?: string;
    triggerChance?: AcquisitionRoute["chance"];
    triggerChanceField?: string;
    input?: { itemId: string; count: number };
    inputDisposition?: AcquisitionRoute["inputDisposition"];
    costsDisposition?: AcquisitionRoute["costsDisposition"];
    costs?: AcquisitionRoute["costs"];
    source: FarmingSource;
    sourceUrl: string;
    aliasCandidates?: CatalogAliasCandidate[];
    prerequisites?: AcquisitionRoute["prerequisites"];
};

/** Use tracked progression milestones only when the listing names their exact rank. */
export function vendorListingPrerequisites(syndicate: string, place: string | null): AcquisitionRoute["prerequisites"] {
    const rankName = place?.split(",").at(-1)?.trim().toLowerCase();
    if (!rankName) return [];
    const matches = PREREQ_REGISTRY.filter((definition) => {
        const gate = definition.validatedBySyndicate;
        const title = definition.label.match(/: Rank \d+ \(([^)]+)\)$/i)?.[1]?.toLowerCase();
        return gate && SYNDICATE_DISPLAY_NAME[gate.syndicateId]?.toLowerCase() === syndicate.toLowerCase()
            && title === rankName;
    });
    return matches.length === 1 ? [{ kind: "syndicate-rank", id: matches[0]!.id }] : [];
}

const OFFICIAL_DROP_TABLE_URL = "https://www.warframe.com/droptables";
const WFCD_REPOSITORY_URL = "https://github.com/WFCD/warframe-drop-data";
const WARFRAME_WIKI_SYNDICATE_URL = "https://wiki.warframe.com/w/Syndicate";
const OVERFRAME_ITEMS_URL = "https://overframe.gg";
const SOURCE_PRIORITY: Record<FarmingSource, number> = {
    maintainer: 8,
    official: 7,
    alecaframe: 6,
    "warframe-wiki": 5,
    "fandom-wiki": 4,
    wfcd: 3,
    "public-export": 2,
    overframe: 1,
};

const REWARD_TABLE_MOD_DISAMBIGUATION_RE =
    /\/(?:missionRewards|keyRewards|cetusBountyRewards|solarisBountyRewards|deimosRewards|zarimanRewards|entratiLabRewards|hexRewards|transientRewards|sortieRewards)\.json$/;

const ARCHWING_MISSION_NODE_IDS: Readonly<Record<string, true>> = {
    "data:node/neptune/salacia": true,
    "data:node/uranus/caelus": true,
    "data:node/venus/montes": true,
    "data:node/earth/erpo": true,
    "data:node/mars/syrtis": true,
    "data:node/saturn/pandora": true,
    "data:node/phobos/kepler": true,
    "data:node/jupiter/galilea": true,
};

/**
 * Verified canonical gameplay Lotus paths for drop-table/syndicate labels that
 * either collide with tutorial/pack/node wrappers or use display aliases not
 * indexed under the exact reward label.
 */
const CANONICAL_DROP_TABLE_PATHS: Readonly<Record<string, string>> = {
    "polymer bundle": "/Lotus/Types/Items/MiscItems/PolymerBundle",
    "salvage": "/Lotus/Types/Items/MiscItems/Salvage",
    "isos": "/Lotus/Types/Items/RailjackMiscItems/IsosRailjackItem",
    "steel essence": "/Lotus/Types/Items/MiscItems/SteelEssence",
    "entrati lanthorn": "/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB",
    "fass residue": "/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA",
    "kavat genetic code": "/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignature",
    "kuva": "/Lotus/Types/Items/MiscItems/Kuva",
    "melee riven mod": "/Lotus/Upgrades/Mods/Randomized/PlayerMeleeWeaponRandomModRare",
    "pistol riven mod": "/Lotus/Upgrades/Mods/Randomized/LotusPistolRandomModRare",
    "rifle riven mod": "/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare",
    "shotgun riven mod": "/Lotus/Upgrades/Mods/Randomized/LotusShotgunRandomModRare",
    "kitgun riven mod": "/Lotus/Upgrades/Mods/Randomized/LotusModularPistolRandomModRare",
    "zaw riven mod": "/Lotus/Upgrades/Mods/Randomized/LotusModularMeleeRandomModRare",
    "archgun riven mod": "/Lotus/Upgrades/Mods/Randomized/LotusArchgunRandomModRare",
    "zid-an asheir": "/Lotus/Upgrades/CosmeticEnhancers/Antiques/StatusChanceOnUltimateHit",
    "zid-an haras": "/Lotus/Upgrades/CosmeticEnhancers/Antiques/AmmoEfficencyDuringUltimate",
    "zid-an osbok": "/Lotus/Upgrades/CosmeticEnhancers/Antiques/VoidSlingsOverguardStrip",
    "zid-an sek-eel": "/Lotus/Upgrades/CosmeticEnhancers/Antiques/UltimateInvisibilty",
    "zid-an uskos": "/Lotus/Upgrades/CosmeticEnhancers/Antiques/HeatStatusProcOnUltimateKill",
    "clashing forest": "/Lotus/Weapons/Tenno/Melee/MeleeTrees/StaffCmbOneMeleeTree",
    "blattodea skitter": "/Lotus/Types/Gameplay/TauHighMoon/Pickups/HMSyndicateMedallionC",
    "mantodea imperatrix": "/Lotus/Types/Gameplay/TauHighMoon/Pickups/HMSyndicateMedallionD",
    "coleoptera lashalus": "/Lotus/Types/Gameplay/TauHighMoon/Pickups/HMSyndicateMedallionA",
    "equinox day aspect blueprint": "/Lotus/Types/Recipes/WarframeRecipes/AnimusBlueprint",
    "equinox night aspect blueprint": "/Lotus/Types/Recipes/WarframeRecipes/AnimaBlueprint",
    "voidrig necramech blueprint": "/Lotus/Types/Recipes/DeimosRecipes/Mechs/NecromechBlueprint",
    "mote amp blueprint": "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
    "legendary core": "/Lotus/StoreItems/Upgrades/Mods/Fusers/LegendaryModFuser",
    "arcane steadfast": "/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast",
    "astralbond": "/Lotus/Types/Sentinels/SentinelPrecepts/VoidBond/VoidVinculum",
};

const CANONICAL_ALIAS_FALLBACKS: Readonly<Record<string, string>> = {
    "equinox day aspect blueprint": "Day Aspect Blueprint",
    "equinox night aspect blueprint": "Night Aspect Blueprint",
    "voidrig necramech blueprint": "Voidrig Blueprint",
    "astralbond": "Astral Bond",
};

function isRecord(value: unknown): value is RawRecord {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeString(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const normalized = value.replace(/\s+/g, " ").trim();
    return normalized.length > 0 ? normalized : null;
}

function normalizeAlias(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

function sourceToken(value: string): string {
    return value.normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, "")
        .replace(/\s+/g, "-")
        .replace(/^-+|-+$/g, "");
}

export function dataSourceId(parts: string[]): string {
    const tokens = parts.map((part) => sourceToken(String(part ?? ""))).filter(Boolean);
    return tokens.length > 0 ? `data:${tokens.join("/")}` : "data:unknown";
}

function routeSemanticBaseKey(route: AcquisitionRoute): string {
    return JSON.stringify({
        rewardItemId: route.rewardItemId,
        rewardAlias: normalizeAlias(route.rewardAlias.value),
        sourceId: route.sourceId,
        sourceKind: route.sourceKind,
        context: route.context,
        quantityMin: route.quantityMin,
        quantityMax: route.quantityMax,
        rewardDurationSeconds: route.rewardDurationSeconds,
        inputDisposition: route.inputDisposition,
        inputs: route.inputs,
    });
}

// A resolved alias is evidence for the reward identity, not a distinct roll.
// Preserve the legacy key for stable IDs when no aliases differ.
export function routeSemanticMatchKey(route: AcquisitionRoute): string {
    const key = JSON.parse(routeSemanticBaseKey(route)) as Record<string, unknown>;
    delete key.rewardAlias;
    key.context = Object.entries(route.context).sort(([a], [b]) => a.localeCompare(b));
    key.inputs = [...route.inputs].sort((a, b) => a.itemId.localeCompare(b.itemId) || a.count - b.count);
    return JSON.stringify(key);
}

function fieldSourcePriority(route: AcquisitionRoute, fields: readonly string[]): number {
    const fieldSources = route.evidence
        .filter((evidence) => evidence.field && fields.includes(evidence.field))
        .map((evidence) => evidence.source);
    const sources = fieldSources.length > 0
        ? fieldSources
        : [route.evidence[0]?.source ?? route.rewardAlias.evidence.source];
    return Math.max(...sources.map((source) => SOURCE_PRIORITY[source]));
}

function choosePreferredValue<T>(
    group: AcquisitionRoute[],
    fieldNames: readonly string[],
    isKnown: (route: AcquisitionRoute) => boolean,
    value: (route: AcquisitionRoute) => T,
): { value: T | undefined; unresolvedConflict: boolean; resolvedByPriority: boolean } {
    const knownRoutes = group.filter(isKnown);
    if (knownRoutes.length === 0) return { value: undefined, unresolvedConflict: false, resolvedByPriority: false };
    const distinctValues = new Map<string, T>();
    for (const route of knownRoutes) distinctValues.set(JSON.stringify(value(route)), value(route));
    if (distinctValues.size <= 1) {
        return { value: distinctValues.values().next().value as T, unresolvedConflict: false, resolvedByPriority: false };
    }

    const highestPriority = Math.max(...knownRoutes.map((route) => fieldSourcePriority(route, fieldNames)));
    const preferredRoutes = knownRoutes.filter((route) => fieldSourcePriority(route, fieldNames) === highestPriority);
    const preferredValues = new Map<string, T>();
    for (const route of preferredRoutes) preferredValues.set(JSON.stringify(value(route)), value(route));
    if (preferredValues.size === 1) {
        return { value: preferredValues.values().next().value as T, unresolvedConflict: false, resolvedByPriority: true };
    }
    return { value: undefined, unresolvedConflict: true, resolvedByPriority: false };
}

/**
 * Collapses only rows with the same exact reward, source, table context,
 * quantity, and inputs. It never combines reward probabilities. Conflicting
 * conflicting fields use the explicit source hierarchy; same-priority
 * disagreements become unknown while all record-level evidence is retained.
 */
export function reconcileSemanticRouteDuplicates(routes: AcquisitionRoute[]): RouteReconciliationResult {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        const key = routeSemanticMatchKey(route);
        const group = groups.get(key) ?? [];
        group.push(route);
        groups.set(key, group);
    }

    const result: AcquisitionRoute[] = [];
    let duplicateRowsRemoved = 0;
    let probabilityConflicts = 0;
    let probabilityConflictsResolvedByPriority = 0;
    let costConflicts = 0;
    let costConflictsResolvedByPriority = 0;
    let prerequisiteConflicts = 0;
    let prerequisiteConflictsResolvedByPriority = 0;
    let availabilityConflicts = 0;
    let availabilityConflictsResolvedByPriority = 0;
    for (const unsorted of groups.values()) {
        const group = [...unsorted].sort((a, b) => a.id.localeCompare(b.id));
        duplicateRowsRemoved += group.length - 1;
        const primary = group[0]!;
        const chanceChoice = choosePreferredValue(
            group,
            ["chance", "enemyItemDropChance", "enemyModDropChance"],
            (route) => route.chance.kind !== "unknown",
            (route) => route.chance,
        );
        let chance = chanceChoice.value ?? primary.chance;
        if (chanceChoice.unresolvedConflict) {
            probabilityConflicts += 1;
            chance = { kind: "unknown", reason: "Duplicate rows for the same scoped route disagree on probability; evidence is retained without choosing or summing values." };
        } else if (chanceChoice.resolvedByPriority) {
            probabilityConflictsResolvedByPriority += 1;
        }

        const costChoice = choosePreferredValue(
            group,
            ["standing", "cost"],
            (route) => route.costsDisposition === "known" || route.costsDisposition === "none",
            (route) => ({ disposition: route.costsDisposition, costs: route.costs }),
        );
        let costsDisposition = costChoice.value?.disposition
            ?? (group.some((route) => route.costsDisposition === "partially-known") ? "partially-known" : "unknown");
        const partialCosts = group.filter(route => route.costsDisposition === "partially-known" && route.costs.length);
        const partialValues = new Map(partialCosts.map(route => [JSON.stringify(route.costs), route.costs]));
        let costs: AcquisitionRoute["costs"] = costChoice.value?.costs
            ?? (partialValues.size === 1 ? [...partialValues.values()][0]! : []);
        if (!costChoice.value && partialValues.size > 1) {
            costConflicts += 1;
            costsDisposition = "unknown";
        }
        if (costChoice.unresolvedConflict) {
            costConflicts += 1;
            costsDisposition = "unknown";
            costs = [];
        } else if (costChoice.resolvedByPriority) {
            costConflictsResolvedByPriority += 1;
        }

        const prerequisiteChoice = choosePreferredValue(
            group,
            ["prerequisites"],
            (route) => route.prerequisitesDisposition === "known" || route.prerequisitesDisposition === "none",
            (route) => ({ disposition: route.prerequisitesDisposition, prerequisites: route.prerequisites }),
        );
        let prerequisitesDisposition = prerequisiteChoice.value?.disposition
            ?? (group.some((route) => route.prerequisitesDisposition === "partially-known") ? "partially-known" : "unknown");
        let prerequisites = prerequisiteChoice.value?.prerequisites ?? [];
        if (!prerequisiteChoice.value && !prerequisiteChoice.unresolvedConflict) {
            const partial = group.filter((route) => route.prerequisitesDisposition === "partially-known" && route.prerequisites.length);
            const best = Math.max(-1, ...partial.map((route) => fieldSourcePriority(route, ["prerequisites", "prerequisite rank (place)"])));
            const gates = partial.filter((route) => fieldSourcePriority(route, ["prerequisites", "prerequisite rank (place)"]) === best)
                .flatMap((route) => route.prerequisites);
            prerequisites = [...new Map(gates.map((gate) => [JSON.stringify(gate), gate])).values()]
                .sort((a, b) => a.id.localeCompare(b.id));
        }
        if (prerequisiteChoice.unresolvedConflict) {
            prerequisiteConflicts += 1;
            prerequisitesDisposition = "unknown";
            prerequisites = [];
        } else if (prerequisiteChoice.resolvedByPriority) {
            prerequisiteConflictsResolvedByPriority += 1;
        }

        const availabilityChoice = choosePreferredValue(
            group,
            ["availability"],
            (route) => route.availability !== "unknown",
            (route) => route.availability,
        );
        let availability = availabilityChoice.value ?? "unknown";
        if (availabilityChoice.unresolvedConflict) {
            availabilityConflicts += 1;
            availability = "unknown";
        } else if (availabilityChoice.resolvedByPriority) {
            availabilityConflictsResolvedByPriority += 1;
        }

        const evidence = new Map<string, SourceEvidence>();
        for (const route of group) {
            for (const row of route.evidence) evidence.set(JSON.stringify(row), row);
        }
        result.push({
            ...primary,
            id: `route:${createHash("sha256").update(routeSemanticBaseKey(primary)).digest("hex").slice(0, 24)}`,
            chance,
            costsDisposition,
            costs,
            prerequisitesDisposition,
            prerequisites,
            availability,
        evidence: [...evidence.values()].sort((a, b) =>
            a.dataset.localeCompare(b.dataset)
            || (a.recordKey ?? a.recordPath ?? "").localeCompare(b.recordKey ?? b.recordPath ?? "")
            || (a.field ?? "").localeCompare(b.field ?? "")),
    });
}

    result.sort((a, b) => a.id.localeCompare(b.id));
    return {
        acquisitionRoutes: result,
        duplicateRowsRemoved,
        probabilityConflicts,
        probabilityConflictsResolvedByPriority,
        costConflicts,
        costConflictsResolvedByPriority,
        prerequisiteConflicts,
        prerequisiteConflictsResolvedByPriority,
        availabilityConflicts,
        availabilityConflictsResolvedByPriority,
    };
}

/** Collapse identical vendor/market/clan/quest offers without merging distinct site-scoped payouts. */
export function collapseDuplicateStructuralOffers(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    const dedupedByStructuralSlot = new Map<string, AcquisitionRoute>();
    const out: AcquisitionRoute[] = [];
    for (const route of routes) {
        if (route.sourceKind === "vendor" || route.sourceKind === "market" || route.sourceKind === "clan" || route.sourceKind === "quest") {
            const slotSig = JSON.stringify([
                route.rewardItemId,
                route.sourceId,
                route.sourceKind,
                route.context.rotation ?? null,
                route.context.bountyStage ?? null,
                route.context.bountyTier ?? null,
                route.context.stageLabel ?? null,
                route.context.tableId ?? null,
                route.context.availabilityWindow ?? null,
                route.context.refinement ?? null,
                route.quantityMin,
                route.quantityMax,
                route.chance,
                route.inputs,
                route.costs,
                route.prerequisites,
                route.availability,
                route.repeatability ?? null,
            ]);
            const existing = dedupedByStructuralSlot.get(slotSig);
            if (existing) {
                const seenEv = new Set(existing.evidence.map((e) => `${e.source}|${e.dataset}|${e.sourceUrl ?? ""}|${e.field ?? ""}`));
                const mergedEvidence = [...existing.evidence];
                for (const ev of route.evidence) {
                    const key = `${ev.source}|${ev.dataset}|${ev.sourceUrl ?? ""}|${ev.field ?? ""}`;
                    if (!seenEv.has(key)) {
                        seenEv.add(key);
                        mergedEvidence.push(ev);
                    }
                }
                existing.evidence = mergedEvidence;
                continue;
            }
            const copy = { ...route };
            dedupedByStructuralSlot.set(slotSig, copy);
            out.push(copy);
            continue;
        }
        out.push(route);
    }
    return out;
}

/**
 * DE's ExportRecipes.json erroneously sets SagekPrimeStockBlueprint.resultType
 * to SagekPrimeBarrel, causing public-export-result name derivation to label
 * SagekPrimeStockBlueprint as "Sagek Prime Barrel Blueprint". Exclude only that
 * false derived alias so the printed label resolves uniquely to
 * SagekPrimeBarrelBlueprint without touching Stock's legitimate routes or
 * general same-name component/mod families.
 */
export function isFalseDerivedCatalogAlias(catalogId: string, alias: string): boolean {
    return catalogId === "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint"
        && normalizeAlias(alias) === "sagek prime barrel blueprint";
}

export function buildExactCatalogAliasIndex(
    candidates: CatalogAliasCandidate[],
): Map<string, CatalogAliasCandidate[]> {
    const byAlias = new Map<string, Map<string, CatalogAliasCandidate>>();
    for (const candidate of candidates) {
        if (!candidate.alias.trim() || !candidate.catalogId || !candidate.lotusPath) continue;
        if (isFalseDerivedCatalogAlias(candidate.catalogId, candidate.alias)) continue;
        const aliasKey = normalizeAlias(candidate.alias);
        const byCatalogId = byAlias.get(aliasKey) ?? new Map<string, CatalogAliasCandidate>();
        const previous = byCatalogId.get(candidate.catalogId);
        if (!previous
            || SOURCE_PRIORITY[candidate.evidence.source] > SOURCE_PRIORITY[previous.evidence.source]
            || (SOURCE_PRIORITY[candidate.evidence.source] === SOURCE_PRIORITY[previous.evidence.source]
                && candidate.evidence.confidence === "verified"
                && previous.evidence.confidence !== "verified")) {
            byCatalogId.set(candidate.catalogId, candidate);
        }
        byAlias.set(aliasKey, byCatalogId);
    }

    return new Map([...byAlias.entries()].map(([alias, rows]) => [
        alias,
        [...rows.values()].sort((a, b) => a.catalogId.localeCompare(b.catalogId)),
    ]));
}

export function resolveExactCatalogAlias(
    index: ReadonlyMap<string, CatalogAliasCandidate[]>,
    alias: string,
    acceptCandidate?: (candidate: CatalogAliasCandidate) => boolean,
): AliasResolution {
    const allRows = index.get(normalizeAlias(alias)) ?? [];
    const rows = acceptCandidate ? allRows.filter(acceptCandidate) : allRows;
    if (rows.length === 0) return { kind: "missing" };
    if (rows.length !== 1) return { kind: "ambiguous", candidateCount: rows.length, candidateIds: rows.map((row) => row.catalogId) };
    return { kind: "resolved", candidate: rows[0]! };
}

function unwrapTable(value: unknown, key: string): unknown {
    if (isRecord(value) && key in value) return value[key];
    return value;
}

function readArray(value: unknown, key: string): RawRecord[] {
    const root = unwrapTable(value, key);
    return Array.isArray(root) ? root.filter(isRecord) : [];
}

function readChancePercent(value: unknown, semantics: "independent-roll" | "table-slot" = "table-slot"): AcquisitionRoute["chance"] {
    const percent = typeof value === "number"
        ? value
        : typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim())
            ? Number(value)
            : Number.NaN;
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        return { kind: "unknown", reason: "The source row has no valid percentage chance." };
    }
    return { kind: "known", value: percent / 100, semantics };
}

function readConditionalChance(
    itemChance: unknown,
    triggerChance: unknown,
    condition: string,
): AcquisitionRoute["chance"] {
    const itemPercent = typeof itemChance === "number"
        ? itemChance
        : typeof itemChance === "string" && /^\d+(?:\.\d+)?$/.test(itemChance.trim())
            ? Number(itemChance)
            : Number.NaN;
    if (!Number.isFinite(itemPercent) || itemPercent < 0 || itemPercent > 100) {
        return { kind: "unknown", reason: "The source row has no valid conditional reward chance." };
    }
    const trigger = readChancePercent(triggerChance, "independent-roll");
    return {
        kind: "conditional",
        value: itemPercent / 100,
        semantics: "table-slot",
        condition,
        trigger: trigger.kind === "known" ? trigger : {
            kind: "unknown",
            reason: "The source row has no valid outer drop-trigger percentage.",
        },
    };
}

function cleanRewardAnnotations(value: string): string {
    return value
        .replace(/\s*\(\s*[xX]\s*\d+\s*\)\s*/g, " ")
        .replace(/\*+$/, "")
        .replace(/\s+/g, " ")
        .trim();
}

function parseRewardName(value: string): { name: string; quantity: number | null } {
    const normalized = value.replace(/\s+/g, " ").trim();
    const cacheMatch = normalized.match(/^(.+?)\s+Cache\s*\(\s*([\d,]+)\s*[xX]\s*\)$/i);
    if (cacheMatch) {
        const quantity = Number(cacheMatch[2]!.replace(/,/g, ""));
        const name = cleanRewardAnnotations(cacheMatch[1]!);
        if (Number.isSafeInteger(quantity) && quantity >= 1 && name) return { name, quantity };
    }
    const match = normalized.match(/^([\d,]+)\s*[xX]\s*(.+)$/);
    if (!match) return { name: cleanRewardAnnotations(normalized), quantity: null };
    const quantity = Number(match[1]!.replace(/,/g, ""));
    const name = cleanRewardAnnotations(match[2]!);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || !name) return { name: cleanRewardAnnotations(normalized), quantity: null };
    return { name, quantity };
}

type RelicLabel = { tier: string; name: string; refinement: "intact" | "exceptional" | "flawless" | "radiant" };

function parseRelicLabel(value: string): RelicLabel | null {
    const match = value.replace(/\s+/g, " ").trim().match(
        /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+(Intact|Exceptional|Flawless|Radiant)|\s*\((Intact|Exceptional|Flawless|Radiant)\))?$/i,
    );
    if (!match) return null;
    const refinement = (match[3] ?? match[4] ?? "Intact").toLowerCase() as RelicLabel["refinement"];
    return { tier: match[1]!, name: match[2]!, refinement };
}

function dedupeSameLotusPath(candidates: CatalogAliasCandidate[]): CatalogAliasCandidate[] {
    const byPath = new Map<string, CatalogAliasCandidate>();
    for (const candidate of candidates) {
        const previous = byPath.get(candidate.lotusPath);
        const candRank = candidate.catalogId.startsWith("mods:") ? 3 : candidate.catalogId.startsWith("items:") ? 2 : 1;
        const prevRank = previous
            ? (previous.catalogId.startsWith("mods:") ? 3 : previous.catalogId.startsWith("items:") ? 2 : 1)
            : 0;
        if (candRank > prevRank) {
            byPath.set(candidate.lotusPath, candidate);
        }
    }
    return [...byPath.values()];
}

function findSourceCandidate(
    index: ReadonlyMap<string, CatalogAliasCandidate[]>,
    rawName: string,
    explicitCandidates?: CatalogAliasCandidate[],
): AliasResolution {
    const allowed = explicitCandidates ? new Set(explicitCandidates.map((candidate) => candidate.catalogId)) : null;
    const candidates = (index.get(normalizeAlias(rawName)) ?? []).filter((candidate) => !allowed || allowed.has(candidate.catalogId));
    // Store wrappers describe purchase entries, not the dropped object. If the
    // same alias has a gameplay identity, prefer that identity. Multiple catalog
    // namespaces (mods/items/rivens) can project the exact same Lotus path;
    // prefer mods > items > rivens for that exact path. Distinct gameplay paths stay ambiguous.
    const gameplay = candidates.filter((candidate) => !candidate.lotusPath.startsWith("/Lotus/StoreItems/"));
    const scoped = gameplay.length ? gameplay : candidates;
    const filtered = dedupeSameLotusPath(scoped);
    if (filtered.length === 1) return { kind: "resolved", candidate: filtered[0]! };
    if (filtered.length > 1) return { kind: "ambiguous", candidateCount: filtered.length, candidateIds: filtered.map((c) => c.catalogId) };
    return { kind: "missing" };
}

function resolveCanonicalDropTableCandidate(
    index: ReadonlyMap<string, CatalogAliasCandidate[]>,
    rawName: string,
    explicitCandidates?: CatalogAliasCandidate[],
): AliasResolution | null {
    const key = normalizeAlias(rawName);
    const targetPath = CANONICAL_DROP_TABLE_PATHS[key];
    if (!targetPath) return null;
    const allowed = explicitCandidates ? new Set(explicitCandidates.map((candidate) => candidate.catalogId)) : null;
    const lookupKeys = [rawName, targetPath, ...(CANONICAL_ALIAS_FALLBACKS[key] ? [CANONICAL_ALIAS_FALLBACKS[key]!] : [])];
    let matches: CatalogAliasCandidate[] = [];
    for (const lookupKey of lookupKeys) {
        matches = dedupeSameLotusPath(
            (index.get(normalizeAlias(lookupKey)) ?? [])
                .filter((candidate) => candidate.lotusPath === targetPath && (!allowed || allowed.has(candidate.catalogId))),
        );
        if (matches.length > 0) break;
    }
    return matches.length === 1 ? { kind: "resolved", candidate: matches[0]! } : null;
}

function resolveRewardTableModCandidate(
    index: ReadonlyMap<string, CatalogAliasCandidate[]>,
    name: string,
    seed: RouteSeed,
    namedMods: NamedModIndex,
): AliasResolution | null {
    const allowed = seed.aliasCandidates ? new Set(seed.aliasCandidates.map((entry) => entry.catalogId)) : null;
    const allCandidates = (index.get(normalizeAlias(name)) ?? [])
        .filter((entry) => !entry.lotusPath.startsWith("/Lotus/StoreItems/") && (!allowed || allowed.has(entry.catalogId)));
    const modCandidates = dedupeSameLotusPath(allCandidates.filter((entry) => entry.catalogId.startsWith("mods:")));
    if (modCandidates.length === 0) return null;

    // Only disambiguate when any non-mod collisions are non-reward catalog records
    // (enemy avatars, daily challenges, quest keys) rather than another droppable item.
    const modPaths = new Set(modCandidates.map((entry) => entry.lotusPath));
    const nonModOther = allCandidates.filter((entry) =>
        !entry.catalogId.startsWith("mods:")
        && !modPaths.has(entry.lotusPath)
        && !/^\/Lotus\/Types\/(?:Enemies|Challenges|Keys)\//.test(entry.lotusPath));
    if (nonModOther.length > 0) return null;

    const isConclave = seed.context.gameMode?.toLowerCase() === "conclave";
    const isArchwing = ARCHWING_MISSION_NODE_IDS[seed.sourceId] === true
        || seed.context.gameMode?.toLowerCase() === "pursuit";
    const isPrimedLabel = /^primed\s+/i.test(name);

    let scoped = modCandidates.filter((entry) =>
        isPrimedLabel || !/\/(?:Beginner|Intermediate|Expert)\//.test(entry.lotusPath));
    if (scoped.length === 0) scoped = modCandidates;

    if (isConclave) {
        const pvp = scoped.filter((entry) => entry.lotusPath.startsWith("/Lotus/Upgrades/Mods/PvPMods/"));
        if (pvp.length > 0) scoped = pvp;
    } else {
        const nonPvp = scoped.filter((entry) => !entry.lotusPath.startsWith("/Lotus/Upgrades/Mods/PvPMods/"));
        if (nonPvp.length > 0) scoped = nonPvp;
    }

    if (isArchwing) {
        const archwing = scoped.filter((entry) => /\/Archwing\//i.test(entry.lotusPath));
        if (archwing.length > 0) scoped = archwing;
    } else {
        const nonArchwing = scoped.filter((entry) => !/\/Archwing\//i.test(entry.lotusPath));
        if (nonArchwing.length > 0) scoped = nonArchwing;
    }

    const nonFocusOrNemesis = scoped.filter((entry) =>
        !entry.lotusPath.startsWith("/Lotus/Upgrades/Focus/")
        && !entry.lotusPath.startsWith("/Lotus/Upgrades/Mods/Nemesis/"));
    if (nonFocusOrNemesis.length > 0) scoped = nonFocusOrNemesis;

    const scopedIds = scoped.map((entry) => entry.catalogId);
    const verified = resolveNamedModIdentity(name, scopedIds, namedMods)
        ?? resolveVerifiedStandardModIdentity(name, scopedIds);
    if (verified) {
        const candidate = scoped.find((entry) => entry.catalogId === verified.id);
        if (candidate) return { kind: "resolved", candidate: { ...candidate, evidence: verified.evidence } };
    }

    if (scoped.length === 1) {
        return { kind: "resolved", candidate: scoped[0]! };
    }
    return null;
}

function resolveTrophyBlueprintCandidates(
    index: ReadonlyMap<string, CatalogAliasCandidate[]>,
    baseName: string,
    syndicate: string,
    vendorAnnotation?: string,
): CatalogAliasCandidate[] | undefined {
    if (!/\bTrophy Blueprint$/i.test(baseName)) return undefined;
    const candidates = (index.get(normalizeAlias(baseName)) ?? [])
        .filter((candidate) => candidate.lotusPath.includes("/TrophyBlueprints/"));
    if (candidates.length === 1) return candidates;
    if (candidates.length > 1 && normalizeAlias(baseName) === "boot trophy blueprint") {
        const isSolaris = syndicate.toLowerCase() === "solaris united" && !vendorAnnotation;
        const region = isSolaris ? "/Solaris/TrophyBlueprints/" : "/Eidolon/TrophyBlueprints/";
        const matched = candidates.filter((candidate) => candidate.lotusPath.includes(region));
        if (matched.length === 1) return matched;
    }
    return undefined;
}

function exactNamespaceCandidates(
    index: ReadonlyMap<string, CatalogAliasCandidate[]>,
    alias: string,
    namespace: "items" | "mods",
): CatalogAliasCandidate[] {
    return (index.get(normalizeAlias(alias)) ?? []).filter((candidate) => candidate.catalogId.startsWith(`${namespace}:`));
}

function evidenceFor(
    source: FarmingSource,
    dataset: string,
    row: RawRecord,
    rowIndex: number,
    field: string,
    confidence: SourceEvidence["confidence"],
    sourceUrl: string,
): SourceEvidence {
    const recordKey = safeString(row._id) ?? `row-${rowIndex}`;
    return { source, dataset, recordKey, field, sourceUrl, confidence };
}

function stableRouteId(seed: RouteSeed, rewardItemId: string, quantity: number | null): string {
    const routeKey = JSON.stringify({
        dataset: seed.dataset,
        recordKey: safeString(seed.row._id) ?? `row-${seed.rowIndex}`,
        rowIndex: seed.rowIndex,
        rewardItemId,
        sourceId: seed.sourceId,
        sourceKind: seed.sourceKind,
        context: seed.context,
        chance: seed.chance,
        quantity,
        costsDisposition: seed.costsDisposition ?? "none",
        costs: seed.costs ?? [],
    });
    return `route:${createHash("sha256").update(routeKey).digest("hex").slice(0, 24)}`;
}

export function modDropIdentityKey(sourceId: string, name: string): string {
    return JSON.stringify([sourceId, name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()]);
}

function addSeed(
    seed: RouteSeed,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    const stats = diagnostics[seed.dataset] ??= {
        rows: 0,
        resolved: 0,
        missing: 0,
        ambiguous: 0,
        missingLabelCounts: {},
        ambiguousLabelCounts: {},
    };
    stats.rows++;

    const resolutionName = seed.resolutionAlias ?? seed.rewardName;
    const parsed = parseRewardName(resolutionName);
    let resolution = findSourceCandidate(aliasIndex, parsed.name, seed.aliasCandidates);
    if (resolution.kind !== "resolved") {
        const canonical = resolveCanonicalDropTableCandidate(aliasIndex, parsed.name, seed.aliasCandidates);
        if (canonical) resolution = canonical;
    }
    // Resolve stripped names only when the official enemy table confirms the source.
    if (resolution.kind === "ambiguous" && seed.sourceKind === "enemy"
        && /\/(?:modLocations|enemyModTables)\.json$/.test(seed.dataset)
        && confirmedModDrops.has(modDropIdentityKey(seed.sourceId, parsed.name))) {
        const allowed = seed.aliasCandidates ? new Set(seed.aliasCandidates.map((entry) => entry.catalogId)) : null;
        const candidates = (aliasIndex.get(normalizeAlias(parsed.name)) ?? [])
            .filter((entry) => entry.catalogId.startsWith("mods:") && (!allowed || allowed.has(entry.catalogId)));
        const ids = candidates.map((entry) => entry.catalogId);
        const verified = resolveNamedModIdentity(parsed.name, ids, namedMods) ?? resolveVerifiedStandardModIdentity(parsed.name, ids);
        const candidate = candidates.find((entry) => entry.catalogId === verified?.id);
        if (verified && candidate) resolution = { kind: "resolved", candidate: { ...candidate, evidence: verified.evidence } };
    } else if (resolution.kind === "ambiguous" && REWARD_TABLE_MOD_DISAMBIGUATION_RE.test(seed.dataset)) {
        const resolvedMod = resolveRewardTableModCandidate(aliasIndex, parsed.name, seed, namedMods);
        if (resolvedMod) resolution = resolvedMod;
    }
    let quantityAlias = parsed.quantity !== null;
    if (resolution.kind === "missing" && parsed.quantity === null) {
        const quantityPrefix = resolutionName.replace(/\s+/g, " ").trim().match(/^([\d,]+)\s+(.+)$/);
        if (quantityPrefix) {
            const quantity = Number(quantityPrefix[1]!.replace(/,/g, ""));
            const quantityName = quantityPrefix[2]!.trim();
            const quantityResolution = findSourceCandidate(aliasIndex, quantityName, seed.aliasCandidates);
            if (Number.isSafeInteger(quantity) && quantity > 0 && quantityResolution.kind === "resolved") {
                parsed.name = quantityName;
                parsed.quantity = quantity;
                quantityAlias = true;
                resolution = quantityResolution;
            }
        }
    }
    let relicLabel: RelicLabel | null = null;
    if (resolution.kind !== "resolved") {
        relicLabel = parseRelicLabel(parsed.name);
        if (relicLabel) {
            resolution = resolveExactCatalogAlias(
                aliasIndex,
                `${relicLabel.tier} ${relicLabel.name} ${relicLabel.refinement}`,
            );
        }
    }
    if (resolution.kind !== "resolved") {
        const labelCounts = resolution.kind === "ambiguous" ? stats.ambiguousLabelCounts : stats.missingLabelCounts;
        if (resolution.kind === "ambiguous") stats.ambiguous++;
        else stats.missing++;
        labelCounts[seed.rewardName] = (labelCounts[seed.rewardName] ?? 0) + 1;
        return;
    }

    const candidate = resolution.candidate;
    const context = { ...seed.context };
    let input: AcquisitionRoute["inputs"][number] | null = seed.input ?? null;
    let inputDisposition = seed.inputDisposition ?? (input ? "known" : "none");
    let costsDisposition = seed.costsDisposition ?? "none";
    const costs = seed.costs ?? [];

    if (relicLabel) {
        context.refinement = relicLabel.refinement;
        const intact = resolveExactCatalogAlias(aliasIndex, `${relicLabel.tier} ${relicLabel.name} intact`);
        if (intact.kind === "resolved") {
            context.baseRelicId = intact.candidate.catalogId;
            input = { itemId: intact.candidate.catalogId, count: 1 };
            inputDisposition = "known";
            if (relicLabel.refinement !== "intact") costsDisposition = "unknown";
        } else {
            input = null;
            inputDisposition = "unknown";
        }
    }

    const evidence = [
        evidenceFor(seed.source, seed.dataset, seed.row, seed.rowIndex, seed.rewardField, "verified", seed.sourceUrl),
        candidate.evidence,
    ];
    if (seed.chanceField) evidence.push(evidenceFor(seed.source, seed.dataset, seed.row, seed.rowIndex, seed.chanceField, "verified", seed.sourceUrl));
    if (seed.triggerChanceField) evidence.push(evidenceFor(seed.source, seed.dataset, seed.row, seed.rowIndex, seed.triggerChanceField, "verified", seed.sourceUrl));
    for (const field of ["standing", "cost"]) {
        if (seed.row[field] !== undefined) evidence.push(evidenceFor(seed.source, seed.dataset, seed.row, seed.rowIndex, field, "verified", seed.sourceUrl));
    }
    if (seed.prerequisites?.length) {
        evidence.push(evidenceFor(seed.source, seed.dataset, seed.row, seed.rowIndex, "prerequisite rank (place)", "verified", seed.sourceUrl));
    }
    if (relicLabel) {
        const intact = context.baseRelicId
            ? resolveExactCatalogAlias(aliasIndex, `${relicLabel.tier} ${relicLabel.name} intact`)
            : null;
        if (intact?.kind === "resolved") evidence.push(intact.candidate.evidence);
    }

    const route = AcquisitionRouteSchema.parse({
        id: stableRouteId(seed, candidate.catalogId, parsed.quantity),
        rewardItemId: candidate.catalogId,
        rewardAlias: {
            value: seed.rewardName,
            scope: "exact-source",
            sourceDataset: seed.dataset,
            rationale: seed.sourceKind === "vendor" && seed.aliasCandidates
                ? "The verified syndicate listing identifies the ten-pack blueprint. The same-name Clan research blueprint is a separate identity."
                : relicLabel
                ? "The source relic label was parsed into tier, relic name and refinement, then matched to one exact Lotus-path variant."
                : quantityAlias
                    ? "An explicit quantity prefix from this source row was preserved; the remaining label matched one exact source-scoped Lotus-path alias."
                    : seed.resolutionAlias
                        ? "A parenthesized vendor annotation was retained in source context and the exact base item label matched one Lotus-path catalog alias."
                        : "This source label matched one exact Lotus-path catalog alias within its source dataset; ambiguous labels were left unresolved and the enclosing record was not used.",
            evidence: candidate.evidence,
        },
        sourceId: seed.sourceId,
        sourceKind: seed.sourceKind,
        context,
        quantityMin: parsed.quantity,
        quantityMax: parsed.quantity,
        chance: seed.chance,
        inputDisposition,
        inputs: input ? [input] : [],
        costsDisposition,
        costs,
        prerequisitesDisposition: seed.prerequisites?.length ? "partially-known" : "unknown",
        prerequisites: seed.prerequisites ?? [],
        availability: "unknown",
        evidence,
    });
    routes.push(route);
    stats.resolved++;
}

function rewardRows(value: unknown): RawRecord[] {
    return Array.isArray(value) ? value.filter(isRecord) : [];
}

function addRewardRows(
    rows: RawRecord[],
    makeSeed: (row: RawRecord, rowIndex: number) => RouteSeed | null,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    rows.forEach((row, rowIndex) => {
        const seed = makeSeed(row, rowIndex);
        if (seed) addSeed(seed, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
    });
}

function addRotationBuckets(
    rawRewards: unknown,
    onRows: (rows: RawRecord[], rotation: string | null) => void,
): void {
    if (Array.isArray(rawRewards)) {
        onRows(rewardRows(rawRewards), null);
        return;
    }
    if (!isRecord(rawRewards)) return;
    for (const [rotation, rawRows] of Object.entries(rawRewards)) {
        onRows(rewardRows(rawRows), rotation);
    }
}

function tableId(...parts: string[]): string {
    return parts.map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean).join("/");
}

function classifyActivitySourceKind(name: string, fallback: AcquisitionRoute["sourceKind"]): AcquisitionRoute["sourceKind"] {
    const normalized = name.toLowerCase();
    if (/nightwave/.test(normalized)) return "nightwave";
    if (/\bcircuit\b/.test(normalized)) return "circuit";
    if (/\binvasion\b|fomorian|razorback/.test(normalized)) return "invasion";
    if (/\balert\b/.test(normalized)) return "alert";
    if (/\bquest\b/.test(normalized)) return "quest";
    if (/\bevent\b|hallowed flame|operation:|the descendia|the icebind/.test(normalized)) return "event";
    return fallback;
}

function addMissionRoutes(
    raw: unknown,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    const dataset = "external/warframe-drop-data/raw/missionRewards.json";
    const root = unwrapTable(raw, "missionRewards");
    if (!isRecord(root)) return;
    for (const [planet, rawNodes] of Object.entries(root)) {
        if (!isRecord(rawNodes)) continue;
        for (const [node, rawInfo] of Object.entries(rawNodes)) {
            if (!isRecord(rawInfo)) continue;
            addRotationBuckets(rawInfo.rewards, (rows, rotation) => {
                const nodeId = dataSourceId(["node", planet, node]);
                const context: AcquisitionRoute["context"] = {
                    tableId: tableId("missionRewards", planet, node, rotation ?? "flat"),
                    nodeId,
                    ...(rotation ? { rotation } : {}),
                    ...(safeString(rawInfo.gameMode) ? { gameMode: safeString(rawInfo.gameMode)! } : {}),
                    ...(typeof rawInfo.isEvent === "boolean" ? { isEvent: rawInfo.isEvent } : {}),
                };
                addRewardRows(rows, (row, rowIndex) => {
                    const rewardName = safeString(row.itemName);
                    if (!rewardName) return null;
                    const rowRotation = safeString(row.rotation) ?? rotation;
                    return {
                        rewardName,
                        rewardField: "itemName",
                        dataset,
                        row,
                        rowIndex,
                        sourceId: nodeId,
                        sourceKind: "mission",
                        context: {
                            ...context,
                            tableId: tableId("missionRewards", planet, node, rowRotation ?? "flat"),
                            ...(rowRotation ? { rotation: rowRotation } : {}),
                        },
                        chance: readChancePercent(row.chance),
                        chanceField: "chance",
                        source: "wfcd",
                        sourceUrl: WFCD_REPOSITORY_URL,
                    };
                }, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
            });
        }
    }
}

function addTransientRoutes(
    raw: unknown,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    const dataset = "external/warframe-drop-data/raw/transientRewards.json";
    const rows = readArray(raw, "transientRewards");
    rows.forEach((row, parentIndex) => {
        const objective = safeString(row.objectiveName);
        if (!objective) return;
        const sourceId = dataSourceId(["transient", objective]);
        addRotationBuckets(row.rewards, (rewardRowsForTable, rotation) => {
            addRewardRows(rewardRowsForTable, (reward, rowIndex) => {
                const rewardName = safeString(reward.itemName);
                if (!rewardName) return null;
                const rowRotation = safeString(reward.rotation) ?? rotation;
                return {
                    rewardName,
                    rewardField: "itemName",
                    dataset,
                    row: reward,
                    rowIndex: parentIndex * 10000 + rowIndex,
                    sourceId,
                    sourceKind: classifyActivitySourceKind(objective, "mission"),
                    context: {
                        tableId: tableId("transientRewards", objective, rowRotation ?? "flat"),
                        ...(rowRotation ? { rotation: rowRotation } : {}),
                        ...(safeString(reward.stage) ? { stageLabel: safeString(reward.stage)! } : {}),
                    },
                    chance: readChancePercent(reward.chance),
                    chanceField: "chance",
                    source: "wfcd",
                    sourceUrl: WFCD_REPOSITORY_URL,
                };
            }, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
        });
    });
}

function addBountyRoutes(
    raw: unknown,
    key: string,
    region: string,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    const dataset = `external/warframe-drop-data/raw/${key}.json`;
    for (const [parentIndex, row] of readArray(raw, key).entries()) {
        const bounty = safeString(row.bountyLevel);
        if (!bounty) continue;
        const sourceRecordId = safeString(row._id);
        const sourceId = dataSourceId(["bounty", region, bounty]);
        addRotationBuckets(row.rewards, (rewardRowsForTable, rotation) => {
            addRewardRows(rewardRowsForTable, (reward, rowIndex) => {
                const rewardName = safeString(reward.itemName);
                if (!rewardName) return null;
                const rowRotation = safeString(reward.rotation) ?? rotation;
                const stageLabel = safeString(reward.stage);
                const stageMatch = stageLabel?.match(/^stage\s+(\d+)\b/i);
                const bountyStage = stageMatch ? Number(stageMatch[1]) : undefined;
                return {
                    rewardName,
                    rewardField: "itemName",
                    dataset,
                    row: reward,
                    rowIndex: parentIndex * 10000 + rowIndex,
                    sourceId,
                    sourceKind: "mission",
                    context: {
                        tableId: tableId(key, bounty, sourceRecordId ?? "unidentified", rowRotation ?? "flat"),
                        bountyTier: bounty,
                        ...(bountyStage && Number.isSafeInteger(bountyStage) ? { bountyStage } : {}),
                        ...(stageLabel ? { stageLabel } : {}),
                        ...(rowRotation ? { rotation: rowRotation } : {}),
                    },
                    chance: readChancePercent(reward.chance),
                    chanceField: "chance",
                    source: "wfcd",
                    sourceUrl: WFCD_REPOSITORY_URL,
                };
            }, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
        });
    }
}

function addKeyAndSortieRoutes(
    rawKeys: unknown,
    rawSorties: unknown,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    const keyDataset = "external/warframe-drop-data/raw/keyRewards.json";
    for (const [parentIndex, row] of readArray(rawKeys, "keyRewards").entries()) {
        const keyName = safeString(row.keyName);
        if (!keyName) continue;
        const sourceRecordId = safeString(row._id);
        const sourceId = dataSourceId(["key", keyName]);
        addRotationBuckets(row.rewards, (rewardRowsForTable, rotation) => {
            addRewardRows(rewardRowsForTable, (reward, rowIndex) => {
                const rewardName = safeString(reward.itemName);
                if (!rewardName) return null;
                const rowRotation = safeString(reward.rotation) ?? rotation;
                return {
                    rewardName,
                    rewardField: "itemName",
                    dataset: keyDataset,
                    row: reward,
                    rowIndex: parentIndex * 10000 + rowIndex,
                    sourceId,
                    sourceKind: classifyActivitySourceKind(keyName, "mission"),
                    context: {
                        tableId: tableId("keyRewards", keyName, sourceRecordId ?? "unidentified", rowRotation ?? "flat"),
                        variant: keyName,
                        ...(rowRotation ? { rotation: rowRotation } : {}),
                    },
                    chance: readChancePercent(reward.chance),
                    chanceField: "chance",
                    source: "wfcd",
                    sourceUrl: WFCD_REPOSITORY_URL,
                };
            }, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
        });
    }

    const sortieDataset = "external/warframe-drop-data/raw/sortieRewards.json";
    const sortieSourceId = dataSourceId(["sortie"]);
    addRewardRows(readArray(rawSorties, "sortieRewards"), (row, rowIndex) => {
        const rewardName = safeString(row.itemName);
        if (!rewardName) return null;
        return {
            rewardName,
            rewardField: "itemName",
            dataset: sortieDataset,
            row,
            rowIndex,
            sourceId: sortieSourceId,
            sourceKind: "mission",
            context: { tableId: "sortieRewards" },
            chance: readChancePercent(row.chance),
            chanceField: "chance",
            source: "wfcd",
            sourceUrl: WFCD_REPOSITORY_URL,
        };
    }, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
}

function addRelicRoutes(
    raw: unknown,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
): void {
    const dataset = "external/warframe-drop-data/raw/relics.json";
    const refinementByState: Record<string, NonNullable<AcquisitionRoute["context"]["refinement"]>> = {
        intact: "intact",
        exceptional: "exceptional",
        flawless: "flawless",
        radiant: "radiant",
    };
    for (const [parentIndex, row] of readArray(raw, "relics").entries()) {
        const tier = safeString(row.tier);
        const name = safeString(row.relicName);
        const state = safeString(row.state)?.toLowerCase() ?? "";
        const refinement = refinementByState[state];
        if (!tier || !name || !refinement) continue;
        const baseRelic = resolveExactCatalogAlias(aliasIndex, `${tier} ${name} intact`);
        const sourceId = dataSourceId(["relic", tier, name]);
        const costsDisposition = refinement === "intact" ? "none" : "unknown";
        for (const [rowIndex, reward] of rewardRows(row.rewards).entries()) {
            const rewardName = safeString(reward.itemName);
            if (!rewardName) continue;
            addSeed({
                rewardName,
                rewardField: "itemName",
                dataset,
                row: reward,
                rowIndex: parentIndex * 10000 + rowIndex,
                sourceId,
                sourceKind: "relic",
                context: {
                    tableId: tableId("relics", tier, name, refinement),
                    ...(baseRelic.kind === "resolved" ? { baseRelicId: baseRelic.candidate.catalogId } : {}),
                    refinement,
                },
                chance: readChancePercent(reward.chance),
                chanceField: "chance",
                input: baseRelic.kind === "resolved" ? { itemId: baseRelic.candidate.catalogId, count: 1 } : undefined,
                inputDisposition: baseRelic.kind === "resolved" ? "known" : "unknown",
                costsDisposition,
                source: "wfcd",
                sourceUrl: WFCD_REPOSITORY_URL,
            }, aliasIndex, routes, diagnostics);
        }
    }
}

function addEnemyTableRoutes(
    raw: unknown,
    key: "miscItems" | "resourceByAvatar" | "additionalItemByAvatar" | "blueprintLocations" | "enemyBlueprintTables" | "modLocations" | "enemyModTables",
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): void {
    const dataset = `external/warframe-drop-data/raw/${key}.json`;
    const root = unwrapTable(raw, key);
    if (!Array.isArray(root)) return;

    const addEnemyReward = (
        reward: RawRecord,
        rowIndex: number,
        sourceId: string,
        sourceKind: AcquisitionRoute["sourceKind"],
        table: string,
        triggerChance?: unknown,
        triggerField?: string,
        field = "itemName",
        aliasCandidates?: CatalogAliasCandidate[],
    ): void => {
        const rewardName = safeString(reward[field]);
        if (!rewardName) return;
        const chance = triggerField
            ? readConditionalChance(reward.chance, triggerChance, "The enemy drop-table roll occurs.")
            : readChancePercent(reward.chance, "independent-roll");
        addSeed({
            rewardName,
            rewardField: field,
            dataset,
            row: reward,
            rowIndex,
            sourceId,
            sourceKind,
            context: { tableId: table, enemyId: sourceId },
            chance,
            chanceField: "chance",
            ...(triggerField ? { triggerChance: readChancePercent(triggerChance, "independent-roll"), triggerChanceField: triggerField } : {}),
            source: "wfcd",
            sourceUrl: WFCD_REPOSITORY_URL,
            ...(aliasCandidates ? { aliasCandidates } : {}),
        }, aliasIndex, routes, diagnostics, confirmedModDrops, namedMods);
    };

    root.forEach((rawRow, parentIndex) => {
        if (!isRecord(rawRow)) return;
        const parent = rawRow;
        if (key === "resourceByAvatar" || key === "additionalItemByAvatar") {
            const sourceName = safeString(parent.source);
            if (!sourceName || !Array.isArray(parent.items)) return;
            const sourceId = dataSourceId([key === "resourceByAvatar" ? "resource-by-avatar" : "additional-item-by-avatar", sourceName]);
            const sourceRecordId = safeString(parent._id);
            rewardRows(parent.items).forEach((reward, index) => addEnemyReward(
                reward,
                parentIndex * 10000 + index,
                sourceId,
                "enemy",
                tableId(key, sourceName, sourceRecordId ?? "unidentified"),
                undefined,
                undefined,
                "item",
            ));
            return;
        }

        if (key === "blueprintLocations") {
            const rewardName = safeString(parent.blueprintName) ?? safeString(parent.itemName);
            if (!rewardName || !Array.isArray(parent.enemies)) return;
            rewardRows(parent.enemies).forEach((enemy, index) => {
                const enemyName = safeString(enemy.enemyName);
                if (!enemyName) return;
                const enemyRecordId = safeString(enemy._id);
                addEnemyReward(
                    { ...enemy, itemName: rewardName },
                    parentIndex * 10000 + index,
                    dataSourceId(["enemy-drop", enemyName]),
                    "enemy",
                    tableId(key, enemyName, enemyRecordId ?? "unidentified"),
                    enemy.enemyItemDropChance,
                    "enemyItemDropChance",
                );
            });
            return;
        }

        if (key === "modLocations") {
            const modName = safeString(parent.modName);
            if (!modName || !Array.isArray(parent.enemies)) return;
            const modCandidates = exactNamespaceCandidates(aliasIndex, modName, "mods");
            rewardRows(parent.enemies).forEach((enemy, index) => {
                const enemyName = safeString(enemy.enemyName);
                if (!enemyName) return;
                const enemyRecordId = safeString(enemy._id);
                addEnemyReward(
                    { ...enemy, modName },
                    parentIndex * 10000 + index,
                    dataSourceId(["enemy-mod", enemyName]),
                    "enemy",
                    tableId(key, enemyName, enemyRecordId ?? "unidentified"),
                    enemy.enemyModDropChance,
                    "enemyModDropChance",
                    "modName",
                    modCandidates.length > 0 ? modCandidates : undefined,
                );
            });
            return;
        }

        const enemyName = safeString(parent.enemyName);
        const rawRewards = key === "enemyModTables" ? parent.mods : parent.items;
        if (!enemyName || !Array.isArray(rawRewards)) return;
        const isModTable = key === "enemyModTables";
        const sourceId = dataSourceId([isModTable ? "enemy-mod" : key === "miscItems" ? "enemy-item" : "enemy-drop", enemyName]);
        const sourceRecordId = safeString(parent._id);
        const trigger = isModTable ? parent.enemyModDropChance : parent.enemyItemDropChance;
        const triggerField = isModTable ? "enemyModDropChance" : "enemyItemDropChance";
        rewardRows(rawRewards).forEach((reward, index) => {
            const row = isModTable ? { ...reward, modName: reward.modName } : reward;
            const field = isModTable ? "modName" : "itemName";
            addEnemyReward(
                row,
                parentIndex * 10000 + index,
                sourceId,
                "enemy",
                tableId(key, enemyName, sourceRecordId ?? "unidentified"),
                trigger,
                triggerField,
                field,
            );
        });
        if (key === "enemyBlueprintTables" && Array.isArray(parent.mods)) {
            rewardRows(parent.mods).forEach((reward, index) => addEnemyReward(
                reward,
                parentIndex * 10000 + 5000 + index,
                dataSourceId(["enemy-drop", enemyName]),
                "enemy",
                tableId(key, enemyName, sourceRecordId ?? "unidentified", "mods"),
                parent.enemyModDropChance,
                "enemyModDropChance",
                "modName",
            ));
        }
    });
}

function addVendorRoutes(
    raw: unknown,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    routes: AcquisitionRoute[],
    diagnostics: Record<string, RouteDatasetDiagnostic>,
): void {
    const dataset = "external/warframe-drop-data/raw/syndicates.json";
    const root = unwrapTable(raw, "syndicates");
    if (!isRecord(root)) return;
    for (const [syndicate, rawRows] of Object.entries(root)) {
        if (!Array.isArray(rawRows)) continue;
        const sourceId = dataSourceId(["vendor", "syndicate", syndicate]);
        addRewardRows(rewardRows(rawRows), (row, rowIndex) => {
            const rewardName = safeString(row.item);
            if (!rewardName) return null;
            const isCacheQuantityLabel = /^.+?\s+Cache\s*\(\s*[\d,]+\s*[xX]\s*\)$/i.test(rewardName);
            const vendorAnnotationMatch = !isCacheQuantityLabel
                ? rewardName.match(/^(.*?)\s*\(([^()]*)\)\s*$/)
                : null;
            const rawUnannotated = vendorAnnotationMatch?.[1]?.trim();
            const rawAnnotation = vendorAnnotationMatch?.[2]?.trim();
            let resolutionAlias: string | undefined;
            let vendorAnnotation: string | undefined;
            let annotationCandidates: CatalogAliasCandidate[] | undefined;

            if (rawUnannotated && resolveExactCatalogAlias(aliasIndex, rewardName).kind === "missing") {
                const trophyCandidates = resolveTrophyBlueprintCandidates(aliasIndex, rawUnannotated, syndicate, rawAnnotation);
                if (trophyCandidates) {
                    resolutionAlias = rawUnannotated;
                    vendorAnnotation = rawAnnotation;
                    annotationCandidates = trophyCandidates;
                } else if (findSourceCandidate(aliasIndex, rawUnannotated).kind === "resolved"
                    || resolveCanonicalDropTableCandidate(aliasIndex, rawUnannotated) !== null) {
                    resolutionAlias = rawUnannotated;
                    vendorAnnotation = rawAnnotation;
                } else if (rawAnnotation) {
                    // Warframe augment annotations such as "Surging Dash (Excalibur)" disambiguate
                    // a syndicate augment from a same-named Focus school node.
                    const powersuitMatches = dedupeSameLotusPath(
                        (aliasIndex.get(normalizeAlias(rawUnannotated)) ?? []).filter((candidate) =>
                            candidate.lotusPath.toLowerCase().includes(`/powersuits/${rawAnnotation.toLowerCase()}/`)),
                    );
                    if (powersuitMatches.length === 1) {
                        resolutionAlias = rawUnannotated;
                        vendorAnnotation = rawAnnotation;
                        annotationCandidates = powersuitMatches;
                    }
                }
            }

            const costs: AcquisitionRoute["costs"] = [];
            let costsDisposition: AcquisitionRoute["costsDisposition"] = "unknown";
            if (typeof row.standing === "number" && Number.isFinite(row.standing) && row.standing >= 0) {
                costs.push({ currencyId: `currency:standing/${sourceToken(syndicate)}`, amount: row.standing });
                costsDisposition = "known";
            }
            if (row.cost !== undefined) {
                const amount = typeof row.cost === "number" && Number.isFinite(row.cost) && row.cost >= 0 ? row.cost : null;
                costs.push({ currencyId: null, amount });
                costsDisposition = costsDisposition === "known" ? "partially-known" : "unknown";
            }
            const aliasCandidates = vendorListingAliasCandidates(aliasIndex, resolutionAlias ?? rewardName)
                ?? annotationCandidates
                ?? resolveTrophyBlueprintCandidates(aliasIndex, rewardName, syndicate);
            const prerequisites = vendorListingPrerequisites(syndicate, safeString(row.place));
            return {
                rewardName,
                ...(resolutionAlias ? { resolutionAlias } : {}),
                ...(aliasCandidates ? { aliasCandidates } : {}),
                ...(prerequisites.length ? { prerequisites } : {}),
                rewardField: "item",
                dataset,
                row,
                rowIndex,
                sourceId,
                sourceKind: "vendor",
                context: {
                    tableId: tableId("syndicates", syndicate, safeString(row.place) ?? "unknown", vendorAnnotation ?? ""),
                    vendorId: sourceId,
                    ...(vendorAnnotation ? { variant: vendorAnnotation } : {}),
                },
                chance: { kind: "unknown", reason: "Vendor listing availability is not an acquisition probability." },
                costsDisposition,
                costs,
                source: "warframe-wiki",
                sourceUrl: WARFRAME_WIKI_SYNDICATE_URL,
            };
        }, aliasIndex, routes, diagnostics);
    }
}

export function buildNormalizedAcquisitionRoutes(
    rawFiles: Readonly<Record<string, unknown>>,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    confirmedModDrops: ReadonlySet<string> = new Set(),
    namedMods: NamedModIndex = new Map(),
): NormalizedRouteBuildResult {
    const routes: AcquisitionRoute[] = [];
    const diagnosticsByDataset: Record<string, RouteDatasetDiagnostic> = {};
    const file = (name: string): unknown => rawFiles[name];

    addMissionRoutes(file("missionRewards.json"), aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addTransientRoutes(file("transientRewards.json"), aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addBountyRoutes(file("cetusBountyRewards.json"), "cetusBountyRewards", "cetus", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addBountyRoutes(file("solarisBountyRewards.json"), "solarisBountyRewards", "solaris", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addBountyRoutes(file("deimosRewards.json"), "deimosRewards", "deimos", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addBountyRoutes(file("entratiLabRewards.json"), "entratiLabRewards", "entrati-lab", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addBountyRoutes(file("hexRewards.json"), "hexRewards", "hex", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addBountyRoutes(file("zarimanRewards.json"), "zarimanRewards", "zariman", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addKeyAndSortieRoutes(file("keyRewards.json"), file("sortieRewards.json"), aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addRelicRoutes(file("relics.json"), aliasIndex, routes, diagnosticsByDataset);
    addEnemyTableRoutes(file("miscItems.json"), "miscItems", aliasIndex, routes, diagnosticsByDataset);
    addEnemyTableRoutes(file("resourceByAvatar.json"), "resourceByAvatar", aliasIndex, routes, diagnosticsByDataset);
    addEnemyTableRoutes(file("additionalItemByAvatar.json"), "additionalItemByAvatar", aliasIndex, routes, diagnosticsByDataset);
    addEnemyTableRoutes(file("blueprintLocations.json"), "blueprintLocations", aliasIndex, routes, diagnosticsByDataset);
    addEnemyTableRoutes(file("enemyBlueprintTables.json"), "enemyBlueprintTables", aliasIndex, routes, diagnosticsByDataset);
    addEnemyTableRoutes(file("modLocations.json"), "modLocations", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addEnemyTableRoutes(file("enemyModTables.json"), "enemyModTables", aliasIndex, routes, diagnosticsByDataset, confirmedModDrops, namedMods);
    addVendorRoutes(file("syndicates.json"), aliasIndex, routes, diagnosticsByDataset);

    routes.sort((a, b) => a.rewardItemId.localeCompare(b.rewardItemId)
        || a.sourceId.localeCompare(b.sourceId)
        || a.id.localeCompare(b.id));
    return { acquisitionRoutes: routes, diagnosticsByDataset };
}

/** Exact research fields identify blueprints replicated through Clan research. */
export function buildNormalizedResearchRoutes(
    rawItems: unknown,
    exactCatalogIds: ReadonlySet<string>,
): AcquisitionRoute[] {
    if (!isRecord(rawItems)) return [];
    const routes: AcquisitionRoute[] = [];
    const dataset = "external/overframe-gg/items.json";
    const labSources: Record<string, string> = {
        Bio: "data:dojo/bio-lab",
        Chemical: "data:dojo/chem-lab",
        Energy: "data:dojo/energy-lab",
        Orokin: "data:dojo/orokin-lab",
    };
    for (const [lotusPath, rawValue] of Object.entries(rawItems)) {
        const catalogId = `items:${lotusPath}`;
        if (!lotusPath.startsWith("/Lotus/") || !exactCatalogIds.has(catalogId) || !isRecord(rawValue)) continue;
        const data = isRecord(rawValue.data) ? rawValue.data : {};
        if (!Array.isArray(data.ResearchIngredients) || !data.ResearchIngredients.length
            || !data.ResearchIngredients.every((part) => isRecord(part) && typeof part.ItemType === "string"
                && part.ItemType.startsWith("/Lotus/") && typeof part.ItemCount === "number" && part.ItemCount > 0)) continue;
        const lab = lotusPath.match(/\/ClanTech\/([^/]+)\//)?.[1];
        const sourceId = (lab && labSources[lab]) || "data:dojo/research";
        const evidence: SourceEvidence = {
            source: "overframe", dataset, recordPath: lotusPath, field: "data.ResearchIngredients",
            sourceUrl: OVERFRAME_ITEMS_URL, confidence: "verified",
        };
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:${createHash("sha256").update(`research/${catalogId}/${sourceId}`).digest("hex").slice(0, 24)}`,
            rewardItemId: catalogId,
            rewardAlias: {
                value: safeString(rawValue.name) ?? lotusPath,
                scope: "exact-source", sourceDataset: dataset,
                rationale: "The exact catalog path has explicit Clan research ingredients.", evidence,
            },
            sourceId, sourceKind: "clan", context: {}, quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "Clan research does not specify a reward probability." },
            inputDisposition: "none", inputs: [], costsDisposition: "unknown", costs: [],
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "other", id: "system_clan_dojo_access" }],
            availability: "unknown", evidence: [evidence],
        }));
    }
    return routes.sort((a, b) => a.id.localeCompare(b.id));
}

export function buildNormalizedMarketRoutes(
    rawItems: unknown,
    exactCatalogIds: ReadonlySet<string>,
): AcquisitionRoute[] {
    if (!isRecord(rawItems)) return [];
    const routes: AcquisitionRoute[] = [];
    const dataset = "external/overframe-gg/items.json";

    for (const [lotusPath, rawValue] of Object.entries(rawItems)) {
        if (!lotusPath.startsWith("/Lotus/") || !isRecord(rawValue)) continue;
        const catalogId = `items:${lotusPath}`;
        if (!exactCatalogIds.has(catalogId)) continue;
        const data = isRecord(rawValue.data) ? rawValue.data : {};
        const readField = (field: string): unknown => data[field] ?? rawValue[field];
        const showInMarket = readField("ShowInMarket");
        if (showInMarket === false || showInMarket === 0 || showInMarket === "0") continue;
        const marketMode = safeString(readField("MarketMode"))?.toUpperCase();
        if (marketMode && marketMode !== "MM_VISIBLE") continue;

        const displayName = safeString(rawValue.name) ?? lotusPath;
        const identityEvidence: SourceEvidence = {
            source: "overframe",
            dataset,
            recordPath: lotusPath,
            field: "name",
            sourceUrl: OVERFRAME_ITEMS_URL,
            confidence: "verified",
        };
        const priceSources = [
            { field: "RegularPrice", currencyId: "currency:credits", sourceId: "data:market/credits" },
            { field: "PremiumPrice", currencyId: "currency:platinum", sourceId: "data:market/platinum" },
        ] as const;

        for (const priceSource of priceSources) {
            const rawPrice = readField(priceSource.field);
            const amount = typeof rawPrice === "number"
                ? rawPrice
                : typeof rawPrice === "string" && rawPrice.trim() !== ""
                    ? Number(rawPrice)
                    : Number.NaN;
            if (!Number.isFinite(amount) || amount <= 0) continue;
            const priceEvidence: SourceEvidence = {
                source: "overframe",
                dataset,
                recordPath: lotusPath,
                field: `data.${priceSource.field}`,
                sourceUrl: OVERFRAME_ITEMS_URL,
                confidence: "verified",
            };
            const idKey = JSON.stringify([catalogId, priceSource.sourceId, amount]);
            routes.push(AcquisitionRouteSchema.parse({
                id: `route:${createHash("sha256").update(`market/${idKey}`).digest("hex").slice(0, 24)}`,
                rewardItemId: catalogId,
                rewardAlias: {
                    value: displayName,
                    scope: "exact-source",
                    sourceDataset: dataset,
                    rationale: "The exact Overframe Lotus-path record has an explicit, visible market price; its listing is retained as a cost-based route.",
                    evidence: identityEvidence,
                },
                sourceId: priceSource.sourceId,
                sourceKind: "market",
                context: { vendorId: priceSource.sourceId },
                quantityMin: null,
                quantityMax: null,
                chance: { kind: "unknown", reason: "An explicit market price is a cost, not an acquisition probability." },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                costs: [{ currencyId: priceSource.currencyId, amount }],
                prerequisitesDisposition: "unknown",
                prerequisites: [],
                availability: "unknown",
                evidence: [identityEvidence, priceEvidence],
            }));
        }
    }

    return routes.sort((a, b) => a.id.localeCompare(b.id));
}

type MaintainerSourceRecord = {
    label?: string;
    type?: "drop" | "crafting" | "vendor" | "other";
    prereqIds?: string[];
};

function classifyMaintainerSourceKind(sourceId: string, source: MaintainerSourceRecord): AcquisitionRoute["sourceKind"] {
    if (/nightwave/.test(sourceId)) return "nightwave";
    if (/invasion/.test(sourceId)) return "invasion";
    if (/\b(?:events|event)\b/.test(sourceId)) return "event";
    if (/circuit/.test(sourceId)) return "circuit";
    if (/alert/.test(sourceId)) return "alert";
    if (/quest\//.test(sourceId)) return "quest";
    if (/^(?:data:clan\/|data:dojo\/)|railjack\/armaments/.test(sourceId)) return "clan";
    if (/^data:(?:vendor\/|syndicate\/|baro\/|conclave(?:\/|$))/.test(sourceId) || source.type === "vendor") return "vendor";
    if (/^data:relic\//.test(sourceId)) return "relic";
    if (/^data:enemy\//.test(sourceId)) return "enemy";
    if (/^data:node\//.test(sourceId)) return "mission";
    if (/^data:missionreward\//.test(sourceId)) return "mission";
    return "other";
}

function classifyMaintainerPrerequisite(id: string): AcquisitionRoute["prerequisites"][number] {
    const mastery = id.match(/^mastery_rank_(\d+)$/);
    if (mastery) return { kind: "mastery", id, minimum: Number(mastery[1]) };
    if (id.startsWith("quest_")) return { kind: "quest", id };
    if (id.startsWith("node_") || id.startsWith("junction_")) return { kind: "node", id };
    if (id.startsWith("syndicate_")) return { kind: "syndicate-rank", id };
    if (/steel.?path/i.test(id)) return { kind: "steel-path", id };
    return { kind: "other", id };
}

export function buildMaintainerSourceRoutes(
    mappings: Readonly<Record<string, string[]>>,
    sources: Readonly<Record<string, MaintainerSourceRecord>>,
    catalogRecordsById: Readonly<Record<string, unknown>>,
): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const dataset = "src/catalog/items/manualAcquisitionByCatalogId.ts";
    const skippedSourcePrefixes = [
        "data:crafting",
        "data:blueprint/unclassified",
        "data:market/",
        "data:system/set-bonus-record",
        "data:unobtainable/dev-only",
        "data:variants/",
    ];

    for (const [catalogId, sourceIds] of Object.entries(mappings)) {
        const catalogRecord = catalogRecordsById[catalogId];
        if (!catalogRecord || !isRecord(catalogRecord)) continue;
        const lotusPath = catalogId.slice(catalogId.indexOf(":") + 1);
        if (!lotusPath.startsWith("/Lotus/")) continue;
        const rewardName = safeString(catalogRecord.displayName) ?? lotusPath;
        for (const sourceId of sourceIds) {
            if (skippedSourcePrefixes.some((prefix) => sourceId.startsWith(prefix))) continue;
            const source = sources[sourceId];
            if (!source || !safeString(source.label)) continue;
            const sourceKind = classifyMaintainerSourceKind(sourceId, source);
            const prerequisites = (source.prereqIds ?? []).filter((id) => typeof id === "string" && id.length > 0)
                .map(classifyMaintainerPrerequisite);
            const evidence: SourceEvidence = {
                source: "maintainer",
                dataset,
                recordPath: lotusPath,
                field: "sourceIds",
                confidence: "inferred",
            };
            const retired = sourceId.startsWith("data:legacy/")
                || sourceId.startsWith("data:unobtainable/")
                || sourceId === "data:nightwave/glassmaker";
            const costsDisposition = sourceKind === "vendor" || sourceKind === "clan" || sourceKind === "nightwave"
                && /cred-offerings/.test(sourceId)
                ? "unknown"
                : "none";
            const context: AcquisitionRoute["context"] = sourceKind === "vendor" || sourceKind === "market"
                ? { vendorId: sourceId }
                : sourceKind === "mission" && sourceId.startsWith("data:node/")
                    ? { nodeId: sourceId }
                    : {};
            const key = JSON.stringify([catalogId, sourceId]);
            routes.push(AcquisitionRouteSchema.parse({
                id: `route:${createHash("sha256").update(`maintainer/${key}`).digest("hex").slice(0, 24)}`,
                rewardItemId: catalogId,
                rewardAlias: {
                    value: rewardName,
                    scope: "exact-source",
                    sourceDataset: dataset,
                    rationale: "An explicit maintainer mapping ties this exact catalog identity to a source ID; the mapping does not specify an acquisition probability.",
                    evidence,
                },
                sourceId,
                sourceKind,
                context,
                quantityMin: null,
                quantityMax: null,
                chance: { kind: "unknown", reason: "The maintainer source mapping does not include a source-specific probability." },
                inputDisposition: "none",
                inputs: [],
                costsDisposition,
                costs: [],
                prerequisitesDisposition: prerequisites.length > 0 ? "partially-known" : "unknown",
                prerequisites,
                availability: retired ? "retired" : "unknown",
                evidence: [evidence],
            }));
        }
    }

    return routes.sort((a, b) => a.id.localeCompare(b.id));
}

export { OFFICIAL_DROP_TABLE_URL, WFCD_REPOSITORY_URL, WARFRAME_WIKI_SYNDICATE_URL };
