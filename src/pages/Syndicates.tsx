// ===== FILE: src/pages/Syndicates.tsx =====
import { useMemo } from "react";
import SyndicatesGrid from "../components/SyndicatesGrid";
import SyndicateBalanceGuide from "../components/syndicates/SyndicateBalanceGuide";
import { useTrackerStore } from "../store/store";
import { isPrimaryFactionId } from "../store/syndicateSlice";
import { WorkspaceHero, WorkspaceStat } from "../components/workspace/WorkspaceChrome";

export default function Syndicates() {
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? []);
    const pledgedCount = syndicates.filter((syndicate) => syndicate.pledged && isPrimaryFactionId(syndicate.id)).length;
    const maxRankCount = useMemo(
        () => syndicates.filter((syndicate) => (syndicate.rank ?? 0) >= 5).length,
        [syndicates]
    );

    return (
        <div className="flex min-h-0 min-w-0 flex-col gap-3 pb-8">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Syndicates"
                description="Track standings, pledges, and offering access across every syndicate."
                stats={
                    <>
                        <WorkspaceStat
                            label="Tracked syndicates"
                            value={syndicates.length.toLocaleString()}
                            hint="All persisted syndicate ladders and factions."
                        />
                        <WorkspaceStat
                            label="Pledged"
                            value={pledgedCount.toLocaleString()}
                            hint="Primary relay factions currently pledged."
                        />
                        <WorkspaceStat
                            label="Maxed"
                            value={maxRankCount.toLocaleString()}
                            hint="Syndicates at rank 5 or above."
                        />
                        <WorkspaceStat
                            label="Standing"
                            value="Manual + Import"
                            hint="Relay faction ranks support down to -2."
                        />

                    </>
                }
            />

            <SyndicateBalanceGuide syndicates={syndicates} />
            <SyndicatesGrid />
        </div>
    );
}
