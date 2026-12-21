/* eslint-disable react-refresh/only-export-components -- The relationship table is a testable game-data contract. */
import { useMemo, useState } from "react";
import { spendableStandingRange } from "../../domain/account/standingReconciliation";
import { SY } from "../../domain/ids/syndicateIds";
import { getStandingCapPerDay } from "../../domain/logic/syndicateEngine";
import type { SyndicateState } from "../../domain/types";
import { useTrackerStore } from "../../store/store";
import { isPrimaryFactionId } from "../../store/syndicateSlice";
import { InfoHint } from "../../ui/components/InfoHint";
import { WorkspacePillButton, WorkspaceSection } from "../workspace/WorkspaceChrome";

type RelationshipKind = "ally" | "opposed" | "enemy";

type RelayRelationship = {
    ally?: string;
    opposed?: string;
    enemy?: string;
};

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

type EasyGroup = {
    kind: "easy";
    id: "left-easy" | "right-easy";
    label: string;
    ids: readonly [string, string, string];
    allyPair: readonly [string, string];
    soloId: string;
    passiveFourthId: string;
    ruleCopy: string;
};

type AdvancedGroup = {
    kind: "advanced";
    id: "left-advanced" | "right-advanced";
    label: string;
    ids: readonly [string, string, string, string];
    ratio: string;
    pledgeIds: readonly [string, string];
    primaryTwoDayId: string;
    secondaryOneDayId: string;
    allyOfPrimaryId: string;
    allyOfSecondaryId: string;
};

const EASY_GROUPS: readonly EasyGroup[] = [
    {
        kind: "easy",
        id: "left-easy",
        label: "Left Trio",
        ids: [SY.STEEL_MERIDIAN, SY.ARBITERS_OF_HEXIS, SY.CEPHALON_SUDA],
        allyPair: [SY.ARBITERS_OF_HEXIS, SY.CEPHALON_SUDA],
        soloId: SY.STEEL_MERIDIAN,
        passiveFourthId: SY.RED_VEIL,
        ruleCopy:
            "Pledging Arbiters of Hexis or Cephalon Suda gives +100% to itself and +50% to the other with 0% penalty to Steel Meridian (penalizes Red Veil). Pledging Steel Meridian gives +100% to Steel Meridian and +50% to Red Veil (outside this trio) with 0% penalty to Arbiters or Suda.",
    },
    {
        kind: "easy",
        id: "right-easy",
        label: "Right Trio",
        ids: [SY.RED_VEIL, SY.THE_PERRIN_SEQUENCE, SY.NEW_LOKA],
        allyPair: [SY.THE_PERRIN_SEQUENCE, SY.NEW_LOKA],
        soloId: SY.RED_VEIL,
        passiveFourthId: SY.STEEL_MERIDIAN,
        ruleCopy:
            "Pledging The Perrin Sequence or New Loka gives +100% to itself and +50% to the other with 0% penalty to Red Veil (penalizes Steel Meridian). Pledging Red Veil gives +100% to Red Veil and +50% to Steel Meridian (outside this trio) with 0% penalty to Perrin or New Loka.",
    },
] as const;

const ADVANCED_GROUPS: readonly AdvancedGroup[] = [
    {
        kind: "advanced",
        id: "left-advanced",
        label: "Left + Red Veil",
        ids: [SY.STEEL_MERIDIAN, SY.RED_VEIL, SY.CEPHALON_SUDA, SY.ARBITERS_OF_HEXIS],
        ratio: "Steel Meridian 2 : Cephalon Suda 1",
        pledgeIds: [SY.STEEL_MERIDIAN, SY.CEPHALON_SUDA],
        primaryTwoDayId: SY.STEEL_MERIDIAN,
        secondaryOneDayId: SY.CEPHALON_SUDA,
        allyOfPrimaryId: SY.RED_VEIL,
        allyOfSecondaryId: SY.ARBITERS_OF_HEXIS,
    },
    {
        kind: "advanced",
        id: "right-advanced",
        label: "Right + Steel Meridian",
        ids: [SY.RED_VEIL, SY.STEEL_MERIDIAN, SY.NEW_LOKA, SY.THE_PERRIN_SEQUENCE],
        ratio: "Red Veil 2 : New Loka 1",
        pledgeIds: [SY.RED_VEIL, SY.NEW_LOKA],
        primaryTwoDayId: SY.RED_VEIL,
        secondaryOneDayId: SY.NEW_LOKA,
        allyOfPrimaryId: SY.STEEL_MERIDIAN,
        allyOfSecondaryId: SY.THE_PERRIN_SEQUENCE,
    },
] as const;

type GuideGroup = EasyGroup | AdvancedGroup;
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
    return (state?.rank ?? 0) * 1_000_000 + (state?.standing ?? 0);
}

function groupScore(group: GuideGroup, states: Map<string, SyndicateState>): number {
    return group.ids.reduce((sum, id) => sum + rankScore(states.get(id)), 0) / group.ids.length;
}

function standingToReachRank(id: string, currentRank: number, currentStanding: number | undefined, targetRank: number): number {
    if (currentRank >= targetRank) return 0;
    let total = 0;
    const currentRange = spendableStandingRange(id, currentRank);
    const effectiveCurrent =
        typeof currentStanding === "number"
            ? currentStanding
            : currentRank < 0
              ? (currentRange?.min ?? 0)
              : 0;
    if (currentRange) {
        total += Math.max(0, currentRange.max - effectiveCurrent);
    }
    for (let r = currentRank + 1; r < targetRank; r++) {
        const range = spendableStandingRange(id, r);
        if (!range) continue;
        const start = r === 0 ? 0 : range.min;
        total += Math.max(0, range.max - start);
    }
    return Math.max(0, total);
}

function standingToEscapeNegative(id: string, currentRank: number, currentStanding: number | undefined): number {
    if (currentRank >= 0) return 0;
    return standingToReachRank(id, currentRank, currentStanding, 0);
}

function formatPledgeLead(targetId: string, activePledgedId: string | null): string {
    if (activePledgedId === targetId) {
        return `Pledge next: Keep ${displayName(targetId)} (currently pledged).`;
    }
    if (activePledgedId) {
        return `Pledge next: Switch from ${displayName(activePledgedId)} to ${displayName(targetId)}.`;
    }
    return `Pledge next: ${displayName(targetId)}.`;
}

function buildRecommendation(
    group: GuideGroup,
    states: Map<string, SyndicateState>,
    dailyCap: number,
    activePledgedId: string | null,
): { id: string; headline: string; note: string; celebratory?: boolean } {
    const halfCap = Math.floor(dailyCap * 0.5);

    if (group.kind === "easy") {
        const unmaxed = group.ids.filter((id) => (states.get(id)?.rank ?? 0) < 5);

        if (unmaxed.length === 0) {
            const fourthState = states.get(group.passiveFourthId);
            const fourthRank = fourthState?.rank ?? 0;
            const fourthStanding = fourthState?.standingKnown !== false ? fourthState?.standing : undefined;
            const targetId = group.soloId;

            if (fourthRank >= 5) {
                return {
                    id: targetId,
                    celebratory: true,
                    headline: formatPledgeLead(targetId, activePledgedId),
                    note: `All 3 ${group.label} factions AND ${displayName(group.passiveFourthId)} are maxed at Rank 5! Keep ${displayName(targetId)} pledged to earn +${dailyCap.toLocaleString()}/day ${displayName(targetId)} plus +${halfCap.toLocaleString()}/day passive ${displayName(group.passiveFourthId)} standing for Relic Packs and Vosfor with 0% penalty to ${displayName(group.allyPair[0])} or ${displayName(group.allyPair[1])}.`,
                };
            }

            const neededToMax = standingToReachRank(group.passiveFourthId, fourthRank, fourthStanding, 5);
            const passiveDays = halfCap > 0 && neededToMax > 0 ? Math.ceil(neededToMax / halfCap) : 0;
            const negEscape = standingToEscapeNegative(group.passiveFourthId, fourthRank, fourthStanding);
            const negClause =
                fourthRank < 0
                    ? ` (including ${negEscape.toLocaleString()} standing to climb out of Rank ${fourthRank} [-44,000 band / -71,000 cumulative floor] to Neutral)`
                    : "";

            return {
                id: targetId,
                celebratory: true,
                headline: formatPledgeLead(targetId, activePledgedId),
                note: `All 3 ${group.label} targets are maxed at Rank 5! Pledge ${displayName(targetId)} exclusively to passively raise 4th faction ${displayName(group.passiveFourthId)} (currently R${fourthRank}) at +50% (+${halfCap.toLocaleString()}/day) up to Rank 5 (~${neededToMax.toLocaleString()} standing${negClause}, ~${passiveDays} days at cap) with 0% loss to ${displayName(group.allyPair[0])} or ${displayName(group.allyPair[1])}. Never pledge ${displayName(group.passiveFourthId)} directly if you want ${displayName(group.allyPair[0])} and ${displayName(group.allyPair[1])} untouched.`,
            };
        }

        const lowest = [...unmaxed].sort((a, b) => rankScore(states.get(a)) - rankScore(states.get(b)))[0];
        const lowestState = states.get(lowest);
        const lowestRank = lowestState?.rank ?? 0;
        const lowestStanding = lowestState?.standingKnown !== false ? lowestState?.standing : undefined;
        const escapeStanding = standingToEscapeNegative(lowest, lowestRank, lowestStanding);
        const escapeDays = dailyCap > 0 && escapeStanding > 0 ? Math.ceil(escapeStanding / dailyCap) : 0;
        const recoveryPrefix =
            lowestRank < 0
                ? `${displayName(lowest)} is in negative standing (R${lowestRank}) and needs ${escapeStanding.toLocaleString()} standing (~${escapeDays}d at cap) plus rank recovery sacrifices to reach Neutral. `
                : "";

        if (lowest === group.soloId) {
            return {
                id: lowest,
                headline: formatPledgeLead(lowest, activePledgedId),
                note: `${recoveryPrefix}Your lowest unmaxed trio target is ${displayName(lowest)} (R${lowestRank}). Pledging it gives +100% (+${dailyCap.toLocaleString()}/day) to ${displayName(lowest)} and +50% (+${halfCap.toLocaleString()}/day) to ${displayName(group.passiveFourthId)} outside the trio, with 0% penalty to ${displayName(group.allyPair[0])} or ${displayName(group.allyPair[1])}.`,
            };
        }

        const partnerAlly = group.allyPair[0] === lowest ? group.allyPair[1] : group.allyPair[0];
        return {
            id: lowest,
            headline: formatPledgeLead(lowest, activePledgedId),
            note: `${recoveryPrefix}Your lowest unmaxed trio target is ${displayName(lowest)} (R${lowestRank}). Pledging it gives +100% (+${dailyCap.toLocaleString()}/day) to ${displayName(lowest)} and +50% (+${halfCap.toLocaleString()}/day) to ${displayName(partnerAlly)} with 0% penalty to ${displayName(group.soloId)} (penalizes ${displayName(group.passiveFourthId)}).`,
        };
    }

    const unmaxed = group.ids.filter((id) => (states.get(id)?.rank ?? 0) < 5);
    if (unmaxed.length === 0) {
        return {
            id: group.primaryTwoDayId,
            celebratory: true,
            headline: formatPledgeLead(group.primaryTwoDayId, activePledgedId),
            note: `All 4 targets in ${group.label} are maxed at Rank 5! Maintain the ${group.ratio} rotation when spending standing across all four, or stay on ${displayName(group.primaryTwoDayId)} when farming Relic Packs without hurting ${displayName(group.secondaryOneDayId)} or ${displayName(group.allyOfSecondaryId)}.`,
        };
    }

    const lowest = [...unmaxed].sort((a, b) => rankScore(states.get(a)) - rankScore(states.get(b)))[0];
    const source =
        group.pledgeIds.find((id) => id === lowest) ??
        group.pledgeIds.find((id) => relationship(id, lowest) === "ally") ??
        group.pledgeIds[0];

    return {
        id: source,
        headline: formatPledgeLead(source, activePledgedId),
        note: `Lowest unmaxed target: ${displayName(lowest)} (R${states.get(lowest)?.rank ?? 0}). Follow the ${group.ratio} rotation (2 days ${displayName(group.primaryTwoDayId)}, 1 day ${displayName(group.secondaryOneDayId)}) so ${displayName(group.allyOfPrimaryId)} nets +${halfCap.toLocaleString()} per 3-day cycle instead of dropping negative.`,
    };
}

function GroupCard({
    group,
    states,
    recommended,
    dailyCap,
    activePledgedId,
}: {
    group: GuideGroup;
    states: Map<string, SyndicateState>;
    recommended: boolean;
    dailyCap: number;
    activePledgedId: string | null;
}) {
    const rec = buildRecommendation(group, states, dailyCap, activePledgedId);
    const passiveState = group.kind === "easy" ? states.get(group.passiveFourthId) : undefined;
    const allThreeMaxed = group.kind === "easy" && group.ids.every((id) => (states.get(id)?.rank ?? 0) >= 5);

    return (
        <div
            className={`rounded-2xl border p-3.5 ${
                recommended
                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]"
            }`}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-[color:var(--wf-text-strong)]">{group.label}</h3>
                <div className="flex flex-wrap items-center gap-1.5">
                    {allThreeMaxed ? (
                        <span className="rounded-full border border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-success)]">
                            3/3 Trio Maxed
                        </span>
                    ) : null}
                    {recommended ? (
                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--wf-accent-text)]">
                            Best match
                        </span>
                    ) : null}
                </div>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
                {group.ids.map((id) => {
                    const st = states.get(id);
                    const rank = st?.rank ?? 0;
                    const isPledged = activePledgedId === id;
                    return (
                        <span
                            key={id}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                                isPledged
                                    ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : rank < 0
                                      ? "border-[color:var(--wf-danger)]/40 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                                      : rank >= 5
                                        ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)]"
                            }`}
                        >
                            <span>
                                {displayName(id)} · R{rank}
                            </span>
                            {isPledged ? <span className="font-semibold">(Pledged)</span> : null}
                        </span>
                    );
                })}
                {group.kind === "easy" ? (
                    <span className="inline-flex items-center rounded-full border border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-[11px] text-[color:var(--wf-text-muted)]">
                        Passive 4th: {displayName(group.passiveFourthId)} · R{passiveState?.rank ?? 0}
                    </span>
                ) : null}
            </div>

            <p className="mt-2.5 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                {group.kind === "easy"
                    ? group.ruleCopy
                    : `Alternate ${group.ratio}; never pledge ${displayName(group.allyOfPrimaryId)} or ${displayName(group.allyOfSecondaryId)} directly, as their enemy penalties would undo the other pair.`}
            </p>

            <div
                className={`mt-2.5 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    rec.celebratory
                        ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-text)]"
                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)]"
                }`}
            >
                <strong className="text-[color:var(--wf-text-strong)]">{rec.headline}</strong> {rec.note}
            </div>
        </div>
    );
}

export default function SyndicateBalanceGuide({ syndicates }: Props) {
    const [mode, setMode] = useState<"easy" | "advanced">("easy");
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const effectiveMr = masteryRank !== null ? Math.max(0, Math.floor(masteryRank)) : 0;
    const dailyCap = getStandingCapPerDay(effectiveMr);
    const twoDayStanding = dailyCap * 2;
    const halfDayStanding = Math.floor(dailyCap * 0.5);

    const states = useMemo(() => new Map(syndicates.map((state) => [state.id, state])), [syndicates]);
    const activePledgedId = useMemo(
        () => syndicates.find((s) => s.pledged && isPrimaryFactionId(s.id))?.id ?? null,
        [syndicates],
    );

    const groups: readonly GuideGroup[] = mode === "easy" ? EASY_GROUPS : ADVANCED_GROUPS;
    const bestGroupId = useMemo(
        () => groups.reduce((best, group) => (groupScore(group, states) > groupScore(best, states) ? group : best), groups[0]).id,
        [groups, states],
    );

    const negativeRelaySyndicates = useMemo(
        () =>
            Object.keys(RELAY_BALANCE_MATRIX)
                .map((id) => states.get(id))
                .filter((st): st is SyndicateState => Boolean(st && st.rank < 0))
                .map((st) => {
                    const standing = st.standingKnown !== false ? st.standing : undefined;
                    const toNeutral = standingToEscapeNegative(st.id, st.rank, standing);
                    return {
                        id: st.id,
                        rank: st.rank,
                        toNeutral,
                        directDays: dailyCap > 0 ? Math.ceil(toNeutral / dailyCap) : 0,
                        allyDays: halfDayStanding > 0 ? Math.ceil(toNeutral / halfDayStanding) : 0,
                    };
                }),
        [dailyCap, halfDayStanding, states],
    );

    return (
        <WorkspaceSection
            title="Relay syndicate balance guide"
            subtitle="Plan 3-faction or 4-faction Relay standing around your actual Mastery Rank daily cap."
            actions={
                <InfoHint label="Why only one Relay pledge?">
                    Warframe allows one active pledge among Steel Meridian, Arbiters of Hexis, Cephalon Suda, The Perrin
                    Sequence, Red Veil, and New Loka. Switching pledge changes where future mission Affinity converts;
                    it never erases your existing standing.
                </InfoHint>
            }
            className="overflow-hidden"
        >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2.5 text-xs sm:text-sm text-[color:var(--wf-text)]">
                <div>
                    <strong className="text-[color:var(--wf-text-strong)]">1 active Relay pledge at a time.</strong>{" "}
                    {activePledgedId
                        ? `Currently pledged to ${displayName(activePledgedId)}.`
                        : "No primary Relay pledge is currently active."}
                </div>
                <span className="rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-strong)]">
                    {masteryRank !== null
                        ? `MR ${effectiveMr} Daily Cap: ${dailyCap.toLocaleString()} (16,000 + 500 × ${effectiveMr})`
                        : `Base Daily Cap: ${dailyCap.toLocaleString()} (set Mastery Rank for exact cap)`}
                </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
                <WorkspacePillButton
                    label="Easy 3 (+ Passive 4th)"
                    active={mode === "easy"}
                    onClick={() => setMode("easy")}
                    className="min-h-10 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                />
                <WorkspacePillButton
                    label="4 Syndicates (2:1 Rotation)"
                    active={mode === "advanced"}
                    onClick={() => setMode("advanced")}
                    className="min-h-10 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                />
                {mode === "advanced" ? (
                    <InfoHint label="Why four syndicates is advanced">
                        Maintaining four factions simultaneously while spending standing requires a 2:1 pledge rotation
                        so the opposed cross-trio ally nets positive over every 3-day cycle. Alternatively, max an Easy
                        Trio first and passively raise the 4th via Steel Meridian or Red Veil.
                    </InfoHint>
                ) : null}
            </div>

            <p className="mt-2 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                {mode === "easy"
                    ? "Each Easy Trio pairs two mutual allies (+100% / +50% to each other) with one independent faction whose +50% ally sits in the other trio. None of the three penalize one another—and once the ally pair reaches Rank 5, pledging Steel Meridian (Left) or Red Veil (Right) passively carries the 4th faction to Rank 5 with zero loss."
                    : `Opt-in 2:1 rotation calculated from your ${dailyCap.toLocaleString()}/day standing cap (${(dailyCap * 3).toLocaleString()} standing across a 3-day cycle).`}
            </p>

            {mode === "advanced" ? (
                <div className="mt-3 grid gap-2 text-xs text-[color:var(--wf-text-muted)] sm:grid-cols-2">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 leading-relaxed">
                        <strong className="text-[color:var(--wf-text-strong)]">Left + Red Veil (3-day cycle):</strong>{" "}
                        {twoDayStanding.toLocaleString()} SM (2d) + {dailyCap.toLocaleString()} CS (1d) →{" "}
                        <span className="font-medium text-[color:var(--wf-text)]">
                            +{twoDayStanding.toLocaleString()} SM, +{dailyCap.toLocaleString()} CS, +
                            {halfDayStanding.toLocaleString()} AoH, +{halfDayStanding.toLocaleString()} RV
                        </span>
                        .
                    </div>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 leading-relaxed">
                        <strong className="text-[color:var(--wf-text-strong)]">Right + Steel Meridian (3-day cycle):</strong>{" "}
                        {twoDayStanding.toLocaleString()} RV (2d) + {dailyCap.toLocaleString()} NL (1d) →{" "}
                        <span className="font-medium text-[color:var(--wf-text)]">
                            +{twoDayStanding.toLocaleString()} RV, +{dailyCap.toLocaleString()} NL, +
                            {halfDayStanding.toLocaleString()} PS, +{halfDayStanding.toLocaleString()} SM
                        </span>
                        .
                    </div>
                </div>
            ) : null}

            <div className="mt-3 grid gap-3 md:grid-cols-2">
                {groups.map((group) => (
                    <GroupCard
                        key={group.id}
                        group={group}
                        states={states}
                        recommended={group.id === bestGroupId}
                        dailyCap={dailyCap}
                        activePledgedId={activePledgedId}
                    />
                ))}
            </div>

            <div className="mt-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                <div className="font-semibold text-[color:var(--wf-text-strong)]">
                    Negative-Rank Recovery (Rank -2 / -1 → Rank 0 Neutral)
                </div>
                <p className="mt-1">
                    Climbing out of hostile Relay tiers requires clearing each negative band to{" "}
                    <span className="font-mono text-[color:var(--wf-text)]">0</span> and paying a{" "}
                    <strong className="text-[color:var(--wf-text)]">one-time</strong> tribute:{" "}
                    <strong className="text-[color:var(--wf-text)]">Rank -2 → -1</strong> (44,000 band from the -71,000
                    cumulative floor) costs <span className="text-[color:var(--wf-text)]">1× Orokin Reactor/Catalyst + 100,000 Credits</span>;{" "}
                    <strong className="text-[color:var(--wf-text)]">Rank -1 → 0 Neutral</strong> (22,000 band) costs{" "}
                    <span className="text-[color:var(--wf-text)]">1× Forma + 50,000 Credits</span>. Previously paid rank
                    sacrifices stay unlocked permanently even if you drop back down later.
                </p>
                {negativeRelaySyndicates.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {negativeRelaySyndicates.map((row) => (
                            <span
                                key={row.id}
                                className="rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2.5 py-1 text-[11px] text-[color:var(--wf-warning)]"
                            >
                                {displayName(row.id)} (R{row.rank}): {row.toNeutral.toLocaleString()} to Neutral (~
                                {row.directDays}d direct / ~{row.allyDays}d via +50% ally)
                            </span>
                        ))}
                    </div>
                ) : null}
            </div>
        </WorkspaceSection>
    );
}
