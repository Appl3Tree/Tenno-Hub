import { useMemo, useState } from "react";
import { TrackerCalendarModal } from "../../components/resetTracker/resetTrackerCalendarModal";
import { WorkspaceAction, WorkspaceSection } from "../../components/workspace/WorkspaceChrome";
import type { StarChartNode } from "../../domain/models/starChart";
import { normalizeArchimedeaTag, type ArchimedeaModifier, type WorldStateData } from "../../lib/worldStateCache";

export interface StarChartRealmViewProps {
    nodes: readonly StarChartNode[];
    onInspectNode(id: string): void;
    steelPathMode: boolean;
    data: WorldStateData | null;
    now: number;
    fetchedAt: number | null;
    matchingNodeIds?: ReadonlySet<string>;
}

const DISTRICT_IDS = [
    "node:hub/hollvania/central-mall",
    "node:mr/hollvania/legacyte-harvest",
    "node:mr/hollvania/hell-scrub-scaldra",
    "node:mr/hollvania/hell-scrub-techrot",
    "node:mr/hollvania/exterminate-scaldra",
    "node:mr/hollvania/exterminate-techrot",
    "node:mr/hollvania/assassinate-h-09-tank",
    "node:mr/hollvania/faceoff-squad-vs-squad",
    "node:mr/hollvania/faceoff-single-squad",
    "node:mr/hollvania/solstice-square",
];

const SEASONS = [
    { name: "Winter", months: "January–March", eximus: "Arctic Eximus" },
    { name: "Spring", months: "April–June", eximus: "Jade Light Eximus" },
    { name: "Summer", months: "July–September", eximus: "Arson Eximus" },
    { name: "Autumn", months: "October–December", eximus: "Energy Leech Eximus" },
] as const;

const TIME_UTC = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const WEEK_MS = 7 * 86_400_000;
const MONDAY_EPOCH = Date.UTC(1970, 0, 5);
const SOURCE_LINK = "inline-flex min-h-11 items-center rounded px-1 text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const PANEL = "min-w-0 space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3";

function ModifierList({ title, modifiers }: { title: string; modifiers?: readonly ArchimedeaModifier[] }) {
    if (!modifiers?.length) return null;
    return (
        <div className="mt-2">
            <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">{title}</div>
            <ul className="mt-1 space-y-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                {modifiers.map((modifier, index) => (
                    <li key={`${modifier.tag}:${index}`} className="wrap-anywhere">
                        {modifier.tag && <span className="font-medium text-[color:var(--wf-text)]">{modifier.tag}</span>}
                        {modifier.rarity && <span> ({modifier.rarity})</span>}
                        {modifier.description && <span className="whitespace-pre-line">{modifier.tag ? " — " : ""}{modifier.description}</span>}
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function StarChartHollvaniaView({ nodes, onInspectNode, steelPathMode, data, now, fetchedAt, matchingNodeIds }: StarChartRealmViewProps) {
    const [calendarWeekOpen, setCalendarWeekOpen] = useState<number | null>(null);
    const weekStart = MONDAY_EPOCH + Math.floor((now - MONDAY_EPOCH) / WEEK_MS) * WEEK_MS;
    const sourceTime = Date.parse(data?.apiTimestamp ?? "");
    const calendar = (Number.isFinite(sourceTime) ? sourceTime : fetchedAt ?? -Infinity) >= weekStart ? data?.calendar : null;
    const seasonName = calendar?.season?.trim();
    const season = SEASONS.find(({ name }) => name.toLowerCase() === seasonName?.toLowerCase());
    const nextSeason = weekStart + WEEK_MS;
    const temporal = data?.archimedeas.find((entry) =>
        normalizeArchimedeaTag(entry.tag) === "CT_HEX" && !entry.expired && now < Date.parse(entry.endDate),
    );
    const districts = useMemo(() => {
        const byId = new Map<string, StarChartNode>();
        for (const node of nodes) byId.set(node.id, node);
        return DISTRICT_IDS.flatMap((id) => {
            const node = byId.get(id);
            return node && (!matchingNodeIds || matchingNodeIds.has(id)) ? [node] : [];
        });
    }, [nodes, matchingNodeIds]);

    return (
        <WorkspaceSection title="Höllvania" subtitle="1999 district network · Pom-2 schematic, not a geographic map">
            {calendar?.days.length && calendarWeekOpen === weekStart ? (
                <TrackerCalendarModal calendar={calendar} onClose={() => setCalendarWeekOpen(null)} />
            ) : null}

            <div className="relative isolate overflow-hidden rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-bg-canvas)] p-3 sm:p-4" style={{ backgroundImage: "repeating-linear-gradient(0deg, var(--wf-surface-soft) 0 1px, transparent 1px 5px)" }}>
                <svg aria-hidden="true" viewBox="0 0 900 400" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 -z-10 size-full" fill="none" stroke="var(--wf-chart-grid)" strokeWidth="2">
                    <path d="M-20 110H136L195 39H420L504 122H704L790 44H920M-20 244H85L151 181H431L531 282H682L737 228H920M-20 330H273L331 276H441L532 364H727L819 298H920M207-10V59L281 134V230L232 277V415M464-10V64L377 151V261L428 310V415M633-10V93L603 126V208L652 258V415" />
                </svg>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-[color:var(--wf-border-strong)] pb-2">
                    <h3 className="font-mono text-sm font-bold tracking-wide text-[color:var(--wf-accent-text)]">POM-2 / DISTRICT DIRECTORY</h3>
                    <span className="font-mono text-xs text-[color:var(--wf-text-muted)]">{steelPathMode ? "Steel Path" : "Normal Path"}</span>
                </div>
                {districts.length > 0 ? (
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {districts.map((node) => (
                            <li key={node.id} className="min-w-0">
                                <button type="button" onClick={() => onInspectNode(node.id)}
                                    className="flex h-full min-h-16 w-full flex-col justify-center gap-1 rounded-md border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-left hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">
                                    <span className="wrap-anywhere font-semibold text-[color:var(--wf-text-strong)]">{node.name}</span>
                                    <span className="wrap-anywhere font-mono text-xs text-[color:var(--wf-text-muted)]">
                                        {node.nodeType === "hub" ? "Hub · The Hex" : [node.missionType, node.faction].filter(Boolean).join(" · ")}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-sm text-[color:var(--wf-text-muted)]">{matchingNodeIds ? "No district matches the current filters." : "No district is available in this chart view."}</p>
                )}
            </div>

            <div className="mt-4 grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <section aria-label="1999 Calendar" className={PANEL}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-base font-semibold text-[color:var(--wf-text-strong)]">1999 Calendar</h3>
                        {calendar?.days.length ? (
                            <WorkspaceAction variant="primary" className="min-h-11" onClick={() => setCalendarWeekOpen(weekStart)}>Open 1999 Calendar</WorkspaceAction>
                        ) : null}
                    </div>
                    {seasonName ? (
                        <p className="text-sm text-[color:var(--wf-text-muted)]">
                            Current season: <strong className="text-[color:var(--wf-text-strong)]">{season?.name ?? seasonName}</strong>
                            {season && <> · {season.eximus} appear more often.</>}
                        </p>
                    ) : <p className="text-sm text-[color:var(--wf-text-muted)]">No current season reported by World State.</p>}
                    {!calendar?.days.length && <p className="text-xs text-[color:var(--wf-text-muted)]">No current Calendar entries. The seasonal guide is still available.</p>}
                    <p className="text-xs text-[color:var(--wf-text-muted)]">
                        Next season starts <time dateTime={new Date(nextSeason).toISOString()}>{TIME_UTC.format(nextSeason)} UTC</time> (Monday reset).
                    </p>
                    <details>
                        <summary className="min-h-11 cursor-pointer rounded px-1 py-3 text-sm font-medium text-[color:var(--wf-text)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">Seasonal effects</summary>
                        <p className="mb-2 text-xs text-[color:var(--wf-text-muted)]">The city changes with the season, and one Eximus type becomes more common. Each season lasts one real week.</p>
                        <dl className="space-y-1.5 text-xs text-[color:var(--wf-text-muted)]">
                            {SEASONS.map((entry) => (
                                <div key={entry.name}>
                                    <dt className="inline font-semibold text-[color:var(--wf-text)]">{entry.name}</dt>
                                    <dd className="inline"> · {entry.months} · {entry.eximus}</dd>
                                </div>
                            ))}
                        </dl>
                    </details>
                </section>

                <section aria-label="Temporal Archimedea" className={PANEL}>
                    <h3 className="text-base font-semibold text-[color:var(--wf-text-strong)]">Temporal Archimedea</h3>
                    <p className="text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                        Visit Kaya in Höllvania Central Mall after The Hex and Rank 5 (Pizza Party). Spend two weekly Search Pulses to unlock three back-to-back missions without changing your loadout.
                    </p>
                    <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                        Peely Pix provide buffs on individual missions. Deviations change mission rules; Elite Temporal Archimedea adds an extra risk in each mission. Normal and Elite are independent of the Star Chart difficulty toggle.
                    </p>
                    {temporal ? (
                        <>
                            <p className="text-xs font-medium text-[color:var(--wf-accent-text)]">Current rotation · resets <time dateTime={temporal.endDate}>{TIME_UTC.format(Date.parse(temporal.endDate))} UTC</time></p>
                            {temporal.variants.length > 0 ? (
                                <ol className="grid gap-2 sm:grid-cols-3">
                                    {temporal.variants.map((variant, index) => {
                                        const location = variant.node.replace(/\s+\(H[öo]llvania\)$/iu, "");
                                        const district = location ? districts.find((node) => node.sourceUniqueName === location || node.name === location) : undefined;
                                        return (
                                            <li key={index} className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-2.5 text-sm">
                                                <span className="block wrap-anywhere font-semibold text-[color:var(--wf-text-strong)]">{index + 1}. {variant.type || "Mission"}</span>
                                                {(variant.node || variant.faction) && <p className="wrap-anywhere text-xs text-[color:var(--wf-text-muted)]">{[district?.name ?? variant.node, variant.faction].filter(Boolean).join(" · ")}</p>}
                                                {(variant.modifier || variant.modifierDescription) && <p className="mt-2 wrap-anywhere text-xs leading-relaxed text-[color:var(--wf-text-muted)]"><strong className="text-[color:var(--wf-text)]">{variant.modifier || "Deviation"}</strong>{variant.modifierDescription && <> — {variant.modifierDescription}</>}</p>}
                                                <ModifierList title="Mission risks" modifiers={variant.risks} />
                                                {district && <WorkspaceAction className="mt-2 min-h-11 text-left text-xs" onClick={() => onInspectNode(district.id)}>Inspect {district.name}</WorkspaceAction>}
                                            </li>
                                        );
                                    })}
                                </ol>
                            ) : <p className="text-xs text-[color:var(--wf-text-muted)]">No mission variants reported for this rotation.</p>}
                            <ModifierList title="Personal modifiers" modifiers={temporal.personalModifiers} />
                            <ModifierList title="Deviations" modifiers={temporal.deviations} />
                            <ModifierList title="Risk variables" modifiers={temporal.risks} />
                        </>
                    ) : <p className="text-sm text-[color:var(--wf-text-muted)]">No current Temporal Archimedea rotation reported by World State.</p>}
                </section>
            </div>
            <div aria-label="Höllvania sources" className="mt-2 flex flex-wrap gap-x-3">
                <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/H%C3%B6llvania" target="_blank" rel="noreferrer">Districts · Warframe Wiki</a>
                <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/1999_Calendar#Seasons" target="_blank" rel="noreferrer">Seasons · Warframe Wiki</a>
                <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/Temporal_Archimedea" target="_blank" rel="noreferrer">Temporal Archimedea guide</a>
            </div>
        </WorkspaceSection>
    );
}
