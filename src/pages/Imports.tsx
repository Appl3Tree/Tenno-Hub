import { useEffect, useRef, useState } from "react";
import ExportImport from "../components/ExportImport";
import { useTrackerStore } from "../store/store";
import { computeProfileImportDiff, formatSyncAge, type ProfileImportDiff } from "../utils/profileImportDiff";
import AlecaFrameImport from "../components/AlecaFrameImport";
import { WorkspaceHero, WorkspaceStat } from "../components/workspace/WorkspaceChrome";

export default function Imports() {
    const accountState = useTrackerStore((state) => state.state);
    const importedAt = accountState.accountObservations?.importedAt;
    const previousStateRef = useRef(accountState);
    const [importDiff, setImportDiff] = useState<ProfileImportDiff | null>(null);

    useEffect(() => {
        const previous = previousStateRef.current;
        if (previous !== accountState && previous.meta.updatedAtIso !== accountState.meta.updatedAtIso) {
            setImportDiff(computeProfileImportDiff(previous, accountState));
        }
        previousStateRef.current = accountState;
    }, [accountState]);

    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="System Workspace"
                title="Imports & Backups"
                description="Move profile data in and out, review what will change, and choose whether to download a backup before importing."
                stats={
                    <>
                        <WorkspaceStat label="Storage" value="Local-first" hint="Your progress stays in this browser unless you export it." />
                        <WorkspaceStat label="Backups" value="Reversible backups" hint="Download a backup before replacing or merging data." />
                    </>
                }
            />
            {importedAt ? <div className="-mt-2 text-xs text-[color:var(--wf-text-dim)]"><span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 tabular-nums">{formatSyncAge(importedAt)}</span></div> : null}
            {importDiff ? (
                <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm text-[color:var(--wf-accent-text)] tabular-nums"
                >
                    <span>
                        +{importDiff.newlyMasteredCount} mastered · +{importDiff.newModsCount} mods · +{importDiff.newOwnedItemsCount} items
                        {importDiff.newArcanesCount ? ` · +${importDiff.newArcanesCount} arcanes` : ""}
                    </span>
                    <button type="button" className="text-xs underline underline-offset-2" onClick={() => setImportDiff(null)}>
                        Dismiss
                    </button>
                </div>
            ) : null}
            <AlecaFrameImport />
            <ExportImport />
        </div>
    );
}
