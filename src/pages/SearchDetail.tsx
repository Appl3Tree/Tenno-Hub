import { isTimedBoosterEffectId } from "../domain/items/timedBoosterEffects";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import { CatalogHeroArt, CatalogThumb, type CatalogThumbSize } from "../components/media/CatalogThumb";
import { WorkspaceAction, WorkspaceHero, WorkspaceSection } from "../components/workspace/WorkspaceChrome";
import { GroupedSourceList } from "../components/sources/GroupedSourceList";
import {
    classifySourceFamilyFromCatalog,
    classifySourceFamilyFromDropLocation,
    extractInlinePriceMeta,
    type GroupedSourceEntry,
} from "../components/sources/groupedSourceHelpers";
import { getAcquisitionByCatalogId } from "../catalog/items/itemAcquisition";
import { getAdversaryBlueprintWrapperInfo } from "../domain/catalog/adversaryBlueprintWrappers";
import { getProductionCraftingUses, getProductionRecipesForBlueprint, PRODUCTION_CRAFTING_RECIPES } from "../domain/items/productionFarmingRecipes";
import { formatFoundryDuration } from "../domain/items/foundryRecipePolicy";
import { SOURCE_INDEX } from "../catalog/sources/sourceCatalog";
import { getSyndicateVendorPrice, parseSyndicateVendorLabel } from "../catalog/sources/syndicateVendorPricing";
import { FULL_CATALOG, type CatalogId, type CatalogRecordBase } from "../domain/catalog/loadFullCatalog";
import { getPrimeAvailabilityStatus, isItemPrime } from "../domain/catalog/primeAvailability";
import { getNonPlayableRecordInfo, resolveVerifiedTradability } from "../domain/catalog/unreleasedCatalogRecords";
import { isOverLevelWeapon } from "../domain/catalog/overLevelWeapons";
import { getWeaponCatalog, type WeaponAttack, type WeaponDamage, type WeaponEntry } from "../domain/catalog/weaponCatalog";
import { isInternalFarmingRecord, isMissionLaunchDescriptor } from "../domain/items/internalFarmingRecord";
import { useTrackerStore } from "../store/store";
import { formatSourceDisplayLabel } from "../utils/sourceLabels";
import { getHighestOwnedArcaneRankWithFallback } from "../domain/logic/arcaneInventory";
import { getModRankInventorySnapshot } from "../domain/logic/modInventory";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../domain/logic/sharedRequirementCatalog";
import { useWorldStateData } from "../lib/useWorldStateData";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import type { VaultTrader } from "../lib/worldStateCache";
import {
    computePlatPer100Ducats,
    formatMarketPriceTooltip,
    formatPlatPrice,
    lookupMarketPrice,
    useMarketPrices,
} from "../lib/warframeMarket";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import type {
    RequirementItemNeed,
} from "../domain/logic/sharedRequirementEngine";
import {
    buildFoundryCraftingPlan,
    collectFoundryStillNeeded,
    collectReusableBlueprintIds,
    summarizeFoundryReadiness,
    type FoundryCraftingNode,
    type FoundryCraftingPlanSummary,
    type FoundryStillNeededEntry,
} from "../domain/logic/foundryCraftingSummary";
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
    getSearchEntityWikiUrl,
    type SearchDetailRef,
    type SearchEntityRecord,
} from "../domain/search/globalSearch";
import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import {
    clearCodexReturnRestorePending,
    parseCodexReleaseFilterFromParams,
    saveCodexHandoffContext,
} from "../domain/codex/codexTypes";
import {
    getCodexReleaseRegistry,
    getLoadedCodexDataset,
    loadCodexDataset,
    loadCodexProvenance,
} from "../domain/codex/codexDataLoader";
import type { CodexIndexEntry, CodexProvenanceEntry } from "../domain/codex/codexTypes";
import type { CodexReleasePrecision, CodexReleaseRecord, CodexReleaseRegistry } from "../domain/codex/releaseVersion";
import { getLoadedInventoryMeta } from "../domain/catalog/inventoryMetaLoader";
import { loadEntityDetail, type EntityDetail } from "../domain/catalog/entityDetailsLoader";
import { classifyFromRecord, isMasterableItem, type FullCatalogRecord } from "./inventory/inventoryClassification";

type DossierTab = "overview" | "how_to_get" | "crafting_tree" | "used_in";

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

type CraftingNode = FoundryCraftingNode;
type StillNeededEntry = FoundryStillNeededEntry;

type CraftedWithEntry = {
    catalogId: string;
    name: string;
    count: number;
    maxCount: number;
    usage: string[];
};

type VariantSibling = {
    catalogId: CatalogId;
    name: string;
    isCurrent: boolean;
};

type TreeExpandCommand = {
    mode: "default" | "all" | "none";
    version: number;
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
    dt_impact: "essentialimpactglyph",
    dt_magnetic_color: "essentialmagneticglyph",
    dt_magnetic: "essentialmagneticglyph",
    dt_poison_color: "toxinmodbundleicon",
    dt_poison: "toxinmodbundleicon",
    dt_puncture_color: "essentialpunctureglyph",
    dt_puncture: "essentialpunctureglyph",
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

function sanitizeReleaseDate(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (lower === "tba" || lower === "0000-00-00" || lower === "unknown" || lower === "unverified" || lower === "n/a" || lower === "none" || trimmed === "—" || trimmed === "-") {
        return null;
    }
    return trimmed;
}

function sanitizeReleaseLabel(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (
        lower === "tba" ||
        lower === "0000-00-00" ||
        lower === "unknown" ||
        lower === "n/a" ||
        lower === "none" ||
        trimmed === "—" ||
        trimmed === "-" ||
        trimmed.startsWith("/Lotus/") ||
        trimmed.startsWith("items:") ||
        trimmed.startsWith("mods:") ||
        /^[a-z]+_[a-z0-9_]+$/.test(trimmed) ||
        /^u\d+(?:\.[a-z0-9]+)+$/i.test(trimmed)
    ) {
        return null;
    }
    return trimmed;
}

function isSafeHttpUrl(value: unknown): value is string {
    return typeof value === "string" && (value.startsWith("https://") || value.startsWith("http://"));
}

function formatPrecisionLabel(precision: CodexReleasePrecision): string {
    switch (precision) {
        case "exact":
            return "Exact patch";
        case "family":
            return "Update cycle";
        case "interval":
            return "Bounded interval";
        case "date_only":
            return "Release date";
        default:
            return "Release unverified";
    }
}

function getPrecisionBadgeTone(precision: CodexReleasePrecision): string {
    switch (precision) {
        case "exact":
            return "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]";
        case "family":
            return "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]";
        case "interval":
        case "date_only":
            return "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]";
        default:
            return "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]";
    }
}

function formatEvidenceLinkLabel(url: string, authority?: CodexProvenanceEntry["sourceAuthority"]): string {
    let host = "";
    let pathname = "";
    try {
        const parsed = new URL(url);
        host = parsed.hostname.toLowerCase();
        pathname = parsed.pathname.toLowerCase();
    } catch {
        const lower = url.toLowerCase();
        if (lower.includes("wiki.warframe.com")) return "Warframe Wiki ↗";
        if (lower.includes("warframe.fandom.com")) return "Fandom Archive ↗";
        if (lower.includes("warframe-public-export")) return "DE Public Export Archive ↗";
        if (lower.includes("warframe.com")) {
            return lower.includes("patch-notes") ? "Official Patch Notes ↗" : "Official Warframe News ↗";
        }
    }
    if (host === "wiki.warframe.com" || host.endsWith(".wiki.warframe.com")) return "Warframe Wiki ↗";
    if (host === "warframe.fandom.com" || host.endsWith(".warframe.fandom.com")) return "Fandom Archive ↗";
    if (host === "forums.warframe.com") return "Official Warframe Forums ↗";
    if (host === "www.warframe.com" || host === "warframe.com") {
        if (pathname.includes("/patch-notes")) return "Official Patch Notes ↗";
        if (pathname.includes("/droptables")) return "Official DE Drop Tables ↗";
        return "Official Warframe News ↗";
    }
    if (host.includes("warframe-public-export") || pathname.includes("warframe-public-export")) return "DE Public Export Archive ↗";
    if (authority === "digital_extremes") return "Official Patch Notes ↗";
    if (authority === "warframe_wiki") return "Warframe Wiki ↗";
    if (authority === "public_export") return "DE Public Export ↗";
    return "Release Evidence ↗";
}

function formatIntroducedDisplay(
    releaseRecord: CodexReleaseRecord | null,
    precision: CodexReleasePrecision,
    rawLabel: string | null,
    releaseDate: string | null,
): string {
    if (releaseRecord) {
        if (releaseRecord.id === "u0.0" || /^vanilla$/i.test(releaseRecord.officialName)) {
            return "Closed Beta / Vanilla";
        }
        if (releaseRecord.isNamedMidCycle && releaseRecord.updateTitle) {
            return `${releaseRecord.officialName}: ${releaseRecord.updateTitle}`;
        }
        return releaseRecord.officialName;
    }
    const clean = sanitizeReleaseLabel(rawLabel);
    if (clean) {
        if (/^vanilla$/i.test(clean)) return "Closed Beta / Vanilla";
        if (/^unreleased\s*\/\s*unverified$/i.test(clean)) return "Release unverified";
        return clean;
    }
    if (precision === "date_only" && releaseDate) return releaseDate;
    return "Release unverified";
}

type ReleasePresentation = {
    introducedLabel: string;
    headerBadgeLabel: string;
    metadataReleaseValue: string;
    precision: CodexReleasePrecision;
    precisionLabel: string;
    precisionTone: string;
    releaseDateDisplay: string;
    updateCycleDisplay: string;
    evidenceLinks: Array<{ label: string; url: string }>;
    sourceSection: string | null;
    platformNote: string | null;
    conflictNote: string | null;
    primaryBrowse: { label: string; hash: string } | null;
    secondaryBrowse: { label: string; hash: string } | null;
};

function buildReleasePresentation(args: {
    provenance: CodexProvenanceEntry | null;
    codexEntry: CodexIndexEntry | null;
    registry: CodexReleaseRegistry;
    fallbackReleaseDate: unknown;
    wikiUrl: string | null;
}): ReleasePresentation {
    const { provenance, codexEntry, registry, fallbackReleaseDate, wikiUrl } = args;
    const rawFallbackDate = sanitizeReleaseDate(fallbackReleaseDate);
    const precision: CodexReleasePrecision =
        provenance?.precision ??
        codexEntry?.prec ??
        (rawFallbackDate ? "date_only" : "unverified");

    const releaseId = provenance?.releaseId ?? codexEntry?.relId ?? null;
    const releaseRecord = releaseId ? (registry.byId.get(releaseId) ?? null) : null;
    const majorFamily = provenance?.majorFamily ?? codexEntry?.major ?? releaseRecord?.majorFamily ?? null;
    const familySummary = majorFamily !== null ? (registry.familyByMajor.get(majorFamily) ?? null) : null;

    const releaseDate =
        sanitizeReleaseDate(provenance?.releaseDate) ??
        sanitizeReleaseDate(codexEntry?.relDate) ??
        sanitizeReleaseDate(releaseRecord?.date) ??
        rawFallbackDate;

    const introducedLabel = formatIntroducedDisplay(
        releaseRecord,
        precision,
        provenance?.releaseLabel ?? codexEntry?.relLabel ?? null,
        releaseDate,
    );

    const headerBadgeLabel = releaseRecord
        ? releaseRecord.id === "u0.0"
            ? "Vanilla"
            : releaseRecord.officialName
        : introducedLabel;

    const updateCycleDisplay = familySummary
        ? familySummary.majorFamily === 0
            ? "Closed Beta / Vanilla (0.x)"
            : familySummary.title
                ? `${familySummary.label}: ${familySummary.title}`
                : familySummary.label
        : majorFamily !== null
            ? majorFamily === 0
                ? "Closed Beta / Vanilla"
                : `Update ${majorFamily}`
            : precision === "interval"
                ? introducedLabel
                : precision === "date_only"
                    ? "Date-only record"
                    : "Unverified";

    const evidenceLinks: Array<{ label: string; url: string }> = [];
    const seenUrls = new Set<string>();
    const addLink = (url: unknown, label?: string) => {
        if (!isSafeHttpUrl(url)) return;
        const normalized = url.trim();
        if (seenUrls.has(normalized)) return;
        seenUrls.add(normalized);
        evidenceLinks.push({
            label: label ?? formatEvidenceLinkLabel(normalized, provenance?.sourceAuthority),
            url: normalized,
        });
    };

    if (provenance && isSafeHttpUrl(provenance.evidenceUrl)) {
        addLink(provenance.evidenceUrl, formatEvidenceLinkLabel(provenance.evidenceUrl, provenance.sourceAuthority));
    }
    if (releaseRecord?.patchNotesUrl) {
        addLink(releaseRecord.patchNotesUrl, "Official Patch Notes ↗");
    } else if (familySummary?.patchNotesUrl) {
        addLink(familySummary.patchNotesUrl, "Official Patch Notes ↗");
    }
    if (releaseRecord?.wikiUrl) {
        addLink(releaseRecord.wikiUrl, "Warframe Wiki ↗");
    } else if (familySummary?.wikiUrl) {
        addLink(familySummary.wikiUrl, "Warframe Wiki ↗");
    } else if (evidenceLinks.length === 0 && wikiUrl) {
        addLink(wikiUrl, "Warframe Wiki ↗");
    }

    const rawSourceSection = provenance?.sourceSection?.trim() ?? null;
    const sourceSection = rawSourceSection && !rawSourceSection.startsWith("/Lotus/")
        ? rawSourceSection
        : null;

    const platformScope = releaseRecord?.platformScope?.trim() ?? "";
    const platformNote = platformScope && platformScope !== "PC"
        ? `Platform track: ${platformScope}`
        : null;

    const conflictNote =
        provenance?.conflictResolution?.trim() ||
        (precision !== "exact" && precision !== "family" ? provenance?.investigationNote?.trim() || null : null);

    let primaryBrowse: { label: string; hash: string } | null = null;
    let secondaryBrowse: { label: string; hash: string } | null = null;

    if (majorFamily !== null) {
        primaryBrowse = {
            label: majorFamily === 0 ? "Browse Vanilla in Codex" : `Browse Update ${majorFamily} in Codex`,
            hash: buildRouteHash("codex", { update: String(majorFamily) }),
        };
        const isSubPatch =
            precision === "exact" &&
            releaseId !== null &&
            releaseRecord !== null &&
            !releaseRecord.isMajorLaunch;
        if (isSubPatch) {
            secondaryBrowse = {
                label: `Only ${releaseRecord.officialName}`,
                hash: buildRouteHash("codex", { op: "exact", patch: releaseId }),
            };
        }
    } else if (precision === "interval") {
        primaryBrowse = {
            label: "Browse bounded releases in Codex",
            hash: buildRouteHash("codex", { rel: "interval" }),
        };
    } else {
        primaryBrowse = {
            label: "Browse unverified releases in Codex",
            hash: buildRouteHash("codex", { rel: "unverified" }),
        };
    }

    return {
        introducedLabel,
        headerBadgeLabel,
        metadataReleaseValue: precision === "unverified" ? "Release unverified" : headerBadgeLabel,
        precision,
        precisionLabel: formatPrecisionLabel(precision),
        precisionTone: getPrecisionBadgeTone(precision),
        releaseDateDisplay: releaseDate ?? "Unverified",
        updateCycleDisplay,
        evidenceLinks,
        sourceSection,
        platformNote,
        conflictNote,
        primaryBrowse,
        secondaryBrowse,
    };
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

function formatBuildDuration(seconds: number | null | undefined): string | null {
    return formatFoundryDuration(seconds);
}

function buildWikiUrl(name: string, anchor?: string): string {
    const slug = name.trim().replace(/\s+/g, "_");
    return `https://wiki.warframe.com/w/${encodeURIComponent(slug)}${anchor ? `#${anchor}` : ""}`;
}

function buildWarframeMarketUrl(name: string, isSet: boolean): string {
    const baseName = isSet && !name.toLowerCase().endsWith(" set") ? `${name} Set` : name;
    const slug = baseName
        .trim()
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
    return `https://warframe.market/items/${slug}`;
}

function getDispositionPips(disposition: number): { pips: number; visual: string } {
    let pips = 1;
    if (disposition >= 1.31) pips = 5;
    else if (disposition >= 1.11) pips = 4;
    else if (disposition >= 0.90) pips = 3;
    else if (disposition >= 0.70) pips = 2;
    return {
        pips,
        visual: `${"●".repeat(pips)}${"○".repeat(5 - pips)}`,
    };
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

function getRealCodexDescription(description: unknown): string | null {
    if (typeof description !== "string") return null;
    const trimmed = description.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function isBlueprintName(name: string | null | undefined): boolean {
    return typeof name === "string" && name.trim().toLowerCase().endsWith(" blueprint");
}

function stripVariantAffixes(name: string): string {
    let base = name.trim();
    const prefixRe = /^(?:mk1-|kuva\s+|tenet\s+|dual\s+coda\s+|coda\s+|dex\s+|umbra\s+|amalgam\s+|primed\s+|archon\s+|galvanized\s+|prisma\s+|flawed\s+)/i;
    const suffixRe = /\s+(?:prime|vandal|wraith|umbra)$/i;
    for (let i = 0; i < 3; i += 1) {
        const next = base.replace(prefixRe, "").replace(suffixRe, "").trim();
        if (next === base) break;
        base = next;
    }
    return base.toLowerCase();
}

const VARIANT_EQUIP_CATEGORIES = ["Warframes", "Primary", "Secondary", "Melee", "Archwing", "Arch-Gun", "Arch-Melee", "Sentinels", "Pets", "Companions", "Necramechs"];

function findVariantSiblings(
    detailRef: SearchDetailRef | null,
    catalogId: CatalogId | null,
    entityName: string | null,
): VariantSibling[] {
    if (!detailRef || !catalogId || !entityName) return [];
    if (isBlueprintName(entityName)) return [];

    const currentRecord = FULL_CATALOG.recordsById[catalogId];
    if (!currentRecord) return [];

    const baseKey = stripVariantAffixes(entityName);
    if (!baseKey || baseKey.length < 2) return [];

    const currentEquipCategories = new Set(
        currentRecord.categories.filter((cat) => VARIANT_EQUIP_CATEGORIES.includes(cat)),
    );
    if (detailRef.kind === "item" && currentEquipCategories.size === 0) return [];

    const candidates = new Map<string, VariantSibling>();
    for (const record of Object.values(FULL_CATALOG.recordsById) as CatalogRecordBase[]) {
        if (!record.isDisplayable || record.displayAliasOf) continue;
        if (getNonPlayableRecordInfo(record.path)) continue;
        if (isInternalFarmingRecord(record.id, record.displayName)) continue;
        if (isMissionLaunchDescriptor(record.id, record.categories)) continue;
        if (isBlueprintName(record.displayName)) continue;

        if (detailRef.kind === "mod") {
            if (record.source !== "mods" && !record.categories.includes("Mods")) continue;
        } else if (detailRef.kind === "arcane") {
            if (!record.categories.includes("Arcanes")) continue;
        } else {
            if (record.source !== "items") continue;
            if (record.categories.includes("Mods") || record.categories.includes("Arcanes") || record.categories.includes("Skins")) continue;
            const sharesEquipCategory = record.categories.some((cat) => currentEquipCategories.has(cat));
            if (!sharesEquipCategory) continue;
        }

        if (stripVariantAffixes(record.displayName) !== baseKey) continue;
        const targetRef = getSearchDetailRefForCatalogId(record.id);
        if (!targetRef || targetRef.kind !== detailRef.kind) continue;

        const nameKey = record.displayName.toLowerCase();
        const isCurrent = record.id === catalogId;
        const existing = candidates.get(nameKey);
        if (!existing || isCurrent) {
            candidates.set(nameKey, {
                catalogId: record.id,
                name: record.displayName,
                isCurrent,
            });
        }
    }

    if (candidates.size <= 1) return [];

    return [...candidates.values()].sort((a, b) => {
        const aIsBase = a.name.toLowerCase() === baseKey;
        const bIsBase = b.name.toLowerCase() === baseKey;
        if (aIsBase !== bIsBase) return aIsBase ? -1 : 1;
        return a.name.localeCompare(b.name);
    });
}

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]";
const INITIAL_VARIANT_CAP = 6;
const INITIAL_DROP_CAP = 12;

function DossierCatalogThumb(props: {
    catalogId: string;
    name: string;
    size: CatalogThumbSize;
    className?: string;
}) {
    return (
        <CatalogThumb
            catalogId={props.catalogId}
            name={props.name}
            size={props.size}
            className={props.className}
        />
    );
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

    return parsed.sort((a, b) => b.chance - a.chance);
}

type RankEffectRow = {
    rank: number;
    drain: number | null;
    lines: string[];
};

function statLinesByRank(entry: SearchEntityRecord | null): RankEffectRow[] {
    if (!entry || !Array.isArray(entry.levelStats) || entry.levelStats.length === 0) return [];
    const rawBaseDrain = typeof entry.baseDrain === "number" && Number.isFinite(entry.baseDrain) ? entry.baseDrain : null;
    const rows: RankEffectRow[] = [];
    for (let rank = 0; rank < entry.levelStats.length; rank += 1) {
        const levelEntry = entry.levelStats[rank];
        if (!levelEntry || typeof levelEntry !== "object") continue;
        const rawStats = (levelEntry as { stats?: unknown }).stats;
        if (!Array.isArray(rawStats)) continue;
        const lines = rawStats
            .filter((line): line is string => typeof line === "string" && line.trim().length > 0)
            .map((line) => line.replace(/\\n/g, " ").replace(/\s+/g, " ").trim());
        if (lines.length === 0) continue;
        const drain = rawBaseDrain !== null
            ? (rawBaseDrain < 0 ? rawBaseDrain - rank : rawBaseDrain + rank)
            : null;
        rows.push({ rank, drain, lines });
    }
    return rows;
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
    releaseDisplayValue?: string | null;
    verifiedTradable?: boolean | null;
}): DetailMetaStat[] {
    const subtitleParts = splitCatalogSubtitle(args.entitySubtitle);
    const category = subtitleParts[0] ?? "Item";
    const specialization = subtitleParts.slice(1).join(" · ");
    const rarity = typeof args.entry.rarity === "string" && args.entry.rarity.trim() ? titleCase(args.entry.rarity) : "—";
    const compatibility = typeof args.entry.compatName === "string" && args.entry.compatName.trim() ? compactLabel(args.entry.compatName) : "—";
    const modSet = typeof args.entry.modSet === "string" && args.entry.modSet.trim() ? compactLabel(args.entry.modSet) : "—";
    const ducats = typeof args.entry.ducats === "number" ? formatNumber(args.entry.ducats) : "—";
    const releaseValue = sanitizeReleaseLabel(args.releaseDisplayValue) ?? sanitizeReleaseDate(args.entry.releaseDate) ?? "—";

    return [
        { label: "Category", value: category },
        ...(specialization ? [{ label: "Profile", value: specialization }] : []),
        ...(args.kind !== "item" && compatibility !== "—" ? [{ label: "Compatibility", value: compatibility }] : []),
        ...(rarity !== "—" ? [{ label: "Rarity", value: rarity }] : []),
        { label: "Release", value: releaseValue },
        { label: "Tradable", value: formatBool(typeof args.verifiedTradable === "boolean" ? args.verifiedTradable : (typeof args.entry.tradable === "boolean" ? args.entry.tradable : null)) },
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

let cachedReusableBlueprintIds: ReadonlySet<string> | null = null;
function getReusableBlueprintIds(): ReadonlySet<string> {
    if (!cachedReusableBlueprintIds) {
        cachedReusableBlueprintIds = collectReusableBlueprintIds(getWfcdRequirementRecipes());
    }
    return cachedReusableBlueprintIds;
}

function collectStillNeededLeaves(nodes: CraftingNode[]): StillNeededEntry[] {
    return collectFoundryStillNeeded(nodes, { reusableBlueprintIds: getReusableBlueprintIds() });
}

const EMPTY_CRAFTING_PLAN: FoundryCraftingPlanSummary = {
    nodes: [],
    missingCredits: 0,
    recipe: null,
};

function buildCraftingTree(
    catalogId: string,
    counts: Record<string, number>,
    credits: number,
    completedPrereqs: Record<string, boolean>,
    explicitCompletedPrereqs: Record<string, boolean>,
    spoilerProtection: boolean,
    vaultTrader?: VaultTrader | null,
    preferredRecipeId?: string | null,
): FoundryCraftingPlanSummary {
    const isBlueprint = getProductionRecipesForBlueprint(catalogId).length > 0;
    if (!isBlueprint && !PRODUCTION_CRAFTING_RECIPES[catalogId]?.length) return EMPTY_CRAFTING_PLAN;
    return buildFoundryCraftingPlan({
        catalogId,
        isBlueprint,
        counts,
        credits,
        completedPrereqs,
        explicitCompletedPrereqs,
        spoilerProtection,
        vaultTrader,
        recipesByOutput: PRODUCTION_CRAFTING_RECIPES,
        buildPlan: buildCatalogSharedRequirementPlan,
        getSourceGroup,
        preferredRecipeId,
    });
}

const CRAFTED_WITH_CACHE = new Map<string, CraftedWithEntry[]>();

function computeCraftedWithEntries(catalogId: string): CraftedWithEntry[] {
    const cached = CRAFTED_WITH_CACHE.get(catalogId);
    if (cached) return cached;

    const usesByOutput = new Map<string, { counts: number[]; usages: Set<string> }>();
    for (const revUse of getProductionCraftingUses(catalogId)) {
        if (revUse.outputItemId === catalogId) continue;
        const use = usesByOutput.get(revUse.outputItemId) ?? { counts: [], usages: new Set<string>() };
        use.counts.push(revUse.count);
        if (revUse.kind === "ingredient") {
            use.usages.add("ingredient");
        } else {
            const recipe = PRODUCTION_CRAFTING_RECIPES[revUse.outputItemId]?.find((r) => r.id === revUse.recipeId);
            const bp = recipe?.blueprints.find((b) => b.itemId === catalogId);
            use.usages.add(bp?.consumption === "consumed"
                ? "consumed blueprint"
                : bp?.consumption === "reusable"
                    ? "reusable blueprint"
                    : "blueprint; consumption unknown");
        }
        usesByOutput.set(revUse.outputItemId, use);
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

function resolveCraftingNodeStatus(node: CraftingNode): { label: string; tone: string } {
    const baseLabel = craftingStatusLabel(node.status);
    if (baseLabel === "Source unknown" && node.acquisitionSources.length > 0) {
        const hasAvail = node.acquisitionSources.some((s) => s.state === "available");
        return hasAvail
            ? { label: "Farmable", tone: "border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]" }
            : { label: "Needs prereq", tone: "border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]" };
    }
    if (node.status === "complete" || node.status === "craftable-now") {
        return { label: baseLabel, tone: "border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]" };
    }
    if (node.status === "pending") {
        return { label: baseLabel, tone: "border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]" };
    }
    return { label: baseLabel, tone: "border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]" };
}

function CraftingTreeNode(props: {
    node: CraftingNode;
    depth: number;
    expandCommand: TreeExpandCommand;
    onOpenDetail?: (catalogId: string) => void;
}) {
    const hasChildren = props.node.children.length > 0;
    const [override, setOverride] = useState<{ version: number; expanded: boolean } | null>(null);
    const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(props.node.catalogId as never));
    const setCount = useTrackerStore((s) => s.setCount);

    const defaultExpanded = props.expandCommand.version > 0
        ? (props.expandCommand.mode === "all" ? true : props.expandCommand.mode === "none" ? false : props.depth < 1)
        : props.depth < 1;
    const expanded = override && override.version === props.expandCommand.version ? override.expanded : defaultExpanded;

    const satisfied = Math.min(props.node.count, props.node.owned + props.node.pending);
    const progressPct = props.node.count > 0 ? Math.min(100, Math.round((satisfied / props.node.count) * 100)) : 100;
    const primaryHint = props.node.acquisitionSources.find((s) => s.state === "available") ?? props.node.acquisitionSources[0];

    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-3 sm:px-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <DossierCatalogThumb
                            catalogId={props.node.catalogId}
                            name={props.node.name}
                            size={props.depth === 0 ? "sm" : "xs"}
                            className="shrink-0"
                        />
                        {canOpenDetail && props.onOpenDetail ? (
                            <button
                                type="button"
                                onClick={() => props.onOpenDetail?.(props.node.catalogId)}
                                className={`inline-flex min-h-11 items-center rounded-md px-1 text-left text-sm font-semibold text-[color:var(--wf-accent-text)] underline decoration-transparent underline-offset-4 transition hover:decoration-current sm:min-h-0 sm:px-0 ${FOCUS_RING}`}
                            >
                                {props.node.name}
                            </button>
                        ) : (
                            <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{props.node.name}</div>
                        )}
                        {(() => {
                            const statusInfo = resolveCraftingNodeStatus(props.node);
                            return (
                                <span className={["rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]", statusInfo.tone].join(" ")}>
                                    {statusInfo.label}
                                </span>
                            );
                        })()}
                        {hasChildren ? (
                            <button
                                type="button"
                                onClick={() => setOverride({ version: props.expandCommand.version, expanded: !expanded })}
                                className={`inline-flex min-h-11 items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-muted)] transition hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] sm:min-h-[32px] ${FOCUS_RING}`}
                                aria-expanded={expanded}
                            >
                                {expanded ? "Hide parts" : `Show parts (${props.node.children.length})`}
                            </button>
                        ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="min-w-[160px] flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                                <span className="font-medium text-[color:var(--wf-text-strong)]">
                                    {props.node.owned.toLocaleString()} / {props.node.count.toLocaleString()} owned
                                </span>
                                {props.node.pending > 0 ? (
                                    <span className="text-[color:var(--wf-info)]">· {props.node.pending.toLocaleString()} in Foundry</span>
                                ) : null}
                                {props.node.remaining > 0 ? (
                                    <span className="font-semibold text-[color:var(--wf-warning)]">
                                        · Need {props.node.remaining.toLocaleString()} more
                                    </span>
                                ) : null}
                            </div>
                            <div className="h-1.5 w-full max-w-[260px] overflow-hidden rounded-full bg-[color:var(--wf-surface-2)]">
                                <div
                                    className={[
                                        "h-full rounded-full transition-all",
                                        props.node.remaining === 0 ? "bg-[color:var(--wf-success)]" : "bg-[color:var(--wf-accent-primary)]",
                                    ].join(" ")}
                                    style={{ width: `${Math.max(progressPct > 0 ? 6 : 0, progressPct)}%` }}
                                />
                            </div>
                        </div>

                        <div
                            className="flex shrink-0 items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <button
                                type="button"
                                className={`flex h-11 w-11 items-center justify-center text-base text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35 sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                onClick={() => setCount(props.node.catalogId, Math.max(0, props.node.inventoryQuantity - 1))}
                                disabled={props.node.inventoryQuantity <= 0}
                                aria-label={`Decrease owned ${props.node.name}`}
                            >
                                −
                            </button>
                            <div className="min-w-[2.75rem] px-2.5 text-center text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                {props.node.inventoryQuantity.toLocaleString()}
                            </div>
                            <button
                                type="button"
                                className={`flex h-11 w-11 items-center justify-center text-base text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                onClick={() => setCount(props.node.catalogId, props.node.inventoryQuantity + 1)}
                                aria-label={`Increase owned ${props.node.name}`}
                            >
                                +
                            </button>
                        </div>
                    </div>

                    {primaryHint ? (
                        <div className="text-xs text-[color:var(--wf-text-muted)]">
                            <span className="font-medium text-[color:var(--wf-text-dim)]">Source hint:</span>{" "}
                            {primaryHint.label}
                            {props.node.acquisitionSources.length > 1 ? ` (+${props.node.acquisitionSources.length - 1} more)` : ""}
                        </div>
                    ) : null}

                    <div className="pt-0.5">
                        <ItemAcquisitionMethods catalogId={props.node.catalogId} defaultExpanded={false} />
                    </div>
                </div>
            </div>

            {hasChildren && expanded ? (
                <div className="mt-3 ml-3 space-y-2.5 border-l-2 border-[color:var(--wf-border-subtle)] pl-3 sm:ml-4 sm:pl-4">
                    {props.node.children.map((child) => (
                        <CraftingTreeNode
                            key={`${child.catalogId}-${props.depth + 1}`}
                            node={child}
                            depth={props.depth + 1}
                            expandCommand={props.expandCommand}
                            onOpenDetail={props.onOpenDetail}
                        />
                    ))}
                </div>
            ) : null}
        </div>
    );
}

function CraftingTreeList(props: {
    nodes: CraftingNode[];
    depth?: number;
    expandCommand: TreeExpandCommand;
    onOpenDetail?: (catalogId: string) => void;
}) {
    const depth = props.depth ?? 0;
    if (props.nodes.length === 0) return null;

    return (
        <div className={depth === 0 ? "space-y-3" : "ml-3 space-y-2.5 border-l-2 border-[color:var(--wf-border-subtle)] pl-3 sm:ml-4 sm:pl-4"}>
            {props.nodes.map((node) => (
                <CraftingTreeNode
                    key={`${node.catalogId}-${depth}`}
                    node={node}
                    depth={depth}
                    expandCommand={props.expandCommand}
                    onOpenDetail={props.onOpenDetail}
                />
            ))}
        </div>
    );
}

function StepperControl(props: StepperControlProps) {
    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3.5">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">{props.label}</div>
                    {props.hint ? <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{props.hint}</div> : null}
                </div>
                <div className="flex items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                    <button
                        type="button"
                        className={`flex h-11 w-11 items-center justify-center text-lg text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35 sm:h-10 sm:w-10 ${FOCUS_RING}`}
                        onClick={props.onDecrease}
                        disabled={props.decreaseDisabled}
                        aria-label={`Decrease ${props.label}`}
                    >
                        −
                    </button>
                    <div className="flex min-w-[3.25rem] items-center justify-center border-x border-[color:var(--wf-border-subtle)] px-3 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                        {props.value}
                    </div>
                    <button
                        type="button"
                        className={`flex h-11 w-11 items-center justify-center text-lg text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35 sm:h-10 sm:w-10 ${FOCUS_RING}`}
                        onClick={props.onIncrease}
                        disabled={props.increaseDisabled}
                        aria-label={`Increase ${props.label}`}
                    >
                        +
                    </button>
                </div>
            </div>
        </div>
    );
}

function navigateToSearchDetailHash(nextRef: SearchDetailRef) {
    window.location.hash = buildSearchDetailHash(nextRef);
}

function navigateToPageHash(page: "dashboard" | "inventory" | "mods" | "arcanes" | "build_planner") {
    window.location.hash = buildRouteHash(page);
}

type SearchDetailProps = {
    detailRef: SearchDetailRef | null;
    breadcrumbs?: SearchDetailRef[];
    onSelectBreadcrumb?: (index: number) => void;
    onClose?: () => void;
    onNavigate?: (ref: SearchDetailRef) => void;
    canGoBack?: boolean;
    onBack?: () => void;
    mode?: "page" | "panel";
};

export default function SearchDetail(props: SearchDetailProps) {
    const itemKey = props.detailRef ? `${props.detailRef.kind}:${props.detailRef.id}` : "none";
    return <SearchDetailContent key={itemKey} {...props} />;
}

function SearchDetailContent(props: SearchDetailProps) {
    const worldState = useWorldStateData();
    const marketIndex = useMarketPrices();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const tabBodyRef = useRef<HTMLDivElement | null>(null);
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
    const removeGoal = useTrackerStore((s) => s.removeGoal);
    const setCount = useTrackerStore((s) => s.setCount);
    const setModCount = useTrackerStore((s) => s.setModCount);
    const setModRankInventory = useTrackerStore((s) => s.setModRankInventory);
    const setArcaneRankInventory = useTrackerStore((s) => s.setArcaneRankInventory);
    const setMastered = useTrackerStore((s) => s.setMastered);
    const setOverLevelMastered = useTrackerStore((s) => s.setOverLevelMastered);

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
    const overLevelMastered = useTrackerStore((s) => s.state.mastery.overLevelMastered ?? EMPTY_MASTERY);
    const baseCompletedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_PREREQS);
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETIONS);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);

    const completedPrereqs = useMemo(
        () => deriveCompletedMap(baseCompletedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, counts ?? {}),
        [baseCompletedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, counts],
    );
    const { spoilerProtection } = useFarmingPlannerPreferences();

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
        explicitCompletedPrereqs: baseCompletedPrereqs,
        spoilerProtection,
        vaultTrader: worldState?.vaultTrader,
    }), [goals, counts, inventoryCredits, inventoryArcaneRanks, completedPrereqs, baseCompletedPrereqs, spoilerProtection, worldState?.vaultTrader]);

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
    const catalogRecord = catalogId ? FULL_CATALOG.recordsById[catalogId] ?? null : null;
    const isAppliedEffect = isTimedBoosterEffectId(catalogId);

    const codexCid = useMemo(() => {
        if (!detailRef || isAppliedEffect || (detailRef.kind as string) === "applied_effect") return null;
        if (detailRef.kind === "mod") {
            return detailRef.id.startsWith("mods:") ? detailRef.id : `mods:${detailRef.id}`;
        }
        return detailRef.id.startsWith("items:") ? detailRef.id : `items:${detailRef.id}`;
    }, [detailRef, isAppliedEffect]);

    const codexRawPath = useMemo(() => {
        if (!detailRef || isAppliedEffect) return null;
        return detailRef.id.replace(/^(?:items|mods):/, "");
    }, [detailRef, isAppliedEffect]);

    const codexRegistry = useMemo(() => getCodexReleaseRegistry(), []);
    const cachedCodexEntry = useMemo(() => {
        if (!codexCid) return null;
        const cached = getLoadedCodexDataset();
        if (!cached) return null;
        return cached.byCid.get(codexCid) ?? (codexRawPath ? cached.byPath.get(codexRawPath) ?? null : null);
    }, [codexCid, codexRawPath]);

    const [asyncCodexRelease, setAsyncCodexRelease] = useState<{
        cid: string;
        entry: CodexIndexEntry | null;
        provenance: CodexProvenanceEntry | null;
        provenanceSettled: boolean;
    } | null>(null);

    useEffect(() => {
        if (!codexCid) return;
        let cancelled = false;

        void loadCodexProvenance(codexCid)
            .then(async (prov) => {
                if (prov) return prov;
                const altCid = codexCid.startsWith("items:")
                    ? `mods:${codexCid.slice("items:".length)}`
                    : `items:${codexCid.slice("mods:".length)}`;
                return loadCodexProvenance(altCid);
            })
            .catch(() => null)
            .then((prov) => {
                if (cancelled) return;
                setAsyncCodexRelease((prev) => ({
                    cid: codexCid,
                    entry: prev?.cid === codexCid ? prev.entry : null,
                    provenance: prov,
                    provenanceSettled: true,
                }));
            });

        void loadCodexDataset()
            .then(async (ds) => {
                if (cancelled) return;
                const found = ds.byCid.get(codexCid) ?? (codexRawPath ? ds.byPath.get(codexRawPath) ?? null : null);
                if (!found) return;
                const matchedProv = found.cid !== codexCid
                    ? await loadCodexProvenance(found.cid).catch(() => null)
                    : null;
                if (cancelled) return;
                setAsyncCodexRelease((prev) => ({
                    cid: codexCid,
                    entry: found,
                    provenance: matchedProv ?? (prev?.cid === codexCid ? prev.provenance : null),
                    provenanceSettled: matchedProv ? true : (prev?.cid === codexCid ? prev.provenanceSettled : false),
                }));
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
        };
    }, [codexCid, codexRawPath]);

    const codexEntry = (asyncCodexRelease?.cid === codexCid ? asyncCodexRelease.entry : null) ?? cachedCodexEntry;
    const codexProvenance = asyncCodexRelease?.cid === codexCid ? asyncCodexRelease.provenance : null;
    const codexReleaseLoading = Boolean(codexCid) && !(asyncCodexRelease?.cid === codexCid && asyncCodexRelease.provenanceSettled);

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
        return [...catalogEntries, ...dropEntries].filter((item) => {
            const key = `${item.family}:${item.title}:${item.meta ?? ""}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }, [acquisition?.sources, drops, entry, rawLotusData]);

    const nonPlayableInfo = useMemo(
        () => getNonPlayableRecordInfo(detailRef?.id ?? catalogId),
        [detailRef?.id, catalogId],
    );
    const wikiUrl = getSearchEntityWikiUrl(entry, entity?.name);
    const isCheckingReleaseHistory = Boolean(codexCid) && !nonPlayableInfo && codexReleaseLoading && !codexProvenance && !codexEntry;
    const releasePresentation = useMemo(
        () => (!codexCid || nonPlayableInfo
            ? null
            : buildReleasePresentation({
                provenance: codexProvenance,
                codexEntry,
                registry: codexRegistry,
                fallbackReleaseDate: entry?.releaseDate,
                wikiUrl,
            })),
        [codexCid, codexEntry, codexProvenance, codexRegistry, entry?.releaseDate, nonPlayableInfo, wikiUrl],
    );

    const rankEffects = useMemo(() => statLinesByRank(entry), [entry]);
    const weaponStats = useMemo(() => (weapon ? getWeaponStatRows(weapon) : []), [weapon]);
    const weaponDamageRows = useMemo(() => (weapon ? getWeaponDamageRows(weapon.damage) : []), [weapon]);
    const rawTradable = entry?.tradable === true || rawLotusData?.tradable === true;
    const isTradable = !nonPlayableInfo && resolveVerifiedTradability(detailRef?.id ?? catalogId, rawTradable);
    const overviewStats = useMemo(
        () => buildOverviewStats({
            kind: detailRef?.kind ?? "item",
            entitySubtitle: entity?.subtitle ?? "",
            entry: entry ?? {},
            releaseDisplayValue: isCheckingReleaseHistory ? null : (releasePresentation?.metadataReleaseValue ?? null),
            verifiedTradable: nonPlayableInfo
                ? false
                : (typeof entry?.tradable === "boolean" || typeof rawLotusData?.tradable === "boolean" ? isTradable : null),
        }),
        [detailRef?.kind, entity?.subtitle, entry, isCheckingReleaseHistory, isTradable, nonPlayableInfo, rawLotusData?.tradable, releasePresentation?.metadataReleaseValue],
    );
    const realCodexDescription = useMemo(() => getRealCodexDescription(entry?.description), [entry?.description]);
    const descriptionNode = useMemo(
        () => (realCodexDescription ? renderCodexText(realCodexDescription) : null),
        [realCodexDescription],
    );

    const [selectedRecipeSelection, setSelectedRecipeSelection] = useState<{ catalogId: string; recipeId: string } | null>(null);
    const availableOutputRecipes = useMemo(() => {
        if (detailRef?.kind !== "item" || !catalogId) return [];
        const rows = PRODUCTION_CRAFTING_RECIPES[catalogId] ?? [];
        return [...rows].sort((a, b) => {
            const qa = a.outputQuantity ?? Number.MAX_SAFE_INTEGER;
            const qb = b.outputQuantity ?? Number.MAX_SAFE_INTEGER;
            if (qa !== qb) return qa - qb;
            return a.id.localeCompare(b.id);
        });
    }, [catalogId, detailRef?.kind]);
    const preferredRecipeId =
        catalogId && selectedRecipeSelection?.catalogId === catalogId
            ? selectedRecipeSelection.recipeId
            : null;

    const craftingPlan = useMemo(
        () => (detailRef?.kind === "item" && catalogId
            ? buildCraftingTree(catalogId, counts, inventoryCredits, completedPrereqs, baseCompletedPrereqs, spoilerProtection, worldState?.vaultTrader, preferredRecipeId)
            : EMPTY_CRAFTING_PLAN),
        [catalogId, counts, inventoryCredits, completedPrereqs, baseCompletedPrereqs, spoilerProtection, detailRef, worldState, preferredRecipeId],
    );
    const craftingTree = craftingPlan.nodes;
    const stillNeededList = useMemo(() => collectStillNeededLeaves(craftingTree), [craftingTree]);
    const foundryReadiness = useMemo(
        () => summarizeFoundryReadiness({
            nodes: craftingTree,
            stillNeeded: stillNeededList,
            rootStatus: craftingPlan.rootStatus,
            missingCredits: craftingPlan.missingCredits,
        }),
        [craftingPlan, craftingTree, stillNeededList],
    );
    const primaryRecipe = useMemo(() => {
        if (craftingPlan.recipe) return craftingPlan.recipe;
        if (!catalogId) return null;
        const recipes = getWfcdRequirementRecipes()[catalogId];
        return recipes?.find((r) => r.outputItemId === catalogId) ?? recipes?.[0] ?? null;
    }, [catalogId, craftingPlan]);

    const activeRequirement = catalogId ? activeRequirementById.get(String(catalogId)) : undefined;
    const [asyncCraftedWith, setAsyncCraftedWith] = useState<{ catalogId: CatalogId; entries: CraftedWithEntry[] } | null>(null);
    const [expandedCraftedWithCatalogId, setExpandedCraftedWithCatalogId] = useState<CatalogId | null>(null);
    const [showAllVariants, setShowAllVariants] = useState(false);
    const [showAllDrops, setShowAllDrops] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);
    const copyTimerRef = useRef<number | null>(null);

    const [activeTab, setActiveTab] = useState<DossierTab>("overview");
    const [treeExpandCommand, setTreeExpandCommand] = useState<TreeExpandCommand>({ mode: "default", version: 0 });
    const [acquisitionSummary, setAcquisitionSummary] = useState<{
        catalogId: string;
        routeCount: number;
        blueprintRouteCount: number;
        recipeCount: number;
    } | null>(null);

    useEffect(() => () => {
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    }, []);

    const isBlueprint = isBlueprintName(entity?.name ?? null) || (catalogId ? String(catalogId).toLowerCase().endsWith("blueprint") : false);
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

    const isOverLevel = detailRef?.id ? isOverLevelWeapon(detailRef.id) : false;
    const isMasterable = useMemo(() => {
        if (!detailRef || detailRef.kind !== "item" || !catalogRecord) return false;
        if (weapon) return true;
        const cls = classifyFromRecord(catalogId ?? detailRef.id, catalogRecord as FullCatalogRecord);
        return isMasterableItem(cls, catalogRecord.path);
    }, [catalogId, catalogRecord, detailRef, weapon]);
    const isWarframeItem = Boolean(catalogRecord?.categories.includes("Warframes"));

    const isMastered = catalogId
        ? Boolean(isOverLevel ? (overLevelMastered[catalogId] || mastered[catalogId]) : mastered[catalogId])
        : false;
    const isOwned = detailRef?.kind === "arcane" ? highestOwnedArcaneRank !== null : ownedCount > 0;
    const existingGoal = useMemo(
        () => (catalogId ? (goals ?? []).find((g) => g && g.catalogId === catalogId) ?? null : null),
        [catalogId, goals],
    );

    const rawMasteryReq = typeof entry?.masteryReq === "number" ? entry.masteryReq : Number(rawLotusData?.masteryReq ?? 0);
    const masteryReq = Number.isFinite(rawMasteryReq) && rawMasteryReq > 0 ? Math.floor(rawMasteryReq) : null;

    const isPrime = catalogId ? isItemPrime(catalogId) : false;
    const primeStatus = catalogId && isPrime ? getPrimeAvailabilityStatus(catalogId, worldState) : null;
    const isBaroItem = Boolean(acquisition?.sources.some((s) => s.startsWith("data:vendor/baro-ki-teer")));
    const isBuiltPrimeEquipmentPath = Boolean(
        detailRef?.id
        && !/\/BeastWeapons\//i.test(detailRef.id)
        && !/\/SentinelWeapons\//i.test(detailRef.id)
        && !/\/PhotoBooth\/|PhotoboothTile/i.test(detailRef.id)
        && !/\/(?:Skins|Glyphs|AvatarImages|Titles|ShipDecos|Sigils|Suits\/.*Helmet)\//i.test(detailRef.id)
        && !/(?:ExcaliburPrime|SkanaPrime|LatoPrime)$/i.test(detailRef.id)
        && !(Boolean(weapon) && /^\/Lotus\/Powersuits\//i.test(detailRef.id))
        && (Boolean(weapon) || Boolean(catalogRecord?.categories.some((c) =>
            c === "Warframes" || c === "Primary" || c === "Secondary" || c === "Melee"
            || c === "Archwing" || c === "Arch-Gun" || c === "Arch-Melee" || c === "Sentinels"
        ))),
    );
    const isPrimeEquipmentSetLink = Boolean(
        isPrime && !isTradable && !isBlueprint && detailRef?.kind === "item" && isBuiltPrimeEquipmentPath,
    );
    const marketPrice = useMemo(() => {
        if (!marketIndex || nonPlayableInfo || !entity?.name || (!isTradable && !isPrimeEquipmentSetLink)) return null;
        return lookupMarketPrice(marketIndex, {
            catalogId,
            uniqueName: detailRef?.id,
            name: entity.name,
            allowPrimeSetFallback: isPrimeEquipmentSetLink || (isPrime && !isBlueprint),
        });
    }, [catalogId, detailRef, entity, isBlueprint, isPrime, isPrimeEquipmentSetLink, isTradable, marketIndex, nonPlayableInfo]);
    const ducats = useMemo(() => {
        const val = typeof entry?.ducats === "number" ? entry.ducats : Number(rawLotusData?.ducats ?? 0);
        if (Number.isFinite(val) && val > 0) return val;
        if (marketPrice?.ducats && marketPrice.ducats > 0) return marketPrice.ducats;
        return null;
    }, [entry, marketPrice, rawLotusData]);
    const platPer100Ducats = useMemo(
        () => computePlatPer100Ducats(marketPrice?.avgPrice, ducats),
        [ducats, marketPrice?.avgPrice],
    );
    const showMarketLink = Boolean(entity?.name && !nonPlayableInfo && (isTradable || isPrimeEquipmentSetLink));
    const marketUrl = showMarketLink && entity?.name
        ? (marketPrice?.marketUrl ?? buildWarframeMarketUrl(entity.name, isPrimeEquipmentSetLink))
        : null;

    const rivenDispo = useMemo(() => {
        if (!weapon || !Number.isFinite(weapon.disposition) || weapon.disposition <= 0) return null;
        return { raw: weapon.disposition, ...getDispositionPips(weapon.disposition) };
    }, [weapon]);

    const variantSiblings = useMemo(
        () => findVariantSiblings(detailRef, catalogId, entity?.name ?? null),
        [detailRef, catalogId, entity?.name],
    );
    const visibleVariantSiblings = useMemo(() => {
        if (showAllVariants || variantSiblings.length <= INITIAL_VARIANT_CAP) return variantSiblings;
        const firstBatch = variantSiblings.slice(0, INITIAL_VARIANT_CAP);
        if (firstBatch.some((item) => item.isCurrent)) return firstBatch;
        const currentItem = variantSiblings.find((item) => item.isCurrent);
        return currentItem ? [...firstBatch.slice(0, INITIAL_VARIANT_CAP - 1), currentItem] : firstBatch;
    }, [showAllVariants, variantSiblings]);

    const breadcrumbItems = useMemo(() => {
        const list = props.breadcrumbs ?? (detailRef ? [detailRef] : []);
        return list.map((ref) => {
            const match = getSearchEntity(ref, inventoryMeta);
            const fallbackCid = getCatalogIdForPath(ref.id);
            const fallbackName = fallbackCid ? FULL_CATALOG.recordsById[fallbackCid]?.displayName : undefined;
            return {
                ref,
                label: match?.name ?? fallbackName ?? ref.id.split("/").pop() ?? ref.id,
            };
        });
    }, [detailRef, inventoryMeta, props.breadcrumbs]);

    const cachedCraftedWith = detailRef?.kind === "item" && catalogId ? CRAFTED_WITH_CACHE.get(catalogId) : undefined;
    const craftedWithEntries = useMemo(() => {
        if (detailRef?.kind !== "item" || !catalogId) return [];
        if (cachedCraftedWith) return cachedCraftedWith.filter((item) => item.catalogId !== catalogId);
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
            const nextEntries = computeCraftedWithEntries(catalogId).filter((item) => item.catalogId !== catalogId);
            startTransition(() => {
                setAsyncCraftedWith({ catalogId, entries: nextEntries });
            });
        }, 0);

        return () => window.clearTimeout(timer);
    }, [catalogId, detailRef?.kind]);

    useEffect(() => {
        const frame = window.requestAnimationFrame(() => {
            if (mode === "panel") {
                tabBodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
            } else if (activeTab === "overview") {
                window.scrollTo({ top: 0, behavior: "auto" });
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, [activeTab, mode]);

    function closePanel() {
        if (props.onClose) {
            props.onClose();
            return;
        }
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }

    function clearDetailAndGo(page: "dashboard" | "inventory" | "mods" | "arcanes" | "build_planner") {
        setActivePage(page);
        navigateToPageHash(page);
    }

    function browseInCodex(targetHash: string) {
        clearCodexReturnRestorePending();
        const parsedTarget = parseRouteHash(targetHash);
        const targetParams = new URLSearchParams(parsedTarget?.params ?? "");
        saveCodexHandoffContext({
            codexHash: targetHash,
            summaryLabel: "Codex",
            query: targetParams.get("q") ?? "",
            releaseFilter: parseCodexReleaseFilterFromParams(targetParams),
        });
        const oldURL = window.location.href;
        const nextUrl = `${window.location.pathname}${window.location.search}${targetHash}`;
        const nextState = { tennoHubRoute: "codex" as const };
        window.history.pushState(nextState, "", nextUrl);
        useTrackerStore.getState().setActivePage("codex");
        window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
        window.dispatchEvent(new PopStateEvent("popstate", { state: nextState }));
    }

    function openCatalogDetail(nextCatalogId: string) {
        const nextRef = getSearchDetailRefForCatalogId(nextCatalogId as never);
        if (!nextRef) return;

        if (props.onNavigate) {
            props.onNavigate(nextRef);
            return;
        }

        navigateToSearchDetailHash(nextRef);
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

    function toggleMasteredState() {
        if (!catalogId || !isMasterable) return;
        const nextVal = !isMastered;
        if (isOverLevel) setOverLevelMastered(catalogId, nextVal);
        else setMastered(catalogId, nextVal);
    }

    function toggleGoalPin() {
        if (!catalogId || isAppliedEffect || !detailRef) return;
        if (existingGoal) {
            removeGoal(existingGoal.id);
        } else if (!nonPlayableInfo) {
            addGoalCatalog(catalogId, 1, detailRef.kind === "item" ? "item" : detailRef.kind);
        }
    }

    if (!detailRef || !entity || !entry) {
        return (
            <div className="space-y-4 p-4 sm:p-6">
                <h1 id="search-detail-title" className="sr-only">Dossier not found</h1>
                <WorkspaceHero
                    eyebrow="Search Detail"
                    title="Dossier not found"
                    description="This detail link is missing or no longer matches a catalog entry."
                    actions={
                        <WorkspaceAction onClick={() => (mode === "panel" ? closePanel() : clearDetailAndGo("dashboard"))}>
                            {mode === "panel" ? "Close Panel" : "Return to Dashboard"}
                        </WorkspaceAction>
                    }
                />
            </div>
        );
    }

    const hasHowToGet = Boolean(catalogId || sourceEntries.length > 0);
    const hasCraftingTree = craftingTree.length > 0;
    const hasUsedIn = craftedWithLoading || craftedWithEntries.length > 0;
    const howToGetCount =
        acquisitionSummary && acquisitionSummary.catalogId === catalogId
            ? acquisitionSummary.routeCount + acquisitionSummary.blueprintRouteCount
            : sourceEntries.length;

    const buildCredits = primaryRecipe?.buildCredits ?? null;
    const buildTimeSeconds = primaryRecipe?.buildTimeSeconds ?? null;
    const buildDurationLabel = formatBuildDuration(buildTimeSeconds);

    const tabs: Array<{ id: DossierTab; label: string; count?: number }> = [
        { id: "overview", label: "Overview & Stats" },
        ...(hasHowToGet ? [{ id: "how_to_get" as const, label: "How to Get", count: howToGetCount > 0 ? howToGetCount : undefined }] : []),
        ...(hasCraftingTree ? [{ id: "crafting_tree" as const, label: "Crafting Tree", count: craftingTree.length }] : []),
        ...(hasUsedIn ? [{ id: "used_in" as const, label: "Used In", count: craftedWithEntries.length > 0 ? craftedWithEntries.length : undefined }] : []),
    ];

    return (
        <div
            ref={rootRef}
            className={mode === "panel" ? "flex h-full min-h-0 flex-col max-sm:overflow-y-auto max-sm:overscroll-contain" : "flex min-h-0 flex-col"}
        >
            {/* Sticky Compact Header */}
            <header className="shrink-0 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-3 sm:px-6">
                {breadcrumbItems.length > 1 ? (
                    <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 text-xs text-[color:var(--wf-text-muted)]">
                        {breadcrumbItems.map((crumb, index) => {
                            const isLast = index === breadcrumbItems.length - 1;
                            const collapsed = breadcrumbItems.length > 3 && index > 0 && index < breadcrumbItems.length - 2;
                            if (collapsed) {
                                if (index === 1) {
                                    return (
                                        <span key="crumb-ellipsis" className="inline-flex items-center gap-1 text-[color:var(--wf-text-dim)]">
                                            <span aria-hidden="true">›</span>
                                            <span>…</span>
                                        </span>
                                    );
                                }
                                return null;
                            }
                            return (
                                <span key={`${crumb.ref.kind}:${crumb.ref.id}:${index}`} className="inline-flex items-center gap-1">
                                    {index > 0 ? <span aria-hidden="true" className="text-[color:var(--wf-text-dim)]">›</span> : null}
                                    {isLast || !props.onSelectBreadcrumb ? (
                                        <span className={isLast ? "font-semibold text-[color:var(--wf-text-strong)]" : "text-[color:var(--wf-text-muted)]"}>
                                            {crumb.label}
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => props.onSelectBreadcrumb?.(index)}
                                            className={`inline-flex min-h-11 items-center rounded-md px-2 py-1 text-left font-medium text-[color:var(--wf-accent-text)] transition hover:bg-[color:var(--wf-hover)] hover:underline sm:min-h-[28px] sm:px-1.5 sm:py-0.5 ${FOCUS_RING}`}
                                        >
                                            {crumb.label}
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </nav>
                ) : null}

                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    {/* Left: Thumbnail + Title + Pro Badges */}
                    <div className="flex min-w-0 items-start gap-3">
                        <CatalogThumb
                            catalogId={catalogId ?? entity.id}
                            entityKind={detailRef?.kind}
                            name={entity.name}
                            size="xl"
                            eager
                        />

                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <h1
                                    id="search-detail-title"
                                    className="text-lg font-semibold leading-snug text-[color:var(--wf-text-strong)] sm:text-xl"
                                >
                                    {entity.name}
                                </h1>
                                <span className="text-xs text-[color:var(--wf-text-muted)]">
                                    {isAppliedEffect ? "Timed Booster Effect" : cleanCatalogSubtitle(entity.subtitle)}
                                </span>
                            </div>

                            {/* Warframe-Pro Contextual Badges */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                {releasePresentation && !isCheckingReleaseHistory && !nonPlayableInfo ? (
                                    <span
                                        title={`Introduced: ${releasePresentation.introducedLabel} (${releasePresentation.precisionLabel})`}
                                        className={[
                                            "inline-flex items-center rounded-full border px-2 py-0.5 font-semibold",
                                            releasePresentation.precisionTone,
                                        ].join(" ")}
                                    >
                                        {releasePresentation.headerBadgeLabel}
                                    </span>
                                ) : null}

                                {masteryReq !== null ? (
                                    <span
                                        className={[
                                            "inline-flex items-center rounded-full border px-2 py-0.5 font-semibold",
                                            masteryRank != null && masteryRank >= masteryReq
                                                ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                : masteryRank != null && masteryRank < masteryReq
                                                    ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
                                        ].join(" ")}
                                    >
                                        MR {masteryReq}{masteryRank != null && masteryRank < masteryReq ? " · Locked" : ""}
                                    </span>
                                ) : null}

                                {primeStatus === "vaulted" ? (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-warning)]">
                                        Vaulted
                                    </span>
                                ) : primeStatus === "prime_resurgence" ? (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-accent-text)]">
                                        Prime Resurgence
                                    </span>
                                ) : primeStatus === "available" ? (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-success)]">
                                        Unvaulted
                                    </span>
                                ) : null}

                                {isBaroItem ? (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-info)]">
                                        Baro Ki&apos;Teer
                                    </span>
                                ) : null}

                                {rivenDispo ? (
                                    <span
                                        title={`Legacy Riven Disposition attenuation: ${rivenDispo.raw.toFixed(2)}`}
                                        className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-text-strong)]"
                                    >
                                        <span className="text-[color:var(--wf-text-dim)]">Dispo</span>
                                        <span className="tracking-tighter text-[color:var(--wf-accent-text)]">{rivenDispo.visual}</span>
                                        <span className="text-[color:var(--wf-text-muted)]">({rivenDispo.pips}/5)</span>
                                    </span>
                                ) : null}

                                {ducats !== null ? (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-warning)]">
                                        {ducats.toLocaleString()} Ducats
                                    </span>
                                ) : null}

                                {nonPlayableInfo ? (
                                    <span
                                        data-testid="non-playable-record-badge"
                                        className="inline-flex items-center rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-danger)]"
                                    >
                                        {nonPlayableInfo.label}
                                    </span>
                                ) : null}

                                {isTradable ? (
                                    <span className="inline-flex items-center rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-2 py-0.5 font-semibold text-[color:var(--wf-info)]">
                                        Tradable
                                    </span>
                                ) : null}

                                {marketPrice && marketPrice.avgPrice !== null ? (
                                    <a
                                        href={marketPrice.marketUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={formatMarketPriceTooltip(marketPrice, marketIndex?.generatedAtIso)}
                                        className={`inline-flex min-h-11 items-center gap-1 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 font-mono font-semibold text-[color:var(--wf-accent-text)] transition hover:border-[color:var(--wf-border-strong)] sm:min-h-[26px] ${FOCUS_RING}`}
                                    >
                                        <span>
                                            {isPrimeEquipmentSetLink && !isTradable ? "Set " : ""}
                                            ~{formatPlatPrice(marketPrice.avgPrice)}
                                            {marketPrice.maxRankAvgPrice && marketPrice.maxRank ? (
                                                <span className="ml-1 font-normal text-[color:var(--wf-text-muted)]">
                                                    (R{marketPrice.maxRank} ~{formatPlatPrice(marketPrice.maxRankAvgPrice)})
                                                </span>
                                            ) : null}
                                        </span>
                                        <span aria-hidden="true">↗</span>
                                    </a>
                                ) : null}

                                {platPer100Ducats !== null ? (
                                    <span
                                        title={`Platinum value per 100 Ducats (~${formatPlatPrice(marketPrice!.avgPrice!)} / ${ducats} Ducats). Higher = better to sell for Plat; lower = better to melt for Ducats.`}
                                        className="inline-flex items-center rounded-full border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-surface-soft)] px-2 py-0.5 font-mono font-semibold text-[color:var(--wf-warning)]"
                                    >
                                        {formatPlatPrice(platPer100Ducats)}/100D
                                    </span>
                                ) : null}

                                {showMarketLink && marketUrl && (!marketPrice || marketPrice.avgPrice === null) ? (
                                    <a
                                        href={marketUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className={`inline-flex min-h-11 items-center gap-1 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 font-semibold text-[color:var(--wf-accent-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[26px] ${FOCUS_RING}`}
                                    >
                                        warframe.market ↗
                                    </a>
                                ) : null}
                            </div>
                        </div>
                    </div>

                    {/* Right: Inline Action Controls */}
                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
                        {!isAppliedEffect && (!nonPlayableInfo || isOwned) ? (
                            detailRef.kind === "arcane" ? (
                                <button
                                    type="button"
                                    onClick={toggleOwnedState}
                                    className={[
                                        "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition sm:min-h-[34px]",
                                        FOCUS_RING,
                                        isOwned
                                            ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                    ].join(" ")}
                                >
                                    {isOwned ? `Owned (R${highestOwnedArcaneRank ?? 0})` : "Mark Owned"}
                                </button>
                            ) : countKey ? (
                                <div className="inline-flex items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = Math.max(0, ownedCount - 1);
                                            if (detailRef.kind === "mod") setModCount(detailRef.id, next, ownedRank ?? maxRank);
                                            else setCount(countKey, next);
                                        }}
                                        disabled={ownedCount <= 0}
                                        aria-label="Decrease owned count"
                                        className={`flex h-11 w-11 items-center justify-center text-sm font-semibold text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:cursor-not-allowed disabled:opacity-35 sm:h-[34px] sm:w-8 ${FOCUS_RING}`}
                                    >
                                        −
                                    </button>
                                    <span className="border-x border-[color:var(--wf-border-subtle)] px-2.5 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                        Owned {ownedCount.toLocaleString()}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const wasUnowned = ownedCount <= 0;
                                            if (detailRef.kind === "mod") setModCount(detailRef.id, ownedCount + 1, wasUnowned ? maxRank : ownedRank ?? maxRank);
                                            else setCount(countKey, ownedCount + 1);
                                        }}
                                        aria-label="Increase owned count"
                                        className={`flex h-11 w-11 items-center justify-center text-sm font-semibold text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] sm:h-[34px] sm:w-8 ${FOCUS_RING}`}
                                    >
                                        +
                                    </button>
                                </div>
                            ) : null
                        ) : null}

                        {isMasterable && catalogId ? (
                            <button
                                type="button"
                                onClick={toggleMasteredState}
                                aria-pressed={isMastered}
                                className={[
                                    "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition sm:min-h-[34px]",
                                    FOCUS_RING,
                                    isMastered
                                        ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                            >
                                {isMastered ? "✓ Mastered" : "Mark Mastered"}
                            </button>
                        ) : null}

                        {catalogId && !isAppliedEffect && (!nonPlayableInfo || existingGoal) ? (
                            <button
                                type="button"
                                onClick={toggleGoalPin}
                                aria-pressed={Boolean(existingGoal)}
                                className={[
                                    "inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition sm:min-h-[34px]",
                                    FOCUS_RING,
                                    existingGoal
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                            >
                                {existingGoal ? "✓ Goal Pinned" : "+ Pin Goal"}
                            </button>
                        ) : null}

                        {(weapon || isWarframeItem) ? (
                            <button
                                type="button"
                                onClick={() => clearDetailAndGo("build_planner")}
                                className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px] ${FOCUS_RING}`}
                            >
                                Build Planner
                            </button>
                        ) : null}

                        {wikiUrl ? (
                            <a
                                href={wikiUrl}
                                target="_blank"
                                rel="noreferrer"
                                className={`inline-flex min-h-11 items-center gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px] ${FOCUS_RING}`}
                            >
                                <span>Wiki</span>
                                <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                    <polyline points="15 3 21 3 21 9" />
                                    <line x1="10" y1="14" x2="21" y2="3" />
                                </svg>
                            </a>
                        ) : null}

                        <button
                            type="button"
                            onClick={copyDetailLink}
                            className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px] ${FOCUS_RING}`}
                        >
                            {copiedLink ? "Copied!" : "Copy Link"}
                        </button>
                    </div>
                </div>

                {nonPlayableInfo ? (
                    <div
                        role="status"
                        data-testid="non-playable-record-banner"
                        className="mt-3 rounded-xl border border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] px-3.5 py-3 text-xs text-[color:var(--wf-text)] space-y-1.5"
                    >
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                            <span className="min-w-0 font-semibold text-[color:var(--wf-danger)]">
                                {nonPlayableInfo.label} — Excluded from playable collections
                            </span>
                            <code className="max-w-full break-all rounded bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[11px] text-[color:var(--wf-text-muted)]">
                                {catalogId ?? detailRef.id}
                            </code>
                        </div>
                        <p className="leading-relaxed text-[color:var(--wf-text)]">
                            {nonPlayableInfo.reason}
                        </p>
                        {nonPlayableInfo.distinctFrom ? (
                            <p className="text-[11px] text-[color:var(--wf-text-muted)]">
                                <span className="font-semibold text-[color:var(--wf-text-strong)]">Distinct from: </span>
                                {nonPlayableInfo.distinctFrom}
                            </p>
                        ) : null}
                        <div className="pt-0.5 text-[11px]">
                            <a
                                href={nonPlayableInfo.evidenceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-[color:var(--wf-accent-text)] underline hover:text-[color:var(--wf-text-strong)]"
                            >
                                {nonPlayableInfo.evidenceLabel} ↗
                            </a>
                        </div>
                    </div>
                ) : null}

                {/* Variant Switcher Pills */}
                {variantSiblings.length > 1 ? (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                            Variants
                        </span>
                        {visibleVariantSiblings.map((variant) => (
                            <button
                                key={variant.catalogId}
                                type="button"
                                disabled={variant.isCurrent}
                                onClick={() => openCatalogDetail(variant.catalogId)}
                                className={[
                                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border pl-1 pr-2.5 text-xs font-medium transition sm:min-h-[28px]",
                                    FOCUS_RING,
                                    variant.isCurrent
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                            >
                                <CatalogThumb catalogId={variant.catalogId} name={variant.name} size="xs" />
                                <span>{variant.name}</span>
                            </button>
                        ))}
                        {variantSiblings.length > INITIAL_VARIANT_CAP ? (
                            <button
                                type="button"
                                aria-expanded={showAllVariants}
                                onClick={() => setShowAllVariants((prev) => !prev)}
                                className={`inline-flex min-h-11 items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[28px] ${FOCUS_RING}`}
                            >
                                {showAllVariants ? "Show fewer" : `Show all ${variantSiblings.length}`}
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </header>

            {/* Sticky Horizontal Tab Bar */}
            <div
                role="tablist"
                aria-label="Codex dossier sections"
                className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 sm:px-6"
            >
                {tabs.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={selected}
                            onClick={() => setActiveTab(tab.id)}
                            className={[
                                "inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)] sm:text-sm",
                                selected
                                    ? "border-[color:var(--wf-accent-primary)] text-[color:var(--wf-accent-text)]"
                                    : "border-transparent text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                            ].join(" ")}
                        >
                            <span>{tab.label}</span>
                            {tab.count !== undefined ? (
                                <span
                                    className={[
                                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                                        selected
                                            ? "bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                            : "bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-dim)]",
                                    ].join(" ")}
                                >
                                    {tab.count}
                                </span>
                            ) : null}
                        </button>
                    );
                })}
            </div>

            {/* Scrollable Tab Body */}
            <div
                ref={tabBodyRef}
                className={mode === "panel" ? "min-h-0 flex-1 px-4 py-4 sm:overflow-y-auto sm:overscroll-contain sm:px-6 sm:py-5" : "min-h-0 space-y-5 py-4"}
            >
                {/* TAB 1: OVERVIEW & STATS */}
                <div role="tabpanel" className={activeTab === "overview" ? "block" : "hidden"}>
                    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
                        {/* Left Column: Artwork + Metadata + Quick Links */}
                        <div className="min-w-0 space-y-4">
                            <CatalogHeroArt
                                catalogId={catalogId ?? entity.id}
                                entityKind={detailRef?.kind}
                                name={entity.name}
                                className="rounded-[24px]"
                            />

                            <WorkspaceSection title="Catalog Metadata" subtitle="Core catalog attributes.">
                                <div className="grid grid-cols-2 gap-2.5">
                                    {overviewStats.map((item) => (
                                        <div key={item.label} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5">
                                            <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{item.label}</div>
                                            <div className="mt-1 text-sm font-medium leading-tight text-[color:var(--wf-text-strong)]">{item.value}</div>
                                        </div>
                                    ))}
                                </div>
                            </WorkspaceSection>

                            {!isAppliedEffect ? (
                                <WorkspaceSection title="Workspaces" subtitle="Jump straight to a tool.">
                                    <div className="grid gap-2">
                                        <WorkspaceAction onClick={() => clearDetailAndGo("inventory")} className="justify-start">
                                            Open Inventory Workspace
                                        </WorkspaceAction>
                                        <WorkspaceAction
                                            onClick={() => clearDetailAndGo(weapon ? "build_planner" : detailRef.kind === "arcane" ? "arcanes" : "mods")}
                                            className="justify-start"
                                        >
                                            {weapon ? "Open Build Planner" : detailRef.kind === "arcane" ? "Open Arcanes Workspace" : "Open Mods Workspace"}
                                        </WorkspaceAction>
                                    </div>
                                </WorkspaceSection>
                            ) : null}
                        </div>

                        {/* Right Column: Quick Tab Jumps, Description, Effects by Rank, Collection & Weapon Stats */}
                        <div className="min-w-0 space-y-4">
                            {(hasHowToGet || hasCraftingTree) ? (
                                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3">
                                    {hasHowToGet ? (
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab("how_to_get")}
                                            className={`inline-flex min-h-11 items-center gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:brightness-105 sm:min-h-[38px] ${FOCUS_RING}`}
                                        >
                                            <span>How to Get{howToGetCount > 0 ? ` (${howToGetCount})` : ""} →</span>
                                        </button>
                                    ) : null}
                                    {hasCraftingTree ? (
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab("crafting_tree")}
                                            className={[
                                                "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition sm:min-h-[38px]",
                                                FOCUS_RING,
                                                foundryReadiness.state === "ready"
                                                    ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                    : foundryReadiness.state === "craft-components-first" || foundryReadiness.state === "materials-accounted-for"
                                                        ? "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                                                        : foundryReadiness.state === "missing-credits"
                                                            ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-strong)]",
                                            ].join(" ")}
                                        >
                                            <span>
                                                {foundryReadiness.state === "ready"
                                                    ? "Crafting Tree · Ready in Foundry →"
                                                    : foundryReadiness.state === "craft-components-first"
                                                        ? "Crafting Tree · Craft components first →"
                                                        : foundryReadiness.state === "materials-accounted-for"
                                                            ? "Crafting Tree · Materials accounted for →"
                                                            : foundryReadiness.state === "missing-credits"
                                                                ? `Crafting Tree · Need ${foundryReadiness.missingCredits.toLocaleString()} Credits →`
                                                                : foundryReadiness.state === "not-ready"
                                                                    ? "Crafting Tree · Check Foundry requirements →"
                                                                    : `Crafting Tree · ${stillNeededList.length} item${stillNeededList.length === 1 ? "" : "s"} needed →`}
                                            </span>
                                        </button>
                                    ) : null}
                                </div>
                            ) : null}

                            {releasePresentation ? (
                                <WorkspaceSection
                                    title="Release & Update History"
                                    subtitle="Verified introduction patch, update cycle, and primary source evidence."
                                    actions={
                                        <span
                                            className={[
                                                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                                                isCheckingReleaseHistory
                                                    ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                                    : releasePresentation.precisionTone,
                                            ].join(" ")}
                                        >
                                            {isCheckingReleaseHistory ? "Checking history…" : releasePresentation.precisionLabel}
                                        </span>
                                    }
                                >
                                    <div className="space-y-3">
                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                                                <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Introduced</div>
                                                <div className="mt-1 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                                    {isCheckingReleaseHistory ? "Checking…" : releasePresentation.introducedLabel}
                                                </div>
                                            </div>
                                            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5">
                                                <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Release Date</div>
                                                <div className="mt-1 font-mono text-sm font-medium text-[color:var(--wf-text-strong)]">
                                                    {isCheckingReleaseHistory ? "Checking…" : releasePresentation.releaseDateDisplay}
                                                </div>
                                            </div>
                                            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 sm:col-span-2">
                                                <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Update Cycle</div>
                                                <div className="mt-1 text-sm font-medium text-[color:var(--wf-text-strong)]">
                                                    {isCheckingReleaseHistory ? "Checking…" : releasePresentation.updateCycleDisplay}
                                                </div>
                                            </div>
                                        </div>

                                        {(releasePresentation.evidenceLinks.length > 0 || releasePresentation.sourceSection) ? (
                                            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-3">
                                                <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Primary Evidence</div>
                                                {releasePresentation.evidenceLinks.length > 0 ? (
                                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                                        {releasePresentation.evidenceLinks.map((link) => (
                                                            <a
                                                                key={link.url}
                                                                href={link.url}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className={`inline-flex min-h-11 items-center gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px] ${FOCUS_RING}`}
                                                            >
                                                                {link.label}
                                                            </a>
                                                        ))}
                                                    </div>
                                                ) : null}
                                                {releasePresentation.sourceSection ? (
                                                    <p className="mt-2 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                                        {releasePresentation.sourceSection}
                                                    </p>
                                                ) : null}
                                            </div>
                                        ) : null}

                                        {releasePresentation.platformNote ? (
                                            <div className="rounded-xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-3.5 py-2.5 text-xs leading-5 text-[color:var(--wf-text)]">
                                                {releasePresentation.platformNote}
                                            </div>
                                        ) : null}

                                        {releasePresentation.conflictNote ? (
                                            <div className="rounded-xl border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-3.5 py-2.5 text-xs leading-5 text-[color:var(--wf-text)]">
                                                {releasePresentation.conflictNote}
                                            </div>
                                        ) : null}

                                        {!isCheckingReleaseHistory && (releasePresentation.primaryBrowse || releasePresentation.secondaryBrowse) ? (
                                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                                {releasePresentation.primaryBrowse ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => browseInCodex(releasePresentation.primaryBrowse!.hash)}
                                                        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:brightness-105 sm:min-h-9 ${FOCUS_RING}`}
                                                    >
                                                        <span>{releasePresentation.primaryBrowse.label}</span>
                                                        <span aria-hidden="true">→</span>
                                                    </button>
                                                ) : null}
                                                {releasePresentation.secondaryBrowse ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => browseInCodex(releasePresentation.secondaryBrowse!.hash)}
                                                        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-9 ${FOCUS_RING}`}
                                                    >
                                                        <span>{releasePresentation.secondaryBrowse.label}</span>
                                                    </button>
                                                ) : null}
                                            </div>
                                        ) : null}
                                    </div>
                                </WorkspaceSection>
                            ) : null}

                            {descriptionNode ? (
                                <WorkspaceSection title="Codex Description">
                                    <div className="text-sm leading-7 text-[color:var(--wf-text)]">{descriptionNode}</div>
                                </WorkspaceSection>
                            ) : null}

                            {activeRequirement ? (
                                <WorkspaceSection title="Active Goal Demand" subtitle="Tracked in your active goals.">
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

                            {rankEffects.length > 0 ? (
                                <WorkspaceSection
                                    title={rankEffects.length > 1 ? `Effects by Rank (R0–R${rankEffects[rankEffects.length - 1]!.rank})` : "Effects"}
                                    subtitle={rankEffects.length > 1 ? "Complete rank progression from unranked to max rank." : undefined}
                                >
                                    <div className="overflow-x-auto rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                                        <table className="w-full border-collapse text-left text-sm">
                                            <thead className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                                <tr>
                                                    <th className="w-20 px-3 py-2 font-semibold">Rank</th>
                                                    {rankEffects.some((r) => r.drain !== null) ? (
                                                        <th className="w-16 px-2.5 py-2 text-right font-semibold">Drain</th>
                                                    ) : null}
                                                    <th className="px-3 py-2 font-semibold">Effect</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[color:var(--wf-border-subtle)]">
                                                {rankEffects.map((row) => {
                                                    const isMax = row.rank === rankEffects[rankEffects.length - 1]!.rank;
                                                    const isOwnedRank =
                                                        (detailRef.kind === "mod" && ownedCount > 0 && ownedRank === row.rank) ||
                                                        (detailRef.kind === "arcane" && highestOwnedArcaneRank === row.rank);
                                                    return (
                                                        <tr
                                                            key={row.rank}
                                                            className={
                                                                isOwnedRank
                                                                    ? "bg-[color:var(--wf-success-soft)]/70"
                                                                    : isMax
                                                                        ? "bg-[color:var(--wf-accent-soft)]/50"
                                                                        : "hover:bg-[color:var(--wf-hover)]"
                                                            }
                                                        >
                                                            <td className="px-3 py-2 align-top font-mono text-xs font-semibold text-[color:var(--wf-text-strong)] whitespace-nowrap">
                                                                <span>R{row.rank}</span>
                                                                {isMax && rankEffects.length > 1 ? (
                                                                    <span className="ml-1.5 rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 text-[11px] font-bold uppercase text-[color:var(--wf-accent-text)]">
                                                                        Max
                                                                    </span>
                                                                ) : null}
                                                                {isOwnedRank ? (
                                                                    <span className="ml-1 rounded border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-1.5 py-0.5 text-[11px] font-bold uppercase text-[color:var(--wf-success)]">
                                                                        Yours
                                                                    </span>
                                                                ) : null}
                                                            </td>
                                                            {rankEffects.some((r) => r.drain !== null) ? (
                                                                <td className="px-2.5 py-2 align-top text-right font-mono text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                                                    {row.drain !== null ? (row.drain < 0 ? `+${Math.abs(row.drain)}` : row.drain) : "—"}
                                                                </td>
                                                            ) : null}
                                                            <td className="px-3 py-2 align-top text-xs leading-5 text-[color:var(--wf-text)] sm:text-sm">
                                                                {row.lines.map((line, idx) => (
                                                                    <div key={`${row.rank}-${idx}`}>{renderCodexText(line)}</div>
                                                                ))}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </WorkspaceSection>
                            ) : null}

                            {isAppliedEffect ? (
                                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm text-[color:var(--wf-text-muted)]">
                                    This reward applies a timed booster effect. Its duration is shown with each acquisition method.
                                </div>
                            ) : (
                                <WorkspaceSection
                                    title="Collection"
                                    subtitle={detailRef.kind === "arcane"
                                        ? "Track owned arcane ranks."
                                        : detailRef.kind === "mod"
                                            ? "Record copies owned at each mod rank."
                                            : "Update owned count and mastery."}
                                >
                                    {detailRef.kind === "arcane" ? (
                                        <div className="space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-3">
                                                <div>
                                                    <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Ownership</div>
                                                    <div className="mt-1 text-base font-medium text-[color:var(--wf-text-strong)]">{isOwned ? "Owned" : "Not owned"}</div>
                                                    <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                                        {highestOwnedArcaneRank === null ? "No owned rank tracked yet." : exactArcaneSummary || `Highest owned rank: R${highestOwnedArcaneRank}`}
                                                    </div>
                                                </div>
                                                {isOwned ? (
                                                    <WorkspaceAction className={`min-h-11 sm:min-h-0 ${FOCUS_RING}`} onClick={() => clearDetailAndGo("arcanes")}>Manage</WorkspaceAction>
                                                ) : (
                                                    <WorkspaceAction className={`min-h-11 sm:min-h-0 ${FOCUS_RING}`} onClick={toggleOwnedState}>Mark R0</WorkspaceAction>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {Array.from({ length: maxRank + 1 }, (_, rank) => {
                                                    const countAtRank = Math.max(0, Math.floor(Number(displayArcaneRankCounts[String(rank)] ?? 0) || 0));
                                                    const isSelected = countAtRank > 0 || (highestOwnedArcaneRank === rank && Object.keys(displayArcaneRankCounts).length === 0);
                                                    return (
                                                        <button
                                                            key={rank}
                                                            type="button"
                                                            className={[
                                                                "min-h-11 min-w-[54px] rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors sm:min-h-[34px]",
                                                                FOCUS_RING,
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
                                                            R{rank}{countAtRank > 1 ? ` ×${countAtRank}` : ""}
                                                        </button>
                                                    );
                                                })}
                                                <button
                                                    type="button"
                                                    className={`min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-transparent px-3 py-1.5 text-[11px] font-semibold text-[color:var(--wf-text-dim)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] sm:min-h-[34px] ${FOCUS_RING}`}
                                                    onClick={() => setArcaneRankInventory(detailRef.id, {}, 0)}
                                                >
                                                    Clear
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="grid gap-3 sm:grid-cols-2">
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
                                                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3.5">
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
                                                    <div className="mt-2 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                                                        Build Planner uses recorded ranks; assign unranked copies before building.
                                                    </div>
                                                </div>
                                            ) : null}
                                        </div>
                                    )}
                                </WorkspaceSection>
                            )}

                            {weapon ? (
                                <>
                                    <WorkspaceSection title="Weapon Stats" subtitle="Full base weapon profile from the normalized weapon catalog.">
                                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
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
                                        <div className="grid gap-2.5 sm:grid-cols-2">
                                            {weaponDamageRows.map((row) => (
                                                <div key={row.label} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3">
                                                    <div className="flex items-center justify-between gap-3">
                                                        <div>
                                                            <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{row.label}</div>
                                                            <div className="mt-1 text-base font-medium text-[color:var(--wf-text-strong)]">{formatDecimal(row.value, 2)}</div>
                                                        </div>
                                                        <div className="min-w-[100px] text-right">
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
                                            <div className="grid gap-3 xl:grid-cols-2">
                                                {weapon.attacks.map((attack) => {
                                                    const attackDamageRows = getWeaponDamageRows(attack.damage);
                                                    return (
                                                        <div key={attack.name} className="rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4">
                                                            <div className="flex items-start justify-between gap-3">
                                                                <div>
                                                                    <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Attack</div>
                                                                    <div className="mt-1 text-base font-semibold text-[color:var(--wf-text-strong)]">{attack.name}</div>
                                                                </div>
                                                                <div className="rounded-full border border-[color:var(--wf-border-subtle)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                                                    {formatDecimal(attack.damageTotal, 2)} dmg
                                                                </div>
                                                            </div>
                                                            <div className="mt-3 grid grid-cols-2 gap-2">
                                                                {getAttackStatRows(attack).map((item) => (
                                                                    <div key={`${attack.name}-${item.label}`} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2">
                                                                        <div className="text-[11px] uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">{item.label}</div>
                                                                        <div className="mt-0.5 text-sm font-medium text-[color:var(--wf-text-strong)]">{item.value}</div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            {attackDamageRows.length > 0 ? (
                                                                <div className="mt-3 space-y-1.5">
                                                                    {attackDamageRows.map((row) => (
                                                                        <div key={`${attack.name}-${row.label}`} className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-xs">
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
                    </div>
                </div>

                {/* TAB 2: HOW TO GET (kept mounted so preloading & Foundry blueprint acquisition remain immediately available) */}
                {hasHowToGet ? (
                    <div role="tabpanel" className={activeTab === "how_to_get" ? "space-y-4" : "hidden"}>
                        {catalogId ? (
                            <WorkspaceSection
                                title="Acquisition & Farming Routes"
                                subtitle={isAppliedEffect
                                    ? "Inspect the sources and durations of this booster effect."
                                    : adversaryWrapper
                                        ? `Internal Foundry wrapper for built weapon ${adversaryWrapper.weaponName}.`
                                        : "Inspect drop tables, vendor offers, Foundry blueprints, and source evidence."}
                            >
                                {adversaryWrapper ? (
                                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-xs text-[color:var(--wf-text-muted)]">
                                        <span>{adversaryWrapper.rationale}</span>
                                        <button
                                            type="button"
                                            onClick={() => openCatalogDetail(adversaryWrapper.parentWeaponId)}
                                            className={`inline-flex min-h-11 shrink-0 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px] ${FOCUS_RING}`}
                                        >
                                            View {adversaryWrapper.weaponName} →
                                        </button>
                                    </div>
                                ) : null}
                                <ItemAcquisitionMethods
                                    key={catalogId}
                                    catalogId={catalogId}
                                    defaultExpanded
                                    showFilters
                                    onLoadedSummary={(summary) =>
                                        setAcquisitionSummary({
                                            catalogId,
                                            ...summary,
                                        })
                                    }
                                />
                            </WorkspaceSection>
                        ) : sourceEntries.length > 0 ? (
                            <WorkspaceSection
                                title="Drop locations"
                                subtitle="Where to find this item."
                                actions={
                                    sourceEntries.length > INITIAL_DROP_CAP ? (
                                        <button
                                            type="button"
                                            aria-expanded={showAllDrops}
                                            onClick={() => setShowAllDrops((prev) => !prev)}
                                            className={`inline-flex min-h-11 items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px] ${FOCUS_RING}`}
                                        >
                                            {showAllDrops ? `Show top ${INITIAL_DROP_CAP}` : `Show all ${sourceEntries.length}`}
                                        </button>
                                    ) : undefined
                                }
                            >
                                <GroupedSourceList entries={showAllDrops ? sourceEntries : sourceEntries.slice(0, INITIAL_DROP_CAP)} />
                            </WorkspaceSection>
                        ) : null}
                    </div>
                ) : null}

                {/* TAB 3: CRAFTING TREE */}
                {hasCraftingTree && activeTab === "crafting_tree" ? (
                    <div role="tabpanel" className="space-y-4">
                        {/* Top Summary Banner: Build Specs + Rolled-Up Still Needed Shopping List */}
                        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] pb-3">
                                <div>
                                    <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                        Foundry Summary
                                    </div>
                                    <h2 className="mt-0.5 text-base font-semibold text-[color:var(--wf-text-strong)]">
                                        {foundryReadiness.state === "ready"
                                            ? "Ready to Craft in Foundry"
                                            : foundryReadiness.state === "craft-components-first"
                                                ? "Materials Accounted For — Craft Remaining Components First"
                                                : foundryReadiness.state === "materials-accounted-for"
                                                    ? "Materials Accounted For"
                                                    : foundryReadiness.state === "missing-credits"
                                                        ? "Not Enough Credits"
                                                        : foundryReadiness.state === "not-ready"
                                                            ? "Not Ready in Foundry"
                                                            : `Still Needed (${stillNeededList.length} item${stillNeededList.length === 1 ? "" : "s"})`}
                                    </h2>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                                    {primaryRecipe?.outputQuantity != null && primaryRecipe.outputQuantity > 1 ? (
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 font-medium text-[color:var(--wf-text-strong)]">
                                            Batch Yield: {primaryRecipe.outputQuantity.toLocaleString()}×
                                        </span>
                                    ) : null}
                                    {buildDurationLabel ? (
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 font-medium text-[color:var(--wf-text-strong)]">
                                            Build Time: {buildDurationLabel}
                                        </span>
                                    ) : null}
                                    {buildCredits != null ? (
                                        <span
                                            className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 font-medium text-[color:var(--wf-text-strong)]"
                                            title={primaryRecipe?.blueprints.some((bp) => bp.itemId === "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint")
                                                ? "Unconfirmed Credits: Public Export Plus lists 0 Credits while the Warframe Wiki lists 5,000 Credits (omitted from DE's official recipe manifest)."
                                                : undefined}
                                        >
                                            Build Cost: {buildCredits === 0 ? "0 Credits" : `${buildCredits.toLocaleString()} Credits`}
                                        </span>
                                    ) : null}
                                    {primaryRecipe?.blueprints.some((bp) => bp.itemId === "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint") ? (
                                        <span className="rounded-full border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--wf-warning)]">
                                            Credits unconfirmed (Plus: 0 · Wiki: 5,000)
                                        </span>
                                    ) : null}
                                </div>
                            </div>
                            {availableOutputRecipes.length > 1 && catalogId ? (
                                <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Select Foundry recipe batch">
                                    <span className="text-[11px] font-medium text-[color:var(--wf-text-dim)]">Recipe:</span>
                                    {availableOutputRecipes.map((rec, idx) => {
                                        const isSelected = primaryRecipe?.id === rec.id;
                                        const bpName = rec.blueprints[0]
                                            ? (FULL_CATALOG.recordsById[rec.blueprints[0].itemId as CatalogId]?.displayName ?? `Recipe ${idx + 1}`)
                                            : `Recipe ${idx + 1}`;
                                        const qtyPrefix = rec.outputQuantity != null ? `${rec.outputQuantity.toLocaleString()}×` : `#${idx + 1}`;
                                        const distinctQty = new Set(availableOutputRecipes.map((r) => r.outputQuantity)).size > 1;
                                        const label = distinctQty ? `${qtyPrefix} Batch` : `${qtyPrefix} · ${bpName.replace(/\s+Blueprint$/i, "")}`;
                                        return (
                                            <button
                                                key={rec.id}
                                                type="button"
                                                aria-pressed={isSelected}
                                                onClick={() => setSelectedRecipeSelection({ catalogId, recipeId: rec.id })}
                                                className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                                                    isSelected
                                                        ? "border-[color:var(--wf-accent)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                                } ${FOCUS_RING}`}
                                            >
                                                {label}
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : null}

                            {foundryReadiness.state === "ready" ? (
                                <div className="mt-3 rounded-xl border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-4 py-3 text-sm font-medium text-[color:var(--wf-success)]">
                                    Ready to Craft in Foundry — all required components and resources are accounted for.
                                </div>
                            ) : foundryReadiness.state === "craft-components-first" ? (
                                <div className="mt-3 rounded-xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-4 py-3 text-sm font-medium text-[color:var(--wf-info)]">
                                    Materials accounted for — craft remaining components first:{" "}
                                    {foundryReadiness.componentsToCraft
                                        .map((c) => `${c.name}${c.missingCount > 1 ? ` ×${c.missingCount}` : ""}`)
                                        .join(", ")}.
                                </div>
                            ) : foundryReadiness.state === "missing-credits" ? (
                                <div className="mt-3 rounded-xl border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-4 py-3 text-sm font-medium text-[color:var(--wf-warning)]">
                                    Materials accounted for, but you still need {foundryReadiness.missingCredits.toLocaleString()} more Credits to build
                                    {foundryReadiness.componentsToCraft.length > 0
                                        ? ` (craft ${foundryReadiness.componentsToCraft.map((c) => `${c.name}${c.missingCount > 1 ? ` ×${c.missingCount}` : ""}`).join(", ")} first)`
                                        : ""}
                                    .
                                </div>
                            ) : foundryReadiness.state === "materials-accounted-for" ? (
                                <div className="mt-3 rounded-xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-4 py-3 text-sm font-medium text-[color:var(--wf-info)]">
                                    Materials accounted for — check blueprint ownership and Foundry Credits before crafting.
                                </div>
                            ) : foundryReadiness.state === "not-ready" ? (
                                <div className="mt-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm font-medium text-[color:var(--wf-text-muted)]">
                                    Materials accounted for — check the Component Tree below for remaining Foundry requirements.
                                </div>
                            ) : (
                                <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                    {stillNeededList.map((need) => {
                                        const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(need.catalogId as never));
                                        return (
                                            <div
                                                key={need.catalogId}
                                                className="flex min-w-0 max-w-full items-center justify-between gap-2 overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5"
                                            >
                                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                                    <DossierCatalogThumb
                                                        catalogId={need.catalogId}
                                                        name={need.name}
                                                        size="sm"
                                                        className="shrink-0"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        {canOpenDetail ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => openCatalogDetail(need.catalogId)}
                                                                className={`inline-flex min-h-11 max-w-full items-center truncate rounded-md text-left text-xs font-semibold text-[color:var(--wf-accent-text)] hover:underline sm:min-h-0 ${FOCUS_RING}`}
                                                            >
                                                                <span className="truncate">{need.name}</span>
                                                            </button>
                                                        ) : (
                                                            <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{need.name}</div>
                                                        )}
                                                        <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                            Owned {need.owned.toLocaleString()} / {need.required.toLocaleString()} ·{" "}
                                                            <span className="font-semibold text-[color:var(--wf-warning)]">
                                                                Need {need.missing.toLocaleString()}
                                                            </span>
                                                        </div>
                                                        {need.sourceHint ? (
                                                            <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                                                {need.sourceHint}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                </div>
                                                <div className="flex shrink-0 items-center overflow-hidden rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                                                    <button
                                                        type="button"
                                                        onClick={() => setCount(need.catalogId, Math.max(0, need.owned - 1))}
                                                        disabled={need.owned <= 0}
                                                        aria-label={`Decrease owned ${need.name}`}
                                                        className={`flex h-11 w-11 items-center justify-center text-sm text-[color:var(--wf-text-dim)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-35 sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                                    >
                                                        −
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setCount(need.catalogId, need.owned + 1)}
                                                        aria-label={`Increase owned ${need.name}`}
                                                        className={`flex h-11 w-11 items-center justify-center border-l border-[color:var(--wf-border-subtle)] text-sm text-[color:var(--wf-text-dim)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                                    >
                                                        +
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <WorkspaceSection
                            title="Component Tree"
                            subtitle="Full build hierarchy. Click any part to drill down."
                            actions={
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setTreeExpandCommand((prev) => ({ mode: "all", version: prev.version + 1 }))}
                                        className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px] ${FOCUS_RING}`}
                                    >
                                        Expand All
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTreeExpandCommand((prev) => ({ mode: "none", version: prev.version + 1 }))}
                                        className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px] ${FOCUS_RING}`}
                                    >
                                        Collapse All
                                    </button>
                                </div>
                            }
                        >
                            <CraftingTreeList
                                nodes={craftingTree}
                                expandCommand={treeExpandCommand}
                                onOpenDetail={openCatalogDetail}
                            />
                        </WorkspaceSection>
                    </div>
                ) : null}

                {/* TAB 4: USED IN */}
                {hasUsedIn && activeTab === "used_in" ? (
                    <div role="tabpanel" className="space-y-4">
                        <WorkspaceSection
                            title="Used In Recipes"
                            subtitle="Items and blueprints that consume this entry in the Foundry."
                            actions={
                                craftedWithEntries.length > 24 ? (
                                    <button
                                        type="button"
                                        aria-expanded={showAllCraftedWith}
                                        onClick={() => setExpandedCraftedWithCatalogId((current: CatalogId | null) => (current === catalogId ? null : catalogId ?? null))}
                                        className={`inline-flex min-h-11 items-center rounded-full border border-[color:var(--wf-border-subtle)] px-3 text-xs font-semibold text-[color:var(--wf-text-dim)] transition hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] sm:min-h-[32px] ${FOCUS_RING}`}
                                    >
                                        {showAllCraftedWith ? "Show top 24" : `Show all ${craftedWithEntries.length}`}
                                    </button>
                                ) : undefined
                            }
                        >
                            {craftedWithLoading ? (
                                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-4 text-sm text-[color:var(--wf-text-muted)]">
                                    Scanning Foundry recipes...
                                </div>
                            ) : (
                                <div className="grid gap-2.5 sm:grid-cols-2">
                                    {(showAllCraftedWith ? craftedWithEntries : craftedWithEntries.slice(0, 24)).map((crafted) => {
                                        const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(crafted.catalogId as never));
                                        const goalNeed = activeRequirementById.get(crafted.catalogId);
                                        const goalBenefit = goalNeed
                                            ? `Active goal: ${goalNeed.goalNames.join(", ") || "active goal"} (${goalNeed.need.totalDemand} req, ${goalNeed.need.remainingToPlan} left)`
                                            : null;
                                        const body = (
                                            <>
                                                <div className="flex min-w-0 flex-1 items-start gap-3">
                                                    <DossierCatalogThumb
                                                        catalogId={crafted.catalogId}
                                                        name={crafted.name}
                                                        size="sm"
                                                        className="mt-0.5 shrink-0"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{crafted.name}</div>
                                                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                                            Needed {crafted.count === crafted.maxCount ? crafted.count : `${crafted.count}–${crafted.maxCount}`} per craft · {crafted.usage.join(", ")}
                                                        </div>
                                                        {goalBenefit ? <div className="mt-1 text-xs text-[color:var(--wf-info)]">{goalBenefit}</div> : null}
                                                    </div>
                                                </div>
                                                <div className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)]">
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
                                                    className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-left transition hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                                                >
                                                    {body}
                                                </button>
                                            );
                                        }

                                        return (
                                            <div
                                                key={`${crafted.catalogId}-${crafted.count}`}
                                                className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3"
                                            >
                                                {body}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </WorkspaceSection>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
