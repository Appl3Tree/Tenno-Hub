import { useMemo, useState, type ReactNode } from "react";
import { IntrinsicsPanel } from "../../components/intrinsics/IntrinsicsDetails";
import { WorkspaceAction, WorkspaceSection } from "../../components/workspace/WorkspaceChrome";
import type { StarChartNode } from "../../domain/models/starChart";
import SpoilerVeil from "../handbook/SpoilerVeil";
import type { StarChartRealmViewProps } from "./StarChartHollvaniaView";

const BASE_MODES = [
    {
        id: "node:mr/duviri/the-circuit",
        description: "Warframe-only rounds in the Undercroft, with a weekly reward track.",
        icon: <polygon points="12,2 15.5,9 23,10 17.5,15.5 19,23 12,19.5 5,23 6.5,15.5 1,10 8.5,9" />,
    },
    {
        id: "node:duviri/experience",
        description: "Follow the Spiral story or explore the open world and its side objectives.",
        icon: <><circle cx="12" cy="12" r="9" /><path d="M12 3c-6.7 6.7-6.7 11.3 0 18m0-18c6.7 6.7 6.7 11.3 0 18M3 12h18" opacity=".55" /></>,
    },
    {
        id: "node:duviri/lone_story",
        description: "Play the Spiral story without the open-world side objectives.",
        icon: <><path d="M12 22s-8-6-8-12a8 8 0 1 1 16 0c0 6-8 12-8 12z" /><circle cx="12" cy="10" r="3" /></>,
    },
] as const;
const ISLEWEAVER_ID = "node:duviri/isleweaver";
const SPIRALS = [
    { mood: "Joy", courtier: "Mathila", location: "Mathila’s Farm", vagabond: "In a cave beneath Thrax Gardens." },
    { mood: "Anger", courtier: "Lodun", location: "Upperhaven", vagabond: "At the top of the main spire of the King’s Palace." },
    { mood: "Envy", courtier: "Bombastine", location: "The Agora", vagabond: "Near the scholar’s tomb, in a cave near Fort Wyrmsoul." },
    { mood: "Sorrow", courtier: "Luscinia", location: "Chamber of the Muses", vagabond: "Above the cave entrance by the pond near Moirai Crossing." },
    { mood: "Fear", courtier: "Sythel", location: "Her home on the mountain between Titan’s Rest and Clustos Arch", vagabond: "Behind Sythel’s house near Titan’s Rest." },
] as const;
const POINTS_OF_INTEREST = [
    { name: "Archarbor", moods: ["Joy", "Envy", "Sorrow"], detail: "Island with an Enigma puzzle in The Duviri Experience." },
    { name: "Amphitheater", moods: ["Joy", "Anger", "Envy", "Fear"], detail: "Look here for Eevani and Dracroot when the island is present." },
    { name: "Kullervo’s Hold", moods: ["Anger", "Sorrow", "Fear"], detail: "Talk to the Warden in The Duviri Experience. Defeat both Kullervo and the Orowyrm to earn Kullervo’s Bane." },
] as const satisfies readonly { name: string; moods: readonly (typeof SPIRALS[number]["mood"])[]; detail: string }[];

const UTC_TIME = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const SOURCE_LINK = "inline-flex min-h-11 items-center rounded px-1 text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const GUIDE_CARD = "min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3";

type StarChartDuviriViewProps = StarChartRealmViewProps & {
    /** Parent's completion map for the selected difficulty. */
    completed?: Readonly<Record<string, boolean>>;
};

function DuviriArchway({ node, description, icon, complete, onInspect }: {
    node: StarChartNode;
    description: string;
    icon: ReactNode;
    complete: boolean;
    onInspect(id: string): void;
}) {
    return (
        <button type="button" onClick={() => onInspect(node.id)}
            className="relative flex h-full min-h-11 w-full min-w-0 flex-col items-center gap-2 border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-3 pt-7 pb-4 text-center shadow-[inset_0_0_2rem_var(--wf-accent-soft)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
            style={{ borderRadius: "50% 50% 12px 12px / 34px 34px 12px 12px" }}>
            <span aria-hidden="true" className="absolute inset-x-6 top-1.5 h-px bg-gradient-to-r from-transparent via-[var(--wf-accent-border)] to-transparent" />
            <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="size-6">{icon}</svg>
            </span>
            <span className="wrap-anywhere text-sm font-bold tracking-wide text-[color:var(--wf-text-strong)]">{node.name}</span>
            <span className="wrap-anywhere text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{description}</span>
            {complete && <span className="rounded-full bg-[color:var(--wf-success-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-success)]">Complete</span>}
        </button>
    );
}

export function StarChartDuviriView({ nodes, onInspectNode, steelPathMode, data, now, matchingNodeIds, completed }: StarChartDuviriViewProps) {
    const [showIntrinsics, setShowIntrinsics] = useState(false);
    const byId = useMemo(() => {
        const index = new Map<string, StarChartNode>();
        for (const node of nodes) index.set(node.id, node);
        return index;
    }, [nodes]);
    const isleweaver = (!matchingNodeIds || matchingNodeIds.has(ISLEWEAVER_ID)) ? byId.get(ISLEWEAVER_ID) : undefined;
    const baseModes = useMemo(() => BASE_MODES.flatMap((mode) => {
        const node = byId.get(mode.id);
        return node && (!matchingNodeIds || matchingNodeIds.has(mode.id)) ? [{ ...mode, node }] : [];
    }), [byId, matchingNodeIds]);
    const completedCount = completed ? BASE_MODES.reduce((count, { id }) => count + Number(byId.has(id) && completed[id] === true), 0) : null;
    const difficulty = steelPathMode ? "Steel Path" : "Normal Path";
    const cycle = data?.duviriCycle;
    const spiralEndsAt = Date.parse(cycle?.expiry ?? "");
    const currentCycle = cycle && now < spiralEndsAt ? cycle : null;
    const spiralMinutesLeft = currentCycle ? Math.ceil((spiralEndsAt - now) / 60_000) : null;
    const mood = currentCycle?.state.trim().replace(/\s+spiral$/i, "");
    const spiral = SPIRALS.find((entry) => entry.mood.toLowerCase() === mood?.toLowerCase());
    const category = steelPathMode ? "hard" : "normal";
    const circuitChoices = currentCycle?.choices.find((choice) => choice.category === category || choice.categoryKey.toLowerCase() === `exc_${category}`)?.choices;

    return (
        <div className="min-w-0 space-y-4">
            {showIntrinsics && <IntrinsicsPanel mode="duviri" onClose={() => setShowIntrinsics(false)} />}
            <WorkspaceSection title="Duviri" subtitle={completedCount === null ? difficulty : `${difficulty} · ${completedCount}/3 base modes complete`}
                actions={<WorkspaceAction variant="primary" className="min-h-11" onClick={() => setShowIntrinsics(true)}>Duviri Intrinsics</WorkspaceAction>} wrapActions>
                <div className="rounded-2xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-bg-canvas)] p-3 sm:p-4" style={{ backgroundImage: "radial-gradient(ellipse at 50% 0%, var(--wf-accent-soft), transparent 70%)" }}>
                    <div className="mb-4 text-center">
                        <h3 className="text-xs font-semibold tracking-widest text-[color:var(--wf-text-muted)] uppercase">Current Spiral</h3>
                        {currentCycle && mood ? (
                            <p className="mt-1 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-sm text-[color:var(--wf-text-muted)]">
                                <strong className="text-lg text-[color:var(--wf-text-strong)]">{spiral?.mood ?? mood} Spiral</strong>
                                {spiral && <span>· {spiral.courtier} narrates</span>}
                                <span>· Changes at <time dateTime={currentCycle.expiry}>{UTC_TIME.format(spiralEndsAt)} UTC</time> ({spiralMinutesLeft} min)</span>
                            </p>
                        ) : <p className="mt-1 text-sm text-[color:var(--wf-text-muted)]">No current Spiral reported by World State.</p>}
                    </div>

                    {baseModes.length > 0 ? (
                        <ul className="grid gap-2 sm:grid-cols-3">
                            {baseModes.map(({ id, node, description, icon }) => (
                                <li key={id} className="min-w-0">
                                    <DuviriArchway node={node} description={description} icon={icon} complete={completed?.[id] === true} onInspect={onInspectNode} />
                                </li>
                            ))}
                        </ul>
                    ) : !isleweaver && <p className="text-sm text-[color:var(--wf-text-muted)]">{matchingNodeIds ? "No Duviri modes match the current filters." : "No base modes are available in this chart view."}</p>}
                    <p className="mt-3 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                        Duviri Steel Path requires the Origin System Steel Path unlock and a Normal clear of The Duviri Experience, The Lone Story, and The Circuit. The tracker records these paths separately.
                    </p>
                </div>

                <section aria-label="Circuit rewards" className={`mt-3 ${GUIDE_CARD}`}>
                    <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">The Circuit · {difficulty}</h3>
                    <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{steelPathMode ? "Pick two Incarnon Genesis adapters in reward order in-game." : "Pick one Warframe reward track in-game."}</p>
                    {circuitChoices?.length ? (
                        <ul aria-label="Current reward choices" className="mt-2 flex flex-wrap gap-1.5">
                            {circuitChoices.map((choice) => (
                                <li key={choice} className="wrap-anywhere rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-accent-text)]">{choice.replace(/([a-z])([A-Z])/g, "$1 $2")}</li>
                            ))}
                        </ul>
                    ) : <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">No current reward choices reported for this path.</p>}
                </section>

                {isleweaver && (
                    <section aria-label={isleweaver.name} className={`mt-3 grid items-start gap-3 sm:grid-cols-[minmax(12rem,1fr)_2fr] ${GUIDE_CARD}`}>
                        <DuviriArchway node={isleweaver} description="Separate story mission; it does not follow the current Mood Spiral." icon={<path d="M12 3 4 9v6l8 6 8-6V9l-8-6Zm0 0v18M4 9l8 6 8-6" />} complete={completed?.[ISLEWEAVER_ID] === true} onInspect={onInspectNode} />
                        <div className="min-w-0 space-y-2">
                            <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Isleweaver access</h3>
                            <p className="text-sm text-[color:var(--wf-text-muted)]">Complete The Hex to unlock Isleweaver. It is not one of the three Normal clears required for Duviri Steel Path. On Steel Path, Isleweaver uses the usual Steel Path modifiers, not the reduced scaling of the base Duviri modes.</p>
                            <div className="[&_button]:min-h-11">
                                <SpoilerVeil compact milestone="Isleweaver story details">
                                    <p className="text-xs text-[color:var(--wf-text-muted)]">The Triumph of Dust leads through Scholar’s Landing and Oraxia’s Lair. Carry the run through to the final encounter to earn Scuttler Husks and {steelPathMode ? 15 : 10} Pathos Clamps.</p>
                                    <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/39-0-0" target="_blank" rel="noreferrer">Isleweaver · Digital Extremes</a>
                                </SpoilerVeil>
                            </div>
                        </div>
                    </section>
                )}
            </WorkspaceSection>

            <WorkspaceSection title="Duviri Spiral Field Guide" subtitle="The two-hour Mood Spiral changes the landscape and which islands appear in The Duviri Experience.">
                <div className="grid gap-2 sm:grid-cols-3">
                    {POINTS_OF_INTEREST.map(({ name, moods, detail }) => (
                        <div key={name} className={GUIDE_CARD}>
                            <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{name}</h3>
                            <p className="mt-1 text-xs font-medium text-[color:var(--wf-accent-text)]">{moods.join(" · ")}</p>
                            <p className="mt-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{detail}</p>
                            {spiral && <p className="mt-1 text-xs font-medium text-[color:var(--wf-text)]">{moods.some((mood) => mood === spiral.mood) ? "Present" : "Absent"} in the {spiral.mood} Spiral.</p>}
                        </div>
                    ))}
                </div>
                <details className={`mt-3 ${GUIDE_CARD}`}>
                    <summary className="min-h-11 cursor-pointer rounded py-3 text-sm font-semibold text-[color:var(--wf-text-strong)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">Courtier locations</summary>
                    <p className="mb-2 text-xs text-[color:var(--wf-text-muted)]">A courtier narrates their own Spiral. Look for the other four at these locations.</p>
                    <dl className="grid gap-2 text-xs text-[color:var(--wf-text-muted)] sm:grid-cols-2">
                        {SPIRALS.map((entry) => (
                            <div key={entry.mood}>
                                <dt className="font-semibold text-[color:var(--wf-text-strong)]">{entry.courtier} · {entry.mood}</dt>
                                <dd>{spiral === entry ? "Narrating now; not at their usual location." : entry.location}</dd>
                            </div>
                        ))}
                    </dl>
                </details>
                <div className="mt-3 [&_button]:min-h-11">
                    <SpoilerVeil milestone="Hidden Duviri discoveries" compact>
                        <details className={GUIDE_CARD}>
                            <summary className="min-h-11 cursor-pointer rounded py-3 text-sm font-semibold text-[color:var(--wf-text-strong)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">The Vagabond</summary>
                            <p className="mb-2 text-xs text-[color:var(--wf-text-muted)]">The Vagabond changes location with the Spiral and disappears when you look away.</p>
                            <dl className="grid gap-2 text-xs text-[color:var(--wf-text-muted)] sm:grid-cols-2">
                                {SPIRALS.map((entry) => <div key={entry.mood}><dt className="font-semibold text-[color:var(--wf-text-strong)]">{entry.mood}{spiral === entry ? " · Current" : ""}</dt><dd>{entry.vagabond}</dd></div>)}
                            </dl>
                            <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/Duviri#The_Vagabond" target="_blank" rel="noreferrer">Vagabond locations · Warframe Wiki</a>
                        </details>
                    </SpoilerVeil>
                </div>
                <div aria-label="Duviri sources" className="mt-2 flex flex-wrap gap-x-3">
                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/Duviri#Points_of_Interest" target="_blank" rel="noreferrer">Duviri locations · Warframe Wiki</a>
                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/The_Circuit" target="_blank" rel="noreferrer">The Circuit guide</a>
                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/The_Steel_Path" target="_blank" rel="noreferrer">Steel Path requirements</a>
                </div>
            </WorkspaceSection>
        </div>
    );
}
