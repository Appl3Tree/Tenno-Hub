import { useMemo } from "react";
import SyndicatesGrid from "../components/SyndicatesGrid";
import SyndicateBalanceGuide from "../components/syndicates/SyndicateBalanceGuide";
import { SessionTimePlannerPanel } from "../components/SessionTimePlannerPanel";
import { CANONICAL_SYNDICATES } from "../components/syndicates/syndicateData";
import { computeDailyStandingCap, findCanonNameById, hasRanksForSyndicate } from "../components/syndicates/syndicateGridHelpers";
import { WorkspaceHero, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { PR } from "../domain/ids/prereqIds";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import type { SyndicateState } from "../domain/types";
import { canShowTauSyndicate } from "../domain/syndicates/visibility";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useTrackerStore } from "../store/store";
import { isPrimaryFactionId } from "../store/syndicateSlice";

const EMPTY_SYNDICATES: SyndicateState[] = [];
const EMPTY_BOOL_MAP: Record<string, boolean> = {};
const EMPTY_NUM_MAP: Record<string, number> = {};

export default function Syndicates() {
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? EMPTY_SYNDICATES);
    const masteryRank = useTrackerStore((s) => s.state.player?.masteryRank ?? null);
    const baseCompleted = useTrackerStore((s) => s.state.prereqs?.completed ?? EMPTY_BOOL_MAP);
    const nodeCompleted = useTrackerStore((s) => s.state.missions?.nodeCompleted ?? EMPTY_BOOL_MAP);
    const steelPathCompleted = useTrackerStore((s) => s.state.missions?.steelPathNodeCompleted ?? EMPTY_BOOL_MAP);
    const inventoryCounts = useTrackerStore((s) => s.state.inventory?.counts ?? EMPTY_NUM_MAP);
    const railjackIntrinsics = useTrackerStore((s) => s.state.intrinsics?.railjack ?? EMPTY_NUM_MAP);
    const duviriIntrinsics = useTrackerStore((s) => s.state.intrinsics?.duviri ?? EMPTY_NUM_MAP);
    const masteredItems = useTrackerStore((s) => s.state.mastery?.mastered ?? EMPTY_BOOL_MAP);
    const accountObservations = useTrackerStore((s) => s.state.accountObservations);
    const affiliations = accountObservations?.affiliations;
    const { spoilerProtection } = useFarmingPlannerPreferences();

    const mergedPrereqs = useMemo(
        () =>
            deriveCompletedMap(
                baseCompleted,
                syndicates,
                masteryRank,
                nodeCompleted,
                railjackIntrinsics,
                inventoryCounts,
                accountObservations,
                steelPathCompleted,
                duviriIntrinsics,
                masteredItems,
            ),
        [
            accountObservations,
            baseCompleted,
            duviriIntrinsics,
            inventoryCounts,
            masteredItems,
            masteryRank,
            nodeCompleted,
            railjackIntrinsics,
            steelPathCompleted,
            syndicates,
        ],
    );

    const visibleCanonical = useMemo(() => {
        return CANONICAL_SYNDICATES.filter((canon) => {
            if (canon.tab !== "tau" || !spoilerProtection) return true;
            if (canShowTauSyndicate(canon.id, Boolean(mergedPrereqs[PR.TAU_QUEST]), affiliations)) {
                return true;
            }
            return Boolean(
                affiliations?.some(
                    (row) => row.syndicateId === canon.id && (row.rank !== undefined || row.rawStanding !== undefined),
                ),
            );
        });
    }, [affiliations, mergedPrereqs, spoilerProtection]);

    const visibleIds = useMemo(() => new Set(visibleCanonical.map((c) => c.id)), [visibleCanonical]);
    const canonById = useMemo(() => new Map(visibleCanonical.map((c) => [c.id, c])), [visibleCanonical]);

    const activePledge = useMemo(
        () => syndicates.find((syndicate) => syndicate.pledged && isPrimaryFactionId(syndicate.id)),
        [syndicates],
    );

    const maxRankCount = useMemo(
        () =>
            syndicates.filter((syndicate) => {
                if (!visibleIds.has(syndicate.id)) return false;
                const canon = canonById.get(syndicate.id);
                if (!canon || !hasRanksForSyndicate(canon)) return false;
                return (syndicate.rank ?? 0) >= (canon.maxRank ?? 5);
            }).length,
        [canonById, syndicates, visibleIds],
    );

    const trackedVisibleCount = useMemo(
        () => syndicates.filter((syndicate) => visibleIds.has(syndicate.id)).length,
        [syndicates, visibleIds],
    );

    const dailyCap = useMemo(() => computeDailyStandingCap(masteryRank), [masteryRank]);
    const effectiveMr = masteryRank !== null ? Math.max(0, Math.floor(masteryRank)) : 0;

    return (
        <div className="flex min-h-0 min-w-0 flex-col gap-3 pb-8">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Syndicates"
                description="Track standings, daily MR caps, pledges, rank-up sacrifices, and vendor offerings across every syndicate."
                stats={
                    <>
                        <WorkspaceStat
                            label="Daily standing cap"
                            value={dailyCap.cap.toLocaleString()}
                            hint={
                                dailyCap.isEstimated
                                    ? "16,000 base + 500 × MR (set Mastery Rank to personalize)."
                                    : `MR ${effectiveMr}: 16,000 + 500 × ${effectiveMr}.`
                            }
                        />
                        <WorkspaceStat
                            label="Active pledge"
                            value={activePledge ? findCanonNameById(activePledge.id) : "None"}
                            hint="1 primary Relay faction can be pledged at a time."
                        />
                        <WorkspaceStat
                            label="Maxed"
                            value={maxRankCount.toLocaleString()}
                            hint="Visible syndicates at their maximum rank."
                        />
                        <WorkspaceStat
                            label="Tracked syndicates"
                            value={`${trackedVisibleCount.toLocaleString()} / ${visibleCanonical.length.toLocaleString()}`}
                            hint="Saved ladders across visible Relay, hub, and vendor syndicates."
                        />
                    </>
                }
            />

            <SessionTimePlannerPanel variant="syndicates" />
            <SyndicateBalanceGuide syndicates={syndicates} />
            <SyndicatesGrid />
        </div>
    );
}
