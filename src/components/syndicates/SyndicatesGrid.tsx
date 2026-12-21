import { useEffect, useMemo, useState } from "react";
import { useTrackerStore } from "../../store/store";
import { SY } from "../../domain/ids/syndicateIds";
import type { Inventory, SyndicateState } from "../../domain/types";
import { getSyndicateVendorEntry, type SyndicateCostLine, type SyndicateOffering, type SyndicateVendorEntry } from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import { getOfferingOwnership } from "../../domain/syndicates/offeringOwnership";
import { getOfferingRankGate } from "../../domain/syndicates/offeringRankGate";
import { getGoalCatalogKindForCatalogId } from "../../domain/goals/catalogGoals";
import { getCatalogIdentityIds } from "../../domain/catalog/catalogIdentity";
import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import { buildSearchDetailHash } from "../../domain/search/searchDetailHash";
import { WorkspaceAction, WorkspaceCommandBar, WorkspaceEmptyState, WorkspacePillButton, WorkspaceSection } from "../workspace/WorkspaceChrome";
import { CANONICAL_SYNDICATES, syndicateIconUrl, type CanonicalSyndicate } from "./syndicateData";
import { SynthesisTargetsPanel } from "./SimarisSynthesisModal";
import {
    clamp,
    computeNetRatesForPrimary,
    formatNet,
    formatRange,
    findCanonNameById,
    hasRanksForSyndicate,
    nightcapRankFromMushrooms,
    parseIntSafeSigned,
    standingRangeForSyndicate,
} from "./syndicateGridHelpers";

const EMPTY_SYNDICATES: SyndicateState[] = [];
type InspectorTab = "offerings" | "sacrifices" | "conflict" | "simaris";
type OfferingFilter = "all" | "owned" | "unowned" | "goal";
type OfferingWithVendor = SyndicateOffering & { vendorId: string; vendorName: string; vendorRankRequired?: number };

function tokenButton(active = false): string {
    return active
        ? "min-h-10 rounded-xl border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-selection-text)]"
        : "min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]";
}

function fieldClass(): string {
    return "min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] outline-none focus:border-[color:var(--wf-accent-border)]";
}

function costText(cost: SyndicateCostLine): string {
    if (cost.kind === "credits") return `${cost.amount.toLocaleString()} Credits`;
    if (cost.kind === "standing") return `${cost.amount.toLocaleString()} Standing`;
    if (cost.kind === "item") return `${cost.qty.toLocaleString()}× ${cost.name}`;
    if (cost.kind === "currency") return `${cost.amount.toLocaleString()} ${cost.name}`;
    return cost.amount === undefined ? cost.label : `${cost.amount.toLocaleString()} ${cost.label}`;
}

function allOfferings(entry: SyndicateVendorEntry | null): OfferingWithVendor[] {
    if (!entry) return [];
    if (entry.vendors?.length) return entry.vendors.flatMap((vendor) => vendor.offerings.map((offering) => ({ ...offering, vendorId: vendor.id, vendorName: vendor.name, vendorRankRequired: vendor.rankRequired })));
    return (entry.offerings ?? []).map((offering) => ({ ...offering, vendorId: "main", vendorName: entry.name }));
}

function groupLabel(canon: CanonicalSyndicate): string {
    if (canon.tab === "primary") return "Relay 6-Faction";
    if (["cetus", "fortuna", "necralisk"].includes(canon.tab)) return "Open World";
    if (["chrysalith", "1999"].includes(canon.tab)) return "Hub & Story";
    return "Misc";
}

function progressPercent(canon: CanonicalSyndicate, rank: number, standing: number): number {
    const range = standingRangeForSyndicate(canon, rank);
    if (!range || range.max <= range.min) return canon.model === "no-standing" ? 0 : 100;
    return Math.round(clamp(((standing - range.min) / (range.max - range.min)) * 100, 0, 100));
}

function SyndicateModal(props: {
    canon: CanonicalSyndicate;
    state: SyndicateState | undefined;
    entry: SyndicateVendorEntry | null;
    inventory: Inventory;
    evidence: Record<string, boolean>;
    selectedTab: InspectorTab;
    setSelectedTab: (tab: InspectorTab) => void;
    pledgedIds: string[];
    setPledged: (id: string, value: boolean) => void;
    onClose: () => void;
}) {
    const { canon, state, entry, inventory, evidence, selectedTab, setSelectedTab, pledgedIds, setPledged, onClose } = props;
    const goals = useTrackerStore((store) => store.state.goals ?? []);
    const setVendorEvidence = useTrackerStore((store) => store.setVendorEvidence);
    const addGoalCatalog = useTrackerStore((store) => store.addGoalCatalog);
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<OfferingFilter>("all");
    const offerings = useMemo(() => allOfferings(entry), [entry]);
    const goalIds = useMemo(() => new Set(goals.filter((goal) => goal.isActive).map((goal) => goal.catalogId)), [goals]);
    const visibleOfferings = useMemo(() => offerings.filter((offering) => {
        const ownership = getOfferingOwnership(offering, offering.vendorId, canon.id, inventory, evidence);
        const isGoal = offering.catalogId ? goalIds.has(offering.catalogId) : false;
        if (filter === "owned" && ownership.status !== "owned") return false;
        if (filter === "unowned" && ownership.status === "owned") return false;
        if (filter === "goal" && !isGoal) return false;
        return !query.trim() || `${offering.name} ${offering.notes ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
    }), [canon.id, evidence, filter, goalIds, inventory, offerings, query]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    const rank = state?.rank ?? 0;
    const tabs: Array<{ id: InspectorTab; label: string }> = [
        { id: "offerings", label: `Offerings (${offerings.length})` },
        { id: "sacrifices", label: "Rank-Up Sacrifices" },
        ...(canon.isFaction ? [{ id: "conflict" as const, label: "Pledge Simulator" }] : []),
        ...(canon.id === SY.CEPHALON_SIMARIS ? [{ id: "simaris" as const, label: "Synthesis Targets" }] : []),
    ];

    return (
        <div
            className="fixed inset-0 z-[65] flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-4 lg:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={`${canon.name} details`}
            onClick={onClose}
        >
            <div
                className="flex max-h-[88dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="shrink-0 border-b border-[color:var(--wf-border-subtle)] p-4 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                            {syndicateIconUrl(canon.iconFile) ? <img src={syndicateIconUrl(canon.iconFile)!} alt="" className="h-11 w-11 shrink-0 object-contain" /> : null}
                            <div className="min-w-0">
                                <h2 className="truncate text-lg font-semibold text-[color:var(--wf-text-strong)] sm:text-xl">{canon.name}</h2>
                                <p className="text-xs text-[color:var(--wf-text-muted)] sm:text-sm">{canon.detail}</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            className="min-h-10 shrink-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                            onClick={onClose}
                        >
                            Close
                        </button>
                    </div>
                    <div className="mt-4 flex max-w-full flex-wrap gap-1.5 overflow-x-auto">
                        {tabs.map((tab) => (
                            <button key={tab.id} type="button" className={tokenButton(selectedTab === tab.id)} onClick={() => setSelectedTab(tab.id)}>
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
                    {selectedTab === "offerings" ? (
                        <>
                            <WorkspaceCommandBar className="mb-4">
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                    <input
                                        className={fieldClass()}
                                        value={query}
                                        onChange={(event) => setQuery(event.target.value)}
                                        placeholder="Search offerings…"
                                        aria-label="Search offerings"
                                    />
                                    <div className="flex shrink-0 flex-wrap gap-1.5">
                                        {(["all", "owned", "unowned", "goal"] as const).map((value) => (
                                            <WorkspacePillButton
                                                key={value}
                                                label={value === "all" ? "All" : value === "owned" ? "Owned" : value === "unowned" ? "Unowned" : "Goals"}
                                                active={filter === value}
                                                onClick={() => setFilter(value)}
                                            />
                                        ))}
                                    </div>
                                </div>
                            </WorkspaceCommandBar>
                            {visibleOfferings.length === 0 ? (
                                <WorkspaceEmptyState title="No offerings match" description="Adjust the search or filter to view this vendor's catalog." />
                            ) : (
                                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                    {visibleOfferings.map((offering) => {
                                        const ownership = getOfferingOwnership(offering, offering.vendorId, canon.id, inventory, evidence);
                                        const isGoal = offering.catalogId ? goalIds.has(offering.catalogId) : false;
                                        const rankGate = getOfferingRankGate(offering, offering.vendorId, canon.id, offering.vendorRankRequired);
                                        const rankRequired = rankGate.kind === "rank" ? rankGate.rank : offering.rankRequired;
                                        return (
                                            <div key={`${offering.vendorId}-${offering.name}`} className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3.5">
                                                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                                                    <div className="min-w-0 flex-1">
                                                        {offering.catalogId ? (
                                                            <button
                                                                type="button"
                                                                className="min-h-10 text-left font-semibold text-[color:var(--wf-text-strong)] hover:text-[color:var(--wf-accent-primary)]"
                                                                onClick={() => {
                                                                    window.location.hash = buildSearchDetailHash({ kind: "item", id: offering.catalogId! });
                                                                }}
                                                            >
                                                                {offering.name}
                                                            </button>
                                                        ) : (
                                                            <div className="font-semibold text-[color:var(--wf-text-strong)]">{offering.name}</div>
                                                        )}
                                                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                            <span>{offering.vendorName}</span>
                                                            {rankRequired !== undefined ? <span>· Rank {rankRequired}</span> : null}
                                                            {ownership.status === "owned" ? <span className="font-medium text-[color:var(--wf-success)]">· Owned ×{ownership.quantity ?? 1}</span> : null}
                                                            {isGoal ? <span className="font-medium text-[color:var(--wf-accent-text)]">· Goal</span> : null}
                                                        </div>
                                                    </div>
                                                    <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                                                        {offering.catalogId ? (
                                                            <WorkspaceAction
                                                                className="min-h-10 px-2.5 text-xs"
                                                                disabled={isGoal}
                                                                onClick={() => addGoalCatalog(offering.catalogId!, 1, getGoalCatalogKindForCatalogId(offering.catalogId!))}
                                                            >
                                                                {isGoal ? "Goal added" : "Pin Goal"}
                                                            </WorkspaceAction>
                                                        ) : null}
                                                        <button
                                                            type="button"
                                                            className={tokenButton(ownership.status === "owned")}
                                                            onClick={() => {
                                                                if (!ownership.catalogId && !ownership.wallet) {
                                                                    setVendorEvidence(`manual::${canon.id}::${offering.vendorId}::${offering.name}`, !ownership.manual);
                                                                }
                                                            }}
                                                        >
                                                            {ownership.status === "owned" ? "Owned" : "Track"}
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {offering.costs.length ? offering.costs.map((cost, index) => (
                                                        <span key={index} className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                                            {costText(cost)}
                                                        </span>
                                                    )) : <span className="text-xs text-[color:var(--wf-text-dim)]">Price not listed</span>}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    ) : selectedTab === "sacrifices" ? (
                        <RankSacrifices entry={entry} rank={rank} inventory={inventory} />
                    ) : selectedTab === "conflict" ? (
                        <ConflictSimulator canon={canon} pledgedIds={pledgedIds} setPledged={setPledged} />
                    ) : (
                        <SynthesisTargetsPanel />
                    )}
                </div>
            </div>
        </div>
    );
}

function RankSacrifices({ entry, rank, inventory }: { entry: SyndicateVendorEntry | null; rank: number; inventory: Inventory }) {
    if (!entry?.rankUps?.length) return <WorkspaceEmptyState title="No rank-up sacrifices recorded" description="This syndicate has no published sacrifice list in the current catalog." />;
    const upcoming = entry.rankUps.filter((requirement) => requirement.rank > rank);
    if (upcoming.length === 0) return <WorkspaceEmptyState title="All ranks unlocked" description="You have reached the highest rank-up sacrifice tier for this syndicate." />;
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {upcoming.map((requirement) => (
                <WorkspaceSection key={requirement.rank} title={`Rank ${requirement.rank}`} subtitle="Required sacrifices and owned counts.">
                    <div className="space-y-2">
                        {requirement.costs.map((cost, index) => {
                            const ids = cost.kind === "item" ? [...getCatalogIdentityIds(cost.name), ...(FULL_CATALOG.nameIndex[cost.name.toLowerCase()] ?? [])] : [];
                            const owned = cost.kind === "item" ? Math.max(...ids.map((id) => inventory.counts[id] ?? 0), 0) : undefined;
                            return (
                                <div key={index} className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 text-xs">
                                    <span className="text-[color:var(--wf-text)]">{costText(cost)}</span>
                                    {cost.kind === "item" && owned !== undefined ? (
                                        <span className={owned >= cost.qty ? "font-semibold text-[color:var(--wf-success)]" : "font-semibold text-[color:var(--wf-warning)]"}>
                                            Owned {owned}/{cost.qty}
                                        </span>
                                    ) : null}
                                </div>
                            );
                        })}
                    </div>
                </WorkspaceSection>
            ))}
        </div>
    );
}

function ConflictSimulator({ canon, pledgedIds, setPledged }: { canon: CanonicalSyndicate; pledgedIds: string[]; setPledged: (id: string, value: boolean) => void }) {
    const primary = useMemo(() => CANONICAL_SYNDICATES.filter((item) => item.tab === "primary"), []);
    const currentNet = useMemo(() => computeNetRatesForPrimary(primary, pledgedIds), [pledgedIds, primary]);
    return (
        <div className="space-y-4">
            <WorkspaceSection title="Pledge Conflict Simulator" subtitle={`Exact ally, opposed, and enemy relationship matrix for ${canon.name}.`}>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {primary.map((item) => (
                        <label key={item.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)]">
                            <input
                                type="radio"
                                name="active-relay-pledge"
                                className="h-4 w-4 accent-[var(--wf-accent-primary)]"
                                checked={pledgedIds.includes(item.id)}
                                onChange={() => setPledged(item.id, true)}
                            />
                        {item.name}
                    </label>
                ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[color:var(--wf-text-muted)]">Only one Relay pledge can be active; selecting another switches the pledge.</span>
                    {pledgedIds.length > 0 ? <button type="button" className={tokenButton(false)} onClick={() => setPledged(pledgedIds[0], false)}>Clear active pledge</button> : null}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                    {currentNet.map((row) => (
                        <span key={row.id} className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs text-[color:var(--wf-text-muted)]">
                            {row.name}: {formatNet(row.net)}
                        </span>
                    ))}
                </div>
            </WorkspaceSection>
            <WorkspaceSection title="Single-pledge planning" subtitle="The relationship preview is based on the one active Relay pledge selected above.">
                <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">Use the balance guide on the Syndicates page for the zero-balancing trios or the opt-in 2:1 four-syndicate rotations. This simulator intentionally never applies a multi-pledge combination.</p>
            </WorkspaceSection>
        </div>
    );
}

function SyndicateCard({ canon, state, selected, pledgedCount, onSelect, onPledge, onUpdate }: { canon: CanonicalSyndicate; state: SyndicateState | undefined; selected: boolean; pledgedCount: number; onSelect: () => void; onPledge: (value: boolean) => void; onUpdate: (patch: Partial<SyndicateState>) => void }) {
    const rank = canon.isFaction ? clamp(state?.rank ?? 0, -2, 5) : clamp(state?.rank ?? 0, 0, canon.maxRank ?? 5);
    const standing = state?.standing ?? 0;
    const range = standingRangeForSyndicate(canon, rank);
    const percent = progressPercent(canon, rank, standing);
    const pledged = Boolean(state?.pledged);
    const icon = syndicateIconUrl(canon.iconFile);
    return (
        <div
            role="button"
            tabIndex={0}
            onClick={onSelect}
            onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect();
                }
            }}
            className={`flex w-full min-w-0 flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-colors ${selected ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"}`}
        >
            <div>
                <div className="flex min-w-0 items-start gap-3">
                    {icon ? <img src={icon} alt="" className="h-11 w-11 shrink-0 object-contain" /> : <span className="h-11 w-11 shrink-0 rounded-xl bg-[color:var(--wf-surface-soft)]" />}
                    <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-[color:var(--wf-text-strong)]">{canon.name}</div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-[color:var(--wf-text-muted)]">{canon.detail}</div>
                    </div>
                    {canon.isFaction ? (
                        <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5 text-[10px] text-[color:var(--wf-text-muted)]">
                            {pledged ? "Pledged" : "Unpledged"}
                        </span>
                    ) : null}
                </div>

                {hasRanksForSyndicate(canon) ? (
                    <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-[color:var(--wf-text-muted)]">
                            Rank {rank}{range ? ` · ${formatRange(range.min, range.max)}` : ""}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <button
                                type="button"
                                aria-label={`Decrease ${canon.name} rank`}
                                className="min-h-10 min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onUpdate({ rank: canon.isFaction ? clamp(rank - 1, -2, 5) : clamp(rank - 1, 0, canon.maxRank ?? 5) });
                                }}
                            >
                                −
                            </button>
                            <button
                                type="button"
                                aria-label={`Increase ${canon.name} rank`}
                                className="min-h-10 min-w-10 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-sm font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onUpdate({ rank: canon.isFaction ? clamp(rank + 1, -2, 5) : clamp(rank + 1, 0, canon.maxRank ?? 5) });
                                }}
                            >
                                +
                            </button>
                        </span>
                    </div>
                ) : null}

                {canon.model === "standing" || canon.model === "event-standing" || canon.id === SY.NIGHTCAP ? (
                    <div className="mt-3">
                        <div className="mb-1 flex justify-between text-[11px] text-[color:var(--wf-text-muted)]">
                            <span>{canon.id === SY.NIGHTCAP ? "Progress" : "Standing"}</span>
                            <span>{range ? `${standing.toLocaleString()} / ${range.max.toLocaleString()} (${percent}%)` : `${percent}%`}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]">
                            <div className="h-full rounded-full bg-[color:var(--wf-progress-fill)]" style={{ width: `${percent}%` }} />
                        </div>
                        <input
                            aria-label={`${canon.name} standing`}
                            className="mt-2 min-h-10 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text-strong)]"
                            type="number"
                            value={standing}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => onUpdate({ standing: parseIntSafeSigned(event.target.value), standingKnown: true, standingSource: "manual" })}
                        />
                    </div>
                ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                {canon.isFaction ? (
                    <button
                        type="button"
                        role="switch"
                        aria-checked={pledged}
                        className={tokenButton(pledged)}
                        onClick={(event) => {
                            event.stopPropagation();
                            if (pledged || pledgedCount < 3) onPledge(!pledged);
                        }}
                    >
                        {pledged ? "Pledge active" : "Switch pledge"}
                    </button>
                ) : <span />}
                <button
                    type="button"
                    className="min-h-10 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)]"
                    onClick={(event) => {
                        event.stopPropagation();
                        onSelect();
                    }}
                >
                    Offerings & Details →
                </button>
            </div>
        </div>
    );
}

const EMPTY_EVIDENCE: Record<string, boolean> = {};

export default function SyndicatesGrid() {
    const playerSyndicates = useTrackerStore((store) => store.state.syndicates) ?? EMPTY_SYNDICATES;
    const inventory = useTrackerStore((store) => store.state.inventory);
    const evidence = useTrackerStore((store) => store.state.vendorAcquisitionEvidence) ?? EMPTY_EVIDENCE;
    const upsertSyndicate = useTrackerStore((store) => store.upsertSyndicate);
    const overlay = useMemo(() => new Map(playerSyndicates.map((item) => [item.id, item])), [playerSyndicates]);
    const visible = CANONICAL_SYNDICATES;
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [inspectorTab, setInspectorTab] = useState<InspectorTab>("offerings");
    const selectedCanon = visible.find((item) => item.id === selectedId) ?? null;
    const pledgedIds = useMemo(() => visible.filter((item) => item.isFaction && overlay.get(item.id)?.pledged).map((item) => item.id), [overlay, visible]);
    const activePledgeId = pledgedIds[0] ?? null;
    useEffect(() => {
        // Older imports and the former UI could persist several relay pledges.
        // Keep the first one and repair the persisted state before rendering it.
        if (pledgedIds.length <= 1) return;
        const keep = pledgedIds[0];
        for (const id of pledgedIds.slice(1)) {
            upsertSyndicate({ id, name: visible.find((item) => item.id === id)?.name ?? id, pledged: false });
        }
        upsertSyndicate({ id: keep, name: visible.find((item) => item.id === keep)?.name ?? keep, pledged: true });
    }, [pledgedIds, upsertSyndicate, visible]);
    const setPledged = (id: string, value: boolean) => {
        if (!visible.some((item) => item.id === id && item.isFaction)) return;
        if (value) {
            for (const item of visible) {
                if (item.isFaction && item.id !== id && overlay.get(item.id)?.pledged) {
                    upsertSyndicate({ id: item.id, name: item.name, pledged: false });
                }
            }
        }
        upsertSyndicate({ id, name: visible.find((item) => item.id === id)?.name ?? id, pledged: value });
    };
    const effectiveState = (id: string): SyndicateState | undefined => {
        const state = overlay.get(id);
        if (!state || !state.pledged || id === activePledgeId) return state;
        return { ...state, pledged: false };
    };
    const groups = useMemo(
        () => ["Relay 6-Faction", "Open World", "Hub & Story", "Misc"].map((label) => ({ label, items: visible.filter((item) => groupLabel(item) === label) })).filter((group) => group.items.length),
        [visible]
    );

    return (
        <div className="min-w-0">
            <WorkspaceCommandBar className="mb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Syndicate network</div>
                        <div className="text-xs text-[color:var(--wf-text-muted)]">Select any syndicate to open its offerings, sacrifices, and pledge simulator.</div>
                    </div>
                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-xs font-medium text-[color:var(--wf-text-muted)]">
                        {activePledgeId ? `Active: ${findCanonNameById(activePledgeId)}` : "No active Relay pledge"}
                    </span>
                </div>
            </WorkspaceCommandBar>

            {groups.map((group) => (
                <section key={group.label} className="mb-6">
                    <h2 className="mb-3 px-1 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">{group.label}</h2>
                    <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {group.items.map((canon) => (
                            <SyndicateCard
                                key={canon.id}
                                canon={canon}
                                state={effectiveState(canon.id)}
                                selected={selectedId === canon.id}
                                pledgedCount={activePledgeId ? 1 : 0}
                                onSelect={() => {
                                    setSelectedId(canon.id);
                                    setInspectorTab("offerings");
                                }}
                                onPledge={(value) => setPledged(canon.id, value)}
                                onUpdate={(patch) => {
                                    const next = { ...patch };
                                    if (canon.id === SY.NIGHTCAP && typeof patch.standing === "number") next.rank = nightcapRankFromMushrooms(patch.standing);
                                    upsertSyndicate({ id: canon.id, name: canon.name, ...next });
                                }}
                            />
                        ))}
                    </div>
                </section>
            ))}

            {selectedCanon ? (
                <SyndicateModal
                    canon={selectedCanon}
                    state={effectiveState(selectedCanon.id)}
                    entry={getSyndicateVendorEntry(selectedCanon.id)}
                    inventory={inventory}
                    evidence={evidence}
                    selectedTab={inspectorTab}
                    setSelectedTab={setInspectorTab}
                    pledgedIds={pledgedIds}
                    setPledged={setPledged}
                    onClose={() => setSelectedId(null)}
                />
            ) : null}
        </div>
    );
}
