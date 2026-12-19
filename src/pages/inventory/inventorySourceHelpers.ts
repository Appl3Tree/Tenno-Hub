import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { formatSourceDisplayLabel } from "../../utils/sourceLabels";
import { getInventoryMetaGeneration, getLoadedInventoryMeta, loadInventoryMeta } from "../../domain/catalog/inventoryMetaLoader";
import ITEM_DROPS_DERIVED from "../../data/_generated/item-drops-derived.byUniqueName.auto.json";
import missionRewardsJson from "../../../external/warframe-drop-data/raw/missionRewards.json";
import resourceByAvatarJson from "../../../external/warframe-drop-data/raw/resourceByAvatar.json";
import additionalItemByAvatarJson from "../../../external/warframe-drop-data/raw/additionalItemByAvatar.json";
import miscItemsJson from "../../../external/warframe-drop-data/raw/miscItems.json";
import solarisBountyRewardsJson from "../../../external/warframe-drop-data/raw/solarisBountyRewards.json";
import cetusBountyRewardsJson from "../../../external/warframe-drop-data/raw/cetusBountyRewards.json";
import deimosRewardsJson from "../../../external/warframe-drop-data/raw/deimosRewards.json";
import entratiLabRewardsJson from "../../../external/warframe-drop-data/raw/entratiLabRewards.json";
import hexRewardsJson from "../../../external/warframe-drop-data/raw/hexRewards.json";
import zarimanRewardsJson from "../../../external/warframe-drop-data/raw/zarimanRewards.json";
import { getRelicByKey } from "../../domain/catalog/relicCatalog";
import { getRelicAvailabilityStatus } from "../../domain/catalog/relicAvailability";
import { getSyndicateVendorOffer, getSyndicateVendorPrice, parseSyndicateVendorLabel } from "../../catalog/sources/syndicateVendorPricing";
import { withManualReleaseDateFallback } from "../../catalog/items/manualReleaseDates";
import {
  classifySourceFamilyFromCatalog,
  classifySourceFamilyFromDropLocation,
  extractInlinePriceMeta,
  type SourceFamily,
  type GroupedSourceBadge,
  type GroupedSourceEntry,
} from "../../components/sources/groupedSourceHelpers";
import { canonicalizeVendorSourceId } from "../../domain/syndicates/vendorAcquisition";
import { formatDropPercent, normalizeCacheKey } from "./inventoryHelpers";

// ── Steel Path drop annotation ────────────────────────────────────────────────
// Builds a lookup: (planet/baseNode/rotation, roundedChance) → true
// when that chance value comes from an (Extra) / Steel Path node in missionRewards.json.
// Used to annotate warframe-items drop location strings that cannot distinguish
// Normal vs Steel Path on their own.
const STEEL_PATH_DROP_CHANCES: Map<string, Set<number>> = (() => {
  const out = new Map<string, Set<number>>();
  const rootRecord = missionRewardsJson as Record<string, unknown>;
  const root = rootRecord.missionRewards ?? missionRewardsJson;
  if (!root || typeof root !== "object") return out;

  for (const [planetName, planetObj] of Object.entries(root as Record<string, unknown>)) {
    if (!planetObj || typeof planetObj !== "object") continue;
    for (const [nodeName, nodeObj] of Object.entries(planetObj as Record<string, unknown>)) {
      if (!/\(Extra\)\s*$/i.test(String(nodeName))) continue; // only Steel Path nodes
      const rewards = typeof nodeObj === "object" && nodeObj !== null ? (nodeObj as Record<string, unknown>).rewards : undefined;
      if (!rewards || typeof rewards !== "object") continue;

      // Strip "(Extra)" to get the base node name for matching against location strings.
      const baseNode = String(nodeName).replace(/\s*\(Extra\)\s*$/i, "").trim().toLowerCase();
      const planet = String(planetName).toLowerCase();

      for (const [rotLetter, entries] of Object.entries(rewards as Record<string, unknown>)) {
        if (!Array.isArray(entries)) continue;
        const rotation = String(rotLetter).toLowerCase();
        const key = `${planet}/${baseNode}/${rotation}`;
        for (const entry of entries) {
          const entryRecord = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
          const chance = typeof entryRecord.chance === "number" ? entryRecord.chance : 0;
          if (chance <= 0) continue;
          // missionRewards chance is in %, multiply by 100 to get same scale as Math.round(wfChance * 10000)
          const rounded = Math.round(chance * 100);
          if (!out.has(key)) out.set(key, new Set());
          out.get(key)!.add(rounded);
        }
      }
    }
  }
  return out;
})();

/** Returns true when a warframe-items drop entry corresponds to a Steel Path node. */
function isSteelPathDrop(drop: { location: string; chance: number }): boolean {
  const loc = String(drop.location ?? "");
  // Parse "Planet/Base Node (GameMode), Rotation X" → just take up to the first "("
  const beforeParen = loc.split("(")[0].trim();
  const parts = beforeParen.split("/").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (parts.length < 2) return false;

  const planet = parts[0];
  const node = parts.slice(1).join("/");

  const rotMatch = loc.match(/\bRotation\s+([ABC])\b/i);
  if (!rotMatch) return false;
  const rotation = rotMatch[1].toLowerCase();

  const key = `${planet}/${node}/${rotation}`;
  const roundedChance = Math.round(drop.chance * 10000);
  return STEEL_PATH_DROP_CHANCES.get(key)?.has(roundedChance) ?? false;
}

export function isStarChartCollectionSource(sourceId: string): boolean {
  return (
    sourceId.startsWith("data:drop:node:") ||
    sourceId.startsWith("data:missionreward/") ||
    sourceId.startsWith("data:cache:")
  );
}

export type InventorySourceDrop = {
  chance: number;
  location: string;
  rarity: string;
  type?: string;
};


function normalizeEnemyKey(value: string): string | null {
  const normalized = String(value ?? "").trim();
  if (!normalized) return null;

  const prefixedMatch = normalized.match(
    /^(?:Enemy(?:\s+Item)?\s+Drop|Resource\s+Drop\s+\(Avatar\)|Additional\s+Drop\s+\(Avatar\)|Enemy|Avatar\s+Drop):\s+(.+)$/i,
  );
  const enemyName = prefixedMatch?.[1]?.trim() ?? normalized;
  if (!enemyName) return null;

  return `enemy:${enemyName.toLowerCase()}`;
}

type NormalizedMissionNode = {
  nodeKey: string;
  rotation?: string;
  isCacheNode: boolean;
  title?: string;
};

type ParsedMissionLabel = {
  planet: string;
  node: string;
  rotation?: string;
  isCacheNode: boolean;
  title: string;
};

function rememberRicherMissionTitle(store: Map<string, string>, nodeKey: string, candidate?: string) {
  const normalizedNodeKey = String(nodeKey ?? "").trim();
  const normalizedCandidate = String(candidate ?? "").trim();
  if (!normalizedNodeKey || !normalizedCandidate) return;

  const current = store.get(normalizedNodeKey);
  if (!current || normalizedCandidate.length > current.length) {
    store.set(normalizedNodeKey, normalizedCandidate);
  }
}

function normalizeMissionNodeFromSourceId(sourceId: string): NormalizedMissionNode | null {
  const normalized = String(sourceId ?? "").trim().toLowerCase();
  if (!normalized) return null;

  const cacheMatch = normalized.match(/^data:caches\/([^/]+)\/(.+)$/);
  if (cacheMatch) {
    return {
      nodeKey: `${cacheMatch[1]}/${cacheMatch[2]}`,
      isCacheNode: true,
    };
  }

  const nodeCacheMatch = normalized.match(/^data:node\/([^/]+)\/(.+)-caches$/);
  if (nodeCacheMatch) {
    return {
      nodeKey: `${nodeCacheMatch[1]}/${nodeCacheMatch[2]}`,
      isCacheNode: true,
    };
  }

  const missionMatch = normalized.match(/^data:missionreward\/([^/]+)\/([^/]+)(?:\/rotation([abc]))?$/);
  if (missionMatch) {
    return {
      nodeKey: `${missionMatch[1]}/${missionMatch[2]}`,
      rotation: missionMatch[3]?.toUpperCase(),
      isCacheNode: false,
    };
  }

  const embeddedMissionMatch = normalized.match(/missionreward[/:]([^/:]+)[/:]([^/:]+)(?:[/:]rotation([abc]))?$/);
  if (embeddedMissionMatch) {
    return {
      nodeKey: `${embeddedMissionMatch[1]}/${embeddedMissionMatch[2]}`,
      rotation: embeddedMissionMatch[3]?.toUpperCase(),
      isCacheNode: false,
    };
  }

  const dropNodeMatch = normalized.match(/^data:drop:node:([^:]+):(.+)$/);
  if (dropNodeMatch) {
    return {
      nodeKey: `${dropNodeMatch[1]}/${dropNodeMatch[2]}`,
      isCacheNode: false,
    };
  }

  return null;
}

function normalizeMissionNodeFromDropLocation(location: string): NormalizedMissionNode | null {
  const normalized = String(location ?? "").trim();
  if (!normalized) return null;

  const cacheMatch = normalized.match(/^([^/]+)\/([^,(]+)\s+\(Caches\)(?:,\s*Rotation\s+([ABC]))?$/i);
  if (cacheMatch) {
    return {
      nodeKey: `${cacheMatch[1].trim().toLowerCase()}/${cacheMatch[2].trim().toLowerCase()}`,
      rotation: cacheMatch[3]?.toUpperCase(),
      isCacheNode: true,
      title: `${cacheMatch[1].trim()}/${cacheMatch[2].trim()} (Caches)`,
    };
  }

  const rotationMatch = normalized.match(/,\s*Rotation\s+([ABC])\s*$/i);
  const title = rotationMatch ? normalized.slice(0, normalized.length - rotationMatch[0].length).trim() : normalized;
  const missionMatch = title.match(/^([^/]+)\/([^,(]+)(?:\s+\([^)]*\))?$/i);
  if (missionMatch) {
    return {
      nodeKey: `${missionMatch[1].trim().toLowerCase()}/${missionMatch[2].trim().toLowerCase()}`,
      rotation: rotationMatch?.[1]?.toUpperCase(),
      isCacheNode: false,
      title,
    };
  }

  return null;
}

function parseMissionLabelParts(rawLabel: string): ParsedMissionLabel | null {
  const normalized = String(rawLabel ?? "").trim();
  if (!normalized) return null;

  const label = normalized
    .replace(/^Mission Reward:\s*/i, "")
    .replace(/^Missionreward\s*-\s*/i, "")
    .trim();
  if (!label) return null;

  const technicalRotationMatch = label.match(/^(.+?)\s+-\s+(.+?)\s+-\s+Rotation\s+([ABC])$/i);
  if (technicalRotationMatch) {
    return {
      planet: technicalRotationMatch[1].trim(),
      node: technicalRotationMatch[2].trim(),
      rotation: technicalRotationMatch[3].toUpperCase(),
      isCacheNode: false,
      title: `${technicalRotationMatch[1].trim()}/${technicalRotationMatch[2].trim()}`,
    };
  }

  const slashMatch = label.match(/^([^/]+)\/(.+)$/);
  const dashMatch = label.match(/^(.+?)\s+-\s+(.+)$/);
  const planet = slashMatch?.[1] ?? dashMatch?.[1];
  const rawRest = slashMatch?.[2] ?? dashMatch?.[2];
  if (!planet || !rawRest) return null;

  const rest = rawRest.trim();
  const parenMatches = Array.from(rest.matchAll(/\(([^)]+)\)/g)).map((match) => match[1].trim());
  const rotationToken = parenMatches.find((token) => /^rotation\s+[abc]$/i.test(token));
  const rotation = rotationToken?.match(/^rotation\s+([abc])$/i)?.[1]?.toUpperCase();
  const isCacheNode = parenMatches.some((token) => /^caches$/i.test(token));
  const hasSteelPath = parenMatches.some((token) => /^steel path$/i.test(token));
  const mode = parenMatches.find((token) => !/^rotation\s+[abc]$/i.test(token) && !/^caches$/i.test(token) && !/^steel path$/i.test(token));
  const node = rest.replace(/\s*\([^)]*\)/g, "").trim();
  if (!node) return null;

  const titleSuffixes = [
    hasSteelPath ? "Steel Path" : null,
    mode ?? null,
    isCacheNode ? "Caches" : null,
  ].filter(Boolean);

  return {
    planet: planet.trim(),
    node,
    rotation,
    isCacheNode,
    title: `${planet.trim()}/${node}${titleSuffixes.length > 0 ? ` (${titleSuffixes.join(") (")})` : ""}`,
  };
}

function normalizeMissionNodeFromCatalogLabel(label: string): NormalizedMissionNode | null {
  const parsed = parseMissionLabelParts(label);
  if (!parsed) return null;

  return {
    nodeKey: `${parsed.planet.toLowerCase()}/${parsed.node.toLowerCase()}`,
    rotation: parsed.rotation,
    isCacheNode: parsed.isCacheNode,
    title: parsed.title,
  };
}

function normalizeSemanticSourceToken(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/^(?:mission reward|wfitems location|transient reward):\s*/i, "")
    .replace(/\brotation\s+[abc]\b/gi, "")
    .replace(/[():,/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function collectSemanticSourceKeys(args: {
  family: Exclude<SourceFamily, "all">;
  title: string;
  sourceId?: string;
}): string[] {
  const title = String(args.title ?? "").trim();
  const sourceId = String(args.sourceId ?? "").trim().toLowerCase();
  const keys = new Set<string>();
  if (!title) return [];

  const push = (value?: string | null) => {
    const normalized = normalizeSemanticSourceToken(String(value ?? ""));
    if (normalized) keys.add(normalized);
  };

  push(title);

  const colonIndex = title.indexOf(": ");
  if (colonIndex > 0) {
    push(title.slice(colonIndex + 2));
  }

  const parenMatches = Array.from(title.matchAll(/\(([^)]+)\)/g));
  for (const match of parenMatches) {
    push(match[1]);
  }

  const slashModeMatch = title.match(/^[^/]+\/[^()]+\s+\(([^)]+)\)$/);
  if (slashModeMatch) {
    push(slashModeMatch[1]);
  }

  if (sourceId.startsWith("data:bounty/")) {
    push(sourceId.split("/").slice(2).join(" "));
  }

  if (sourceId.startsWith("data:transient/")) {
    push(sourceId.split("/").slice(1).join(" "));
  }

  if (sourceId.startsWith("data:wfitems:loc:")) {
    push(sourceId.replace(/^data:wfitems:loc:/, ""));
  }

  return [...keys];
}

function buildSemanticFallbackDedupeKey(args: {
  family: Exclude<SourceFamily, "all">;
  title: string;
  sourceId?: string;
}): string | null {
  const ranked = collectSemanticSourceKeys(args)
    .map((value) => normalizeSemanticSourceToken(value))
    .filter((value) => value.split(" ").length >= 3)
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
  const best = ranked[0];
  return best ? `${args.family}:${best}` : null;
}

type SemanticDropClusterMeta = {
  minChance: number;
  maxChance: number;
  rarities: Set<string>;
  rotations: Set<string>;
};

function normalizeActivityDomainToken(value: string): string | null {
  const normalized = normalizeSemanticSourceToken(value);
  if (!normalized) return null;
  if (normalized.includes("conclave")) return "conclave";
  if (normalized.includes("circuit")) return "circuit";
  if (normalized.includes("sortie")) return "sortie";
  if (normalized.includes("sanctuary")) return "sanctuary";
  if (normalized.includes("arbitration")) return "arbitration";
  if (normalized.includes("invasion")) return "invasion";
  return null;
}

function buildActivityDedupeKey(args: {
  title: string;
  sourceId?: string;
  normalizedNode?: NormalizedMissionNode | null;
}): string | null {
  const sourceId = String(args.sourceId ?? "").trim().toLowerCase();
  const normalizedNode = args.normalizedNode;

  if (normalizedNode) {
    return `activity:${normalizedNode.nodeKey}${normalizedNode.rotation ? `:rot${normalizedNode.rotation}` : ""}`;
  }

  if (sourceId === "data:conclave" || sourceId.startsWith("data:conclave/")) {
    return sourceId === "data:conclave"
      ? "activity:conclave"
      : `activity:${sourceId.replace(/^data:/, "")}`;
  }

  const semanticKeys = collectSemanticSourceKeys({ family: "activity", title: args.title, sourceId: args.sourceId });
  const domainToken =
    semanticKeys.map((value) => normalizeActivityDomainToken(value)).find(Boolean)
    ?? normalizeActivityDomainToken(sourceId.replace(/^data:/, "").replace(/[/:]+/g, " "));
  if (domainToken) return `activity:${domainToken}`;

  const fallback = semanticKeys[0];
  return fallback ? `activity:${fallback}` : null;
}

export function buildInventorySourceEntries(args: {
  itemName?: string | string[] | null;
  sourceIds?: string[];
  drops?: InventorySourceDrop[];
  worldState?: import("../../lib/worldStateCache").WorldStateData | null;
  marketCreditsPrice?: number | null;
  marketPlatinumPrice?: number | null;
}): GroupedSourceEntry[] {
  const itemName = args.itemName ?? null;
  const sourceIds = [...new Set((args.sourceIds ?? []).map(canonicalizeVendorSourceId))];
  const drops = args.drops ?? [];
  const worldState = args.worldState ?? null;
  const marketCreditsPrice = args.marketCreditsPrice ?? null;
  const marketPlatinumPrice = args.marketPlatinumPrice ?? null;

  const knownCacheNodes = new Set<string>();
  const knownMissionRotationKeys = new Set<string>();
  const knownMissionTitles = new Map<string, string>();
  let hasDetailedConclaveActivityDrops = false;

  for (const sourceId of sourceIds) {
    const sourceLabel = formatSourceDisplayLabel(SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX]?.label ?? sourceId);
    const normalizedNodeFromSourceId = normalizeMissionNodeFromSourceId(sourceId);
    const normalizedNodeFromLabel = normalizeMissionNodeFromCatalogLabel(sourceLabel);
    const normalizedNode = normalizedNodeFromSourceId
      ? { ...normalizedNodeFromSourceId, title: normalizedNodeFromSourceId.title ?? normalizedNodeFromLabel?.title }
      : normalizedNodeFromLabel;
    if (!normalizedNode) continue;
    if (normalizedNode.isCacheNode) {
      knownCacheNodes.add(normalizedNode.nodeKey);
    }
    if (normalizedNode.rotation) {
      knownMissionRotationKeys.add(`mission:${normalizedNode.nodeKey}:rot${normalizedNode.rotation}`);
    }
    if (!normalizedNode.isCacheNode) {
      rememberRicherMissionTitle(knownMissionTitles, normalizedNode.nodeKey, normalizedNode.title);
    }
  }

  for (const drop of drops) {
    if (classifySourceFamilyFromDropLocation(drop.location) === "activity" && /\bconclave\b/i.test(drop.location)) {
      hasDetailedConclaveActivityDrops = true;
    }
    const normalizedNode = normalizeMissionNodeFromDropLocation(drop.location);
    if (!normalizedNode) continue;
    if (normalizedNode.isCacheNode) {
      knownCacheNodes.add(normalizedNode.nodeKey);
    }
    if (normalizedNode.rotation) {
      knownMissionRotationKeys.add(`mission:${normalizedNode.nodeKey}:rot${normalizedNode.rotation}`);
    }
    if (!normalizedNode.isCacheNode) {
      rememberRicherMissionTitle(knownMissionTitles, normalizedNode.nodeKey, normalizedNode.title);
    }
  }

  const semanticDropMetaByKey = new Map<string, SemanticDropClusterMeta>();

  const dropEntries: GroupedSourceEntry[] = drops.map((drop) => {
    const family = classifySourceFamilyFromDropLocation(drop.location);
    const badges: GroupedSourceBadge[] = [];
    const rarity = drop.rarity?.trim();
    const inlinePriceMeta = extractInlinePriceMeta(drop.location);
    let title = drop.location;
    let subtitle: string | undefined;
      const meta = inlinePriceMeta ?? (family === "vendor" ? undefined : formatDropPercent(drop.chance));
    let href = `https://wiki.warframe.com/w/${encodeURIComponent(drop.location.trim().replace(/\s+/g, "_"))}#Farming_Locations`;

    if (family === "vendor") {
      const commaIndex = drop.location.indexOf(", ");
      if (commaIndex > 0) {
        title = drop.location.slice(0, commaIndex);
        subtitle = drop.location.slice(commaIndex + 2);
        href = `https://wiki.warframe.com/w/${encodeURIComponent(title.trim().replace(/\s+/g, "_"))}`;
      }
    }

    if (family === "mission" || family === "activity") {
      const rotationMatch = drop.location.match(/,\s*Rotation\s+([ABC])\s*$/i);
      if (rotationMatch) {
        title = drop.location.slice(0, drop.location.length - rotationMatch[0].length).trim();
        badges.push({ label: `Rot ${rotationMatch[1].toUpperCase()}`, tone: "mission" });
      }
      if (family === "mission" && isSteelPathDrop(drop)) {
        badges.push({
          label: "Steel Path",
          tone: "warning",
          title: "This drop rate is from the Steel Path variant of the mission.",
        });
      }
    }

    if (family === "relic") {
      const baseName = drop.location.replace(/\s+\(.*?\)\s*$/, "").trim();
      const relicKey = baseName.replace(/\s+Relic\s*$/i, "").trim().toLowerCase();
      const relic = getRelicByKey(relicKey);
      const availability = relic ? getRelicAvailabilityStatus(relic.key, relic.isActive, worldState?.vaultTrader, relic.availabilityUnknown) : "unknown";
      const quality = drop.location.match(/\(([^)]+)\)$/)?.[1];
      title = baseName;
      href = `https://wiki.warframe.com/w/${encodeURIComponent(baseName.replace(/\s+/g, "_"))}`;
      if (quality) badges.push({ label: quality, tone: "relic" });
      if (availability === "vaulted") {
        badges.push({ label: "Vaulted", tone: "warning", title: "This relic is currently vaulted." });
      } else if (availability === "prime_resurgence") {
        badges.push({ label: "Prime Resurgence", tone: "relic", title: "This relic is currently offered through Prime Resurgence." });
      }
    }

    if (rarity && family !== "vendor") badges.push({ label: rarity, tone: "neutral" });
    const cacheDedupeKey = family === "cache" ? normalizeCacheKey(drop.location) : null;
    const missionDedupeKey = family === "mission"
      ? (() => {
          const normalizedNode = normalizeMissionNodeFromDropLocation(drop.location);
          return normalizedNode
            ? `mission:${normalizedNode.nodeKey}${normalizedNode.rotation ? `:rot${normalizedNode.rotation}` : ""}`
            : null;
        })()
      : null;
    const activityDedupeKey = family === "activity"
      ? buildActivityDedupeKey({
          title,
          normalizedNode: normalizeMissionNodeFromDropLocation(drop.location),
        })
      : null;
    const enemyDedupeKey = family === "enemy" ? normalizeEnemyKey(title) : null;
    const semanticFallbackDedupeKey =
      cacheDedupeKey || missionDedupeKey || activityDedupeKey || enemyDedupeKey
        ? null
        : buildSemanticFallbackDedupeKey({ family, title });

    if (family === "mission" || family === "cache" || family === "activity") {
      const rotationBadge = badges.find((badge) => /^Rot\s+[ABC]$/i.test(badge.label))?.label;
      const rarityLabel = badges.find((badge) => badge.tone === "neutral")?.label;
      for (const key of collectSemanticSourceKeys({ family, title })) {
        const existing = semanticDropMetaByKey.get(key);
        if (existing) {
          existing.minChance = Math.min(existing.minChance, drop.chance);
          existing.maxChance = Math.max(existing.maxChance, drop.chance);
          if (rarityLabel) existing.rarities.add(rarityLabel);
          if (rotationBadge) existing.rotations.add(rotationBadge);
        } else {
          semanticDropMetaByKey.set(key, {
            minChance: drop.chance,
            maxChance: drop.chance,
            rarities: new Set(rarityLabel ? [rarityLabel] : []),
            rotations: new Set(rotationBadge ? [rotationBadge] : []),
          });
        }
      }
    }

    return {
      id: `drop:${drop.location}:${drop.chance}:${drop.rarity ?? ""}`,
      family,
      dedupeKey: cacheDedupeKey ?? missionDedupeKey ?? activityDedupeKey ?? enemyDedupeKey ?? semanticFallbackDedupeKey ?? undefined,
      title,
      subtitle,
      meta,
      sortValue: Number.isFinite(drop.chance) ? drop.chance : undefined,
      href,
      badges,
    };
  });

  const catalogEntries: GroupedSourceEntry[] = sourceIds
    .filter((sourceId) => sourceId !== "data:crafting")
    .flatMap((sourceId) => {
      const label = formatSourceDisplayLabel(SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX]?.label ?? sourceId);
      const normalizedNodeFromSourceId = normalizeMissionNodeFromSourceId(sourceId);
      const normalizedNodeFromLabel = normalizeMissionNodeFromCatalogLabel(label);
      const normalizedNode = normalizedNodeFromSourceId
        ? { ...normalizedNodeFromSourceId, title: normalizedNodeFromSourceId.title ?? normalizedNodeFromLabel?.title }
        : normalizedNodeFromLabel;
      const effectiveFamily =
        normalizedNode?.isCacheNode || (normalizedNode && knownCacheNodes.has(normalizedNode.nodeKey))
          ? "cache"
          : classifySourceFamilyFromCatalog(sourceId, label);
      if (effectiveFamily === "activity" && sourceId === "data:conclave" && hasDetailedConclaveActivityDrops) {
        return [];
      }
      const syndicateVendor = parseSyndicateVendorLabel(label);
      const vendorOffer =
        itemName && effectiveFamily === "vendor"
          ? getSyndicateVendorOffer(itemName, syndicateVendor?.vendorName ?? label.replace(/^Buy from\s+/i, "").trim())
          : null;
      const marketMeta =
        sourceId === "data:market/credits" && marketCreditsPrice && Number.isFinite(marketCreditsPrice)
          ? `${marketCreditsPrice.toLocaleString()} Credits`
          : sourceId === "data:market/platinum" && marketPlatinumPrice && Number.isFinite(marketPlatinumPrice)
            ? `${marketPlatinumPrice.toLocaleString()} Platinum`
            : null;
      const syndicateStanding =
        itemName && label.toLowerCase().startsWith("syndicate vendor:")
          ? getSyndicateVendorPrice(itemName, label)
          : null;
      const cacheDedupeKey = effectiveFamily === "cache"
        ? (normalizedNode?.nodeKey ? `cache:${normalizedNode.nodeKey}` : normalizeCacheKey(label))
        : null;
      const missionDedupeKey = effectiveFamily === "mission" && normalizedNode
        ? `mission:${normalizedNode.nodeKey}${normalizedNode.rotation ? `:rot${normalizedNode.rotation}` : ""}`
        : null;
      const enemyDedupeKey = effectiveFamily === "enemy" ? normalizeEnemyKey(label) : null;
      const semanticFallbackDedupeKey =
        cacheDedupeKey || missionDedupeKey || enemyDedupeKey
          ? null
          : buildSemanticFallbackDedupeKey({ family: effectiveFamily, title: label, sourceId });
      const enemyTitle = effectiveFamily === "enemy"
        ? label.replace(/^(?:Enemy(?:\s+Item)?\s+Drop|Resource\s+Drop\s+\(Avatar\)|Additional\s+Drop\s+\(Avatar\)|Enemy|Avatar\s+Drop):\s+/i, "").trim()
        : null;
      const missionBadges: GroupedSourceBadge[] = [];

      if (effectiveFamily === "mission" && normalizedNode?.rotation) {
        missionBadges.push({ label: `Rot ${normalizedNode.rotation}`, tone: "mission" });
      }

      const title = syndicateVendor?.vendorName
        ?? vendorOffer?.vendorName
        ?? enemyTitle
        ?? (effectiveFamily === "mission" ? knownMissionTitles.get(normalizedNode?.nodeKey ?? "") ?? normalizedNode?.title : null)
        ?? label.replace(/^Buy from\s+/i, "");
      const subtitle = syndicateVendor?.rankName
        ? `Rank ${syndicateVendor.rankNumber ?? "?"} · ${syndicateVendor.rankName}`
        : vendorOffer?.rankName
          ? `Rank ${vendorOffer.rankNumber ?? "?"} · ${vendorOffer.rankName}`
          : vendorOffer?.place && vendorOffer.place.includes(",")
            ? vendorOffer.place.split(",").slice(1).join(",").trim()
            : undefined;
      let meta = syndicateStanding != null
        ? `${syndicateStanding.toLocaleString()} Standing`
        : vendorOffer && vendorOffer.standing > 0
          ? `${vendorOffer.standing.toLocaleString()} Standing`
          : marketMeta ?? extractInlinePriceMeta(label) ?? undefined;
      const badges = [...missionBadges];
      let activityDedupeKey = effectiveFamily === "activity"
        ? buildActivityDedupeKey({ title: label, sourceId, normalizedNode })
        : null;

      if (!meta && (effectiveFamily === "mission" || effectiveFamily === "cache" || effectiveFamily === "activity")) {
        const semanticMatch = collectSemanticSourceKeys({ family: effectiveFamily, title, sourceId })
          .map((key) => semanticDropMetaByKey.get(key))
          .find(Boolean);

        if (semanticMatch) {
          meta = semanticMatch.minChance === semanticMatch.maxChance
            ? formatDropPercent(semanticMatch.maxChance)
            : `${formatDropPercent(semanticMatch.minChance)}-${formatDropPercent(semanticMatch.maxChance)}`;
          if (!badges.some((badge) => /^Rot\s+[ABC]$/i.test(badge.label)) && semanticMatch.rotations.size === 1) {
            const inferredRotation = [...semanticMatch.rotations][0];
            badges.push({ label: inferredRotation, tone: "mission" });
            if (effectiveFamily === "activity" && normalizedNode && !normalizedNode.rotation) {
              const rotationLetter = inferredRotation.match(/^Rot\s+([ABC])$/i)?.[1]?.toUpperCase();
              if (rotationLetter) {
                activityDedupeKey = `activity:${normalizedNode.nodeKey}:rot${rotationLetter}`;
              }
            }
          }
          if (!badges.some((badge) => badge.tone === "neutral") && semanticMatch.rarities.size === 1) {
            badges.push({ label: [...semanticMatch.rarities][0], tone: "neutral" });
          }
        }
      }

      return [{
        id: `catalog:${sourceId}`,
        family: effectiveFamily,
        dedupeKey: syndicateVendor?.vendorName
          ? `vendor:${syndicateVendor.vendorName}`
          : vendorOffer?.vendorName
            ? `vendor:${vendorOffer.vendorName}`
            : cacheDedupeKey ?? missionDedupeKey ?? activityDedupeKey ?? enemyDedupeKey ?? semanticFallbackDedupeKey ?? undefined,
        title,
        subtitle,
        meta,
        sortValue: undefined,
        badges,
      }];
    });

  return [...catalogEntries, ...dropEntries];
}

// ─── All.json item index ───────────────────────────────────────────────────

export interface AllDrop {
  chance: number;
  location: string;
  rarity: string;
  type: string;
}
export interface AllComponent {
  name: string;
  uniqueName?: string;
  description?: string;
  itemCount?: number;
  drops?: AllDrop[];
}
export interface AllAbility {
  name: string;
  description: string;
}
export interface AllItemEntry {
  uniqueName: string;
  name: string;
  category: string;
  description?: string;
  passiveDescription?: string;
  type?: string;
  imageName?: string;
  // Build
  buildPrice?: number;
  buildQuantity?: number;
  buildTime?: number;
  bpCost?: number;
  consumeOnBuild?: boolean;
  components?: AllComponent[];
  // Mastery / release
  masteryReq?: number;
  releaseDate?: string;
  introduced?: { name: string };
  vaulted?: boolean;
  vaultDate?: string;
  tradable?: boolean;
  isPrime?: boolean;
  // Warframe stats
  health?: number;
  shield?: number;
  armor?: number;
  power?: number;
  sprintSpeed?: number;
  polarities?: string[];
  aura?: string;
  abilities?: AllAbility[];
  exalted?: string[];
  // Weapon stats
  damage?: Record<string, number>;
  totalDamage?: number;
  criticalChance?: number;
  criticalMultiplier?: number;
  procChance?: number;
  fireRate?: number;
  magazineSize?: number;
  reloadTime?: number;
  accuracy?: number;
  multishot?: number;
  noise?: string;
  trigger?: string;
  slot?: number;
  disposition?: number;
  omegaAttenuation?: number;
  // Melee specific
  range?: number;
  followThrough?: number;
  comboDuration?: number;
  heavyAttackDamage?: number;
  slamAttack?: number;
  slideAttack?: number;
  stancePolarity?: string;
  // Companion stats
  stamina?: number;
  // Drops
  drops?: AllDrop[];
  // Wiki
  wikiaUrl?: string;
  wikiaThumbnail?: string;
  // Nightwave challenges
  required?: number;
  standing?: number;
}

type DerivedDropIndex = Record<string, InventorySourceDrop[]>;

export const ALL_BY_UNIQUE: Record<string, AllItemEntry> = {};
export const ALL_BY_NAME: Record<string, AllItemEntry> = {};
const DERIVED_DROPS_BY_UNIQUE = ITEM_DROPS_DERIVED as DerivedDropIndex;

function foldDropEvidenceDiacritics(value: string): string {
  return String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeDropEvidenceName(value: string): string {
  return foldDropEvidenceDiacritics(String(value ?? ""))
    .replace(/^\s*\d[\d,]*\s*[xX]\s*/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildUniqueNamesByNormalizedNameIndex(entries: readonly AllItemEntry[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const raw of entries) {
    if (!raw?.uniqueName || !raw?.name) continue;
    const key = normalizeDropEvidenceName(raw.name);
    if (!key) continue;
    if (!out.has(key)) out.set(key, new Set<string>());
    out.get(key)!.add(raw.uniqueName);
  }
  return out;
}

function pushFallbackDrop(
  out: Map<string, InventorySourceDrop[]>,
  uniqueNameIndex: Map<string, Set<string>>,
  itemName: string,
  drop: InventorySourceDrop,
) {
  const key = normalizeDropEvidenceName(itemName);
  if (!key) return;
  const uniqueNames = [...(uniqueNameIndex.get(key) ?? [])];
  if (uniqueNames.length !== 1) return;
  const uniqueName = uniqueNames[0];
  const existing = out.get(uniqueName) ?? [];
  if (
    existing.some((entry) =>
      entry.location === drop.location &&
      entry.chance === drop.chance &&
      (entry.rarity ?? "") === (drop.rarity ?? ""),
    )
  ) {
    return;
  }
  out.set(uniqueName, [...existing, drop]);
}

function collectRewardEntries(node: unknown): Array<{ itemName: string; rarity: string; chance: number }> {
  const out: Array<{ itemName: string; rarity: string; chance: number }> = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry);
      return;
    }
    if (!value || typeof value !== "object") return;

    const record = value as Record<string, unknown>;
    const itemName =
      typeof record.itemName === "string"
        ? record.itemName
        : typeof record.item === "string"
          ? record.item
          : null;
    const chance = typeof record.chance === "number" ? record.chance : null;
    if (itemName && chance != null) {
      out.push({
        itemName,
        rarity: typeof record.rarity === "string" ? record.rarity : "",
        chance,
      });
    }

    for (const nested of Object.values(record)) visit(nested);
  };

  visit(node);
  return out;
}

function buildFallbackDropsByUniqueIndex(entries: readonly AllItemEntry[]): DerivedDropIndex {
  const out = new Map<string, InventorySourceDrop[]>();
  const uniqueNameIndex = buildUniqueNamesByNormalizedNameIndex(entries);

  const resourceRoot = resourceByAvatarJson as Record<string, unknown>;
  const resourceRows = resourceRoot.resourceByAvatar ?? resourceByAvatarJson;
  if (Array.isArray(resourceRows)) {
    for (const row of resourceRows) {
      const source = typeof row?.source === "string" ? row.source.trim() : "";
      if (!source) continue;
      for (const item of Array.isArray(row?.items) ? row.items : []) {
        if (typeof item?.item !== "string" || typeof item?.chance !== "number") continue;
        pushFallbackDrop(out, uniqueNameIndex, item.item, {
          location: `Resource Drop (Avatar): ${source}`,
          chance: item.chance,
          rarity: typeof item?.rarity === "string" ? item.rarity : "",
          type: item.item,
        });
      }
    }
  }

  const additionalRoot = additionalItemByAvatarJson as Record<string, unknown>;
  const additionalRows = additionalRoot.additionalItemByAvatar ?? additionalItemByAvatarJson;
  if (Array.isArray(additionalRows)) {
    for (const row of additionalRows) {
      const source = typeof row?.source === "string" ? row.source.trim() : "";
      if (!source) continue;
      for (const item of Array.isArray(row?.items) ? row.items : []) {
        if (typeof item?.item !== "string" || typeof item?.chance !== "number") continue;
        pushFallbackDrop(out, uniqueNameIndex, item.item, {
          location: `Additional Drop (Avatar): ${source}`,
          chance: item.chance,
          rarity: typeof item?.rarity === "string" ? item.rarity : "",
          type: item.item,
        });
      }
    }
  }

  const miscRoot = miscItemsJson as Record<string, unknown>;
  const miscRows = miscRoot.miscItems ?? miscItemsJson;
  if (Array.isArray(miscRows)) {
    for (const row of miscRows) {
      const enemyName = typeof row?.enemyName === "string" ? row.enemyName.trim() : "";
      if (!enemyName) continue;
      for (const item of Array.isArray(row?.items) ? row.items : []) {
        if (typeof item?.itemName !== "string" || typeof item?.chance !== "number") continue;
        pushFallbackDrop(out, uniqueNameIndex, item.itemName, {
          location: `Enemy Item Drop: ${enemyName}`,
          chance: item.chance,
          rarity: typeof item?.rarity === "string" ? item.rarity : "",
          type: item.itemName,
        });
      }
    }
  }

  const bountyDatasets: Array<{ root: unknown; key: string; label: string }> = [
    { root: solarisBountyRewardsJson, key: "solarisBountyRewards", label: "Solaris Bounty" },
    { root: cetusBountyRewardsJson, key: "cetusBountyRewards", label: "Cetus Bounty" },
    { root: deimosRewardsJson, key: "deimosRewards", label: "Deimos Bounty" },
    { root: entratiLabRewardsJson, key: "entratiLabRewards", label: "Entrati Lab Bounty" },
    { root: hexRewardsJson, key: "hexRewards", label: "Hex Bounty" },
    { root: zarimanRewardsJson, key: "zarimanRewards", label: "Zariman Bounty" },
  ];
  for (const dataset of bountyDatasets) {
    const datasetRecord = dataset.root && typeof dataset.root === "object" ? dataset.root as Record<string, unknown> : {};
    const rows = datasetRecord[dataset.key] ?? dataset.root;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const bountyLabel =
        typeof row?.bountyLevel === "string"
          ? row.bountyLevel.trim()
          : typeof row?.bountyName === "string"
            ? row.bountyName.trim()
            : typeof row?.objectiveName === "string"
              ? row.objectiveName.trim()
              : typeof row?.name === "string"
                ? row.name.trim()
                : "";
      if (!bountyLabel) continue;
      const rewards = row?.rewards;
      if (!rewards || typeof rewards !== "object") continue;
      for (const [rotation, entries] of Object.entries(rewards as Record<string, unknown>)) {
        const rewardsForRotation = collectRewardEntries(entries);
        for (const reward of rewardsForRotation) {
          pushFallbackDrop(out, uniqueNameIndex, reward.itemName, {
            location: `${dataset.label}: ${bountyLabel}, Rotation ${String(rotation).toUpperCase()}`,
            chance: reward.chance,
            rarity: reward.rarity,
            type: reward.itemName,
          });
        }
      }
    }
  }

  const missionRootRecord = missionRewardsJson as Record<string, unknown>;
  const missionRewardRoot = missionRootRecord.missionRewards ?? missionRewardsJson;
  if (missionRewardRoot && typeof missionRewardRoot === "object" && !Array.isArray(missionRewardRoot)) {
    for (const [planetName, planetObj] of Object.entries(missionRewardRoot as Record<string, unknown>)) {
      if (!planetObj || typeof planetObj !== "object") continue;
      for (const [nodeNameRaw, nodeObj] of Object.entries(planetObj as Record<string, unknown>)) {
        if (!nodeObj || typeof nodeObj !== "object") continue;
        const nodeRecord = nodeObj as Record<string, unknown>;
        const rewards = nodeRecord.rewards;
        if (!rewards || typeof rewards !== "object") continue;
        const gameMode = typeof nodeRecord.gameMode === "string" ? nodeRecord.gameMode.trim() : "";
        const nodeName = String(nodeNameRaw ?? "").replace(/\s*\(Extra\)\s*$/i, " (Steel Path)").trim();
        for (const [rotation, entries] of Object.entries(rewards as Record<string, unknown>)) {
          const rewardsForRotation = collectRewardEntries(entries);
          for (const reward of rewardsForRotation) {
            pushFallbackDrop(out, uniqueNameIndex, reward.itemName, {
              location: `${planetName}/${nodeName}${gameMode ? ` (${gameMode})` : ""}, Rotation ${String(rotation).toUpperCase()}`,
              chance: reward.chance,
              rarity: reward.rarity,
              type: reward.itemName,
            });
          }
        }
      }
    }
  }

  const finalized: DerivedDropIndex = {};
  for (const [uniqueName, drops] of out.entries()) {
    finalized[uniqueName] = [...drops].sort((a, b) => b.chance - a.chance || a.location.localeCompare(b.location));
  }
  return finalized;
}

let hydratedMetaGeneration = -1;
let fallbackDropsByUnique: DerivedDropIndex | null = null;

function ensureSourceHelpersHydrated(): void {
  const generation = getInventoryMetaGeneration();
  if (hydratedMetaGeneration === generation) return;
  hydratedMetaGeneration = generation;
  fallbackDropsByUnique = null;
  for (const key of Object.keys(ALL_BY_UNIQUE)) delete ALL_BY_UNIQUE[key];
  for (const key of Object.keys(ALL_BY_NAME)) delete ALL_BY_NAME[key];

  const entries = (getLoadedInventoryMeta() ?? []) as AllItemEntry[];
  for (const raw of entries) {
    const entry = withManualReleaseDateFallback(raw);
    if (entry.uniqueName && !ALL_BY_UNIQUE[entry.uniqueName]) ALL_BY_UNIQUE[entry.uniqueName] = entry;
    if (entry.name && !ALL_BY_NAME[entry.name]) ALL_BY_NAME[entry.name] = entry;
  }
}

export async function ensureInventorySourceMeta(): Promise<boolean> {
  const loaded = await loadInventoryMeta();
  ensureSourceHelpersHydrated();
  return Boolean(loaded);
}

export function getAllEntry(
  uniqueName?: string,
  displayName?: string,
): AllItemEntry | null {
  ensureSourceHelpersHydrated();
  if (uniqueName) {
    const e = ALL_BY_UNIQUE[uniqueName];
    if (e) return e;
  }
  if (displayName) {
    const e = ALL_BY_NAME[displayName];
    if (e) return e;
  }
  return null;
}

export function resolveDropsForUniqueName(uniqueName?: string): InventorySourceDrop[] {
  ensureSourceHelpersHydrated();
  if (!uniqueName) return [];
  const directDrops = getAllEntry(uniqueName)?.drops ?? [];
  if (directDrops.length > 0) return directDrops;
  const derivedDrops = DERIVED_DROPS_BY_UNIQUE[uniqueName] ?? [];
  if (derivedDrops.length > 0) return derivedDrops;
  if (!fallbackDropsByUnique) {
    fallbackDropsByUnique = buildFallbackDropsByUniqueIndex((getLoadedInventoryMeta() ?? []) as AllItemEntry[]);
  }
  return fallbackDropsByUnique[uniqueName] ?? [];
}

export function resolveComponentDrops(component: {
  uniqueName?: string;
  name: string;
  drops?: InventorySourceDrop[];
}): InventorySourceDrop[] {
  if (Array.isArray(component.drops) && component.drops.length > 0) {
    return component.drops;
  }

  return resolveDropsForUniqueName(component.uniqueName);
}
