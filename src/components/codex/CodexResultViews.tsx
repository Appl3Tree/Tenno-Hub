import {
    forwardRef,
    memo,
    useCallback,
    useEffect,
    useImperativeHandle,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from "react";
import type { CodexGroupChildItem, CodexResultRow } from "../../domain/codex/codexEngine";
import {
    CODEX_CATEGORIES,
    isCodexGoalCandidate,
    type CodexCategoryKey,
    type CodexCategoryMeta,
    type CodexIndexEntry,
    type CodexItemOwnershipStatus,
    type CodexViewMode,
} from "../../domain/codex/codexTypes";
import { CollectionScrollSurface } from "../collection/CollectionLedgerShell";
import { CatalogThumb } from "../media/CatalogThumb";

const CATEGORY_BY_KEY = new Map<CodexCategoryKey, CodexCategoryMeta>(
    CODEX_CATEGORIES.map((c) => [c.key, c]),
);

function getActiveScroller(scrollport: HTMLDivElement | null): HTMLElement | null {
    if (!scrollport) return null;
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
        const isDesktopViewportLedger = window.matchMedia("(min-width: 1024px)").matches;
        if (!isDesktopViewportLedger) {
            const outerMain = scrollport.closest("main");
            if (outerMain instanceof HTMLElement) return outerMain;
        }
    }
    return scrollport;
}

function findInspectButtonByCid(root: ParentNode, cid: string): HTMLElement | null {
    const candidates = root.querySelectorAll<HTMLElement>("[data-codex-cid]");
    for (let i = 0; i < candidates.length; i += 1) {
        const node = candidates[i];
        if (node && node.getAttribute("data-codex-cid") === cid) {
            return node;
        }
    }
    return null;
}

function sanitizeReadableText(raw: string | null | undefined): string {
    if (!raw) return "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("/Lotus/") || trimmed.includes("/Types/")) return "";
    return trimmed;
}

function formatCategoryTypeLabel(entry: CodexIndexEntry): string {
    const catMeta = CATEGORY_BY_KEY.get(entry.cat);
    const baseLabel = catMeta?.shortLabel ?? "Collectible";
    const sub = sanitizeReadableText(entry.subcat) || sanitizeReadableText(entry.subtitle);
    if (!sub || sub.toLowerCase() === baseLabel.toLowerCase() || sub.toLowerCase() === (catMeta?.label.toLowerCase() ?? "")) {
        return catMeta?.label ?? baseLabel;
    }
    return `${baseLabel} · ${sub}`;
}

function formatReleaseBadgeLabel(entry: Pick<CodexIndexEntry, "prec" | "relLabel">): string {
    if (entry.prec === "unverified") return "Release unverified";
    const clean = sanitizeReadableText(entry.relLabel);
    if (entry.prec === "interval") {
        if (!clean || clean.toLowerCase() === "unverified") return "Bounded interval";
        return clean.toLowerCase().startsWith("bounded") ? clean : `Bounded: ${clean}`;
    }
    return clean || "Release unverified";
}

function PrimeStatusBadge({
    entry,
    isPrimeResurgence,
}: {
    entry: Pick<CodexIndexEntry, "primeState">;
    isPrimeResurgence: boolean;
}) {
    if (isPrimeResurgence) {
        return (
            <span
                title="Vaulted Prime currently obtainable through Varzia's active Prime Resurgence"
                className="rounded-md border border-[color:var(--wf-accent-gold)]/55 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]"
            >
                Prime · Resurgence
            </span>
        );
    }
    if (entry.primeState === 1) {
        return (
            <span className="rounded-md border border-[color:var(--wf-accent-gold)]/40 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-gold)]">
                Prime
            </span>
        );
    }
    if (entry.primeState === 2) {
        return (
            <span className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)]">
                Vaulted Prime
            </span>
        );
    }
    return null;
}

function OwnershipBadges({ ownership, quantity, foundryQuantity }: Pick<CodexGroupChildItem, "ownership" | "quantity" | "foundryQuantity">) {
    const foundryBadge = foundryQuantity > 0 ? (
        <span className="inline-flex items-center rounded-md border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--wf-info)]">
            {foundryQuantity > 1 ? `${foundryQuantity.toLocaleString()} in Foundry` : "In Foundry"}
        </span>
    ) : null;
    if (ownership === "foundry") return foundryBadge;
    if (ownership === "owned") {
        return (
            <>
                <span className="inline-flex items-center rounded-md border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[color:var(--wf-success)]">
                    {quantity > 1 ? `Owned ×${quantity.toLocaleString()}` : "Owned"}
                </span>
                {foundryBadge}
            </>
        );
    }
    if (ownership === "missing") {
        return (
            <span className="inline-flex items-center rounded-md border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-warning)]">
                Missing
            </span>
        );
    }
    if (ownership === "untracked") {
        return (
            <span className="inline-flex items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[11px] text-[color:var(--wf-text-dim)]">
                Untracked
            </span>
        );
    }
    return (
        <span className="inline-flex items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
            Unknown
        </span>
    );
}

function ReleaseBadge({ entry }: { entry: CodexIndexEntry }) {
    const label = formatReleaseBadgeLabel(entry);
    const tooltip = entry.relDate ? `${label} (${entry.relDate})` : label;

    if (entry.prec === "unverified") {
        return (
            <span
                title={tooltip}
                className="inline-flex max-w-full truncate rounded-md border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[11px] text-[color:var(--wf-text-dim)]"
            >
                {label}
            </span>
        );
    }
    if (entry.prec === "interval") {
        return (
            <span
                title={tooltip}
                className="inline-flex max-w-full truncate rounded-md border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-warning)]"
            >
                {label}
            </span>
        );
    }
    return (
        <span
            title={tooltip}
            className="inline-flex max-w-full truncate rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-text)]"
        >
            {label}
        </span>
    );
}

function EntitySelectionCheckbox({
    entry,
    ownership,
    inGoals,
    isContextOnlyParent,
    checked,
    layoutMode = "list",
    onToggle,
}: {
    entry: CodexIndexEntry;
    ownership: CodexItemOwnershipStatus;
    inGoals: boolean;
    isContextOnlyParent?: boolean;
    checked: boolean;
    layoutMode?: "list" | "grid";
    onToggle: (cid: string, shiftKey: boolean) => void;
}) {
    const lastShiftKeyRef = useRef(false);

    if (isContextOnlyParent || !entry.goalEligible || ownership === "untracked" || ownership === "foundry") {
        if (layoutMode === "grid") return null;
        return (
            <span
                aria-hidden="true"
                title={ownership === "foundry" ? `${entry.name} is already in Foundry` : "Not tracked as a Farming Goal"}
                className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center text-[color:var(--wf-border-strong)] select-none"
            >
                <span className="h-1.5 w-1.5 rounded-full bg-current opacity-55" />
            </span>
        );
    }

    if (inGoals) {
        return (
            <span
                aria-hidden="true"
                title={`${entry.name} is already in active Goals`}
                className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center"
            >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]">
                    <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4">
                        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                </span>
            </span>
        );
    }

    if (ownership === "owned") {
        if (layoutMode === "grid") return null;
        return (
            <span
                aria-hidden="true"
                title={`${entry.name} is already owned`}
                className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 items-center justify-center"
            >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]">
                    <svg className="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                </span>
            </span>
        );
    }

    const reason = `${checked ? "Deselect" : "Select"} ${entry.name} for bulk goals preview (Shift+Click for range)`;

    return (
        <label
            title={reason}
            className="relative inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[color:var(--wf-hover)]"
        >
            <input
                type="checkbox"
                checked={checked}
                onPointerDown={(e) => {
                    lastShiftKeyRef.current = e.shiftKey;
                }}
                onKeyDown={(e) => {
                    if (e.key === " ") {
                        lastShiftKeyRef.current = e.shiftKey;
                    }
                }}
                onChange={() => {
                    const shift = lastShiftKeyRef.current;
                    lastShiftKeyRef.current = false;
                    onToggle(entry.cid, shift);
                }}
                aria-label={`Select ${entry.name} for bulk goals preview`}
                className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
            />
            <span
                aria-hidden="true"
                className={[
                    "pointer-events-none inline-flex h-4 w-4 items-center justify-center rounded border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--wf-focus-ring)]",
                    checked
                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                        : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-transparent hover:border-[color:var(--wf-accent-border)]",
                ].join(" ")}
            >
                <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4">
                    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </span>
        </label>
    );
}

function GroupChildRow({
    child,
    isChecked,
    onToggleSelectCid,
    onInspectEntry,
    onAddGoal,
    eager = false,
}: {
    child: CodexGroupChildItem;
    isChecked: boolean;
    onToggleSelectCid: (cid: string, shiftKey: boolean) => void;
    onInspectEntry: (entry: CodexIndexEntry) => void;
    onAddGoal: (entry: CodexIndexEntry) => void;
    eager?: boolean;
}) {
    const { entry, ownership, quantity, foundryQuantity, isMastered, inGoals, isPrimeResurgence } = child;

    return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-2">
                <EntitySelectionCheckbox
                    entry={entry}
                    ownership={ownership}
                    inGoals={inGoals}
                    checked={isChecked}
                    layoutMode="list"
                    onToggle={onToggleSelectCid}
                />
                <CatalogThumb
                    catalogId={entry.cid}
                    name={entry.name}
                    size="xs"
                    eager={eager}
                />
                <div className="min-w-0 flex-1">
                    <button
                        type="button"
                        onClick={() => onInspectEntry(entry)}
                        className="block max-w-full truncate text-left text-xs font-semibold text-[color:var(--wf-text-strong)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        {entry.name}
                    </button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <PrimeStatusBadge entry={entry} isPrimeResurgence={isPrimeResurgence} />
                        <ReleaseBadge entry={entry} />
                        <OwnershipBadges ownership={ownership} quantity={quantity} foundryQuantity={foundryQuantity} />
                        {entry.ownMode === "equipment_mastery" && isMastered ? (
                            <span className="rounded-md border border-[color:var(--wf-accent-teal)]/35 bg-[color:var(--wf-accent-teal)]/12 px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-accent-teal)]">
                                Mastered
                            </span>
                        ) : null}
                    </div>
                </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
                {entry.goalEligible ? (
                    inGoals && foundryQuantity === 0 ? (
                        <span className="inline-flex min-h-11 sm:min-h-7 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 text-[11px] font-medium text-[color:var(--wf-accent-text)]">
                            In Goals
                        </span>
                    ) : !inGoals && isCodexGoalCandidate(ownership) ? (
                        <button
                            type="button"
                            onClick={() => onAddGoal(entry)}
                            aria-label={`Add ${entry.name} to Goals`}
                            className="inline-flex min-h-11 sm:min-h-7 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 text-[11px] font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            + Goal
                        </button>
                    ) : null
                ) : null}
                <button
                    type="button"
                    data-codex-cid={entry.cid}
                    onClick={() => onInspectEntry(entry)}
                    aria-label={`Inspect ${entry.name}`}
                    className="inline-flex min-h-11 sm:min-h-7 items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-[11px] font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    Inspect
                </button>
            </div>
        </div>
    );
}

const CodexGridCard = memo(function CodexGridCard({
    row,
    isChecked,
    isGroupExpanded,
    selectedChildSignature,
    onToggleExpandGroup,
    onToggleSelectCid,
    onInspectEntry,
    onAddGoal,
    eager = false,
}: {
    row: CodexResultRow;
    isChecked: boolean;
    isGroupExpanded: boolean;
    selectedChildSignature: string;
    onToggleExpandGroup: (groupKey: string) => void;
    onToggleSelectCid: (cid: string, shiftKey: boolean) => void;
    onInspectEntry: (entry: CodexIndexEntry) => void;
    onAddGoal: (entry: CodexIndexEntry) => void;
    eager?: boolean;
}) {
    const {
        entry,
        ownership,
        quantity,
        foundryQuantity,
        isMastered,
        inGoals,
        isPrimeResurgence,
        isContextOnlyParent,
        groupChildren,
    } = row;
    const typeLabel = formatCategoryTypeLabel(entry);
    const childrenList = groupChildren ?? [];
    const shownChildren = isGroupExpanded ? childrenList : childrenList.slice(0, 3);
    const hiddenChildrenCount = Math.max(0, childrenList.length - shownChildren.length);
    const selectedChildSet = useMemo(
        () => (selectedChildSignature ? new Set(selectedChildSignature.split("|")) : null),
        [selectedChildSignature],
    );

    if (isContextOnlyParent) {
        return (
            <article className="flex min-w-0 flex-col justify-between rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]/80 p-3">
                <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-[color:var(--wf-text-muted)]">
                            {entry.groupLabel || entry.name} family
                        </span>
                        <span className="rounded-md border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-dim)]">
                            Parent filtered out
                        </span>
                    </div>
                    {childrenList.length > 0 ? (
                        <div className="mt-2.5 space-y-1.5">
                            <div className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">
                                Matched related items ({childrenList.length})
                            </div>
                            {shownChildren.map((child) => (
                                <GroupChildRow
                                    key={child.entry.cid}
                                    child={child}
                                    isChecked={Boolean(selectedChildSet?.has(child.entry.cid))}
                                    onToggleSelectCid={onToggleSelectCid}
                                    onInspectEntry={onInspectEntry}
                                    onAddGoal={onAddGoal}
                                    eager={eager}
                                />
                            ))}
                            {hiddenChildrenCount > 0 ? (
                                <button
                                    type="button"
                                    onClick={() => onToggleExpandGroup(entry.groupKey)}
                                    className="min-h-11 sm:min-h-7 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Show {hiddenChildrenCount} more related {hiddenChildrenCount === 1 ? "item" : "items"}
                                </button>
                            ) : isGroupExpanded && childrenList.length > 3 ? (
                                <button
                                    type="button"
                                    onClick={() => onToggleExpandGroup(entry.groupKey)}
                                    className="min-h-11 sm:min-h-7 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Collapse related items
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </article>
        );
    }

    return (
        <article
            className={[
                "flex min-w-0 flex-col justify-between rounded-2xl border p-3 transition-colors",
                isChecked
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)]/35"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)]",
            ].join(" ")}
        >
            <div>
                <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-hidden="true"
                            onClick={() => onInspectEntry(entry)}
                            className="shrink-0 rounded-xl focus:outline-none"
                        >
                            <CatalogThumb
                                catalogId={entry.cid}
                                name={entry.name}
                                size="lg"
                                eager={eager}
                            />
                        </button>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <PrimeStatusBadge entry={entry} isPrimeResurgence={isPrimeResurgence} />
                                {entry.mr !== null && entry.mr > 0 ? (
                                    <span className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                        MR {entry.mr}
                                    </span>
                                ) : null}
                            </div>
                            <h3 className="mt-0.5 min-w-0">
                                <button
                                    type="button"
                                    onClick={() => onInspectEntry(entry)}
                                    className="line-clamp-2 text-left text-sm font-semibold leading-snug text-[color:var(--wf-text-strong)] transition-colors hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {entry.name}
                                </button>
                            </h3>
                            <p className="mt-0.5 truncate text-xs text-[color:var(--wf-text-muted)]">
                                {typeLabel}
                            </p>
                        </div>
                    </div>

                    <EntitySelectionCheckbox
                        entry={entry}
                        ownership={ownership}
                        inGoals={inGoals}
                        checked={isChecked}
                        layoutMode="grid"
                        onToggle={onToggleSelectCid}
                    />
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <ReleaseBadge entry={entry} />
                    <OwnershipBadges ownership={ownership} quantity={quantity} foundryQuantity={foundryQuantity} />
                    {entry.ownMode === "equipment_mastery" && isMastered ? (
                        <span className="inline-flex items-center rounded-md border border-[color:var(--wf-accent-teal)]/35 bg-[color:var(--wf-accent-teal)]/12 px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-teal)]">
                            Mastered
                        </span>
                    ) : null}
                    {inGoals && foundryQuantity === 0 ? (
                        <span className="inline-flex items-center rounded-md border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-text)]">
                            In Goals
                        </span>
                    ) : null}
                </div>

                {childrenList.length > 0 ? (
                    <div className="mt-3 space-y-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                        <div className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">
                            Matched related items ({childrenList.length})
                        </div>
                        {shownChildren.map((child) => (
                            <GroupChildRow
                                key={child.entry.cid}
                                child={child}
                                isChecked={Boolean(selectedChildSet?.has(child.entry.cid))}
                                onToggleSelectCid={onToggleSelectCid}
                                onInspectEntry={onInspectEntry}
                                onAddGoal={onAddGoal}
                            />
                        ))}
                        {hiddenChildrenCount > 0 ? (
                            <button
                                type="button"
                                onClick={() => onToggleExpandGroup(entry.groupKey)}
                                className="min-h-11 sm:min-h-7 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Show {hiddenChildrenCount} more related {hiddenChildrenCount === 1 ? "item" : "items"}
                            </button>
                        ) : isGroupExpanded && childrenList.length > 3 ? (
                            <button
                                type="button"
                                onClick={() => onToggleExpandGroup(entry.groupKey)}
                                className="min-h-11 sm:min-h-7 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Collapse related items
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </div>

            <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                {entry.goalEligible && !inGoals && isCodexGoalCandidate(ownership) ? (
                    <button
                        type="button"
                        onClick={() => onAddGoal(entry)}
                        aria-label={`Add ${entry.name} to Goals`}
                        className="inline-flex min-h-11 sm:min-h-8 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        + Goal
                    </button>
                ) : null}
                <button
                    type="button"
                    data-codex-cid={entry.cid}
                    onClick={() => onInspectEntry(entry)}
                    aria-label={`Inspect ${entry.name} in Codex Dossier`}
                    className="inline-flex min-h-11 sm:min-h-8 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    Inspect
                </button>
            </div>
        </article>
    );
});

const CodexListRow = memo(function CodexListRow({
    row,
    isChecked,
    isGroupExpanded,
    selectedChildSignature,
    onToggleExpandGroup,
    onToggleSelectCid,
    onInspectEntry,
    onAddGoal,
    eager = false,
}: {
    row: CodexResultRow;
    isChecked: boolean;
    isGroupExpanded: boolean;
    selectedChildSignature: string;
    onToggleExpandGroup: (groupKey: string) => void;
    onToggleSelectCid: (cid: string, shiftKey: boolean) => void;
    onInspectEntry: (entry: CodexIndexEntry) => void;
    onAddGoal: (entry: CodexIndexEntry) => void;
    eager?: boolean;
}) {
    const {
        entry,
        ownership,
        quantity,
        foundryQuantity,
        isMastered,
        inGoals,
        isPrimeResurgence,
        isContextOnlyParent,
        groupChildren,
    } = row;
    const typeLabel = formatCategoryTypeLabel(entry);
    const childrenList = groupChildren ?? [];
    const shownChildren = isGroupExpanded ? childrenList : childrenList.slice(0, 3);
    const hiddenChildrenCount = Math.max(0, childrenList.length - shownChildren.length);
    const selectedChildSet = useMemo(
        () => (selectedChildSignature ? new Set(selectedChildSignature.split("|")) : null),
        [selectedChildSignature],
    );

    if (isContextOnlyParent) {
        return (
            <article className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]/80 px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[color:var(--wf-text-muted)]">
                        {entry.groupLabel || entry.name} family
                    </span>
                    <span className="rounded-md border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-dim)]">
                        Parent filtered out · {childrenList.length} matched related {childrenList.length === 1 ? "item" : "items"}
                    </span>
                </div>
                {childrenList.length > 0 ? (
                    <div className="mt-2 space-y-1.5 sm:pl-4">
                        {shownChildren.map((child) => (
                            <GroupChildRow
                                key={child.entry.cid}
                                child={child}
                                isChecked={Boolean(selectedChildSet?.has(child.entry.cid))}
                                onToggleSelectCid={onToggleSelectCid}
                                onInspectEntry={onInspectEntry}
                                onAddGoal={onAddGoal}
                                eager={eager}
                            />
                        ))}
                        {hiddenChildrenCount > 0 ? (
                            <button
                                type="button"
                                onClick={() => onToggleExpandGroup(entry.groupKey)}
                                className="min-h-11 sm:min-h-7 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Show {hiddenChildrenCount} more related {hiddenChildrenCount === 1 ? "item" : "items"}
                            </button>
                        ) : isGroupExpanded && childrenList.length > 3 ? (
                            <button
                                type="button"
                                onClick={() => onToggleExpandGroup(entry.groupKey)}
                                className="min-h-11 sm:min-h-7 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Collapse related items
                            </button>
                        ) : null}
                    </div>
                ) : null}
            </article>
        );
    }

    return (
        <article
            className={[
                "rounded-xl border px-3 py-2 transition-colors",
                isChecked
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)]/35"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)]",
            ].join(" ")}
        >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <EntitySelectionCheckbox
                        entry={entry}
                        ownership={ownership}
                        inGoals={inGoals}
                        checked={isChecked}
                        layoutMode="list"
                        onToggle={onToggleSelectCid}
                    />
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-hidden="true"
                        onClick={() => onInspectEntry(entry)}
                        className="shrink-0 rounded-lg focus:outline-none"
                    >
                        <CatalogThumb
                            catalogId={entry.cid}
                            name={entry.name}
                            size="md"
                            eager={eager}
                        />
                    </button>

                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => onInspectEntry(entry)}
                                className="max-w-full truncate text-left text-sm font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                {entry.name}
                            </button>
                            <PrimeStatusBadge entry={entry} isPrimeResurgence={isPrimeResurgence} />
                            {entry.mr !== null && entry.mr > 0 ? (
                                <span className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                    MR {entry.mr}
                                </span>
                            ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[color:var(--wf-text-muted)]">
                            <span className="truncate">{typeLabel}</span>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pl-12 sm:justify-end sm:pl-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <ReleaseBadge entry={entry} />
                        <OwnershipBadges ownership={ownership} quantity={quantity} foundryQuantity={foundryQuantity} />
                        {entry.ownMode === "equipment_mastery" && isMastered ? (
                            <span className="inline-flex items-center rounded-md border border-[color:var(--wf-accent-teal)]/35 bg-[color:var(--wf-accent-teal)]/12 px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-accent-teal)]">
                                Mastered
                            </span>
                        ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                        {inGoals && foundryQuantity === 0 ? (
                            <span className="inline-flex min-h-11 sm:min-h-8 items-center rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-accent-text)]">
                                In Goals
                            </span>
                        ) : entry.goalEligible && !inGoals && isCodexGoalCandidate(ownership) ? (
                            <button
                                type="button"
                                onClick={() => onAddGoal(entry)}
                                aria-label={`Add ${entry.name} to Goals`}
                                className="inline-flex min-h-11 sm:min-h-8 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-accent-border)] hover:text-[color:var(--wf-accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                + Goal
                            </button>
                        ) : null}
                        <button
                            type="button"
                            data-codex-cid={entry.cid}
                            onClick={() => onInspectEntry(entry)}
                            aria-label={`Inspect ${entry.name} in Codex Dossier`}
                            className="inline-flex min-h-11 sm:min-h-8 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Inspect
                        </button>
                    </div>
                </div>
            </div>

            {childrenList.length > 0 ? (
                <div className="mt-2.5 space-y-1.5 border-t border-[color:var(--wf-border-subtle)] pt-2 sm:pl-9">
                    <div className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">
                        Matched related items ({childrenList.length})
                    </div>
                    {shownChildren.map((child) => (
                        <GroupChildRow
                            key={child.entry.cid}
                            child={child}
                            isChecked={Boolean(selectedChildSet?.has(child.entry.cid))}
                            onToggleSelectCid={onToggleSelectCid}
                            onInspectEntry={onInspectEntry}
                            onAddGoal={onAddGoal}
                        />
                    ))}
                    {hiddenChildrenCount > 0 ? (
                        <button
                            type="button"
                            onClick={() => onToggleExpandGroup(entry.groupKey)}
                            className="min-h-11 sm:min-h-7 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Show {hiddenChildrenCount} more related {hiddenChildrenCount === 1 ? "item" : "items"}
                        </button>
                    ) : isGroupExpanded && childrenList.length > 3 ? (
                        <button
                            type="button"
                            onClick={() => onToggleExpandGroup(entry.groupKey)}
                            className="min-h-11 sm:min-h-7 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Collapse related items
                        </button>
                    ) : null}
                </div>
            ) : null}
        </article>
    );
});

function buildSelectedChildSignature(
    children: readonly CodexGroupChildItem[] | undefined,
    selectedCids: ReadonlySet<string>,
): string {
    if (!children || children.length === 0 || selectedCids.size === 0) return "";
    let sig = "";
    for (let i = 0; i < children.length; i += 1) {
        const cid = children[i]!.entry.cid;
        if (selectedCids.has(cid)) {
            sig = sig ? `${sig}|${cid}` : cid;
        }
    }
    return sig;
}

type VirtualDisplayRow =
    | {
          kind: "unverified_divider";
          key: string;
          verifiedCount: number;
          unverifiedCount: number;
      }
    | {
          kind: "grid_row";
          key: string;
          items: CodexResultRow[];
      }
    | {
          kind: "list_row";
          key: string;
          item: CodexResultRow;
      };

function estimateDisplayRowHeight(
    vrow: VirtualDisplayRow,
    columnCount: number,
    expandedGroupKeys: ReadonlySet<string>,
): number {
    if (vrow.kind === "unverified_divider") return 68;
    if (vrow.kind === "list_row") {
        const children = vrow.item.groupChildren ?? [];
        const shownCount = expandedGroupKeys.has(vrow.item.entry.groupKey)
            ? children.length
            : Math.min(children.length, 3);
        const base = vrow.item.isContextOnlyParent ? 44 : columnCount <= 1 ? 104 : 68;
        return children.length === 0 ? base : base + 34 + shownCount * 58;
    }
    let maxChildren = 0;
    for (const item of vrow.items) {
        const children = item.groupChildren ?? [];
        const shownCount = expandedGroupKeys.has(item.entry.groupKey)
            ? children.length
            : Math.min(children.length, 3);
        if (shownCount > maxChildren) maxChildren = shownCount;
    }
    return maxChildren === 0 ? 196 : 228 + maxChildren * 62;
}

function findIndexForOffset(offsets: Float64Array, targetY: number): number {
    const len = offsets.length;
    if (len <= 1 || targetY <= 0) return 0;
    let lo = 0;
    let hi = len - 2;
    while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const rowStart = offsets[mid]!;
        const rowEnd = offsets[mid + 1]!;
        if (targetY < rowStart) {
            hi = mid - 1;
        } else if (targetY >= rowEnd) {
            lo = mid + 1;
        } else {
            return mid;
        }
    }
    return Math.min(len - 2, Math.max(0, lo));
}

export interface CodexResultViewsHandle {
    getScrollTop: () => number;
    resetScrollTop: () => void;
    restoreScrollAndFocus: (scrollTop: number, focusedCid: string | null) => void;
}

export interface CodexResultViewsProps {
    rows: readonly CodexResultRow[];
    viewMode: CodexViewMode;
    verifiedChronologyCount: number;
    unverifiedChronologyCount: number;
    selectedCids: ReadonlySet<string>;
    hasFloatingSelectionBar?: boolean;
    onToggleSelectCid: (cid: string, shiftKey: boolean) => void;
    onInspectEntry: (entry: CodexIndexEntry) => void;
    onAddGoal: (entry: CodexIndexEntry) => void;
    onScrollPositionChange?: (scrollTop: number) => void;
    onVisibleMissingCidsChange?: (visibleMissingCids: string[]) => void;
    onVisibleSelectableCidsChange?: (visibleSelectableCids: string[]) => void;
    topContent?: ReactNode;
    emptyOrStatusContent?: ReactNode;
}

const ROW_GAP_PX = 10;
const OVERSCAN_ROWS = 6;

export const CodexResultViews = forwardRef<CodexResultViewsHandle, CodexResultViewsProps>(
    function CodexResultViews(
        {
            rows,
            viewMode,
            verifiedChronologyCount,
            unverifiedChronologyCount,
            selectedCids,
            hasFloatingSelectionBar = false,
            onToggleSelectCid,
            onInspectEntry,
            onAddGoal,
            onScrollPositionChange,
            onVisibleMissingCidsChange,
            onVisibleSelectableCidsChange,
            topContent,
            emptyOrStatusContent,
        },
        ref,
    ) {
        const scrollportRef = useRef<HTMLDivElement | null>(null);
        const contentRef = useRef<HTMLDivElement | null>(null);
        const rowsAnchorRef = useRef<HTMLDivElement | null>(null);
        const [containerWidth, setContainerWidth] = useState<number>(() =>
            typeof window !== "undefined" ? Math.min(1280, window.innerWidth - 48) : 1200,
        );
        const [expandedGroupKeys, setExpandedGroupKeys] = useState<Set<string>>(() => new Set());
        const [measuredHeights, setMeasuredHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
        const rowResizeObserverRef = useRef<ResizeObserver | null>(null);
        const observedElementKeysRef = useRef<WeakMap<Element, string>>(new WeakMap());

        const columnCount = useMemo(() => {
            if (viewMode === "list") return containerWidth < 640 ? 1 : 2;
            if (containerWidth < 520) return 1;
            if (containerWidth < 860) return 2;
            if (containerWidth < 1220) return 3;
            return 4;
        }, [containerWidth, viewMode]);

        const onToggleExpandGroup = useCallback((groupKey: string) => {
            setExpandedGroupKeys((prev) => {
                const next = new Set(prev);
                if (next.has(groupKey)) next.delete(groupKey);
                else next.add(groupKey);
                return next;
            });
        }, []);

        const displayRows = useMemo<VirtualDisplayRow[]>(() => {
            if (rows.length === 0) return [];
            const out: VirtualDisplayRow[] = [];
            let insertedDivider = false;

            if (viewMode === "list") {
                for (let i = 0; i < rows.length; i += 1) {
                    const r = rows[i]!;
                    if (!insertedDivider && r.inUnverifiedChronologySection) {
                        insertedDivider = true;
                        out.push({
                            kind: "unverified_divider",
                            key: "__unverified_chronology_divider__",
                            verifiedCount: verifiedChronologyCount,
                            unverifiedCount: unverifiedChronologyCount,
                        });
                    }
                    out.push({
                        kind: "list_row",
                        key: `list:${r.isContextOnlyParent ? "ctx:" : ""}${r.entry.cid}`,
                        item: r,
                    });
                }
                return out;
            }

            let chunk: CodexResultRow[] = [];
            const flushChunk = () => {
                if (chunk.length === 0) return;
                const first = chunk[0]!;
                out.push({
                    kind: "grid_row",
                    key: `grid:${columnCount}:${first.isContextOnlyParent ? "ctx:" : ""}${first.entry.cid}`,
                    items: chunk,
                });
                chunk = [];
            };

            for (let i = 0; i < rows.length; i += 1) {
                const r = rows[i]!;
                if (!insertedDivider && r.inUnverifiedChronologySection) {
                    flushChunk();
                    insertedDivider = true;
                    out.push({
                        kind: "unverified_divider",
                        key: "__unverified_chronology_divider__",
                        verifiedCount: verifiedChronologyCount,
                        unverifiedCount: unverifiedChronologyCount,
                    });
                }
                chunk.push(r);
                if (chunk.length >= columnCount) {
                    flushChunk();
                }
            }
            flushChunk();
            return out;
        }, [rows, viewMode, columnCount, verifiedChronologyCount, unverifiedChronologyCount]);

        const { offsets, totalHeight } = useMemo(() => {
            const count = displayRows.length;
            const arr = new Float64Array(count + 1);
            let running = 0;
            for (let i = 0; i < count; i += 1) {
                arr[i] = running;
                const vrow = displayRows[i]!;
                const measured = measuredHeights.get(vrow.key);
                const h = measured ?? estimateDisplayRowHeight(vrow, columnCount, expandedGroupKeys);
                running += h + (i + 1 < count ? ROW_GAP_PX : 0);
            }
            arr[count] = running;
            return { offsets: arr, totalHeight: running };
        }, [displayRows, columnCount, expandedGroupKeys, measuredHeights]);

        const [windowSlice, setWindowSlice] = useState<{
            start: number;
            end: number;
            visibleStart: number;
            visibleEnd: number;
        }>(() => ({
            start: 0,
            end: 24,
            visibleStart: 0,
            visibleEnd: 12,
        }));

        const recomputeWindow = useCallback(() => {
            const scrollport = scrollportRef.current;
            const anchor = rowsAnchorRef.current;
            const count = displayRows.length;
            if (!scrollport || !anchor || count === 0) {
                setWindowSlice((prev) =>
                    prev.start === 0 && prev.end === 0 && prev.visibleStart === 0 && prev.visibleEnd === 0
                        ? prev
                        : { start: 0, end: 0, visibleStart: 0, visibleEnd: 0 },
                );
                return;
            }

            const activeScroller = getActiveScroller(scrollport) ?? scrollport;
            const viewportHeight = activeScroller.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 800);
            const scrollerRect = activeScroller.getBoundingClientRect();
            const anchorRect = anchor.getBoundingClientRect();
            const rowsTopInScroller = anchorRect.top - scrollerRect.top + activeScroller.scrollTop;
            const relTop = Math.max(0, activeScroller.scrollTop - rowsTopInScroller);
            const relBottom = Math.max(relTop, activeScroller.scrollTop + viewportHeight - rowsTopInScroller);

            const visibleStart = findIndexForOffset(offsets, relTop);
            const visibleEnd = Math.min(count, findIndexForOffset(offsets, relBottom) + 1);
            const start = Math.max(0, visibleStart - OVERSCAN_ROWS);
            const end = Math.min(count, visibleEnd + OVERSCAN_ROWS);

            setWindowSlice((prev) =>
                prev.start === start &&
                prev.end === end &&
                prev.visibleStart === visibleStart &&
                prev.visibleEnd === visibleEnd
                    ? prev
                    : { start, end, visibleStart, visibleEnd },
            );
        }, [displayRows.length, offsets, scrollportRef]);

        useEffect(() => {
            const scrollport = scrollportRef.current;
            const anchor = rowsAnchorRef.current;
            if (!scrollport) return;

            let rafId = 0;
            const schedule = () => {
                cancelAnimationFrame(rafId);
                rafId = requestAnimationFrame(() => {
                    if (anchor) {
                        const w = anchor.clientWidth;
                        if (w > 0) {
                            setContainerWidth((prev) => (Math.abs(prev - w) >= 2 ? w : prev));
                        }
                    }
                    recomputeWindow();
                });
            };

            const ro = new ResizeObserver(schedule);
            ro.observe(scrollport);
            if (anchor) ro.observe(anchor);
            if (contentRef.current) ro.observe(contentRef.current);

            const outerMain = scrollport.closest("main");
            const handleOuterScroll = () => {
                if (outerMain instanceof HTMLElement && getActiveScroller(scrollport) === outerMain) {
                    onScrollPositionChange?.(outerMain.scrollTop);
                }
                schedule();
            };

            if (outerMain) {
                outerMain.addEventListener("scroll", handleOuterScroll, { passive: true });
                ro.observe(outerMain);
            }
            window.addEventListener("resize", schedule);
            schedule();

            return () => {
                cancelAnimationFrame(rafId);
                ro.disconnect();
                if (outerMain) {
                    outerMain.removeEventListener("scroll", handleOuterScroll);
                }
                window.removeEventListener("resize", schedule);
            };
        }, [contentRef, onScrollPositionChange, recomputeWindow, scrollportRef]);

        useEffect(() => {
            if (typeof ResizeObserver === "undefined") return;
            let rafId = 0;
            const pendingUpdates = new Map<string, number>();

            const ro = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    const rowKey = observedElementKeysRef.current.get(entry.target);
                    if (!rowKey) continue;
                    const h = Math.ceil(entry.target.getBoundingClientRect().height);
                    if (h > 0) {
                        pendingUpdates.set(rowKey, h);
                    }
                }
                if (pendingUpdates.size > 0) {
                    cancelAnimationFrame(rafId);
                    rafId = requestAnimationFrame(() => {
                        setMeasuredHeights((prev) => {
                            let changed = false;
                            const next = new Map(prev);
                            for (const [k, h] of pendingUpdates) {
                                const cur = next.get(k);
                                if (cur === undefined || Math.abs(cur - h) > 1) {
                                    next.set(k, h);
                                    changed = true;
                                }
                            }
                            pendingUpdates.clear();
                            return changed ? next : prev;
                        });
                    });
                }
            });
            rowResizeObserverRef.current = ro;
            return () => {
                cancelAnimationFrame(rafId);
                ro.disconnect();
                rowResizeObserverRef.current = null;
            };
        }, []);

        const bindMeasuredRowRef = useCallback(
            (rowKey: string) => (el: HTMLDivElement | null) => {
                const ro = rowResizeObserverRef.current;
                if (!ro || !el) return;
                observedElementKeysRef.current.set(el, rowKey);
                ro.observe(el);
            },
            [],
        );

        useEffect(() => {
            if (!onVisibleMissingCidsChange && !onVisibleSelectableCidsChange) return;
            if (displayRows.length === 0) {
                onVisibleMissingCidsChange?.([]);
                onVisibleSelectableCidsChange?.([]);
                return;
            }
            const missingCids: string[] = [];
            const selectableCids: string[] = [];
            const startIdx = Math.max(0, Math.min(displayRows.length, windowSlice.visibleStart));
            const endIdx = Math.max(startIdx, Math.min(displayRows.length, windowSlice.visibleEnd));

            const collectFromRow = (r: CodexResultRow) => {
                if (!r.isContextOnlyParent && r.entry.goalEligible && !r.inGoals && isCodexGoalCandidate(r.ownership)) {
                    selectableCids.push(r.entry.cid);
                    if (r.ownership === "missing") {
                        missingCids.push(r.entry.cid);
                    }
                }
                if (r.groupChildren) {
                    for (const child of r.groupChildren) {
                        if (child.entry.goalEligible && !child.inGoals && isCodexGoalCandidate(child.ownership)) {
                            selectableCids.push(child.entry.cid);
                            if (child.ownership === "missing") {
                                missingCids.push(child.entry.cid);
                            }
                        }
                    }
                }
            };

            for (let i = startIdx; i < endIdx; i += 1) {
                const vrow = displayRows[i];
                if (!vrow) continue;
                if (vrow.kind === "list_row") collectFromRow(vrow.item);
                else if (vrow.kind === "grid_row") {
                    for (const item of vrow.items) collectFromRow(item);
                }
            }
            onVisibleMissingCidsChange?.(missingCids);
            onVisibleSelectableCidsChange?.(selectableCids);
        }, [displayRows, onVisibleMissingCidsChange, onVisibleSelectableCidsChange, windowSlice.visibleEnd, windowSlice.visibleStart]);

        const getScrollTop = useCallback((): number => {
            const scroller = getActiveScroller(scrollportRef.current);
            return scroller?.scrollTop ?? 0;
        }, []);

        const resetScrollTop = useCallback(() => {
            const scroller = getActiveScroller(scrollportRef.current);
            scroller?.scrollTo({ top: 0, behavior: "auto" });
            recomputeWindow();
        }, [recomputeWindow]);

        const restoreScrollAndFocus = useCallback(
            (scrollTop: number, focusedCid: string | null) => {
                const scrollport = scrollportRef.current;
                if (!scrollport) return;
                const activeScroller = getActiveScroller(scrollport) ?? scrollport;

                let targetScrollTop = Math.max(0, scrollTop);
                if (focusedCid && displayRows.length > 0) {
                    const rowContainsCid = (vrow: VirtualDisplayRow): boolean => {
                        if (vrow.kind === "unverified_divider") return false;
                        if (vrow.kind === "list_row") {
                            return (
                                (!vrow.item.isContextOnlyParent && vrow.item.entry.cid === focusedCid) ||
                                Boolean(vrow.item.groupChildren?.some((c) => c.entry.cid === focusedCid))
                            );
                        }
                        return vrow.items.some(
                            (it) =>
                                (!it.isContextOnlyParent && it.entry.cid === focusedCid) ||
                                Boolean(it.groupChildren?.some((c) => c.entry.cid === focusedCid)),
                        );
                    };

                    const idx = displayRows.findIndex(rowContainsCid);
                    if (idx >= 0) {
                        const count = displayRows.length;
                        const safeStart = Math.max(0, idx - OVERSCAN_ROWS);
                        const safeEnd = Math.min(count, idx + OVERSCAN_ROWS + 1);
                        setWindowSlice({
                            start: safeStart,
                            end: safeEnd,
                            visibleStart: idx,
                            visibleEnd: Math.min(count, idx + 4),
                        });
                        if (targetScrollTop === 0 && idx > 0) {
                            targetScrollTop = offsets[idx] ?? 0;
                        }
                    }
                }

                activeScroller.scrollTo({ top: targetScrollTop, behavior: "auto" });
                recomputeWindow();

                if (focusedCid) {
                    requestAnimationFrame(() => {
                        recomputeWindow();
                        requestAnimationFrame(() => {
                            const root = scrollportRef.current ?? document;
                            const targetBtn = findInspectButtonByCid(root, focusedCid);
                            if (targetBtn) {
                                targetBtn.focus({ preventScroll: true });
                            } else {
                                const fallbackBtn =
                                    root.querySelector<HTMLElement>("[data-codex-cid]") ??
                                    document.querySelector<HTMLElement>('[aria-label="Search all Codex collectibles"]');
                                fallbackBtn?.focus({ preventScroll: true });
                            }
                        });
                    });
                }
            },
            [displayRows, offsets, recomputeWindow],
        );

        useImperativeHandle(
            ref,
            () => ({
                getScrollTop,
                resetScrollTop,
                restoreScrollAndFocus,
            }),
            [getScrollTop, resetScrollTop, restoreScrollAndFocus],
        );

        const safeStart = Math.max(0, Math.min(displayRows.length, windowSlice.start));
        const safeEnd = Math.max(safeStart, Math.min(displayRows.length, windowSlice.end));
        const topSpacerHeight = offsets[safeStart] ?? 0;
        const bottomSpacerHeight = Math.max(0, totalHeight - (offsets[safeEnd] ?? totalHeight));

        return (
            <CollectionScrollSurface
                scrollportRef={scrollportRef}
                contentRef={contentRef}
                ariaLabel="Codex collectibles results"
                onScroll={() => {
                    const active = getActiveScroller(scrollportRef.current) ?? scrollportRef.current;
                    if (active) {
                        onScrollPositionChange?.(active.scrollTop);
                    }
                    recomputeWindow();
                }}
                className={hasFloatingSelectionBar ? "pb-24 sm:pb-20" : undefined}
            >
                {topContent}

                <div ref={rowsAnchorRef} className="p-2.5 sm:p-3.5">
                    {emptyOrStatusContent ? (
                        emptyOrStatusContent
                    ) : displayRows.length > 0 ? (
                        <div>
                            {topSpacerHeight > 0 ? <div style={{ height: topSpacerHeight }} aria-hidden="true" /> : null}
                            <div className="flex flex-col gap-2.5">
                                {displayRows.slice(safeStart, safeEnd).map((vrow, localIdx) => {
                                    const absIdx = safeStart + localIdx;
                                    const eagerRow = absIdx < 3;
                                    if (vrow.kind === "unverified_divider") {
                                        return (
                                            <div
                                                key={vrow.key}
                                                ref={bindMeasuredRowRef(vrow.key)}
                                                className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 text-xs text-[color:var(--wf-text-muted)]"
                                            >
                                                <div className="font-semibold text-[color:var(--wf-text-strong)]">
                                                    Bounded interval &amp; release-unverified collectibles (
                                                    {vrow.unverifiedCount.toLocaleString()})
                                                </div>
                                                <div className="mt-0.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                                    Kept separate after the {vrow.verifiedCount.toLocaleString()} exact-dated entries so bounded or undated items never impersonate a specific patch date.
                                                </div>
                                            </div>
                                        );
                                    }
                                    if (vrow.kind === "list_row") {
                                        const r = vrow.item;
                                        return (
                                            <div key={vrow.key} ref={bindMeasuredRowRef(vrow.key)}>
                                                <CodexListRow
                                                    row={r}
                                                    isChecked={!r.isContextOnlyParent && selectedCids.has(r.entry.cid)}
                                                    isGroupExpanded={expandedGroupKeys.has(r.entry.groupKey)}
                                                    selectedChildSignature={buildSelectedChildSignature(
                                                        r.groupChildren,
                                                        selectedCids,
                                                    )}
                                                    onToggleExpandGroup={onToggleExpandGroup}
                                                    onToggleSelectCid={onToggleSelectCid}
                                                    onInspectEntry={onInspectEntry}
                                                    onAddGoal={onAddGoal}
                                                    eager={eagerRow}
                                                />
                                            </div>
                                        );
                                    }
                                    return (
                                        <div
                                            key={vrow.key}
                                            ref={bindMeasuredRowRef(vrow.key)}
                                            className="grid gap-2.5"
                                            style={{
                                                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                                            }}
                                        >
                                            {vrow.items.map((r) => (
                                                <CodexGridCard
                                                    key={`${r.isContextOnlyParent ? "ctx:" : ""}${r.entry.cid}`}
                                                    row={r}
                                                    isChecked={!r.isContextOnlyParent && selectedCids.has(r.entry.cid)}
                                                    isGroupExpanded={expandedGroupKeys.has(r.entry.groupKey)}
                                                    selectedChildSignature={buildSelectedChildSignature(
                                                        r.groupChildren,
                                                        selectedCids,
                                                    )}
                                                    onToggleExpandGroup={onToggleExpandGroup}
                                                    onToggleSelectCid={onToggleSelectCid}
                                                    onInspectEntry={onInspectEntry}
                                                    onAddGoal={onAddGoal}
                                                    eager={eagerRow}
                                                />
                                            ))}
                                        </div>
                                    );
                                })}
                            </div>
                            {bottomSpacerHeight > 0 ? <div style={{ height: bottomSpacerHeight }} aria-hidden="true" /> : null}
                        </div>
                    ) : null}
                </div>
            </CollectionScrollSurface>
        );
    },
);
