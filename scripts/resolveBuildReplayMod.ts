import type { ModEntry } from "../src/domain/catalog/modCatalog";

/** Resolve a saved mod without silently substituting a training variant. */
export function resolveBuildReplayMod(
    pool: readonly ModEntry[],
    name: string,
    rank: number,
    uniqueName?: string,
): ModEntry {
    const matches = pool.filter((mod) => uniqueName
        ? mod.uniqueName === uniqueName
        : mod.name.toLowerCase() === name.toLowerCase());
    const valid = matches.filter((mod) => Number.isInteger(rank) && rank >= 0 && rank <= mod.fusionLimit);
    const standard = valid.filter((mod) => !/\/(beginner|intermediate)\/|(?:Beginner|Intermediate)$/i.test(mod.path));
    const candidates = standard.length ? standard : valid;
    const distinct = [...new Map(candidates.map((mod) => [mod.uniqueName, mod])).values()];
    if (distinct.length !== 1) {
        throw new Error(`Cannot uniquely resolve ${name} R${rank} (${distinct.length} candidates). Supply its uniqueName.`);
    }
    return distinct[0]!;
}
