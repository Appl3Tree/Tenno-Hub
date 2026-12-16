import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type Gate = AcquisitionRoute["prerequisites"][number];

/** Source access gates apply to every route from that exact source. */
export function sourcePrerequisiteGate(id: string): Gate {
    const mastery = id.match(/^mastery_rank_(\d+)$/);
    if (mastery) return { kind: "mastery", id, minimum: Number(mastery[1]) };
    if (id.startsWith("quest_")) return { kind: "quest", id };
    if (id.startsWith("node_") || id.startsWith("junction_")) return { kind: "node", id };
    if (id.startsWith("syndicate_")) return { kind: "syndicate-rank", id };
    if (/steel.?path/i.test(id)) return { kind: "steel-path", id };
    return { kind: "other", id };
}

export function inheritFarmingSourcePrerequisites(
    route: Pick<AcquisitionRoute, "prerequisites" | "prerequisitesDisposition">,
    source?: { prereqIds?: string[] },
): Pick<AcquisitionRoute, "prerequisites" | "prerequisitesDisposition"> {
    const gates = new Map(route.prerequisites.map((gate) => [gate.id, gate]));
    for (const id of source?.prereqIds ?? []) {
        if (!gates.has(id)) gates.set(id, sourcePrerequisiteGate(id));
    }
    const prerequisites = [...gates.values()].sort((a, b) => a.id.localeCompare(b.id));
    const disposition = route.prerequisitesDisposition;
    // A source gate establishes a necessary condition, not a complete list of
    // route-specific conditions. Preserve complete evidence when it exists.
    const prerequisitesDisposition = prerequisites.length === 0 ? disposition
        : disposition === "known" || disposition === "none" ? "known" : "partially-known";
    return { prerequisites, prerequisitesDisposition };
}
