import {
    forwardRef,
    memo,
    startTransition,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
    type MouseEvent as ReactMouseEvent,
    type RefObject,
} from "react";
import { buildTriStateAriaLabel, type TriStateFilterMode } from "../../domain/filters/triStateFilter";

export interface ActiveFilterChip {
    id: string;
    label: string;
    tone?: "default" | "exclude" | "release";
}

export interface CodexSearchBoxHandle {
    cancelPendingAndSync: () => void;
    consumePendingDraft: () => string | null;
}

const COARSE_TOUCH_44 = "[@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11";
const COARSE_TOUCH_H44 = "[@media(pointer:coarse)]:min-h-11";

export const CodexSearchBox = memo(
    forwardRef<
        CodexSearchBoxHandle,
        {
            committedQuery: string;
            inputRef: RefObject<HTMLInputElement | null>;
            onCommitQuery: (nextQuery: string, historyMode: "push" | "replace") => void;
        }
    >(function CodexSearchBox({ committedQuery, inputRef, onCommitQuery }, ref) {
        const [localDraft, setLocalDraft] = useState<string | null>(null);
        const localDraftRef = useRef<string | null>(null);
        const timerRef = useRef<number | null>(null);

        useEffect(
            () => () => {
                if (timerRef.current !== null) {
                    window.clearTimeout(timerRef.current);
                }
            },
            [],
        );

        useImperativeHandle(
            ref,
            () => ({
                cancelPendingAndSync: () => {
                    if (timerRef.current !== null) {
                        window.clearTimeout(timerRef.current);
                        timerRef.current = null;
                    }
                    localDraftRef.current = null;
                    setLocalDraft(null);
                },
                consumePendingDraft: () => {
                    if (timerRef.current === null && localDraftRef.current === null) {
                        return null;
                    }
                    if (timerRef.current !== null) {
                        window.clearTimeout(timerRef.current);
                        timerRef.current = null;
                    }
                    const draft = localDraftRef.current;
                    localDraftRef.current = null;
                    return draft;
                },
            }),
            [],
        );

        const displayedValue = localDraft ?? committedQuery;

        const handleChange = (nextVal: string) => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            if (nextVal === "") {
                localDraftRef.current = null;
                setLocalDraft(null);
                onCommitQuery("", "replace");
                return;
            }
            localDraftRef.current = nextVal;
            setLocalDraft(nextVal);
            timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                localDraftRef.current = null;
                startTransition(() => {
                    onCommitQuery(nextVal, "replace");
                });
            }, 60);
        };

        const handleClear = () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            localDraftRef.current = null;
            setLocalDraft(null);
            onCommitQuery("", "push");
        };

        return (
            <div className="relative flex min-w-[180px] flex-1 items-center">
                <svg
                    className="pointer-events-none absolute left-3 h-4 w-4 text-[color:var(--wf-text-dim)]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                    ref={inputRef}
                    type="search"
                    value={displayedValue}
                    onChange={(e) => handleChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && timerRef.current !== null) {
                            window.clearTimeout(timerRef.current);
                            timerRef.current = null;
                            localDraftRef.current = null;
                            setLocalDraft(null);
                            onCommitQuery(displayedValue, "replace");
                        }
                    }}
                    placeholder="Search collectibles by name, type, or keyword… (press /)"
                    aria-label="Search all Codex collectibles"
                    autoComplete="off"
                    className={`min-h-11 sm:min-h-9 ${COARSE_TOUCH_H44} w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] pl-9 pr-11 sm:pr-9 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:border-[color:var(--wf-accent-border)] focus:outline-none focus:ring-2 focus:ring-[color:var(--wf-focus-ring)]`}
                />
                {displayedValue.length > 0 ? (
                    <button
                        type="button"
                        aria-label="Clear search query"
                        onClick={handleClear}
                        className={`touch-manipulation absolute right-0.5 inline-flex min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 ${COARSE_TOUCH_44} items-center justify-center rounded-lg text-xs text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`}
                    >
                        ✕
                    </button>
                ) : null}
            </div>
        );
    }),
);

export function CodexTriStateBubble({
    label,
    fullLabel,
    groupName,
    mode,
    countText,
    rawCount,
    isZeroDimmed = false,
    compact = false,
    onActivate,
    onShortcutExclude,
}: {
    label: string;
    fullLabel?: string;
    groupName: string;
    mode: TriStateFilterMode;
    countText: string;
    rawCount: number | null;
    isZeroDimmed?: boolean;
    compact?: boolean;
    onActivate: (shiftKey: boolean) => void;
    onShortcutExclude: () => void;
}) {
    const handleClick = (e: ReactMouseEvent<HTMLButtonElement>) => {
        onActivate(e.shiftKey);
    };
    const handleContextMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        onShortcutExclude();
    };

    const ariaLabel = buildTriStateAriaLabel({
        label: fullLabel ?? label,
        groupName,
        mode,
        count: rawCount,
    });

    return (
        <button
            type="button"
            aria-label={ariaLabel}
            title="Activate once to include (+), again to exclude (−), once more to clear · Shift+Click excludes directly"
            onClick={handleClick}
            onContextMenu={handleContextMenu}
            className={[
                "touch-manipulation inline-flex shrink-0 items-center gap-1.5 rounded-xl border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                compact
                    ? `min-h-11 sm:min-h-7 ${COARSE_TOUCH_44} px-2 py-0.5 text-[11px]`
                    : `min-h-11 sm:min-h-8 ${COARSE_TOUCH_44} px-2.5 py-1 text-xs`,
                mode === "include"
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                    : mode === "exclude"
                        ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                isZeroDimmed && mode === "neutral" ? "opacity-55" : "",
            ].join(" ")}
        >
            <span aria-hidden="true" className="inline-flex w-3 shrink-0 items-center justify-center font-bold">
                {mode === "include" ? "+" : mode === "exclude" ? "−" : <span className="opacity-35">·</span>}
            </span>
            <span className={mode === "exclude" ? "line-through" : ""}>{label}</span>
            <span className="inline-flex min-w-[2.25rem] items-center justify-center rounded-md bg-[color:var(--wf-surface-1)]/80 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)]">
                {countText}
            </span>
        </button>
    );
}

export function CodexExplicitTriStateRow({
    label,
    fullLabel,
    groupName,
    mode,
    count,
    countLoaded,
    onCycle,
    onShortcutExclude,
    onToggleExplicit,
}: {
    label: string;
    fullLabel: string;
    groupName: string;
    mode: TriStateFilterMode;
    count: number;
    countLoaded: boolean;
    onCycle: (shiftKey: boolean) => void;
    onShortcutExclude: () => void;
    onToggleExplicit: (target: "include" | "exclude") => void;
}) {
    const isInc = mode === "include";
    const isExc = mode === "exclude";

    const cycleAriaLabel = buildTriStateAriaLabel({
        label: fullLabel,
        groupName,
        mode,
        count: countLoaded ? count : null,
    });

    return (
        <div
            role="group"
            aria-label={`${fullLabel} ${groupName} controls`}
            className={[
                "flex items-center justify-between gap-1.5 rounded-xl border px-2 py-1 transition-colors",
                isInc
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)]/30"
                    : isExc
                        ? "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)]/55"
                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
            ].join(" ")}
        >
            <button
                type="button"
                aria-label={cycleAriaLabel}
                onClick={(e) => onCycle(e.shiftKey)}
                onContextMenu={(e) => {
                    e.preventDefault();
                    onShortcutExclude();
                }}
                className={`touch-manipulation flex min-h-11 sm:min-h-8 ${COARSE_TOUCH_H44} min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`}
            >
                <span
                    aria-hidden="true"
                    className={[
                        "inline-flex w-3.5 shrink-0 items-center justify-center text-xs font-bold",
                        isInc
                            ? "text-[color:var(--wf-accent-text)]"
                            : isExc
                                ? "text-[color:var(--wf-danger)]"
                                : "text-[color:var(--wf-text-dim)]",
                    ].join(" ")}
                >
                    {isInc ? "+" : isExc ? "−" : "·"}
                </span>
                <span className="min-w-0 flex-1">
                    <span
                        className={[
                            "block truncate text-xs font-medium",
                            isExc
                                ? "text-[color:var(--wf-danger)] line-through"
                                : "text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        {label}
                    </span>
                    <span className="block font-mono text-[10px] tabular-nums text-[color:var(--wf-text-dim)]">
                        {countLoaded ? `${count.toLocaleString()} ${count === 1 ? "match" : "matches"}` : "…"}
                    </span>
                </span>
            </button>

            <div className="flex shrink-0 items-center gap-1">
                <button
                    type="button"
                    aria-pressed={isInc}
                    aria-label={
                        isInc
                            ? `Include ${fullLabel} (active — activate to clear)`
                            : `Include ${fullLabel}`
                    }
                    title={isInc ? `Clear Include ${fullLabel}` : `Include ${fullLabel}`}
                    onClick={() => onToggleExplicit("include")}
                    className={[
                        `touch-manipulation inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 ${COARSE_TOUCH_44} items-center justify-center rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`,
                        isInc
                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                    ].join(" ")}
                >
                    +
                </button>
                <button
                    type="button"
                    aria-pressed={isExc}
                    aria-label={
                        isExc
                            ? `Exclude ${fullLabel} (active — activate to clear)`
                            : `Exclude ${fullLabel}`
                    }
                    title={isExc ? `Clear Exclude ${fullLabel}` : `Exclude ${fullLabel}`}
                    onClick={() => onToggleExplicit("exclude")}
                    className={[
                        `touch-manipulation inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 ${COARSE_TOUCH_44} items-center justify-center rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`,
                        isExc
                            ? "border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                    ].join(" ")}
                >
                    −
                </button>
            </div>
        </div>
    );
}

export function CodexSummaryAndCueStrip({
    chips,
    onRemoveChip,
    onClearAllFilters,
    activeVisibleBatchCount,
    visibleMissingCount,
    allVisibleBatchSelected,
    onToggleSelectVisibleBatch,
    allMatchingMissingCount,
    bulkLoading,
    onOpenAllMatchingMissingPreview,
}: {
    chips: readonly ActiveFilterChip[];
    onRemoveChip: (chipId: string) => void;
    onClearAllFilters: () => void;
    activeVisibleBatchCount: number;
    visibleMissingCount: number;
    allVisibleBatchSelected: boolean;
    onToggleSelectVisibleBatch: () => void;
    allMatchingMissingCount: number;
    bulkLoading: boolean;
    onOpenAllMatchingMissingPreview: () => void;
}) {
    const [overflowExpanded, setOverflowExpanded] = useState(false);
    const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
        typeof window !== "undefined" ? window.innerWidth < 640 : false,
    );

    useEffect(() => {
        if (typeof window === "undefined") return;
        const onResize = () => setIsCompactViewport(window.innerWidth < 640);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    const inlineCap = isCompactViewport ? 2 : 6;
    const hasOverflow = chips.length > inlineCap;
    const effectiveExpanded = overflowExpanded && hasOverflow;
    const shownChips = hasOverflow && !effectiveExpanded ? chips.slice(0, inlineCap) : chips;
    const hiddenRuleCount = Math.max(0, chips.length - shownChips.length);

    return (
        <div
            className={[
                "border-t border-[color:var(--wf-border-subtle)] pt-1.5",
                effectiveExpanded
                    ? "flex flex-wrap items-center justify-between gap-2"
                    : "flex min-h-[3.25rem] sm:min-h-9 [@media(pointer:coarse)]:min-h-[3.25rem] items-center justify-between gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
            ].join(" ")}
        >
            <div
                className={[
                    "flex min-w-0 items-center gap-1.5",
                    chips.length === 0 || effectiveExpanded ? "flex-1 flex-wrap" : "shrink-0 flex-nowrap",
                ].join(" ")}
            >
                {chips.length === 0 ? (
                    <span className="min-w-0 truncate text-[11px] text-[color:var(--wf-text-dim)]">
                        Showing all matching collectibles — no category, Prime, or mastery exclusions active.
                    </span>
                ) : (
                    <>
                        {shownChips.map((chip) => (
                            <span
                                key={chip.id}
                                className={[
                                    `inline-flex min-h-11 sm:min-h-7 ${COARSE_TOUCH_H44} shrink-0 items-center gap-1 rounded-full border pl-2.5 pr-0.5 text-xs`,
                                    chip.tone === "exclude"
                                        ? "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                        : chip.tone === "release"
                                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]",
                                ].join(" ")}
                            >
                                <span className="max-w-[7rem] sm:max-w-[14rem] truncate font-medium">{chip.label}</span>
                                <button
                                    type="button"
                                    aria-label={`Remove ${chip.label} filter`}
                                    onClick={() => onRemoveChip(chip.id)}
                                    className={`touch-manipulation inline-flex min-h-11 min-w-11 sm:min-h-6 sm:min-w-6 ${COARSE_TOUCH_44} items-center justify-center rounded-full text-xs hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`}
                                >
                                    ✕
                                </button>
                            </span>
                        ))}

                        {hasOverflow ? (
                            <button
                                type="button"
                                aria-expanded={effectiveExpanded}
                                aria-label={
                                    effectiveExpanded
                                        ? "Collapse active filter rules"
                                        : `Show ${hiddenRuleCount} more active filter ${hiddenRuleCount === 1 ? "rule" : "rules"}`
                                }
                                onClick={() => setOverflowExpanded((v) => !v)}
                                className={`touch-manipulation inline-flex min-h-11 sm:min-h-7 ${COARSE_TOUCH_44} shrink-0 items-center rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`}
                            >
                                {effectiveExpanded ? "Fewer rules" : `+${hiddenRuleCount} more`}
                            </button>
                        ) : null}

                        <button
                            type="button"
                            onClick={onClearAllFilters}
                            className={`touch-manipulation inline-flex min-h-11 sm:min-h-7 ${COARSE_TOUCH_44} shrink-0 items-center rounded-lg px-2.5 text-xs font-semibold text-[color:var(--wf-text-muted)] underline decoration-[color:var(--wf-border-subtle)] underline-offset-2 hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`}
                        >
                            Clear all filters
                        </button>
                    </>
                )}
            </div>

            {(activeVisibleBatchCount > 0 || allMatchingMissingCount > 0) && (
                <div className="flex shrink-0 items-center gap-1.5">
                    {activeVisibleBatchCount > 0 ? (
                        <button
                            type="button"
                            aria-pressed={allVisibleBatchSelected}
                            onClick={onToggleSelectVisibleBatch}
                            className={[
                                `min-h-11 sm:min-h-7 ${COARSE_TOUCH_H44} shrink-0 rounded-xl border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`,
                                allVisibleBatchSelected
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                            ].join(" ")}
                        >
                            {allVisibleBatchSelected
                                ? `Deselect visible (${activeVisibleBatchCount})`
                                : visibleMissingCount > 0
                                    ? `Select visible missing (${visibleMissingCount})`
                                    : `Select visible (${activeVisibleBatchCount})`}
                        </button>
                    ) : null}

                    {allMatchingMissingCount > 0 ? (
                        <button
                            type="button"
                            disabled={bulkLoading}
                            onClick={onOpenAllMatchingMissingPreview}
                            className={`min-h-11 sm:min-h-7 ${COARSE_TOUCH_H44} shrink-0 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-0.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]`}
                        >
                            Preview Goals for All Matching Missing ({allMatchingMissingCount.toLocaleString()})
                        </button>
                    ) : null}
                </div>
            )}
        </div>
    );
}
