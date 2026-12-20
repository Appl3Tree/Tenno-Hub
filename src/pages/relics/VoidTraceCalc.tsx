import { useMemo, useState } from "react";
import { useTrackerStore } from "../../store/store";
import { getAllRelics } from "../../domain/catalog/relicCatalog";
import { VOID_TRACES_ID } from "../../domain/items/relicRefinementInputs";
import { InfoHint } from "../../ui/components/InfoHint";
import { WorkspacePanel, WorkspaceSegmented, WorkspaceSegmentedButton } from "../../components/workspace/WorkspaceChrome";
import {
    REFINEMENT_DEFINITIONS,
    calculateRelicEfficiency,
    compareDucatValue,
    getVoidTraceCapacity,
    recommendRefinement,
    type RelicRarity,
    type RefinementTier,
} from "../../domain/logic/relicEfficiency";

const REFINEMENT_TIERS: RefinementTier[] = ["Intact", "Exceptional", "Flawless", "Radiant"];
const RARITIES: RelicRarity[] = ["Rare", "Uncommon", "Common"];

export interface VoidTraceCalcProps {
    selectedRelicKey?: string;
    compact?: boolean;
}

export default function VoidTraceCalc({ selectedRelicKey, compact = false }: VoidTraceCalcProps = {}) {
    const ownedTraces = useTrackerStore((state) => Number(state.state.inventory.counts?.[VOID_TRACES_ID] ?? 0));
    const [traces, setTraces] = useState(() => ownedTraces);
    const [target, setTarget] = useState<RefinementTier>("Radiant");
    const [rarity, setRarity] = useState<RelicRarity>("Rare");
    const [runs, setRuns] = useState(10);
    const [overrideRelicId, setOverrideRelicId] = useState<string | null>(null);
    const [trackedPropKey, setTrackedPropKey] = useState(selectedRelicKey);
    if (selectedRelicKey !== trackedPropKey) {
        setTrackedPropKey(selectedRelicKey);
        setOverrideRelicId(null);
    }
    const selectedRelicId = overrideRelicId ?? selectedRelicKey ?? "";
    const masteryRank = useTrackerStore((state) => state.state.player?.masteryRank);
    const { capacity: traceCapacity, isDefaultMr0 } = getVoidTraceCapacity(masteryRank);
    const allRelics = useMemo(() => getAllRelics(), []);
    const selectedRelic = useMemo(
        () => (selectedRelicId ? allRelics.find((relic) => relic.key === selectedRelicId) ?? null : null),
        [allRelics, selectedRelicId],
    );
    const targetLevel = REFINEMENT_DEFINITIONS.find((entry) => entry.tier === target) ?? REFINEMENT_DEFINITIONS[0];
    const canRefine = targetLevel.traces > 0 ? Math.floor(traces / targetLevel.traces) : Infinity;
    const recommendation = recommendRefinement(rarity);
    const solo = useMemo(() => calculateRelicEfficiency(target, rarity, 1), [target, rarity]);
    const squad = useMemo(() => calculateRelicEfficiency(target, rarity, 4), [target, rarity]);
    const ducatValue = useMemo(() => {
        if (selectedRelic) {
            return compareDucatValue(
                selectedRelic.rewards.map((reward) => ({
                    rarity: reward.rarity as RelicRarity,
                    itemName: reward.itemName,
                })),
            );
        }
        return compareDucatValue([
            { rarity: "Common", itemName: "Common slot" },
            { rarity: "Common", itemName: "Common slot" },
            { rarity: "Common", itemName: "Forma Blueprint" },
            { rarity: "Uncommon", itemName: "Uncommon slot" },
            { rarity: "Uncommon", itemName: "Uncommon slot" },
            { rarity: "Rare", itemName: "Rare slot" },
        ]);
    }, [selectedRelic]);

    return (
        <div className={compact ? "space-y-3" : "grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2"}>
            <WorkspacePanel className={compact ? "p-3" : "p-4"}>
                <div className={compact ? "mb-1 text-sm font-semibold text-[color:var(--wf-text-strong)]" : "mb-1 text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Void Trace Budget</div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-4 text-sm text-[color:var(--wf-text-muted)]"}>Plan refinement and compare solo or Radshare odds.</p>
                <div className={compact ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-4 sm:grid-cols-2"}>
                    <div>
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <label className="block text-xs text-[color:var(--wf-text-muted)]">Void traces you have</label>
                            {ownedTraces > 0 && traces !== ownedTraces ? (
                                <button
                                    type="button"
                                    onClick={() => setTraces(Math.min(traceCapacity, ownedTraces))}
                                    className="min-h-8 text-[11px] font-medium text-[color:var(--wf-accent-text)] underline"
                                >
                                    Use owned ({ownedTraces.toLocaleString()})
                                </button>
                            ) : null}
                        </div>
                        <input type="number" min={0} max={traceCapacity} value={traces} onChange={(event) => setTraces(Math.max(0, Math.min(traceCapacity, Number(event.target.value) || 0)))} className="min-h-10 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm font-mono tabular-nums text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none" />
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-[color:var(--wf-text-dim)]">Max capacity: {traceCapacity.toLocaleString()} traces{isDefaultMr0 ? " (MR 0 default)" : ""} <InfoHint label="Void Trace capacity details">Warframe Void Trace capacity is 100 + 50 × Mastery Rank. When Mastery Rank is unset, MR 0 (100 traces) is used as the default.</InfoHint></div>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs text-[color:var(--wf-text-muted)]">Target refinement</label>
                        <WorkspaceSegmented className="grid w-full grid-cols-2 gap-1.5 border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] shadow-none">
                            {REFINEMENT_TIERS.map((tier) => <WorkspaceSegmentedButton key={tier} onClick={() => setTarget(tier)} active={target === tier} className="min-h-10 rounded-lg border border-[color:var(--wf-border-strong)] px-2 py-2 text-xs">{tier}</WorkspaceSegmentedButton>)}
                        </WorkspaceSegmented>
                    </div>
                </div>
                <div className="mt-4 rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] p-3">
                    <div className="text-sm text-[color:var(--wf-text)]">With <span className="font-semibold text-[color:var(--wf-text-strong)]">{traces.toLocaleString()} traces</span> you can refine to <span className="font-semibold text-[color:var(--wf-text-strong)]">{target}</span></div>
                    <div className="mt-1 text-2xl font-bold tabular-nums text-[color:var(--wf-text-strong)]">{canRefine === Infinity ? "∞" : canRefine.toLocaleString()}<span className="ml-2 text-sm font-normal text-[color:var(--wf-text-muted)]">times</span></div>
                    {targetLevel.traces > 0 && <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{targetLevel.traces} traces per refinement · {Math.max(0, traces - canRefine * targetLevel.traces).toLocaleString()} remaining</div>}
                </div>
            </WorkspacePanel>

            <WorkspacePanel className={compact ? "p-3" : "p-4"}>
                <div className={compact ? "mb-1 text-sm font-semibold text-[color:var(--wf-text-strong)]" : "mb-1 text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Target Part / Rarity Optimizer</div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-4 text-sm text-[color:var(--wf-text-muted)]"}>Compare expected runs and trace cost by rarity.</p>
                <div className="flex flex-wrap items-center gap-2">
                    {RARITIES.map((value) => (
                        <button
                            key={value}
                            type="button"
                            onClick={() => setRarity(value)}
                            className={`min-h-10 rounded-full border px-3 py-1 text-xs ${rarity === value ? "border-[color:var(--wf-accent-primary)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] font-semibold" : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-muted)]"}`}
                        >
                            {value}
                        </button>
                    ))}
                    <span className="ml-auto rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">Recommended: {recommendation.tier}</span>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {[solo, squad].map((result) => <div key={result.squadSize} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">{result.squadSize === 1 ? "Solo" : "4-player Radshare"}</div><div className="mt-1 font-mono text-sm tabular-nums text-[color:var(--wf-text)]">{(result.perRunProbability * 100).toFixed(2)}% per run</div><div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">~{result.expectedRuns.toFixed(2)} runs · ~{result.expectedTracesPerPlayer.toFixed(1)} traces/player</div></div>)}
                </div>
            </WorkspacePanel>

            <WorkspacePanel className={compact ? "p-3" : "p-4"}>
                <div className={compact ? "mb-1 text-sm font-semibold text-[color:var(--wf-text-strong)]" : "mb-1 text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Drop Rate Comparison</div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-4 text-sm text-[color:var(--wf-text-muted)]"}>Per-slot odds for a standard six-slot relic.</p>
                <div className="overflow-x-auto"><table className="w-full border-collapse text-xs sm:text-sm"><thead><tr className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)] sm:text-[11px]"><th className="pb-2 pr-2 text-left sm:pr-4">Refinement</th><th className="pb-2 pr-2 text-right sm:pr-4">Cost</th>{RARITIES.map((value) => <th key={value} className="pb-2 pr-2 text-right sm:pr-4">{value}</th>)}</tr></thead><tbody className="divide-y divide-[color:var(--wf-border-subtle)]">{REFINEMENT_DEFINITIONS.map((definition) => <tr key={definition.tier} className={definition.tier === target ? "bg-[color:var(--wf-selection)]" : ""}><td className="py-2 pr-2 font-medium text-[color:var(--wf-text-strong)] sm:pr-4">{definition.tier}</td><td className="py-2 pr-2 text-right font-mono tabular-nums text-[color:var(--wf-text-muted)] sm:pr-4">{definition.traces === 0 ? "free" : definition.traces}</td>{RARITIES.map((value) => <td key={value} className="py-2 pr-2 text-right font-mono tabular-nums text-[color:var(--wf-text)] sm:pr-4">{(definition.rates[value] * 100).toFixed(2)}%</td>)}</tr>)}</tbody></table></div>
            </WorkspacePanel>

            <WorkspacePanel className={compact ? "p-3" : "p-4"}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <div className={compact ? "text-sm font-semibold text-[color:var(--wf-text-strong)]" : "text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Best Ducat Value</div>
                    <select
                        aria-label="Select a Relic"
                        value={selectedRelicId}
                        onChange={(event) => setOverrideRelicId(event.target.value)}
                        className="min-h-10 max-w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2.5 py-1.5 text-xs text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus:outline-none"
                    >
                        <option value="">Synthetic 6-slot fallback</option>
                        {allRelics.map((relic) => <option key={relic.key} value={relic.key}>{relic.displayName}</option>)}
                    </select>
                </div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-3 text-sm text-[color:var(--wf-text-muted)]"}>{selectedRelic ? `Expected Ducat returns for ${selectedRelic.displayName}'s real six-slot reward table.` : "Expected Ducat returns for the synthetic six-slot fallback."}</p>
                <div className="grid grid-cols-2 gap-2"><div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3"><div className="text-[11px] text-[color:var(--wf-text-muted)]">Intact</div><div className="mt-1 font-mono text-lg tabular-nums text-[color:var(--wf-text-strong)]">{ducatValue.intact.toFixed(1)}</div></div><div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-3"><div className="text-[11px] text-[color:var(--wf-accent-text)]">Radiant</div><div className="mt-1 font-mono text-lg tabular-nums text-[color:var(--wf-text-strong)]">{ducatValue.radiant.toFixed(1)}</div></div></div>
            </WorkspacePanel>

            <WorkspacePanel className={compact ? "p-3" : "p-4 lg:col-span-2"}>
                <div className={compact ? "mb-1 text-sm font-semibold text-[color:var(--wf-text-strong)]" : "mb-1 text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Runs → Traces Earned</div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-4 text-sm text-[color:var(--wf-text-muted)]"}>Estimate traces from planned relic openings.</p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                        <label className="mb-1 block text-xs text-[color:var(--wf-text-muted)]">Planned runs</label>
                        <input type="number" min={1} max={1000} value={runs} onChange={(event) => setRuns(Math.max(1, Math.min(1000, Number(event.target.value) || 1)))} className="min-h-10 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm font-mono tabular-nums text-[color:var(--wf-text-strong)]" />
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-xs text-[color:var(--wf-text-muted)]">Estimated traces earned</div>
                        <div className="mt-0.5 text-xl font-bold tabular-nums text-[color:var(--wf-text-strong)]">{(runs * 6).toLocaleString()}</div>
                        <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">~6 traces/run average</div>
                    </div>
                </div>
            </WorkspacePanel>
        </div>
    );
}
