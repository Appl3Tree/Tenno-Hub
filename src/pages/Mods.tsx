// src/pages/Mods.tsx
import React, { Suspense, useMemo, useState, useEffect } from "react";
import type { ReactNode } from "react";
import { useTrackerStore } from "../store/store";
import { isHiddenModPath } from "../domain/catalog/modCatalog";
import { loadEntityDetail, type EntityDetail } from "../domain/catalog/entityDetailsLoader";
import { POLARITIES, polImg, type Polarity } from "./mods/rivenModalHelpers";

const CustomRivenModal = React.lazy(() => import("./mods/CustomRivenModal"));
import { FULL_CATALOG } from "../domain/catalog/loadFullCatalog";
import { CURRENT_RIVEN_STAT_MULTIPLIER, formatRivenStatValue, getCustomRivenStatDef, type CustomRivenRecord as CustomRivenInventoryRecord, type CustomRivenStatValue } from "../domain/rivens";
import { withManualReleaseDateFallback } from "../catalog/items/manualReleaseDates";
import MODS_RAW from "../data/_generated/mods-lean.auto.json";
import ALL_RAW from "../data/_generated/wfcd-mods-catalog.auto.json";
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
  CollectionChipRail,
  CollectionActiveFilterSummary,
  CollectionFilterDisclosure,
  CollectionFiltersToggle,
  CollectionModeBand,
  CollectionModeButton,
  CollectionRefineBand,
  CollectionRefineGroup,
  CollectionSortHeader,
  CollectionScrollSurface,
  type CollectionActiveFilter,
} from "../components/collection/CollectionLedgerShell";
import { useCollectionVirtualWindow } from "../components/collection/useCollectionVirtualWindow";
import { getEntityImageUrl } from "../utils/entityImage";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import ModRankInventoryEditor from "../components/ModRankInventoryEditor";
import { getModRankInventorySnapshot } from "../domain/logic/modInventory";
import { InfoHint } from "../ui/components/InfoHint";

const EMPTY_CUSTOM_RIVENS: CustomRivenInventoryRecord[] = [];
const RIVEN_TEMPLATE_CATALOG = FULL_CATALOG.idsBySource.rivens.flatMap((catalogId) => {
    const record = FULL_CATALOG.recordsById[catalogId];
    return record?.isDisplayable ? [{ catalogId, name: record.displayName, path: record.path }] : [];
  });

// Build a lookup from All.json keyed by uniqueName — includes Mods + Arcanes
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
  baseDrain?: number;
  fusionLimit?: number;
  isExilus?: boolean;
  isAugment?: boolean;
  isUtility?: boolean;
  isPrime?: boolean;
  imageName?: string;
  levelStats?: { stats: string[] }[];
  drops?: AllModDrop[];
  introduced?: { name: string; date?: string };
  releaseDate?: string;
  tradable?: boolean;
  transmutable?: boolean;
  description?: string;
  modSet?: string;
  modSetValues?: number[];
  polarity?: string;
  wikiaThumbnail?: string;
  wikiaUrl?: string;
}
const VANILLA_DATE = "2012-10-25";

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


function isLegacyFocusNodePath(path: string | undefined): boolean {
  return typeof path === "string" && path.startsWith("/Lotus/Upgrades/Focus/");
}


type ModSortKey =
  | "az"
  | "za"
  | "release-newest"
  | "release-oldest"
  | "polarity-asc"
  | "polarity-desc"
  | "rarity-asc"
  | "rarity-desc"
  | "count-asc"
  | "count-desc"
  | "rank-asc"
  | "rank-desc"
  | "owned-rank-asc"
  | "owned-rank-desc";

const ALL_MODS_BY_PATH: Record<string, AllModEntry> = {};
// Name-based fallback — used when mods.json path doesn't match All.json uniqueName
const ALL_MODS_BY_NAME: Record<string, AllModEntry> = {};
for (const item of ALL_RAW as AllModEntry[]) {
  const entry = withManualReleaseDateFallback(item as AllModEntry);
  if (!entry.uniqueName) continue;
  if (entry.category === "Mods") {
    const existing = ALL_MODS_BY_PATH[entry.uniqueName];
    if (!existing || (entry.levelStats && !existing.levelStats)) {
      ALL_MODS_BY_PATH[entry.uniqueName] = entry as AllModEntry;
    }
    // Name index — prefer entries with levelStats
    if (entry.name) {
      const existingByName = ALL_MODS_BY_NAME[entry.name];
      if (!existingByName || (entry.levelStats && !existingByName.levelStats)) {
        ALL_MODS_BY_NAME[entry.name] = entry as AllModEntry;
      }
    }
  } else if (entry.category === "Arcanes") {
    ALL_MODS_BY_PATH[entry.uniqueName] = entry as AllModEntry;
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface LocKeyWordScript {
  [key: string]: number[] | string | unknown;
}

interface ModUpgrade {
  UpgradeType?: string;
  Value?: number;
  DisplayAsPercent?: number;
  OperationType?: string;
  LocTag?: string;
  LocKeyWordScript?: LocKeyWordScript;
}

interface ModData {
  ArtifactPolarity?: string;
  BaseDrain?: string;
  FusionLimit?: string;
  FusionLimitRange?: [number, number];
  ItemCompatibility?: string;
  Upgrades?: ModUpgrade[];
  Rarity?: string;
}

interface ModEntry {
  path: string;
  name: string;
  categories?: string[];
  parent?: string;
  data?: ModData;
  parents?: string[];
}

type OwnershipFilter = "all" | "owned" | "unowned";

const EMPTY_COUNTS: Record<string, number> = {};
const EMPTY_MOD_RANKS: Record<string, number> = {};
const EMPTY_MOD_RANK_COUNTS: Record<string, Record<string, number>> = {};
const EMPTY_MOD_UNKNOWN_RANK_COUNTS: Record<string, number> = {};
function modKey(path: string): string { return `mods:${path}`; }
function formatModRankCounts(rankCounts: Record<string, number> | undefined, unknownCount = 0): string {
  const parts = Object.entries(rankCounts ?? {})
    .filter(([, copies]) => copies > 0)
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([rank, copies]) => "R" + rank + " × " + copies);
  if (unknownCount > 0) parts.push("Unknown rank × " + unknownCount);
  return parts.join(" · ");
}
type ModGroup =
  | "all"
  | "warframes"
  | "weapons"
  | "companions"
  | "archwing"
  | "necramechs"
  | "kdrives"
  | "augments"
  | "conclave"
  | "railjack"
  | "parazon"
  | "antique"
  | "rivens";

type ModSubtype =
  | "all"
  | "primary"
  | "rifle"
  | "assault-rifle"
  | "shotgun"
  | "sniper"
  | "bow"
  | "pistol"
  | "tome"
  | "melee"
  | "companion"
  | "robotic"
  | "sentinel"
  | "moa"
  | "hound"
  | "beast"
  | "beast-claws"
  | "kubrow"
  | "kavat"
  | "predasite"
  | "vulpaphyla"
  | "archwing"
  | "archgun"
  | "archmelee"
  | "warframe-augment"
  | "weapon-augment";

type ModSpecialFlag = "aura" | "stance" | "exilus";
type TagFilterState = "include" | "exclude";


type ParazonFilter = "requiem" | "antivirus";

// ─── Constants ────────────────────────────────────────────────────────────────

const MOD_GROUPS: { key: ModGroup; label: string }[] = [
  { key: "all", label: "All" },
  { key: "warframes", label: "Warframes" },
  { key: "weapons", label: "Weapons" },
  { key: "companions", label: "Companions" },
  { key: "archwing", label: "Archwing" },
  { key: "necramechs", label: "Necramechs" },
  { key: "kdrives", label: "K-Drives" },
  { key: "augments", label: "Augments" },
  { key: "conclave", label: "Conclave" },
  { key: "railjack", label: "Railjack" },
  { key: "parazon", label: "Parazon" },
  { key: "antique", label: "Antique" },
  { key: "rivens", label: "Rivens" },
];

const MOD_SUBTYPE_LABELS: Record<ModSubtype, string> = {
  all: "All",
  primary: "Primary",
  rifle: "Rifle",
  "assault-rifle": "Assault Rifle",
  shotgun: "Shotgun",
  sniper: "Sniper",
  bow: "Bow",
  pistol: "Pistol",
  tome: "Tome",
  melee: "Melee",
  companion: "Companion",
  robotic: "Robotic",
  sentinel: "Sentinel",
  moa: "Moa",
  hound: "Hound",
  beast: "Beast",
  "beast-claws": "Beast Claws",
  kubrow: "Kubrow",
  kavat: "Kavat",
  predasite: "Predasite",
  vulpaphyla: "Vulpaphyla",
  archwing: "Archwing",
  archgun: "Archwing Gun",
  archmelee: "Archwing Melee",
  "warframe-augment": "Warframe Augments",
  "weapon-augment": "Weapon Augments",
};

const MOD_GROUP_SUBTYPES: Partial<Record<ModGroup, ModSubtype[]>> = {
  weapons: ["primary", "rifle", "assault-rifle", "shotgun", "sniper", "bow", "pistol", "tome", "melee"],
  companions: ["companion", "robotic", "sentinel", "moa", "hound", "beast", "beast-claws", "kubrow", "kavat", "predasite", "vulpaphyla"],
  archwing: ["archwing", "archgun", "archmelee"],
  augments: ["warframe-augment", "weapon-augment"],
};

const MOD_SPECIAL_FLAG_ORDER: ModSpecialFlag[] = ["aura", "stance", "exilus"];
const MOD_SPECIAL_FLAG_LABELS: Record<ModSpecialFlag, string> = {
  aura: "Aura",
  stance: "Stance",
  exilus: "Exilus",
};


// Status effect PNG assets
const _statusImgs = import.meta.glob<string>("../assets/statuses/*.png", {
  eager: true,
  import: "default",
});
const STATUS_IMG: Record<string, string> = {};
for (const [p, url] of Object.entries(_statusImgs)) {
  const name = p.split("/").pop()!.replace(".png", "").toLowerCase();
  STATUS_IMG[name] = url;
}

// Map DT_ color tags → status image filenames (both bare and _COLOR variants)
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

/** Render a description/stat string:
 *  - Replaces <DT_*> / <DT_*_COLOR> tags with inline status icons
 *  - Strips other formatting tags (<AFFINITY_SHARE>, <HEALTH>, etc.)
 *  - Renders |VAR| placeholders as a subtle "mod-scaled" badge
 */
function renderStatString(stat: string): React.ReactNode {
  const cleaned = stat
    .replace(/<LINE_SEPARATOR>/g, " · ")
    .replace(/<LOWER_IS_BETTER>/g, "")
    .replace(/<[A-Z_]+_SECONDARY_COLOR>/g, "")
    .replace(/<\/[A-Z_]+_SECONDARY_COLOR>/g, "")
    .replace(/<(?!DT_)[A-Z_]+>/g, "");

  // Split on DT_ damage type tags, |VARIABLE| tokens, and newlines
  const parts = cleaned.split(/(<DT_[A-Z_]+>|\|[A-Z_0-9]+\||\n)/);
  if (parts.length === 1) return <>{cleaned}</>;

  const nodes: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === "\n") {
      nodes.push(<br key={i} />);
    } else if (part.startsWith("<DT_") && part.endsWith(">")) {
      const key = part.slice(1, -1).toLowerCase();
      const imgName = DT_TO_IMG[key];
      const imgUrl = imgName ? STATUS_IMG[imgName] : null;
      if (imgUrl) {
        nodes.push(
          <img
            key={i}
            src={imgUrl}
            alt={key.replace("dt_", "").replace("_color", "")}
            title={key
              .replace("dt_", "")
              .replace(/_color$/, "")
              .replace(/_/g, " ")}
            className="inline w-3.5 h-3.5 object-contain mx-0.5 -mt-0.5"
          />,
        );
      }
    } else if (part.startsWith("|") && part.endsWith("|")) {
      const label = part.slice(1, -1).toLowerCase().replace(/_/g, " ");
      nodes.push(
        <span
          key={i}
          className="inline-flex items-center rounded px-1 py-0 text-[10px] font-mono bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text-muted)] border border-[color:var(--wf-border-subtle)] mx-0.5"
          title="Exact value scales with Warframe stats and mods"
        >
          {label}
        </span>,
      );
    } else if (part) {
      nodes.push(<span key={i}>{part}</span>);
    }
  }
  return <>{nodes}</>;
}


/** Convert All.json polarity name (e.g. "naramon") to AP_ format (e.g. "AP_TACTIC")
 *  so it works with polImg() and polarityLabel() */
const POLARITY_NAME_TO_AP: Record<string, string> = {
  madurai: "AP_ATTACK",
  vazarin: "AP_DEFENSE",
  naramon: "AP_TACTIC",
  zenurik: "AP_POWER",
  umbra: "AP_UMBRA",
  unairu: "AP_WARD",
  penjaga: "AP_PENJAGA",
  any: "AP_ANY",
};
function toAP(polarity: string | undefined): string | undefined {
  if (!polarity) return undefined;
  if (polarity.startsWith("AP_")) return polarity; // already in AP_ format
  return POLARITY_NAME_TO_AP[polarity.toLowerCase()];
}

const POLARITY_AP_BY_KEY: Record<Polarity, string> = Object.fromEntries(
  POLARITIES.map((entry) => [entry.key, entry.ap]),
) as Record<Polarity, string>;

// Endo + credit base costs (EBC/CrBC) by rarity — verified from Warframe wiki
// Endo:   Common=10, Uncommon/Peculiar=20, Rare/Amalgam/Riven=30, Legendary=40
// Credit: Common=483, Uncommon/Peculiar=966, Rare/Amalgam/Riven=1449, Legendary=1932
const ENDO_BASE: Record<string, number> = {
  COMMON: 10,
  UNCOMMON: 20,
  PECULIAR: 20,
  RARE: 30,
  AMALGAM: 30,
  LEGENDARY: 40,
};
const CREDIT_BASE: Record<string, number> = {
  COMMON: 483,
  UNCOMMON: 966,
  PECULIAR: 966,
  RARE: 1449,
  AMALGAM: 1449,
  LEGENDARY: 1932,
};

/** Calculate total endo cost from fromRank (exclusive) to toRank (inclusive).
 *  Formula: sum of EBC × 2^r for r from fromRank to toRank-1
 *  Which equals: EBC × 2^fromRank × (2^(toRank-fromRank) - 1)
 */
function calcEndoCost(
  rarity: string | undefined,
  fromRank: number,
  toRank: number,
): number {
  const ebc = ENDO_BASE[rarity?.toUpperCase() ?? "COMMON"] ?? 10;
  if (toRank <= fromRank) return 0;
  // Sum EBC × 2^r for r = fromRank..toRank-1
  let total = 0;
  for (let r = fromRank; r < toRank; r++) {
    total += ebc * Math.pow(2, r);
  }
  return total;
}

/** Calculate total credit cost from fromRank (exclusive) to toRank (inclusive).
 *  Same formula structure as endo but using CrBC.
 */
function calcCreditCost(
  rarity: string | undefined,
  fromRank: number,
  toRank: number,
): number {
  const crbc = CREDIT_BASE[rarity?.toUpperCase() ?? "COMMON"] ?? 483;
  if (toRank <= fromRank) return 0;
  let total = 0;
  for (let r = fromRank; r < toRank; r++) {
    total += crbc * Math.pow(2, r);
  }
  return total;
}

const UPGRADE_TYPE_LABELS: Record<string, string> = {
  WEAPON_DAMAGE_AMOUNT: "Damage",
  WEAPON_FIRE_RATE: "Fire Rate",
  WEAPON_RELOAD_SPEED: "Reload Speed",
  WEAPON_AMMO_EFFICIENCY: "Ammo Efficiency",
  WEAPON_AMMO_MAX: "Ammo Max",
  WEAPON_MULTISHOT: "Multishot",
  WEAPON_RANGE: "Range",
  WEAPON_PUNCH_THROUGH: "Punch Through",
  WEAPON_ZOOM: "Zoom",
  WEAPON_CRITICAL_CHANCE: "Critical Chance",
  WEAPON_CRITICAL_DAMAGE: "Critical Damage",
  WEAPON_STATUS_CHANCE: "Status Chance",
  WEAPON_STATUS_DURATION: "Status Duration",
  WEAPON_RECOIL: "Recoil",
  WEAPON_SPREAD: "Accuracy",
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
  WEAPON_AMMO_CONSUME_RATE: "Ammo Consumption",
  AVATAR_ABILITY_STRENGTH: "Ability Strength",
  AVATAR_ABILITY_DURATION: "Ability Duration",
  AVATAR_ABILITY_RANGE: "Ability Range",
  AVATAR_ABILITY_EFFICIENCY: "Ability Efficiency",
  AVATAR_MAX_SHIELDS: "Shield Capacity",
  AVATAR_MAX_HEALTH: "Health",
  AVATAR_MAX_POWER: "Energy Max",
  AVATAR_POWER_REGEN: "Energy Regen",
  AVATAR_ARMOR: "Armor",
  AVATAR_SPRINT_BOOST: "Sprint Speed",
  AVATAR_ABILITY_AUGMENT: "Ability Augment",
  MELEE_ATTACK_SPEED: "Attack Speed",
  MELEE_CRITICAL_CHANCE: "Critical Chance",
  MELEE_CRITICAL_DAMAGE: "Critical Damage",
  MELEE_STATUS_CHANCE: "Status Chance",
  MELEE_RANGE: "Melee Range",
  MELEE_CHANNELING_EFFICIENCY: "Channeling Efficiency",
};

function labelForUpgradeType(type: string | undefined): string {
  if (!type) return "Effect";
  return (
    UPGRADE_TYPE_LABELS[type] ??
    type
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function decodeMaxRank(qa: string | undefined): number {
  switch (qa) {
    case "QA_NONE":
      return 0;
    case "QA_LOW":
      return 3;
    case "QA_MEDIUM":
      return 5;
    case "QA_HIGH":
      return 5;
    case "QA_VERY_HIGH":
      return 10;
    default:
      return 5;
  }
}

function decodeBaseDrain(qa: string | undefined): number {
  switch (qa) {
    case "QA_NONE":
      return 0;
    case "QA_LOW":
      return 2;
    case "QA_MEDIUM":
      return 4;
    case "QA_HIGH":
      return 6;
    case "QA_VERY_HIGH":
      return 10;
    default:
      return 4;
  }
}

function formatValue(v: number, displayAsPercent: number | undefined): string {
  if (displayAsPercent) {
    const pct = Math.round(v * 100 * 10) / 10;
    return (v >= 0 ? "+" : "") + pct + "%";
  }
  return (v >= 0 ? "+" : "") + String(Math.round(v * 100) / 100);
}

function polarityLabel(ap: string | undefined): string {
  const p = POLARITIES.find((x) => x.ap === ap);
  if (p) return p.label;
  if (ap === "AP_WARD") return "Aura";
  if (ap === "AP_PRECEPT") return "Precept";
  return ap ? ap.replace("AP_", "") : "—";
}

const RARITY_ORDER: Record<string, number> = { COMMON: 0, UNCOMMON: 1, RARE: 2, LEGENDARY: 3 };

function rarityRank(rarity: string | undefined): number {
  return RARITY_ORDER[rarity?.toUpperCase() ?? ""] ?? -1;
}

function modMaxRank(e: ModEntry): number {
  const fromData = e.data?.FusionLimitRange?.[1] ?? (e.data?.FusionLimit ? Number(e.data.FusionLimit) : undefined);
  if (typeof fromData === "number" && Number.isFinite(fromData)) return fromData;
  const allEntry = ALL_MODS_BY_PATH[e.path] ?? ALL_MODS_BY_NAME[e.name];
  return allEntry?.fusionLimit ?? 0;
}

function modRarity(e: ModEntry): string | undefined {
  const fromData = e.data?.Rarity;
  if (fromData) return fromData.toUpperCase();
  const allEntry = ALL_MODS_BY_PATH[e.path] ?? ALL_MODS_BY_NAME[e.name];
  return allEntry?.rarity?.toUpperCase();
}

function isTrainingModPath(path: string): boolean {
  return /\/(beginner|intermediate|expert)\//i.test(path);
}

function isBaseTemplateModPath(path: string): boolean {
  return /Base$/i.test(path);
}

function expectedBrowseFusionLimit(name: string): number {
  if (/^(Primed|Galvanized|Amalgam|Archon)\b/i.test(name)) return 10;
  if (/^Umbral\b/i.test(name)) return 10;
  if (/\b(Cannonade|Aptitude|Chamber|Acceleration|Barrage)\b/i.test(name)) return 10;
  if (/^Serration$/i.test(name)) return 10;
  return 5;
}

function normalizeBrowseModPath(path: string): string {
  return path
    .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
    .replace(/(Beginner|Intermediate|Expert)$/g, "");
}

function isBeginnerPath(path: string): boolean {
  return /\/beginner\//i.test(path) || /Beginner$/i.test(path);
}

function isExpertPath(path: string): boolean {
  return /\/expert\//i.test(path) || /Expert$/i.test(path);
}

const TRAINING_VARIANT_TIERS = new Map<string, "flawed" | "expert">();
for (const item of ALL_RAW as AllModEntry[]) {
  if (item.category !== "Mods" || !item.name || !item.uniqueName) continue;
  const normalizedPath = normalizeBrowseModPath(item.uniqueName);
  const key = `${item.name}||${normalizedPath}`;
  const current = TRAINING_VARIANT_TIERS.get(key);
  if (current) continue;

  const family = (ALL_RAW as AllModEntry[]).filter((candidate) =>
    candidate.category === "Mods" &&
    candidate.name === item.name &&
    candidate.uniqueName &&
    normalizeBrowseModPath(candidate.uniqueName) === normalizedPath,
  );
  const hasStandard = family.some((candidate) => {
    const path = candidate.uniqueName ?? "";
    return !isBeginnerPath(path) && !isExpertPath(path);
  });
  if (!hasStandard) continue;
  if (family.some((candidate) => isBeginnerPath(candidate.uniqueName ?? ""))) {
    TRAINING_VARIANT_TIERS.set(`${item.name}||${normalizedPath}||flawed`, "flawed");
  }
  if (family.some((candidate) => isExpertPath(candidate.uniqueName ?? ""))) {
    TRAINING_VARIANT_TIERS.set(`${item.name}||${normalizedPath}||expert`, "expert");
  }
}

function getModVariantTier(entry: ModEntry): "flawed" | "standard" | "expert" {
  const normalizedPath = normalizeBrowseModPath(entry.path);
  if (isBeginnerPath(entry.path) && TRAINING_VARIANT_TIERS.has(`${entry.name}||${normalizedPath}||flawed`)) {
    return "flawed";
  }
  if (isExpertPath(entry.path) && TRAINING_VARIANT_TIERS.has(`${entry.name}||${normalizedPath}||expert`)) {
    return "expert";
  }
  return "standard";
}

function getDisplayModName(entry: ModEntry): string {
  const tier = getModVariantTier(entry);
  if (tier === "flawed") return `${entry.name} (Flawed)`;
  if (tier === "expert") return `${entry.name} (Expert)`;
  return entry.name;
}

function getBrowseCompatKey(entry: ModEntry): string {
  return (
    ALL_MODS_BY_PATH[entry.path]?.compatName ??
    ALL_MODS_BY_NAME[entry.name]?.compatName ??
    entry.data?.ItemCompatibility ??
    ""
  );
}

function getBrowseModFamilyKey(entry: ModEntry): string {
  const variantTier = getModVariantTier(entry);
  return `${entry.name}||${variantTier}||${getBrowseCompatKey(entry)}`;
}

function browseModDedupScore(entry: ModEntry): number {
  const maxRank = modMaxRank(entry);
  let score = 0;
  const tier = getModVariantTier(entry);
  if (!isTrainingModPath(entry.path)) score += 1000;
  if (tier === "standard" && /\/intermediate\//i.test(entry.path)) score -= 250;
  if (!isBaseTemplateModPath(entry.path)) score += 500;
  if (entry.data) score += 100;
  score -= Math.abs(maxRank - expectedBrowseFusionLimit(entry.name)) * 10;
  score += maxRank;
  return score;
}

function dedupeBrowseMods(entries: ModEntry[]): ModEntry[] {
  const bestByFamily = new Map<string, { entry: ModEntry; score: number; rank: number }>();
  for (const entry of entries) {
    const key = getBrowseModFamilyKey(entry);
    const score = browseModDedupScore(entry);
    const rank = modMaxRank(entry);
    const current = bestByFamily.get(key);
    if (!current || score > current.score || (score === current.score && rank > current.rank)) {
      bestByFamily.set(key, { entry, score, rank });
    }
  }
  return [...bestByFamily.values()].map((value) => value.entry);
}

function getModAvailabilityNote(entry: ModEntry): string | null {
  if (getModVariantTier(entry) === "flawed") {
    return null;
  }
  if (getModVariantTier(entry) === "expert") {
    return "This expert-tier variant exists in the game data, but it does not appear to have ever been introduced into the live game.";
  }
  return null;
}


function getFlawedModCreditCost(rarity: string | undefined): number {
  switch ((rarity ?? "").toUpperCase()) {
    case "COMMON":
      return 10_000;
    case "UNCOMMON":
      return 20_000;
    case "RARE":
      return 30_000;
    default:
      return 20_000;
  }
}

function rarityColor(rarity: string | undefined): string {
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

function rarityBg(rarity: string | undefined): string {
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

function normalize(s: string): string {
  return s.toLowerCase();
}

// ─── Classification ────────────────────────────────────────────────────────────

interface ModTaxonomy {
  groups: Set<ModGroup>;
  subtypes: Set<ModSubtype>;
  flags: Set<ModSpecialFlag>;
}

const MOD_TAXONOMY_CACHE = new Map<string, ModTaxonomy>();

const KNOWN_GENERIC_COMPAT = new Set([
  "WARFRAME",
  "ANY",
  "COMPANION",
  "ROBOTIC",
  "BEAST",
  "AURA",
  "PRIMARY",
  "Melee",
  "Pistol",
  "Shotgun",
  "Rifle",
  "Assault Rifle",
  "Sniper",
  "Bow",
  "K-Drive",
  "Archwing",
  "Necramech",
  "Archgun",
  "Archmelee",
  "Moa",
  "Hound",
  "Kavat",
  "Kubrow",
  "Sentinel",
  "Parazon",
  "Tome",
  "Claws",
  "Daggers",
  "Dual Daggers",
  "Thrown Melee",
  "",
]);

function hasSpecificCompat(compatName: string): boolean {
  return !!compatName && !KNOWN_GENERIC_COMPAT.has(compatName);
}

function addWeaponSubtype(subtypes: Set<ModSubtype>, compatName: string, modType: string) {
  if (modType === "Shotgun Mod") {
    subtypes.add("shotgun");
    return;
  }
  if (modType === "Secondary Mod" || modType === "Tome Mod") {
    subtypes.add(compatName === "Tome" || modType === "Tome Mod" ? "tome" : "pistol");
    return;
  }
  if (modType === "Melee Mod" || modType === "Stance Mod") {
    subtypes.add("melee");
    return;
  }
  if (modType === "Primary Mod") {
    subtypes.add("primary");
    const upperCompat = compatName.toUpperCase();
    if (upperCompat === "RIFLE") subtypes.add("rifle");
    else if (upperCompat === "ASSAULT RIFLE") subtypes.add("assault-rifle");
    else if (upperCompat === "SNIPER") subtypes.add("sniper");
    else if (upperCompat === "BOW") subtypes.add("bow");
    else if (upperCompat === "SHOTGUN") subtypes.add("shotgun");
  }
}

function classifyCompanionSubtype(compatName: string): ModSubtype[] {
  const upperCompat = compatName.toUpperCase();
  const out: ModSubtype[] = ["companion"];
  if (upperCompat === "ROBOTIC") out.push("robotic");
  if (upperCompat === "BEAST") out.push("beast");
  if (upperCompat.includes("SENTINEL")) out.push("robotic", "sentinel");
  if (upperCompat === "MOA") out.push("robotic", "moa");
  if (upperCompat === "HOUND") out.push("robotic", "hound");
  if (upperCompat === "KUBROW") out.push("beast", "kubrow");
  if (upperCompat === "KAVAT") out.push("beast", "kavat");
  if (upperCompat.includes("PREDASITE")) out.push("beast", "predasite");
  if (upperCompat.includes("VULPAPHYLA")) out.push("beast", "vulpaphyla");
  if (upperCompat === "CLAWS") out.push("beast", "beast-claws");
  return out;
}

function getModTaxonomy(entry: ModEntry): ModTaxonomy {
  const path = entry.path ?? "";
  const cached = MOD_TAXONOMY_CACHE.get(path);
  if (cached) return cached;

  const compat = entry.data?.ItemCompatibility ?? "";
  const polarity = entry.data?.ArtifactPolarity ?? "";

  const allEntry = ALL_MODS_BY_PATH[path] ?? ALL_MODS_BY_NAME[entry.name ?? ""];
  const modType = allEntry?.type ?? "";
  const compatName = allEntry?.compatName ?? "";
  const pathLower = path.toLowerCase();
  const groups = new Set<ModGroup>();
  const subtypes = new Set<ModSubtype>();
  const flags = new Set<ModSpecialFlag>();

  const isAura = compatName === "AURA" || path.includes("/Mods/Aura/") || polarity === "AP_WARD";
  const isExilus = !!allEntry?.isExilus || path.includes("OrokinChallenge");
  const isConclave = pathLower.includes("/pvp") || pathLower.includes("pvpaugment");
  const isWarframeAugment = modType === "Warframe Mod" && hasSpecificCompat(compatName);
  const isWeaponAugment =
    (modType === "Primary Mod" ||
      modType === "Shotgun Mod" ||
      modType === "Secondary Mod" ||
      modType === "Tome Mod" ||
      modType === "Melee Mod") &&
    hasSpecificCompat(compatName);
  const isStance = modType === "Stance Mod" || modType === "Posture Mod";

  if (isAura) flags.add("aura");
  if (isExilus) flags.add("exilus");
  if (isStance) flags.add("stance");

  switch (modType) {
    case "Warframe Mod":
      groups.add("warframes");
      break;
    case "Primary Mod":
    case "Shotgun Mod":
    case "Secondary Mod":
    case "Tome Mod":
    case "Melee Mod":
      groups.add("weapons");
      addWeaponSubtype(subtypes, compatName, modType);
      break;
    case "Stance Mod":
      if (compatName.toLowerCase().includes("arch")) {
        groups.add("archwing");
        subtypes.add("archmelee");
      } else {
        groups.add("weapons");
        subtypes.add("melee");
      }
      break;
    case "Posture Mod":
      groups.add("companions");
      subtypes.add("companion");
      subtypes.add("beast");
      subtypes.add("beast-claws");
      break;
    case "Companion Mod":
      groups.add("companions");
      for (const subtype of classifyCompanionSubtype(compatName)) subtypes.add(subtype);
      break;
    case "Plexus Mod":
    case "Railjack Mod":
      groups.add("railjack");
      break;
    case "Archwing Mod":
      groups.add("archwing");
      subtypes.add("archwing");
      break;
    case "Arch-Gun Mod":
      groups.add("archwing");
      subtypes.add("archgun");
      break;
    case "Arch-Melee Mod":
      groups.add("archwing");
      subtypes.add("archmelee");
      break;
    case "Necramech Mod":
      groups.add("necramechs");
      break;
    case "K-Drive Mod":
      groups.add("kdrives");
      break;
    case "Parazon Mod":
      groups.add("parazon");
      break;
    case "Tektolyst Artifact Mod":
      groups.add("antique");
      break;
  }

  if (groups.size === 0) {
    if (compat.includes("Grimoire") || path.includes("Invocation")) {
      groups.add("weapons");
      subtypes.add("tome");
    } else if (compat.includes("TnHackingDevice") || compat.includes("HackingDevice")) {
      groups.add("parazon");
    } else if (compat.includes("Antique")) {
      groups.add("antique");
    } else if (isAura || compat.includes("PlayerPowerSuit")) {
      groups.add("warframes");
    } else if (compat.includes("ArchGun")) {
      groups.add("archwing");
      subtypes.add("archgun");
    } else if (compat.includes("ArchMeleeWeapon") || compat.includes("ArchMelee")) {
      groups.add("archwing");
      subtypes.add("archmelee");
    } else if (compat.includes("BaseMechSuit")) {
      groups.add("necramechs");
    } else if (compat.includes("HoverboardSuit")) {
      groups.add("kdrives");
    } else if (compat.includes("FlightJetPack")) {
      groups.add("archwing");
      subtypes.add("archwing");
    } else if (compat.includes("SentinelPowerSuit") || compat.includes("ZanukaPet") || compat.includes("MoaPet")) {
      groups.add("companions");
      subtypes.add("companion");
      subtypes.add("robotic");
    } else if (compat.includes("CatbrowPet") || compat.includes("BeastPet") || compat.includes("KubrowPet")) {
      groups.add("companions");
      subtypes.add("companion");
      subtypes.add("beast");
    } else if (compat.includes("Railjack") || compat.includes("CrewShip")) {
      groups.add("railjack");
    } else if (compat.includes("PlayerMeleeWeapon")) {
      groups.add("weapons");
      subtypes.add("melee");
    } else if (compat.includes("LotusPistol") || compat.includes("LotusAkimbo")) {
      groups.add("weapons");
      subtypes.add("pistol");
    } else if (
      compat.includes("LotusRifle") ||
      compat.includes("LotusShotgun") ||
      compat.includes("LotusBow") ||
      compat.includes("LotusLongGun")
    ) {
      groups.add("weapons");
      subtypes.add("primary");
    } else if (compat.includes("/Lotus/Powersuits/") && !compat.includes("PlayerPowerSuit")) {
      groups.add("augments");
      subtypes.add("warframe-augment");
    } else {
      groups.add("warframes");
    }
  }

  if (isWarframeAugment) {
    groups.add("augments");
    groups.add("warframes");
    subtypes.add("warframe-augment");
  }
  if (isWeaponAugment) {
    groups.add("augments");
    groups.add("weapons");
    subtypes.add("weapon-augment");
    addWeaponSubtype(subtypes, compatName, modType);
  }
  if (isConclave) groups.add("conclave");

  const isMeleeWeaponMod = groups.has("weapons") && subtypes.has("melee");
  const canUseExilus =
    groups.has("warframes") ||
    groups.has("archwing") ||
    (groups.has("weapons") && (subtypes.has("primary") || subtypes.has("pistol") || subtypes.has("melee")));

  if (!isMeleeWeaponMod) flags.delete("stance");
  if (!canUseExilus) flags.delete("exilus");

  const taxonomy = { groups, subtypes, flags };
  MOD_TAXONOMY_CACHE.set(path, taxonomy);
  return taxonomy;
}

// ─── Data Preparation ─────────────────────────────────────────────────────────
type RawSupplementEntry = { category?: string; name?: string; type?: string; compatName?: string; uniqueName?: string };


// Parse mods.json
const ALL_ENTRIES: ModEntry[] = Object.entries(MODS_RAW as Record<string, Record<string, unknown>>)
  .map(([path, val]) => ({ path, ...val }) as unknown as ModEntry)
  .filter((e) => e.name && typeof e.name === "string" && !isHiddenModPath(e.path));

// Mods (category "mod"), excluding OperatorSuit ones (those are arcanes)
const MOD_ENTRIES_BASE: ModEntry[] = ALL_ENTRIES.filter(
  (e) =>
    e.categories?.[0] === "mod" &&
    e.data?.ItemCompatibility !== "/Lotus/Powersuits/Operator/OperatorSuit",
);

// Supplement with mods from All.json that are missing from mods.json.
// This catches PvP/event/oddball mods like Air Martial that the builder can still surface.
const MODS_BASE_PATHS = new Set(MOD_ENTRIES_BASE.map((e) => e.path));
const ALL_MODS_SUPPLEMENT: ModEntry[] = (ALL_RAW as RawSupplementEntry[])
  .filter(
    (item) =>
      item.category === "Mods" &&
      item.name &&
      item.name !== "Unfused Artifact" &&
      item.type !== "Arcane" &&
      item.type !== "Focus Way" &&
      item.type !== "Mod Set Mod" &&
      !String(item.type ?? "").includes("Riven") &&
      item.compatName !== "Operator" &&
      !isLegacyFocusNodePath(String(item.uniqueName ?? "")) &&
      !isHiddenModPath(String(item.uniqueName ?? "")) &&
      !MODS_BASE_PATHS.has(String(item.uniqueName ?? "")),
  )
  .map((item) => ({
    path: item.uniqueName as string,
    name: item.name as string,
    categories: ["mod"] as string[],
    data: undefined,
  }));

const MOD_ENTRIES: ModEntry[] = [...MOD_ENTRIES_BASE, ...ALL_MODS_SUPPLEMENT];

// ─── Sub-components ───────────────────────────────────────────────────────────

function SubPill({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={[
        "px-2.5 py-1 rounded-md text-xs border transition-colors whitespace-nowrap",
        active
          ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] border-[color:var(--wf-selection-border)]"
          : "bg-transparent text-[color:var(--wf-text-muted)] border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
      ].join(" ")}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function cycleTagFilterState(current?: TagFilterState): TagFilterState | undefined {
  if (current === "include") return "exclude";
  if (current === "exclude") return undefined;
  return "include";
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

function FilterTagPill({
  label,
  state,
  onClick,
  title,
}: {
  label: ReactNode;
  state?: TagFilterState;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      className={[
        "px-2.5 py-1 rounded-md text-xs border transition-colors whitespace-nowrap",
        state === "include"
          ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] border-[color:var(--wf-selection-border)]"
          : state === "exclude"
            ? "bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)] border-[color:var(--wf-danger)]/50"
            : "bg-transparent text-[color:var(--wf-text-muted)] border-[color:var(--wf-border-subtle)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
      ].join(" ")}
      onClick={onClick}
    >
      <span className={state === "exclude" ? "line-through" : undefined}>
        {label}
      </span>
    </button>
  );
}

function OwnershipPill({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return <WorkspacePillButton label={label} active={active} onClick={onClick} />;
}

function matchesOwnershipFilter(totalOwned: number, filter: OwnershipFilter): boolean {
  if (filter === "owned") return totalOwned > 0;
  if (filter === "unowned") return totalOwned === 0;
  return true;
}

function CatalogControlBand({
  query,
  onQueryChange,
  queryPlaceholder,
  sortValue,
  onSortChange,
  sortOptions,
  onClearDetail,
  hasSelection,
  extraAction,
  rowCount,
  activeFilterCount,
  filtersExpanded,
  onToggleFilters,
  filterPanelId,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  queryPlaceholder: string;
  sortValue: string;
  onSortChange: (value: string) => void;
  sortOptions: Array<{ value: string; label: string }>;
  onClearDetail: () => void;
  hasSelection: boolean;
  extraAction?: ReactNode;
  rowCount: number;
  activeFilterCount: number;
  filtersExpanded: boolean;
  onToggleFilters: () => void;
  filterPanelId: string;
}) {
  return (
    <WorkspaceCommandBar className="rounded-none border-0 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-none">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Search mod catalog"
          className="min-h-10 min-w-[180px] flex-1 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={queryPlaceholder}
        />
        <select
          aria-label="Sort mod catalog"
          className="min-h-10 max-w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 py-2 text-xs text-[color:var(--wf-text-strong)]"
          value={sortValue}
          onChange={(event) => onSortChange(event.target.value)}
        >
          {sortOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <CollectionFiltersToggle
          count={activeFilterCount}
          expanded={filtersExpanded}
          onClick={onToggleFilters}
          controlsId={filterPanelId}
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
        {extraAction}
      </div>
    </WorkspaceCommandBar>
  );
}


function formatCustomRivenStatsLabel(stats: CustomRivenStatValue[]): string {
  return stats
    .filter((stat) => stat.value !== 0)
    .map((stat) => {
      const definition = getCustomRivenStatDef(stat.stat);
      if (!definition) return `${stat.value > 0 ? "+" : ""}${stat.value.toFixed(1)} ${stat.stat}`;
      return formatRivenStatValue(definition, stat.value);
    })
    .join("  ·  ");
}


// ─── Rank Cost Calculator ─────────────────────────────────────────────────────

function RankCostCalculator({
  maxRank,
  rarity,
}: {
  maxRank: number;
  rarity: string | undefined;
}) {
  const [fromRank, setFromRank] = useState(0);
  const [toRank, setToRank] = useState(maxRank);

  if (maxRank === 0) return null;

  const endoCost = calcEndoCost(rarity, fromRank, toRank);
  const creditCost = calcCreditCost(rarity, fromRank, toRank);

  const rankOptions = Array.from({ length: maxRank + 1 }, (_, i) => i);

  return (
    <details className="rounded-xl bg-[color:var(--wf-surface-1)] border border-[color:var(--wf-border-subtle)] p-3">
      <summary className="cursor-pointer text-xs font-semibold text-[color:var(--wf-text)]">Fusion Cost (Endo / Credits)</summary>
      <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 text-[color:var(--wf-text-muted)]">
          From rank
          <select
            value={fromRank}
            onChange={(e) => {
              const v = Number(e.target.value);
              setFromRank(v);
              if (toRank <= v) setToRank(Math.min(v + 1, maxRank));
            }}
            className="rounded bg-[color:var(--wf-surface-2)] border border-[color:var(--wf-border-subtle)] px-1.5 py-0.5 text-[color:var(--wf-text-strong)]"
          >
            {rankOptions.slice(0, maxRank).map((r) => (
              <option key={r} value={r}>
                R{r}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[color:var(--wf-text-muted)]">
          to rank
          <select
            value={toRank}
            onChange={(e) => {
              const v = Number(e.target.value);
              setToRank(v);
              if (fromRank >= v) setFromRank(Math.max(0, v - 1));
            }}
            className="rounded bg-[color:var(--wf-surface-2)] border border-[color:var(--wf-border-subtle)] px-1.5 py-0.5 text-[color:var(--wf-text-strong)]"
          >
            {rankOptions.slice(1).map((r) => (
              <option key={r} value={r}>
                R{r}
              </option>
            ))}
          </select>
        </label>
      </div>
      {fromRank < toRank ? (
        <div className="flex flex-wrap gap-4 text-sm">
          <div className="flex items-center gap-2">
            <span className="text-[color:var(--wf-text-muted)] text-xs">Endo</span>
            <span className="font-mono font-semibold text-amber-300">
              {endoCost.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[color:var(--wf-text-muted)] text-xs">Credits</span>
            <span className="font-mono font-semibold text-yellow-400">
              {creditCost.toLocaleString()}
            </span>
          </div>
        </div>
      ) : (
        <div className="text-xs text-[color:var(--wf-text-dim)]">
          Select a target rank higher than starting rank.
        </div>
      )}
      </div>
    </details>
  );
}



// ─── Drop Locations (legacy — uses modLocations.json enemy data) ───────────────

/** Build a Warframe wiki URL for any item/mod/arcane name */
function wikiUrl(name: string): string {
  const slug = name.trim().replace(/\s+/g, "_");
  return `https://wiki.warframe.com/w/${encodeURIComponent(slug)}`;
}

/** Small unobtrusive wiki link icon — opens wiki in a new tab */
function WikiLink({ name }: { name: string }) {
  return (
    <a
      href={wikiUrl(name)}
      target="_blank"
      rel="noopener noreferrer"
      title={`${name} on Warframe Wiki`}
      onClick={(e) => e.stopPropagation()}
      className="shrink-0 text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] transition-colors"
      aria-label={`${name} wiki`}
    >
      <svg
        className="w-3 h-3"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </svg>
    </a>
  );
}

// ─── Mod Detail Panel ─────────────────────────────────────────────────────────

function ModDetail({
  entry,
  isRiven = false,
  onClose,
}: {
  entry: ModEntry;
  isRiven?: boolean;
  onClose: () => void;
}) {
  const counts  = useTrackerStore((s) => s.state.inventory.counts ?? EMPTY_COUNTS);
  const modRanks = useTrackerStore((s) => s.state.inventory.modRanks ?? EMPTY_MOD_RANKS);
  const modRankCounts = useTrackerStore((s) => s.state.inventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS);
  const modUnknownRankCounts = useTrackerStore((s) => s.state.inventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
  const setCount = useTrackerStore((s) => s.setCount);
  const setModCount = useTrackerStore((s) => s.setModCount);
  const setModRankInventory = useTrackerStore((s) => s.setModRankInventory);
  const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
  const key = modKey(entry.path);
  const owned = counts[key] ?? 0;
  const data = entry.data;
  const [lazyDetail, setLazyDetail] = useState<EntityDetail | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadEntityDetail(entry.path).then((detail) => {
      if (!cancelled) setLazyDetail(detail);
    });
    return () => {
      cancelled = true;
    };
  }, [entry.path]);
  const baseAllEntry = ALL_MODS_BY_PATH[entry.path] ?? ALL_MODS_BY_NAME[entry.name ?? ""];
  const allEntry: AllModEntry | undefined = baseAllEntry
    ? (lazyDetail && lazyDetail.uniqueName === entry.path ? { ...baseAllEntry, ...(lazyDetail as Partial<AllModEntry>) } : baseAllEntry)
    : (lazyDetail && lazyDetail.uniqueName === entry.path ? (lazyDetail as unknown as AllModEntry) : undefined);

  const maxRank = isRiven
    ? (data?.FusionLimitRange?.[1] ?? 8)
    : (allEntry?.fusionLimit ?? decodeMaxRank(data?.FusionLimit));
  const rankInventory = getModRankInventorySnapshot(entry.path, owned, maxRank, modRanks[entry.path], modRankCounts, modUnknownRankCounts);
  const ownedRank = rankInventory.highestOwnedRank ?? 0;
  const baseDrain = allEntry?.baseDrain ?? decodeBaseDrain(data?.BaseDrain);
  const upgrades = data?.Upgrades ?? [];
  const polarity = data?.ArtifactPolarity ?? allEntry?.polarity;
  const rarityRaw = allEntry?.rarity ?? data?.Rarity ?? "COMMON";
  const rarity = rarityRaw.toUpperCase();
  // Clamp levelStats to maxRank+1 — All.json occasionally has more entries than fusionLimit
  const levelStats = (allEntry?.levelStats ?? []).slice(0, maxRank + 1);
  const canonicalCatalogId = allEntry?.catalogId
    ?? (FULL_CATALOG.recordsById[`mods:${entry.path}` as keyof typeof FULL_CATALOG.recordsById]
      ? `mods:${entry.path}`
      : `items:${entry.path}`);
  const displayName = getDisplayModName(entry);
  const availabilityNote = getModAvailabilityNote(entry);
  const flawedPurchaseNote = getModVariantTier(entry) === "flawed"
    ? `Sold from the Mod Storage Box near Cressa Tal in Iron Wake for ${getFlawedModCreditCost(rarityRaw).toLocaleString()} Credits.`
    : null;

  const rarityLabel = rarityRaw.charAt(0).toUpperCase() + rarityRaw.slice(1).toLowerCase();
  const imageUrl = getEntityImageUrl(allEntry);

  // Determine if this is a warframe augment (compatName is a specific warframe name, not a weapon type)
  const GENERIC_COMPAT = new Set(["WARFRAME","ANY","COMPANION","ROBOTIC","BEAST","PRIMARY","Melee",
    "Pistol","Shotgun","Rifle","Assault Rifle","Sniper","Bow","K-Drive","Archwing","Necramech",
    "Archgun","Archmelee","Moa","Hound","Kavat","Kubrow","Sentinel","Parazon","Tome","AURA",
    "Claws","Daggers","Dual Daggers","Thrown Melee","Plexus Mod","Railjack Mod",""]);
  const isWarframeAugment = allEntry?.isAugment && allEntry?.compatName && !GENERIC_COMPAT.has(allEntry.compatName);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto p-4 space-y-4">

        {/* ── Modal header ── */}
        <div className={["rounded-2xl border p-3.5 space-y-3", rarityBg(rarity)].join(" ")}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="text-base font-bold text-[color:var(--wf-text-strong)]">{displayName}</span>
              <WikiLink name={entry.name} />
            </div>
            <button
              type="button"
              className="hidden lg:inline-flex shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
              onClick={onClose}
            >
              Close
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={["text-xs font-semibold px-2 py-0.5 rounded-full border", rarityColor(rarity), rarityBg(rarity)].join(" ")}>
              {rarityLabel}
            </span>
            {polarity && (() => {
              const img = polImg(polarity);
              return img ? (
                <span className="rounded-full p-1 border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] flex items-center justify-center w-6 h-6" title={polarityLabel(polarity)}>
                  <img src={img} alt={polarityLabel(polarity)} className="w-4 h-4 object-contain pol-icon" />
                </span>
              ) : (
                <span className="text-xs rounded-full px-2 py-0.5 border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text)]">{polarityLabel(polarity)}</span>
              );
            })()}
            {maxRank > 0 && <span className="text-xs text-[color:var(--wf-text-muted)]">Max Rank {maxRank}</span>}
            {allEntry?.isExilus    && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)] font-semibold">EXILUS</span>}
            {allEntry?.isUtility   && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)] font-semibold">UTILITY</span>}
            {allEntry?.isPrime     && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)] font-semibold">PRIME</span>}
            {isWarframeAugment     && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] font-semibold">AUGMENT</span>}
            {allEntry?.tradable    && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text-muted)]">Tradable</span>}
            {allEntry?.transmutable && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text-muted)]">Transmutable</span>}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[color:var(--wf-text-muted)] mr-1">Owned</span>
              <button
                type="button"
                className="min-h-10 min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:bg-[color:var(--wf-hover)] text-[color:var(--wf-text-strong)] font-bold text-sm flex items-center justify-center disabled:opacity-40"
                disabled={owned <= 0}
                onClick={() => isRiven
                  ? setCount(key, Math.max(0, owned - 1))
                  : setModCount(entry.path, Math.max(0, owned - 1), ownedRank)}
                title="Decrease count"
                aria-label="Decrease owned mod count"
              >−</button>
              <span className={["min-w-8 text-center text-sm font-mono font-semibold", owned > 0 ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-dim)]"].join(" ")}>{owned}</span>
              <button
                type="button"
                className="min-h-10 min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:bg-[color:var(--wf-hover)] text-[color:var(--wf-text-strong)] font-bold text-sm flex items-center justify-center"
                onClick={() => {
                  if (isRiven) setCount(key, owned + 1);
                  else setModCount(entry.path, owned + 1, maxRank);
                }}
                title="Increase count"
                aria-label="Increase owned mod count"
              >+</button>
            </div>
            {!isRiven && (
              <button
                type="button"
                className="min-h-10 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                onClick={() => addGoalCatalog(key, 1, "mod")}
                title="Add this mod to your goals"
              >
                Add Goal
              </button>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {allEntry?.description && (
            <p className="text-sm text-[color:var(--wf-text-muted)] leading-relaxed">{renderStatString(allEntry.description)}</p>
          )}

          {!isRiven && (
            <section className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-muted)]">Owned rank inventory</div>
              <ModRankInventoryEditor
                key={entry.path}
                defaultExpanded
                maxRank={maxRank}
                rankCounts={rankInventory.rankCounts}
                unknownCount={rankInventory.unknownCount}
                totalCount={rankInventory.totalCount}
                onChange={(nextRanks, nextUnknown) => setModRankInventory(entry.path, nextRanks, nextUnknown)}
              />
              <p className="mt-2 flex items-center gap-2 text-[11px] leading-4 text-[color:var(--wf-text-dim)]">
                <span>Record each rank you own.</span>
                <InfoHint label="Build Planner (owned mods)">Build Planner (owned mods) uses these ranks when choosing a build.</InfoHint>
              </p>
            </section>
          )}

          <div className="flex flex-wrap gap-2 text-[11px] text-[color:var(--wf-text-dim)]">
            {allEntry?.type        && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5">{allEntry.type}</span>}
            {allEntry?.compatName  && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5">Fits: {allEntry.compatName}</span>}
            {isWarframeAugment     && allEntry?.compatName && <span className="rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[color:var(--wf-accent-text)]">Augment for: {allEntry.compatName}</span>}
            {allEntry?.introduced  && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5">Added: {allEntry.introduced.name}</span>}
            {allEntry?.releaseDate && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5">{formatReleaseDate(allEntry.releaseDate) ?? allEntry.releaseDate}</span>}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]">
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={displayName}
                className="h-44 w-full object-contain p-4"
                loading="lazy"
              />
            ) : (
              <div className="flex h-32 items-center justify-center px-6 text-center text-sm text-[color:var(--wf-text-dim)]">
                No artwork available for this mod.
              </div>
            )}
          </div>

          {levelStats.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Effects per Rank</div>
              <div className="space-y-1">
                {levelStats.map((ls, r) => (
                  <div
                    key={r}
                    className={[
                      "flex items-start gap-2 rounded px-2.5 py-1.5 text-xs",
                      r === levelStats.length - 1
                        ? "bg-[color:var(--wf-info-soft)] border border-[color:var(--wf-info)]/40"
                        : "bg-[color:var(--wf-surface-2)]",
                    ].join(" ")}
                  >
                    <span className="shrink-0 text-[color:var(--wf-text-dim)] font-mono w-5">R{r}</span>
                    <span className="text-[color:var(--wf-text)]">
                      {ls.stats.map((s, si) => (
                        <span key={si}>{si > 0 && "  ·  "}{renderStatString(s)}</span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {levelStats.length === 0 && upgrades.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Effects</div>
              <div className="space-y-1.5">
                {upgrades.slice(0, 4).map((u, i) => {
                  if (!u.UpgradeType || u.Value === undefined) return null;
                  const label = labelForUpgradeType(u.UpgradeType);
                  const perRank = u.Value;
                  const maxVal = perRank * (maxRank > 0 ? maxRank + 1 : 1);
                  return (
                    <div key={i} className="rounded-lg bg-[color:var(--wf-surface-2)] border border-[color:var(--wf-border-subtle)] px-3 py-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs text-[color:var(--wf-text)]">{label}</span>
                        <span className="text-xs font-mono text-[color:var(--wf-text)]">
                          {formatValue(perRank, u.DisplayAsPercent)}&nbsp;/&nbsp;rank&nbsp;→&nbsp;
                          <span className="text-[color:var(--wf-info)] font-semibold">{formatValue(maxVal, u.DisplayAsPercent)}&nbsp;at&nbsp;R{maxRank}</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {baseDrain > 0 && maxRank > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)] mb-2">Mod Capacity Cost</div>
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: maxRank + 1 }, (_, r) => (
                  <div key={r} className="text-center">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mb-0.5">R{r}</div>
                    <div className="w-8 text-center rounded bg-[color:var(--wf-surface-2)] border border-[color:var(--wf-border-subtle)] py-1 text-xs text-[color:var(--wf-text)] font-mono">{baseDrain + r}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!isRiven && <RankCostCalculator maxRank={maxRank} rarity={rarity} />}

          <div className="space-y-3">
            {flawedPurchaseNote && (
              <div className="rounded-lg border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-3 py-2 text-xs leading-relaxed text-[color:var(--wf-text-strong)]">
                {flawedPurchaseNote}
              </div>
            )}
            {availabilityNote && (
              <div className="rounded-lg border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-3 py-2 text-xs leading-relaxed text-[color:var(--wf-warning)]">
                {availabilityNote}
              </div>
            )}
            <ItemAcquisitionMethods catalogId={canonicalCatalogId} defaultExpanded />
          </div>
        </div>
    </div>
  );
}

const LEDGER_ROW_HEIGHT = 56;
const LEDGER_OVERSCAN = 8;
const MOD_SORT_OPTIONS: Array<{ value: ModSortKey; label: string }> = [
  { value: "az", label: "Name A→Z" },
  { value: "za", label: "Name Z→A" },
  { value: "release-newest", label: "Release: Newest first" },
  { value: "release-oldest", label: "Release: Oldest first" },
  { value: "polarity-asc", label: "Polarity: A→Z" },
  { value: "polarity-desc", label: "Polarity: Z→A" },
  { value: "rarity-asc", label: "Rarity: Common → Legendary" },
  { value: "rarity-desc", label: "Rarity: Legendary → Common" },
  { value: "count-desc", label: "Count: High → Low" },
  { value: "count-asc", label: "Count: Low → High" },
  { value: "owned-rank-asc", label: "Owned Rank: Low → High" },
  { value: "owned-rank-desc", label: "Owned Rank: High → Low" },
  { value: "rank-asc", label: "Max Rank: Low → High" },
  { value: "rank-desc", label: "Max Rank: High → Low" },
];

function countTriStateFilters<T extends string>(filters: Partial<Record<T, TagFilterState>>) {
  return Object.keys(filters).length;
}

function ModsPage() {
  const counts = useTrackerStore((s) => s.state.inventory.counts ?? EMPTY_COUNTS);
  const modRanksMap = useTrackerStore((s) => s.state.inventory.modRanks ?? EMPTY_MOD_RANKS);
  const modRankCountsMap = useTrackerStore((s) => s.state.inventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS);
  const modUnknownRankCountsMap = useTrackerStore((s) => s.state.inventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
  const customRivens = useTrackerStore((s) => s.state.inventory.customRivens ?? EMPTY_CUSTOM_RIVENS);
  const setModCount = useTrackerStore((s) => s.setModCount);
  const setModRankInventory = useTrackerStore((s) => s.setModRankInventory);
  const upsertCustomRiven = useTrackerStore((s) => s.upsertCustomRiven);
  const deleteCustomRiven = useTrackerStore((s) => s.deleteCustomRiven);

  const [modGroup, setModGroup] = useState<ModGroup>("all");
  const [modSubtypeFilters, setModSubtypeFilters] = useState<Partial<Record<Exclude<ModSubtype, "all">, TagFilterState>>>({});
  const [modSpecialFlagFilters, setModSpecialFlagFilters] = useState<Partial<Record<ModSpecialFlag, TagFilterState>>>({});
  const [modPolarityFilters, setModPolarityFilters] = useState<Partial<Record<Polarity, TagFilterState>>>({});
  const [parazonFilters, setParazonFilters] = useState<Partial<Record<ParazonFilter, TagFilterState>>>({});
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<ModSortKey>("az");
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>("all");
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [selectedMod, setSelectedMod] = useState<ModEntry | null>(null);
  const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
  const [editingRiven, setEditingRiven] = useState<CustomRivenInventoryRecord | null>(null);
  const [rivenModalOpen, setRivenModalOpen] = useState(false);

  const { included: includedModSubtypes, excluded: excludedModSubtypes } = useMemo(
    () => splitTagFilterState(modSubtypeFilters),
    [modSubtypeFilters],
  );
  const { included: includedModFlags, excluded: excludedModFlags } = useMemo(
    () => splitTagFilterState(modSpecialFlagFilters),
    [modSpecialFlagFilters],
  );
  const { included: includedPolarities, excluded: excludedPolarities } = useMemo(
    () => splitTagFilterState(modPolarityFilters),
    [modPolarityFilters],
  );
  const { included: includedParazonFilters, excluded: excludedParazonFilters } = useMemo(
    () => splitTagFilterState(parazonFilters),
    [parazonFilters],
  );

  const filteredCustomRivens = useMemo(() => {
    const q = normalize(query.trim());
    let list = [...customRivens];
    if (q) {
      list = list.filter((riven) =>
        normalize(`${riven.name} ${riven.sourceWeaponName} ${formatCustomRivenStatsLabel(riven.stats)}`).includes(q),
      );
    }
    if (includedPolarities.length > 0) {
      list = list.filter((riven) => !!riven.polarity && includedPolarities.includes(riven.polarity as Polarity));
    }
    if (excludedPolarities.length > 0) {
      list = list.filter((riven) => !riven.polarity || !excludedPolarities.includes(riven.polarity as Polarity));
    }
    if (ownershipFilter === "unowned") return [];
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [customRivens, excludedPolarities, includedPolarities, ownershipFilter, query]);

  const filteredRivenStacks = useMemo(() => {
    if (ownershipFilter === "unowned" || includedPolarities.length > 0) return [];
    const q = normalize(query.trim());
    return RIVEN_TEMPLATE_CATALOG
      .map((record) => ({ ...record, quantity: counts[record.catalogId] ?? 0 }))
      .filter((record) => record.quantity > 0 &&
        (!q || normalize(`${record.name} ${record.path}`).includes(q)))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [counts, includedPolarities.length, ownershipFilter, query]);

  const availableModSubtypeOptions = useMemo<Array<Exclude<ModSubtype, "all">>>(() => {
    const orderedSubtypes = MOD_GROUP_SUBTYPES[modGroup];
    if (!orderedSubtypes || modGroup === "rivens" || modGroup === "all") return [];
    const options = new Set<Exclude<ModSubtype, "all">>();
    for (const entry of MOD_ENTRIES) {
      const taxonomy = getModTaxonomy(entry);
      if (!taxonomy.groups.has(modGroup)) continue;
      for (const subtype of taxonomy.subtypes) {
        if (subtype !== "all") options.add(subtype);
      }
    }
    return orderedSubtypes.filter(
      (subtype): subtype is Exclude<ModSubtype, "all"> => subtype !== "all" && options.has(subtype),
    );
  }, [modGroup]);

  const availableModSpecialFlags = useMemo<ModSpecialFlag[]>(() => {
    if (modGroup === "rivens") return [];
    const options = new Set<ModSpecialFlag>();
    for (const entry of MOD_ENTRIES) {
      const taxonomy = getModTaxonomy(entry);
      if (modGroup !== "all" && !taxonomy.groups.has(modGroup)) continue;
      for (const flag of taxonomy.flags) options.add(flag);
    }
    return MOD_SPECIAL_FLAG_ORDER.filter((flag) => options.has(flag));
  }, [modGroup]);

  const filteredMods = useMemo<ModEntry[]>(() => {
    const q = normalize(query.trim());
    if (modGroup === "rivens") return [];

    let list = MOD_ENTRIES.filter((entry) => {
      const taxonomy = getModTaxonomy(entry);
      if (modGroup !== "all" && !taxonomy.groups.has(modGroup)) return false;
      if (includedModSubtypes.length > 0 && !includedModSubtypes.some((subtype) => taxonomy.subtypes.has(subtype))) return false;
      if (excludedModSubtypes.length > 0 && excludedModSubtypes.some((subtype) => taxonomy.subtypes.has(subtype))) return false;
      if (includedModFlags.length > 0 && !includedModFlags.some((flag) => taxonomy.flags.has(flag))) return false;
      if (excludedModFlags.length > 0 && excludedModFlags.some((flag) => taxonomy.flags.has(flag))) return false;
      return true;
    });

    const showPolarityFilter =
      modGroup !== "all" &&
      modGroup !== "antique" &&
      modGroup !== "parazon";
    if (showPolarityFilter && (includedPolarities.length > 0 || excludedPolarities.length > 0)) {
      const includedPolarityAps = includedPolarities.map((key) => POLARITY_AP_BY_KEY[key]);
      const excludedPolarityAps = excludedPolarities.map((key) => POLARITY_AP_BY_KEY[key]);
      list = list.filter((entry) => {
        const polarity = entry.data?.ArtifactPolarity ?? toAP(ALL_MODS_BY_PATH[entry.path]?.polarity ?? ALL_MODS_BY_NAME[entry.name]?.polarity);
        if (includedPolarityAps.length > 0 && (!polarity || !includedPolarityAps.includes(polarity))) return false;
        if (excludedPolarityAps.length > 0 && !!polarity && excludedPolarityAps.includes(polarity)) return false;
        return true;
      });
    }

    if (modGroup === "parazon") {
      list = list.filter((entry) => {
        const isRequiem = Boolean(
          entry.name.match(/Ris|Fass|Vome|Xata|Khra|Jahu|Netra|Lohk|Naeg|Mend|Vis|Kel|Xol/i) ||
            entry.path.includes("Requiem"),
        );
        const isAntivirus = entry.name.includes("Antivirus") || entry.path.includes("Antivirus");
        if (includedParazonFilters.length > 0) {
          const matchesIncluded =
            (includedParazonFilters.includes("requiem") && isRequiem) ||
            (includedParazonFilters.includes("antivirus") && isAntivirus);
          if (!matchesIncluded) return false;
        }
        if (
          (excludedParazonFilters.includes("requiem") && isRequiem) ||
          (excludedParazonFilters.includes("antivirus") && isAntivirus)
        ) {
          return false;
        }
        return true;
      });
    }

    if (q) {
      list = list.filter((entry) => {
        const displayName = getDisplayModName(entry);
        return normalize(entry.name).includes(q) || normalize(displayName).includes(q);
      });
    }

    list = list.filter((entry) => matchesOwnershipFilter(counts[modKey(entry.path)] ?? 0, ownershipFilter));
    list = dedupeBrowseMods(list);

    const deduped = new Map<string, ModEntry>();
    for (const entry of list) {
      if (!deduped.has(entry.path)) deduped.set(entry.path, entry);
    }
    list = [...deduped.values()];

    const compareNames = (a: ModEntry, b: ModEntry) =>
      getDisplayModName(a).localeCompare(getDisplayModName(b), undefined, { numeric: true, sensitivity: "base" }) ||
      a.path.localeCompare(b.path);

    list.sort((a, b) => {
      if (sortKey === "az" || sortKey === "za") {
        const nameOrder = compareNames(a, b);
        return sortKey === "az" ? nameOrder : -nameOrder;
      }
      if (sortKey === "release-newest" || sortKey === "release-oldest") {
        const aRelease = getSortableReleaseDate((ALL_MODS_BY_PATH[a.path] ?? ALL_MODS_BY_NAME[a.name])?.releaseDate, sortKey === "release-oldest" ? "oldest" : "newest");
        const bRelease = getSortableReleaseDate((ALL_MODS_BY_PATH[b.path] ?? ALL_MODS_BY_NAME[b.name])?.releaseDate, sortKey === "release-oldest" ? "oldest" : "newest");
        if (aRelease !== bRelease) return sortKey === "release-newest" ? (bRelease > aRelease ? 1 : -1) : (aRelease > bRelease ? 1 : -1);
      }
      if (sortKey === "polarity-asc" || sortKey === "polarity-desc") {
        const aPolarity = a.data?.ArtifactPolarity ?? toAP((ALL_MODS_BY_PATH[a.path] ?? ALL_MODS_BY_NAME[a.name])?.polarity);
        const bPolarity = b.data?.ArtifactPolarity ?? toAP((ALL_MODS_BY_PATH[b.path] ?? ALL_MODS_BY_NAME[b.name])?.polarity);
        if (!!aPolarity !== !!bPolarity) return aPolarity ? -1 : 1;
        if (aPolarity && bPolarity) {
          const polarityOrder = polarityLabel(aPolarity).localeCompare(polarityLabel(bPolarity));
          if (polarityOrder !== 0) return sortKey === "polarity-asc" ? polarityOrder : -polarityOrder;
        }
      }
      if (sortKey === "rarity-asc" || sortKey === "rarity-desc") {
        const aRarity = rarityRank(modRarity(a));
        const bRarity = rarityRank(modRarity(b));
        if (aRarity !== bRarity) return sortKey === "rarity-asc" ? aRarity - bRarity : bRarity - aRarity;
      }
      if (sortKey === "count-asc" || sortKey === "count-desc") {
        const aCount = Number(counts[modKey(a.path)] ?? 0);
        const bCount = Number(counts[modKey(b.path)] ?? 0);
        if (aCount !== bCount) return sortKey === "count-asc" ? aCount - bCount : bCount - aCount;
      }
      if (sortKey === "rank-asc" || sortKey === "rank-desc") {
        const aRank = modMaxRank(a);
        const bRank = modMaxRank(b);
        if (aRank !== bRank) return sortKey === "rank-asc" ? aRank - bRank : bRank - aRank;
      }
      if (sortKey === "owned-rank-asc" || sortKey === "owned-rank-desc") {
        const aCount = Number(counts[modKey(a.path)] ?? 0);
        const bCount = Number(counts[modKey(b.path)] ?? 0);
        const aRank = aCount > 0
          ? getModRankInventorySnapshot(a.path, aCount, modMaxRank(a), modRanksMap[a.path], modRankCountsMap, modUnknownRankCountsMap).highestOwnedRank ?? -1
          : -1;
        const bRank = bCount > 0
          ? getModRankInventorySnapshot(b.path, bCount, modMaxRank(b), modRanksMap[b.path], modRankCountsMap, modUnknownRankCountsMap).highestOwnedRank ?? -1
          : -1;
        if (aRank !== bRank) return sortKey === "owned-rank-asc" ? aRank - bRank : bRank - aRank;
      }
      return compareNames(a, b);
    });

    return list;
  }, [
    counts,
    excludedModFlags,
    excludedModSubtypes,
    excludedParazonFilters,
    excludedPolarities,
    includedModFlags,
    includedModSubtypes,
    includedParazonFilters,
    includedPolarities,
    modGroup,
    modRanksMap,
    modRankCountsMap,
    modUnknownRankCountsMap,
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
  } = useCollectionVirtualWindow(filteredMods.length, LEDGER_ROW_HEIGHT, LEDGER_OVERSCAN);
  const showPolarityFilter =
    modGroup !== "all" &&
    modGroup !== "antique" &&
    modGroup !== "parazon";
  const showSubtypeRail = availableModSubtypeOptions.length > 0;
  const showFlagRail = modGroup === "parazon" || availableModSpecialFlags.length > 0;
  const showRefineBand = showSubtypeRail || showFlagRail || showPolarityFilter;
  const activeFilterCount =
    (modGroup !== "all" ? 1 : 0) +
    countTriStateFilters(modSubtypeFilters) +
    countTriStateFilters(modSpecialFlagFilters) +
    countTriStateFilters(modPolarityFilters) +
    countTriStateFilters(parazonFilters) +
    (ownershipFilter !== "all" ? 1 : 0);
  const mobileFilterKey = useMemo(
    () =>
      `${modGroup}|${query}|${sortKey}|${ownershipFilter}|${JSON.stringify(modSubtypeFilters)}|${JSON.stringify(modSpecialFlagFilters)}|${JSON.stringify(modPolarityFilters)}|${JSON.stringify(parazonFilters)}`,
    [modGroup, modPolarityFilters, modSpecialFlagFilters, modSubtypeFilters, ownershipFilter, parazonFilters, query, sortKey],
  );
  const [mobilePagination, setMobilePagination] = useState<{ key: string; count: number }>({ key: "", count: 60 });
  const mobileVisibleCount = mobilePagination.key === mobileFilterKey ? mobilePagination.count : 60;
  const modBrowseGridClasses = "grid-cols-[minmax(0,1.7fr)_minmax(0,0.85fr)_92px_minmax(0,0.95fr)_68px] xl:grid-cols-[minmax(0,1.7fr)_88px_minmax(0,0.85fr)_84px_92px_minmax(0,0.95fr)_68px]";
  const toggleModSort = (ascending: ModSortKey, descending: ModSortKey, initial: "ascending" | "descending" = "ascending") => {
    setSortKey((current) => {
      if (current === ascending) return descending;
      if (current === descending) return ascending;
      return initial === "ascending" ? ascending : descending;
    });
  };

  const resetFilters = () => {
    setModGroup("all");
    setModSubtypeFilters({});
    setModSpecialFlagFilters({});
    setModPolarityFilters({});
    setParazonFilters({});
    setOwnershipFilter("all");
    setSelectedMod(null);
  };

  const selectModGroup = (group: ModGroup) => {
    setModGroup(group);
    setModSubtypeFilters({});
    setModSpecialFlagFilters({});
    setModPolarityFilters({});
    setParazonFilters({});
    setSelectedMod(null);
  };

  useEffect(() => {
    resetScroll();
  }, [
    modGroup,
    modSubtypeFilters,
    modSpecialFlagFilters,
    modPolarityFilters,
    parazonFilters,
    ownershipFilter,
    query,
    sortKey,
    resetScroll,
  ]);

  const activeFilters: CollectionActiveFilter[] = [];
  const removeTag = <T extends string>(
    setter: React.Dispatch<React.SetStateAction<Partial<Record<T, TagFilterState>>>>,
    key: T,
  ) => setter((current) => {
    const next = { ...current };
    delete next[key];
    return next;
  });
  if (modGroup !== "all") {
    activeFilters.push({
      id: "group",
      label: `Category: ${MOD_GROUPS.find((group) => group.key === modGroup)?.label ?? modGroup}`,
      onRemove: () => selectModGroup("all"),
    });
  }
  for (const [key, state] of Object.entries(modSubtypeFilters) as Array<[Exclude<ModSubtype, "all">, TagFilterState]>) {
    activeFilters.push({ id: `subtype-${key}`, label: `Item type: ${MOD_SUBTYPE_LABELS[key]} ${state === "include" ? "included" : "excluded"}`, onRemove: () => removeTag(setModSubtypeFilters, key) });
  }
  for (const [key, state] of Object.entries(modSpecialFlagFilters) as Array<[ModSpecialFlag, TagFilterState]>) {
    activeFilters.push({ id: `flag-${key}`, label: `${MOD_SPECIAL_FLAG_LABELS[key]} ${state === "include" ? "included" : "excluded"}`, onRemove: () => removeTag(setModSpecialFlagFilters, key) });
  }
  for (const [key, state] of Object.entries(modPolarityFilters) as Array<[Polarity, TagFilterState]>) {
    const label = POLARITIES.find((polarity) => polarity.key === key)?.label ?? key;
    activeFilters.push({ id: `polarity-${key}`, label: `Polarity: ${label} ${state === "include" ? "included" : "excluded"}`, onRemove: () => removeTag(setModPolarityFilters, key) });
  }
  for (const [key, state] of Object.entries(parazonFilters) as Array<[ParazonFilter, TagFilterState]>) {
    const label = key === "requiem" ? "Requiem" : "Antivirus";
    activeFilters.push({ id: `parazon-${key}`, label: `Parazon: ${label} ${state === "include" ? "included" : "excluded"}`, onRemove: () => removeTag(setParazonFilters, key) });
  }
  if (ownershipFilter !== "all") {
    activeFilters.push({ id: "ownership", label: ownershipFilter === "owned" ? "Owned" : "Unowned", onRemove: () => setOwnershipFilter("all") });
  }

  const shownRowCount = modGroup === "rivens" ? filteredCustomRivens.length + filteredRivenStacks.length : filteredMods.length;
  const ownedModEntriesCount = useMemo(
    () => MOD_ENTRIES.reduce((sum, entry) => sum + ((counts[modKey(entry.path)] ?? 0) > 0 ? 1 : 0), 0),
    [counts],
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {rivenModalOpen && (
        <Suspense fallback={null}>
          <CustomRivenModal
            open={rivenModalOpen}
            initial={editingRiven}
            onClose={() => {
              setRivenModalOpen(false);
              setEditingRiven(null);
            }}
            onSave={(record) => {
              upsertCustomRiven(record);
              setRivenModalOpen(false);
              setEditingRiven(null);
            }}
          />
        </Suspense>
      )}

      <WorkspaceHero
        eyebrow="Inventory & Catalog"
        title="Mods"
        titleId="mods-page-title"
        description="Track owned mod ranks, Endo fusion costs, custom Rivens, and verified drop or vendor routes."
        className="shrink-0"
        stats={(
          <>
            <WorkspaceStat label="Showing" value={shownRowCount.toLocaleString()} />
            <WorkspaceStat label="Owned Mods" value={ownedModEntriesCount.toLocaleString()} />
            <WorkspaceStat label="Custom Rivens" value={customRivens.length.toLocaleString()} />
          </>
        )}
      />

      <WorkspaceSplitPane
        inspectorOpen={Boolean(selectedMod)}
        inspectorTitle={selectedMod ? getDisplayModName(selectedMod) : "Mod inspector"}
        onCloseInspector={() => setSelectedMod(null)}
        inspector={selectedMod ? <ModDetail entry={selectedMod} isRiven={modGroup === "rivens"} onClose={() => setSelectedMod(null)} /> : null}
        emptyInspector={(
          <div className="flex flex-1 items-center justify-center p-6">
            <WorkspaceEmptyState
              title="Select a mod"
              description="Choose any mod to inspect rank effects, Endo fusion costs, owned rank copies, and verified acquisition routes."
              className="w-full"
            />
          </div>
        )}
        master={
          <section
            aria-labelledby="mods-page-title"
            className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)]"
          >
            <CatalogControlBand
              query={query}
              onQueryChange={(value) => {
                setQuery(value);
                setSelectedMod(null);
              }}
              queryPlaceholder="Search mods, sets, or weapon families..."
              sortValue={sortKey}
              onSortChange={(value) => setSortKey(value as ModSortKey)}
              sortOptions={MOD_SORT_OPTIONS}
              onClearDetail={() => setSelectedMod(null)}
              hasSelection={Boolean(selectedMod)}
              rowCount={shownRowCount}
              activeFilterCount={activeFilterCount}
              filtersExpanded={filtersExpanded}
              onToggleFilters={() => setFiltersExpanded((open) => !open)}
              filterPanelId="mods-advanced-filters"
              extraAction={
                modGroup === "rivens" ? (
                  <WorkspaceAction
                    variant="gold"
                    onClick={() => {
                      setEditingRiven(null);
                      setRivenModalOpen(true);
                    }}
                    className="min-h-10 px-3 py-1.5 text-xs"
                  >
                    Add Riven
                  </WorkspaceAction>
                ) : undefined
              }
            />
            <CollectionModeBand className="shrink-0 overflow-x-auto" segmentedClassName="!w-max !min-w-full !flex-nowrap">
              <div className="contents">
                {MOD_GROUPS.map((group) => (
                  <CollectionModeButton
                    key={group.key}
                    active={modGroup === group.key}
                    onClick={() => selectModGroup(group.key)}
                  >
                    {group.label}
                  </CollectionModeButton>
                ))}
              </div>
            </CollectionModeBand>

            <CollectionActiveFilterSummary filters={activeFilters} onClear={resetFilters} />
            <CollectionFilterDisclosure id="mods-advanced-filters" expanded={filtersExpanded}>
              <div className="grid gap-3">
                <CollectionRefineGroup label="Ownership">
                  <WorkspaceFilterGroup className="gap-2">
                    <OwnershipPill label="All" active={ownershipFilter === "all"} onClick={() => setOwnershipFilter("all")} />
                    <OwnershipPill label="Owned" active={ownershipFilter === "owned"} onClick={() => setOwnershipFilter("owned")} />
                    <OwnershipPill label="Unowned" active={ownershipFilter === "unowned"} onClick={() => setOwnershipFilter("unowned")} />
                  </WorkspaceFilterGroup>
                </CollectionRefineGroup>

            {showRefineBand ? (
              <CollectionRefineBand title={`Refine ${MOD_GROUPS.find((group) => group.key === modGroup)?.label ?? "Mods"}`}>

                  {showSubtypeRail ? (
                    <CollectionRefineGroup label="Item Type">
                      <CollectionChipRail>
                          <SubPill
                            label="All"
                            active={Object.keys(modSubtypeFilters).length === 0}
                            onClick={() => setModSubtypeFilters({})}
                          />
                          {availableModSubtypeOptions.map((subtype) => (
                            <FilterTagPill
                              key={subtype}
                              label={MOD_SUBTYPE_LABELS[subtype]}
                              state={modSubtypeFilters[subtype]}
                              onClick={() =>
                                setModSubtypeFilters((current) => {
                                  const nextState = cycleTagFilterState(current[subtype]);
                                  const next = { ...current };
                                  if (!nextState) delete next[subtype];
                                  else next[subtype] = nextState;
                                  return next;
                                })
                              }
                            />
                          ))}
                      </CollectionChipRail>
                    </CollectionRefineGroup>
                  ) : null}

                  {showFlagRail ? (
                    <CollectionRefineGroup label={modGroup === "parazon" ? "Parazon Type" : "Special Slots"}>
                      <CollectionChipRail>
                          {modGroup === "parazon" ? (
                            <>
                              <SubPill
                                label="All"
                                active={Object.keys(parazonFilters).length === 0}
                                onClick={() => setParazonFilters({})}
                              />
                              {(["requiem", "antivirus"] as const).map((filter) => (
                                <FilterTagPill
                                  key={filter}
                                  label={filter === "requiem" ? "Requiem" : "Antivirus"}
                                  state={parazonFilters[filter]}
                                  onClick={() =>
                                    setParazonFilters((current) => {
                                      const nextState = cycleTagFilterState(current[filter]);
                                      const next = { ...current };
                                      if (!nextState) delete next[filter];
                                      else next[filter] = nextState;
                                      return next;
                                    })
                                  }
                                />
                              ))}
                            </>
                          ) : (
                            <>
                              <SubPill
                                label="All"
                                active={Object.keys(modSpecialFlagFilters).length === 0}
                                onClick={() => setModSpecialFlagFilters({})}
                              />
                              {availableModSpecialFlags.map((flag) => (
                                <FilterTagPill
                                  key={flag}
                                  label={MOD_SPECIAL_FLAG_LABELS[flag]}
                                  state={modSpecialFlagFilters[flag]}
                                  onClick={() =>
                                    setModSpecialFlagFilters((current) => {
                                      const nextState = cycleTagFilterState(current[flag]);
                                      const next = { ...current };
                                      if (!nextState) delete next[flag];
                                      else next[flag] = nextState;
                                      return next;
                                    })
                                  }
                                />
                              ))}
                            </>
                          )}
                      </CollectionChipRail>
                    </CollectionRefineGroup>
                  ) : null}

                  {showPolarityFilter ? (
                    <CollectionRefineGroup label="Polarity">
                      <CollectionChipRail>
                          <SubPill
                            label="All"
                            active={Object.keys(modPolarityFilters).length === 0}
                            onClick={() => setModPolarityFilters({})}
                          />
                          {POLARITIES.map((polarity) => {
                            const icon = polImg(polarity.ap);
                            return (
                              <FilterTagPill
                                key={polarity.key}
                                title={polarity.label}
                                state={modPolarityFilters[polarity.key]}
                                onClick={() =>
                                  setModPolarityFilters((current) => {
                                    const nextState = cycleTagFilterState(current[polarity.key]);
                                    const next = { ...current };
                                    if (!nextState) delete next[polarity.key];
                                    else next[polarity.key] = nextState;
                                    return next;
                                  })
                                }
                                label={
                                  icon ? (
                                    <img src={icon} alt={polarity.label} className="h-4 w-4 object-contain pol-icon" />
                                  ) : (
                                    <span>{polarity.label}</span>
                                  )
                                }
                              />
                            );
                          })}
                      </CollectionChipRail>
                    </CollectionRefineGroup>
                  ) : null}
              </CollectionRefineBand>
            ) : null}

              </div>
            </CollectionFilterDisclosure>

            <CollectionScrollSurface
              scrollportRef={scrollportRef}
              contentRef={contentRef}
              onScroll={recompute}
              ariaLabel="Mods catalog and results"
              className="bg-[color:var(--wf-bg-canvas)]"
            >
              {modGroup === "rivens" ? (
                filteredCustomRivens.length === 0 && filteredRivenStacks.length === 0 ? (
                  <WorkspaceEmptyState
                    title="No owned rivens match the current filters"
                    description="Adjust search or polarity filters, or add a custom Riven."
                    actionLabel="Reset filters"
                    onAction={resetFilters}
                    className="m-4"
                  />
                ) : (
                  <div className="p-3">
                    {filteredCustomRivens.length > 0 ? (
                      <div className="space-y-2">
                        {filteredCustomRivens.map((riven) => (
                          <div key={riven.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-medium text-[color:var(--wf-text-strong)]">{riven.name}</span>
                                <span className="shrink-0 text-[11px] font-medium text-[color:var(--wf-warning)]">Riven</span>
                              </div>
                              <div className="mt-1 text-[11px] text-[color:var(--wf-text-dim)]">
                                {riven.sourceWeaponName} · {Math.abs(riven.sourceWeaponDisposition - CURRENT_RIVEN_STAT_MULTIPLIER) > 1e-6
                                  ? <span>Disposition updated <InfoHint label="Riven disposition">This Riven keeps its saved disposition while using the current weapon disposition for calculations.</InfoHint></span>
                                  : <InfoHint label="Riven disposition">Current weapon disposition applied.</InfoHint>} · Drain {riven.drain}
                              </div>
                              <div className="mt-1 text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                                {riven.stats.length > 0
                                  ? formatCustomRivenStatsLabel(riven.stats)
                                  : "Stats incomplete — open Edit to fill missing weapon or rank."}
                              </div>
                              {riven.importSource === "alecaframe" ? (
                                <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                  AlecaFrame · {riven.sourceRank === null || riven.sourceRank === undefined ? "rank not recorded" : "rank " + riven.sourceRank}
                                  {riven.rerolls === null || riven.rerolls === undefined ? "" : " · " + riven.rerolls + " rerolls"}
                                  {riven.importStatus && riven.importStatus !== "ready" ? <InfoHint label="Import details">Import status: {riven.importStatus.replaceAll("-", " ")}</InfoHint> : null}
                                </div>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRiven(riven);
                                  setRivenModalOpen(true);
                                }}
                                className="min-h-10 rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-xs text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteCustomRiven(riven.id)}
                                className="min-h-10 rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-xs text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-danger)]/60 hover:text-[color:var(--wf-danger)]"
                              >
                                Delete
                              </button>
                              <WikiLink name={riven.sourceWeaponName} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {filteredRivenStacks.length > 0 ? (
                      <section aria-label="Unpersonalized Riven stacks" className={filteredCustomRivens.length > 0 ? "mt-5 border-t border-[color:var(--wf-border-subtle)] pt-4" : ""}>
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text)]">Riven type stacks</h2>
                        <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                          Veiled or unrolled Rivens (counts only, no individual rolls recorded).
                        </p>
                        <div className="mt-3 space-y-2">
                          {filteredRivenStacks.map((record) => (
                            <div key={record.catalogId} className="flex items-center justify-between gap-3 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2">
                              <span className="min-w-0 truncate text-sm font-medium text-[color:var(--wf-text)]">{record.name}</span>
                              <span className="shrink-0 text-xs text-[color:var(--wf-text-muted)]">× {record.quantity.toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </section>
                    ) : null}
                  </div>
                )
              ) : filteredMods.length === 0 ? (
                <WorkspaceEmptyState
                  title="No mods match the current filters"
                  description="Try clearing search text or active category, polarity, and ownership filters."
                  actionLabel="Reset filters"
                  onAction={resetFilters}
                  className="m-4"
                />
              ) : (
                <div>
                  <div className="space-y-2 p-3 md:hidden">
                    {filteredMods.slice(0, mobileVisibleCount).map((entry) => {
                      const isSelected = selectedMod?.path === entry.path;
                      const ownedCount = Number(counts[modKey(entry.path)] ?? 0);
                      const maxRank = modMaxRank(entry);
                      const allEntry = ALL_MODS_BY_PATH[entry.path] ?? ALL_MODS_BY_NAME[entry.name];
                      const polarity = entry.data?.ArtifactPolarity ?? toAP(allEntry?.polarity);
                      const rarity = (entry.data?.Rarity ?? allEntry?.rarity ?? "").toUpperCase();
                      const rankInventory = getModRankInventorySnapshot(
                        entry.path,
                        ownedCount,
                        maxRank,
                        modRanksMap[entry.path],
                        modRankCountsMap,
                        modUnknownRankCountsMap,
                      );
                      const ownedRank = rankInventory.highestOwnedRank ?? 0;
                      const polarityIcon = polarity ? polImg(polarity) : null;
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
                            onClick={() => setSelectedMod(entry)}
                          >
                            <span className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{getDisplayModName(entry)}</span>
                            <WikiLink name={entry.name} />
                          </button>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className={["rounded-full border px-2 py-0.5 font-medium", rarityBg(rarity), rarityColor(rarity)].join(" ")}>
                              {rarity ? rarity.charAt(0) + rarity.slice(1).toLowerCase() : "Mod"}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">
                              {polarityIcon ? <img src={polarityIcon} alt={polarityLabel(polarity)} className="h-3 w-3 object-contain pol-icon" /> : null}
                              {polarity ? polarityLabel(polarity) : "No polarity"}
                            </span>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">Max R{maxRank}</span>
                            {ownedCount > 0 ? (
                              <span className="rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-success)]">
                                Owned R{ownedRank}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-h-[40px] items-stretch">
                              <button
                                type="button"
                                aria-label={`Decrease ${getDisplayModName(entry)} count`}
                                className="min-h-[40px] min-w-10 rounded-l-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-base font-semibold text-[color:var(--wf-text)] disabled:opacity-35"
                                disabled={ownedCount <= 0}
                                onClick={() => setModCount(entry.path, Math.max(0, ownedCount - 1), ownedRank)}
                              >
                                −
                              </button>
                              <span className={["flex min-w-10 items-center justify-center border-y border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] font-mono text-sm", ownedCount > 0 ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-dim)]"].join(" ")}>
                                {ownedCount}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase ${getDisplayModName(entry)} count`}
                                className="min-h-[40px] min-w-10 rounded-r-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-base font-semibold text-[color:var(--wf-text)]"
                                onClick={() => setModCount(entry.path, ownedCount + 1, maxRank)}
                              >
                                +
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                className="min-h-[40px] rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)]"
                                onClick={() => addGoalCatalog(modKey(entry.path), 1, "mod")}
                              >
                                Goal
                              </button>
                              <button
                                type="button"
                                className="min-h-[40px] rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)]"
                                onClick={() => setSelectedMod(entry)}
                              >
                                Inspect
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                    {filteredMods.length > mobileVisibleCount ? (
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
                          Load more ({Math.min(mobileVisibleCount, filteredMods.length).toLocaleString()} of {filteredMods.length.toLocaleString()})
                        </WorkspaceAction>
                      </div>
                    ) : null}
                  </div>
                  <div role="table" aria-label="Mods catalog results" className="hidden min-w-0 md:block">
                    <div
                      role="row"
                      className={["sticky top-0 z-20 grid gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)] backdrop-blur", modBrowseGridClasses].join(" ")}
                    >
                      <CollectionSortHeader
                        label="Item"
                        active={sortKey === "az" || sortKey === "za"}
                        direction={sortKey === "za" ? "descending" : "ascending"}
                        ascendingLabel="A to Z"
                        descendingLabel="Z to A"
                        onClick={() => toggleModSort("az", "za")}
                      />
                      <div className="hidden xl:block">
                        <CollectionSortHeader
                          label="Release"
                          active={sortKey === "release-newest" || sortKey === "release-oldest"}
                          direction={sortKey === "release-oldest" ? "ascending" : "descending"}
                          initialDirection="descending"
                          ascendingLabel="Oldest first"
                          descendingLabel="Newest first"
                          onClick={() => toggleModSort("release-oldest", "release-newest", "descending")}
                        />
                      </div>
                      <CollectionSortHeader
                        label="Polarity"
                        active={sortKey === "polarity-asc" || sortKey === "polarity-desc"}
                        direction={sortKey === "polarity-desc" ? "descending" : "ascending"}
                        ascendingLabel="A to Z"
                        descendingLabel="Z to A"
                        onClick={() => toggleModSort("polarity-asc", "polarity-desc")}
                      />
                      <div className="hidden xl:block">
                        <CollectionSortHeader
                          label="Rarity"
                          active={sortKey === "rarity-asc" || sortKey === "rarity-desc"}
                          direction={sortKey === "rarity-desc" ? "descending" : "ascending"}
                          ascendingLabel="Common to Legendary"
                          descendingLabel="Legendary to Common"
                          onClick={() => toggleModSort("rarity-asc", "rarity-desc")}
                        />
                      </div>
                      <CollectionSortHeader
                        label="Count"
                        active={sortKey === "count-asc" || sortKey === "count-desc"}
                        direction={sortKey === "count-asc" ? "ascending" : "descending"}
                        initialDirection="descending"
                        ascendingLabel="Low to High"
                        descendingLabel="High to Low"
                        onClick={() => toggleModSort("count-asc", "count-desc", "descending")}
                      />
                      <CollectionSortHeader
                        label="Rank"
                        active={sortKey === "owned-rank-asc" || sortKey === "owned-rank-desc"}
                        direction={sortKey === "owned-rank-desc" ? "descending" : "ascending"}
                        initialDirection="descending"
                        ascendingLabel="Low to High"
                        descendingLabel="High to Low"
                        onClick={() => toggleModSort("owned-rank-asc", "owned-rank-desc", "descending")}
                      />
                      <div role="columnheader" aria-label="Actions" />
                    </div>
                    <div ref={rowsAnchorRef} role="rowgroup" className="relative" style={{ height: filteredMods.length * LEDGER_ROW_HEIGHT }}>
                      <div
                        role="presentation"
                        className="absolute left-0 right-0 px-4 py-2"
                        style={{ transform: `translateY(${windowState.start * LEDGER_ROW_HEIGHT}px)` }}
                      >
                        {filteredMods.slice(windowState.start, windowState.end).map((entry) => {
                          const isSelected = selectedMod?.path === entry.path;
                          const allEntry = ALL_MODS_BY_PATH[entry.path] ?? ALL_MODS_BY_NAME[entry.name];
                          const polarity = entry.data?.ArtifactPolarity ?? toAP(allEntry?.polarity);
                          const rarityRaw = entry.data?.Rarity ?? ALL_MODS_BY_PATH[entry.path]?.rarity ?? "";
                          const rarity = rarityRaw.toUpperCase();
                          const ownedCount = counts[modKey(entry.path)] ?? 0;
                          const maxRank = modMaxRank(entry);
                          const rankInventory = getModRankInventorySnapshot(
                            entry.path,
                            ownedCount,
                            maxRank,
                            modRanksMap[entry.path],
                            modRankCountsMap,
                            modUnknownRankCountsMap,
                          );
                          const ownedRank = rankInventory.highestOwnedRank ?? 0;
                          const rankDistribution = formatModRankCounts(rankInventory.rankCounts, rankInventory.unknownCount);
                          return (
                            <div key={entry.path} role="row" className={["mb-1 grid min-h-[52px] items-center gap-2", modBrowseGridClasses].join(" ")}>
                              <div role="cell" className="min-w-0">
                                <button
                                  type="button"
                                  className={[
                                    "flex w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                                    isSelected
                                      ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                      : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                  ].join(" ")}
                                  onClick={() => setSelectedMod(isSelected ? null : entry)}
                                >
                                  <span className="truncate font-medium">{getDisplayModName(entry)}</span>
                                </button>
                              </div>
                              <div role="cell" className="hidden px-2 text-xs text-[color:var(--wf-text-muted)] xl:block">
                                {formatReleaseDate(allEntry?.releaseDate) ?? "—"}
                              </div>
                              <div role="cell" className="min-w-0 px-1 text-xs text-[color:var(--wf-text)]">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {polarity ? (
                                    <>
                                      {(() => {
                                        const icon = polImg(polarity);
                                        return icon ? (
                                          <img
                                            src={icon}
                                            alt={polarityLabel(polarity)}
                                            className="h-4 w-4 shrink-0 object-contain pol-icon opacity-70"
                                          />
                                        ) : null;
                                      })()}
                                      <span className="truncate">{polarityLabel(polarity)}</span>
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </div>
                              </div>
                              <div role="cell" className={["hidden px-1 text-xs font-medium xl:block", rarityColor(rarity)].join(" ")}>
                                {rarity ? rarity.charAt(0) + rarity.slice(1).toLowerCase() : "—"}
                              </div>
                              <div role="cell" className="flex shrink-0 flex-col items-center" onClick={(event) => event.stopPropagation()}>
                                <div className="flex items-center">
                                  <button
                                    type="button"
                                    className="flex h-[38px] w-6 items-center justify-center rounded-l border border-r-0 border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm leading-none text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-30"
                                    disabled={ownedCount <= 0}
                                    onClick={() => setModCount(entry.path, Math.max(0, ownedCount - 1), ownedRank)}
                                  >
                                    −
                                  </button>
                                  <span className={["flex h-[38px] w-8 items-center justify-center border-y border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm font-mono", ownedCount > 0 ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-dim)]"].join(" ")}>
                                    {ownedCount}
                                  </span>
                                  <button
                                    type="button"
                                    className="flex h-[38px] w-6 items-center justify-center rounded-r border border-l-0 border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-sm leading-none text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                    onClick={() => {
                                      setModCount(entry.path, ownedCount + 1, maxRank);
                                    }}
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                              <div role="cell" className="relative min-w-0 px-1 text-[10px] text-[color:var(--wf-text-muted)]" title={rankDistribution || (ownedCount > 0 ? `R${ownedRank} ×${ownedCount}` : "No owned copies")}>
                                <div className="truncate">{rankDistribution || (ownedCount > 0 ? `R${ownedRank} ×${ownedCount}` : "—")}</div>
                                <ModRankInventoryEditor
                                  key={entry.path}
                                  className="mt-1"
                                  popover
                                  buttonLabel="Ranks"
                                  ariaLabel="Edit owned mod copies by rank"
                                  maxRank={maxRank}
                                  rankCounts={rankInventory.rankCounts}
                                  unknownCount={rankInventory.unknownCount}
                                  totalCount={rankInventory.totalCount}
                                  onChange={(nextRanks, nextUnknown) => setModRankInventory(entry.path, nextRanks, nextUnknown)}
                                />
                              </div>
                              <div role="cell" className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)]"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    addGoalCatalog(modKey(entry.path), 1, "mod");
                                  }}
                                  title="Add this mod to your goals"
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

export default ModsPage;

