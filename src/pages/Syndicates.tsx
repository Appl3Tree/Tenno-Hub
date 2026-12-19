// ===== FILE: src/pages/Syndicates.tsx =====
import { useMemo } from "react";
import SyndicatesGrid from "../components/SyndicatesGrid";
import { useTrackerStore } from "../store/store";
import { WorkspaceHero, WorkspaceStat } from "../components/workspace/WorkspaceChrome";

export default function Syndicates() {
    const syndicates = useTrackerStore((s) => s.state.syndicates ?? []);
    const pledgedCount = syndicates.filter((syndicate) => syndicate.pledged).length;
    const maxRankCount = useMemo(
        () => syndicates.filter((syndicate) => (syndicate.rank ?? 0) >= 5).length,
        [syndicates]
    );

    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Syndicates"
                description="Track standings, negative relay relationships, and offering access. Manual edits are supported, and profile import can hydrate most current values."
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
                            label="High rank"
                            value={maxRankCount.toLocaleString()}
                            hint="Entries currently at rank 5 or above."
                        />
                        <WorkspaceStat
                            label="Input mode"
                            value="Manual + Import"
                            hint="Relay faction ranks support negatives down to -2."
                        />
                    </>
                }
            />

            <SyndicatesGrid />
        </div>
    );
}
