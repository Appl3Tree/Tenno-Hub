import React, { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import ModRankInventoryEditor from "../components/ModRankInventoryEditor";
import { useTrackerStore } from "../store/store";
import MODS_RAW from "../data/_generated/mods-lean.auto.json";
import ALL_RAW from "../../external/warframe-items/raw/Arcanes.json";
import {
  WorkspaceAction,
  WorkspaceCommandBar,
  WorkspaceEmptyState,
  WorkspaceFilterGroup,
  WorkspaceHero,
  WorkspacePillButton,
  WorkspaceSplitPane,
  WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import {
  arcaneCopiesForRank,
  getHighestOwnedArcaneRank,
  getHighestOwnedArcaneRankWithFallback,
  hasOwnedArcane,
} from "../domain/logic/arcaneInventory";
import {
  CollectionActiveFilterSummary,
  CollectionChipRail,
  CollectionFilterDisclosure,
  CollectionFiltersToggle,
  CollectionRefineGroup,
  CollectionRefineBand,
  CollectionSortHeader,
  CollectionScrollSurface,
  type CollectionActiveFilter,
} from "../components/collection/CollectionLedgerShell";
import { useCollectionVirtualWindow } from "../components/collection/useCollectionVirtualWindow";
import { getEntityImageUrl } from "../utils/entityImage";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import { FULL_CATALOG } from "../domain/catalog/loadFullCatalog";
import { buildArcaneBrowseEntries, type ArcaneBrowseEntry as ModEntry, type ArcaneBrowseUpgrade as ModUpgrade } from "../domain/catalog/arcaneBrowseCatalog";

type TagFilterState = "include" | "exclude";
type OwnershipFilter = "all" | "owned" | "unowned";
type ModSortKey =
  | "az"
  | "za"
  | "release-newest"
  | "release-oldest"
  | "rarity-asc"
  | "rarity-desc"
  | "rank-asc"
  | "rank-desc"
  | "owned-rank-asc"
  | "owned-rank-desc";

type ArcaneCategory =
  | "all"
  | "warframe"
  | "operator"
  | "amps"
  | "tektolyst"
  | "primary"
  | "secondary"
  | "melee"
  | "kitguns"
  | "zaws";

type ArcaneFilterCategory = Exclude<ArcaneCategory, "all">;

interface AllModDrop {
  chance: number;
  location: string;
  rarity: string;
  type: string;
}

interface AllModEntry {
  catalogId?: string;
  uniqueName: string;
  name: string;
  category?: string;
  compatName?: string;
  type?: string;
  rarity?: string;
  fusionLimit?: number;
  levelStats?: { stats: string[] }[];
  drops?: AllModDrop[];
  releaseDate?: string;
  description?: string;
  imageName?: string;
  wikiaThumbnail?: string;
}


const EMPTY_COUNTS: Record<string, number> = {};
const EMPTY_ARCANE_RANKS: Record<string, Record<string, number>> = {};
const EMPTY_ARCANE_RANK_COUNTS: Record<string, Record<string, number>> = {};
const EMPTY_ARCANE_UNKNOWN_RANK_COUNTS: Record<string, number> = {};

function formatArcaneRankCounts(rankCounts: Record<string, number> | undefined, unknownCount = 0): string {
  const parts = Object.entries(rankCounts ?? {})
    .filter(([, count]) => count > 0)
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([rank, count]) => "R" + rank + " × " + count)
  if (unknownCount > 0) parts.push("Unknown rank × " + unknownCount);
  return parts.join(" · ");
}
const MODDESC_RAW: Record<string, { Ranks?: Record<string, string>[] }> = {};
const MODDESC = MODDESC_RAW;
const VANILLA_DATE = "2012-10-25";
const LEDGER_ROW_HEIGHT = 56;
const LEDGER_OVERSCAN = 8;

const MOD_SORT_OPTIONS: Array<{ value: ModSortKey; label: string }> = [
  { value: "az", label: "Name A→Z" },
  { value: "za", label: "Name Z→A" },
  { value: "release-newest", label: "Release: Newest first" },
  { value: "release-oldest", label: "Release: Oldest first" },
  { value: "rarity-asc", label: "Rarity: Common → Legendary" },
  { value: "rarity-desc", label: "Rarity: Legendary → Common" },
  { value: "rank-asc", label: "Max Rank: Low → High" },
  { value: "rank-desc", label: "Max Rank: High → Low" },
  { value: "owned-rank-asc", label: "Highest Owned Rank: Low → High" },
  { value: "owned-rank-desc", label: "Highest Owned Rank: High → Low" },
];

const ARCANE_CATEGORIES: { key: ArcaneCategory; label: string }[] = [
  { key: "all", label: "All" },
  { key: "warframe", label: "Warframe" },
  { key: "operator", label: "Operator" },
  { key: "amps", label: "Amps" },
  { key: "tektolyst", label: "Tektolyst Artifacts" },
  { key: "primary", label: "Primary" },
  { key: "secondary", label: "Secondary" },
  { key: "melee", label: "Melee" },
  { key: "kitguns", label: "Kitguns" },
  { key: "zaws", label: "Zaws" },
];

const UPGRADE_TYPE_LABELS: Record<string, string> = {
  AVATAR_ABILITY_STRENGTH: "Ability Strength",
  AVATAR_ABILITY_DURATION: "Ability Duration",
  AVATAR_ABILITY_RANGE: "Ability Range",
  AVATAR_ABILITY_EFFICIENCY: "Ability Efficiency",
  AVATAR_MAX_HEALTH: "Health",
  AVATAR_MAX_SHIELDS: "Shield Capacity",
  AVATAR_ARMOR: "Armor",
  AVATAR_MAX_POWER: "Energy Max",
  AVATAR_POWER_REGEN: "Energy Regen",
  AVATAR_SPRINT_BOOST: "Sprint Speed",
  WEAPON_DAMAGE_AMOUNT: "Damage",
  WEAPON_FIRE_RATE: "Fire Rate",
  WEAPON_CRITICAL_CHANCE: "Critical Chance",
  WEAPON_CRITICAL_DAMAGE: "Critical Damage",
  WEAPON_STATUS_CHANCE: "Status Chance",
  WEAPON_STATUS_DURATION: "Status Duration",
  WEAPON_RELOAD_SPEED: "Reload Speed",
  WEAPON_MULTISHOT: "Multishot",
  WEAPON_DAMAGE_TYPE_FIRE: "Heat Damage",
  WEAPON_DAMAGE_TYPE_COLD: "Cold Damage",
  WEAPON_DAMAGE_TYPE_ELECTRIC: "Electric Damage",
  WEAPON_DAMAGE_TYPE_TOXIN: "Toxin Damage",
  WEAPON_DAMAGE_TYPE_BLAST: "Blast Damage",
  WEAPON_DAMAGE_TYPE_CORROSIVE: "Corrosive Damage",
  WEAPON_DAMAGE_TYPE_VIRAL: "Viral Damage",
  WEAPON_DAMAGE_TYPE_RADIATION: "Radiation Damage",
  WEAPON_DAMAGE_TYPE_MAGNETIC: "Magnetic Damage",
  WEAPON_DAMAGE_TYPE_GAS: "Gas Damage",
};

const RARITY_ORDER: Record<string, number> = { COMMON: 0, UNCOMMON: 1, RARE: 2, LEGENDARY: 3 };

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

const ALL_ARCANES_BY_PATH: Record<string, AllModEntry> = {};
const ALL_ARCANES_BY_NAME: Record<string, AllModEntry> = {};
for (const item of ALL_RAW as AllModEntry[]) {
  if (item.category !== "Arcanes" || !item.uniqueName) continue;
  ALL_ARCANES_BY_PATH[item.uniqueName] = item;
  if (item.name) ALL_ARCANES_BY_NAME[item.name] = item;
}


const ARCANE_ENTRIES = buildArcaneBrowseEntries(MODS_RAW as Record<string, unknown>, ALL_RAW as AllModEntry[]);

function modKey(path: string) {
  return `mods:${path}`;
}

function normalize(value: string) {
  return value.toLowerCase();
}

function formatReleaseDate(date: string | undefined): string | undefined {
  if (!date) return undefined;
  if (date === VANILLA_DATE) return "Vanilla";
  return date;
}

function getSortableReleaseDate(date: string | undefined, direction: "oldest" | "newest"): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date === "0000-00-00") {
    return direction === "oldest" ? "9999-99-99" : "";
  }
  return date;
}


function decodeMaxRank(qa: string | undefined): number {
  switch (qa) {
    case "QA_NONE":
      return 0;
    case "QA_LOW":
      return 3;
    case "QA_MEDIUM":
    case "QA_HIGH":
      return 5;
    case "QA_VERY_HIGH":
      return 10;
    default:
      return 5;
  }
}

function getArcaneMaxRank(entry: ModEntry): number {
  return entry.maxRank ?? decodeMaxRank(entry.data?.FusionLimit);
}

function labelForUpgradeType(type: string | undefined) {
  if (!type) return "Effect";
  return (
    UPGRADE_TYPE_LABELS[type] ??
    type
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (char) => char.toUpperCase())
  );
}

function rarityRank(rarity: string | undefined) {
  return RARITY_ORDER[rarity?.toUpperCase() ?? ""] ?? -1;
}

function rarityColor(rarity: string | undefined) {
  switch (rarity) {
    case "COMMON":
      return "text-[color:var(--wf-text-muted)]";
    case "UNCOMMON":
      return "text-[color:var(--wf-warning)]";
    case "RARE":
      return "text-[color:var(--wf-accent-gold)]";
    case "LEGENDARY":
      return "text-[color:var(--wf-info)]";
    default:
      return "text-[color:var(--wf-text-muted)]";
  }
}

function rarityBg(rarity: string | undefined) {
  switch (rarity) {
    case "COMMON":
      return "bg-[color:var(--wf-surface-2)] border-[color:var(--wf-border-subtle)]";
    case "UNCOMMON":
      return "bg-[color:var(--wf-warning-soft)] border-[color:var(--wf-warning)]/40";
    case "RARE":
      return "bg-[color:var(--wf-warning-soft)] border-[color:var(--wf-accent-gold)]/50";
    case "LEGENDARY":
      return "bg-[color:var(--wf-info-soft)] border-[color:var(--wf-info)]/40";
    default:
      return "bg-[color:var(--wf-surface-2)] border-[color:var(--wf-border-subtle)]";
  }
}

function humanizeVarName(key: string) {
  return key
    .split("_")
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(" ");
}

function extractScriptLevels(upgrade: ModUpgrade): number[] | null {
  const script = upgrade.LocKeyWordScript;
  if (!script) return null;
  for (const [key, value] of Object.entries(script)) {
    if (key.startsWith("_") && key.endsWith("Levels") && Array.isArray(value) && value.length > 0) {
      return value as number[];
    }
  }
  return null;
}

function renderStatString(stat: string): React.ReactNode {
  const cleaned = stat
    .replace(/<LINE_SEPARATOR>/g, " · ")
    .replace(/<LOWER_IS_BETTER>/g, "")
    .replace(/<[A-Z_]+_SECONDARY_COLOR>/g, "")
    .replace(/<\/[A-Z_]+_SECONDARY_COLOR>/g, "")
    .replace(/<(?!DT_)[A-Z_]+>/g, "");

  const parts = cleaned.split(/(<DT_[A-Z_]+>|\|[A-Z_0-9]+\||\n)/);
  if (parts.length === 1) return <>{cleaned}</>;

  const nodes: React.ReactNode[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part === "\n") {
      nodes.push(<br key={index} />);
      continue;
    }
    if (part.startsWith("<DT_") && part.endsWith(">")) {
      const key = part.slice(1, -1).toLowerCase();
      const imgName = DT_TO_IMG[key];
      const imgUrl = imgName ? STATUS_IMG[imgName] : null;
      if (imgUrl) {
        nodes.push(
          <img
            key={index}
            src={imgUrl}
            alt={key.replace("dt_", "").replace("_color", "")}
            title={key.replace("dt_", "").replace(/_color$/, "").replace(/_/g, " ")}
            className="mx-0.5 inline h-3.5 w-3.5 -mt-0.5 object-contain"
          />,
        );
      }
      continue;
    }
    if (part.startsWith("|") && part.endsWith("|")) {
      const label = part.slice(1, -1).toLowerCase().replace(/_/g, " ");
      nodes.push(
        <span
          key={index}
          className="mx-0.5 inline-flex items-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1 py-0 text-[10px] font-mono text-[color:var(--wf-text-muted)]"
          title="Exact value scales with Warframe stats and mods"
        >
          {label}
        </span>,
      );
      continue;
    }
    if (part) nodes.push(<span key={index}>{part}</span>);
  }

  return <>{nodes}</>;
}

function wikiUrl(name: string) {
  const slug = name.trim().replace(/\s+/g, "_");
  return `https://wiki.warframe.com/w/${encodeURIComponent(slug)}`;
}


function WikiLink({ name }: { name: string }) {
  return (
    <a
      href={wikiUrl(name)}
      target="_blank"
      rel="noopener noreferrer"
      title={`${name} on Warframe Wiki`}
      onClick={(event) => event.stopPropagation()}
      className="shrink-0 text-[color:var(--wf-text-dim)] transition-colors hover:text-[color:var(--wf-text)]"
      aria-label={`${name} wiki`}
    >
      <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </svg>
    </a>
  );
}


function classifyArcaneCategory(entry: ModEntry): ArcaneFilterCategory | null {
  if (entry.arcaneCategory) return entry.arcaneCategory;
  const compat = entry.data?.ItemCompatibility ?? "";
  if (compat.includes("PlayerPowerSuit")) return "warframe";
  if (compat.includes("OperatorSuit")) return "operator";
  if (compat.includes("OperatorAmplifier") || compat.includes("OperatorAmpWeapon")) return "amps";
  if (compat.includes("LotusAntiqueWeapon") || compat.includes("Antiques/Lotus")) return "tektolyst";
  if (compat.includes("LotusModularWeapon") || compat.includes("Ostron/Melee")) return "zaws";
  if (compat.includes("LotusBulletWeapon")) return "kitguns";
  if (
    compat.includes("LotusLongGun") ||
    compat.includes("LotusShotgun") ||
    compat.includes("LotusLongBow") ||
    compat.includes("LotusBow")
  ) {
    return "primary";
  }
  if (compat.includes("LotusPistol") || compat.includes("LotusAkimbo")) return "secondary";
  if (compat.includes("PlayerMeleeWeapon")) return "melee";
  return null;
}

function splitTagFilterState<T extends string>(filters: Partial<Record<T, TagFilterState>>) {
  const included: T[] = [];
  const excluded: T[] = [];
  for (const [key, value] of Object.entries(filters) as Array<[T, TagFilterState]>) {
    if (value === "include") included.push(key);
    if (value === "exclude") excluded.push(key);
  }
  return { included, excluded };
}

function countTriStateFilters<T extends string>(filters: Partial<Record<T, TagFilterState>>) {
  return Object.keys(filters).length;
}

function matchesOwnershipFilter(totalOwned: number, filter: OwnershipFilter) {
  if (filter === "owned") return totalOwned > 0;
  if (filter === "unowned") return totalOwned === 0;
  return true;
}

function SubPill({ label, active, onClick }: { label: ReactNode; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={[
        "whitespace-nowrap rounded-md border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
          : "border-[color:var(--wf-border-subtle)] bg-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
      ].join(" ")}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function OwnershipPill({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return <WorkspacePillButton label={label} active={active} onClick={onClick} />;
}

function CatalogControlBand({
  query,
  onQueryChange,
  sortValue,
  onSortChange,
  onClearDetail,
  hasSelection,
  rowCount,
  activeFilterCount,
  filtersExpanded,
  onToggleFilters,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  sortValue: string;
  onSortChange: (value: string) => void;
  onClearDetail: () => void;
  hasSelection: boolean;
  rowCount: number;
  activeFilterCount: number;
  filtersExpanded: boolean;
  onToggleFilters: () => void;
}) {
  return (
    <WorkspaceCommandBar className="rounded-none border-0 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-none">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Search arcane catalog"
          className="min-h-10 min-w-[180px] flex-1 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search arcanes..."
        />
        <select
          aria-label="Sort arcane catalog"
          className="min-h-10 max-w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 py-2 text-xs text-[color:var(--wf-text-strong)]"
          value={sortValue}
          onChange={(event) => onSortChange(event.target.value)}
        >
          {MOD_SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <CollectionFiltersToggle
          count={activeFilterCount}
          expanded={filtersExpanded}
          onClick={onToggleFilters}
          controlsId="arcanes-advanced-filters"
          className="text-xs"
        />
        <span
          aria-label={`${rowCount.toLocaleString()} catalog rows`}
          className="whitespace-nowrap rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]"
        >
          {rowCount.toLocaleString()} shown
        </span>
        {hasSelection ? (
          <WorkspaceAction onClick={onClearDetail} className="min-h-10 px-2.5 py-1.5 text-xs">
            Clear Detail
          </WorkspaceAction>
        ) : null}
      </div>
    </WorkspaceCommandBar>
  );
}

function ArcaneDetail({ entry, onClose }: { entry: ModEntry; onClose: () => void }) {
  const counts = useTrackerStore((state) => state.state.inventory.counts ?? EMPTY_COUNTS);
  const arcaneRanks = useTrackerStore((state) => state.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
  const arcaneRankCounts = useTrackerStore((state) => state.state.inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANK_COUNTS);
  const arcaneUnknownRankCounts = useTrackerStore((state) => state.state.inventory.arcaneUnknownRankCounts ?? EMPTY_ARCANE_UNKNOWN_RANK_COUNTS);
  const setArcaneRankInventory = useTrackerStore((state) => state.setArcaneRankInventory);
  const addGoalCatalog = useTrackerStore((state) => state.addGoalCatalog);
  const rankCounts = arcaneRanks[entry.path] ?? {};
  const unknownRankCopies = arcaneUnknownRankCounts[entry.path] ?? 0;
  const data = entry.data;
  const maxRank = getArcaneMaxRank(entry);
  const highestOwnedRank = getHighestOwnedArcaneRank(rankCounts);
  const exactCopyCount = Object.values(arcaneRankCounts[entry.path] ?? {})
    .reduce((sum, count) => sum + Math.max(0, Math.floor(Number(count) || 0)), 0);
  const legacyCopyCount = Object.values(rankCounts)
    .reduce((sum, count) => sum + Math.max(0, Math.floor(Number(count) || 0)), 0);
  const totalOwned = Math.max(
    Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0),
    exactCopyCount + unknownRankCopies,
    legacyCopyCount,
  );
  const hasExactRankCounts = Object.prototype.hasOwnProperty.call(arcaneRankCounts, entry.path);
  const editableRankCounts = hasExactRankCounts
    ? arcaneRankCounts[entry.path]
    : highestOwnedRank !== null && totalOwned > 0 ? { [String(highestOwnedRank)]: totalOwned } : {};
  const exactOwnedCopies = formatArcaneRankCounts(editableRankCounts, unknownRankCopies);
  const r0EquivalentOwned = Object.entries(editableRankCounts).reduce(
    (sum, [rank, count]) => sum + arcaneCopiesForRank(Number(rank)) * Math.max(0, Math.floor(Number(count) || 0)),
    unknownRankCopies,
  );
  const r0CopiesToMax = arcaneCopiesForRank(maxRank);
  const r0CopiesRemaining = Math.max(0, r0CopiesToMax - r0EquivalentOwned);
  const upgrades = (data?.Upgrades ?? []).concat(data?.ExtraUpgrades ?? []);
  const allEntry = ALL_ARCANES_BY_PATH[entry.path] ?? ALL_ARCANES_BY_NAME[entry.name];
  const canonicalCatalogId = allEntry?.catalogId
    ?? (FULL_CATALOG.recordsById[`mods:${entry.path}` as keyof typeof FULL_CATALOG.recordsById]
      ? `mods:${entry.path}`
      : `items:${entry.path}`);
  const imageUrl = getEntityImageUrl(allEntry);

  const modDesc = MODDESC[entry.path];
  const descRanks = modDesc?.Ranks;
  type EffectRow = { label: string; values: string[] };
  const effectRows: EffectRow[] = [];
  const hasAllJsonLevelStats = (allEntry?.levelStats?.length ?? 0) > 0;

  if (descRanks && descRanks.length > 0) {
    const varNames = Object.keys(descRanks[0]);
    for (const varName of varNames) {
      const values = descRanks.map((rank) => rank[varName] ?? "");
      if (values.every((value) => value === "")) continue;
      effectRows.push({ label: humanizeVarName(varName), values });
    }
  } else if (upgrades.length > 0 && !hasAllJsonLevelStats) {
    for (const upgrade of upgrades.slice(0, 4)) {
      const type = upgrade.UpgradeType;
      const isNoneType = !type || type === "NONE";
      if (isNoneType) {
        const levels = extractScriptLevels(upgrade);
        if (levels && levels.length > 0) {
          const fmt = (value: number) =>
            upgrade.DisplayAsPercent
              ? `${Math.round(value * 100 * 10) / 10}%`
              : String(Math.round(value * 100) / 100);
          effectRows.push({ label: "Effect", values: levels.map(fmt) });
        }
      } else {
        const value = upgrade.Value;
        if (value === undefined || value === null) continue;
        const label = labelForUpgradeType(type);
        const fmt = (raw: number) =>
          upgrade.DisplayAsPercent
            ? `${raw >= 0 ? "+" : ""}${Math.round(raw * 100 * 10) / 10}%`
            : `${raw >= 0 ? "+" : ""}${Math.round(raw * 100) / 100}`;
        effectRows.push({
          label,
          values: Array.from({ length: maxRank + 1 }, (_, rank) => fmt(value * (rank + 1))),
        });
      }
    }
  }

  const levelStats = effectRows.length === 0 ? (allEntry?.levelStats ?? []).slice(0, maxRank + 1) : [];
  const rarityRaw = allEntry?.rarity ?? "";
  const rarity = rarityRaw.toUpperCase();

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4">
        <div className={["space-y-3 rounded-2xl border p-3.5", rarityBg(rarity)].join(" ")}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-base font-bold text-[color:var(--wf-text-strong)]">{entry.name}</span>
              <WikiLink name={entry.name} />
            </div>
            <button
              type="button"
              className="hidden shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] lg:inline-flex"
              onClick={onClose}
            >
              Close
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {rarityRaw ? (
              <span className={["rounded-full border px-2 py-0.5 text-xs font-semibold", rarityColor(rarity), rarityBg(rarity)].join(" ")}>
                {rarityRaw.charAt(0).toUpperCase() + rarityRaw.slice(1).toLowerCase()}
              </span>
            ) : null}
            <span className="text-xs text-[color:var(--wf-text-muted)]">Max Rank: {maxRank}</span>
            {allEntry?.type ? (
              <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 text-[10px] text-[color:var(--wf-text-muted)]">
                {allEntry.type}
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="min-h-10 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
              onClick={() => addGoalCatalog(modKey(entry.path), 1, "arcane")}
            >
              Add Goal
            </button>
            <button
              type="button"
              className="min-h-10 rounded-xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-info)]"
              onClick={() => setArcaneRankInventory(entry.path, { ...editableRankCounts, "0": (editableRankCounts["0"] ?? 0) + 1 }, unknownRankCopies)}
            >
              +1 R0
            </button>
            <button
              type="button"
              className="min-h-10 rounded-xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-info)]"
              onClick={() => setArcaneRankInventory(entry.path, { ...editableRankCounts, [String(maxRank)]: (editableRankCounts[String(maxRank)] ?? 0) + 1 }, unknownRankCopies)}
            >
              +1 Max
            </button>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">Collection</span>
              <span className={["text-xs font-semibold", highestOwnedRank !== null || unknownRankCopies > 0 ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-muted)]"].join(" ")}>
                {unknownRankCopies > 0
                  ? highestOwnedRank !== null ? `R${highestOwnedRank} · ${unknownRankCopies} unknown rank` : `${unknownRankCopies} · unknown rank`
                  : highestOwnedRank !== null ? `Owned up to R${highestOwnedRank}` : "Not owned"}
              </span>
            </div>
            <p className="mb-2 text-xs text-[color:var(--wf-text-muted)]">
              {r0EquivalentOwned} R0 equivalents · {r0CopiesRemaining} needed for R{maxRank}
              {exactOwnedCopies ? <span className="ml-2" aria-label={"Owned arcane copies by rank: " + exactOwnedCopies}>({exactOwnedCopies})</span> : null}
            </p>
            <ModRankInventoryEditor
              key={entry.path}
              defaultExpanded
              maxRank={maxRank}
              rankCounts={editableRankCounts}
              unknownCount={unknownRankCopies}
              totalCount={totalOwned}
              onChange={(nextRanks, nextUnknown) => setArcaneRankInventory(entry.path, nextRanks, nextUnknown)}
            />
          </div>

          <div className="overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]">
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={entry.name}
                className="h-44 w-full object-contain p-4"
                loading="lazy"
              />
            ) : (
              <div className="flex h-32 items-center justify-center px-6 text-center text-sm text-[color:var(--wf-text-dim)]">
                No artwork available for this arcane.
              </div>
            )}
          </div>

          <div className="space-y-3">
            {effectRows.length > 0 ? (
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Effects per Rank</div>
                {effectRows.map((row, index) => (
                  <div key={index} className="mb-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-3 py-2">
                    <div className="mb-1.5 text-xs font-medium text-[color:var(--wf-text)]">{row.label}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.values.map((value, rank) => (
                        <div key={rank} className="text-center">
                          <div className="mb-0.5 text-[9px] text-[color:var(--wf-text-dim)]">R{rank}</div>
                          <div
                            className={[
                              "rounded border px-1.5 py-0.5 text-[11px] font-mono",
                              rank === row.values.length - 1
                                ? "border-[color:var(--wf-info)]/50 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)]",
                            ].join(" ")}
                          >
                            {value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : levelStats.length > 0 ? (
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Effects per Rank</div>
                <div className="space-y-1">
                  {levelStats.map((level, rank) => (
                    <div
                      key={rank}
                      className={[
                        "flex items-start gap-2 rounded px-2.5 py-1.5 text-xs",
                        rank === levelStats.length - 1
                          ? "border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)]"
                          : "bg-[color:var(--wf-surface-2)]",
                      ].join(" ")}
                    >
                      <span className="w-5 shrink-0 font-mono text-[color:var(--wf-text-dim)]">R{rank}</span>
                      <span className="text-[color:var(--wf-text)]">
                        {level.stats.map((stat, index) => (
                          <span key={index}>
                            {index > 0 ? "  ·  " : null}
                            {renderStatString(stat)}
                          </span>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-xs italic text-[color:var(--wf-text-dim)]">No effect data available.</div>
            )}
          </div>

          <ItemAcquisitionMethods catalogId={canonicalCatalogId} defaultExpanded />
        </div>
    </div>
  );
}

export default function ArcanesPage() {
  const counts = useTrackerStore((state) => state.state.inventory.counts ?? EMPTY_COUNTS);
  const arcaneRanksMap = useTrackerStore((state) => state.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
  const arcaneRankCountsMap = useTrackerStore((state) => state.state.inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANK_COUNTS);
  const arcaneUnknownRankCountsMap = useTrackerStore((state) => state.state.inventory.arcaneUnknownRankCounts ?? EMPTY_ARCANE_UNKNOWN_RANK_COUNTS);
  const addGoalCatalog = useTrackerStore((state) => state.addGoalCatalog);

  const [categoryFilters, setCategoryFilters] = useState<Partial<Record<ArcaneFilterCategory, TagFilterState>>>({});
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<ModSortKey>("az");
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>("all");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [selectedArcane, setSelectedArcane] = useState<ModEntry | null>(null);

  const { included: includedCategories, excluded: excludedCategories } = useMemo(
    () => splitTagFilterState(categoryFilters),
    [categoryFilters],
  );

  const filteredArcanes = useMemo(() => {
    const q = normalize(query.trim());
    let list = ARCANE_ENTRIES.filter((entry) => {
      const category = classifyArcaneCategory(entry);
      if (includedCategories.length > 0 && (!category || !includedCategories.includes(category))) return false;
      if (category && excludedCategories.includes(category)) return false;
      return true;
    });

    if (q) list = list.filter((entry) => normalize(entry.name).includes(q));

    list = list.filter((entry) => {
      const fallbackCount = Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0);
      const isOwned = hasOwnedArcane(arcaneRanksMap[entry.path], fallbackCount);
      return matchesOwnershipFilter(isOwned ? 1 : 0, ownershipFilter);
    });

    const compareNames = (left: ModEntry, right: ModEntry) =>
      left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" }) ||
      left.path.localeCompare(right.path);

    list.sort((left, right) => {
      if (sortKey === "az" || sortKey === "za") {
        const nameOrder = compareNames(left, right);
        return sortKey === "az" ? nameOrder : -nameOrder;
      }
      if (sortKey === "release-newest" || sortKey === "release-oldest") {
        const leftRelease = getSortableReleaseDate(ALL_ARCANES_BY_NAME[left.name]?.releaseDate, sortKey === "release-oldest" ? "oldest" : "newest");
        const rightRelease = getSortableReleaseDate(ALL_ARCANES_BY_NAME[right.name]?.releaseDate, sortKey === "release-oldest" ? "oldest" : "newest");
        if (leftRelease !== rightRelease) {
          return sortKey === "release-newest" ? (rightRelease > leftRelease ? 1 : -1) : (leftRelease > rightRelease ? 1 : -1);
        }
      }
      if (sortKey === "rarity-asc" || sortKey === "rarity-desc") {
        const leftRarity = rarityRank(ALL_ARCANES_BY_NAME[left.name]?.rarity?.toUpperCase());
        const rightRarity = rarityRank(ALL_ARCANES_BY_NAME[right.name]?.rarity?.toUpperCase());
        if (leftRarity !== rightRarity) return sortKey === "rarity-asc" ? leftRarity - rightRarity : rightRarity - leftRarity;
      }
      if (sortKey === "rank-asc" || sortKey === "rank-desc") {
        const leftRank = getArcaneMaxRank(left);
        const rightRank = getArcaneMaxRank(right);
        if (leftRank !== rightRank) return sortKey === "rank-asc" ? leftRank - rightRank : rightRank - leftRank;
      }
      if (sortKey === "owned-rank-asc" || sortKey === "owned-rank-desc") {
        const getOwnedRank = (entry: ModEntry) => {
          const rankCounts = arcaneRanksMap[entry.path] ?? {};
          const fallbackCount = Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0);
          const unknownRankCount = arcaneUnknownRankCountsMap[entry.path] ?? 0;
          return unknownRankCount > 0
            ? getHighestOwnedArcaneRank(rankCounts)
            : getHighestOwnedArcaneRankWithFallback(rankCounts, fallbackCount);
        };
        const leftRank = getOwnedRank(left) ?? -1;
        const rightRank = getOwnedRank(right) ?? -1;
        if (leftRank !== rightRank) return sortKey === "owned-rank-asc" ? leftRank - rightRank : rightRank - leftRank;
      }
      return compareNames(left, right);
    });

    return list;
  }, [arcaneRanksMap, arcaneUnknownRankCountsMap, counts, excludedCategories, includedCategories, ownershipFilter, query, sortKey]);

  const {
    scrollportRef,
    contentRef,
    rowsAnchorRef,
    windowState,
    recompute,
    resetScroll,
  } = useCollectionVirtualWindow(filteredArcanes.length, LEDGER_ROW_HEIGHT, LEDGER_OVERSCAN);
  const mobileFilterKey = useMemo(
    () => `${query}|${sortKey}|${ownershipFilter}|${JSON.stringify(categoryFilters)}`,
    [categoryFilters, ownershipFilter, query, sortKey],
  );
  const [mobilePagination, setMobilePagination] = useState<{ key: string; count: number }>({ key: "", count: 60 });
  const mobileVisibleCount = mobilePagination.key === mobileFilterKey ? mobilePagination.count : 60;
  const activeFilterCount = countTriStateFilters(categoryFilters) + (ownershipFilter !== "all" ? 1 : 0);
  const arcaneBrowseGridClasses = "grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_84px] xl:grid-cols-[minmax(0,1.8fr)_92px_minmax(0,1fr)_84px]";
  const toggleArcaneSort = (ascending: ModSortKey, descending: ModSortKey, initial: "ascending" | "descending" = "ascending") => {
    setSortKey((current) => {
      if (current === ascending) return descending;
      if (current === descending) return ascending;
      return initial === "ascending" ? ascending : descending;
    });
  };
  const clearFilters = () => {
    setCategoryFilters({});
    setOwnershipFilter("all");
  };

  useEffect(() => {
    resetScroll();
  }, [categoryFilters, ownershipFilter, query, sortKey, resetScroll]);

  const activeFilters: CollectionActiveFilter[] = [];
  for (const [key, state] of Object.entries(categoryFilters) as Array<[ArcaneFilterCategory, TagFilterState]>) {
    const label = ARCANE_CATEGORIES.find((entry) => entry.key === key)?.label ?? key;
    activeFilters.push({
      id: `category-${key}`,
      label: `Category: ${label} ${state === "include" ? "included" : "excluded"}`,
      onRemove: () => setCategoryFilters((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      }),
    });
  }
  if (ownershipFilter !== "all") {
    activeFilters.push({ id: "ownership", label: ownershipFilter === "owned" ? "Owned" : "Unowned", onRemove: () => setOwnershipFilter("all") });
  }

  const ownedArcanesCount = useMemo(
    () =>
      ARCANE_ENTRIES.reduce((sum, entry) => {
        const fallbackCount = Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0);
        return sum + (hasOwnedArcane(arcaneRanksMap[entry.path], fallbackCount) ? 1 : 0);
      }, 0),
    [arcaneRanksMap, counts],
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <WorkspaceHero
        eyebrow="Inventory & Catalog"
        title="Arcanes"
        titleId="arcanes-page-title"
        description="Track owned Arcane rank stacks, R0 copy requirements to max, and verified drop or vendor routes."
        className="shrink-0"
        stats={(
          <>
            <WorkspaceStat label="Showing" value={filteredArcanes.length.toLocaleString()} />
            <WorkspaceStat label="Owned Arcanes" value={ownedArcanesCount.toLocaleString()} />
          </>
        )}
      />

      <WorkspaceSplitPane
        inspectorOpen={Boolean(selectedArcane)}
        inspectorTitle={selectedArcane?.name ?? "Arcane inspector"}
        onCloseInspector={() => setSelectedArcane(null)}
        inspector={selectedArcane ? <ArcaneDetail entry={selectedArcane} onClose={() => setSelectedArcane(null)} /> : null}
        emptyInspector={(
          <div className="flex flex-1 items-center justify-center p-6">
            <WorkspaceEmptyState
              title="Select an arcane"
              description="Choose any arcane to inspect rank effects, R0 copies needed to max, owned rank stacks, and verified acquisition routes."
              className="w-full"
            />
          </div>
        )}
        master={
          <section
            aria-labelledby="arcanes-page-title"
            className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)]"
          >
            <CatalogControlBand
              query={query}
              onQueryChange={(value) => {
                setQuery(value);
                setSelectedArcane(null);
              }}
              sortValue={sortKey}
              onSortChange={(value) => setSortKey(value as ModSortKey)}
              onClearDetail={() => setSelectedArcane(null)}
              hasSelection={Boolean(selectedArcane)}
              rowCount={filteredArcanes.length}
              activeFilterCount={activeFilterCount}
              filtersExpanded={filtersExpanded}
              onToggleFilters={() => setFiltersExpanded((open) => !open)}
            />

            <CollectionRefineBand title="Arcane categories" className="shrink-0 border-b border-[color:var(--wf-border-subtle)]">
              <CollectionChipRail>
                <SubPill label="All" active={Object.keys(categoryFilters).length === 0} onClick={() => setCategoryFilters({})} />
                {ARCANE_CATEGORIES.filter((entry) => entry.key !== "all").map((entry) => {
                  const key = entry.key as ArcaneFilterCategory;
                  return (
                    <SubPill
                      key={entry.key}
                      label={entry.label}
                      active={categoryFilters[key] === "include"}
                      onClick={() =>
                        setCategoryFilters((current) => {
                          const next = { ...current };
                          if (next[key] === "include") delete next[key];
                          else next[key] = "include";
                          return next;
                        })
                      }
                    />
                  );
                })}
              </CollectionChipRail>
            </CollectionRefineBand>

            <CollectionActiveFilterSummary filters={activeFilters} onClear={clearFilters} />

            <CollectionFilterDisclosure id="arcanes-advanced-filters" expanded={filtersExpanded}>
              <div className="grid gap-4">
                <CollectionRefineGroup label="Ownership">
                  <WorkspaceFilterGroup className="gap-2">
                    <OwnershipPill label="All" active={ownershipFilter === "all"} onClick={() => setOwnershipFilter("all")} />
                    <OwnershipPill label="Owned" active={ownershipFilter === "owned"} onClick={() => setOwnershipFilter("owned")} />
                    <OwnershipPill label="Unowned" active={ownershipFilter === "unowned"} onClick={() => setOwnershipFilter("unowned")} />
                  </WorkspaceFilterGroup>
                </CollectionRefineGroup>
              </div>
            </CollectionFilterDisclosure>

            <CollectionScrollSurface
              scrollportRef={scrollportRef}
              contentRef={contentRef}
              onScroll={recompute}
              ariaLabel="Arcanes catalog and results"
              className="bg-[color:var(--wf-bg-canvas)]"
            >
              {filteredArcanes.length === 0 ? (
                <WorkspaceEmptyState
                  title="No arcanes match the current filters"
                  description="Try clearing search text or active category and ownership filters."
                  actionLabel="Reset filters"
                  onAction={clearFilters}
                  className="m-4"
                />
              ) : (
                <div>
                  <div className="space-y-2 p-3 md:hidden">
                    {filteredArcanes.slice(0, mobileVisibleCount).map((entry) => {
                      const isSelected = selectedArcane?.path === entry.path;
                      const fallbackCount = Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0);
                      const maxRank = getArcaneMaxRank(entry);
                      const rankCounts = arcaneRanksMap[entry.path] ?? {};
                      const unknownRankCopies = arcaneUnknownRankCountsMap[entry.path] ?? 0;
                      const highestRank = unknownRankCopies > 0
                        ? getHighestOwnedArcaneRank(rankCounts)
                        : getHighestOwnedArcaneRankWithFallback(rankCounts, fallbackCount);
                      const rarity = (ALL_ARCANES_BY_NAME[entry.name]?.rarity ?? "").toUpperCase();
                      const category = classifyArcaneCategory(entry);
                      return (
                        <article
                          key={entry.path}
                          className={[
                            "rounded-2xl border p-3 transition-colors",
                            isSelected
                              ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                              : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]",
                          ].join(" ")}
                        >
                          <button
                            type="button"
                            className="flex w-full min-w-0 items-start justify-between gap-3 text-left"
                            onClick={() => setSelectedArcane(entry)}
                          >
                            <span className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{entry.name}</span>
                            <WikiLink name={entry.name} />
                          </button>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className={["rounded-full border px-2 py-0.5 font-medium", rarityBg(rarity), rarityColor(rarity)].join(" ")}>
                              {rarity ? rarity.charAt(0) + rarity.slice(1).toLowerCase() : "Arcane"}
                            </span>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">
                              {category ?? "General"}
                            </span>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">
                              Max R{maxRank}
                            </span>
                            {highestRank !== null || unknownRankCopies > 0 ? (
                              <span className="rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-success)]">
                                {unknownRankCopies > 0 ? highestRank !== null ? `≥R${highestRank}` : "Rank ?" : `R${highestRank}`}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs text-[color:var(--wf-text-muted)]">
                              Owned rank: {highestRank === null ? "—" : `R${highestRank}`}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                className="min-h-[40px] rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)]"
                                onClick={() => addGoalCatalog(modKey(entry.path), 1, "arcane")}
                              >
                                Goal
                              </button>
                              <button
                                type="button"
                                className="min-h-[40px] rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)]"
                                onClick={() => setSelectedArcane(entry)}
                              >
                                Edit rank
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                    {filteredArcanes.length > mobileVisibleCount ? (
                      <div className="pt-2 text-center">
                        <WorkspaceAction
                          onClick={() =>
                            setMobilePagination((current) => ({
                              key: mobileFilterKey,
                              count: (current.key === mobileFilterKey ? current.count : 60) + 60,
                            }))
                          }
                          className="min-h-11 w-full text-xs"
                        >
                          Load more ({Math.min(mobileVisibleCount, filteredArcanes.length).toLocaleString()} of {filteredArcanes.length.toLocaleString()})
                        </WorkspaceAction>
                      </div>
                    ) : null}
                  </div>

                  <div role="table" aria-label="Arcanes catalog results" className="hidden min-w-0 md:block">
                    <div
                      role="row"
                      className={["sticky top-0 z-20 grid gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)] backdrop-blur", arcaneBrowseGridClasses].join(" ")}
                    >
                      <CollectionSortHeader
                        label="Item"
                        active={sortKey === "az" || sortKey === "za"}
                        direction={sortKey === "za" ? "descending" : "ascending"}
                        ascendingLabel="A to Z"
                        descendingLabel="Z to A"
                        onClick={() => toggleArcaneSort("az", "za")}
                      />
                      <div className="hidden xl:block">
                        <CollectionSortHeader
                          label="Release"
                          active={sortKey === "release-newest" || sortKey === "release-oldest"}
                          direction={sortKey === "release-oldest" ? "ascending" : "descending"}
                          initialDirection="descending"
                          ascendingLabel="Oldest first"
                          descendingLabel="Newest first"
                          onClick={() => toggleArcaneSort("release-oldest", "release-newest", "descending")}
                        />
                      </div>
                      <CollectionSortHeader
                        label="Highest Owned Rank"
                        active={sortKey === "owned-rank-asc" || sortKey === "owned-rank-desc"}
                        direction={sortKey === "owned-rank-desc" ? "descending" : "ascending"}
                        initialDirection="descending"
                        ascendingLabel="Low to High"
                        descendingLabel="High to Low"
                        onClick={() => toggleArcaneSort("owned-rank-asc", "owned-rank-desc", "descending")}
                      />
                      <div role="columnheader" aria-label="Actions" />
                    </div>
                    <div ref={rowsAnchorRef} role="rowgroup" className="relative" style={{ height: filteredArcanes.length * LEDGER_ROW_HEIGHT }}>
                      <div
                        role="presentation"
                        className="absolute left-0 right-0 px-4 py-2"
                        style={{ transform: `translateY(${windowState.start * LEDGER_ROW_HEIGHT}px)` }}
                      >
                        {filteredArcanes.slice(windowState.start, windowState.end).map((entry) => {
                          const isSelected = selectedArcane?.path === entry.path;
                          const rankCounts = arcaneRanksMap[entry.path] ?? {};
                          const exactOwnedCopies = formatArcaneRankCounts(
                            arcaneRankCountsMap[entry.path],
                            arcaneUnknownRankCountsMap[entry.path] ?? 0,
                          );
                          const fallbackCount = Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0);
                          const unknownRankCopies = arcaneUnknownRankCountsMap[entry.path] ?? 0;
                          const highestOwnedRank = unknownRankCopies > 0
                            ? getHighestOwnedArcaneRank(rankCounts)
                            : getHighestOwnedArcaneRankWithFallback(rankCounts, fallbackCount);
                          return (
                            <div key={entry.path} role="row" className={["mb-1 grid min-h-[52px] items-center gap-2", arcaneBrowseGridClasses].join(" ")}>
                              <div role="cell" className="min-w-0">
                                <button
                                  type="button"
                                  className={[
                                    "flex w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                                    isSelected
                                      ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                      : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                  ].join(" ")}
                                  onClick={() => setSelectedArcane(isSelected ? null : entry)}
                                >
                                  <span className="truncate font-medium">{entry.name}</span>
                                  {highestOwnedRank !== null || unknownRankCopies > 0 ? (
                                    <span
                                      title={unknownRankCopies > 0 ? "Some copies have unknown rank; displayed rank is the known minimum." : undefined}
                                      className="shrink-0 rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-success)]"
                                    >
                                      {unknownRankCopies > 0 ? highestOwnedRank !== null ? `≥R${highestOwnedRank}` : "Rank ?" : `R${highestOwnedRank}`}
                                    </span>
                                  ) : null}
                                  {exactOwnedCopies ? (
                                    <span className="hidden max-w-[140px] truncate text-[10px] text-[color:var(--wf-text-muted)] 2xl:inline" title={exactOwnedCopies}>
                                      {exactOwnedCopies}
                                    </span>
                                  ) : null}
                                </button>
                              </div>
                              <div role="cell" className="hidden px-2 text-xs text-[color:var(--wf-text-muted)] xl:block">
                                {formatReleaseDate(ALL_ARCANES_BY_NAME[entry.name]?.releaseDate) ?? "—"}
                              </div>
                              <div role="cell" className="min-w-0 px-1" onClick={(event) => event.stopPropagation()}>
                                <button
                                  type="button"
                                  className="min-h-9 max-w-full truncate rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-[11px] font-semibold text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                                  onClick={() => setSelectedArcane(entry)}
                                >
                                  Edit rank counts
                                </button>
                              </div>
                              <div role="cell" className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    addGoalCatalog(modKey(entry.path), 1, "arcane");
                                  }}
                                  title="Add this arcane to your goals"
                                >
                                  Goal
                                </button>
                                <WikiLink name={entry.name} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </CollectionScrollSurface>
          </section>
        }
      />
    </div>
  );
}
