import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { dedupeGroupedSourceEntries, type GroupedSourceEntry, type SourceFamily } from "./groupedSourceHelpers";
import { CatalogThumb } from "../media/CatalogThumb";
import type { RelicRefinementTier } from "../../domain/catalog/catalogMedia";

export { type GroupedSourceEntry, type SourceFamily } from "./groupedSourceHelpers";

function resolveSourceEntryThumbProps(entry: GroupedSourceEntry): {
    catalogId?: string;
    entityKind?: string;
    refinement?: RelicRefinementTier;
    name: string;
} | null {
    const title = entry.title.trim();
    if (!title) return null;

    if (entry.id.startsWith("items:") || entry.id.startsWith("mods:")) {
        return { catalogId: entry.id, name: title };
    }

    const relicMatch = /\b(Lith|Meso|Neo|Axi|Vanguard|Requiem|Omnia)\s+([A-Z]+\d+|I{1,3}|IV)\b/i.exec(title);
    if (entry.family === "relic" || (relicMatch && /\brelic\b/i.test(title))) {
        const lowerRef = /\b(Intact|Exceptional|Flawless|Radiant)\b/i.exec(title)?.[1]?.toLowerCase();
        const refinement: RelicRefinementTier | undefined =
            lowerRef === "intact"
                ? "Intact"
                : lowerRef === "exceptional"
                    ? "Exceptional"
                    : lowerRef === "flawless"
                        ? "Flawless"
                        : lowerRef === "radiant"
                            ? "Radiant"
                            : undefined;
        const catalogId = relicMatch
            ? `data:relic/${relicMatch[1].toLowerCase()}/${relicMatch[2].toLowerCase()}`
            : undefined;
        const cleanRelicName = relicMatch ? `${relicMatch[1]} ${relicMatch[2]} Relic` : title;
        return { catalogId, name: cleanRelicName, refinement };
    }

    if (entry.family === "vendor") {
        const vendorName = title.replace(/^syndicate vendor:\s*/i, "").split(",")[0]?.trim() || title;
        return { name: vendorName, entityKind: "syndicate" };
    }

    if (entry.family === "quest") {
        const cleanQuest = title.replace(/^quest:\s*/i, "").trim();
        return { name: cleanQuest || title, entityKind: "quest" };
    }

    if (entry.family === "market") {
        if (/platinum/i.test(entry.id) || /platinum/i.test(title) || /platinum/i.test(entry.meta ?? "")) {
            return { catalogId: "currency:platinum", name: "Platinum" };
        }
        return { catalogId: "currency:credits", name: "Credits" };
    }

    if (entry.family === "enemy") {
        const cleanEnemy = title
            .replace(/^(?:resource drop \(avatar\)|additional (?:item )?drop \(avatar\)|enemy (?:item |mod )?drop|blueprint\/item drop|enemy):\s*/i, "")
            .trim();
        return { name: cleanEnemy || title, entityKind: "enemy" };
    }

    return null;
}

type SourceFamilyMeta = { label: string; pillActiveClassName: string; pillIdleClassName: string; accentClassName: string; emptyLabel: string };
const FAMILY_ORDER: SourceFamily[] = ["all", "vendor", "mission", "cache", "relic", "enemy", "activity", "market", "quest", "crafting", "other"];
const FAMILY_META: Record<SourceFamily, SourceFamilyMeta> = {
    all: { label: "All", pillActiveClassName: "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]", pillIdleClassName: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)]", accentClassName: "from-[color:var(--wf-surface-soft)] via-transparent to-transparent", emptyLabel: "sources" },
    vendor: { label: "Vendor", pillActiveClassName: "border-amber-300/70 bg-amber-100 text-amber-950 shadow-[0_10px_24px_rgba(251,191,36,0.18)]", pillIdleClassName: "border-amber-700/35 bg-amber-950/18 text-amber-200 hover:border-amber-500/50 hover:bg-amber-900/28", accentClassName: "from-amber-300/18 via-amber-200/6 to-transparent", emptyLabel: "vendor sources" },
    mission: { label: "Mission Reward", pillActiveClassName: "border-cyan-300/70 bg-cyan-100 text-cyan-950 shadow-[0_10px_24px_rgba(34,211,238,0.18)]", pillIdleClassName: "border-cyan-700/35 bg-cyan-950/18 text-cyan-200 hover:border-cyan-500/50 hover:bg-cyan-900/28", accentClassName: "from-cyan-300/18 via-cyan-200/6 to-transparent", emptyLabel: "mission rewards" },
    cache: { label: "Cache", pillActiveClassName: "border-teal-300/70 bg-teal-100 text-teal-950 shadow-[0_10px_24px_rgba(45,212,191,0.16)]", pillIdleClassName: "border-teal-700/35 bg-teal-950/18 text-teal-200 hover:border-teal-500/50 hover:bg-teal-900/28", accentClassName: "from-teal-300/18 via-teal-200/6 to-transparent", emptyLabel: "cache drops" },
    relic: { label: "Relic", pillActiveClassName: "border-violet-300/70 bg-violet-100 text-violet-950 shadow-[0_10px_24px_rgba(167,139,250,0.18)]", pillIdleClassName: "border-violet-700/35 bg-violet-950/18 text-violet-200 hover:border-violet-500/50 hover:bg-violet-900/28", accentClassName: "from-violet-300/18 via-violet-200/6 to-transparent", emptyLabel: "relic paths" },
    enemy: { label: "Enemy", pillActiveClassName: "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]", pillIdleClassName: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)]", accentClassName: "from-[color:var(--wf-surface-soft)] via-transparent to-transparent", emptyLabel: "enemy drops" },
    activity: { label: "Activity", pillActiveClassName: "border-lime-300/70 bg-lime-100 text-lime-950 shadow-[0_10px_24px_rgba(190,242,100,0.18)]", pillIdleClassName: "border-lime-700/35 bg-lime-950/18 text-lime-200 hover:border-lime-500/50 hover:bg-lime-900/28", accentClassName: "from-lime-300/18 via-lime-200/6 to-transparent", emptyLabel: "activity sources" },
    market: { label: "Market", pillActiveClassName: "border-fuchsia-300/70 bg-fuchsia-100 text-fuchsia-950 shadow-[0_10px_24px_rgba(244,114,182,0.16)]", pillIdleClassName: "border-fuchsia-700/35 bg-fuchsia-950/18 text-fuchsia-200 hover:border-fuchsia-500/50 hover:bg-fuchsia-900/28", accentClassName: "from-fuchsia-300/18 via-fuchsia-200/6 to-transparent", emptyLabel: "market sources" },
    quest: { label: "Quest", pillActiveClassName: "border-emerald-300/70 bg-emerald-100 text-emerald-950 shadow-[0_10px_24px_rgba(110,231,183,0.18)]", pillIdleClassName: "border-emerald-700/35 bg-emerald-950/18 text-emerald-200 hover:border-emerald-500/50 hover:bg-emerald-900/28", accentClassName: "from-emerald-300/18 via-emerald-200/6 to-transparent", emptyLabel: "quest sources" },
    crafting: { label: "Crafting", pillActiveClassName: "border-orange-300/70 bg-orange-100 text-orange-950 shadow-[0_10px_24px_rgba(253,186,116,0.18)]", pillIdleClassName: "border-orange-700/35 bg-orange-950/18 text-orange-200 hover:border-orange-500/50 hover:bg-orange-900/28", accentClassName: "from-orange-300/18 via-orange-200/6 to-transparent", emptyLabel: "crafting paths" },
    other: { label: "Other", pillActiveClassName: "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]", pillIdleClassName: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)]", accentClassName: "from-[color:var(--wf-surface-soft)] via-transparent to-transparent", emptyLabel: "other sources" },
};
const BADGE_TONE_CLASSNAMES: Record<import("./groupedSourceHelpers").SourceBadgeTone, string> = { neutral: "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-strong)]", vendor: "border-amber-700/45 bg-amber-950/45 text-amber-200", mission: "border-cyan-700/45 bg-cyan-950/40 text-cyan-200", cache: "border-teal-700/45 bg-teal-950/40 text-teal-200", relic: "border-violet-700/45 bg-violet-950/40 text-violet-200", warning: "border-rose-700/45 bg-rose-950/40 text-rose-200", success: "border-emerald-700/45 bg-emerald-950/40 text-emerald-200" };
function joinClasses(...parts: Array<string | false | null | undefined>) { return parts.filter(Boolean).join(" "); }

export function GroupedSourceList(props: {
    entries: GroupedSourceEntry[];
    emptyState?: ReactNode;
    compact?: boolean;
    maxHeightClassName?: string;
    className?: string;
    initialActiveFamily?: SourceFamily;
}) {
    const { entries, emptyState, compact = false, maxHeightClassName = "max-h-[26rem]", className, initialActiveFamily } = props;
    const dedupedEntries = useMemo(() => dedupeGroupedSourceEntries(entries), [entries]);
    const compactPreviewCount = 3;

    const countsByFamily = useMemo(() => {
        const counts = new Map<SourceFamily, number>();
        counts.set("all", dedupedEntries.length);
        for (const entry of dedupedEntries) {
            counts.set(entry.family, (counts.get(entry.family) ?? 0) + 1);
        }
        return counts;
    }, [dedupedEntries]);

    const availableFamilies = useMemo(
        () => FAMILY_ORDER.filter((family) => (countsByFamily.get(family) ?? 0) > 0),
        [countsByFamily],
    );

    const [activeFamily, setActiveFamily] = useState<SourceFamily>(initialActiveFamily ?? "all");
    const [compactExpanded, setCompactExpanded] = useState(false);

    const selectedFamily = availableFamilies.includes(activeFamily) ? activeFamily : (initialActiveFamily && availableFamilies.includes(initialActiveFamily) ? initialActiveFamily : availableFamilies[0] ?? "all");
    const visibleEntries = useMemo(() => {
        const filtered = selectedFamily === "all" ? dedupedEntries : dedupedEntries.filter((entry) => entry.family === selectedFamily);
        const orderIndex = new Map(filtered.map((entry, index) => [entry.id, index]));
        return [...filtered].sort((a, b) => {
            const aSort = a.sortValue ?? Number.NEGATIVE_INFINITY;
            const bSort = b.sortValue ?? Number.NEGATIVE_INFINITY;
            if (aSort !== bSort) return bSort - aSort;
            return (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0);
        });
    }, [selectedFamily, dedupedEntries]);
    const renderedEntries = useMemo(
        () => (compact && !compactExpanded ? visibleEntries.slice(0, compactPreviewCount) : visibleEntries),
        [compact, compactExpanded, visibleEntries],
    );

    if (dedupedEntries.length === 0) {
        return <>{emptyState ?? <div className="text-sm text-[color:var(--wf-text-dim)]">No source data available.</div>}</>;
    }

    const activeMeta = FAMILY_META[selectedFamily];
    const layoutDensity = compact ? "gap-0" : "gap-0";
    const rowPadding = compact ? "px-0 py-0" : "px-0 py-0";
    const titleClassName = compact ? "text-sm" : "text-[15px]";
    const subtitleClassName = compact ? "text-[11px]" : "text-xs";

    return (
        <div
            className={joinClasses(
                compact
                    ? "overflow-hidden"
                    : "overflow-hidden rounded-[26px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] backdrop-blur-sm",
                className,
            )}
        >
            <div className={joinClasses(compact ? "pb-2" : "border-b border-[color:var(--wf-border-subtle)] px-3 py-3 sm:px-4")}>
                <div className="flex flex-wrap items-center gap-2">
                    {availableFamilies.map((family) => {
                        const meta = FAMILY_META[family];
                        const count = countsByFamily.get(family) ?? 0;
                        const active = family === selectedFamily;
                        return (
                            <button
                                key={family}
                                type="button"
                                onClick={() => setActiveFamily(family)}
                                className={joinClasses(
                                    compact
                                        ? "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] transition-all duration-200"
                                        : "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] transition-all duration-200",
                                    active ? meta.pillActiveClassName : meta.pillIdleClassName,
                                )}
                            >
                                <span>{meta.label}</span>
                                <span className={joinClasses("rounded-full px-1.5 py-0.5 text-[10px]", active ? "bg-black/10" : "bg-white/5")}>{count}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className={joinClasses("relative", activeMeta.accentClassName)}>
                {!compact ? <div className={joinClasses("absolute inset-x-0 top-0 h-16 bg-gradient-to-b", activeMeta.accentClassName)} /> : null}
                <div className={joinClasses("relative", compact ? "px-2.5 py-1.5" : "px-3 py-2.5 sm:px-4")}>
                    <div className={joinClasses("flex items-center justify-between gap-3", compact ? "mb-1" : "mb-2")}>
                        <div className={joinClasses("font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-muted)]", compact ? "text-[10px]" : "text-[11px]")}>
                            {selectedFamily === "all" ? "Sources" : activeMeta.label}
                        </div>
                        <div className={joinClasses("text-[color:var(--wf-text-dim)]", compact ? "text-[10px]" : "text-[11px]")}>
                            {visibleEntries.length}
                        </div>
                    </div>
                    {visibleEntries.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-4 py-6 text-sm text-[color:var(--wf-text-dim)]">
                            No {activeMeta.emptyLabel} available.
                        </div>
                    ) : (
                        <div className={joinClasses(compact ? "" : "overflow-y-auto pr-1", compact ? undefined : maxHeightClassName)}>
                            <div className={joinClasses("flex flex-col", layoutDensity)}>
                                {renderedEntries.map((entry) => {
                                    const thumbProps = resolveSourceEntryThumbProps(entry);
                                    return (
                                    <div
                                        key={entry.id}
                                        className={joinClasses(
                                            compact
                                                ? "border-b border-[color:var(--wf-border-subtle)] py-2 last:border-b-0"
                                                : "border-b border-[color:var(--wf-border-subtle)] py-3.5 last:border-b-0",
                                            rowPadding,
                                        )}
                                    >
                                        {compact ? (
                                            <div className="space-y-1.5">
                                                {selectedFamily === "all" ? (
                                                    <div className="mb-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                                        {FAMILY_META[entry.family].label}
                                                    </div>
                                                ) : null}
                                                <div className="flex min-w-0 items-start gap-2">
                                                    {thumbProps ? <CatalogThumb {...thumbProps} size="xs" className="mt-0.5" /> : null}
                                                    <div className="min-w-0 flex-1">
                                                        {entry.href ? (
                                                            <a
                                                                href={entry.href}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className={joinClasses(
                                                                    "block min-w-0 break-words font-medium leading-snug text-[color:var(--wf-text-strong)] transition-colors hover:text-cyan-200 hover:underline",
                                                                    titleClassName,
                                                                )}
                                                            >
                                                                {entry.title}
                                                            </a>
                                                        ) : (
                                                            <div className={joinClasses("min-w-0 break-words font-medium leading-snug text-[color:var(--wf-text-strong)]", titleClassName)}>
                                                                {entry.title}
                                                            </div>
                                                        )}
                                                        {entry.subtitle ? (
                                                            <div className="mt-0.5 leading-snug text-[11px] text-[color:var(--wf-text-dim)]">
                                                                {entry.subtitle}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                </div>
                                                {entry.badges?.length || entry.meta ? (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {entry.badges?.map((badge, index) => (
                                                            <span
                                                                key={`${entry.id}-badge-${index}`}
                                                                title={badge.title}
                                                                className={joinClasses(
                                                                    "rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em]",
                                                                    BADGE_TONE_CLASSNAMES[badge.tone ?? "neutral"],
                                                                )}
                                                            >
                                                                {badge.label}
                                                            </span>
                                                        ))}
                                                        {entry.meta ? (
                                                            <span className="rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-1.5 py-0.5 font-mono text-[9px] text-[color:var(--wf-text)]">
                                                                {entry.meta}
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                ) : null}
                                            </div>
                                        ) : (
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                                <div className="min-w-0 flex-1">
                                                    {selectedFamily === "all" ? (
                                                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                                            {FAMILY_META[entry.family].label}
                                                        </div>
                                                    ) : null}
                                                    <div className="flex min-w-0 items-start gap-2">
                                                        {thumbProps ? <CatalogThumb {...thumbProps} size="xs" className="mt-0.5" /> : null}
                                                        <div className="min-w-0 flex-1">
                                                            {entry.href ? (
                                                                <a
                                                                    href={entry.href}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className={joinClasses(
                                                                        "block min-w-0 font-medium text-[color:var(--wf-text-strong)] transition-colors hover:text-cyan-200 hover:underline",
                                                                        titleClassName,
                                                                    )}
                                                                >
                                                                    {entry.title}
                                                                </a>
                                                            ) : (
                                                                <div className={joinClasses("min-w-0 font-medium text-[color:var(--wf-text-strong)]", titleClassName)}>{entry.title}</div>
                                                            )}
                                                            {entry.subtitle ? <div className={joinClasses("mt-1 max-w-[52ch] leading-relaxed text-[color:var(--wf-text-muted)]", subtitleClassName)}>{entry.subtitle}</div> : null}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                                                    {entry.badges?.map((badge, index) => (
                                                        <span
                                                            key={`${entry.id}-badge-${index}`}
                                                            title={badge.title}
                                                            className={joinClasses(
                                                                "rounded-full border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]",
                                                                BADGE_TONE_CLASSNAMES[badge.tone ?? "neutral"],
                                                            )}
                                                        >
                                                            {badge.label}
                                                        </span>
                                                    ))}
                                                    {entry.meta ? (
                                                        <span className="rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-1 font-mono text-[10px] text-[color:var(--wf-text)]">
                                                            {entry.meta}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    );
                                })}
                            </div>
                            {compact && visibleEntries.length > compactPreviewCount ? (
                                <div className="border-t border-[color:var(--wf-border-subtle)] pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setCompactExpanded((value) => !value)}
                                        className="inline-flex items-center rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-text)] transition hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)]"
                                    >
                                        {compactExpanded
                                            ? "Show Less"
                                            : `Show ${visibleEntries.length - compactPreviewCount} More`}
                                    </button>
                                </div>
                            ) : null}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
