import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { FERGOLYTE } from "./nokkoBlueprints";

export const MILESTONE5_REVIEW_SCOPES: Record<string, true> = {
    "milestone5-vendor-offering": true,
    "milestone5-sentinel-weapon": true,
    "milestone5-cavia-arcane-drop": true,
};

export const MILESTONE5_CERT_SCOPE = "All current acquisition methods for the Milestone 5 Syndicate vendor, Sentinel weapon, or Cavia Arcane item";

const KAHL_STOCK_ID = "items:/Lotus/Types/Items/MiscItems/KahlCreds";
const CAVIA_ARCANE_SOURCES: Record<string, true> = {
    "data:enemymod/scathing-whisper": true,
    "data:enemymod/mocking-whisper": true,
    "data:additionalitembyavatar/the-fragmented-suzerain": true,
};
const CAVIA_MELEE_ARCANES: Record<string, true> = {
    "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MeleeDamageForActiveShields": true,
    "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/ArmorOnMeleeKill": true,
    "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/CorrosiveMeleePerAbilityCast": true,
    "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/MeleeProcsSpread": true,
    "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/HeavyCritOnRegularMelee": true,
    "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/PullEnemiesOnMeleeKill": true,
};
const COALESCENT_SEGMENT_BP_ID = "items:/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureBlueprint";

const KAHL_OFFICIAL_EVIDENCE: SourceEvidence = {
    source: "official",
    dataset: "Warframe: Veilbreaker Garrison offerings",
    field: "Chipper Garrison rank unlocks and weekly Stock wares",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-0-0",
    confidence: "verified",
};
const KAHL_WIKI_EVIDENCE: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Chipper",
    field: "Chipper Stock prices and rank requirements",
    sourceUrl: "https://wiki.warframe.com/w/Chipper",
    confidence: "verified",
};
const WHISPERS_EVIDENCE: SourceEvidence = {
    source: "official",
    dataset: "Warframe: Update 35: Whispers in the Walls",
    field: "Sanctum Anatomica Whisper and Fragmented Suzerain Melee Arcane drops",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/35-0-0",
    confidence: "verified",
};

export function reconcileMilestone5Routes(
    routes: readonly AcquisitionRoute[],
    inputs: {
        officialRows: readonly OfficialRow[];
        protectedItems: ReadonlySet<string>;
        certifiedItems: ReadonlySet<string>;
    },
): AcquisitionRoute[] {
    const isLocked = (itemId: string) => inputs.protectedItems.has(itemId) || inputs.certifiedItems.has(itemId);
    const curatedNightcapItems = new Set(
        routes.filter(r => r.sourceId === "data:vendor/fortuna/nightcap" && r.evidence.some(e => e.dataset === "Warframe Wiki: Nightcap"))
            .map(r => r.rewardItemId),
    );
    const caviaExportItems = new Set(
        routes.filter(r => r.sourceId === "data:vendor/syndicate/cavia" && r.evidence.some(e => e.dataset === "Warframe Public Export: ExportSyndicates.json"))
            .map(r => r.rewardItemId),
    );

    const officialMeleeArcaneChance = new Map<string, { chance: number; trigger?: number }>();
    for (const row of inputs.officialRows) {
        if (!CAVIA_ARCANE_SOURCES[row.sourceId]) continue;
        officialMeleeArcaneChance.set(`${row.sourceId}|${row.label.trim().toLowerCase()}`, {
            chance: row.chance,
            ...(typeof row.trigger === "number" ? { trigger: row.trigger } : {}),
        });
    }

    const result: AcquisitionRoute[] = [];
    for (const route of routes) {
        if (isLocked(route.rewardItemId)) {
            result.push(route);
            continue;
        }

        const isBareManualStub = route.evidence.length > 0
            && route.evidence.every(e => e.dataset === "src/catalog/items/manualAcquisitionByCatalogId.ts");
        if (isBareManualStub && (
            (route.sourceId === "data:vendor/fortuna/nightcap" && curatedNightcapItems.has(route.rewardItemId))
            || (route.sourceId === "data:vendor/sanctum/bird-3/researcher"
                && route.rewardItemId === COALESCENT_SEGMENT_BP_ID
                && caviaExportItems.has(route.rewardItemId))
        )) {
            continue;
        }

        if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/syndicate/kahls-garrison"
            && route.context.tableId?.startsWith("syndicates/Kahl's Garrison/")
            && route.costs.length === 1
            && (route.costs[0]?.currencyId === "currency:standing/kahls-garrison" || route.costs[0]?.currencyId === KAHL_STOCK_ID)
            && typeof route.costs[0]?.amount === "number") {
            const rankPrereqs = route.prerequisites.filter(p => p.kind === "syndicate-rank");
            if (rankPrereqs.length > 0) {
                const filteredEvidence = route.evidence.filter(e =>
                    e.dataset !== KAHL_OFFICIAL_EVIDENCE.dataset && e.dataset !== KAHL_WIKI_EVIDENCE.dataset);
                result.push({
                    ...route,
                    quantityMin: 1,
                    quantityMax: 1,
                    chance: { kind: "known", value: 1, semantics: "guaranteed" },
                    inputDisposition: "none",
                    inputs: [],
                    costsDisposition: "known",
                    costs: [{ currencyId: KAHL_STOCK_ID, amount: route.costs[0].amount }],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.VEILBREAKER }, ...rankPrereqs],
                    availability: "available",
                    evidence: [...filteredEvidence, KAHL_OFFICIAL_EVIDENCE, KAHL_WIKI_EVIDENCE],
                });
                continue;
            }
        }

        if (route.sourceKind === "vendor" && route.sourceId === "data:vendor/fortuna/nightcap"
            && route.availability === "available"
            && route.costsDisposition === "known"
            && route.costs.some(cost => cost.currencyId === FERGOLYTE)
            && route.evidence.some(e => e.dataset === "Warframe Wiki: Nightcap")
            && !route.evidence.some(e => e.dataset === "Warframe Wiki: Vendor identity crosswalk")) {
            const hasNewWar = route.prerequisites.some(p => p.id === PR.NEW_WAR);
            const prerequisites = hasNewWar
                ? route.prerequisites
                : [{ kind: "quest" as const, id: PR.NEW_WAR }, ...route.prerequisites];
            result.push({
                ...route,
                quantityMin: route.quantityMin ?? 1,
                quantityMax: route.quantityMax ?? 1,
                prerequisitesDisposition: "known",
                prerequisites,
            });
            continue;
        }

        if (route.sourceKind === "enemy" && CAVIA_ARCANE_SOURCES[route.sourceId]
            && CAVIA_MELEE_ARCANES[route.rewardItemId]
            && route.quantityMin === 1 && route.quantityMax === 1
            && route.chance.kind === "conditional"
            && route.evidence.some(e => e.source === "official" && e.dataset === "Digital Extremes published drop tables" && e.confidence === "verified")) {
            const officialMatch = officialMeleeArcaneChance.get(`${route.sourceId}|${route.rewardAlias.value.trim().toLowerCase()}`);
            if (officialMatch && Math.abs(officialMatch.chance - route.chance.value) < 1e-9) {
                const filteredEvidence = route.evidence.filter(e => e.dataset !== WHISPERS_EVIDENCE.dataset);
                result.push({
                    ...route,
                    inputDisposition: "none",
                    inputs: [],
                    costsDisposition: "none",
                    costs: [],
                    prerequisitesDisposition: "known",
                    prerequisites: [{ kind: "quest", id: PR.WHISPERS_WALL }, { kind: "other", id: PR.HUB_SANCTUM }],
                    availability: "available",
                    evidence: [...filteredEvidence, WHISPERS_EVIDENCE],
                });
                continue;
            }
        }

        result.push(route);
    }

    return result;
}
