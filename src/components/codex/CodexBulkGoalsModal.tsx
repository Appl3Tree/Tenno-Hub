import { useId, useMemo, useRef, useState } from "react";
import type { BulkGoalPreviewItem, BulkGoalPreviewSummary } from "../../domain/codex/codexOwnership";
import { CODEX_CATEGORIES, type CodexCategoryKey } from "../../domain/codex/codexTypes";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { CatalogThumb } from "../media/CatalogThumb";

const CATEGORY_LABEL_BY_KEY = new Map<CodexCategoryKey, string>(
    CODEX_CATEGORIES.map((cat) => [cat.key, cat.shortLabel]),
);

const INITIAL_RENDER_CAP = 120;

interface SkippedGroup {
    id: string;
    label: string;
    description: string;
    items: BulkGoalPreviewItem[];
}

export interface CodexBulkGoalsModalProps {
    open: boolean;
    preview: BulkGoalPreviewSummary | null;
    contextLabel?: string;
    onCancel: () => void;
    onConfirm: (items: readonly BulkGoalPreviewItem[]) => void;
}

function GoalTypeBadge({ goalType }: { goalType: "item" | "mod" | "arcane" }) {
    const label = goalType === "mod" ? "Mod" : goalType === "arcane" ? "Arcane" : "Item";
    return (
        <span className="rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[color:var(--wf-text-muted)]">
            {label}
        </span>
    );
}

export function CodexBulkGoalsModal({
    open,
    preview,
    contextLabel,
    onCancel,
    onConfirm,
}: CodexBulkGoalsModalProps) {
    const titleId = useId();
    const descId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
    const [modalUiState, setModalUiState] = useState<{
        previewRef: BulkGoalPreviewSummary | null;
        showAllAddable: boolean;
        expandedSkippedGroups: Record<string, boolean>;
        uncheckedCids: Set<string>;
    }>({
        previewRef: null,
        showAllAddable: false,
        expandedSkippedGroups: {},
        uncheckedCids: new Set(),
    });

    const activeUi =
        modalUiState.previewRef === preview
            ? modalUiState
            : {
                  previewRef: preview,
                  showAllAddable: false,
                  expandedSkippedGroups: {},
                  uncheckedCids: new Set<string>(),
              };

    useAccessibleDialog({
        isOpen: open && preview !== null,
        onClose: onCancel,
        dialogRef,
        initialFocusRef: cancelButtonRef,
    });

    const skippedGroups = useMemo<SkippedGroup[]>(() => {
        if (!preview) return [];
        const alreadyInGoals: BulkGoalPreviewItem[] = [];
        const coveredBySelectedParent: BulkGoalPreviewItem[] = [];
        const coveredByExistingGoal: BulkGoalPreviewItem[] = [];
        const unknownOrOwned: BulkGoalPreviewItem[] = [];
        const inFoundry: BulkGoalPreviewItem[] = [];
        const cosmeticNonGoal: BulkGoalPreviewItem[] = [];

        for (const item of preview.items) {
            if (item.disposition === "will_add") continue;
            if (item.disposition === "already_in_goals") {
                alreadyInGoals.push(item);
            } else if (item.disposition === "covered_by_parent_selection") {
                coveredBySelectedParent.push(item);
            } else if (item.disposition === "covered_by_existing_goal_tree") {
                coveredByExistingGoal.push(item);
            } else if (item.disposition === "already_owned" || item.disposition === "ownership_unknown") {
                unknownOrOwned.push(item);
            } else if (item.disposition === "already_in_foundry") {
                inFoundry.push(item);
            } else {
                cosmeticNonGoal.push(item);
            }
        }

        const groups: SkippedGroup[] = [
            {
                id: "already_in_goals",
                label: "Already in Goals",
                description: "Skipped so existing active goals are not duplicated.",
                items: alreadyInGoals,
            },
            {
                id: "covered_by_selected_parent",
                label: "Covered by selected parent recipe",
                description: "Sub-blueprints and parts already demanded by a parent item in this batch.",
                items: coveredBySelectedParent,
            },
            {
                id: "covered_by_existing_goal",
                label: "Covered by existing active goal recipe",
                description: "Already demanded inside one of your active Goals' crafting trees.",
                items: coveredByExistingGoal,
            },
            {
                id: "unknown_or_owned",
                label: "Ownership unknown / already owned",
                description: "Already in stock, or ownership is unrecorded for an automatic missing pass.",
                items: unknownOrOwned,
            },
            {
                id: "in_foundry",
                label: "Already in Foundry",
                description: "No new goal is needed for a copy already being crafted.",
                items: inFoundry,
            },
            {
                id: "cosmetic_non_goal",
                label: "Cosmetic / non-goal item",
                description: "Skins, glyphs, decorations, and titles are not tracked as Farming Goals.",
                items: cosmeticNonGoal,
            },
        ];

        return groups.filter((group) => group.items.length > 0);
    }, [preview]);

    if (!open || !preview) return null;

    const addableCount = preview.addableItems.length;
    const selectedAddableItems = preview.addableItems.filter((item) => !activeUi.uncheckedCids.has(item.cid));
    const selectedAddableCount = selectedAddableItems.length;
    const totalCandidates = preview.items.length;
    const skippedCount = totalCandidates - addableCount;
    const displayedAddable = activeUi.showAllAddable
        ? preview.addableItems
        : preview.addableItems.slice(0, INITIAL_RENDER_CAP);
    const hiddenAddableCount = Math.max(0, addableCount - displayedAddable.length);

    const toggleModalItem = (cid: string) => {
        setModalUiState((prev) => {
            const base = prev.previewRef === preview ? prev : activeUi;
            const nextUnchecked = new Set(base.uncheckedCids);
            if (nextUnchecked.has(cid)) nextUnchecked.delete(cid);
            else nextUnchecked.add(cid);
            return { ...base, previewRef: preview, uncheckedCids: nextUnchecked };
        });
    };

    const toggleAllModalAddable = () => {
        setModalUiState((prev) => {
            const base = prev.previewRef === preview ? prev : activeUi;
            const allChecked = base.uncheckedCids.size === 0;
            return {
                ...base,
                previewRef: preview,
                uncheckedCids: allChecked ? new Set(preview.addableItems.map((i) => i.cid)) : new Set(),
            };
        });
    };

    const scopeBadgeLabel =
        preview.scope === "selected"
            ? `Selected items (${totalCandidates.toLocaleString()})`
            : `All matching missing (${totalCandidates.toLocaleString()})`;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
            <div
                className="wf-modal-backdrop absolute inset-0 bg-[color:var(--wf-backdrop)] backdrop-blur-sm"
                aria-hidden="true"
                onClick={onCancel}
            />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descId}
                tabIndex={-1}
                className="wf-dialog relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-[var(--wf-shadow-overlay)] focus:outline-none"
            >
                <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-3.5 sm:px-5">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 id={titleId} className="text-base font-semibold text-[color:var(--wf-text-strong)] sm:text-lg">
                                Review Bulk Goals Addition
                            </h2>
                            <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[color:var(--wf-accent-text)]">
                                {scopeBadgeLabel}
                            </span>
                            {contextLabel ? (
                                <span className="truncate rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                    {contextLabel}
                                </span>
                            ) : null}
                        </div>
                        <p id={descId} className="mt-1 text-xs leading-5 text-[color:var(--wf-text-muted)]">
                            {preview.scope === "all_matching_missing"
                                ? "Includes every confirmed-missing goal-eligible collectible matching your active Codex filters, including off-screen rows. Parent recipes automatically cover their child parts."
                                : "Reviews your explicitly selected Codex rows before writing any changes to Goals or Farming."}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onCancel}
                        aria-label="Close goal preview dialog"
                        className="inline-flex min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 shrink-0 items-center justify-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-xs font-semibold text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        ✕
                    </button>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2.5 sm:px-5">
                    <span className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                        Will add: {selectedAddableCount.toLocaleString()}
                        {selectedAddableCount !== addableCount ? ` of ${addableCount.toLocaleString()}` : ""}
                    </span>
                    <span className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                        Skipped: {skippedCount.toLocaleString()}
                    </span>
                    {preview.skippedCoveredByParent > 0 ? (
                        <span className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                            {preview.skippedCoveredByParent.toLocaleString()} covered by parent recipe
                        </span>
                    ) : null}
                    {preview.skippedAlreadyInGoals > 0 ? (
                        <span className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                            {preview.skippedAlreadyInGoals.toLocaleString()} already in Goals
                        </span>
                    ) : null}
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                    <section aria-label="Items that will be added to Goals">
                        <div className="mb-2 flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                Will Be Added ({selectedAddableCount.toLocaleString()}
                                {selectedAddableCount !== addableCount ? ` / ${addableCount.toLocaleString()}` : ""})
                            </h3>
                            <div className="flex items-center gap-2">
                                {addableCount > 1 ? (
                                    <button
                                        type="button"
                                        onClick={toggleAllModalAddable}
                                        className="rounded-lg px-2 py-0.5 text-xs font-medium text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        {activeUi.uncheckedCids.size === 0 ? "Deselect all" : "Select all"}
                                    </button>
                                ) : null}
                                <span className="text-xs text-[color:var(--wf-text-dim)]">1× target goal each</span>
                            </div>
                        </div>

                        {addableCount === 0 ? (
                            <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-6 text-center text-xs text-[color:var(--wf-text-muted)]">
                                None of the inspected items need a new goal. See the reasons below.
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                {displayedAddable.map((item) => {
                                    const catLabel = CATEGORY_LABEL_BY_KEY.get(item.category) ?? item.category;
                                    const itemChecked = !activeUi.uncheckedCids.has(item.cid);
                                    return (
                                        <div
                                            key={item.cid}
                                            className={[
                                                "flex items-center justify-between gap-3 rounded-xl border px-3 py-2 transition-colors",
                                                itemChecked
                                                    ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"
                                                    : "border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] opacity-65",
                                            ].join(" ")}
                                        >
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <label
                                                    title={itemChecked ? `Exclude ${item.name} from this batch` : `Include ${item.name} in this batch`}
                                                    className="relative inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[color:var(--wf-hover)]"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={itemChecked}
                                                        onChange={() => toggleModalItem(item.cid)}
                                                        aria-label={`Include ${item.name} in Goals addition`}
                                                        className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
                                                    />
                                                    <span
                                                        aria-hidden="true"
                                                        className={[
                                                            "pointer-events-none inline-flex h-4 w-4 items-center justify-center rounded border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                            itemChecked
                                                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                                : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-transparent",
                                                        ].join(" ")}
                                                    >
                                                        <svg className="h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4">
                                                            <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                                                        </svg>
                                                    </span>
                                                </label>
                                                <CatalogThumb
                                                    catalogId={item.cid}
                                                    name={item.name}
                                                    size="sm"
                                                />
                                                <div className="min-w-0">
                                                    <div className="truncate text-sm font-medium text-[color:var(--wf-text-strong)]">
                                                        {item.name}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                        <span>{catLabel}</span>
                                                        <span>·</span>
                                                        <span>{item.reasonLabel}</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1.5">
                                                <GoalTypeBadge goalType={item.goalType} />
                                                <span className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-accent-text)]">
                                                    {item.qty}×
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}

                                {hiddenAddableCount > 0 ? (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setModalUiState((prev) => ({
                                                ...(prev.previewRef === preview ? prev : activeUi),
                                                previewRef: preview,
                                                showAllAddable: true,
                                            }))
                                        }
                                        className="min-h-11 sm:min-h-9 w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:border-[color:var(--wf-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Show {hiddenAddableCount.toLocaleString()} more items to add
                                    </button>
                                ) : null}
                            </div>
                        )}
                    </section>

                    {skippedGroups.length > 0 ? (
                        <section aria-label="Skipped candidates" className="space-y-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                Skipped Candidates ({skippedCount.toLocaleString()})
                            </h3>

                            {skippedGroups.map((group) => {
                                const isExpanded = activeUi.expandedSkippedGroups[group.id] ?? group.items.length <= 5;
                                return (
                                    <div
                                        key={group.id}
                                        className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"
                                    >
                                        <button
                                            type="button"
                                            aria-expanded={isExpanded}
                                            onClick={() =>
                                                setModalUiState((prev) => {
                                                    const base = prev.previewRef === preview ? prev : activeUi;
                                                    return {
                                                        ...base,
                                                        previewRef: preview,
                                                        expandedSkippedGroups: {
                                                            ...base.expandedSkippedGroups,
                                                            [group.id]: !isExpanded,
                                                        },
                                                    };
                                                })
                                            }
                                            className="flex min-h-11 sm:min-h-9 w-full items-center justify-between gap-3 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            <div className="min-w-0">
                                                <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                    {group.label}
                                                </div>
                                                <div className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                    {group.description}
                                                </div>
                                            </div>
                                            <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-0.5 font-mono text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                                {group.items.length.toLocaleString()} {isExpanded ? "▾" : "▸"}
                                            </span>
                                        </button>

                                        {isExpanded ? (
                                            <div className="space-y-1 border-t border-[color:var(--wf-border-subtle)] px-3 py-2">
                                                {group.items.slice(0, 80).map((item) => (
                                                    <div
                                                        key={item.cid}
                                                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-xs"
                                                    >
                                                        <span className="flex min-w-0 items-center gap-2">
                                                            <CatalogThumb
                                                                catalogId={item.cid}
                                                                name={item.name}
                                                                size="xs"
                                                            />
                                                            <span className="truncate font-medium text-[color:var(--wf-text)]">
                                                                {item.name}
                                                            </span>
                                                        </span>
                                                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">
                                                            {item.reasonLabel}
                                                        </span>
                                                    </div>
                                                ))}
                                                {group.items.length > 80 ? (
                                                    <div className="pt-1 text-center text-[11px] text-[color:var(--wf-text-dim)]">
                                                        +{(group.items.length - 80).toLocaleString()} additional skipped items
                                                    </div>
                                                ) : null}
                                            </div>
                                        ) : null}
                                    </div>
                                );
                            })}
                        </section>
                    ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-3 sm:px-5">
                    <button
                        ref={cancelButtonRef}
                        type="button"
                        onClick={onCancel}
                        className="min-h-11 sm:min-h-9 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs font-semibold text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        disabled={selectedAddableCount === 0}
                        onClick={() => onConfirm(selectedAddableItems)}
                        className={[
                            "min-h-11 sm:min-h-9 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                            selectedAddableCount > 0
                                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] hover:border-[color:var(--wf-border-strong)]"
                                : "cursor-not-allowed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-dim)] opacity-50",
                        ].join(" ")}
                    >
                        {selectedAddableCount === 0
                            ? "Add 0 Goals"
                            : `Add ${selectedAddableCount.toLocaleString()} ${selectedAddableCount === 1 ? "Goal" : "Goals"}`}
                    </button>
                </div>
            </div>
        </div>
    );
}
