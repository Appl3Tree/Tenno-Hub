import ExportImport from "../components/ExportImport";
import AlecaFrameImport from "../components/AlecaFrameImport";
import AlecaFrameDataSupplement from "../components/AlecaFrameDataSupplement";
import { WorkspaceHero, WorkspaceStat } from "../components/workspace/WorkspaceChrome";

export default function Imports() {
    return (
        <div className="flex flex-col gap-4">
            <WorkspaceHero
                eyebrow="System Workspace"
                title="Imports & Backups"
                description="Move profile data in and out, review what will change, and choose whether to download a backup before importing."
                stats={
                    <WorkspaceStat
                        label="Safety"
                        value="Review first"
                        hint="Imports should feel transparent, reversible, and easy to validate."
                    />
                }
            />
            <AlecaFrameDataSupplement />
            <AlecaFrameImport />
            <ExportImport />
        </div>
    );
}
