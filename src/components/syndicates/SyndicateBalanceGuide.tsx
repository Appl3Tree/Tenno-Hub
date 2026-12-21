/* eslint-disable react-refresh/only-export-components -- The relationship table is a testable game-data contract. */
import { useMemo, useState } from "react";
import { SY } from "../../domain/ids/syndicateIds";
import type { SyndicateState } from "../../domain/types";
import { WorkspacePillButton, WorkspaceSection } from "../workspace/WorkspaceChrome";
import { InfoHint } from "../../ui/components/InfoHint";

type RelationshipKind = "ally" | "opposed" | "enemy";

type RelayRelationship = {
    ally?: string;
    opposed?: string;
    enemy?: string;
};

/** The in-game relationship table for the six primary Relay Syndicates. */
export const RELAY_BALANCE_MATRIX: Record<string, RelayRelationship> = {
    [SY.STEEL_MERIDIAN]: { ally: SY.RED_VEIL, opposed: SY.NEW_LOKA, enemy: SY.THE_PERRIN_SEQUENCE },
    [SY.ARBITERS_OF_HEXIS]: { ally: SY.CEPHALON_SUDA, opposed: SY.THE_PERRIN_SEQUENCE, enemy: SY.RED_VEIL },
    [SY.CEPHALON_SUDA]: { ally: SY.ARBITERS_OF_HEXIS, opposed: SY.RED_VEIL, enemy: SY.NEW_LOKA },
    [SY.THE_PERRIN_SEQUENCE]: { ally: SY.NEW_LOKA, opposed: SY.ARBITERS_OF_HEXIS, enemy: SY.STEEL_MERIDIAN },
    [SY.RED_VEIL]: { ally: SY.STEEL_MERIDIAN, opposed: SY.CEPHALON_SUDA, enemy: SY.ARBITERS_OF_HEXIS },
    [SY.NEW_LOKA]: { ally: SY.THE_PERRIN_SEQUENCE, opposed: SY.STEEL_MERIDIAN, enemy: SY.CEPHALON_SUDA },
};

const RELAY_NAMES: Record<string, string> = {
    [SY.STEEL_MERIDIAN]: "Steel Meridian",
    [SY.ARBITERS_OF_HEXIS]: "Arbiters of Hexis",
    [SY.CEPHALON_SUDA]: "Cephalon Suda",
    [SY.THE_PERRIN_SEQUENCE]: "The Perrin Sequence",
    [SY.RED_VEIL]: "Red Veil",
    [SY.NEW_LOKA]: "New Loka",
};

const EASY_GROUPS = [
    { id: "left-easy", label: "Left Trio", ids: [SY.STEEL_MERIDIAN, SY.ARBITERS_OF_HEXIS, SY.CEPHALON_SUDA] },
    { id: "right-easy", label: "Right Trio", ids: [SY.RED_VEIL, SY.THE_PERRIN_SEQUENCE, SY.NEW_LOKA] },
] as const;

const ADVANCED_GROUPS = [
    { id: "left-advanced", label: "Left + Red Veil", ids: [SY.STEEL_MERIDIAN, SY.RED_VEIL, SY.CEPHALON_SUDA, SY.ARBITERS_OF_HEXIS], ratio: "Steel Meridian 2 : Cephalon Suda 1", pledgeIds: [SY.STEEL_MERIDIAN, SY.CEPHALON_SUDA] },
    { id: "right-advanced", label: "Right + Steel Meridian", ids: [SY.RED_VEIL, SY.STEEL_MERIDIAN, SY.NEW_LOKA, SY.THE_PERRIN_SEQUENCE], ratio: "Red Veil 2 : New Loka 1", pledgeIds: [SY.RED_VEIL, SY.NEW_LOKA] },
] as const;

type GuideGroup = (typeof EASY_GROUPS)[number] | (typeof ADVANCED_GROUPS)[number];

type Props = { syndicates: SyndicateState[] };

function displayName(id: string): string {
    return RELAY_NAMES[id] ?? id;
}

function relationship(id: string, targetId: string): RelationshipKind | "self" | "none" {
    if (id === targetId) return "self";
    const row = RELAY_BALANCE_MATRIX[id];
    if (row?.ally === targetId) return "ally";
    if (row?.opposed === targetId) return "opposed";
    if (row?.enemy === targetId) return "enemy";
    return "none";
}

function rankScore(state: SyndicateState | undefined): number {
    // Rank is the meaningful cross-syndicate signal; standing breaks ties without
    // pretending that standing from different ladders is directly comparable.
    return (state?.rank ?? 0) * 1_000_000 + (state?.standing ?? 0);
}

function lowestTarget(group: GuideGroup, states: Map<string, SyndicateState>): string {
    return [...group.ids].sort((a, b) => rankScore(states.get(a)) - rankScore(states.get(b)))[0];
}

function groupScore(group: GuideGroup, states: Map<string, SyndicateState>): number {
    return group.ids.reduce((sum, id) => sum + rankScore(states.get(id)), 0) / group.ids.length;
}

function recommendation(group: GuideGroup, states: Map<string, SyndicateState>, advanced: boolean): { id: string; note: string } {
    const lowest = lowestTarget(group, states);
    if (!advanced) {
        return { id: lowest, note: `Your lowest target is ${displayName(lowest)}. Pledging it gives +100% to that faction and does not penalize the other two.` };
    }

    const advancedGroup = group as (typeof ADVANCED_GROUPS)[number];
    const source = advancedGroup.pledgeIds.find((id) => id === lowest)
        ?? advancedGroup.pledgeIds.find((id) => relationship(id, lowest) === "ally")
        ?? advancedGroup.pledgeIds[0];
    return {
        id: source,
        note: `Next scheduled pledge: ${displayName(source)}. Keep the ${advancedGroup.ratio} rotation; its combined net remains positive for all four targets.`,
    };
}

function GroupCard({ group, states, recommended, advanced }: { group: GuideGroup; states: Map<string, SyndicateState>; recommended: boolean; advanced: boolean }) {
    const rec = recommendation(group, states, advanced);
    return (
        <div className={`rounded-2xl border p-3 ${recommended ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-[color:var(--wf-text-strong)]">{group.label}</h3>
                {recommended ? <span className="rounded-full border border-[color:var(--wf-accent-border)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-accent-text)]">Best match</span> : null}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
                {group.ids.map((id) => (
                    <span key={id} className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[11px] text-[color:var(--wf-text)]">
                        {displayName(id)} · R{states.get(id)?.rank ?? 0}
                    </span>
                ))}
            </div>
            {"ratio" in group ? <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Alternate {group.ratio}; never pledge a faction that is an enemy of one of the four.</p> : <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">Any one of these pledges gives +100% to itself and +50% to its ally; the other two are unaffected.</p>}
            <p className="mt-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2 text-xs text-[color:var(--wf-text)]">
                <strong className="text-[color:var(--wf-text-strong)]">Pledge next: {displayName(rec.id)}.</strong> {rec.note}
            </p>
        </div>
    );
}

export default function SyndicateBalanceGuide({ syndicates }: Props) {
    const [mode, setMode] = useState<"easy" | "advanced">("easy");
    const states = useMemo(() => new Map(syndicates.map((state) => [state.id, state])), [syndicates]);
    const groups = mode === "easy" ? EASY_GROUPS : ADVANCED_GROUPS;
    const bestGroupId = useMemo(() => groups.reduce((best, group) => groupScore(group, states) > groupScore(best, states) ? group : best, groups[0]).id, [groups, states]);

    return (
        <WorkspaceSection
            title="Relay syndicate balance guide"
            subtitle="Plan standing without accidentally fighting your own factions."
            actions={<InfoHint label="Why only one Relay pledge?">Warframe allows one active pledge among Steel Meridian, Arbiters of Hexis, Cephalon Suda, The Perrin Sequence, Red Veil, and New Loka. Switching pledge changes where future mission Affinity converts; it does not remove your existing standing.</InfoHint>}
            className="overflow-hidden"
        >
            <div className="rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2.5 text-sm text-[color:var(--wf-text)]">
                <strong className="text-[color:var(--wf-text-strong)]">1 active Relay pledge at a time.</strong> Pledging another faction switches your active pledge; the six Relay syndicates cannot be active simultaneously.
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
                <WorkspacePillButton label="Easy 3 (Recommended — zero balancing)" active={mode === "easy"} onClick={() => setMode("easy")} />
                <WorkspacePillButton label="4 Syndicates (Advanced)" active={mode === "advanced"} onClick={() => setMode("advanced")} />
                {mode === "advanced" ? <InfoHint label="Why four syndicates is advanced">Four targets require alternating between two pledges at a 2:1 ratio so the shared ally never drops below zero. Three syndicates is much easier if you trade for the other three.</InfoHint> : null}
            </div>
            <p className="mt-2 text-xs text-[color:var(--wf-text-muted)]">
                {mode === "easy" ? "Choose either trio. Every pledge in a trio advances two factions and leaves the third faction untouched, so no balancing is required." : "Opt-in balancing: follow the displayed 2:1 rotation. The totals below are per 30,000 daily standing."}
            </p>
            {mode === "advanced" ? (
                <div className="mt-3 grid gap-2 text-xs text-[color:var(--wf-text-muted)] sm:grid-cols-2">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2"><strong className="text-[color:var(--wf-text-strong)]">Left + Red Veil:</strong> 20k SM + 10k CS → +20k SM, +10k CS, +5k AoH, +5k RV.</div>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2"><strong className="text-[color:var(--wf-text-strong)]">Right + Steel Meridian:</strong> 20k RV + 10k NL → +20k RV, +10k NL, +5k PS, +5k SM.</div>
                </div>
            ) : null}
            <div className="mt-3 grid gap-3 md:grid-cols-2">
                {groups.map((group) => <GroupCard key={group.id} group={group} states={states} recommended={group.id === bestGroupId} advanced={mode === "advanced"} />)}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-[color:var(--wf-text-dim)]">Recommendation uses your saved Relay ranks (then standing as a tie-breaker) and highlights the target group with the strongest current progress. Pledge advice is a planning aid; daily standing caps and negative-rank recovery still apply.</p>
        </WorkspaceSection>
    );
}
