import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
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
  WorkspaceStat,
} from "../components/workspace/WorkspaceChrome";
import { openSearchDetailFromWorkspace } from "../domain/search/searchDetailNavigation";
import {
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
import { BufferedSearchInput } from "../components/collection/BufferedSearchInput";
import { useCollectionVirtualWindow } from "../components/collection/useCollectionVirtualWindow";
import { useBelowLgViewport } from "../lib/useIsMobileViewport";
import {
  formatMarketPriceTooltip,
  formatPlatPrice,
  lookupMarketPrice,
  useMarketPrices,
} from "../lib/warframeMarket";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { buildArcaneBrowseEntries, type ArcaneBrowseEntry as ModEntry } from "../domain/catalog/arcaneBrowseCatalog";
import { CodexReleasePicker } from "../components/codex/CodexReleasePicker";
import { useSpecialistCodexReleaseFilter } from "../domain/codex/specialistReleaseSync";
import type { CodexReleaseFilter } from "../domain/codex/releaseVersion";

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

const RARITY_ORDER: Record<string, number> = { COMMON: 0, UNCOMMON: 1, RARE: 2, LEGENDARY: 3 };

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
      className="inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-[color:var(--wf-text-dim)] transition-colors hover:text-[color:var(--wf-text)]"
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
  releaseFilter,
  onReleaseFilterChange,
  isLoadingReleaseDataset,
  releaseDatasetError,
  onRetryReleaseDataset,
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
  releaseFilter: CodexReleaseFilter;
  onReleaseFilterChange: (next: CodexReleaseFilter) => void;
  isLoadingReleaseDataset: boolean;
  releaseDatasetError: string | null;
  onRetryReleaseDataset: () => void;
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
    <WorkspaceCommandBar className="relative z-30 rounded-t-2xl rounded-b-none border-0 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-none">
      <div className="flex flex-wrap items-center gap-2">
        <BufferedSearchInput
          type="search"
          aria-label="Search arcane catalog"
          className="min-h-10 min-w-[180px] flex-1 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
          value={query}
          onValueChange={onQueryChange}
          placeholder="Search arcanes..."
        />
        <CodexReleasePicker
          value={releaseFilter}
          onChange={onReleaseFilterChange}
          compact
        />
        {isLoadingReleaseDataset ? (
          <span role="status" className="text-xs text-[color:var(--wf-text-muted)]">
            Loading update index…
          </span>
        ) : releaseDatasetError ? (
          <button
            type="button"
            onClick={onRetryReleaseDataset}
            className="min-h-11 sm:min-h-9 rounded-lg border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger)]/10 px-2.5 py-1 text-xs font-medium text-[color:var(--wf-danger)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
          >
            Update index error · Retry
          </button>
        ) : null}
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

function openArcaneDossier(entry: ModEntry) {
  openSearchDetailFromWorkspace({ kind: "arcane", id: entry.path });
}

export default function ArcanesPage() {
  const counts = useTrackerStore((state) => state.state.inventory.counts ?? EMPTY_COUNTS);
  const arcaneRanksMap = useTrackerStore((state) => state.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
  const arcaneRankCountsMap = useTrackerStore((state) => state.state.inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANK_COUNTS);
  const arcaneUnknownRankCountsMap = useTrackerStore((state) => state.state.inventory.arcaneUnknownRankCounts ?? EMPTY_ARCANE_UNKNOWN_RANK_COUNTS);
  const addGoalCatalog = useTrackerStore((state) => state.addGoalCatalog);

  const isCompactViewport = useBelowLgViewport();
  const marketIndex = useMarketPrices();
  const [categoryFilters, setCategoryFilters] = useState<Partial<Record<ArcaneFilterCategory, TagFilterState>>>({});
  const [query, setQuery] = useState("");
  const codexRelease = useSpecialistCodexReleaseFilter("arcanes", {
    onInitialQuery: setQuery,
  });
  const {
    releaseFilter: codexReleaseFilter,
    resolvedRange: codexResolvedRange,
    matchesPath: matchesCodexPath,
  } = codexRelease;
  const [sortKey, setSortKey] = useState<ModSortKey>("az");
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>("all");
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const { included: includedCategories, excluded: excludedCategories } = useMemo(
    () => splitTagFilterState(categoryFilters),
    [categoryFilters],
  );

  const filteredArcanes = useMemo(() => {
    if (codexReleaseFilter.mode !== "any" && !codexResolvedRange.valid) {
      return [];
    }

    const q = normalize(query.trim());
    let list = ARCANE_ENTRIES.filter((entry) => {
      if (codexReleaseFilter.mode !== "any" && !matchesCodexPath(entry.path)) {
        return false;
      }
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
        const leftDate = (ALL_ARCANES_BY_PATH[left.path] ?? ALL_ARCANES_BY_NAME[left.name])?.releaseDate;
        const rightDate = (ALL_ARCANES_BY_PATH[right.path] ?? ALL_ARCANES_BY_NAME[right.name])?.releaseDate;
        const leftRelease = getSortableReleaseDate(leftDate, sortKey === "release-oldest" ? "oldest" : "newest");
        const rightRelease = getSortableReleaseDate(rightDate, sortKey === "release-oldest" ? "oldest" : "newest");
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
  }, [
    arcaneRanksMap,
    arcaneUnknownRankCountsMap,
    codexReleaseFilter.mode,
    codexResolvedRange.valid,
    counts,
    matchesCodexPath,
    excludedCategories,
    includedCategories,
    ownershipFilter,
    query,
    sortKey,
  ]);

  const {
    scrollportRef,
    contentRef,
    rowsAnchorRef,
    windowState,
    recompute,
    resetScroll,
  } = useCollectionVirtualWindow(filteredArcanes.length, LEDGER_ROW_HEIGHT, LEDGER_OVERSCAN);
  const mobileFilterKey = useMemo(
    () => `${query}|${sortKey}|${ownershipFilter}|${JSON.stringify(codexRelease.releaseFilter)}|${JSON.stringify(categoryFilters)}`,
    [categoryFilters, codexRelease.releaseFilter, ownershipFilter, query, sortKey],
  );
  const [mobilePagination, setMobilePagination] = useState<{ key: string; count: number }>({ key: "", count: 60 });
  const mobileVisibleCount = mobilePagination.key === mobileFilterKey ? mobilePagination.count : 60;
  const activeFilterCount =
    countTriStateFilters(categoryFilters) +
    (ownershipFilter !== "all" ? 1 : 0) +
    (codexRelease.releaseFilter.mode !== "any" ? 1 : 0);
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
    codexRelease.setReleaseFilter({ mode: "any" });
  };

  useEffect(() => {
    resetScroll();
  }, [categoryFilters, codexRelease.releaseFilter, ownershipFilter, query, sortKey, resetScroll]);

  const activeFilters: CollectionActiveFilter[] = [];
  if (codexRelease.releaseFilter.mode !== "any") {
    activeFilters.push({
      id: "codex-release",
      label: `Added in: ${codexRelease.resolvedRange.chipLabel}`,
      onRemove: () => codexRelease.setReleaseFilter({ mode: "any" }),
    });
  }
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
        actions={(
          <button
            type="button"
            onClick={() =>
              codexRelease.handoffContext
                ? codexRelease.returnToCodex(query)
                : codexRelease.browseInCodex(query)
            }
            className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
          >
            {codexRelease.handoffContext ? "← Return to Codex" : "Browse in Codex"}
          </button>
        )}
        stats={(
          <>
            <WorkspaceStat label="Catalog" value={ARCANE_ENTRIES.length.toLocaleString()} />
            <WorkspaceStat label="Owned Arcanes" value={ownedArcanesCount.toLocaleString()} />
          </>
        )}
      />

      <section
        aria-labelledby="arcanes-page-title"
        className="flex min-h-0 flex-1 flex-col rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)]"
      >
        <CatalogControlBand
          query={query}
          onQueryChange={(value) => setQuery(value)}
          releaseFilter={codexRelease.releaseFilter}
          onReleaseFilterChange={codexRelease.setReleaseFilter}
          isLoadingReleaseDataset={codexRelease.isLoadingDataset}
          releaseDatasetError={codexRelease.datasetError}
          onRetryReleaseDataset={codexRelease.retryLoadDataset}
          sortValue={sortKey}
          onSortChange={(value) => setSortKey(value as ModSortKey)}
          onClearDetail={() => {}}
          hasSelection={false}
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
              className="rounded-b-2xl bg-[color:var(--wf-bg-canvas)]"
            >
              {codexRelease.isLoadingDataset ? (
                <WorkspaceEmptyState
                  title="Loading Warframe update index…"
                  description="Matching arcanes against the selected Warframe update cycle."
                  className="m-4"
                />
              ) : codexRelease.datasetError ? (
                <WorkspaceEmptyState
                  title="Could not load Warframe update index"
                  description={codexRelease.datasetError}
                  actionLabel="Retry"
                  onAction={codexRelease.retryLoadDataset}
                  className="m-4"
                />
              ) : filteredArcanes.length === 0 ? (
                <WorkspaceEmptyState
                  title="No arcanes match the current filters"
                  description="Try clearing search text or active category and ownership filters."
                  actionLabel="Reset filters"
                  onAction={clearFilters}
                  className="m-4"
                />
              ) : (
                <div>
                  {isCompactViewport ? (
                  <div className="space-y-2 p-3 lg:hidden">
                    {filteredArcanes.slice(0, mobileVisibleCount).map((entry) => {
                      const isSelected = false;
                      const fallbackCount = Number(counts[modKey(entry.path)] ?? counts[entry.path] ?? 0);
                      const maxRank = getArcaneMaxRank(entry);
                      const rankCounts = arcaneRanksMap[entry.path] ?? {};
                      const unknownRankCopies = arcaneUnknownRankCountsMap[entry.path] ?? 0;
                      const highestRank = unknownRankCopies > 0
                        ? getHighestOwnedArcaneRank(rankCounts)
                        : getHighestOwnedArcaneRankWithFallback(rankCounts, fallbackCount);
                      const rarity = (ALL_ARCANES_BY_NAME[entry.name]?.rarity ?? "").toUpperCase();
                      const category = classifyArcaneCategory(entry);
                      const marketPrice = lookupMarketPrice(marketIndex, { uniqueName: entry.path, name: entry.name });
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
                          <div className="flex min-w-0 items-start gap-2.5">
                            <CatalogThumb catalogId={`items:${entry.path}`} entityKind="arcane" name={entry.name} size="md" />
                            <button
                              type="button"
                              className="flex min-w-0 flex-1 items-start justify-between gap-3 text-left"
                              onClick={() => openArcaneDossier(entry)}
                            >
                              <span className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{entry.name}</span>
                              <WikiLink name={entry.name} />
                            </button>
                          </div>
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
                            {marketPrice && marketPrice.avgPrice !== null ? (
                              <span
                                title={formatMarketPriceTooltip(marketPrice, marketIndex?.generatedAtIso)}
                                className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-mono font-semibold text-[color:var(--wf-accent-text)]"
                              >
                                ~{formatPlatPrice(marketPrice.avgPrice)}
                                {marketPrice.maxRankAvgPrice && marketPrice.maxRank ? ` · R${marketPrice.maxRank} ~${formatPlatPrice(marketPrice.maxRankAvgPrice)}` : ""}
                              </span>
                            ) : null}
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
                                onClick={() => openArcaneDossier(entry)}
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

                  ) : (
                  <div role="table" aria-label="Arcanes catalog results" className="hidden min-w-0 lg:block">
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
                          const isSelected = false;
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
                          const marketPrice = lookupMarketPrice(marketIndex, { uniqueName: entry.path, name: entry.name });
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
                                  onClick={() => openArcaneDossier(entry)}
                                >
                                  <CatalogThumb catalogId={`items:${entry.path}`} entityKind="arcane" name={entry.name} size="xs" />
                                  <span className="min-w-0 flex-1 truncate font-medium">{entry.name}</span>
                                  {marketPrice && marketPrice.avgPrice !== null ? (
                                    <span
                                      title={formatMarketPriceTooltip(marketPrice, marketIndex?.generatedAtIso)}
                                      className="shrink-0 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-accent-text)]"
                                    >
                                      ~{formatPlatPrice(marketPrice.avgPrice)}
                                    </span>
                                  ) : null}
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
                                  onClick={() => openArcaneDossier(entry)}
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
                  )}
                </div>
              )}
        </CollectionScrollSurface>
      </section>
    </div>
  );
}
