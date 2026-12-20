import { useMemo, useState } from "react";
import { useTrackerStore } from "../../store/store";
import { SY } from "../../domain/ids/syndicateIds";
import type { Inventory, SyndicateState } from "../../domain/types";
import { getSyndicateVendorEntry, type SyndicateCostLine, type SyndicateOffering, type SyndicateVendorEntry } from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import { getOfferingOwnership } from "../../domain/syndicates/offeringOwnership";
import { getOfferingRankGate } from "../../domain/syndicates/offeringRankGate";
import { getGoalCatalogKindForCatalogId } from "../../domain/goals/catalogGoals";
import { getCatalogIdentityIds } from "../../domain/catalog/catalogIdentity";
import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import { ItemAcquisitionMethods } from "../acquisition/ItemAcquisitionMethods";
import { WorkspaceAction, WorkspaceCommandBar, WorkspaceEmptyState, WorkspacePillButton, WorkspaceSection, WorkspaceSplitPane } from "../workspace/WorkspaceChrome";
import { CANONICAL_SYNDICATES, syndicateIconUrl, type CanonicalSyndicate } from "./syndicateData";
import { SynthesisTargetsPanel } from "./SimarisSynthesisModal";
import {
    clamp,
    computeNetRatesForPrimary,
    computeRankedCombos,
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
type OfferingFilter = "all" | "owned" | "goal";
type OfferingWithVendor = SyndicateOffering & { vendorId: string; vendorName: string; vendorRankRequired?: number };

function tokenButton(active = false): string {
    return active
        ? "rounded-xl border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-selection-text)]"
        : "rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]";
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
    if (canon.tab === "primary") return "Relay";
    if (["cetus", "fortuna", "necralisk"].includes(canon.tab)) return "Open-World";
    if (["chrysalith", "1999"].includes(canon.tab)) return "Hub";
    return "Misc";
}

function progressPercent(canon: CanonicalSyndicate, rank: number, standing: number): number {
    const range = standingRangeForSyndicate(canon, rank);
    if (!range || range.max <= range.min) return canon.model === "no-standing" ? 0 : 100;
    return Math.round(clamp(((standing - range.min) / (range.max - range.min)) * 100, 0, 100));
}

function Inspector(props: {
    canon: CanonicalSyndicate;
    state: SyndicateState | undefined;
    entry: SyndicateVendorEntry | null;
    inventory: Inventory;
    evidence: Record<string, boolean>;
    selectedTab: InspectorTab;
    setSelectedTab: (tab: InspectorTab) => void;
    pledgedIds: string[];
    setPledged: (id: string, value: boolean) => void;
}) {
    const { canon, state, entry, inventory, evidence, selectedTab, setSelectedTab, pledgedIds, setPledged } = props;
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
        if (filter === "goal" && !isGoal) return false;
        return !query.trim() || `${offering.name} ${offering.notes ?? ""}`.toLowerCase().includes(query.trim().toLowerCase());
    }), [canon.id, evidence, filter, goalIds, inventory, offerings, query]);

    const rank = state?.rank ?? 0;
    const tabs: Array<{ id: InspectorTab; label: string }> = [
        { id: "offerings", label: "Offerings" },
        { id: "sacrifices", label: "Rank-Up Sacrifices" },
        ...(canon.isFaction ? [{ id: "conflict" as const, label: "Pledge Simulator" }] : []),
        ...(canon.id === SY.CEPHALON_SIMARIS ? [{ id: "simaris" as const, label: "Synthesis Targets" }] : []),
    ];

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="shrink-0 border-b border-[color:var(--wf-border-subtle)] p-4">
                <div className="flex items-center gap-3">
                    {syndicateIconUrl(canon.iconFile) ? <img src={syndicateIconUrl(canon.iconFile)!} alt="" className="h-10 w-10 shrink-0 object-contain" /> : null}
                    <div className="min-w-0"><h2 className="truncate text-lg font-semibold text-[color:var(--wf-text-strong)]">{canon.name}</h2><p className="text-xs text-[color:var(--wf-text-muted)]">{canon.detail}</p></div>
                </div>
                <div className="mt-3 flex max-w-full flex-wrap gap-1 overflow-x-auto">
                    {tabs.map((tab) => <button key={tab.id} type="button" className={tokenButton(selectedTab === tab.id)} onClick={() => setSelectedTab(tab.id)}>{tab.label}</button>)}
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
                {selectedTab === "offerings" ? <>
                    <WorkspaceCommandBar className="mb-3">
                        <input className={fieldClass()} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search offerings…" aria-label="Search offerings" />
                        <div className="mt-2 flex flex-wrap gap-1">{(["all", "owned", "goal"] as const).map((value) => <WorkspacePillButton key={value} label={value === "all" ? "All" : value === "owned" ? "Owned" : "Goals"} active={filter === value} onClick={() => setFilter(value)} />)}</div>
                    </WorkspaceCommandBar>
                    {visibleOfferings.length === 0 ? <WorkspaceEmptyState title="No offerings match" description="Adjust the search or filter to view this vendor's catalog." /> : <div className="space-y-2">
                        {visibleOfferings.map((offering) => {
                            const ownership = getOfferingOwnership(offering, offering.vendorId, canon.id, inventory, evidence);
                            const isGoal = offering.catalogId ? goalIds.has(offering.catalogId) : false;
                            const rankGate = getOfferingRankGate(offering, offering.vendorId, canon.id, offering.vendorRankRequired);
                            const rankRequired = rankGate.kind === "rank" ? rankGate.rank : offering.rankRequired;
                            return <div key={`${offering.vendorId}-${offering.name}`} className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3">
                                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="font-semibold text-[color:var(--wf-text-strong)]">{offering.name}</div><div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[color:var(--wf-text-muted)]"><span>{offering.vendorName}</span>{rankRequired !== undefined ? <span>Rank {rankRequired}</span> : null}{ownership.status === "owned" ? <span className="text-[color:var(--wf-success)]">Owned ×{ownership.quantity ?? 1}</span> : null}{isGoal ? <span className="text-[color:var(--wf-accent-text)]">Goal</span> : null}</div></div><div className="flex shrink-0 flex-wrap justify-end gap-1">{offering.catalogId ? <WorkspaceAction className="min-h-9 px-2 text-xs" onClick={() => addGoalCatalog(offering.catalogId!, 1, getGoalCatalogKindForCatalogId(offering.catalogId!))}>{isGoal ? "Goal added" : "Add to Goal"}</WorkspaceAction> : null}<button type="button" className={tokenButton(ownership.status === "owned")} onClick={() => { if (!ownership.catalogId && !ownership.wallet) setVendorEvidence(`manual::${canon.id}::${offering.vendorId}::${offering.name}`, !ownership.manual); }}>{ownership.status === "owned" ? "Owned" : "Track"}</button></div></div>
                                <div className="mt-2 flex flex-wrap gap-1.5">{offering.costs.length ? offering.costs.map((cost, index) => <span key={index} className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">{costText(cost)}</span>) : <span className="text-xs text-[color:var(--wf-text-dim)]">Price not listed</span>}</div>
                                {offering.catalogId ? <div className="mt-3 border-t border-[color:var(--wf-border-subtle)] pt-3"><div className="mb-2 text-xs font-semibold text-[color:var(--wf-text-muted)]">Acquisition info</div><ItemAcquisitionMethods catalogId={offering.catalogId} defaultExpanded /></div> : null}
                            </div>;
                        })}
                    </div>}
                </> : selectedTab === "sacrifices" ? <RankSacrifices entry={entry} rank={rank} inventory={inventory} /> : selectedTab === "conflict" ? <ConflictSimulator canon={canon} pledgedIds={pledgedIds} setPledged={setPledged} /> : <SynthesisTargetsPanel />}
            </div>
        </div>
    );
}

function RankSacrifices({ entry, rank, inventory }: { entry: SyndicateVendorEntry | null; rank: number; inventory: Inventory }) {
    if (!entry?.rankUps?.length) return <WorkspaceEmptyState title="No rank-up sacrifices recorded" description="This syndicate has no published sacrifice list in the current catalog." />;
    return <div className="space-y-2">{entry.rankUps.filter((requirement) => requirement.rank > rank).map((requirement) => <WorkspaceSection key={requirement.rank} title={`Rank ${requirement.rank}`} subtitle="Required sacrifices and owned counts.">
        <div className="space-y-2">{requirement.costs.map((cost, index) => {
            const ids = cost.kind === "item" ? [...getCatalogIdentityIds(cost.name), ...(FULL_CATALOG.nameIndex[cost.name.toLowerCase()] ?? [])] : [];
            const owned = cost.kind === "item" ? Math.max(...ids.map((id) => inventory.counts[id] ?? 0), 0) : undefined;
            return <div key={index} className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs"><span className="text-[color:var(--wf-text)]">{costText(cost)}</span>{cost.kind === "item" && owned !== undefined ? <span className={owned >= cost.qty ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-warning)]"}>Owned {owned}/{cost.qty}</span> : null}</div>;
        })}</div>
    </WorkspaceSection>)}</div>;
}

function ConflictSimulator({ canon, pledgedIds, setPledged }: { canon: CanonicalSyndicate; pledgedIds: string[]; setPledged: (id: string, value: boolean) => void }) {
    const primary = useMemo(() => CANONICAL_SYNDICATES.filter((item) => item.tab === "primary"), []);
    const currentNet = useMemo(() => computeNetRatesForPrimary(primary, pledgedIds), [pledgedIds, primary]);
    const recommendations = useMemo(() => computeRankedCombos(primary).filter((combo) => combo.ids.length > 0).slice(0, 6), [primary]);
    return <div className="space-y-4"><WorkspaceSection title="Pledge Conflict Simulator" subtitle={`Exact ally, opposed, and enemy relationship matrix for ${canon.name}.`}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{primary.map((item) => <label key={item.id} className="flex min-h-10 items-center gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs"><input type="checkbox" checked={pledgedIds.includes(item.id)} disabled={!pledgedIds.includes(item.id) && pledgedIds.length >= 3} onChange={(event) => setPledged(item.id, event.target.checked)} />{item.name}</label>)}</div>
        <div className="mt-3 flex flex-wrap gap-1.5">{currentNet.map((row) => <span key={row.id} className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-[11px] text-[color:var(--wf-text-muted)]">{row.name}: {formatNet(row.net)}</span>)}</div>
    </WorkspaceSection><WorkspaceSection title="Recommended combinations"><div className="space-y-2">{recommendations.map((combo) => <div key={combo.ids.join("-")} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs"><span>{combo.ids.map(findCanonNameById).join(" + ")} · {combo.posCount} positive / {combo.negCount} negative</span><button type="button" className={tokenButton(false)} onClick={() => { primary.forEach((item) => setPledged(item.id, combo.ids.includes(item.id))); }}>Apply</button></div>)}</div></WorkspaceSection></div>;
}

function SyndicateCard({ canon, state, selected, pledgedCount, onSelect, onPledge, onUpdate }: { canon: CanonicalSyndicate; state: SyndicateState | undefined; selected: boolean; pledgedCount: number; onSelect: () => void; onPledge: (value: boolean) => void; onUpdate: (patch: Partial<SyndicateState>) => void }) {
    const rank = canon.isFaction ? clamp(state?.rank ?? 0, -2, 5) : clamp(state?.rank ?? 0, 0, canon.maxRank ?? 5);
    const standing = state?.standing ?? 0;
    const range = standingRangeForSyndicate(canon, rank);
    const percent = progressPercent(canon, rank, standing);
    const pledged = Boolean(state?.pledged);
    const icon = syndicateIconUrl(canon.iconFile);
    return <div role="button" tabIndex={0} onClick={onSelect} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(); } }} className={`w-full min-w-0 rounded-2xl border p-3 text-left transition-colors ${selected ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"}`}>
        <div className="flex min-w-0 items-start gap-3">{icon ? <img src={icon} alt="" className="h-10 w-10 shrink-0 object-contain" /> : <span className="h-10 w-10 shrink-0 rounded-xl bg-[color:var(--wf-surface-soft)]" />}<div className="min-w-0 flex-1"><div className="truncate font-semibold text-[color:var(--wf-text-strong)]">{canon.name}</div><div className="mt-0.5 line-clamp-2 text-xs text-[color:var(--wf-text-muted)]">{canon.detail}</div></div>{canon.isFaction ? <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5 text-[10px] text-[color:var(--wf-text-muted)]">{pledged ? "Pledged" : "Unpledged"}</span> : null}</div>
        {hasRanksForSyndicate(canon) ? <div className="mt-3 flex items-center justify-between gap-2"><span className="text-xs text-[color:var(--wf-text-muted)]">Rank {rank}{range ? ` · ${formatRange(range.min, range.max)}` : ""}</span><span className="flex items-center gap-1"><button type="button" aria-label={`Decrease ${canon.name} rank`} className="min-h-[36px] min-w-[36px] rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]" onClick={(event) => { event.stopPropagation(); onUpdate({ rank: canon.isFaction ? clamp(rank - 1, -2, 5) : clamp(rank - 1, 0, canon.maxRank ?? 5) }); }}>−</button><button type="button" aria-label={`Increase ${canon.name} rank`} className="min-h-[36px] min-w-[36px] rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]" onClick={(event) => { event.stopPropagation(); onUpdate({ rank: canon.isFaction ? clamp(rank + 1, -2, 5) : clamp(rank + 1, 0, canon.maxRank ?? 5) }); }}>+</button></span></div> : null}
        {canon.model === "standing" || canon.model === "event-standing" || canon.id === SY.NIGHTCAP ? <div className="mt-3"><div className="mb-1 flex justify-between text-[11px] text-[color:var(--wf-text-muted)]"><span>{canon.id === SY.NIGHTCAP ? "Progress" : "Standing"}</span><span>{percent}%</span></div><div className="h-2 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)]"><div className="h-full rounded-full bg-[color:var(--wf-progress-fill)]" style={{ width: `${percent}%` }} /></div><input aria-label={`${canon.name} standing`} className="mt-2 min-h-9 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-xs text-[color:var(--wf-text-strong)]" type="number" value={standing} onClick={(event) => event.stopPropagation()} onChange={(event) => onUpdate({ standing: parseIntSafeSigned(event.target.value), standingKnown: true, standingSource: "manual" })} /></div> : null}
        {canon.isFaction ? <span role="switch" aria-checked={pledged} className={tokenButton(pledged) + " mt-3 inline-flex min-h-[36px] items-center"} onClick={(event) => { event.stopPropagation(); if (pledged || pledgedCount < 3) onPledge(!pledged); }}>{pledged ? "Pledge active" : "Pledge"}</span> : null}
    </div>;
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
    const setPledged = (id: string, value: boolean) => upsertSyndicate({ id, name: visible.find((item) => item.id === id)?.name ?? id, pledged: value });
    const groups = useMemo(() => ["Relay", "Open-World", "Hub", "Misc"].map((label) => ({ label, items: visible.filter((item) => groupLabel(item) === label) })).filter((group) => group.items.length), [visible]);
    const master = <div className="min-h-0 flex-1 overflow-y-auto"><WorkspaceCommandBar className="mb-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Syndicate network</div><div className="text-xs text-[color:var(--wf-text-muted)]">Select a syndicate to open its persistent dossier.</div></div><span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-xs text-[color:var(--wf-text-muted)]">{pledgedIds.length}/3 pledged</span></div></WorkspaceCommandBar>{groups.map((group) => <section key={group.label} className="mb-4"><h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">{group.label}</h2><div className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">{group.items.map((canon) => <SyndicateCard key={canon.id} canon={canon} state={overlay.get(canon.id)} selected={selectedId === canon.id} pledgedCount={pledgedIds.length} onSelect={() => { setSelectedId(canon.id); setInspectorTab("offerings"); }} onPledge={(value) => setPledged(canon.id, value)} onUpdate={(patch) => { const next = { ...patch }; if (canon.id === SY.NIGHTCAP && typeof patch.standing === "number") next.rank = nightcapRankFromMushrooms(patch.standing); upsertSyndicate({ id: canon.id, name: canon.name, ...next }); }} />)}</div></section>)}</div>;
    const inspector = selectedCanon ? <Inspector canon={selectedCanon} state={overlay.get(selectedCanon.id)} entry={getSyndicateVendorEntry(selectedCanon.id)} inventory={inventory} evidence={evidence} selectedTab={inspectorTab} setSelectedTab={setInspectorTab} pledgedIds={pledgedIds} setPledged={setPledged} /> : null;
    return <WorkspaceSplitPane master={master} inspector={inspector} inspectorOpen={Boolean(selectedCanon)} inspectorTitle={selectedCanon?.name ?? "Syndicate inspector"} onCloseInspector={() => setSelectedId(null)} emptyInspector={<WorkspaceEmptyState title="Select a syndicate" description="Choose a card to inspect offerings, sacrifices, and pledge relationships." />} className="min-h-0" masterClassName="min-h-0" inspectorClassName="min-h-0" />;
}
