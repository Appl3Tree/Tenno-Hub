import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { evaluateCatalogRecordEligibility } from "../../domain/catalog/acquisitionEligibility";
import { getEntityDetail, loadEntityDetail } from "../../domain/catalog/entityDetailsLoader";
import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";
import {
    findVariantSiblings,
    getArcaneDossierData,
    getCompanionDossierData,
    getModDossierData,
    getWarframeDossierData,
    getWeaponDossierData,
    type DossierEntityKind,
    type DossierUserState,
    type DossierVariantSibling,
    type ModDossierData,
} from "../../domain/dossier/dossierCrossRefs";
import { calculateModFusionCost } from "../../domain/dossier/modFusionCost";
import { buildSearchDetailHash, type SearchDetailRef } from "../../domain/search/searchDetailHash";
import { useTrackerStore } from "../../store/store";
import { CatalogThumb } from "../media/CatalogThumb";

export type DossierSectionProps = {
    catalogId: string;
    onNavigate: (ref: SearchDetailRef) => void;
    userState?: DossierUserState | null;
};

type Navigate = DossierSectionProps["onNavigate"];
type LinkTarget = {
    catalogId: string | null;
    ref: SearchDetailRef | null;
    name: string;
    isCurrent?: boolean;
    isRetired?: boolean;
    owned?: boolean;
    mastered?: boolean;
    inActiveGoal?: boolean;
    highestOwnedRank?: number | null;
    buildPlannerUrl?: string | null;
};

export const DOSSIER_HAIRLINE = "border-[color:var(--wf-border-subtle)]";
export const DOSSIER_ROWS = "divide-y divide-[color:var(--wf-border-subtle)]";
export const DOSSIER_CONTROL = "min-h-11 rounded-sm border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-sm text-[color:var(--wf-text-strong)] sm:min-h-[32px]";
export const DOSSIER_BUTTON = "min-h-11 rounded-sm border border-[color:var(--wf-border-subtle)] px-2.5 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] aria-pressed:border-[color:var(--wf-selection-border)] aria-pressed:bg-[color:var(--wf-selection)] aria-pressed:text-[color:var(--wf-selection-text)] sm:min-h-[32px]";
const LINK_CLASS = "inline-flex min-h-11 max-w-full items-center py-1 font-medium text-[color:var(--wf-accent-text)] underline-offset-2 hover:underline focus-visible:underline sm:min-h-[32px]";
const SUMMARY_CLASS = "min-h-11 cursor-pointer py-2 font-medium text-[color:var(--wf-text-strong)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)] focus-visible:outline-offset-2 sm:min-h-[32px]";
const MUTED = "text-xs text-[color:var(--wf-text-muted)]";
const NUMBERS = "text-right tabular-nums text-[color:var(--wf-text-strong)]";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });

export function DossierSection({ title, children }: { title: string; children: ReactNode }) {
    const titleId = useId();
    return (
        <section aria-labelledby={titleId} className={`space-y-2 border-t py-3 text-sm ${DOSSIER_HAIRLINE}`}>
            <h3 id={titleId} className="font-semibold text-[color:var(--wf-text-strong)]">{title}</h3>
            {children}
        </section>
    );
}

export function DossierCrossLink({ detailRef, onNavigate, children }: {
    detailRef: SearchDetailRef | null;
    onNavigate: Navigate;
    children: ReactNode;
}) {
    if (!detailRef) return <span className="font-medium text-[color:var(--wf-text-strong)]">{children}</span>;
    return (
        <a className={LINK_CLASS} href={buildSearchDetailHash(detailRef)} onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onNavigate(detailRef);
        }}>
            {children}
        </a>
    );
}

export function DossierStatus({ owned, mastered, activeGoal, rank, retired }: {
    owned?: boolean | number;
    mastered?: boolean;
    activeGoal?: boolean;
    rank?: number | null;
    retired?: boolean;
}) {
    if (!owned && !mastered && !activeGoal && !retired) return null;
    return (
        <span className="flex flex-wrap gap-x-2 text-xs tabular-nums">
            {owned ? <span className="text-[color:var(--wf-success)]">Owned{typeof owned === "number" ? ` ×${number.format(owned)}` : ""}{rank != null ? ` · R${rank}` : ""}</span> : null}
            {mastered ? <span className="text-[color:var(--wf-text-muted)]">Mastered</span> : null}
            {activeGoal ? <span className="text-[color:var(--wf-accent-text)]">Active Goal</span> : null}
            {retired ? <span className="rounded-sm border border-[color:var(--wf-border-subtle)] px-1 text-[color:var(--wf-text-muted)]">Retired</span> : null}
        </span>
    );
}

function CatalogLinkRow({ target, onNavigate, thumbnail = false, label, children }: {
    target: LinkTarget;
    onNavigate: Navigate;
    thumbnail?: boolean;
    label?: string;
    children?: ReactNode;
}) {
    const canOpenPlanner = Boolean(
        target.buildPlannerUrl &&
            (target.catalogId === null || evaluateCatalogRecordEligibility(target.catalogId).canOpenInPlanner),
    );
    return (
        <li className="flex items-center gap-2 py-1">
            {thumbnail && <CatalogThumb size="xs" alt="" name={target.name} catalogId={target.catalogId} entityKind={target.ref?.kind} className="shrink-0" />}
            <div className="min-w-0 flex-1">
                {target.isCurrent ? (
                    <span aria-current="true" className="font-medium text-[color:var(--wf-text-strong)]">{target.name} <span className={MUTED}>· Current</span></span>
                ) : (
                    <DossierCrossLink detailRef={target.ref} onNavigate={onNavigate}>{label ?? target.name}</DossierCrossLink>
                )}
                <DossierStatus owned={target.owned} mastered={target.mastered} activeGoal={target.inActiveGoal} rank={target.highestOwnedRank} retired={target.isRetired} />
            </div>
            {canOpenPlanner && <a className={`${LINK_CLASS} shrink-0 text-xs`} href={target.buildPlannerUrl!}>Build</a>}
            {children}
        </li>
    );
}

function CatalogLinkList({ targets, onNavigate, thumbnail }: {
    targets: readonly LinkTarget[];
    onNavigate: Navigate;
    thumbnail?: boolean;
}) {
    return (
        <ul className={DOSSIER_ROWS}>
            {targets.map((target) => <CatalogLinkRow key={target.catalogId ?? target.name} target={target} onNavigate={onNavigate} thumbnail={thumbnail} />)}
        </ul>
    );
}

function VariantLinks({ siblings, onNavigate, archive = false }: {
    siblings: readonly DossierVariantSibling[];
    onNavigate: Navigate;
    archive?: boolean;
}) {
    const playable = siblings.filter((sibling) => evaluateCatalogRecordEligibility(sibling.catalogId).isPlayable && (sibling.isCurrent || sibling.ref));
    if (!playable.some((sibling) => !sibling.isCurrent)) return null;
    return (
        <DossierSection title={archive ? "Playable Variants" : "Variant Siblings"}>
            <CatalogLinkList targets={playable} onNavigate={onNavigate} />
        </DossierSection>
    );
}

function ArchiveVariants({ catalogId, kind, onNavigate, userState }: {
    catalogId: string;
    kind: DossierEntityKind;
    onNavigate: Navigate;
    userState?: DossierUserState | null;
}) {
    const siblings = useMemo(() => findVariantSiblings(catalogId, kind, userState), [catalogId, kind, userState]);
    return <VariantLinks siblings={siblings} onNavigate={onNavigate} archive />;
}

function ProtectionList({ protections }: { protections: readonly { key: string; label: string; description: string }[] }) {
    if (protections.length === 0) return null;
    return (
        <ul className={DOSSIER_ROWS}>
            {protections.map(({ key, label, description }) => (
                <li key={key} className="py-1.5">
                    <span className="font-medium text-[color:var(--wf-warning)]">{label}</span>
                    <span className={MUTED}> · {description}</span>
                </li>
            ))}
        </ul>
    );
}

function PlannerLink({ href }: { href: string | null }) {
    return href ? <a className={LINK_CLASS} href={href}>Open in Build Planner</a> : null;
}

function gameText(text: string): string {
    return text.replace(/\\n|<LINE_SEPARATOR>/g, " ").replace(/<[^>]+>/g, "").trim();
}

type WarframeDetail = {
    uniqueName?: string;
    passiveDescription?: unknown;
    abilities?: unknown;
};

type AbilityEnergy = { energyRequiredToActivate?: number; energyConsumptionOverTime?: number };
type Ability = AbilityEnergy & { name: string; description?: string; uniqueName?: string };
type WarframeEnergyExport = Record<string, { abilities?: (AbilityEnergy & { uniqueName: string })[] }>;

function WarframeAbilities({ path, detail }: { path: string; detail?: WarframeDetail | null }) {
    const [loaded, setLoaded] = useState(() => detail === undefined ? getEntityDetail(path) : null);
    const [energyExport, setEnergyExport] = useState<WarframeEnergyExport | null>(null);
    useEffect(() => {
        let active = true;
        void import("../../../external/warframe-public-export-plus/raw/ExportWarframes.json").then(
            ({ default: data }) => { if (active) setEnergyExport(data); },
            (error: unknown) => { if (active) console.warn("Warframe ability energy costs could not load.", error); },
        );
        return () => { active = false; };
    }, []);
    useEffect(() => {
        if (detail !== undefined || getEntityDetail(path)) return;
        let active = true;
        void loadEntityDetail(path).then((value) => {
            if (active) setLoaded(value);
        });
        return () => { active = false; };
    }, [path, detail]);

    const source: WarframeDetail | null = detail === undefined ? loaded ?? getEntityDetail(path) : detail;
    const passive = typeof source?.passiveDescription === "string" ? gameText(source.passiveDescription) : "";
    const abilities: Ability[] = Array.isArray(source?.abilities) ? source.abilities : [];
    if (!passive && abilities.length === 0) return null;
    const exportedAbilities = energyExport?.[path]?.abilities;
    return (
        <DossierSection title="Abilities & Passive">
            <ul className={DOSSIER_ROWS}>
                {passive && <li className="py-2"><p className="font-medium text-[color:var(--wf-text-strong)]">Passive</p><p>{passive}</p></li>}
                {abilities.map((ability, index) => {
                    const energy = exportedAbilities?.find((entry) => entry.uniqueName === ability.uniqueName);
                    const activation = energy?.energyRequiredToActivate ?? ability.energyRequiredToActivate;
                    const drain = energy?.energyConsumptionOverTime ?? ability.energyConsumptionOverTime;
                    return (
                        <li key={ability.uniqueName ?? `${index}:${ability.name}`} className="py-2">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <p className="font-medium text-[color:var(--wf-text-strong)]">{ability.name}</p>
                                {(activation != null || drain != null) && (
                                    <span className={NUMBERS}>
                                        {activation != null && `${number.format(activation)} Energy`}
                                        {drain != null && `${activation != null ? " · " : ""}${number.format(drain)} Energy/s`}
                                    </span>
                                )}
                            </div>
                            {ability.description && <p>{gameText(ability.description)}</p>}
                        </li>
                    );
                })}
            </ul>
        </DossierSection>
    );
}

export function WarframeCrossRefSection({ catalogId, userState, onNavigate, detail }: DossierSectionProps & {
    detail?: WarframeDetail | null;
}) {
    const state = useTrackerStore((store) => userState === undefined ? store.state : userState);
    const eligibility = useMemo(() => evaluateCatalogRecordEligibility(catalogId), [catalogId]);
    const data = useMemo(() => eligibility.isPlayable ? getWarframeDossierData(catalogId, state) : null, [catalogId, eligibility, state]);
    if (!eligibility.isPlayable) return <ArchiveVariants catalogId={catalogId} kind="item" onNavigate={onNavigate} userState={state} />;
    if (!data) return null;
    const { subsumedAbility, protection } = data;
    const siblings = data.variantSiblings.filter((sibling) => evaluateCatalogRecordEligibility(sibling.catalogId).isPlayable);
    const path = FULL_CATALOG.recordsById[data.catalogId].path;
    return (
        <>
            <WarframeAbilities key={path} path={path} detail={detail} />
            {subsumedAbility && (
                <DossierSection title="Helminth Subsumed Ability">
                    <ul className={DOSSIER_ROWS}>
                        {[subsumedAbility, ...(subsumedAbility.alternateAbilities ?? [])].map((ability) => (
                            <li key={ability.name} className="py-1.5">
                                <p className="font-medium text-[color:var(--wf-text-strong)]">{ability.name}</p>
                                {ability.description && <p>{gameText(ability.description)}</p>}
                            </li>
                        ))}
                    </ul>
                    {!subsumedAbility.isBaseSubsumable && <p className={MUTED}>Only the base Warframe can be subsumed.</p>}
                </DossierSection>
            )}
            {data.exaltedWeapons.length > 0 && (
                <DossierSection title="Exalted Weapons"><CatalogLinkList targets={data.exaltedWeapons} onNavigate={onNavigate} thumbnail /></DossierSection>
            )}
            {data.signatureWeapons.length > 0 && (
                <DossierSection title="Signature Weapons"><CatalogLinkList targets={data.signatureWeapons} onNavigate={onNavigate} thumbnail /></DossierSection>
            )}
            {data.augmentMods.length > 0 && (
                <DossierSection title="Warframe Augment Mods"><CatalogLinkList targets={data.augmentMods} onNavigate={onNavigate} /></DossierSection>
            )}
            {data.helmetsAndSkins.length > 0 && (
                <details className={`border-t text-sm ${DOSSIER_HAIRLINE}`}>
                    <summary className={SUMMARY_CLASS}>Alternate Helmets & Skins <span className={`${MUTED} tabular-nums`}>· {number.format(data.helmetsAndSkins.length)}</span></summary>
                    <CatalogLinkList targets={data.helmetsAndSkins} onNavigate={onNavigate} />
                </details>
            )}
            {(protection.protections.length > 0 || protection.helminthWarning) && (
                <DossierSection title="Safe-to-Sell / Helminth Protection">
                    <ProtectionList protections={protection.protections} />
                    {protection.helminthWarning && <p>{protection.helminthWarning}</p>}
                </DossierSection>
            )}
            {siblings.some((sibling) => !sibling.isCurrent && sibling.ref) && (
                <DossierSection title="Variant Siblings">
                    <ul className="flex flex-wrap gap-x-4 gap-y-1">
                        {siblings.map((sibling) => {
                            const raw = FULL_CATALOG.recordsById[sibling.catalogId].raw as { rawWfcd?: { masteryReq?: number }; masteryReq?: number; data?: { masteryReq?: number } };
                            const mr = raw.rawWfcd?.masteryReq ?? raw.masteryReq ?? raw.data?.masteryReq;
                            return (
                                <CatalogLinkRow key={sibling.catalogId} target={sibling} onNavigate={onNavigate}>
                                    {mr != null && <span className={`${MUTED} tabular-nums`}>MR {mr}</span>}
                                </CatalogLinkRow>
                            );
                        })}
                    </ul>
                </DossierSection>
            )}
        </>
    );
}

export function WeaponCrossRefSection({ catalogId, userState, onNavigate }: DossierSectionProps) {
    const state = useTrackerStore((store) => userState === undefined ? store.state : userState);
    const eligibility = useMemo(() => evaluateCatalogRecordEligibility(catalogId), [catalogId]);
    const data = useMemo(() => eligibility.isPlayable ? getWeaponDossierData(catalogId, state) : null, [catalogId, eligibility, state]);
    if (!eligibility.isPlayable) return <ArchiveVariants catalogId={catalogId} kind="item" onNavigate={onNavigate} userState={state} />;
    if (!data) return null;
    const { incarnon, rivenDisposition, safeToSell, meleeStances } = data;
    const siblings = data.variantSiblings.filter((sibling) => evaluateCatalogRecordEligibility(sibling.catalogId).isPlayable);
    const stanceSource = meleeStances.find((stance) => stance.wikiCombo)?.wikiSourceUrl;
    return (
        <>
            {siblings.some((sibling) => !sibling.isCurrent && sibling.ref) && (
                <DossierSection title="Variant Siblings">
                    <ul className={DOSSIER_ROWS}>
                        {siblings.map((sibling) => (
                            <CatalogLinkRow key={sibling.catalogId} target={sibling} onNavigate={onNavigate}>
                                <span className={`${NUMBERS} flex flex-wrap justify-end gap-x-2 text-xs`}>
                                    {sibling.masteryReq !== null && <span>MR {sibling.masteryReq}</span>}
                                    {sibling.critChance !== null && <span>{percent.format(sibling.critChance)} Crit</span>}
                                    {sibling.statusChance !== null && <span>{percent.format(sibling.statusChance)} Status</span>}
                                    {sibling.totalDamage !== null && <span>{number.format(sibling.totalDamage)} Damage</span>}
                                </span>
                            </CatalogLinkRow>
                        ))}
                    </ul>
                </DossierSection>
            )}
            {incarnon && (
                <DossierSection title={incarnon.kind === "genesis" ? "Incarnon Genesis Adapter & Evolutions" : "Incarnon Evolutions"}>
                    {incarnon.adapterName && (
                        <div>
                            <DossierCrossLink detailRef={incarnon.adapterRef} onNavigate={onNavigate}>{incarnon.adapterName}</DossierCrossLink>
                            <DossierStatus owned={incarnon.adapterOwned} />
                        </div>
                    )}
                    <div className={DOSSIER_ROWS}>
                        {incarnon.tiers.map(({ tier, options }) => (
                            <details key={tier}>
                                <summary className={SUMMARY_CLASS}>Evolution {tier}</summary>
                                <ul className="space-y-2 pb-2 pl-4">
                                    {options.map((option) => (
                                        <li key={option.id}>
                                            <p className="font-medium text-[color:var(--wf-text-strong)]">{option.name}</p>
                                            {option.descriptionLines.map((line, index) => <p key={index}>{line}</p>)}
                                            {option.notes.map((note, index) => <p key={index} className={MUTED}>{note}</p>)}
                                        </li>
                                    ))}
                                </ul>
                            </details>
                        ))}
                    </div>
                    <a className={LINK_CLASS} href={incarnon.wikiUrl}>Evolution reference</a>
                </DossierSection>
            )}
            {data.exclusiveMods.length > 0 && (
                <DossierSection title="Weapon-Specific Augments & Exclusive Mods"><CatalogLinkList targets={data.exclusiveMods} onNavigate={onNavigate} /></DossierSection>
            )}
            {meleeStances.length > 0 && (
                <DossierSection title="Melee Stance Compatibility & Wiki Combos">
                    <p className={MUTED}>Stance slot polarity: <span className="capitalize">{data.weapon?.stancePolarity ?? "None"}</span></p>
                    <ul className={DOSSIER_ROWS}>
                        {meleeStances.map((stance) => (
                            <li key={stance.catalogId ?? stance.name} className="py-1">
                                <div className="flex flex-wrap items-center justify-between gap-x-3">
                                    <DossierCrossLink detailRef={stance.ref} onNavigate={onNavigate}>{stance.name}</DossierCrossLink>
                                    <span className={`${MUTED} capitalize`}>{stance.isBuiltIn ? "Built-in" : stance.polarity}</span>
                                </div>
                                {!stance.isBuiltIn && <DossierStatus owned={stance.owned} />}
                                {stance.wikiCombo && (
                                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 pb-1">
                                        <span className={MUTED}>Neutral · {stance.wikiCombo.comboName}</span>
                                        <span className={`${NUMBERS} text-xs`}>{number.format(stance.wikiCombo.totalDamageMultiplier)}× damage · {number.format(stance.wikiCombo.totalSlashProcMultiplier)}× forced Slash · {number.format(stance.wikiCombo.baseComboLengthSeconds)} s</span>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                    {stanceSource && <a className={LINK_CLASS} href={stanceSource}>Wiki stance comparison</a>}
                </DossierSection>
            )}
            {rivenDisposition.eligible && (
                <DossierSection title="Riven Disposition">
                    <p className="flex flex-wrap items-baseline gap-x-2"><span className={NUMBERS}>{rivenDisposition.statMultiplier.toFixed(2)}×</span> shared Riven factor <a className={LINK_CLASS} href="https://www.warframe.com/en/patch-notes/pc/44-1-3">Hotfix 44.1.3</a></p>
                </DossierSection>
            )}
            {(safeToSell.protections.length > 0 || safeToSell.usedAsCraftingIngredientIn.length > 0) && (
                <DossierSection title="Safe-to-Sell / Crafting-Ingredient Warning">
                    <ProtectionList protections={safeToSell.protections} />
                    <ul className={DOSSIER_ROWS}>
                        {safeToSell.usedAsCraftingIngredientIn.map((target) => (
                            <CatalogLinkRow key={target.catalogId} target={target} onNavigate={onNavigate} label={`Used to craft ${target.name}`}>
                                <span className={NUMBERS}>×{number.format(target.minCount)}{target.maxCount !== target.minCount ? `–${number.format(target.maxCount)}` : ""}</span>
                            </CatalogLinkRow>
                        ))}
                    </ul>
                </DossierSection>
            )}
            <PlannerLink href={eligibility.canOpenInPlanner ? data.buildPlannerUrl : null} />
        </>
    );
}

function UpgradeCostCalculator({ upgrade }: { upgrade: ModDossierData["upgradeCost"] }) {
    const [fromOverride, setFromOverride] = useState<number | null>(null);
    const [toOverride, setToOverride] = useState<number | null>(null);
    const { rarity, fusionLimit, highestOwnedRank, fromCurrentToMax, fromZeroToMax } = upgrade;
    if (!fromZeroToMax) return null;
    const fromRank = fromOverride ?? highestOwnedRank ?? 0;
    const toRank = toOverride ?? fusionLimit;
    const preset = toRank === fusionLimit ? (fromRank === 0 ? fromZeroToMax : fromRank === highestOwnedRank ? fromCurrentToMax : null) : null;
    const cost = preset ?? calculateModFusionCost({ rarity, fusionLimit, fromRank, toRank });
    const ranks = Array.from({ length: fusionLimit + 1 }, (_, rank) => rank);
    return (
        <DossierSection title="Upgrade Cost Calculator">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <div className="flex flex-wrap gap-2">
                    <label className={`grid gap-1 ${MUTED}`}>From Rank
                        <select className={`${DOSSIER_CONTROL} tabular-nums`} value={cost.fromRank} onChange={(event) => {
                            const rank = Number(event.target.value);
                            setFromOverride(rank);
                            if (toOverride !== null && toOverride < rank) setToOverride(rank);
                        }}>
                            {ranks.map((rank) => <option key={rank} value={rank}>R{rank}</option>)}
                        </select>
                    </label>
                    <label className={`grid gap-1 ${MUTED}`}>To Rank
                        <select className={`${DOSSIER_CONTROL} tabular-nums`} value={cost.toRank} onChange={(event) => setToOverride(Number(event.target.value))}>
                            {ranks.slice(cost.fromRank).map((rank) => <option key={rank} value={rank}>R{rank}{rank === fusionLimit ? " (Max)" : ""}</option>)}
                        </select>
                    </label>
                </div>
                <output aria-live="polite" className={`${NUMBERS} ml-auto py-1 font-semibold`}>{number.format(cost.endo)} Endo · {number.format(cost.credits)} Cr</output>
            </div>
            {cost.steps.length > 0 && (
                <details className={`border-t ${DOSSIER_HAIRLINE}`}>
                    <summary className={SUMMARY_CLASS}>Cost by rank</summary>
                    <table className="w-full text-xs">
                        <thead className={`border-b ${DOSSIER_HAIRLINE} text-[color:var(--wf-text-muted)]`}>
                            <tr><th scope="col" className="py-1 text-left font-medium">Rank</th><th scope="col" className="text-right font-medium">Endo</th><th scope="col" className="text-right font-medium">Credits</th></tr>
                        </thead>
                        <tbody className={DOSSIER_ROWS}>
                            {cost.steps.map((step) => (
                                <tr key={step.rank}><th scope="row" className="py-1.5 text-left font-medium tabular-nums">R{step.rank}</th><td className={NUMBERS}>{number.format(step.endoFromPrev)} Endo</td><td className={NUMBERS}>{number.format(step.creditsFromPrev)} Cr</td></tr>
                            ))}
                        </tbody>
                    </table>
                </details>
            )}
        </DossierSection>
    );
}

export function ModCrossRefSection({ catalogId, userState, onNavigate }: DossierSectionProps) {
    const state = useTrackerStore((store) => userState === undefined ? store.state : userState);
    const eligibility = useMemo(() => evaluateCatalogRecordEligibility(catalogId), [catalogId]);
    const data = useMemo(() => eligibility.isPlayable ? getModDossierData(catalogId, state) : null, [catalogId, eligibility, state]);
    if (!eligibility.isPlayable || data?.isNonPlayable) return <ArchiveVariants catalogId={catalogId} kind="mod" onNavigate={onNavigate} userState={state} />;
    if (!data) return null;
    const { compatibility, modSet } = data;
    return (
        <>
            {modSet && (
                <DossierSection title="Mod Set Bonus & Sibling Set Mods">
                    <p className="font-medium text-[color:var(--wf-text-strong)]">{modSet.setName}</p>
                    <ol className={DOSSIER_ROWS}>
                        {modSet.bonusStatsByPieceCount.map((bonus, index) => (
                            <li key={index} className="flex gap-2 py-1.5">
                                <span className={`${MUTED} shrink-0 tabular-nums`}>{index + 1} {index === 0 ? "piece" : "pieces"}</span>
                                <span>{gameText(bonus)}</span>
                            </li>
                        ))}
                    </ol>
                    <CatalogLinkList targets={modSet.siblingMods} onNavigate={onNavigate} />
                </DossierSection>
            )}
            <DossierSection title="Compatible Equipment / Exclusive Targets">
                <p>{compatibility.compatLabel || compatibility.modType}{compatibility.isAugment ? " · Augment" : ""}{compatibility.triggerRestriction ? ` · ${compatibility.triggerRestriction}` : ""}</p>
                <CatalogLinkList targets={compatibility.exclusiveTargets} onNavigate={onNavigate} />
            </DossierSection>
            <UpgradeCostCalculator key={data.catalogId} upgrade={data.upgradeCost} />
            <VariantLinks siblings={data.variantSiblings} onNavigate={onNavigate} />
            <PlannerLink href={eligibility.canOpenInPlanner ? data.buildPlannerUrl : null} />
        </>
    );
}

export function ArcaneCrossRefSection({ catalogId, userState, onNavigate }: DossierSectionProps) {
    const inventory = useTrackerStore((store) => userState === undefined ? store.state.inventory : userState?.inventory);
    const eligibility = useMemo(() => evaluateCatalogRecordEligibility(catalogId), [catalogId]);
    const data = useMemo(() => eligibility.isPlayable ? getArcaneDossierData(catalogId, { inventory }) : null, [catalogId, eligibility, inventory]);
    if (!eligibility.isPlayable) return <ArchiveVariants catalogId={catalogId} kind="arcane" onNavigate={onNavigate} userState={{ inventory }} />;
    if (!data) return null;
    const { equipSlot, maxRank } = data;
    return (
        <>
            <DossierSection title={`R0 → R${maxRank} Progression`}>
                <table className="w-full text-xs">
                    <thead className={`border-b ${DOSSIER_HAIRLINE} text-[color:var(--wf-text-muted)]`}>
                        <tr><th scope="col" className="py-1 pr-2 text-left font-medium">Rank</th><th scope="col" className="text-left font-medium">Effect</th><th scope="col" className="pl-2 text-right font-medium">Total Copies</th></tr>
                    </thead>
                    <tbody className={DOSSIER_ROWS}>
                        {data.rankProgression.map((row) => (
                            <tr key={row.rank}>
                                <th scope="row" className="py-1.5 pr-2 text-left font-medium tabular-nums">R{row.rank}</th>
                                <td className="py-1.5">{row.stats.join(" · ") || "—"}</td>
                                <td className={`${NUMBERS} pl-2`}>{number.format(row.cumulativeCopiesRequired)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <dl className={`flex flex-wrap justify-between gap-x-3 border-t pt-2 ${DOSSIER_HAIRLINE}`}>
                    <dt className={MUTED}>Rank 0 Copies Needed</dt>
                    <dd className={NUMBERS} title="Upgrading consumes only Rank 0 duplicates">
                        {number.format(data.unrankedCopiesRemainingToMax)} unranked copies remaining to R{maxRank}
                    </dd>
                    {data.hasUnknownRankCopies && <dd className={`basis-full ${MUTED}`}>
                        Based on recorded ranks. Excludes {number.format(data.unknownRankCopyCount)} copies of unknown rank.
                    </dd>}
                    {data.totalOwnedEquivalentUnrankedCopies !== data.ownedEquivalentUnrankedCopies && <dd className={`basis-full ${MUTED}`}>
                        {data.hasUnknownRankCopies ? "At least " : ""}{number.format(data.totalOwnedEquivalentUnrankedCopies)} Rank 0 equivalents for dissolution, not fusion.
                    </dd>}
                </dl>
            </DossierSection>
            <DossierSection title="Equip Slot / Compatibility">
                <p>{equipSlot.label}{equipSlot.compatibleModCompats?.length ? ` · ${equipSlot.compatibleModCompats.join(", ")}` : ""}{equipSlot.requiresKitgun && equipSlot.category !== "kitguns" ? " · Kitguns only" : ""}</p>
                {data.vosforValue !== null && (
                    <dl className={`flex flex-wrap justify-between gap-x-3 border-t pt-2 ${DOSSIER_HAIRLINE}`}>
                        <dt className={MUTED}>Vosfor Dissolution</dt>
                        <dd className={NUMBERS}>Dissolves for {number.format(data.vosforValue)} Vosfor per unranked copy</dd>
                    </dl>
                )}
            </DossierSection>
            <PlannerLink href={eligibility.canOpenInPlanner ? data.buildPlannerUrl : null} />
        </>
    );
}

export function CompanionCrossRefSection({ catalogId, userState, onNavigate }: DossierSectionProps) {
    const state = useTrackerStore((store) => userState === undefined ? store.state : userState);
    const eligibility = useMemo(() => evaluateCatalogRecordEligibility(catalogId), [catalogId]);
    const data = useMemo(() => eligibility.isPlayable ? getCompanionDossierData(catalogId, state) : null, [catalogId, eligibility, state]);
    if (!eligibility.isPlayable) return <ArchiveVariants catalogId={catalogId} kind="item" onNavigate={onNavigate} userState={state} />;
    if (!data) return null;
    const beastClaws = data.companionWeapons.length > 0 && data.companionWeapons.every((weapon) => weapon.weaponSubKind === "beast_claws");
    return (
        <>
            {data.companionWeapons.length > 0 && (
                <DossierSection title={beastClaws ? "Beast Claws" : "Companion Weapon"}>
                    <CatalogLinkList targets={data.companionWeapons} onNavigate={onNavigate} thumbnail />
                </DossierSection>
            )}
            {data.signatureWeapons.length > 0 && (
                <DossierSection title="Signature Weapons"><CatalogLinkList targets={data.signatureWeapons} onNavigate={onNavigate} thumbnail /></DossierSection>
            )}
            {data.preceptMods.length > 0 && (
                <DossierSection title="Precept Mods"><CatalogLinkList targets={data.preceptMods} onNavigate={onNavigate} /></DossierSection>
            )}
        </>
    );
}
