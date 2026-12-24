import { useId, useMemo, useState } from "react";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { useTrackerStore } from "../../store/store";
import { getAllRelics } from "../../domain/catalog/relicCatalog";
import { VOID_TRACES_ID } from "../../domain/items/relicRefinementInputs";
import { InfoHint } from "../../ui/components/InfoHint";
import { WorkspacePanel, WorkspaceSegmented, WorkspaceSegmentedButton } from "../../components/workspace/WorkspaceChrome";
import {
    REFINEMENT_DEFINITIONS,
    calculateRelicEfficiency,
    compareDucatValue,
    comparePlatValue,
    getVoidTraceCapacity,
    recommendRefinement,
    resolveRelicRewardDucats,
    type RelicRarity,
    type RelicRewardPriceLookup,
    type RefinementTier,
} from "../../domain/logic/relicEfficiency";
import {
    formatMarketPriceTooltip,
    formatPlatPrice,
    lookupMarketPrice,
    useMarketPrices,
} from "../../lib/warframeMarket";

const REFINEMENT_TIERS: RefinementTier[] = ["Intact", "Exceptional", "Flawless", "Radiant"];
const RARITIES: RelicRarity[] = ["Rare", "Uncommon", "Common"];
const VOID_TRACES_MIN_PER_RUN = 6;
const VOID_TRACES_AVG_PER_RUN = 18;
const VOID_TRACES_MAX_PER_RUN = 30;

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
    const [hasBooster, setHasBooster] = useState(false);
    const [overrideRelicId, setOverrideRelicId] = useState<string | null>(null);
    const tracesInputId = useId();
    const targetRefinementLabelId = useId();
    const ducatRelicSelectId = useId();
    const plannedRunsInputId = useId();
    const [trackedPropKey, setTrackedPropKey] = useState(selectedRelicKey);
    if (selectedRelicKey !== trackedPropKey) {
        setTrackedPropKey(selectedRelicKey);
        setOverrideRelicId(null);
    }
    const selectedRelicId = overrideRelicId ?? selectedRelicKey ?? "";
    const masteryRank = useTrackerStore((state) => state.state.player?.masteryRank);
    const { capacity: traceCapacity, isDefaultMr0 } = getVoidTraceCapacity(masteryRank);
    const allRelics = useMemo(() => getAllRelics(), []);
    const marketIndex = useMarketPrices();
    const rewardLookup = useMemo<RelicRewardPriceLookup>(
        () => (reward) => lookupMarketPrice(marketIndex, { catalogId: reward.catalogId, name: reward.itemName }),
        [marketIndex],
    );
    const selectedRelic = useMemo(
        () => (selectedRelicId ? allRelics.find((relic) => relic.key === selectedRelicId) ?? null : null),
        [allRelics, selectedRelicId],
    );
    const selectedRelicCatalogId = useMemo(() => {
        if (!selectedRelic) return "data:relic/lith";
        const [tier, code] = selectedRelic.key.trim().toLowerCase().split(/\s+/);
        return tier && code ? `data:relic/${tier}/${code}` : selectedRelic.key;
    }, [selectedRelic]);
    const targetLevel = REFINEMENT_DEFINITIONS.find((entry) => entry.tier === target) ?? REFINEMENT_DEFINITIONS[0];
    const canRefine = targetLevel.traces > 0 ? Math.floor(traces / targetLevel.traces) : Infinity;
    const recommendation = recommendRefinement(rarity);
    const solo = useMemo(() => calculateRelicEfficiency(target, rarity, 1), [target, rarity]);
    const squad = useMemo(() => calculateRelicEfficiency(target, rarity, 4), [target, rarity]);
    const boosterMultiplier = hasBooster ? 2 : 1;
    const minTracesPerRun = VOID_TRACES_MIN_PER_RUN * boosterMultiplier;
    const avgTracesPerRun = VOID_TRACES_AVG_PER_RUN * boosterMultiplier;
    const maxTracesPerRun = VOID_TRACES_MAX_PER_RUN * boosterMultiplier;
    const expectedTracesEarned = runs * avgTracesPerRun;
    const minTracesEarned = runs * minTracesPerRun;
    const maxTracesEarned = runs * maxTracesPerRun;
    const runsForOneTargetRefinement = targetLevel.traces > 0
        ? {
            avg: Math.ceil(targetLevel.traces / avgTracesPerRun),
            min: Math.ceil(targetLevel.traces / maxTracesPerRun),
            max: Math.ceil(targetLevel.traces / minTracesPerRun),
        }
        : null;
    const ducatValue = useMemo(() => {
        if (selectedRelic) {
            return compareDucatValue(selectedRelic.rewards, rewardLookup);
        }
        return compareDucatValue([
            { rarity: "Common", itemName: "Common slot" },
            { rarity: "Common", itemName: "Common slot" },
            { rarity: "Common", itemName: "Forma Blueprint" },
            { rarity: "Uncommon", itemName: "Uncommon slot" },
            { rarity: "Uncommon", itemName: "Uncommon slot" },
            { rarity: "Rare", itemName: "Rare slot" },
        ]);
    }, [rewardLookup, selectedRelic]);
    const platValue = useMemo(() => {
        if (!selectedRelic || !marketIndex) return null;
        return comparePlatValue(selectedRelic.rewards, rewardLookup);
    }, [marketIndex, rewardLookup, selectedRelic]);

    return (
        <div className={compact ? "space-y-3" : "grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2"}>
            <WorkspacePanel className={compact ? "p-3" : "p-4"}>
                <div className={compact ? "mb-1 text-sm font-semibold text-[color:var(--wf-text-strong)]" : "mb-1 text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Void Trace Budget</div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-4 text-sm text-[color:var(--wf-text-muted)]"}>Plan refinement and compare solo or Radshare odds.</p>
                <div className={compact ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-4 sm:grid-cols-2"}>
                    <div>
                        <div className="mb-1 flex items-center justify-between gap-2">
                            <label htmlFor={tracesInputId} className="block text-xs text-[color:var(--wf-text-muted)]">Void traces you have</label>
                            {ownedTraces > 0 && traces !== ownedTraces ? (
                                <button
                                    type="button"
                                    onClick={() => setTraces(Math.min(traceCapacity, ownedTraces))}
                                    className="min-h-11 px-1 text-[11px] font-medium text-[color:var(--wf-accent-text)] underline focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Use owned ({ownedTraces.toLocaleString()})
                                </button>
                            ) : null}
                        </div>
                        <input
                            id={tracesInputId}
                            type="number"
                            min={0}
                            max={traceCapacity}
                            value={traces}
                            onChange={(event) => setTraces(Math.max(0, Math.min(traceCapacity, Number(event.target.value) || 0)))}
                            className="min-h-11 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm font-mono tabular-nums text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        />
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-[color:var(--wf-text-dim)]">Max capacity: {traceCapacity.toLocaleString()} traces{isDefaultMr0 ? " (MR 0 default)" : ""} <InfoHint label="Void Trace capacity details">Warframe Void Trace capacity is 100 + 50 × Mastery Rank. When Mastery Rank is unset, MR 0 (100 traces) is used as the default.</InfoHint></div>
                    </div>
                    <div>
                        <div id={targetRefinementLabelId} className="mb-1 block text-xs text-[color:var(--wf-text-muted)]">Target refinement</div>
                        <div role="group" aria-labelledby={targetRefinementLabelId}>
                            <WorkspaceSegmented className="grid w-full grid-cols-2 gap-1.5 border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] shadow-none">
                                {REFINEMENT_TIERS.map((tier) => (
                                    <WorkspaceSegmentedButton
                                        key={tier}
                                        onClick={() => setTarget(tier)}
                                        active={target === tier}
                                        aria-pressed={target === tier}
                                        className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] px-2 py-2 text-xs focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        {tier}
                                    </WorkspaceSegmentedButton>
                                ))}
                            </WorkspaceSegmented>
                        </div>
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
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Target part rarity">
                    {RARITIES.map((value) => (
                        <button
                            key={value}
                            type="button"
                            aria-pressed={rarity === value}
                            onClick={() => setRarity(value)}
                            className={`min-h-11 rounded-full border px-3 py-1 text-xs focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] ${rarity === value ? "border-[color:var(--wf-accent-primary)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] font-semibold" : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-muted)]"}`}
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
                <div className="overflow-x-auto"><table className="w-full border-collapse text-xs sm:text-sm"><thead><tr className="text-[11px] uppercase tracking-wide text-[color:var(--wf-text-dim)]"><th className="pb-2 pr-2 text-left sm:pr-4">Refinement</th><th className="pb-2 pr-2 text-right sm:pr-4">Cost</th>{RARITIES.map((value) => <th key={value} className="pb-2 pr-2 text-right sm:pr-4">{value}</th>)}</tr></thead><tbody className="divide-y divide-[color:var(--wf-border-subtle)]">{REFINEMENT_DEFINITIONS.map((definition) => <tr key={definition.tier} className={definition.tier === target ? "bg-[color:var(--wf-selection)]" : ""}><td className="py-2 pr-2 font-medium text-[color:var(--wf-text-strong)] sm:pr-4">{definition.tier}</td><td className="py-2 pr-2 text-right font-mono tabular-nums text-[color:var(--wf-text-muted)] sm:pr-4">{definition.traces === 0 ? "free" : definition.traces}</td>{RARITIES.map((value) => <td key={value} className="py-2 pr-2 text-right font-mono tabular-nums text-[color:var(--wf-text)] sm:pr-4">{(definition.rates[value] * 100).toFixed(2)}%</td>)}</tr>)}</tbody></table></div>
            </WorkspacePanel>

            <WorkspacePanel className={compact ? "p-3" : "p-4"}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor={ducatRelicSelectId} className={compact ? "text-sm font-semibold text-[color:var(--wf-text-strong)]" : "text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Relic Value (Ducats &amp; Plat)</label>
                    <div className="flex max-w-full items-center gap-2">
                        <CatalogThumb
                            catalogId={selectedRelicCatalogId}
                            name={selectedRelic?.displayName ?? "Relic"}
                            refinement={target}
                            size="md"
                        />
                        <select
                            id={ducatRelicSelectId}
                            value={selectedRelicId}
                            onChange={(event) => setOverrideRelicId(event.target.value)}
                            className="min-h-11 min-w-0 max-w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-2.5 py-1.5 text-xs text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            <option value="">Synthetic 6-slot fallback</option>
                            {allRelics.map((relic) => <option key={relic.key} value={relic.key}>{relic.displayName}</option>)}
                        </select>
                    </div>
                </div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-3 text-sm text-[color:var(--wf-text-muted)]"}>{selectedRelic ? `Expected Ducat & Platinum returns and ${target} drop chances for ${selectedRelic.displayName}.` : "Expected Ducat returns for the synthetic six-slot fallback."}</p>
                <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-[11px] text-[color:var(--wf-text-muted)]">Intact</div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                            <span className="text-lg font-semibold text-[color:var(--wf-accent-gold)]">{ducatValue.intact.toFixed(1)}D</span>
                            {platValue ? (
                                <span className="text-sm font-semibold text-[color:var(--wf-accent-text)]">~{formatPlatPrice(platValue.intact)}</span>
                            ) : null}
                        </div>
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-3">
                        <div className="text-[11px] text-[color:var(--wf-accent-text)]">Radiant</div>
                        <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                            <span className="text-lg font-semibold text-[color:var(--wf-accent-gold)]">{ducatValue.radiant.toFixed(1)}D</span>
                            {platValue ? (
                                <span className="text-sm font-semibold text-[color:var(--wf-accent-text)]">~{formatPlatPrice(platValue.radiant)}</span>
                            ) : null}
                        </div>
                    </div>
                </div>
                {selectedRelic ? (
                    <div className="mt-3 space-y-1">
                        {selectedRelic.rewards.map((r, index) => {
                            const rate = targetLevel.rates[r.rarity as RelicRarity] * 100;
                            const isForma = /forma\s+blueprint/i.test(r.itemName);
                            const ducats = isForma ? 0 : resolveRelicRewardDucats(r, rewardLookup);
                            const price = !isForma && marketIndex
                                ? lookupMarketPrice(marketIndex, { catalogId: r.catalogId, name: r.itemName })
                                : null;
                            return (
                                <div
                                    key={`${r.itemName}-${index}`}
                                    className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-xs"
                                >
                                    <span className="flex min-w-0 items-center gap-2">
                                        <CatalogThumb catalogId={r.catalogId} name={r.itemName} batchCount={r.quantity} size="xs" />
                                        <span className="min-w-0 truncate font-medium text-[color:var(--wf-text)]">{r.itemName}</span>
                                    </span>
                                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                                        {ducats > 0 ? <span className="text-[color:var(--wf-accent-gold)]">{ducats}D</span> : null}
                                        {price && price.avgPrice !== null ? (
                                            <a
                                                href={price.marketUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                title={formatMarketPriceTooltip(price, marketIndex?.generatedAtIso)}
                                                className="rounded border border-[color:var(--wf-accent-border)]/60 bg-[color:var(--wf-accent-soft)] px-1 py-px text-[10px] font-semibold text-[color:var(--wf-accent-text)] hover:underline"
                                            >
                                                ~{formatPlatPrice(price.avgPrice)}
                                            </a>
                                        ) : null}
                                        <span className="text-[color:var(--wf-text-muted)]">
                                            {r.rarity} · {rate.toFixed(2)}%
                                        </span>
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                ) : null}
            </WorkspacePanel>

            <WorkspacePanel className={compact ? "p-3" : "p-4 lg:col-span-2"}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <div className={compact ? "text-sm font-semibold text-[color:var(--wf-text-strong)]" : "text-lg font-semibold text-[color:var(--wf-text-strong)]"}>Runs → Traces Earned</div>
                    <button
                        type="button"
                        aria-pressed={hasBooster}
                        onClick={() => setHasBooster((value) => !value)}
                        className={`min-h-11 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] ${
                            hasBooster
                                ? "border-[color:var(--wf-accent-gold)] bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-accent-gold)]"
                                : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                        }`}
                    >
                        Resource Booster (2×){hasBooster ? " · Active" : ""}
                    </button>
                </div>
                <p className={compact ? "mb-3 text-xs text-[color:var(--wf-text-muted)]" : "mb-4 text-sm text-[color:var(--wf-text-muted)]"}>
                    Void Fissures drop 6–30 Void Traces uniformly (18/run average, or 36/run with a 2× Resource Booster).{" "}
                    <a
                        href="https://wiki.warframe.com/w/Void_Traces"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-[color:var(--wf-accent-text)] underline hover:text-[color:var(--wf-text-strong)]"
                    >
                        Warframe Wiki: Void Traces
                    </a>
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                        <div>
                            <label htmlFor={plannedRunsInputId} className="mb-1 block text-xs text-[color:var(--wf-text-muted)]">Planned runs</label>
                            <input
                                id={plannedRunsInputId}
                                type="number"
                                min={1}
                                max={1000}
                                value={runs}
                                onChange={(event) => setRuns(Math.max(1, Math.min(1000, Number(event.target.value) || 1)))}
                                className="min-h-11 w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm font-mono tabular-nums text-[color:var(--wf-text-strong)] focus:border-[color:var(--wf-accent-border)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            />
                        </div>
                        {runsForOneTargetRefinement ? (
                            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                                One <span className="font-semibold text-[color:var(--wf-text-strong)]">{target}</span> refinement ({targetLevel.traces} traces):{" "}
                                <span className="font-mono font-semibold tabular-nums text-[color:var(--wf-text-strong)]">~{runsForOneTargetRefinement.avg} runs</span>{" "}
                                <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                                    (best {runsForOneTargetRefinement.min} · worst {runsForOneTargetRefinement.max})
                                </span>
                            </div>
                        ) : null}
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] p-3">
                        <div className="text-xs text-[color:var(--wf-text-muted)]">Expected traces earned ({avgTracesPerRun}/run avg)</div>
                        <div className="mt-0.5 text-xl font-bold tabular-nums text-[color:var(--wf-text-strong)]">{expectedTracesEarned.toLocaleString()}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[color:var(--wf-text-muted)]">
                            <span>Worst ({minTracesPerRun}/run): <strong className="font-mono tabular-nums text-[color:var(--wf-text-strong)]">{minTracesEarned.toLocaleString()}</strong></span>
                            <span>Best ({maxTracesPerRun}/run): <strong className="font-mono tabular-nums text-[color:var(--wf-text-strong)]">{maxTracesEarned.toLocaleString()}</strong></span>
                        </div>
                    </div>
                </div>
            </WorkspacePanel>
        </div>
    );
}
