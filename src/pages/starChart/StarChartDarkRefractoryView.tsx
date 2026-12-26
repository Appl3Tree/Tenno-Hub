import { useMemo } from "react";
import { WorkspaceAction, WorkspaceSection } from "../../components/workspace/WorkspaceChrome";
import type { StarChartNode } from "../../domain/models/starChart";
import { isWorldStateEntryActive } from "../../lib/worldStateCache";
import SpoilerVeil from "../handbook/SpoilerVeil";
import { WorldStateDescendiaSection } from "../worldState/WorldStateDescendiaSection";
import type { StarChartRealmViewProps } from "./StarChartHollvaniaView";

const CATHEDRALE_ID = "node:hub/dark-refractory-deimos/la-cathedrale";
const GUILTY_ID = "node:mr/dark-refractory-deimos/the-guilty";
const RECALLS = [
    { id: "node:mr/dark-refractory-deimos/recall-hunhullus", reward: "Lyroic Bridge" },
    { id: "node:mr/dark-refractory-deimos/recall-dactolyst", reward: "Ren Hypercore" },
    { id: "node:mr/dark-refractory-deimos/recall-vanguard", reward: "Ascaris Prime" },
] as const;
const DESCENDIA_ENTRIES = [
    { id: "node:mr/dark-refractory-deimos/descend", caption: "Start the weekly descent" },
    { id: "node:mr/dark-refractory-deimos/descend-from-maries-sanctuary", caption: "Infernum 7 checkpoint" },
    { id: "node:mr/dark-refractory-deimos/descend-from-lyons-sanctuary", caption: "Infernum 14 checkpoint" },
    { id: "node:mr/dark-refractory-deimos/roathes-oblivion", caption: "Infernum 21 encounter" },
] as const;

const VAULT_PANEL = "min-w-0 space-y-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 sm:p-4";
const SOURCE_LINK = "inline-flex min-h-11 items-center rounded px-1 text-xs font-medium text-[color:var(--wf-accent-text)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]";

type StarChartDarkRefractoryViewProps = StarChartRealmViewProps & {
    /** False for Mission Preview before completing the quest. */
    hasOldPeace?: boolean;
    spoilersRevealed?: boolean;
};

function RecallEntry({ node, detail, onInspect }: { node: StarChartNode; detail: string; onInspect(id: string): void }) {
    return (
        <button type="button" onClick={() => onInspect(node.id)}
            className="flex min-h-16 w-full min-w-0 flex-col justify-center gap-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-left hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]">
            <span className="wrap-anywhere text-sm font-semibold text-[color:var(--wf-text-strong)]">{node.name}</span>
            <span className="wrap-anywhere text-xs text-[color:var(--wf-text-muted)]">{detail}</span>
        </button>
    );
}

export function StarChartDarkRefractoryView({ nodes, onInspectNode, steelPathMode, data, now, fetchedAt, matchingNodeIds, hasOldPeace, spoilersRevealed }: StarChartDarkRefractoryViewProps) {
    const byId = useMemo(() => {
        const index = new Map<string, StarChartNode>();
        for (const node of nodes) {
            if (!matchingNodeIds || matchingNodeIds.has(node.id)) index.set(node.id, node);
        }
        return index;
    }, [nodes, matchingNodeIds]);
    const cathedral = hasOldPeace === false ? undefined : byId.get(CATHEDRALE_ID);
    const guilty = hasOldPeace === false ? undefined : byId.get(GUILTY_ID);
    const rotation = data?.descendiaRotation;
    const currentRotation = rotation && now < Date.parse(rotation.expiry) && isWorldStateEntryActive(rotation, now) ? rotation : null;

    return (
        <div className="min-w-0 space-y-4">
            <WorkspaceSection title="Dark Refractory" subtitle={`Deimos · Memory access · ${steelPathMode ? "Steel Path" : "Normal Path"}`}>
                <p className="mb-3 text-sm text-[color:var(--wf-text-muted)]">
                    The Old Peace unlocks the Dark Refractory from Navigation or the Sanctum Anatomica. Mission Preview after The Teacher lets you try Descendia and The Perita Rebellion without unlocking their related story content. Public matchmaking in Mission Preview requires Mastery Rank 10.
                </p>
                <div className="grid gap-3 lg:grid-cols-2">
                    <section aria-label="The Perita Rebellion" className={VAULT_PANEL}>
                        <h3 className="text-base font-semibold text-[color:var(--wf-text-strong)]">The Perita Rebellion</h3>
                        <p className="text-sm text-[color:var(--wf-text-muted)]">Complete Orders for 12 minutes, then face the boss chosen by your Recall. These are memory missions, not the present-day Perita Star Chart.</p>
                        <ul className="grid gap-2">
                            {RECALLS.map(({ id, reward }) => {
                                const node = byId.get(id);
                                return node && <li key={id}><RecallEntry node={node} detail={`Boss reward: ${reward}`} onInspect={onInspectNode} /></li>;
                            })}
                        </ul>
                    </section>
                    <section aria-label="Descendia entry points" className={VAULT_PANEL}>
                        <h3 className="text-base font-semibold text-[color:var(--wf-text-strong)]">The Descendia</h3>
                        <p className="text-sm text-[color:var(--wf-text-muted)]">Descend 21 Infernums. Checkpoints and one-time weekly rewards are separate on Normal and Steel Path. You can replay before the Monday 00:00 UTC reset, but weekly rewards do not refresh early.</p>
                        <ol className="grid gap-2 border-l border-[color:var(--wf-accent-border)] pl-3">
                            {DESCENDIA_ENTRIES.map(({ id, caption }) => {
                                const node = byId.get(id);
                                return node && <li key={id}><RecallEntry node={node} detail={caption} onInspect={onInspectNode} /></li>;
                            })}
                        </ol>
                        {steelPathMode && (
                            <p className="text-xs text-[color:var(--wf-text-muted)]">For the Descendia portion of the Steel Path trophy, clear the full descent and extract, then return for one separate Roathe fight and extract again.</p>
                        )}
                    </section>
                </div>

                {cathedral && (
                    <div className={`mt-3 ${VAULT_PANEL}`}>
                        <RecallEntry node={cathedral} detail="Hub · Enter with the Drifter from Sanctum Anatomica after The Old Peace" onInspect={onInspectNode} />
                    </div>
                )}
                {guilty && (
                    <div className="mt-3 [&_button]:min-h-11">
                        <SpoilerVeil milestone="Hidden encounter after The Old Peace" compact>
                            <section aria-label={guilty.name} className={VAULT_PANEL}>
                                <h3 className="text-base font-semibold text-[color:var(--wf-text-strong)]">{guilty.name}</h3>
                                <p className="text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                                    After completing The Old Peace, equip Uriel and use Bow or Deep Bow before the Lotus in the Dark Refractory at Sanctum Anatomica. Then enable The Guilty on The Perita Rebellion screen. Mission Preview and revealing this guide do not unlock the boss rush.
                                </p>
                                <div className="flex flex-wrap items-center gap-x-3">
                                    <WorkspaceAction variant="primary" className="min-h-11" onClick={() => onInspectNode(guilty.id)}>Inspect {guilty.name}</WorkspaceAction>
                                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/The_Guilty#Unlocking" target="_blank" rel="noreferrer">Unlocking The Guilty · Warframe Wiki</a>
                                </div>
                            </section>
                        </SpoilerVeil>
                    </div>
                )}
                {matchingNodeIds && !byId.size && <p className="mt-3 text-sm text-[color:var(--wf-text-muted)]">No Dark Refractory locations match the current filters.</p>}
                <div aria-label="Dark Refractory sources" className="mt-2 flex flex-wrap gap-x-3">
                    <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/41-0-0" target="_blank" rel="noreferrer">The Old Peace · Digital Extremes</a>
                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/The_Descendia" target="_blank" rel="noreferrer">Descendia · Warframe Wiki</a>
                    <a className={SOURCE_LINK} href="https://wiki.warframe.com/w/The_Perita_Rebellion" target="_blank" rel="noreferrer">Perita Rebellion · Warframe Wiki</a>
                    {steelPathMode && <a className={SOURCE_LINK} href="https://www.warframe.com/en/patch-notes/pc/42-0-4" target="_blank" rel="noreferrer">Trophy requirements · Digital Extremes</a>}
                </div>
            </WorkspaceSection>
            {currentRotation ? (
                <WorldStateDescendiaSection spoilersRevealed={spoilersRevealed} rotation={currentRotation} now={now} fetchedAt={fetchedAt} steelPathMode={steelPathMode} />
            ) : (
                <WorkspaceSection title="Descendia rotation">
                    <p className="text-sm text-[color:var(--wf-text-muted)]">No current weekly rotation reported by World State. The entry-point guide above is available without a live snapshot.</p>
                </WorkspaceSection>
            )}
        </div>
    );
}
