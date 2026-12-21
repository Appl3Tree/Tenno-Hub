import type { Inventory } from "../../domain/types";
import type { UserGoalV1 } from "../../domain/models/userState";
import type { ModEntry } from "../../domain/catalog/modCatalog";
import type { ArcaneEntry } from "../../domain/catalog/arcaneCatalog";

export interface MissingModsGoalEntry {
    catalogId: string;
    name: string;
    kind: "mod" | "arcane";
}

export interface MissingModsGoalInput {
    slots?: Array<ModEntry | null | undefined>;
    exilusMod?: ModEntry | null;
    stanceMod?: ModEntry | null;
    arcane?: ArcaneEntry | null;
    inventory: Pick<Inventory, "counts" | "modRanks" | "arcaneRanks" | "arcaneRankCounts" | "arcaneUnknownRankCounts">;
    goals?: Array<Pick<UserGoalV1, "catalogId" | "type" | "isActive">>;
}

function modCatalogId(mod: ModEntry): string {
    return mod.uniqueName.startsWith("mods:") ? mod.uniqueName : `mods:${mod.uniqueName}`;
}

function arcaneCatalogId(arcane: ArcaneEntry): string {
    return arcane.uniqueName.startsWith("mods:") ? arcane.uniqueName : `mods:${arcane.uniqueName}`;
}

function ownedCountFast(
    catalogId: string,
    uniqueName: string,
    inventory: MissingModsGoalInput["inventory"],
): number {
    const counts = inventory.counts ?? {};
    const direct = Number(counts[catalogId] ?? counts[uniqueName] ?? counts[`items:${uniqueName}`] ?? 0);
    return Number.isFinite(direct) ? Math.max(0, Math.floor(direct)) : 0;
}

/**
 * Returns distinct slotted build entries that are neither owned nor active goals.
 * The helper deliberately accepts catalog entries rather than builder state so it
 * remains deterministic and easy to use from tests or future import surfaces.
 */
export function getMissingModsGoalEntries(input: MissingModsGoalInput): MissingModsGoalEntry[] {
    const activeGoals = new Set(
        (input.goals ?? [])
            .filter((goal) => goal.isActive !== false)
            .map((goal) => `${goal.type}:${String(goal.catalogId)}`),
    );
    const seen = new Set<string>();
    const result: MissingModsGoalEntry[] = [];
    const inventory = input.inventory;

    const addMod = (mod: ModEntry | null | undefined) => {
        if (!mod || mod.compatBucket === "Riven") return;
        const catalogId = modCatalogId(mod);
        const identity = `mod:${catalogId}`;
        if (seen.has(identity) || activeGoals.has(identity)) return;
        seen.add(identity);
        const modRank = Number(inventory.modRanks?.[mod.uniqueName] ?? inventory.modRanks?.[catalogId] ?? 0);
        const owned = ownedCountFast(catalogId, mod.uniqueName, inventory) > 0 || modRank > 0;
        if (!owned) result.push({ catalogId, name: mod.name, kind: "mod" });
    };

    for (const mod of input.slots ?? []) addMod(mod);
    addMod(input.exilusMod);
    addMod(input.stanceMod);

    if (input.arcane) {
        const arcane = input.arcane;
        const catalogId = arcaneCatalogId(arcane);
        const identity = `arcane:${catalogId}`;
        if (!seen.has(identity) && !activeGoals.has(identity)) {
            seen.add(identity);
            const owned =
                ownedCountFast(catalogId, arcane.uniqueName, inventory) > 0 ||
                Object.values(inventory.arcaneRanks?.[arcane.uniqueName] ?? inventory.arcaneRanks?.[catalogId] ?? {}).some((rank) => Number(rank) > 0) ||
                Object.values(inventory.arcaneRankCounts?.[arcane.uniqueName] ?? inventory.arcaneRankCounts?.[catalogId] ?? {}).some((rank) => Number(rank) > 0) ||
                Number(inventory.arcaneUnknownRankCounts?.[arcane.uniqueName] ?? inventory.arcaneUnknownRankCounts?.[catalogId] ?? 0) > 0;
            if (!owned) result.push({ catalogId, name: arcane.name, kind: "arcane" });
        }
    }

    return result;
}

export const computeMissingModsGoalEntries = getMissingModsGoalEntries;
