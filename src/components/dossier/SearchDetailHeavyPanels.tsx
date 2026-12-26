import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { buildRouteHash } from "../../app/routeHash";
import { getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { getSyndicateVendorPrice, parseSyndicateVendorLabel } from "../../catalog/sources/syndicateVendorPricing";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getLoadedInventoryMeta } from "../../domain/catalog/inventoryMetaLoader";
import { loadEntityDetail, type EntityDetail } from "../../domain/catalog/entityDetailsLoader";
import type { NonPlayableCatalogRecordInfo } from "../../domain/catalog/unreleasedCatalogRecords";
import { getWeaponCatalog, type WeaponAttack, type WeaponDamage, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import {
    getCodexReleaseRegistry,
    getLoadedCodexDataset,
    loadCodexDataset,
    loadCodexProvenance,
} from "../../domain/codex/codexDataLoader";
import type { CodexIndexEntry, CodexProvenanceEntry } from "../../domain/codex/codexTypes";
import type { CodexReleasePrecision, CodexReleaseRecord, CodexReleaseRegistry } from "../../domain/codex/releaseVersion";
import { getActiveGoalDemandState } from "../../domain/dossier/dossierCrossRefs";
import { getRecordedOwnedStock } from "../../domain/catalog/catalogIdentity";
import { getHighestOwnedArcaneRankWithFallback } from "../../domain/logic/arcaneInventory";
import { getModRankInventorySnapshot } from "../../domain/logic/modInventory";
import { formatFoundryDuration, hasUnconfirmedFoundryCredits, orderFoundryRecipeBatches } from "../../domain/items/foundryRecipePolicy";
import { getExactProductionRecipeForBlueprint } from "../../domain/items/productionFarmingRecipes";
import { buildCatalogSharedRequirementPlan, getWfcdRequirementRecipes } from "../../domain/logic/sharedRequirementCatalog";
import {
    buildFoundryCraftingPlan, collectFoundryStillNeeded, collectReusableBlueprintIds, summarizeFoundryReadiness,
    type FoundryCraftingNode as CraftingNode,
} from "../../domain/logic/foundryCraftingSummary";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import { CURRENT_RIVEN_STAT_MULTIPLIER } from "../../domain/rivens";
import {
    ensureGlobalSearchMeta,
    getSearchDetailRefForCatalogId,
    getSearchEntity,
    getSearchEntityData,
    getSearchEntityWikiUrl,
    type SearchDetailRef,
    type SearchEntityRecord,
} from "../../domain/search/globalSearch";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useWorldStateData } from "../../lib/useWorldStateData";
import { computePlatPer100Ducats, formatMarketPriceTooltip, formatPlatPrice, lookupMarketPrice, useMarketPrices } from "../../lib/warframeMarket";
import { useTrackerStore } from "../../store/store";
import { formatSourceDisplayLabel } from "../../utils/sourceLabels";
import { ItemAcquisitionMethods } from "../acquisition/ItemAcquisitionMethods";
import { CatalogHeroArt, CatalogThumb, type CatalogThumbSize } from "../media/CatalogThumb";
import ModRankInventoryEditor from "../ModRankInventoryEditor";
import { GroupedSourceList } from "../sources/GroupedSourceList";
import {
    classifySourceFamilyFromCatalog,
    classifySourceFamilyFromDropLocation,
    extractInlinePriceMeta,
    type GroupedSourceEntry,
} from "../sources/groupedSourceHelpers";
import { WorkspaceAction, WorkspaceSection } from "../workspace/WorkspaceChrome";
import type { DossierSummaryEntry } from "./dossierPrebuiltProjection";
import { RelicRewardsPanel, type RelicRewardsView } from "./RelicRewardsPanel";

const DossierRelationships = lazy(() => import("./DossierRelationships"));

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
const EMPTY_PREREQS: Record<string, boolean> = {};
const EMPTY_SYNDICATES: never[] = [];
const EMPTY_NODE_COMPLETIONS: Record<string, boolean> = {};
const EMPTY_INTRINSICS: Record<string, number> = {};

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]";
const INITIAL_DROP_CAP = 12;

const _statusImgs = import.meta.glob<string>("../../assets/statuses/*.png", {
    eager: true,
    import: "default",
});
const STATUS_IMG: Record<string, string> = {};
for (const [imgPath, url] of Object.entries(_statusImgs)) {
    const name = imgPath.split("/").pop()!.replace(".png", "").toLowerCase();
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

function formatCompactPercent(value: number | null | undefined, digits = 1): string {
    if (value == null || !Number.isFinite(value)) return "—";
    return `${(value * 100).toFixed(digits)}%`;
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

function getKnownMarketMeta(entry: SearchEntityRecord | null, rawData: Record<string, unknown> | null, sourceId: string): string | null {
    if (sourceId === "data:market/credits") {
        const marketCost = typeof entry?.marketCost === "number" ? entry.marketCost : null;
        if (marketCost && Number.isFinite(marketCost) && marketCost > 0) return `${marketCost.toLocaleString()} Credits`;
    }
    if (sourceId === "data:market/platinum" && rawData) {
        const premium = Number(rawData.PremiumPrice ?? 0);
        if (Number.isFinite(premium) && premium > 0) return `${premium.toLocaleString()} Platinum`;
    }
    return null;
}

function getCatalogSourceMeta(
    entry: SearchEntityRecord | null,
    rawData: Record<string, unknown> | null,
    sourceId: string,
    label: string,
): string | null {
    const syndicateStanding =
        entry?.name && label.toLowerCase().startsWith("syndicate vendor:")
            ? getSyndicateVendorPrice(entry.name, label)
            : null;
    if (syndicateStanding != null) return `${syndicateStanding.toLocaleString()} Standing`;
    return getKnownMarketMeta(entry, rawData, sourceId) ?? extractInlinePriceMeta(label);
}

function splitCatalogSubtitle(value: string): string[] {
    return value
        .replace(/\s*·\s*Alternate Entry\b/gi, "")
        .replace(/\s*·\s*/g, " · ")
        .replace(/\s+/g, " ")
        .trim()
        .split("·")
        .map((part) => part.replace(/\s+/g, " ").trim())
        .filter(Boolean);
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
        if (!levelEntry || typeof levelEntry !== "object" || !("stats" in levelEntry)) continue;
        const rawStats = levelEntry.stats;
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
        { label: "Magazine", value: weapon.hasExplicitMagazineSize ? formatDecimal(weapon.magazineSize, 0) : "∞" },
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
    const compatibility = typeof args.entry.compatName === "string" && args.entry.compatName.trim()
        ? args.entry.compatName.replace(/\s+/g, " ").trim()
        : "—";
    const releaseValue = sanitizeReleaseLabel(args.releaseDisplayValue) ?? sanitizeReleaseDate(args.entry.releaseDate) ?? "—";
    const polarityVal = typeof args.entry.polarity === "string" && args.entry.polarity.trim() ? titleCase(args.entry.polarity) : "—";

    return [
        { label: "Category", value: category },
        ...(specialization ? [{ label: "Profile", value: specialization }] : []),
        ...(args.kind !== "item" && compatibility !== "—" ? [{ label: "Compatibility", value: compatibility }] : []),
        ...(rarity !== "—" ? [{ label: "Rarity", value: rarity }] : []),
        { label: "Release", value: releaseValue },
        { label: "Tradable", value: formatBool(typeof args.verifiedTradable === "boolean" ? args.verifiedTradable : (typeof args.entry.tradable === "boolean" ? args.entry.tradable : null)) },
        { label: "Mastery Req", value: formatNumber(typeof args.entry.masteryReq === "number" ? args.entry.masteryReq : null) },
        { label: "Polarity", value: polarityVal },
        { label: "Market Cost", value: formatNumber(typeof args.entry.marketCost === "number" ? args.entry.marketCost : null) },
    ].filter((item) => item.value !== "—" || item.label === "Tradable");
}

function OverviewMetadataValue({ label, value, title }: DetailMetaStat & { title?: string }) {
    return <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5" title={title}>
        <div className="text-[11px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">{label}</div>
        <div className="mt-1 text-sm font-medium tabular-nums leading-tight text-[color:var(--wf-text-strong)] [overflow-wrap:anywhere]">{value}</div>
    </div>;
}

function DossierMarketStats({ summary, ducats, primeSet }: {
    summary: DossierSummaryEntry; ducats: number | null; primeSet: boolean;
}) {
    const market = useMarketPrices();
    const price = lookupMarketPrice(market, { catalogId: summary.catalogId, name: summary.name, allowPrimeSetFallback: primeSet });
    const value = ducats ?? price?.ducats ?? null;
    const ratio = computePlatPer100Ducats(price?.avgPrice, value);
    return <>
        {value !== null && <OverviewMetadataValue label="Ducats" value={formatNumber(value)} />}
        {price && price.avgPrice !== null && <OverviewMetadataValue label="Player trade estimate"
            value={`~${formatPlatPrice(price.avgPrice)}${price.maxRank && price.maxRankAvgPrice ? ` · R${price.maxRank} ~${formatPlatPrice(price.maxRankAvgPrice)}` : ""}`}
            title={formatMarketPriceTooltip(price, market?.snapshot?.generatedAtIso)} />}
        {ratio !== null && <OverviewMetadataValue label="Trade vs. Ducats" value={`${formatPlatPrice(ratio)} / 100 Ducats`} />}
    </>;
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
    const countOnHand = props.node.inventoryQuantity ?? 0;
    const stockRecorded = props.node.inventoryQuantity !== null;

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
                                    {stockRecorded
                                        ? `${props.node.owned.toLocaleString()} / ${props.node.count.toLocaleString()} owned`
                                        : `Stock unrecorded · Requires ${props.node.count.toLocaleString()}`}
                                </span>
                                {props.node.pending > 0 ? (
                                    <span className="text-[color:var(--wf-info)]">· {props.node.pending.toLocaleString()} in Foundry</span>
                                ) : null}
                                {stockRecorded && props.node.remaining > 0 ? (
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
                                onClick={() => setCount(props.node.catalogId, Math.max(0, countOnHand - 1))}
                                disabled={countOnHand <= 0}
                                aria-label={`Decrease owned ${props.node.name}`}
                            >
                                −
                            </button>
                            <div className="min-w-[2.75rem] px-2.5 text-center text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                {props.node.inventoryQuantity?.toLocaleString() ?? "—"}
                            </div>
                            <button
                                type="button"
                                className={`flex h-11 w-11 items-center justify-center text-base text-[color:var(--wf-text-dim)] transition hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                onClick={() => setCount(props.node.catalogId, countOnHand + 1)}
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
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <div className="text-[11px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">{props.label}</div>
                    {props.hint ? <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{props.hint}</div> : null}
                </div>
                <div className="flex shrink-0 items-center overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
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

function useLoadedEntityRecord(detailRef: SearchDetailRef) {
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

    const entity = useMemo(() => getSearchEntity(detailRef, inventoryMeta), [detailRef, inventoryMeta]);
    const baseEntry = useMemo(() => getSearchEntityData(detailRef, inventoryMeta), [detailRef, inventoryMeta]);
    const [lazyDetail, setLazyDetail] = useState<EntityDetail | null>(null);
    useEffect(() => {
        let cancelled = false;
        void loadEntityDetail(detailRef.id).then((detail) => {
            if (!cancelled) setLazyDetail(detail);
        });
        return () => {
            cancelled = true;
        };
    }, [detailRef.id]);

    const entry = useMemo<SearchEntityRecord | null>(() => {
        if (!baseEntry) return lazyDetail;
        if (!lazyDetail || lazyDetail.uniqueName !== detailRef.id) return baseEntry;
        return { ...baseEntry, ...lazyDetail };
    }, [baseEntry, detailRef.id, lazyDetail]);

    return { entity, entry, lazyDetail };
}

export function SearchDetailOverviewPanel(props: {
    detailRef: SearchDetailRef;
    summary: DossierSummaryEntry;
    isAppliedEffect: boolean;
    nonPlayableInfo: NonPlayableCatalogRecordInfo | null;
    isTradable: boolean;
    canOwn: boolean;
    onNavigate: (ref: SearchDetailRef) => void;
    onClearDetailAndGo: (page: "dashboard" | "inventory" | "mods" | "arcanes" | "build_planner") => void;
    onBrowseInCodex: (targetHash: string) => void;
}) {
    const { detailRef, summary, isAppliedEffect, nonPlayableInfo, isTradable, canOwn } = props;
    const vaultTrader = useWorldStateData()?.vaultTrader;
    const preferences = useFarmingPlannerPreferences();
    const playerState = useTrackerStore((s) => s.state);
    const setCount = useTrackerStore((s) => s.setCount);
    const setModCount = useTrackerStore((s) => s.setModCount);
    const setModRankInventory = useTrackerStore((s) => s.setModRankInventory);
    const setArcaneRankInventory = useTrackerStore((s) => s.setArcaneRankInventory);

    const inventory = playerState.inventory;
    const {
        counts,
        modRanks = EMPTY_MOD_RANKS,
        modRankCounts = EMPTY_MOD_RANK_COUNTS,
        modUnknownRankCounts = EMPTY_MOD_UNKNOWN_RANK_COUNTS,
        arcaneRanks = EMPTY_ARCANE_RANKS,
        arcaneRankCounts = EMPTY_ARCANE_RANKS,
        arcaneUnknownRankCounts = EMPTY_MOD_UNKNOWN_RANK_COUNTS,
    } = inventory;
    const { plan: activeGoalPlan } = getActiveGoalDemandState(playerState, vaultTrader, preferences);

    const { entity, entry, lazyDetail } = useLoadedEntityRecord(detailRef);
    const rawLotusData = useMemo(() => {
        if (!entry || typeof entry !== "object" || !("data" in entry)) return null;
        const data = entry.data;
        return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
    }, [entry]);

    const weapon = useMemo(() => {
        if (detailRef.kind !== "item") return null;
        return getWeaponCatalog().find((candidate) => candidate.uniqueName === detailRef.id) ?? null;
    }, [detailRef]);

    const catalogId = summary.catalogId as CatalogId | null;
    const codexCid = useMemo(() => {
        if (isAppliedEffect || (detailRef.kind as string) === "applied_effect") return null;
        if (detailRef.kind === "mod") {
            return detailRef.id.startsWith("mods:") ? detailRef.id : `mods:${detailRef.id}`;
        }
        return detailRef.id.startsWith("items:") ? detailRef.id : `items:${detailRef.id}`;
    }, [detailRef, isAppliedEffect]);

    const codexRawPath = useMemo(() => {
        if (isAppliedEffect) return null;
        return detailRef.id.replace(/^(?:items|mods):/, "");
    }, [detailRef.id, isAppliedEffect]);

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
        if (!codexCid || nonPlayableInfo) return;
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
    }, [codexCid, codexRawPath, nonPlayableInfo]);

    const codexEntry = (asyncCodexRelease?.cid === codexCid ? asyncCodexRelease.entry : null) ?? cachedCodexEntry;
    const codexProvenance = asyncCodexRelease?.cid === codexCid ? asyncCodexRelease.provenance : null;
    const codexReleaseLoading = Boolean(codexCid) && !(asyncCodexRelease?.cid === codexCid && asyncCodexRelease.provenanceSettled);

    const wikiUrl = getSearchEntityWikiUrl(entry, entity?.name ?? summary.name) ?? summary.wikiUrl;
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
    const overviewStats = useMemo(
        () => buildOverviewStats({
            kind: detailRef.kind,
            entitySubtitle: entity?.subtitle ?? summary.subtitle,
            entry: entry ?? {},
            releaseDisplayValue: isCheckingReleaseHistory ? null : (releasePresentation?.metadataReleaseValue ?? null),
            verifiedTradable: nonPlayableInfo
                ? false
                : (typeof entry?.tradable === "boolean" || typeof rawLotusData?.tradable === "boolean" || summary.rawTradable !== null ? isTradable : null),
        }),
        [detailRef.kind, entity?.subtitle, summary.subtitle, summary.rawTradable, entry, isCheckingReleaseHistory, isTradable, nonPlayableInfo, rawLotusData?.tradable, releasePresentation?.metadataReleaseValue],
    );

    const realCodexDescription = typeof entry?.description === "string" && entry.description.trim().length > 0
        ? entry.description.trim()
        : null;
    const descriptionNode = useMemo(
        () => (realCodexDescription ? renderCodexText(realCodexDescription) : null),
        [realCodexDescription],
    );

    const activeItemId = catalogId ? getCanonicalCatalogId(catalogId) : null;
    const activeNeed = activeGoalPlan?.itemNeeds.find((need) => need.itemId === activeItemId);
    const activeGoalNames = activeNeed?.goalIds.map((id) => activeGoalPlan?.goals.find((goal) => goal.goalId === id)?.root.name ?? id);
    const countKey = detailRef.kind === "item" ? catalogId : detailRef.kind === "mod" ? `mods:${detailRef.id}` : null;
    const maxRank = summary.maxRank;
    const recordedOwnedCount = countKey ? getRecordedOwnedStock(countKey, inventory) : null;
    const ownedCount = recordedOwnedCount ?? 0;
    const modRankInventory = detailRef.kind === "mod"
        ? getModRankInventorySnapshot(detailRef.id, ownedCount, maxRank, modRanks[detailRef.id], modRankCounts, modUnknownRankCounts)
        : null;
    const ownedRank = detailRef.kind === "mod" ? (modRankInventory?.highestOwnedRank ?? 0) : null;
    const ownedArcaneRanks = detailRef.kind === "arcane" ? arcaneRanks[detailRef.id] ?? {} : {};
    const exactArcaneRankCounts = detailRef.kind === "arcane" ? arcaneRankCounts[detailRef.id] ?? {} : {};
    const unknownArcaneCount = detailRef.kind === "arcane" ? Math.max(0, Math.floor(Number(arcaneUnknownRankCounts[detailRef.id] ?? 0) || 0)) : 0;
    const recordedArcaneCount = detailRef.kind === "arcane" ? counts[`mods:${detailRef.id}`] ?? counts[detailRef.id] : undefined;
    const displayArcaneRankCounts = Object.keys(exactArcaneRankCounts).length > 0 || unknownArcaneCount > 0 || recordedArcaneCount === 0
        ? exactArcaneRankCounts
        : ownedArcaneRanks;
    const fallbackArcaneCount = unknownArcaneCount > 0 ? 0 : Number(recordedArcaneCount ?? 0);
    const highestOwnedArcaneRank = detailRef.kind === "arcane" ? getHighestOwnedArcaneRankWithFallback(displayArcaneRankCounts, fallbackArcaneCount) : null;
    const exactArcaneSummary = detailRef.kind === "arcane"
        ? [
            ...Object.entries(displayArcaneRankCounts).filter(([, count]) => Number(count) > 0).map(([rank, count]) => `R${rank} ×${count}`),
            ...(unknownArcaneCount > 0 ? [`Unknown ×${unknownArcaneCount}`] : []),
        ].join(", ")
        : "";
    const isOwned = detailRef.kind === "arcane" ? highestOwnedArcaneRank !== null || unknownArcaneCount > 0 : ownedCount > 0;
    const ducats = summary.ducats ?? (typeof entry?.ducats === "number" ? entry.ducats : null);
    const primeSet = detailRef.kind === "item" && summary.isPrime && summary.isBuiltPrimeEquipmentPath && !isTradable;
    const showMarketStats = !nonPlayableInfo && !isAppliedEffect && (isTradable || primeSet);

    return (
        <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
            <div className="min-w-0 space-y-4">
                <CatalogHeroArt
                    catalogId={catalogId ?? summary.id}
                    entityKind={detailRef.kind}
                    name={entity?.name ?? summary.name}
                    className="rounded-[24px]"
                />

                <WorkspaceSection title="Catalog Metadata" subtitle="Core catalog attributes.">
                    <div className="grid grid-cols-2 gap-2.5">
                        {overviewStats.map((item) => <OverviewMetadataValue key={item.label} {...item} />)}
                        {showMarketStats ? <DossierMarketStats summary={summary} ducats={ducats} primeSet={primeSet} />
                            : ducats !== null && <OverviewMetadataValue label="Ducats" value={formatNumber(ducats)} />}
                    </div>
                </WorkspaceSection>

                {!isAppliedEffect && !nonPlayableInfo ? (
                    <WorkspaceSection title="Workspaces">
                        <div className="grid gap-2">
                            <WorkspaceAction onClick={() => props.onClearDetailAndGo("inventory")} className="justify-start">
                                Open Inventory Workspace
                            </WorkspaceAction>
                            {detailRef.kind !== "item" && <WorkspaceAction
                                onClick={() => props.onClearDetailAndGo(detailRef.kind === "arcane" ? "arcanes" : "mods")}
                                className="justify-start"
                            >
                                {detailRef.kind === "arcane" ? "Open Arcanes Workspace" : "Open Mods Workspace"}
                            </WorkspaceAction>}
                        </div>
                    </WorkspaceSection>
                ) : null}
            </div>

            <div className="min-w-0 space-y-4">
                {summary.hasRelationships && catalogId && <Suspense fallback={<p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Loading item relationships…</p>}>
                    <DossierRelationships catalogId={catalogId} kind={detailRef.kind} categories={summary.categories}
                        isWeapon={Boolean(weapon)} detail={lazyDetail} onNavigate={props.onNavigate} />
                </Suspense>}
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
                                            onClick={() => props.onBrowseInCodex(releasePresentation.primaryBrowse!.hash)}
                                            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:brightness-105 sm:min-h-9 ${FOCUS_RING}`}
                                        >
                                            <span>{releasePresentation.primaryBrowse.label}</span>
                                            <span aria-hidden="true">→</span>
                                        </button>
                                    ) : null}
                                    {releasePresentation.secondaryBrowse ? (
                                        <button
                                            type="button"
                                            onClick={() => props.onBrowseInCodex(releasePresentation.secondaryBrowse!.hash)}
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

                {!nonPlayableInfo && activeNeed ? (
                    <WorkspaceSection title="Active Goal Demand" subtitle="Tracked in your active goals.">
                        <div className="rounded-2xl border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-4 py-3 text-sm text-[color:var(--wf-text-muted)]">
                            <div className="font-medium text-[color:var(--wf-text-strong)]">
                                {activeNeed.totalDemand} needed
                                {activeNeed.inventoryRecorded ? ` · ${activeNeed.ownedAllocated} owned and allocated` : ""}
                                {activeNeed.pending > 0 ? ` · ${activeNeed.pending} pending` : ""}
                                {activeNeed.planned > 0 ? ` · ${activeNeed.planned} planned` : ""}
                                {activeNeed.remainingToPlan > 0 ? ` · ${activeNeed.remainingToPlan} still to plan` : ""}
                            </div>
                            {activeGoalNames?.length ? (
                                <div className="mt-1">Goals: {activeGoalNames.join(", ")}</div>
                            ) : null}
                            {!activeNeed.inventoryRecorded ? (
                                <div className="mt-1 text-[color:var(--wf-warning)]">Owned count not set yet.</div>
                            ) : null}
                        </div>
                    </WorkspaceSection>
                ) : null}

                {rankEffects.length > 0 && (detailRef.kind !== "arcane" || !summary.hasRelationships) ? (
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
                ) : canOwn ? (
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
                                        {exactArcaneSummary || (highestOwnedArcaneRank === null ? "No owned rank tracked yet." : `Highest owned rank: R${highestOwnedArcaneRank}`)}
                                    </div>
                                </div>
                                {isOwned ? (
                                    <WorkspaceAction className={`min-h-11 sm:min-h-0 ${FOCUS_RING}`} onClick={() => props.onClearDetailAndGo("arcanes")}>Manage</WorkspaceAction>
                                ) : (
                                    <WorkspaceAction className={`min-h-11 sm:min-h-0 ${FOCUS_RING}`} onClick={() => setArcaneRankInventory(detailRef.id, { "0": 1 }, 0)}>Mark R0</WorkspaceAction>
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
                                    value={recordedOwnedCount?.toLocaleString() ?? "Unrecorded"}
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
                ) : null}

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
    );
}

export function SearchDetailCraftingTreePanel(props: {
    catalogId: string;
    summary: DossierSummaryEntry;
    initialRecipeId?: string;
    onRecipeChange?: (id: string) => void;
    onNavigate: (ref: SearchDetailRef) => void;
}) {
    const { catalogId } = props;
    const vaultTrader = useWorldStateData()?.vaultTrader;
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [selectedRecipeId, setSelectedRecipeId] = useState(props.initialRecipeId);
    function openCatalogDetail(id: string) {
        const ref = getSearchDetailRefForCatalogId(id as CatalogId);
        if (ref) props.onNavigate(ref);
    }
    const setCount = useTrackerStore((s) => s.setCount);
    const inventory = useTrackerStore((s) => s.state.inventory);
    const { counts, credits: inventoryCredits } = inventory;
    const baseCompletedPrereqs = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_PREREQS);
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_NODE_COMPLETIONS);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS);

    const completedPrereqs = useMemo(
        () => deriveCompletedMap(baseCompletedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, counts ?? {}),
        [baseCompletedPrereqs, syndicates, masteryRank, nodeCompleted, railjackIntrinsics, counts],
    );

    const recipes = getWfcdRequirementRecipes();
    const isBlueprint = getExactProductionRecipeForBlueprint(catalogId) !== undefined;
    const choices = useMemo(() => isBlueprint ? [] : orderFoundryRecipeBatches(recipes[catalogId] ?? []), [catalogId, isBlueprint, recipes]);
    const reusableBlueprintIds = useMemo(() => collectReusableBlueprintIds(recipes), [recipes]);
    const plan = useMemo(() => buildFoundryCraftingPlan({
        catalogId, isBlueprint, counts, credits: inventoryCredits, completedPrereqs,
        explicitCompletedPrereqs: baseCompletedPrereqs, spoilerProtection, vaultTrader,
        recipesByOutput: recipes, buildPlan: buildCatalogSharedRequirementPlan, getSourceGroup,
        preferredRecipeId: selectedRecipeId,
    }), [catalogId, isBlueprint, counts, inventoryCredits, completedPrereqs, baseCompletedPrereqs,
        spoilerProtection, vaultTrader, recipes, selectedRecipeId]);
    const craftingTree = plan.nodes;
    const stillNeededList = useMemo(() => collectFoundryStillNeeded(craftingTree, { reusableBlueprintIds }), [craftingTree, reusableBlueprintIds]);
    const readiness = summarizeFoundryReadiness({ nodes: craftingTree, stillNeeded: stillNeededList,
        rootStatus: plan.rootStatus, missingCredits: plan.missingCredits });
    const { state } = readiness;
    const readinessLabel = state === "ready" ? "Ready to Craft in Foundry"
        : state === "missing-materials" ? `Still Needed (${readiness.missingCount} item${readiness.missingCount === 1 ? "" : "s"})`
        : state === "missing-credits" ? "More Credits needed"
        : state === "craft-components-first" ? "Craft components first"
        : state === "materials-accounted-for" ? "Materials accounted for" : "Not ready to craft";
    const [treeExpandCommand, setTreeExpandCommand] = useState<TreeExpandCommand>({ mode: "default", version: 0 });
    const buildDurationLabel = formatFoundryDuration(plan.recipe ? plan.recipe.buildTimeSeconds : props.summary.buildTimeSeconds);
    const buildCredits = plan.recipe ? plan.recipe.buildCredits : props.summary.buildCredits;
    const batchQuantity = plan.recipe?.outputQuantity ?? 1;

    return (
        <div className="space-y-4">
            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] pb-3">
                    <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                            Foundry Summary
                        </div>
                        <h2 className="mt-0.5 text-base font-semibold text-[color:var(--wf-text-strong)]">
                            {readinessLabel}
                        </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {buildDurationLabel ? (
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 font-medium text-[color:var(--wf-text-strong)]">
                                Build Time: {buildDurationLabel}
                            </span>
                        ) : null}
                        {buildCredits != null ? (
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 font-medium tabular-nums text-[color:var(--wf-text-strong)]">
                                Build Cost: {buildCredits.toLocaleString()} Credits
                            </span>
                        ) : null}
                        {batchQuantity > 1 && <span className="font-medium tabular-nums">Batch Yield: {batchQuantity.toLocaleString()}×</span>}
                        {plan.recipe && hasUnconfirmedFoundryCredits(plan.recipe) && (
                            <span className="text-[color:var(--wf-warning)]">Credits unconfirmed (Plus: 0 · Wiki: 5,000)</span>
                        )}
                    </div>
                </div>

                {choices.length > 1 && <div role="group" aria-label="Select Foundry recipe batch" className="mt-2 flex flex-wrap gap-1.5">
                    {choices.map(recipe => <button key={recipe.id} type="button" aria-pressed={recipe.id === plan.recipe?.id}
                        onClick={() => { setSelectedRecipeId(recipe.id); props.onRecipeChange?.(recipe.id); }}
                        className={`min-h-11 rounded border border-[color:var(--wf-border-subtle)] px-2 text-xs tabular-nums hover:bg-[color:var(--wf-hover)] aria-pressed:border-[color:var(--wf-accent)] aria-pressed:font-semibold sm:min-h-8 ${FOCUS_RING}`}>
                        {recipe.outputQuantity?.toLocaleString()}× Batch
                    </button>)}
                </div>}

                {plan.missingCredits > 0 && <p className="mt-3 text-sm text-[color:var(--wf-warning)]">
                    Need {plan.missingCredits.toLocaleString()} more Credits.
                </p>}
                {state === "ready" && <p className="mt-3 text-sm font-medium text-[color:var(--wf-success)]">The required components and resources are on hand.</p>}
                {(state === "craft-components-first" || state === "missing-credits") && readiness.componentsToCraft.length > 0 && (
                    <ul aria-label="Components to craft first" className="mt-2 list-disc space-y-1 pl-5 text-sm text-[color:var(--wf-text)]">
                        {readiness.componentsToCraft.map(node => (
                            <li key={node.catalogId}>{node.name} ×{node.missingCount}</li>
                        ))}
                    </ul>
                )}
                {state === "not-ready" && <p className="mt-3 text-sm text-[color:var(--wf-text-muted)]">Check the component tree and crafting requirements.</p>}
                {state === "missing-materials" && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {stillNeededList.map((need) => {
                            const canOpenDetail = Boolean(getSearchDetailRefForCatalogId(need.catalogId as never));
                            const countOnHand = need.owned ?? 0;
                            return (
                                <div
                                    key={need.catalogId}
                                    className="flex items-center justify-between gap-2.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5"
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
                                                {need.owned === null ? `Stock unrecorded · Requires ${need.required.toLocaleString()}` : <>
                                                    Owned {need.owned.toLocaleString()} / {need.required.toLocaleString()} ·{" "}
                                                    <span className="font-semibold text-[color:var(--wf-warning)]">
                                                        Need {need.missing.toLocaleString()}
                                                    </span>
                                                </>}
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
                                            onClick={() => setCount(need.catalogId, Math.max(0, countOnHand - 1))}
                                            disabled={countOnHand <= 0}
                                            aria-label={`Decrease owned ${need.name}`}
                                            className={`flex h-11 w-11 items-center justify-center text-sm text-[color:var(--wf-text-dim)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] disabled:opacity-35 sm:h-8 sm:w-8 ${FOCUS_RING}`}
                                        >
                                            −
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setCount(need.catalogId, countOnHand + 1)}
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
    );
}

export function SearchDetailRelicRewardsPanel(props: {
    catalogId: string;
    onNavigate: (ref: SearchDetailRef) => void;
    defaultView?: RelicRewardsView;
    onViewChange: (view: RelicRewardsView) => void;
}) {
    const worldState = useWorldStateData();
    return (
        <RelicRewardsPanel
            catalogId={props.catalogId}
            vaultTrader={worldState?.vaultTrader}
            onNavigate={props.onNavigate}
            defaultView={props.defaultView}
            onViewChange={props.onViewChange}
        />
    );
}

export function SearchDetailFallbackDropsPanel(props: {
    detailRef: SearchDetailRef;
    catalogId: string | null;
}) {
    const { entry } = useLoadedEntityRecord(props.detailRef);
    const [showAllDrops, setShowAllDrops] = useState(false);

    const sourceEntries = useMemo<GroupedSourceEntry[]>(() => {
        const rawLotusData = entry && typeof entry === "object" && "data" in entry && entry.data && typeof entry.data === "object"
            ? (entry.data as Record<string, unknown>)
            : null;
        const acquisition = props.catalogId ? getAcquisitionByCatalogId(props.catalogId as CatalogId) : null;
        const drops = asDrops(entry?.drops);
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
            const slug = drop.location.trim().replace(/\s+/g, "_");
            return {
                id: `drop:${drop.location}:${drop.chance}`,
                family: classifySourceFamilyFromDropLocation(drop.location),
                title: drop.location,
                meta: extractInlinePriceMeta(drop.location) ?? `${drop.chance.toFixed(2)}%`,
                href: `https://wiki.warframe.com/w/${encodeURIComponent(slug)}#Farming_Locations`,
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
    }, [entry, props.catalogId]);

    if (sourceEntries.length === 0) return null;

    return (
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
    );
}

