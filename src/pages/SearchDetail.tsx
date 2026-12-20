import { isTimedBoosterEffectId } from "../domain/items/timedBoosterEffects";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import type { ReactNode } from "react";
import blueprintTemplateUrl from "../assets/templates/Blueprint.webp";
import blueprintChassisUrl from "../assets/templates/240px-Chassis.png";
import blueprintNeuropticsUrl from "../assets/templates/240px-Neuroptics.png";
import blueprintSystemsUrl from "../assets/templates/240px-Systems.png";
import { WorkspaceAction, WorkspaceHero, WorkspaceSection, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { GroupedSourceList } from "../components/sources/GroupedSourceList";
import {
    classifySourceFamilyFromCatalog,
    classifySourceFamilyFromDropLocation,
    extractInlinePriceMeta,
    type GroupedSourceEntry,
} from "../components/sources/groupedSourceHelpers";
import { getAcquisitionByCatalogId } from "../catalog/items/itemAcquisition";
import { getAdversaryBlueprintWrapperInfo } from "../domain/catalog/adversaryBlueprintWrappers";
import { getItemRequirements } from "../catalog/items/itemRequirements";
import { SOURCE_INDEX } from "../catalog/sources/sourceCatalog";
import { getSyndicateVendorPrice, parseSyndicateVendorLabel } from "../catalog/sources/syndicateVendorPricing";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import { getWeaponCatalog, type WeaponAttack, type WeaponDamage, type WeaponEntry } from "../domain/catalog/weaponCatalog";
import { useTrackerStore } from "../store/store";
import { formatSourceDisplayLabel } from "../utils/sourceLabels";
import { getHighestOwnedArcaneRankWithFallback } from "../domain/logic/arcaneInventory";
import { getModRankInventorySnapshot } from "../domain/logic/modInventory";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../domain/logic/sharedRequirementCatalog";
import { useWorldStateData } from "../lib/useWorldStateData";
import type { VaultTrader } from "../lib/worldStateCache";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import type {
  RequirementItemNeed,
  RequirementPlanNode,
} from "../domain/logic/sharedRequirementEngine";
import ModRankInventoryEditor from "../components/ModRankInventoryEditor";
import { CURRENT_RIVEN_STAT_MULTIPLIER } from "../domain/rivens";
import {
    buildSearchDetailHash,
    buildSearchDetailHref,
    ensureGlobalSearchMeta,
    getCatalogIdForPath,
    getSearchDetailRefForCatalogId,
    getSearchEntity,
    getSearchEntityData,
    getSearchEntityImageUrl,
    getSearchEntityWikiUrl,
    type SearchDetailRef,
    type SearchEntityRecord,
} from "../domain/search/globalSearch";
import { getLoadedInventoryMeta } from "../domain/catalog/inventoryMetaLoader";
import { loadEntityDetail, type EntityDetail } from "../domain/catalog/entityDetailsLoader";

type DropEntry = {
    chance: number;
    location: string;
    rarity?: string;
    type?: string;
};

type DetailMetaStat = {
    label: string;
    value: string;
};

type WeaponStatRow = {
    label: string;
    value: string;
    hint?: string;
};

type CraftingNode = {
    catalogId: string;
    name: string;
    count: number;
    owned: number;
    inventoryQuantity: number;
    pending: number;
    planned: number;
    remaining: number;
    inventoryRecorded: boolean;
    status: string;
    acquisitionSources: Array<{ label: string; group: string; state: string; availability?: string; missingPrereqs?: string[] }>;
    children: CraftingNode[];
};

type CraftedWithEntry = {
    catalogId: string;
    name: string;
    count: number;
    maxCount: number;
    usage: string[];
};

type StepperControlProps = {
    label: string;
    value: string | number;
    onDecrease: () => void;
    onIncrease: () => void;
    decreaseDisabled?: boolean;
    increaseDisabled?: boolean;
    hint?: string;
};

const EMPTY_MOD_RANKS: Record<string, number> = {};
const EMPTY_MOD_RANK_COUNTS: Record<string, Record<string, number>> = {};
const EMPTY_MOD_UNKNOWN_RANK_COUNTS: Record<string, number> = {};
const EMPTY_ARCANE_RANKS: Record<string, Record<string, number>> = {};
const EMPTY_MASTERY: Record<string, boolean> = {};
const EMPTY_PREREQS: Record<string, boolean> = {};
const EMPTY_SYNDICATES: never[] = [];
const EMPTY_NODE_COMPLETIONS: Record<string, boolean> = {};
const EMPTY_INTRINSICS: Record<string, number> = {};
const EMPTY_GOALS: never[] = [];

const _statusImgs = import.meta.glob<string>("../assets/statuses/*.png", {
    eager: true,
    import: "default",
});
const STATUS_IMG: Record<string, string> = {};
for (const [path, url] of Object.entries(_statusImgs)) {
    const name = path.split("/").pop()!.replace(".png", "").toLowerCase();
    STATUS_IMG[name] = url;
}
const DT_TO_IMG: Record<string, string> = {
    dt_corrosive_color: "essentialcorrosiveglyph",
    dt_corrosive: "essentialcorrosiveglyph",
    dt_electricity_color: "electricmodbundleicon",
    dt_electricity: "electricmodbundleicon",
    dt_explosion_color: "essentialblastglyph",
    dt_explosion: "essentialblastglyph",
    dt_fire_color: "heatmodbundleicon",
    dt_fire: "heatmodbundleicon",
    dt_freeze_color: "coldmodbundleicon",
    dt_freeze: "coldmodbundleicon",
    dt_gas_color: "essentialgasglyph",
    dt_gas: "essentialgasglyph",
    dt_impact_color: "essentialimpactglyph",
    dt_magnetic_color: "essentialmagneticglyph",
    dt_magnetic: "essentialmagneticglyph",
    dt_poison_color: "toxinmodbundleicon",
    dt_poison: "toxinmodbundleicon",
    dt_puncture_color: "essentialpunctureglyph",
    dt_radiant_color: "essentialradiationglyph",
    dt_radiation_color: "essentialradiationglyph",
    dt_radiation: "essentialradiationglyph",
    dt_sentient_color: "essentialtauglyph",
    dt_sentient: "essentialtauglyph",
    dt_slash_color: "essentialslashglyph",
    dt_slash: "essentialslashglyph",
    dt_viral_color: "essentialviralglyph",
    dt_viral: "essentialviralglyph",
};

function titleCase(value: string): string {
    return value
        .split(/[\s/_-]+/g)
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(" ");
}

function compactLabel(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

function formatNumber(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return "—";
    return value.toLocaleString();
}

function formatDecimal(value: number | null | undefined, digits = 2): string {
    if (value == null || !Number.isFinite(value)) return "—";
    return value.toLocaleString(undefined, {
        minimumFractionDigits: 0,
        maximumFractionDigits: digits,
    });
}

function formatBool(value: boolean | null | undefined): string {
    if (value == null) return "—";
    return value ? "Yes" : "No";
}

function formatDate(value: unknown): string {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : "—";
}

function formatDropPercent(value: number): string {
    return `${value.toFixed(2)}%`;
}

function formatCompactPercent(value: number | null | undefined, digits = 1): string {
    if (value == null || !Number.isFinite(value)) return "—";
    return `${(value * 100).toFixed(digits)}%`;
}

function formatPolarity(value: unknown): string {
    return typeof value === "string" && value.trim() ? titleCase(value) : "—";
}

function buildWikiUrl(name: string, anchor?: string): string {
    const slug = name.trim().replace(/\s+/g, "_");
    return `https://wiki.warframe.com/w/${encodeURIComponent(slug)}${anchor ? `#${anchor}` : ""}`;
}

function getKnownMarketMeta(entry: SearchEntityRecord | null, rawData: unknown, sourceId: string): string | null {
    if (sourceId === "data:market/credits") {
        const marketCost = typeof entry?.marketCost === "number" ? entry.marketCost : null;
        if (marketCost && Number.isFinite(marketCost) && marketCost > 0) return `${marketCost.toLocaleString()} Credits`;
    }

    if (sourceId === "data:market/platinum" && rawData && typeof rawData === "object") {
        const premium = Number((rawData as Record<string, unknown>).PremiumPrice ?? 0);
        if (Number.isFinite(premium) && premium > 0) return `${premium.toLocaleString()} Platinum`;
    }

    return null;
}

function getCatalogSourceMeta(entry: SearchEntityRecord | null, rawData: unknown, sourceId: string, label: string): string | null {
    const syndicateStanding =
        entry?.name && label.toLowerCase().startsWith("syndicate vendor:")
            ? getSyndicateVendorPrice(entry.name, label)
            : null;
    if (syndicateStanding != null) return `${syndicateStanding.toLocaleString()} Standing`;
    return getKnownMarketMeta(entry, rawData, sourceId) ?? extractInlinePriceMeta(label);
}

function displayMagazineValue(weapon: WeaponEntry, magazineSize: number): string {
    return weapon.hasExplicitMagazineSize ? formatDecimal(magazineSize, 0) : "∞";
}

function cleanCatalogSubtitle(value: string): string {
    return compactLabel(value.replace(/\s*·\s*/g, " · "));
}

function splitCatalogSubtitle(value: string): string[] {
    return cleanCatalogSubtitle(value)
        .split("·")
        .map((part) => compactLabel(part))
        .filter(Boolean);
}

function buildSupportingDescription(entitySubtitle: string, description: unknown): string {
    if (typeof description === "string" && description.trim()) return description.trim();
    const parts = splitCatalogSubtitle(entitySubtitle);
    return parts.length > 0 ? parts.join(" · ") : "Catalog entry";
}

function isBlueprintName(name: string | null | undefined): boolean {
    return typeof name === "string" && name.trim().toLowerCase().endsWith(" blueprint");
}

function getBlueprintOverlayImage(name: string | null | undefined, fallbackImageUrl: string | null): string | null {
    const normalized = typeof name === "string" ? name.trim().toLowerCase() : "";
    if (!normalized) return fallbackImageUrl;
    if (normalized.includes("chassis blueprint")) return blueprintChassisUrl;
    if (normalized.includes("systems blueprint")) return blueprintSystemsUrl;
    if (normalized.includes("neuroptics blueprint")) return blueprintNeuropticsUrl;
    return fallbackImageUrl;
}

function renderCodexText(text: string): ReactNode {
    const cleaned = text
        .replace(/\\n/g, "\n")
        .replace(/<LINE_SEPARATOR>/g, " · ")
        .replace(/<LOWER_IS_BETTER>/g, "")
        .replace(/<[A-Z_]+_SECONDARY_COLOR>/g, "")
        .replace(/<\/[A-Z_]+_SECONDARY_COLOR>/g, "")
        .replace(new RegExp("<(?!DT_)[A-Z_/]+>", "g"), "");

    const parts = cleaned.split(/(<DT_[A-Z_]+>|\|[A-Z_0-9]+\||\n)/);
    if (parts.length === 1) return cleaned;

    const nodes: ReactNode[] = [];
    for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        if (!part) continue;
        if (part === "\n") {
            nodes.push(<br key={i} />);
            continue;
        }
        if (part.startsWith("<DT_") && part.endsWith(">")) {
            const key = part.slice(1, -1).toLowerCase();
            const imgName = DT_TO_IMG[key];
            const imgUrl = imgName ? STATUS_IMG[imgName] : null;
            const alt = key.replace("dt_", "").replace(/_color$/, "").replace(/_/g, " ");
            if (imgUrl) {
                nodes.push(
                    <img
                        key={i}
                        src={imgUrl}
                        alt={alt}
                        title={titleCase(alt)}
                        className="mx-0.5 inline h-4 w-4 rounded-sm object-contain align-[-0.15em]"
                    />,
                );
                continue;
            }
            nodes.push(titleCase(alt));
            continue;
        }
        if (part.startsWith("|") && part.endsWith("|")) {
            continue;
        }
        nodes.push(part);
    }

    return <>{nodes}</>;
}

function getSourceGroup(label: string): string {
    const normalized = label.toLowerCase();
    if (normalized.includes("rotation")) return "Drop Rotation";
    if (normalized.includes("sanctuary") || normalized.includes("conclave") || normalized.includes("sortie")) return "Activity";
    if (normalized.includes("market")) return "Market";
    if (normalized.includes("vendor") || normalized.includes("syndicate")) return "Vendor";
    if (normalized.includes("relic")) return "Relic";
    return "Source";
}

function asDrops(value: unknown): DropEntry[] {
    if (!Array.isArray(value)) return [];
    const parsed = value
        .map((entry): DropEntry | null => {
            if (!entry || typeof entry !== "object") return null;
            const item = entry as Record<string, unknown>;
            const location = typeof item.location === "string" ? item.location.trim() : "";
            const chance = typeof item.chance === "number" ? item.chance : Number(item.chance);
            if (!location || !Number.isFinite(chance)) return null;
            return {
                location,
                chance,
                rarity: typeof item.rarity === "string" ? item.rarity : undefined,
                type: typeof item.type === "string" ? item.type : undefined,
            };
        })
        .filter((entry): entry is DropEntry => entry !== null);

    return parsed.sort((a, b) => b.chance - a.chance).slice(0, 12);
}

function statLinesFor(entry: SearchEntityRecord | null): string[] {
    if (!entry || !Array.isArray(entry.levelStats) || entry.levelStats.length === 0) return [];
    const lastRank = entry.levelStats[entry.levelStats.length - 1];
    if (!lastRank || typeof lastRank !== "object") return [];
    const stats = (lastRank as { stats?: unknown }).stats;
    if (!Array.isArray(stats)) return [];
    return stats.filter((line): line is string => typeof line === "string" && line.trim().length > 0).slice(0, 10);
}

const DAMAGE_TYPE_ORDER: Array<keyof WeaponDamage> = [
    "impact",
    "puncture",
    "slash",
    "heat",
    "cold",
    "electricity",
    "toxin",
    "blast",
    "radiation",
    "gas",
    "magnetic",
    "viral",
    "corrosive",
    "void",
    "tau",
    "true",
];

function getWeaponStatRows(weapon: WeaponEntry): WeaponStatRow[] {
    return [
        { label: "Category", value: weapon.category },
        { label: "Weapon Type", value: weapon.weaponType || "—" },
        { label: "Mod Family", value: weapon.modCompat },
        { label: "Trigger", value: weapon.trigger || "—" },
        { label: weapon.category === "Melee" || weapon.category === "Arch-Melee" ? "Attack Speed" : "Fire Rate", value: `${formatDecimal(weapon.fireRate)}/s` },
        { label: "Crit Chance", value: formatCompactPercent(weapon.critChance) },
        { label: "Crit Multiplier", value: `${formatDecimal(weapon.critMultiplier)}x` },
        { label: "Status Chance", value: formatCompactPercent(weapon.statusChance) },
        { label: "Multishot", value: `${formatDecimal(weapon.multishot)}x` },
        { label: "Magazine", value: displayMagazineValue(weapon, weapon.magazineSize) },
        { label: "Reload", value: `${formatDecimal(weapon.reloadTime)}s` },
        { label: "Charge Time", value: weapon.chargeTime != null ? `${formatDecimal(weapon.chargeTime)}s` : "—" },
        { label: "Riven Stat Factor", value: `${CURRENT_RIVEN_STAT_MULTIPLIER.toFixed(2)}× (shared)` },
        { label: "Polarities", value: weapon.polarities.length > 0 ? weapon.polarities.map(titleCase).join(" · ") : "—" },
        { label: "Stance Family", value: weapon.stanceClasses?.length ? weapon.stanceClasses.join(" · ") : weapon.stanceClass ?? "—" },
        { label: "Overlevel", value: formatBool(weapon.canOverLevel) },
        { label: "Progenitor", value: formatBool(weapon.isProgenitorWeapon) },
        { label: "Attack Profiles", value: formatNumber(weapon.attacks.length) },
    ].filter((row) => row.value !== "—" || row.label === "Charge Time" || row.label === "Stance Family");
}

function getWeaponDamageRows(damage: WeaponDamage): Array<{ label: string; value: number; share: number }> {
    const total = damage.total > 0 ? damage.total : DAMAGE_TYPE_ORDER.reduce((sum, key) => sum + Number(damage[key] ?? 0), 0);
    return DAMAGE_TYPE_ORDER
        .map((key) => {
            const value = Number(damage[key] ?? 0);
            if (value <= 0) return null;
            return {
                label: key === "true" ? "True" : titleCase(key),
                value,
                share: total > 0 ? value / total : 0,
            };
        })
        .filter((row): row is { label: string; value: number; share: number } => row !== null)
        .sort((a, b) => b.value - a.value);
}

function getAttackStatRows(attack: WeaponAttack): WeaponStatRow[] {
    return [
        { label: "Speed", value: `${formatDecimal(attack.speed)}/s` },
        { label: "Crit Chance", value: formatCompactPercent(attack.critChance) },
        { label: "Crit Multiplier", value: `${formatDecimal(attack.critMultiplier)}x` },
        { label: "Status Chance", value: formatCompactPercent(attack.statusChance) },
        { label: "Charge Time", value: attack.chargeTime != null ? `${formatDecimal(attack.chargeTime)}s` : "—" },
        { label: "Damage", value: formatDecimal(attack.damageTotal, 2) },
    ].filter((row) => row.value !== "—" || row.label === "Charge Time");
}

function buildOverviewStats(args: {
    kind: SearchDetailRef["kind"];
    entitySubtitle: string;
    entry: SearchEntityRecord;
}): DetailMetaStat[] {
    const subtitleParts = splitCatalogSubtitle(args.entitySubtitle);
    const category = subtitleParts[0] ?? "Item";
    const specialization = subtitleParts.slice(1).join(" · ");
    const rarity = typeof args.entry.rarity === "string" && args.entry.rarity.trim() ? titleCase(args.entry.rarity) : "—";
    const compatibility = typeof args.entry.compatName === "string" && args.entry.compatName.trim() ? compactLabel(args.entry.compatName) : "—";
    const modSet = typeof args.entry.modSet === "string" && args.entry.modSet.trim() ? compactLabel(args.entry.modSet) : "—";
    const ducats = typeof args.entry.ducats === "number" ? formatNumber(args.entry.ducats) : "—";

    return [
        { label: "Category", value: category },
        ...(specialization ? [{ label: "Profile", value: specialization }] : []),
        ...(args.kind !== "item" && compatibility !== "—" ? [{ label: "Compatibility", value: compatibility }] : []),
        ...(rarity !== "—" ? [{ label: "Rarity", value: rarity }] : []),
        { label: "Release", value: formatDate(args.entry.releaseDate) },
        { label: "Tradable", value: formatBool(typeof args.entry.tradable === "boolean" ? args.entry.tradable : null) },
        { label: "Mastery Req", value: formatNumber(typeof args.entry.masteryReq === "number" ? args.entry.masteryReq : null) },
        { label: "Polarity", value: formatPolarity(args.entry.polarity) },
        { label: "Market Cost", value: formatNumber(typeof args.entry.marketCost === "number" ? args.entry.marketCost : null) },
        ...(ducats !== "—" ? [{ label: "Ducats", value: ducats }] : []),
        ...(modSet !== "—" ? [{ label: "Set", value: modSet }] : []),
    ].filter((item) => item.value !== "—" || item.label === "Tradable");
}

function getDisplayName(catalogId: string): string {
    return FULL_CATALOG.recordsById[catalogId as keyof typeof FULL_CATALOG.recordsById]?.displayName ?? catalogId;
}

function toCraftingNode(node: RequirementPlanNode, counts: Record<string, number>): CraftingNode {
    return {
        catalogId: node.itemId,
        name: node.name,
        count: node.requested,
        owned: node.owned,
        inventoryQuantity: Number(counts[node.itemId] ?? 0),
        pending: node.pending,
        planned: node.planned,
        remaining: node.remainingToPlan,
        inventoryRecorded: node.inventoryRecorded,
        status: node.status,
        acquisitionSources: node.sources.map((source) => ({
            label: source.label,
            group: getSourceGroup(source.label),
            state: source.state,
            availability: source.availability,
            ...(source.missingPrereqs ? { missingPrereqs: source.missingPrereqs } : {}),
        })),
        children: node.children.map((child) => toCraftingNode(child, counts)),
    };
}

function buildCraftingTree(
    catalogId: string,
    counts: Record<string, number>,
    credits: number,
    completedPrereqs: Record<string, boolean>,
    vaultTrader?: VaultTrader | null,
): CraftingNode[] {
    const recipePreferences = Object.fromEntries(Object.keys(getWfcdRequirementRecipes()).map((itemId) => [itemId, "craft" as const]));
    const record = FULL_CATALOG.recordsById[catalogId as keyof typeof FULL_CATALOG.recordsById];
    const isBlueprint = catalogId.toLowerCase().endsWith("blueprint") || (record?.displayName ?? "").toLowerCase().endsWith(" blueprint");
    const blueprintRequirements = isBlueprint ? getItemRequirements(catalogId as never) : [];
    const goals = isBlueprint
        ? blueprintRequirements.map((requirement, index) => ({
            id: `detail-blueprint-requirement-${index}`,
            type: "item",
            catalogId: String(requirement.catalogId),
            qty: requirement.count,
            isActive: true,
        }))
        : [{ id: "detail-crafting-tree", type: "item", catalogId, qty: 1, isActive: true }];
    if (!isBlueprint) recipePreferences[catalogId] = "craft";

    const plan = buildCatalogSharedRequirementPlan({
        goals,
        inventory: { counts, credits },
        completedPrereqs,
        vaultTrader,
        planPreferenceByItem: recipePreferences,
    });

    return isBlueprint
        ? plan.goals.map((goal) => toCraftingNode(goal.root, counts))
        : plan.goals[0]?.root.children.map((child) => toCraftingNode(child, counts)) ?? [];
}

const CRAFTED_WITH_CACHE = new Map<string, CraftedWithEntry[]>();

function computeCraftedWithEntries(catalogId: string): CraftedWithEntry[] {
    const cached = CRAFTED_WITH_CACHE.get(catalogId);
    if (cached) return cached;

    const displayableOutputs = new Set((FULL_CATALOG.displayableInventoryItemIds ?? []).map(String));
    const usesByOutput = new Map<string, { counts: number[]; usages: Set<string> }>();
    for (const recipes of Object.values(getWfcdRequirementRecipes())) {
        for (const recipe of recipes) {
            if (!displayableOutputs.has(recipe.outputItemId) || recipe.outputItemId === catalogId) continue;
            const matchingIngredients = recipe.ingredients.filter((ingredient) => ingredient.itemId === catalogId);
            const matchingBlueprints = recipe.blueprints.filter((blueprint) => blueprint.itemId === catalogId);
            if (matchingIngredients.length === 0 && matchingBlueprints.length === 0) continue;

            const use = usesByOutput.get(recipe.outputItemId) ?? { counts: [], usages: new Set<string>() };
            for (const ingredient of matchingIngredients) {
                use.counts.push(ingredient.count);
                use.usages.add("ingredient");
            }
            for (const blueprint of matchingBlueprints) {
                use.counts.push(blueprint.count);
                use.usages.add(blueprint.consumption === "consumed"
                    ? "consumed blueprint"
                    : blueprint.consumption === "reusable"
                        ? "reusable blueprint"
                        : "blueprint; consumption unknown");
            }
            usesByOutput.set(recipe.outputItemId, use);
        }
    }

    const entries = [...usesByOutput.entries()].map(([outputId, use]) => ({
        catalogId: outputId,
        name: getDisplayName(outputId),
        count: Math.min(...use.counts),
        maxCount: Math.max(...use.counts),
        usage: [...use.usages].sort(),
    }));

    entries.sort((a, b) => {
        if (a.name !== b.name) return a.name.localeCompare(b.name);
        return a.catalogId.localeCompare(b.catalogId);
    });

    CRAFTED_WITH_CACHE.set(catalogId, entries);
    return entries;
}

function craftingStatusLabel(status: string): string {
    switch (status) {
        case "complete": return "Ready";
        case "craftable-now": return "Craftable now";
        case "pending": return "In Foundry";
        case "missing-inputs": return "Missing inputs";
        case "progression-locked": return "Progression locked";
        case "unavailable": return "Unavailable";
        case "cycle": return "Recipe cycle";
        case "work-limit": return "Plan limit";
        default: return "Source unknown";
    }
}

function CraftingTreeNode(props: { node: CraftingNode; depth: number; onOpenDetail?: (catalogId: string) => void }) {
    const hasChildren = props.node.children.length > 0;
    const [expanded, setExpanded] = useState(props.depth < 1);
    const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(props.node.catalogId as never));
    const setCount = useTrackerStore((s) => s.setCount);

    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        {canOpenDetail && props.onOpenDetail ? (
                            <button
                                type="button"
                                onClick={() => props.onOpenDetail?.(props.node.catalogId)}
                                className="text-left text-sm font-medium text-[color:var(--wf-accent-primary)] underline decoration-transparent underline-offset-4 transition hover:decoration-current"
                            >
                                {props.node.name}
                            </button>
                        ) : (
                            <div className="text-sm font-medium text-[color:var(--wf-text-strong)]">{props.node.name}</div>
                        )}
                        {hasChildren ? (
                            <button
                                type="button"
                                onClick={() => setExpanded((value) => !value)}
                                className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)] transition hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                                aria-expanded={expanded}
                            >
                                {expanded ? "Hide components" : `Show components (${props.node.children.length})`}
                            </button>
                        ) : null}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                        <div className="text-xs text-[color:var(--wf-text-dim)]">
                            Need {props.node.count}
                            {props.node.inventoryRecorded ? ` · Owned ${props.node.inventoryQuantity}` : " · Inventory not recorded"}
                            {props.node.owned > 0 ? ` · Allocated ${props.node.owned}` : ""}
                            {props.node.pending > 0 ? ` · Pending ${props.node.pending}` : ""}
                            {props.node.planned > 0 ? ` · Planned ${props.node.planned}` : ""}
                        </div>
                        <div
                            className="flex items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <button
                                type="button"
                                className="flex h-8 w-8 items-center justify-center text-base text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35"
                                onClick={() => setCount(props.node.catalogId, Math.max(0, props.node.inventoryQuantity - 1))}
                                disabled={props.node.inventoryQuantity <= 0}
                                aria-label={`Decrease owned ${props.node.name}`}
                            >
                                -
                            </button>
                            <div className="min-w-[3rem] px-3 text-center text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                {props.node.inventoryQuantity}
                            </div>
                            <button
                                type="button"
                                className="flex h-8 w-8 items-center justify-center text-base text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                onClick={() => setCount(props.node.catalogId, props.node.inventoryQuantity + 1)}
                                aria-label={`Increase owned ${props.node.name}`}
                            >
                                +
                            </button>
                        </div>
                    </div>
                    <div className="mt-3"><ItemAcquisitionMethods catalogId={props.node.catalogId} /></div>
                </div>
                <div
                    className={[
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]",
                        props.node.status === "complete" || props.node.status === "craftable-now"
                            ? "bg-emerald-500/10 text-emerald-300"
                            : props.node.status === "pending"
                                ? "bg-sky-500/10 text-sky-200"
                                : "bg-amber-500/10 text-amber-200",
                    ].join(" ")}
                >
                    {craftingStatusLabel(props.node.status)}
                </div>
            </div>
            {hasChildren && expanded ? (
                <div className="mt-3 ml-4 space-y-3 border-l border-[color:var(--wf-border-subtle)] pl-4">
                    {props.node.children.map((child) => (
                        <CraftingTreeNode key={`${child.catalogId}-${props.depth + 1}`} node={child} depth={props.depth + 1} onOpenDetail={props.onOpenDetail} />
                    ))}
                </div>
            ) : null}
        </div>
    );
}

function CraftingTreeList(props: { nodes: CraftingNode[]; depth?: number; onOpenDetail?: (catalogId: string) => void }) {
    const depth = props.depth ?? 0;
    if (props.nodes.length === 0) return null;

    return (
        <div className={depth === 0 ? "space-y-3" : "ml-4 space-y-3 border-l border-[color:var(--wf-border-subtle)] pl-4"}>
            {props.nodes.map((node) => (
                <CraftingTreeNode key={`${node.catalogId}-${depth}`} node={node} depth={depth} onOpenDetail={props.onOpenDetail} />
            ))}
        </div>
    );
}

function StepperControl(props: StepperControlProps) {
    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">{props.label}</div>
                    {props.hint ? <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{props.hint}</div> : null}
                </div>
                <div className="flex items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                    <button
                        type="button"
                        className="flex h-10 w-10 items-center justify-center text-lg text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35"
                        onClick={props.onDecrease}
                        disabled={props.decreaseDisabled}
                    >
                        −
                    </button>
                    <div className="flex min-w-[3.5rem] items-center justify-center border-x border-[color:var(--wf-border-subtle)] px-3 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        {props.value}
                    </div>
                    <button
                        type="button"
                        className="flex h-10 w-10 items-center justify-center text-lg text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35"
                        onClick={props.onIncrease}
                        disabled={props.increaseDisabled}
                    >
                        +
                    </button>
                </div>
            </div>
        </div>
    );
}

export default function SearchDetail(props: {
    detailRef: SearchDetailRef | null;
    onClose?: () => void;
    onNavigate?: (ref: SearchDetailRef) => void;
    canGoBack?: boolean;
    onBack?: () => void;
    mode?: "page" | "panel";
}) {
    const worldState = useWorldStateData();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
    const setCount = useTrackerStore((s) => s.setCount);
    const setModCount = useTrackerStore((s) => s.setModCount);
    const setModRankInventory = useTrackerStore((s) => s.setModRankInventory);
    const setArcaneRankInventory = useTrackerStore((s) => s.setArcaneRankInventory);
    const counts = useTrackerStore((s) => s.state.inventory.counts);
    const inventoryCredits = useTrackerStore((s) => s.state.inventory.credits ?? 0);
    const inventoryArcaneRanks = useTrackerStore((s) => s.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
    const goals = useTrackerStore((s) => s.state.goals ?? EMPTY_GOALS);
    const modRanks = useTrackerStore((s) => s.state.inventory.modRanks ?? EMPTY_MOD_RANKS);
    const modRankCounts = useTrackerStore((s) => s.state.inventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS);
    const modUnknownRankCounts = useTrackerStore((s) => s.state.inventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
    const arcaneRanks = useTrackerStore((s) => s.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
    const arcaneRankCounts = useTrackerStore((s) => s.state.inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANKS);
    const arcaneUnknownRankCounts = useTrackerStore((s) => s.state.inventory.arcaneUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
    const mastered = useTrackerStore((s) => s.state.mastery.mastered ?? EMPTY_MASTERY);
    const baseCompletedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_PREREQS);
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETIONS);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);
    const completedPrereqs = useMemo(
        () => deriveCompletedMap(baseCompletedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, counts ?? {}),
        [baseCompletedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, counts],
    );
    const activeGoalPlan = useMemo(() => buildCatalogSharedRequirementPlan({
        goals: (goals ?? [])
            .filter((goal) => goal && (goal.type === "item" || goal.type === "mod" || goal.type === "arcane"))
            .map((goal) => ({
                id: goal.id,
                type: goal.type,
                catalogId: String(goal.catalogId),
                qty: goal.qty,
                isActive: goal.isActive,
            })),
        inventory: { counts: counts ?? {}, credits: inventoryCredits, arcaneRanks: inventoryArcaneRanks },
        completedPrereqs,
        vaultTrader: worldState?.vaultTrader,
    }), [goals, counts, inventoryCredits, inventoryArcaneRanks, completedPrereqs, worldState?.vaultTrader]);
    const activeRequirementById = useMemo(() => {
        const goalNameById = new Map(activeGoalPlan.goals.map((goal) => [goal.goalId, goal.root.name]));
        const byItemId = new Map<string, { need: RequirementItemNeed; goalNames: string[] }>();
        for (const need of activeGoalPlan.itemNeeds) {
            byItemId.set(need.itemId, {
                need,
                goalNames: need.goalIds.map((goalId) => goalNameById.get(goalId) ?? goalId),
            });
        }
        return byItemId;
    }, [activeGoalPlan]);
    const detailRef = props.detailRef;
    const mode = props.mode ?? "page";

    const [inventoryMeta, setInventoryMeta] = useState(() => getLoadedInventoryMeta());
    useEffect(() => {
        if (inventoryMeta) return;
        let cancelled = false;
        void ensureGlobalSearchMeta().then((loaded) => {
            if (!cancelled && loaded) setInventoryMeta(getLoadedInventoryMeta());
        });
        return () => {
            cancelled = true;
        };
    }, [inventoryMeta]);
    const entity = useMemo(() => (detailRef ? getSearchEntity(detailRef, inventoryMeta) : null), [detailRef, inventoryMeta]);
    const baseEntry = useMemo(() => (detailRef ? getSearchEntityData(detailRef, inventoryMeta) : null), [detailRef, inventoryMeta]);
    const [lazyDetail, setLazyDetail] = useState<EntityDetail | null>(null);
    useEffect(() => {
        if (!detailRef?.id) return;
        let cancelled = false;
        void loadEntityDetail(detailRef.id).then((detail) => {
            if (!cancelled) setLazyDetail(detail);
        });
        return () => {
            cancelled = true;
        };
    }, [detailRef?.id]);
    const entry = useMemo<SearchEntityRecord | null>(() => {
        if (!baseEntry) return lazyDetail;
        if (!lazyDetail || lazyDetail.uniqueName !== detailRef?.id) return baseEntry;
        return { ...baseEntry, ...lazyDetail };
    }, [baseEntry, detailRef?.id, lazyDetail]);
    const rawLotusData = useMemo(() => {
        if (!entry || typeof entry !== "object") return null;
        const data = (entry as Record<string, unknown>).data;
        return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
    }, [entry]);
    const weapon = useMemo(() => {
        if (!detailRef || detailRef.kind !== "item") return null;
        return getWeaponCatalog().find((candidate) => candidate.uniqueName === detailRef.id) ?? null;
    }, [detailRef]);
    const catalogId = useMemo(() => (detailRef ? getCatalogIdForPath(detailRef.id) : null), [detailRef]);
    const isAppliedEffect = isTimedBoosterEffectId(catalogId);
    const adversaryWrapper = useMemo(() => (catalogId ? getAdversaryBlueprintWrapperInfo(catalogId) : null), [catalogId]);
    const acquisition = useMemo(() => (catalogId ? getAcquisitionByCatalogId(catalogId) : null), [catalogId]);
    const drops = useMemo(() => asDrops(entry?.drops), [entry]);
    const sourceEntries = useMemo<GroupedSourceEntry[]>(() => {
        const catalogEntries: GroupedSourceEntry[] = (acquisition?.sources ?? [])
            .filter((sourceId) => sourceId !== "data:crafting")
            .map((sourceId) => {
                const label = formatSourceDisplayLabel(SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX]?.label ?? sourceId);
                const syndicateVendor = parseSyndicateVendorLabel(label);
                return {
                    id: `catalog:${sourceId}`,
                    family: classifySourceFamilyFromCatalog(sourceId, label),
                    dedupeKey: syndicateVendor?.vendorName ? `vendor:${syndicateVendor.vendorName}` : undefined,
                    title: syndicateVendor?.vendorName ?? label,
                    subtitle: syndicateVendor?.rankName
                        ? `Rank ${syndicateVendor.rankNumber ?? "?"} · ${syndicateVendor.rankName}`
                        : undefined,
                    meta: getCatalogSourceMeta(entry, rawLotusData, sourceId, label) ?? undefined,
                };
            });

        const dropEntries: GroupedSourceEntry[] = drops.map((drop) => {
            const rarity = drop.rarity ?? drop.type ?? null;
            return {
                id: `drop:${drop.location}:${drop.chance}`,
                family: classifySourceFamilyFromDropLocation(drop.location),
                title: drop.location,
                meta: extractInlinePriceMeta(drop.location) ?? formatDropPercent(drop.chance),
                href: buildWikiUrl(drop.location, "Farming_Locations"),
                badges: rarity ? [{ label: rarity, tone: "neutral" }] : [],
            };
        });

        const seen = new Set<string>();
        return [...catalogEntries, ...dropEntries].filter((entry) => {
            const key = `${entry.family}:${entry.title}:${entry.meta ?? ""}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }, [acquisition?.sources, drops, entry, rawLotusData]);
    const stats = useMemo(() => statLinesFor(entry), [entry]);
    const weaponStats = useMemo(() => (weapon ? getWeaponStatRows(weapon) : []), [weapon]);
    const weaponDamageRows = useMemo(() => (weapon ? getWeaponDamageRows(weapon.damage) : []), [weapon]);
    const overviewStats = useMemo(
        () => buildOverviewStats({ kind: detailRef?.kind ?? "item", entitySubtitle: entity?.subtitle ?? "", entry: entry ?? {} }),
        [detailRef?.kind, entity?.subtitle, entry],
    );
    const descriptionNode = useMemo(
        () => renderCodexText(buildSupportingDescription(entity?.subtitle ?? "", entry?.description)),
        [entity?.subtitle, entry?.description],
    );
    const craftingTree = useMemo(
        () => (detailRef?.kind === "item" && catalogId ? buildCraftingTree(catalogId, counts, inventoryCredits, completedPrereqs, worldState?.vaultTrader) : []),
        [catalogId, counts, inventoryCredits, completedPrereqs, detailRef?.kind, worldState?.vaultTrader],
    );
    const activeRequirement = catalogId ? activeRequirementById.get(String(catalogId)) : undefined;
    const [asyncCraftedWith, setAsyncCraftedWith] = useState<{ catalogId: CatalogId; entries: CraftedWithEntry[] } | null>(null);
    const [expandedCraftedWithCatalogId, setExpandedCraftedWithCatalogId] = useState<CatalogId | null>(null);
    const [copiedLink, setCopiedLink] = useState(false);
    const copyTimerRef = useRef<number | null>(null);

    useEffect(() => () => {
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    }, []);

    const imageUrl = getSearchEntityImageUrl(entry);
    const isBlueprint = isBlueprintName(entity?.name ?? null) || (catalogId ? String(catalogId).toLowerCase().endsWith("blueprint") : false);
    const blueprintOverlayUrl = useMemo(
        () => getBlueprintOverlayImage(entity?.name ?? null, imageUrl),
        [entity?.name, imageUrl],
    );
    const wikiUrl = getSearchEntityWikiUrl(entry, entity?.name);
    const countKey = detailRef?.kind === "item" ? catalogId : detailRef?.kind === "mod" ? `mods:${detailRef.id}` : null;
    const maxRank = useMemo(() => {
        if (typeof entry?.fusionLimit === "number") return entry.fusionLimit;
        if (detailRef?.kind === "arcane") {
            if (Array.isArray(entry?.levelStats) && entry.levelStats.length > 0) {
                return Math.max(0, entry.levelStats.length - 1);
            }
            const raw = catalogId ? (FULL_CATALOG.recordsById[catalogId]?.raw as { rawLotus?: { levelStats?: unknown[] } } | undefined) : undefined;
            if (Array.isArray(raw?.rawLotus?.levelStats) && raw.rawLotus.levelStats.length > 0) {
                return Math.max(0, raw.rawLotus.levelStats.length - 1);
            }
            return 5;
        }
        return 0;
    }, [catalogId, detailRef?.kind, entry?.fusionLimit, entry?.levelStats]);
    const ownedCount = countKey ? Number(counts[countKey] ?? 0) : 0;
    const modRankInventory = detailRef?.kind === "mod"
        ? getModRankInventorySnapshot(detailRef.id, ownedCount, maxRank, modRanks[detailRef.id], modRankCounts, modUnknownRankCounts)
        : null;
    const ownedRank = detailRef?.kind === "mod" ? (modRankInventory?.highestOwnedRank ?? 0) : null;
    const ownedArcaneRanks = detailRef?.kind === "arcane" ? arcaneRanks[detailRef.id] ?? {} : {};
    const exactArcaneRankCounts = detailRef?.kind === "arcane" ? arcaneRankCounts[detailRef.id] ?? {} : {};
    const unknownArcaneCount = detailRef?.kind === "arcane" ? Math.max(0, Math.floor(Number(arcaneUnknownRankCounts[detailRef.id] ?? 0) || 0)) : 0;
    const displayArcaneRankCounts = Object.keys(exactArcaneRankCounts).length > 0 ? exactArcaneRankCounts : ownedArcaneRanks;
    const fallbackArcaneCount = detailRef?.kind === "arcane" ? Number(counts[`mods:${detailRef.id}`] ?? counts[detailRef.id] ?? 0) : 0;
    const highestOwnedArcaneRank = detailRef?.kind === "arcane" ? getHighestOwnedArcaneRankWithFallback(displayArcaneRankCounts, fallbackArcaneCount) : null;
    const exactArcaneSummary = detailRef?.kind === "arcane"
        ? [
            ...Object.entries(displayArcaneRankCounts).filter(([, count]) => Number(count) > 0).map(([rank, count]) => `R${rank} ×${count}`),
            ...(unknownArcaneCount > 0 ? [`Unknown ×${unknownArcaneCount}`] : []),
        ].join(", ")
        : "";
    const isMastered = catalogId ? Boolean(mastered[catalogId]) : null;
    const isOwned = detailRef?.kind === "arcane" ? highestOwnedArcaneRank !== null : ownedCount > 0;

    const cachedCraftedWith = detailRef?.kind === "item" && catalogId ? CRAFTED_WITH_CACHE.get(catalogId) : undefined;
    const craftedWithEntries = useMemo(() => {
        if (detailRef?.kind !== "item" || !catalogId) return [];
        if (cachedCraftedWith) return cachedCraftedWith.filter((entry) => entry.catalogId !== catalogId);
        if (asyncCraftedWith?.catalogId === catalogId) return asyncCraftedWith.entries;
        return [];
    }, [asyncCraftedWith, cachedCraftedWith, catalogId, detailRef?.kind]);
    const craftedWithLoading =
        detailRef?.kind === "item" &&
        Boolean(catalogId) &&
        !cachedCraftedWith &&
        asyncCraftedWith?.catalogId !== catalogId;
    const showAllCraftedWith = Boolean(catalogId) && expandedCraftedWithCatalogId === catalogId;

    useEffect(() => {
        if (detailRef?.kind !== "item" || !catalogId || CRAFTED_WITH_CACHE.has(catalogId)) return;

        const timer = window.setTimeout(() => {
            const nextEntries = computeCraftedWithEntries(catalogId).filter((entry) => entry.catalogId !== catalogId);
            startTransition(() => {
                setAsyncCraftedWith({ catalogId, entries: nextEntries });
            });
        }, 0);

        return () => window.clearTimeout(timer);
    }, [catalogId, detailRef?.kind]);

    useEffect(() => {
        const root = rootRef.current;
        if (!root || !detailRef) return;

        const frame = window.requestAnimationFrame(() => {
            if (mode === "page") {
                window.scrollTo({ top: 0, behavior: "auto" });
                return;
            }

            let current: HTMLElement | null = root.parentElement;
            while (current) {
                const isScrollable = current.scrollHeight > current.clientHeight && /(auto|scroll)/.test(window.getComputedStyle(current).overflowY);
                if (isScrollable) {
                    current.scrollTo({ top: 0, behavior: "auto" });
                    return;
                }
                current = current.parentElement;
            }

            root.scrollIntoView({ block: "start" });
        });

        return () => window.cancelAnimationFrame(frame);
    }, [detailRef, mode]);

    function closePanel() {
        if (props.onClose) {
            props.onClose();
            return;
        }
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }

    function clearDetailAndGo(page: "dashboard" | "inventory" | "mods" | "arcanes") {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
        setActivePage(page);
    }

    function openCatalogDetail(catalogId: string) {
        const nextRef = getSearchDetailRefForCatalogId(catalogId as never);
        if (!nextRef) return;

        if (props.onNavigate) {
            props.onNavigate(nextRef);
            return;
        }

        window.location.hash = buildSearchDetailHash(nextRef);
    }

    function copyDetailLink() {
        if (!detailRef) return;
        navigator.clipboard.writeText(buildSearchDetailHref(detailRef)).then(() => {
            setCopiedLink(true);
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 1800);
        }).catch(() => undefined);
    }

    function toggleOwnedState() {
        if (!detailRef) return;
        if (detailRef.kind === "arcane") {
            // Marking an owned arcane unowned must never erase its exact rank distribution.
            // Use the explicit Clear action in the rank editor when that is intended.
            if (!isOwned) setArcaneRankInventory(detailRef.id, { "0": 1 }, 0);
            return;
        }

        if (!countKey) return;
        if (isOwned) {
            if (detailRef.kind === "mod") setModCount(detailRef.id, 0);
            else setCount(countKey, 0);
            return;
        }

        if (detailRef.kind === "mod") setModCount(detailRef.id, 1, maxRank);
        else setCount(countKey, 1);
    }

    if (!detailRef || !entity || !entry) {
        return (
            <div className="space-y-4">
                <WorkspaceHero
                    eyebrow="Search Detail"
                    title="Dossier not found"
                    description="This detail link is missing or no longer matches a catalog entry."
                    actions={<WorkspaceAction onClick={() => (mode === "panel" ? closePanel() : clearDetailAndGo("dashboard"))}>{mode === "panel" ? "Close Panel" : "Return to Dashboard"}</WorkspaceAction>}
                />
            </div>
        );
    }

    return (
        <div ref={rootRef} className="min-w-0 space-y-5">
            <WorkspaceHero
                eyebrow={isAppliedEffect ? "Booster effect" : detailRef.kind === "item" ? "Item Dossier" : detailRef.kind === "mod" ? "Mod Dossier" : "Arcane Dossier"}
                title={entity.name}
                description=""
                actions={
                    <>
                        {catalogId && !isAppliedEffect ? (
                            <WorkspaceAction onClick={() => addGoalCatalog(catalogId, 1, detailRef.kind === "item" ? "item" : detailRef.kind)}>
                                Add Goal
                            </WorkspaceAction>
                        ) : null}
                        {mode === "panel" && props.canGoBack ? (
                            <WorkspaceAction onClick={props.onBack}>Back</WorkspaceAction>
                        ) : null}
                        {!isAppliedEffect && (detailRef.kind === "arcane" && isOwned ? (
                            <WorkspaceAction onClick={() => clearDetailAndGo("arcanes")}>
                                Manage in Arcanes
                            </WorkspaceAction>
                        ) : (
                            <WorkspaceAction onClick={toggleOwnedState}>
                                {isOwned ? "Mark Unowned" : "Mark Owned"}
                            </WorkspaceAction>
                        ))}
                        <WorkspaceAction onClick={copyDetailLink}>
                            {copiedLink ? "Copied!" : "Copy Link"}
                        </WorkspaceAction>
                        {wikiUrl ? (
                            <WorkspaceAction onClick={() => window.open(wikiUrl, "_blank", "noopener,noreferrer")}>Wiki</WorkspaceAction>
                        ) : null}
                        <WorkspaceAction onClick={() => (mode === "panel" ? closePanel() : clearDetailAndGo("dashboard"))}>
                            {mode === "panel" ? "Close Panel" : "Close View"}
                        </WorkspaceAction>
                    </>
                }
                stats={isAppliedEffect ? undefined : (
                    <>
                        <WorkspaceStat label="Owned" value={detailRef.kind === "arcane" ? formatBool(isOwned) : ownedCount} hint={cleanCatalogSubtitle(entity.subtitle)} />
                        {(detailRef.kind !== "item" || maxRank > 0 || weapon) ? <WorkspaceStat label="Mastered" value={formatBool(isMastered)} hint="Progress tracker" /> : null}
                        {maxRank > 0 ? <WorkspaceStat label="Max Rank" value={formatNumber(maxRank)} hint="Catalog max rank" /> : null}
                        {(detailRef.kind === "mod" || detailRef.kind === "arcane") ? <WorkspaceStat
                            label="Tracked Rank"
                            value={detailRef.kind === "arcane" ? (highestOwnedArcaneRank === null ? "—" : `R${highestOwnedArcaneRank}`) : formatNumber(ownedRank)}
                            hint="Highest owned rank"
                        /> : null}
                    </>
                )}
                className="overflow-hidden"
            />
            <div className="-mt-1 px-1 text-sm leading-7 text-[color:var(--wf-text-muted)]">
                {descriptionNode}
            </div>

            <div className={mode === "panel" ? "space-y-4" : "space-y-4 lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-5 lg:space-y-0"}>
                {/* Left sticky column: Hero artwork/metadata, ownership/mastery/goal controls, key effects, and base stats */}
                <div className={mode === "panel" ? "space-y-4 min-w-0" : "space-y-4 min-w-0 lg:sticky lg:top-3"}>
                    <WorkspaceSection
                        title="Overview"
                        subtitle="Reference details at a glance."
                    >
                        <div className="space-y-4">
                            <div className="overflow-hidden rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]">
                                {isBlueprint ? (
                                    <div className="relative flex min-h-[220px] items-center justify-center overflow-hidden px-5 py-6">
                                        <img
                                            src={blueprintTemplateUrl}
                                            alt="Blueprint template"
                                            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-95"
                                            loading="lazy"
                                        />
                                        <div className="pointer-events-none absolute inset-0 bg-[color:var(--wf-hover)]" />
                                        {blueprintOverlayUrl ? (
                                            <img
                                                src={blueprintOverlayUrl}
                                                alt={entity.name}
                                                className="relative z-[1] h-full max-h-[190px] w-full max-w-[280px] object-contain drop-shadow-[0_22px_36px_rgba(2,6,23,0.55)]"
                                                loading="lazy"
                                            />
                                        ) : (
                                            <div className="relative z-[1] rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-4 py-2 text-xs font-medium uppercase tracking-[0.18em] text-[color:var(--wf-text-strong)]">
                                                Blueprint
                                            </div>
                                        )}
                                    </div>
                                ) : imageUrl ? (
                                    <img
                                        src={imageUrl}
                                        alt={entity.name}
                                        className="h-full min-h-[220px] max-h-[260px] w-full object-contain p-5"
                                        loading="lazy"
                                    />
                                ) : (
                                    <div className="flex min-h-[200px] items-center justify-center bg-[color:var(--wf-surface-2)] px-6 text-center text-sm text-[color:var(--wf-text-dim)]">
                                        No artwork available for this entry.
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                                {overviewStats.map((item) => (
                                    <div key={item.label} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-3">
                                        <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{item.label}</div>
                                        <div className="mt-1.5 text-base font-medium leading-tight text-[color:var(--wf-text-strong)]">{item.value}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </WorkspaceSection>

                    {isAppliedEffect ? (
                        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm text-[color:var(--wf-text-muted)]">
                            This reward applies a timed booster effect. Its duration is shown with each acquisition method.
                        </div>
                    ) : (
                        <WorkspaceSection
                            title="Collection"
                            subtitle={detailRef.kind === "arcane" ? "Track the highest owned arcane rank directly from the inspector." : detailRef.kind === "mod" ? "Record how many copies you own at each mod rank." : "Update owned state and collection progress without leaving the panel."}
                        >
                            {detailRef.kind === "arcane" ? (
                                <div className="space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4">
                                        <div>
                                            <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Ownership</div>
                                            <div className="mt-2 text-lg font-medium text-[color:var(--wf-text-strong)]">{isOwned ? "Owned" : "Not owned"}</div>
                                            <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">
                                                {highestOwnedArcaneRank === null ? "No owned rank tracked yet." : exactArcaneSummary || `Highest owned rank: R${highestOwnedArcaneRank}`}
                                            </div>
                                        </div>
                                        {isOwned ? (
                                            <WorkspaceAction onClick={() => clearDetailAndGo("arcanes")}>Open in Arcanes</WorkspaceAction>
                                        ) : (
                                            <WorkspaceAction onClick={toggleOwnedState}>Mark Owned at Rank 0</WorkspaceAction>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 overflow-x-auto pr-1">
                                        {Array.from({ length: maxRank + 1 }, (_, rank) => {
                                            const countAtRank = Math.max(0, Math.floor(Number(displayArcaneRankCounts[String(rank)] ?? 0) || 0));
                                            const isSelected = countAtRank > 0 || (highestOwnedArcaneRank === rank && Object.keys(displayArcaneRankCounts).length === 0);
                                            return (
                                                <button
                                                    key={rank}
                                                    className={[
                                                        "w-[68px] shrink-0 rounded-xl border px-2 py-2 text-[11px] font-semibold transition-colors",
                                                        isSelected
                                                            ? "border-[color:var(--wf-success)]/50 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                                    ].join(" ")}
                                                    onClick={() => {
                                                        const nextCounts: Record<string, number> = { ...displayArcaneRankCounts };
                                                        if (isSelected) delete nextCounts[String(rank)];
                                                        else nextCounts[String(rank)] = 1;
                                                        setArcaneRankInventory(detailRef.id, nextCounts, unknownArcaneCount);
                                                    }}
                                                >
                                                    <span className="block text-[10px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                        R{rank}{countAtRank > 1 ? ` ×${countAtRank}` : ""}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                        <button
                                            className="shrink-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-transparent px-3 py-2 text-[11px] font-semibold text-[color:var(--wf-text-dim)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                                            onClick={() => setArcaneRankInventory(detailRef.id, {}, 0)}
                                        >
                                            Clear
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className="grid gap-3">
                                    <StepperControl
                                        label="Owned Copies"
                                        value={ownedCount}
                                        hint={detailRef.kind === "mod" ? "Collection count for this mod" : "Collection count for this item"}
                                        onDecrease={() => {
                                            if (!countKey) return;
                                            const nextCount = Math.max(0, ownedCount - 1);
                                            if (detailRef.kind === "mod") setModCount(detailRef.id, nextCount, ownedRank ?? maxRank);
                                            else setCount(countKey, nextCount);
                                        }}
                                        onIncrease={() => {
                                            if (!countKey) return;
                                            const wasUnowned = ownedCount <= 0;
                                            if (detailRef.kind === "mod") setModCount(detailRef.id, ownedCount + 1, wasUnowned ? maxRank : ownedRank ?? maxRank);
                                            else setCount(countKey, ownedCount + 1);
                                        }}
                                        decreaseDisabled={ownedCount <= 0}
                                    />
                                    {detailRef.kind === "mod" ? (
                                        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4">
                                            <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Owned rank inventory</div>
                                            <div className="mt-2">
                                                <ModRankInventoryEditor
                                                    maxRank={maxRank}
                                                    rankCounts={modRankInventory?.rankCounts ?? {}}
                                                    unknownCount={modRankInventory?.unknownCount ?? 0}
                                                    totalCount={ownedCount}
                                                    onChange={(nextRanks, nextUnknown) => setModRankInventory(detailRef.id, nextRanks, nextUnknown)}
                                                />
                                            </div>
                                            <div className="mt-2 text-xs leading-5 text-[color:var(--wf-text-muted)]">Build Planner uses recorded ranks; assign unranked copies before building.</div>
                                        </div>
                                    ) : (
                                        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4">
                                            <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Ownership</div>
                                            <div className="mt-2 text-lg font-medium text-[color:var(--wf-text-strong)]">{isOwned ? "Owned" : "Not owned"}</div>
                                            <div className="mt-1 text-sm leading-6 text-[color:var(--wf-text-muted)]">
                                                Use the counter to reflect how many copies you currently have in inventory.
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </WorkspaceSection>
                    )}

                    <WorkspaceSection
                        title="Actions"
                        subtitle="Jump to related tools."
                    >
                        <div className="grid gap-2.5">
                            {!isAppliedEffect && <>
                                <WorkspaceAction onClick={() => clearDetailAndGo("inventory")} className="justify-start">
                                    Open Inventory Workspace
                                </WorkspaceAction>
                                <WorkspaceAction onClick={() => clearDetailAndGo(weapon ? "mods" : detailRef.kind === "arcane" ? "arcanes" : "mods")} className="justify-start">
                                    {weapon ? "Open Mod Builder Workspace" : detailRef.kind === "arcane" ? "Open Arcanes Workspace" : "Open Mods Workspace"}
                                </WorkspaceAction>
                            </>}
                            <WorkspaceAction
                                onClick={copyDetailLink}
                                className="justify-start"
                            >
                                {copiedLink ? "Link Copied!" : "Copy Deep Link"}
                            </WorkspaceAction>
                        </div>
                    </WorkspaceSection>

                    {stats.length > 0 ? (
                        <WorkspaceSection title="Key Effects" subtitle="Highest-rank effect lines at a glance.">
                            <div className="grid gap-2">
                                {stats.map((line) => (
                                    <div
                                        key={line}
                                        className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm leading-6 text-[color:var(--wf-text)]"
                                    >
                                        {renderCodexText(line)}
                                    </div>
                                ))}
                            </div>
                        </WorkspaceSection>
                    ) : null}

                    {weapon ? (
                        <>
                            <WorkspaceSection title="Weapon Stats" subtitle="Full base weapon profile from the normalized weapon catalog.">
                                <div className="grid grid-cols-2 gap-2.5">
                                    {weaponStats.map((item) => (
                                        <div key={item.label} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-3">
                                            <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{item.label}</div>
                                            <div className="mt-1.5 text-base font-medium leading-tight text-[color:var(--wf-text-strong)]">{item.value}</div>
                                            {item.hint ? <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{item.hint}</div> : null}
                                        </div>
                                    ))}
                                </div>
                            </WorkspaceSection>

                            <WorkspaceSection title="Damage Breakdown" subtitle={`Base damage split across all active types (${formatDecimal(weapon.damage.total, 2)} total).`}>
                                <div className="space-y-2.5">
                                    {weaponDamageRows.map((row) => (
                                        <div key={row.label} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3">
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <div>
                                                    <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{row.label}</div>
                                                    <div className="mt-1 text-base font-medium text-[color:var(--wf-text-strong)]">{formatDecimal(row.value, 2)}</div>
                                                </div>
                                                <div className="min-w-[120px] text-right">
                                                    <div className="text-sm font-medium text-[color:var(--wf-text-strong)]">{formatCompactPercent(row.share, 1)}</div>
                                                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[color:var(--wf-surface-2)]">
                                                        <div
                                                            className="h-full rounded-full bg-[color:var(--wf-accent-primary)]"
                                                            style={{ width: `${Math.max(4, Math.min(100, row.share * 100))}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </WorkspaceSection>

                            {weapon.attacks.length > 0 ? (
                                <WorkspaceSection title="Attack Profiles" subtitle="Named attacks available on this weapon and their individual stats.">
                                    <div className="space-y-3">
                                        {weapon.attacks.map((attack) => {
                                            const attackDamageRows = getWeaponDamageRows(attack.damage);
                                            return (
                                                <div key={attack.name} className="rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4">
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div>
                                                            <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Attack</div>
                                                            <div className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">{attack.name}</div>
                                                        </div>
                                                        <div className="rounded-full border border-[color:var(--wf-border-subtle)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                                            {formatDecimal(attack.damageTotal, 2)} dmg
                                                        </div>
                                                    </div>
                                                    <div className="mt-3 grid grid-cols-2 gap-2.5">
                                                        {getAttackStatRows(attack).map((item) => (
                                                            <div key={`${attack.name}-${item.label}`} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2.5">
                                                                <div className="text-[11px] uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">{item.label}</div>
                                                                <div className="mt-1 text-sm font-medium text-[color:var(--wf-text-strong)]">{item.value}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    {attackDamageRows.length > 0 ? (
                                                        <div className="mt-3 space-y-1.5">
                                                            {attackDamageRows.map((row) => (
                                                                <div key={`${attack.name}-${row.label}`} className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs">
                                                                    <div className="text-[color:var(--wf-text-strong)]">{row.label}</div>
                                                                    <div className="text-right text-[color:var(--wf-text-muted)]">
                                                                        {formatDecimal(row.value, 2)} · {formatCompactPercent(row.share, 1)}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </WorkspaceSection>
                            ) : null}
                        </>
                    ) : null}
                </div>

                {/* Right main column: Acquisition (prominently at top), Active Goal Demand, Crafting Tree, and Used In */}
                <div className="min-w-0 space-y-4">
                    {catalogId ? (
                        <WorkspaceSection title="Acquisition" subtitle={isAppliedEffect
                            ? "Inspect the sources and durations of this booster effect."
                            : adversaryWrapper
                                ? `Internal Foundry wrapper for built weapon ${adversaryWrapper.weaponName}.`
                                : "Inspect methods, requirements, and source evidence for this exact item."}>
                            {adversaryWrapper ? (
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-xs text-[color:var(--wf-text-muted)]">
                                    <span>{adversaryWrapper.rationale}</span>
                                    <button
                                        type="button"
                                        onClick={() => openCatalogDetail(adversaryWrapper.parentWeaponId)}
                                        className="shrink-0 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)]"
                                    >
                                        View {adversaryWrapper.weaponName} →
                                    </button>
                                </div>
                            ) : null}
                            <ItemAcquisitionMethods key={catalogId} catalogId={catalogId} defaultExpanded />
                        </WorkspaceSection>
                    ) : sourceEntries.length > 0 ? (
                        <WorkspaceSection title="Drop locations" subtitle="Where to find this item.">
                            <GroupedSourceList entries={sourceEntries} />
                        </WorkspaceSection>
                    ) : null}

                    {activeRequirement ? (
                        <WorkspaceSection
                            title="Active Goal Demand"
                            subtitle="Tracked in your active goals."
                        >
                            <div className="rounded-2xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-4 py-3 text-sm text-[color:var(--wf-text-muted)]">
                                <div className="font-medium text-[color:var(--wf-text-strong)]">
                                    {activeRequirement.need.totalDemand} needed · {activeRequirement.need.ownedAllocated} owned and allocated
                                    {activeRequirement.need.pending > 0 ? ` · ${activeRequirement.need.pending} pending` : ""}
                                    {activeRequirement.need.planned > 0 ? ` · ${activeRequirement.need.planned} planned` : ""}
                                    {activeRequirement.need.remainingToPlan > 0 ? ` · ${activeRequirement.need.remainingToPlan} still to plan` : ""}
                                </div>
                                {activeRequirement.goalNames.length > 0 ? (
                                    <div className="mt-1">Goals: {activeRequirement.goalNames.join(", ")}</div>
                                ) : null}
                                {!activeRequirement.need.inventoryRecorded ? (
                                    <div className="mt-1 text-[color:var(--wf-warning)]">Owned count not set yet.</div>
                                ) : null}
                            </div>
                        </WorkspaceSection>
                    ) : null}

                    {craftingTree.length > 0 ? (
                        <WorkspaceSection title="Crafting Tree" subtitle="Build path and component requirements for this crafted item.">
                            <CraftingTreeList nodes={craftingTree} onOpenDetail={openCatalogDetail} />
                        </WorkspaceSection>
                    ) : null}

                    {craftedWithLoading || craftedWithEntries.length > 0 ? (
                        <WorkspaceSection
                            title="Used In"
                            subtitle="Exact recipes that use this entry. Alternative recipes may require different quantities or blueprint handling."
                        >
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="text-sm text-[color:var(--wf-text-muted)]">
                                        {craftedWithLoading
                                            ? "Scanning direct crafting results..."
                                            : `${craftedWithEntries.length} recipe output${craftedWithEntries.length === 1 ? "" : "s"}`}
                                    </div>
                                    {craftedWithEntries.length > 10 ? (
                                        <button
                                            type="button"
                                            onClick={() => setExpandedCraftedWithCatalogId((current: CatalogId | null) => (current === catalogId ? null : catalogId ?? null))}
                                            className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)] transition hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                                        >
                                            {showAllCraftedWith ? "Show Top 10" : `Show All (${craftedWithEntries.length})`}
                                        </button>
                                    ) : null}
                                </div>

                                <div
                                    className={[
                                        "overflow-hidden rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                        showAllCraftedWith && craftedWithEntries.length > 10 ? "max-h-[26rem] overflow-y-auto" : "",
                                    ].join(" ")}
                                >
                                    {craftedWithLoading ? (
                                        <div className="px-4 py-4 text-sm text-[color:var(--wf-text-muted)]">
                                            Loading recipes...
                                        </div>
                                    ) : null}
                                    {(showAllCraftedWith ? craftedWithEntries : craftedWithEntries.slice(0, 10)).map((crafted) => {
                                        const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(crafted.catalogId as never));
                                        const goalNeed = activeRequirementById.get(crafted.catalogId);
                                        const goalBenefit = goalNeed
                                            ? `Active plan: ${goalNeed.goalNames.join(", ") || "active goal"} (${goalNeed.need.totalDemand} required, ${goalNeed.need.remainingToPlan} still to plan)`
                                            : null;
                                        const row = (
                                            <>
                                                <div className="min-w-0">
                                                    <div className="text-sm font-medium text-[color:var(--wf-text-strong)]">{crafted.name}</div>
                                                    <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                                        Needed {crafted.count === crafted.maxCount ? crafted.count : `${crafted.count}–${crafted.maxCount}`} per craft · {crafted.usage.join(", ")}
                                                    </div>
                                                    {goalBenefit ? <div className="mt-1 text-xs text-[color:var(--wf-info)]">{goalBenefit}</div> : null}
                                                </div>
                                                <div className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-text-dim)]">
                                                    {crafted.count === crafted.maxCount ? `×${crafted.count}` : `×${crafted.count}–${crafted.maxCount}`}
                                                </div>
                                            </>
                                        );

                                        if (canOpenDetail) {
                                            return (
                                                <button
                                                    key={`${crafted.catalogId}-${crafted.count}`}
                                                    type="button"
                                                    onClick={() => openCatalogDetail(crafted.catalogId)}
                                                    className="flex w-full items-center justify-between gap-4 border-t border-[color:var(--wf-border-subtle)] px-4 py-3 text-left transition first:border-t-0 hover:bg-[color:var(--wf-hover)]"
                                                >
                                                    {row}
                                                </button>
                                            );
                                        }

                                        return (
                                            <div
                                                key={`${crafted.catalogId}-${crafted.count}`}
                                                className="flex items-center justify-between gap-4 border-t border-[color:var(--wf-border-subtle)] px-4 py-3 first:border-t-0"
                                            >
                                                {row}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </WorkspaceSection>
                    ) : null}
                </div>
            </div>

        </div>
    );
}
