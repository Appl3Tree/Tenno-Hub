import { PR } from "../../src/domain/ids/prereqIds";
import { type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const missions = new Set(["data:node/uranus/scorias-angel", "data:node/uranus/the-kuva-wytch"]);
const arcanes: Record<string, string> = {
    "Primary Compression": "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/ConvergeRadialAttackOnAim",
    "Arcane Sculptor": "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/AbilityEfficiencyOnAbilityObjectCreation",
    "Melee Assimilation": "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/HeavyAttackDamageAndShieldOnShieldBreak",
    "Secondary Cryogenic": "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/SecondaryColdOnPuncture",
};
const parts: Record<string, string> = {
    SiriusOrionChassisComponent: "SiriusOrionChassisBlueprint",
    SiriusOrionHelmetComponent: "SiriusOrionHelmetBlueprint",
    SiriusOrionSystemsComponent: "SiriusOrionSystemsBlueprint",
};

/** The mission awards blueprints. Same-name component outputs must not inherit
 * their blueprint's drop. Remove a mistaken alias only when its official
 * blueprint counterpart is present in the same mission. */
export function reconcileConstellationMissionRoutes(routes: AcquisitionRoute[]): AcquisitionRoute[] {
    const official = (route: AcquisitionRoute) => route.evidence.some(e => e.source === "official" && e.recordKey === "Missions");
    const evidence = { source: "official" as const, dataset: "Warframe Update 43: Jade Shadows: Constellations",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-0-0",
        field: "Quest unlocks Uranus Proxima and its two Railjack missions", confidence: "verified" as const };
    return routes.filter(route => {
        if (!missions.has(route.sourceId) || !route.rewardAlias.value.endsWith(" Blueprint")) return true;
        const path = route.rewardItemId.split("/").pop()!;
        const blueprint = parts[path];
        if (!blueprint) return true;
        const target = route.rewardItemId.slice(0, -path.length) + blueprint;
        return !routes.some(other => other.sourceId === route.sourceId && other.rewardItemId === target && official(other));
    }).map(route => {
        const arcane = arcanes[route.rewardAlias.value] === route.rewardItemId;
        if (!missions.has(route.sourceId) || route.sourceKind !== "mission"
            || route.context.gameMode !== "Skirmish" || (!official(route) && !arcane)) return route;
        return { ...route, context: { ...route.context, locationLabel: route.sourceId === "data:node/uranus/scorias-angel" ? "Uranus Proxima - Scoria's Angel (Skirmish)" : "Uranus Proxima - The Kuva Wytch (Skirmish)", stageLabel: "Complete the Railjack mission" }, quantityMin: 1, quantityMax: 1, ...(arcane ? { chance: { kind: "unknown" as const, reason: "The mission guarantees one of four Arcanes; individual weights are not published in the cited notes." } } : {}), inputDisposition: "none" as const, inputs: [],
            costsDisposition: "none" as const, costs: [], availability: "available" as const,
            prerequisitesDisposition: "partially-known" as const,
            prerequisites: [...route.prerequisites.filter(gate => gate.id !== PR.JADE_SHADOWS_CONSTELLATIONS),
                sourcePrerequisiteGate(PR.JADE_SHADOWS_CONSTELLATIONS)],
            evidence: [...route.evidence, evidence] };
    });
}


/** Base mission payouts and targeting rewards are separate opportunities. */
export function buildConstellationTalentRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const rewards = [
        { id: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", name: "Crimson Talent",
            source: "data:node/uranus/scorias-angel", mission: "Scoria's Angel", stage: "Ramsled targeting" },
        { id: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor", name: "Emerald Talent",
            source: "data:node/uranus/the-kuva-wytch", mission: "The Kuva Wytch", stage: "Orowyrm targeting" },
    ];
    return rewards.flatMap(reward => {
        if (!catalog[reward.id]) throw new Error("Missing Talent identity: " + reward.id);
        const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + reward.name,
            sourceUrl: "https://wiki.warframe.com/w/" + reward.name.replace(" ", "_"),
            field: "Mission completion and targeting rewards", confidence: "verified" as const };
        const official = { source: "official" as const, dataset: "Warframe Update 43: Jade Shadows: Constellations",
            sourceUrl: "https://www.warframe.com/en/patch-notes/pc/43-0-0",
            field: "Mission rewards and targeting stage", confidence: "verified" as const };
        return ["Normal", "Steel Path", "Targeting"].map(mode => {
            const targeting = mode === "Targeting";
            return {
                id: "route:constellation-talent/" + reward.name.replace(" ", "-") + "/" + mode.replace(" ", "-"),
                rewardItemId: reward.id, sourceId: reward.source, sourceKind: "mission" as const,
                rewardAlias: { value: reward.name, scope: "exact-source" as const, sourceDataset: wiki.dataset,
                    rationale: "The named Talent is awarded by this Railjack mission.", evidence: wiki },
                context: { nodeId: reward.source, gameMode: "Skirmish", isEvent: false,
                    locationLabel: "Uranus Proxima - " + reward.mission, variant: targeting ? reward.stage : "Mission completion",
                    ...(!targeting && mode === "Steel Path" ? { difficulty: "Steel Path" } : {}),
                    stageLabel: targeting ? "Additional rewards depend on targeting success" : "Complete the Railjack mission" },
                quantityMin: targeting ? null : mode === "Steel Path" ? 18 : 12,
                quantityMax: targeting ? null : mode === "Steel Path" ? 22 : 16,
                chance: targeting ? { kind: "unknown" as const, reason: "Additional rewards depend on targeting success; exact payout is unestablished." }
                    : { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
                inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
                prerequisitesDisposition: "partially-known" as const, prerequisites: [{ kind: "quest" as const, id: PR.JADE_SHADOWS_CONSTELLATIONS }],
                availability: "available" as const, evidence: [wiki, official],
            } satisfies AcquisitionRoute;
        });
    });
}
