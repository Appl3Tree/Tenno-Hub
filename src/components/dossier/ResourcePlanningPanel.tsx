import { useMemo, useState } from "react";
import { evaluateCatalogRecordEligibility } from "../../domain/catalog/acquisitionEligibility";
import {
    getResourceAndCraftingDossierData,
    type BlueprintProductLink,
    type ResourceAndCraftingDossierData,
    type ResourceDemandRollup,
    type ResourceSinkKind,
    type UsedInSinkEntry,
    type VendorSpendOffering,
} from "../../domain/dossier/dossierCrossRefs";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useWorldStateData } from "../../lib/useWorldStateData";
import { isModularAssemblyPartCatalogId } from "../../pages/inventory/inventoryClassification";
import { useTrackerStore } from "../../store/store";
import { CatalogThumb } from "../media/CatalogThumb";
import {
    DOSSIER_BUTTON,
    DOSSIER_CONTROL,
    DOSSIER_HAIRLINE,
    DOSSIER_ROWS,
    DossierCrossLink,
    DossierSection,
    DossierStatus,
    type DossierSectionProps,
} from "./ContextualCrossRefSections";

const PAGE_SIZE = 25;
const count = new Intl.NumberFormat("en-US");
const balance = new Intl.NumberFormat("en-US", { signDisplay: "exceptZero" });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
const MUTED = "text-xs text-[color:var(--wf-text-muted)]";
const NUMBERS = "text-right tabular-nums text-[color:var(--wf-text-strong)]";
const SINK_LABEL: Record<ResourceSinkKind | "modular_part", string> = {
    foundry: "Foundry",
    blueprint: "Blueprint",
    syndicate_sacrifice: "Syndicate Sacrifice",
    helminth: "Helminth Secretion",
    dojo_research: "Dojo Research",
    modular_part: "Modular Part",
};
const SCOPES = [
    ["all", "All"],
    ["remaining", "Unowned & Unmastered"],
    ["goals", "Active Goals"],
] as const;

type Scope = (typeof SCOPES)[number][0];
type Sink = keyof typeof SINK_LABEL;
type Navigate = DossierSectionProps["onNavigate"];

export type ResourcePlanningView = {
    usedIn: { scope: Scope; sinkFilter: Sink | ""; search: string; sort: "quantity" | "name"; showAll: boolean };
    exchange: { vendor: string; search: string; showAll: boolean };
};

type ResourceViewProps = {
    view?: ResourcePlanningView;
    defaultView?: ResourcePlanningView;
    onViewChange?: (next: ResourcePlanningView) => void;
};

const DEFAULT_VIEW: ResourcePlanningView = {
    usedIn: { scope: "all", sinkFilter: "", search: "", sort: "quantity", showAll: false },
    exchange: { vendor: "", search: "", showAll: false },
};
const SINK_OPTIONS = Object.entries(SINK_LABEL) as [Sink, string][];

function DemandBalance({ value }: { value: number | null }) {
    const tone = value === null || value === 0 ? "text-[color:var(--wf-text-muted)]"
        : value > 0 ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-warning)]";
    return <span className={`text-right font-medium tabular-nums ${tone}`}>{value === null ? "—" : balance.format(value)}</span>;
}

function DemandRollup({ demand }: { demand: ResourceDemandRollup }) {
    return (
        <dl aria-label="Demand Rollup" className={`grid border-y ${DOSSIER_HAIRLINE} ${DOSSIER_ROWS} sm:grid-cols-[1fr_1fr_1fr_1.7fr] sm:divide-x sm:divide-y-0`}>
            {[
                ["On Hand", demand.inventoryRecorded && demand.ownedOnHand !== null ? count.format(demand.ownedOnHand) : "Unrecorded"],
                ["Active Goals", count.format(demand.neededForActiveGoals)],
                ["All Remaining", count.format(demand.neededForAllRemaining)],
            ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-x-2 px-2 py-1.5 sm:flex-col sm:gap-y-1">
                    <dt className={MUTED}>{label}</dt>
                    <dd className={`${NUMBERS} font-medium`}>{value}</dd>
                </div>
            ))}
            <div className="flex justify-between gap-x-2 px-2 py-1.5 sm:flex-col sm:gap-y-1">
                <dt className={MUTED}>Surplus / Deficit</dt>
                <dd className="space-y-0.5 text-xs">
                    <div className="flex justify-between gap-x-2"><span>Active Goals</span><DemandBalance value={demand.surplusOrDeficitGoals} /></div>
                    <div className="flex justify-between gap-x-2"><span>All Remaining</span><DemandBalance value={demand.surplusOrDeficitAll} /></div>
                </dd>
            </div>
        </dl>
    );
}

function BlueprintProductBanner({ link, onNavigate }: { link: BlueprintProductLink; onNavigate: Navigate }) {
    return (
        <div className={`border-y ${DOSSIER_HAIRLINE} py-1.5`}>
            <h4 className="font-medium text-[color:var(--wf-text-strong)]">{link.role === "blueprint" ? "Blueprint → Crafted Product" : "Crafted Product → Blueprint"}</h4>
            <ul className={DOSSIER_ROWS}>
                {link.targets.map((target) => (
                    <li key={target.catalogId} className="flex flex-wrap items-center gap-x-3">
                        <DossierCrossLink detailRef={target.ref} onNavigate={onNavigate}>{target.name}</DossierCrossLink>
                        <DossierStatus owned={target.owned} mastered={target.mastered} activeGoal={target.inActiveGoal} />
                    </li>
                ))}
            </ul>
        </div>
    );
}

function ResultLimit({ total, showAll, onToggle }: { total: number; showAll: boolean; onToggle: () => void }) {
    if (total <= PAGE_SIZE) return null;
    return (
        <div className={`flex flex-wrap items-center justify-between gap-x-3 border-t pt-2 ${DOSSIER_HAIRLINE}`}>
            <span className={`${MUTED} tabular-nums`}>Showing {count.format(showAll ? total : PAGE_SIZE)} of {count.format(total)}</span>
            <button type="button" className={DOSSIER_BUTTON} aria-expanded={showAll} onClick={onToggle}>
                {showAll ? `Show first ${PAGE_SIZE}` : `Show all ${count.format(total)}`}
            </button>
        </div>
    );
}

function UsedInList({ entries, onNavigate, view, onChange }: {
    entries: readonly UsedInSinkEntry[];
    onNavigate: Navigate;
    view: ResourcePlanningView["usedIn"];
    onChange: (next: ResourcePlanningView["usedIn"]) => void;
}) {
    const { scope, sinkFilter, search, sort, showAll } = view;
    const { ordered, sinks } = useMemo(() => {
        const sinks = new Set<Sink>();
        const ordered = entries.map((entry) => {
            const modular = entry.targetCatalogId !== null && isModularAssemblyPartCatalogId(entry.targetCatalogId);
            sinks.add(entry.sinkKind);
            if (modular) sinks.add("modular_part");
            const sinkLabel = SINK_LABEL[entry.sinkKind];
            const category = modular ? SINK_LABEL.modular_part : entry.category;
            const categoryLabel = category === sinkLabel ? sinkLabel : `${sinkLabel} · ${category}`;
            return { entry, modular, categoryLabel, searchText: `${entry.name} ${categoryLabel}`.toLowerCase() };
        });
        ordered.sort((a, b) => (sort === "quantity" ? b.entry.countNeeded - a.entry.countNeeded : 0) || a.entry.name.localeCompare(b.entry.name));
        return { ordered, sinks };
    }, [entries, sort]);
    const query = search.trim().toLowerCase();
    const filtered = useMemo(() => {
        if (!sinkFilter && scope === "all" && !query) return ordered;
        return ordered.filter(({ entry, modular, searchText }) =>
            (!sinkFilter || (sinkFilter === "modular_part" ? modular : entry.sinkKind === sinkFilter)) &&
            (scope !== "remaining" || !entry.ownedOutput && !entry.masteredOutput) &&
            (scope !== "goals" || entry.inActiveGoal) &&
            (!query || searchText.includes(query)),
        );
    }, [ordered, query, scope, sinkFilter]);
    const visible = !showAll && filtered.length > PAGE_SIZE ? filtered.slice(0, PAGE_SIZE) : filtered;
    return (
        <div className="space-y-2">
            <h4 className="font-medium text-[color:var(--wf-text-strong)]">Used In</h4>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Used In scope">
                {SCOPES.map(([value, label]) => (
                    <button key={value} type="button" className={DOSSIER_BUTTON} aria-pressed={scope === value} onClick={() => onChange({ ...view, scope: value, showAll: false })}>{label}</button>
                ))}
            </div>
            <div className="flex flex-wrap gap-2">
                <label className={`grid min-w-36 flex-1 gap-1 ${MUTED}`}>Search uses
                    <input className={`${DOSSIER_CONTROL} min-w-0`} type="search" value={search} onChange={(event) => onChange({ ...view, search: event.target.value, showAll: false })} />
                </label>
                <label className={`grid gap-1 ${MUTED}`}>Sink / Category
                    <select className={DOSSIER_CONTROL} value={sinkFilter} onChange={(event) => onChange({ ...view, sinkFilter: event.target.value as Sink | "", showAll: false })}>
                        <option value="">All sinks</option>
                        {SINK_OPTIONS.map(([sink, label]) => sinks.has(sink) && <option key={sink} value={sink}>{label}</option>)}
                    </select>
                </label>
                <label className={`grid gap-1 ${MUTED}`}>Sort
                    <select className={DOSSIER_CONTROL} value={sort} onChange={(event) => onChange({ ...view, sort: event.target.value as typeof sort, showAll: false })}>
                        <option value="quantity">Quantity ↓</option>
                        <option value="name">Name A–Z</option>
                    </select>
                </label>
            </div>
            {visible.length === 0 ? <p className={MUTED} role="status">No uses match these filters.</p> : (
                <ul aria-label="Uses" className={`border-t ${DOSSIER_HAIRLINE} ${DOSSIER_ROWS}`}>
                    {visible.map(({ entry, categoryLabel }) => (
                        <li key={entry.id} className="flex min-h-11 items-center gap-2 py-1.5 sm:min-h-[32px]">
                            {entry.targetCatalogId && <CatalogThumb size="xs" alt="" catalogId={entry.targetCatalogId} name={entry.name} entityKind={entry.ref?.kind} className="shrink-0" />}
                            <div className="min-w-0 flex-1">
                                <DossierCrossLink detailRef={entry.ref} onNavigate={onNavigate}>{entry.syndicate ?? (entry.sinkKind === "helminth" ? "Helminth" : entry.name)}</DossierCrossLink>
                                <p className={MUTED}>
                                    {categoryLabel}
                                    {entry.recipeLabel && entry.outputQuantity <= 1 && ` · ${entry.recipeLabel}`}
                                    {entry.rank !== undefined && ` · Rank ${entry.rank}${entry.rankTitle ? ` (${entry.rankTitle})` : ""}`}
                                    {entry.secretion && ` · ${entry.secretion}`}
                                </p>
                                {entry.syndicate ? entry.ownedOutput && <p className="text-xs text-[color:var(--wf-success)]">Rank reached</p> : (
                                    <DossierStatus owned={entry.ownedOutput} mastered={entry.masteredOutput} activeGoal={entry.inActiveGoal} />
                                )}
                            </div>
                            <div className={`${NUMBERS} shrink-0 font-medium`}>
                                <p>×{count.format(entry.countNeeded)}{entry.outputQuantity > 1 ? ` (${count.format(entry.outputQuantity)}× batch)` : ""}</p>
                                {entry.credits ? <p className={MUTED}>{count.format(entry.credits)} Cr</p> : null}
                                {entry.gain != null && <p className={MUTED}>+{percent.format(entry.gain)} gain</p>}
                            </div>
                        </li>
                    ))}
                </ul>
            )}
            <ResultLimit total={filtered.length} showAll={showAll} onToggle={() => onChange({ ...view, showAll: !showAll })} />
        </div>
    );
}

function price(amount: number, currency: string): string {
    return `${count.format(amount)} ${currency === "Credits" ? "Cr" : currency}`;
}

function VendorSpendTable({ offerings, onNavigate, view, onChange }: {
    offerings: readonly VendorSpendOffering[];
    onNavigate: Navigate;
    view: ResourcePlanningView["exchange"];
    onChange: (next: ResourcePlanningView["exchange"]) => void;
}) {
    const { vendor, search, showAll } = view;
    const vendors = useMemo(() => [...new Set(offerings.map((row) => row.vendorName))].sort(), [offerings]);
    const query = search.trim().toLowerCase();
    const filtered = useMemo(() => vendor || query ? offerings.filter((row) =>
        (!vendor || row.vendorName === vendor) &&
        (!query || row.offeringName.toLowerCase().includes(query) || row.vendorName.toLowerCase().includes(query)),
    ) : offerings, [offerings, query, vendor]);
    const visible = !showAll && filtered.length > PAGE_SIZE ? filtered.slice(0, PAGE_SIZE) : filtered;
    return (
        <DossierSection title="Spend / Exchange For">
            <div className="flex flex-wrap gap-2">
                <label className={`grid min-w-36 flex-1 gap-1 ${MUTED}`}>Search offerings
                    <input type="search" className={`${DOSSIER_CONTROL} min-w-0`} value={search} onChange={(event) => onChange({ ...view, search: event.target.value, showAll: false })} />
                </label>
                <label className={`grid min-w-36 flex-1 gap-1 ${MUTED}`}>Vendor
                    <select className={`${DOSSIER_CONTROL} min-w-0`} value={vendor} onChange={(event) => onChange({ ...view, vendor: event.target.value, showAll: false })}>
                        <option value="">All vendors</option>
                        {vendors.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                </label>
            </div>
            {visible.length === 0 ? <p className={MUTED} role="status">No offerings match these filters.</p> : (
                <table className={`w-full border-y ${DOSSIER_HAIRLINE}`}>
                    <thead className={`border-b ${DOSSIER_HAIRLINE} ${MUTED}`}>
                        <tr><th scope="col" className="py-2 pr-2 text-left font-medium">Vendor</th><th scope="col" className="text-left font-medium">Offering</th><th scope="col" className="pl-2 text-right font-medium">Price</th></tr>
                    </thead>
                    <tbody className={DOSSIER_ROWS}>
                        {visible.map((row) => (
                            <tr key={JSON.stringify([row.vendorId, row.catalogId ?? row.offeringName, row.priceAmount, row.quantityGranted, row.additionalCosts])}>
                                <td className={`py-1.5 pr-2 ${MUTED}`}>
                                    {row.vendorName}
                                    {row.rankRequired != null && row.rankRequired > 0 && <span className="block tabular-nums">Rank {row.rankRequired}</span>}
                                </td>
                                <th scope="row" className="py-1 text-left font-normal">
                                    <DossierCrossLink detailRef={row.ref} onNavigate={onNavigate}>{row.offeringName}{row.quantityGranted > 1 ? ` ×${count.format(row.quantityGranted)}` : ""}</DossierCrossLink>
                                    <DossierStatus owned={row.owned} mastered={row.mastered} activeGoal={row.inActiveGoal} />
                                </th>
                                <td className={`${NUMBERS} py-1.5 pl-2 text-xs sm:text-sm`}>
                                    <p>{price(row.priceAmount, row.currencyLabel)}</p>
                                    {row.additionalCosts.map(({ label, amount }, index) => <p key={`${label}:${index}`} className={MUTED}>+{price(amount, label)}</p>)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <ResultLimit total={filtered.length} showAll={showAll} onToggle={() => onChange({ ...view, showAll: !showAll })} />
        </DossierSection>
    );
}

export function ResourcePlanningPanel({ catalogId, userState, onNavigate, ...viewProps }: DossierSectionProps & ResourceViewProps) {
    const state = useTrackerStore((store) => userState === undefined ? store.state : userState);
    const vaultTrader = useWorldStateData()?.vaultTrader;
    const preferences = useFarmingPlannerPreferences();
    const data = useMemo(
        () => evaluateCatalogRecordEligibility(catalogId).isPlayable
            ? getResourceAndCraftingDossierData(catalogId, state, vaultTrader, preferences) : null,
        [catalogId, state, vaultTrader, preferences],
    );
    return data ? <ResourcePlanningContent key={data.catalogId} data={data} onNavigate={onNavigate} {...viewProps} /> : null;
}

function ResourcePlanningContent({ data, onNavigate, view, defaultView, onViewChange }: ResourceViewProps & {
    data: ResourceAndCraftingDossierData;
    onNavigate: Navigate;
}) {
    const [ownView, setOwnView] = useState(defaultView ?? DEFAULT_VIEW);
    const current = view ?? ownView;
    const updateView = (next: ResourcePlanningView) => {
        if (!view) setOwnView(next);
        onViewChange?.(next);
    };
    return (
        <>
            <DossierSection title="Used In & Planning">
                {data.blueprintLink && <BlueprintProductBanner link={data.blueprintLink} onNavigate={onNavigate} />}
                <DemandRollup demand={data.demandRollup} />
                {data.usedInEntries.length > 0 ? <UsedInList entries={data.usedInEntries} onNavigate={onNavigate} view={current.usedIn} onChange={(usedIn) => updateView({ ...current, usedIn })} />
                    : <p className={MUTED}>No cataloged crafting or other uses.</p>}
            </DossierSection>
            {data.vendorSpendOfferings.length > 0 && <VendorSpendTable offerings={data.vendorSpendOfferings} onNavigate={onNavigate} view={current.exchange} onChange={(exchange) => updateView({ ...current, exchange })} />}
        </>
    );
}
