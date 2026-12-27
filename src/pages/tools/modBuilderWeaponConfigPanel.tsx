import type { ReactNode } from "react";
import type { IncarnonTier, IncarnonWeaponRecord } from "../../domain/catalog/incarnonCatalog";
import type { WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { maxWeaponRank } from "../../domain/logic/capacityCalc";
import { fmt } from "./modBuilderExport";
import { InfoHint } from "../../ui/components/InfoHint";
import {
    INCARNON_TIER_LABELS,
    INCARNON_TIER_ORDER,
    VALENCE_ELEMENTS,
    type BuildCfg,
    type ValenceElement,
} from "./modBuilderHelpers";

export interface ModBuilderWeaponConfigPanelProps {
    weapon: WeaponEntry | null;
    buildCfg: BuildCfg;
    setBuildCfg: (updater: (prev: BuildCfg) => BuildCfg) => void;
    allowNonMax: boolean;
    setAllowNonMax: (value: boolean) => void;
    onlyOwned: boolean;
    setOnlyOwned: (value: boolean) => void;
    factionOn: boolean;
    onToggleFactionFocus: (active: boolean) => void;
    allowCatalyst: boolean;
    setAllowCatalyst: (value: boolean) => void;
    allowForma: boolean;
    setAllowForma: (value: boolean) => void;
    maxFormaAllowed: number;
    setMaxFormaAllowed: (value: number) => void;
    maxOptimizerForma: number;
    optExilus: boolean;
    setOptExilus: (value: boolean) => void;
    optArcane: boolean;
    setOptArcane: (value: boolean) => void;
    incarnonRecord: IncarnonWeaponRecord | null | undefined;
    selectedIncarnonTierCount: number;
    setIncarnonPickerTier: (tier: IncarnonTier | null) => void;
    children?: ReactNode;
}

export function ModBuilderWeaponConfigPanel({
    weapon,
    buildCfg,
    setBuildCfg,
    allowNonMax,
    setAllowNonMax,
    onlyOwned,
    setOnlyOwned,
    factionOn,
    onToggleFactionFocus,
    allowCatalyst,
    setAllowCatalyst,
    allowForma,
    setAllowForma,
    maxFormaAllowed,
    setMaxFormaAllowed,
    maxOptimizerForma,
    optExilus,
    setOptExilus,
    optArcane,
    setOptArcane,
    incarnonRecord,
    selectedIncarnonTierCount,
    setIncarnonPickerTier,
    children,
}: ModBuilderWeaponConfigPanelProps) {
    return (
        <>
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                {([
                    { label: "Allow Non-Maxed", active: allowNonMax, set: setAllowNonMax, desc: "Try lower-ranked mods so more fit within capacity." },
                    { label: "Owned Only", active: onlyOwned, set: setOnlyOwned, desc: "Only use owned mods at ranks with recorded copies. Copies whose rank is unknown are not used until assigned." },
                    { label: "Faction Focus", active: factionOn, set: onToggleFactionFocus, desc: "Apply the selected faction's damage-type modifiers. Choose a sourced enemy profile or enter custom target stats; faction-only pool mixes remain estimates." },
                    { label: "Allow Catalyst", active: allowCatalyst, set: setAllowCatalyst, desc: "Assume Orokin Catalyst installed if needed." },
                    { label: "Allow Forma", active: allowForma, set: setAllowForma, desc: "Reassign slot polarities to reduce drain." },
                    { label: "Optimize Exilus", active: optExilus, set: setOptExilus, desc: "Include the exilus slot in optimization." },
                    { label: "Optimize Arcane", active: optArcane, set: setOptArcane, desc: "Choose the best arcane for the build." },
                    ...(weapon?.isProgenitorWeapon ? [{
                        label: "Optimize Valence Element",
                        active: buildCfg.optimizeValenceElement,
                        set: (next: boolean) => setBuildCfg(p => ({ ...p, optimizeValenceElement: next })),
                        desc: buildCfg.weaponRank >= 40
                            ? "Allow the optimizer to choose the best valence element for this max-rank progenitor weapon."
                            : "Available once the progenitor weapon reaches rank 40.",
                    }] as const : []),
                ] as const).map(t => (
                    t.label === "Allow Forma" ? (
                        <div
                            key={t.label}
                            title={t.desc}
                            className={[
                                "rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                                t.active ? "border-sky-700/60 bg-sky-950/20 text-sky-300" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text)]",
                            ].join(" ")}
                        >
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => t.set(!t.active)}
                                        className="flex min-w-0 items-center gap-1.5 text-left"
                                    >
                                        <span className={["w-3 h-3 rounded-full border flex items-center justify-center shrink-0",
                                            t.active ? "border-sky-400 bg-sky-400" : "border-[color:var(--wf-border-strong)]"].join(" ")}>
                                            {t.active && <span className="text-[color:var(--wf-bg-app)] text-[8px]">&#10003;</span>}
                                        </span>
                                        <span className="font-semibold">{t.label}</span>
                                    </button>
                                    <InfoHint label={`${t.label} details`}>{t.desc}</InfoHint>
                                </div>
                                {t.active && (
                                    <label className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-sky-200/85">
                                        <span>Max:</span>
                                        <select
                                            value={maxFormaAllowed}
                                            onChange={(e) => setMaxFormaAllowed(Math.max(1, Math.min(maxOptimizerForma, Number(e.target.value) || 1)))}
                                            className="rounded-md border border-sky-700/60 bg-[color:var(--wf-surface-input)]/85 px-2 py-1 text-[11px] font-semibold text-[color:var(--wf-text-strong)] outline-none transition-colors focus:border-sky-500"
                                        >
                                            {Array.from({ length: maxOptimizerForma }, (_, index) => index + 1).map((count) => (
                                                <option key={count} value={count}>
                                                    {count}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div
                            key={t.label}
                            title={t.desc}
                            className={["flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                                t.active ? "border-sky-700/60 bg-sky-950/20 text-sky-300" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text)]",
                                t.label === "Optimize Valence Element" && buildCfg.weaponRank < 40 ? "opacity-50" : "",
                            ].join(" ")}
                        >
                            <button
                                type="button"
                                onClick={() => t.set(!t.active)}
                                disabled={t.label === "Optimize Valence Element" && buildCfg.weaponRank < 40}
                                className={["flex min-w-0 flex-1 items-center gap-1.5 text-left",
                                    t.label === "Optimize Valence Element" && buildCfg.weaponRank < 40 ? "cursor-not-allowed" : "",
                                ].join(" ")}
                            >
                                <span className={["w-3 h-3 rounded-full border flex items-center justify-center shrink-0",
                                    t.active ? "border-sky-400 bg-sky-400" : "border-[color:var(--wf-border-strong)]"].join(" ")}>
                                    {t.active && <span className="text-[color:var(--wf-bg-app)] text-[8px]">&#10003;</span>}
                                </span>
                                <span className="font-semibold">{t.label}</span>
                            </button>
                            <InfoHint label={`${t.label} details`}>{t.desc}</InfoHint>
                        </div>
                    )
                ))}
            </div>
            <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div>
                        <label htmlFor="planner-weapon-rank" className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-muted)] block mb-1.5">Weapon Rank</label>
                        <div className="flex items-center gap-2">
                            <input id="planner-weapon-rank" type="range" min={0} max={maxWeaponRank(weapon?.canOverLevel ?? false)} value={buildCfg.weaponRank}
                                onChange={e => setBuildCfg(p => ({ ...p, weaponRank: +e.target.value }))} className="flex-1 accent-sky-500" />
                            <span className="text-sm font-mono text-[color:var(--wf-text)] w-7 text-right">{buildCfg.weaponRank}</span>
                        </div>
                    </div>
                    <div>
                        <label htmlFor="planner-mastery-rank" className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-muted)] block mb-1.5">Mastery Rank</label>
                        <div className="flex items-center gap-2">
                            <input id="planner-mastery-rank" type="range" min={0} max={40} value={buildCfg.masteryRank}
                                onChange={e => setBuildCfg(p => ({ ...p, masteryRank: +e.target.value }))} className="flex-1 accent-sky-500" />
                            <span className="text-sm font-mono text-[color:var(--wf-text)] w-7 text-right">{buildCfg.masteryRank}</span>
                        </div>
                    </div>
                    {weapon?.isProgenitorWeapon && (
                        <>
                            <div>
                                <label htmlFor="planner-valence-bonus" className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-muted)] block mb-1.5">Valence Bonus</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        id="planner-valence-bonus"
                                        type="range"
                                        min={0}
                                        max={60}
                                        step={1}
                                        value={Math.round(buildCfg.valenceBonusPct * 100)}
                                        onChange={e => setBuildCfg(p => ({ ...p, valenceBonusPct: Math.max(0, Math.min(0.6, +e.target.value / 100)) }))}
                                        className="flex-1 accent-sky-500"
                                    />
                                    <span className="text-sm font-mono text-[color:var(--wf-text)] w-12 text-right">{Math.round(buildCfg.valenceBonusPct * 100)}%</span>
                                </div>
                            </div>
                            <div>
                                <label className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-muted)] block mb-1.5">Valence Element</label>
                                <select
                                    value={buildCfg.valenceElement}
                                    onChange={e => setBuildCfg(p => ({ ...p, valenceElement: e.target.value as ValenceElement }))}
                                    className="w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/70 px-3 py-2 text-sm text-[color:var(--wf-text-strong)]"
                                >
                                    {VALENCE_ELEMENTS.map(option => (
                                        <option key={option.key} value={option.key}>{option.label}</option>
                                    ))}
                                </select>
                            </div>
                        </>
                    )}
                    {incarnonRecord && (
                        <div className="md:col-span-3">
                            <div className="rounded-[1.35rem] border border-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-2)] px-4 py-3 shadow-[var(--wf-shadow-panel)]">
                                <div className="flex flex-wrap items-center justify-between gap-4">
                                    <div>
                                        <div className="text-[10px] uppercase tracking-[0.3em] text-[color:var(--wf-accent-text)]">Incarnon Evolution Path</div>
                                        <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                            Choose evolutions — unmodeled perks are marked in each tier.
                                        </div>
                                        {incarnonRecord.incarnonAmmoCapacity !== undefined && (
                                            <div className="mt-2 flex items-center gap-1.5 text-xs text-[color:var(--wf-text-muted)]">
                                                <span>Incarnon capacity: {fmt(incarnonRecord.incarnonAmmoCapacity, 0)} rounds</span>
                                                <InfoHint label="Incarnon capacity details">Wiki-listed Incarnon capacity: {fmt(incarnonRecord.incarnonAmmoCapacity, 0)} rounds. The encounter uses one full charge, stops firing when it is spent, and resolves status effects already applied. Reversion and charge-building are not simulated. <a href={incarnonRecord.wikiUrl} target="_blank" rel="noreferrer" className="text-[color:var(--wf-accent-text)] underline">Wiki source</a></InfoHint>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
                                        {INCARNON_TIER_ORDER.map((tierNumber) => {
                                            const tier = incarnonRecord.tiers.find((entry) => entry.tier === tierNumber) ?? null;
                                            const selectedOptionId = buildCfg.incarnonSelectedOptionsByTier[tierNumber];
                                            const selectedOption = tier?.options.find((option) => option.id === selectedOptionId) ?? null;

                                            if (!tier) {
                                                return (
                                                    <span
                                                        key={tierNumber}
                                                        className="flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/40 text-sm font-semibold tracking-[0.14em] text-[color:var(--wf-text-dim)]"
                                                    >
                                                        {INCARNON_TIER_LABELS[tierNumber]}
                                                    </span>
                                                );
                                            }

                                            return (
                                                <button
                                                    key={tierNumber}
                                                    type="button"
                                                    onClick={() => setIncarnonPickerTier(tierNumber)}
                                                    title={selectedOption?.name ?? `Choose Evolution ${INCARNON_TIER_LABELS[tierNumber]}`}
                                                    className="group flex items-center gap-2"
                                                >
                                                    <span
                                                        className={[
                                                            "relative flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold tracking-[0.14em] transition-all duration-200",
                                                            selectedOption
                                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)] shadow-[0_0_0_1px_var(--wf-selection-border)]"
                                                                : "border-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] group-hover:border-[color:var(--wf-selection-border)] group-hover:text-[color:var(--wf-accent-text)]",
                                                        ].join(" ")}
                                                    >
                                                        <span className="absolute inset-[5px] rounded-full border border-white/5" />
                                                        <span className="relative">{INCARNON_TIER_LABELS[tierNumber]}</span>
                                                    </span>
                                                </button>
                                            );
                                        })}
                                        <div className="ml-1 rounded-full border border-[color:var(--wf-border-accent)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-[11px] text-[color:var(--wf-accent-text)]">
                                            {selectedIncarnonTierCount > 0
                                                ? `${selectedIncarnonTierCount} evolution${selectedIncarnonTierCount === 1 ? "" : "s"} active · refine up to 2 paths`
                                                : buildCfg.optimizeIncarnonSelections
                                                    ? "Search all tiers · refine up to 2 paths"
                                                : "No evolutions selected"}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setBuildCfg((p) => ({ ...p, optimizeIncarnonSelections: !p.optimizeIncarnonSelections }))}
                                            className={[
                                                "rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors",
                                                buildCfg.optimizeIncarnonSelections
                                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-info)]",
                                            ].join(" ")}
                                            title={selectedIncarnonTierCount > 0
                                                ? "Score combinations for the selected Incarnon tiers against the current optimized build, then fully optimize up to two promising alternate paths. This shortlist is heuristic, not an exhaustive joint mod-and-evolution search."
                                                : "Score all available Incarnon paths against the current optimized build, then fully optimize up to two promising alternate paths. This shortlist is heuristic, not an exhaustive joint mod-and-evolution search."}
                                        >
                                            Optimize Incarnon Path
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
                {children}
            </div>
        </>
    );
}
