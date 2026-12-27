import { useId, useMemo, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { useCatalogMediaManifestReady } from "../domain/catalog/catalogMedia";
import type { CatalogId } from "../domain/catalog/loadFullCatalog";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useEffectivePlayerProgress } from "../lib/useEffectivePlayerProgress";
import { useTrackerStore } from "../store/store";
import {
    ARCHON_SHARD_TYPES,
    SHARD_NOTE_MAX_LENGTH,
    SHARD_NOTE_WARFRAMES,
    buildAdversaryWorkloadSummary,
    buildHelminthSubsumeSummary,
    buildSavedLoadoutCoverage,
    createDefaultVeteranOverlayState,
    exportVeteranOverlayJson,
    getVeteranSpoilerSafeCopy,
    loadVeteranOverlayState,
    resetVeteranOverlayState,
    saveVeteranOverlayState,
    type AdversaryStage,
    type AdversaryWorkloadSummary,
    type HelminthSubsumeStatus,
    type HelminthSubsumeSummary,
    type SavedLoadoutCoverageSummary,
    type VeteranOverlayLocalState,
    type VeteranSpoilerContext,
} from "../domain/logic/veteranProgressionOverlay";
import { WorkspaceConfirmModal, WorkspacePanel } from "./workspace/WorkspaceChrome";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)]";
const CONTROL = `min-h-11 min-w-0 max-w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] ${FOCUS}`;
const ACTION = `${CONTROL} inline-flex items-center justify-center text-center font-medium hover:bg-[color:var(--wf-hover)]`;
const CARD = "min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]";
const MANUAL = "Local Manual Checklist — Offline Only";

const VIEWS = ["Rank-40 Weapons", "Helminth", "Archon Shards", "Saved Builds"] as const;
const STAGE_LABELS: Record<AdversaryStage, string> = {
    "mastered-40": "Rank 40 confirmed",
    "mastered-30": "Rank 30 reached",
    "owned-unmastered": "Owned · Rank 30 unconfirmed",
    "observed-equipped": "Equipped at snapshot · Rank 30 unconfirmed",
    unowned: "No owned copy tracked",
};
const HELMINTH_LABELS: Record<HelminthSubsumeStatus, string> = {
    subsumed: "Subsumed",
    "ready-to-subsume": "Ready to subsume",
    "master-first": "Master to 30 first",
    "not-owned": "No owned copy tracked",
};

function Badge({ children }: { children: ReactNode }) {
    return (
        <span className="inline-block max-w-full rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-xs font-medium text-[color:var(--wf-accent-text)]">
            {children}
        </span>
    );
}

function useWorkloads(subsumedIds: VeteranOverlayLocalState["subsumedWarframeIds"]) {
    const { mastery, counts, equipped, heavy } = useTrackerStore(useShallow((s) => ({
        mastery: s.state.mastery,
        counts: s.state.inventory.counts,
        equipped: s.state.accountObservations?.equipped,
        heavy: s.state.accountObservations?.heavyEquipped,
    })));
    const adversary = useMemo(
        () => buildAdversaryWorkloadSummary(mastery, counts, heavy ? [...(equipped ?? []), heavy] : equipped),
        [mastery, counts, equipped, heavy],
    );
    const helminth = useMemo(
        () => buildHelminthSubsumeSummary(mastery, counts, subsumedIds),
        [mastery, counts, subsumedIds],
    );
    return { adversary, helminth };
}

function AdversaryTable({ summary, spoiler }: { summary: AdversaryWorkloadSummary; spoiler: VeteranSpoilerContext }) {
    const [stage, setStage] = useState<AdversaryStage | "pending" | "all">("pending");
    const [search, setSearch] = useState("");
    const query = search.trim().toLowerCase();
    const items = (stage === "pending" ? summary.pendingOverLevelItems : summary.allItems)
        .filter((item) => stage === "pending" || stage === "all" || item.stage === stage)
        .map((item) => ({ item, copy: getVeteranSpoilerSafeCopy(item.catalogId, item.name, "Weapon", spoiler) }))
        .filter(({ copy }) => copy.label.toLowerCase().includes(query));
    return (
        <section aria-label="Adversary Rank-40 workload" className="space-y-3">
            <p className="text-sm text-[color:var(--wf-text)]">
                <strong>{summary.mastered40Count}/{summary.totalOverLevel}</strong> confirmed at Rank 40. {summary.mastered30Count} reached Rank 30 but have no Rank 40 confirmation; {summary.rank30MayNeedFormaCount} may still need up to 5 Forma each.
            </p>
            <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                {summary.remainingOverLevelXp.toLocaleString()} possible bonus Mastery XP (Ranks 31–40), counting 1,000 XP per weapon not confirmed at Rank 40. This workload estimate does not subtract partially earned bonus XP.
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <Badge>Imported Observation</Badge>
                <p className="text-xs text-[color:var(--wf-text-muted)]">Forma counts apply only to the equipped copy reported by your imported snapshot.</p>
            </div>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <input type="search" aria-label="Search Rank-40 weapons" placeholder="Search weapons" value={search} onChange={(e) => setSearch(e.currentTarget.value)} className={CONTROL} />
                <select aria-label="Filter Rank-40 weapons by progress" value={stage} onChange={(e) => setStage(e.currentTarget.value as typeof stage)} className={CONTROL}>
                    <option value="pending">Pending · owned, equipped at snapshot, or Rank 30 reached</option>
                    <option value="all">All Rank-40 weapons</option>
                    {Object.entries(STAGE_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                </select>
            </div>
            {items.length ? (
                <div className={CARD}>
                    <table className="w-full table-fixed text-left text-xs [overflow-wrap:anywhere] sm:text-sm">
                        <thead className="text-[color:var(--wf-text-muted)]">
                            <tr>
                                <th scope="col" className="w-[36%] px-2 py-2 sm:px-3">Weapon</th>
                                <th scope="col" className="w-[31%] px-2 py-2 sm:px-3">Progress</th>
                                <th scope="col" className="px-2 py-2 sm:px-3">Forma</th>
                            </tr>
                        </thead>
                        <tbody>
                            {items.map(({ item, copy }) => (
                                <tr key={item.catalogId} className="border-t border-[color:var(--wf-border-subtle)]">
                                    <th scope="row" className="px-2 py-2 font-medium text-[color:var(--wf-text-strong)] sm:px-3">{copy.label}</th>
                                    <td className="px-2 py-2 text-[color:var(--wf-text-muted)] sm:px-3">
                                        {STAGE_LABELS[item.stage]}
                                        {item.observedAtSnapshot && (
                                            <span className="block text-[11px] text-[color:var(--wf-text-muted)]">
                                                {item.inventoryCount === undefined
                                                    ? "Observed equipped at snapshot · inventory not recorded"
                                                    : item.inventoryCount === 0
                                                      ? "Observed equipped at snapshot · inventory recorded as 0"
                                                      : `Observed equipped at snapshot · ${item.inventoryCount} in inventory`}
                                            </span>
                                        )}
                                    </td>
                                    <td className="px-2 py-2 tabular-nums text-[color:var(--wf-text)] sm:px-3">
                                        {item.formaCount === undefined ? "Not observed" : `${item.formaCount} observed`}
                                        {item.stage !== "mastered-40" && (
                                            <span className="block text-[color:var(--wf-text-muted)]">
                                                {item.remainingForma === undefined ? "Up to 5 for cap" : `${item.remainingForma} more for cap`}
                                            </span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : <p className="text-sm text-[color:var(--wf-text-muted)]">No weapons match this view. Select All Rank-40 weapons to browse the catalog.</p>}
        </section>
    );
}

function HelminthChecklist({ summary, spoiler, onToggle }: {
    summary: HelminthSubsumeSummary;
    spoiler: VeteranSpoilerContext;
    onToggle: (id: CatalogId) => void;
}) {
    const [filter, setFilter] = useState<HelminthSubsumeStatus | "all">("all");
    const [search, setSearch] = useState("");
    const query = search.trim().toLowerCase();
    const items = summary.items
        .filter((item) => filter === "all" || item.status === filter)
        .map((item) => ({ item, copy: getVeteranSpoilerSafeCopy(item.catalogId, item.name, "Warframe", spoiler) }))
        .filter(({ copy }) => copy.label.toLowerCase().includes(query));
    const { counts, totalBaseFrames } = summary;
    return (
        <section aria-label="Helminth subsume checklist" className="space-y-3">
            <Badge>{MANUAL}</Badge>
            <p className="text-sm text-[color:var(--wf-text)]">
                {counts.subsumed}/{totalBaseFrames} checked off · {counts["ready-to-subsume"]} ready · {counts["master-first"]} to master first
            </p>
            <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                Check a base Warframe only after you have subsumed it in-game. Readiness uses tracked ownership and mastery, not a live check of your Helminth. Master to 30 first before feeding an unmastered Warframe.
            </p>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <input type="search" aria-label="Search base Warframes" placeholder="Search base Warframes" value={search} onChange={(e) => setSearch(e.currentTarget.value)} className={CONTROL} />
                <select aria-label="Filter Helminth readiness" value={filter} onChange={(e) => setFilter(e.currentTarget.value as typeof filter)} className={CONTROL}>
                    <option value="all">All base Warframes</option>
                    {Object.entries(HELMINTH_LABELS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                </select>
            </div>
            {items.length ? (
                <ul className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {items.map(({ item, copy }) => (
                        <li key={item.catalogId} className={CARD}>
                            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-[color:var(--wf-hover)]">
                                <input type="checkbox" checked={item.status === "subsumed"} onChange={() => onToggle(item.catalogId)} aria-label={`${copy.label} already subsumed`} className={`size-4 shrink-0 accent-[var(--wf-accent-text)] ${FOCUS}`} />
                                <span className="min-w-0 [overflow-wrap:anywhere]">
                                    <span className="block text-sm font-medium text-[color:var(--wf-text-strong)]">{copy.label}</span>
                                    <span className={`block text-xs ${item.status === "master-first" ? "font-medium text-[color:var(--wf-warning)]" : "text-[color:var(--wf-text-muted)]"}`}>{HELMINTH_LABELS[item.status]}</span>
                                </span>
                            </label>
                        </li>
                    ))}
                </ul>
            ) : <p className="text-sm text-[color:var(--wf-text-muted)]">No base Warframes match this view.</p>}
        </section>
    );
}

function ShardLedger({ state, spoiler, onChange }: {
    state: VeteranOverlayLocalState;
    spoiler: VeteranSpoilerContext;
    onChange: (next: VeteranOverlayLocalState) => void;
}) {
    const [frameId, setFrameId] = useState<CatalogId | "">("");
    const noteId = useId();
    const visibleFrames = SHARD_NOTE_WARFRAMES
        .map(({ id, displayName }) => ({
            id,
            copy: getVeteranSpoilerSafeCopy(id, displayName, "Warframe", spoiler),
            hasNote: Boolean(state.shardNotesByWarframe[id]),
        }))
        .filter(({ copy, hasNote }) => !copy.concealed || hasNote);
    return (
        <section aria-label="Archon Shard stock and notes" className="space-y-3">
            <Badge>{MANUAL}</Badge>
            <p className="text-xs text-[color:var(--wf-text-muted)]">Enter your own stock counts. Warframe notes are optional and do not imply that any shards were imported or socketed.</p>
            <div className="grid min-w-0 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {ARCHON_SHARD_TYPES.map((type) => (
                    <fieldset key={type} className={`${CARD} grid grid-cols-2 gap-2 px-3 pb-3`}>
                        <legend className="px-1 text-sm font-medium text-[color:var(--wf-text-strong)]">{type}</legend>
                        {(["regular", "tauforged"] as const).map((tier) => (
                            <label key={tier} className="grid min-w-0 gap-1 pt-1 text-xs text-[color:var(--wf-text-muted)]">
                                {tier === "regular" ? "Regular" : "Tauforged"}
                                <input
                                    type="number" min={0} step={1} inputMode="numeric" aria-label={`${type} ${tier} count`}
                                    value={state.archonShards[type][tier] || ""} placeholder="0" className={`${CONTROL} w-full tabular-nums`}
                                    onChange={(e) => {
                                        const count = e.currentTarget.value === "" ? 0 : e.currentTarget.valueAsNumber;
                                        if (!Number.isSafeInteger(count) || count < 0) return;
                                        onChange({ ...state, archonShards: { ...state.archonShards, [type]: { ...state.archonShards[type], [tier]: count } } });
                                    }}
                                />
                            </label>
                        ))}
                    </fieldset>
                ))}
            </div>
            <div className="grid min-w-0 gap-2 text-sm text-[color:var(--wf-text)]">
                <label htmlFor={noteId}>Optional shard note by Warframe</label>
                <select id={noteId} value={frameId} onChange={(e) => setFrameId(e.currentTarget.value as typeof frameId)} className={CONTROL}>
                    <option value="">Choose a Warframe</option>
                    {visibleFrames.map(({ id, copy, hasNote }) => <option key={id} value={id}>{copy.label}{hasNote ? " · Note saved" : ""}</option>)}
                </select>
                {frameId && (
                    <textarea
                        aria-label="Shard note for selected Warframe" rows={3} maxLength={SHARD_NOTE_MAX_LENGTH} className={`${CONTROL} w-full`}
                        value={state.shardNotesByWarframe[frameId] ?? ""} placeholder="e.g., Reserve two Tauforged Emerald shards for this frame."
                        onChange={(e) => {
                            const notes = { ...state.shardNotesByWarframe };
                            if (e.currentTarget.value) notes[frameId] = e.currentTarget.value;
                            else delete notes[frameId];
                            onChange({ ...state, shardNotesByWarframe: notes });
                        }}
                    />
                )}
            </div>
        </section>
    );
}

export function SavedBuildCoverageBody({ coverage, spoiler }: {
    coverage: SavedLoadoutCoverageSummary;
    spoiler: VeteranSpoilerContext;
}) {
    return (
        <section aria-label="Saved Build Planner coverage" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-[color:var(--wf-text)]">
                    {coverage.totalBuilds} saved builds · {coverage.distinctWeapons} weapons · {coverage.multiBuildWeaponCount} with multiple builds
                </p>
                <a className={ACTION} href="#/build-planner">Open Build Planner</a>
            </div>
            {coverage.weapons.length ? (
                <ul className="grid min-w-0 gap-2 sm:grid-cols-2">
                    {coverage.weapons.map((weapon) => {
                        const copy = getVeteranSpoilerSafeCopy(weapon.catalogId, weapon.name, "Weapon", spoiler);
                        return (
                            <li key={weapon.path} className={`${CARD} space-y-1 p-3 text-sm [overflow-wrap:anywhere]`}>
                                <p className="font-medium text-[color:var(--wf-text-strong)]">{copy.label} · {weapon.buildCount} {weapon.buildCount === 1 ? "build" : "builds"}</p>
                                {weapon.isMultiBuild && <Badge>Multiple builds</Badge>}
                                <p className="text-[color:var(--wf-text)]">{weapon.objectives.map(({ label, count }) => `${label} (${count})`).join(" · ")}</p>
                                <p className="text-xs text-[color:var(--wf-text-muted)]">
                                    {copy.concealed ? copy.subtitle : weapon.buildNames.join(" · ")}
                                </p>
                                <p className="text-xs text-[color:var(--wf-text-muted)]">{weapon.ownedCount} tracked copies{weapon.isMastered ? " · Mastered" : ""}</p>
                            </li>
                        );
                    })}
                </ul>
            ) : <p className="text-sm text-[color:var(--wf-text-muted)]">No weapon builds saved yet.</p>}
        </section>
    );
}

function SavedBuildCoverage({ spoiler }: { spoiler: VeteranSpoilerContext }) {
    const { builds, mastery, counts } = useTrackerStore(useShallow((s) => ({
        builds: s.state.modBuilder?.savedBuilds,
        mastery: s.state.mastery,
        counts: s.state.inventory.counts,
    })));
    const coverage = useMemo(() => buildSavedLoadoutCoverage(builds, counts, mastery), [builds, counts, mastery]);
    return <SavedBuildCoverageBody coverage={coverage} spoiler={spoiler} />;
}

function OverlayEditor() {
    const [view, setView] = useState<(typeof VIEWS)[number]>(VIEWS[0]);
    const [state, setState] = useState(loadVeteranOverlayState);
    const [notice, setNotice] = useState("");
    const [confirmReset, setConfirmReset] = useState(false);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const completedPrereqs = useEffectivePlayerProgress();
    useCatalogMediaManifestReady(spoilerProtection);
    const spoiler = useMemo<VeteranSpoilerContext>(
        () => ({ spoilerProtection, completedPrereqs }),
        [spoilerProtection, completedPrereqs],
    );
    const { adversary, helminth } = useWorkloads(state.subsumedWarframeIds);

    function saveChecklist(next: VeteranOverlayLocalState) {
        setState(next);
        setNotice(saveVeteranOverlayState(next) ? "" : "Browser storage was unavailable. Changes are only kept on this page; export a copy to retain them.");
    }

    function downloadChecklist() {
        try {
            const url = URL.createObjectURL(new Blob([exportVeteranOverlayJson(state)], { type: "application/json" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = "tenno-hub-veteran-checklist.json";
            window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
            document.body.appendChild(link);
            try {
                link.click();
            } finally {
                link.remove();
            }
        } catch {
            setNotice("Could not download the checklist in this browser.");
        }
    }

    return (
        <div className="min-w-0 space-y-4 border-t border-[color:var(--wf-border-subtle)] pt-4">
            <p className="text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                Helminth subsumes, Archon Shard counts and notes are manual, not imported. They are saved in this browser’s local storage, shared across profiles here, and never synced or uploaded. Export downloads only this manual checklist.
            </p>
            <div role="group" aria-label="Veteran workload views" className="flex flex-wrap gap-2">
                {VIEWS.map((label) => (
                    <button key={label} type="button" aria-pressed={label === view} onClick={() => setView(label)} className={`${ACTION} aria-pressed:border-[color:var(--wf-accent-border)] aria-pressed:bg-[color:var(--wf-accent-soft)] aria-pressed:text-[color:var(--wf-accent-text)]`}>
                        {label}
                    </button>
                ))}
            </div>
            {view === "Rank-40 Weapons" && <AdversaryTable summary={adversary} spoiler={spoiler} />}
            {view === "Helminth" && <HelminthChecklist summary={helminth} spoiler={spoiler} onToggle={(id) => saveChecklist({
                ...state,
                subsumedWarframeIds: state.subsumedWarframeIds.includes(id)
                    ? state.subsumedWarframeIds.filter((savedId) => savedId !== id)
                    : [...state.subsumedWarframeIds, id],
            })} />}
            {view === "Archon Shards" && <ShardLedger state={state} spoiler={spoiler} onChange={saveChecklist} />}
            {view === "Saved Builds" && <SavedBuildCoverage spoiler={spoiler} />}
            <div className="flex flex-wrap gap-2 border-t border-[color:var(--wf-border-subtle)] pt-3">
                <button type="button" className={ACTION} onClick={downloadChecklist}>Export JSON</button>
                <button type="button" className={ACTION} onClick={() => setConfirmReset(true)}><span className="text-[color:var(--wf-danger)]">Reset Local Checklist</span></button>
            </div>
            <p role="status" className="text-sm text-[color:var(--wf-text-muted)]">{notice}</p>
            <WorkspaceConfirmModal
                open={confirmReset} danger title="Reset local veteran checklist?" confirmLabel="Reset Local Checklist"
                message="This clears the Helminth checklist, Archon Shard counts, and shard notes stored in this browser. It does not affect imported profile data, mastery, or saved builds."
                onCancel={() => setConfirmReset(false)}
                onConfirm={() => {
                    const cleared = resetVeteranOverlayState();
                    setState(createDefaultVeteranOverlayState());
                    setNotice(cleared ? "Local checklist reset." : "Checklist cleared for this page, but browser storage could not be cleared.");
                    setConfirmReset(false);
                }}
            />
        </div>
    );
}

function MasteryWorkloadCard() {
    const [localState] = useState(loadVeteranOverlayState);
    const { adversary, helminth } = useWorkloads(localState.subsumedWarframeIds);
    return (
        <WorkspacePanel className="min-w-0 space-y-3 p-4 sm:p-5">
            <h2 className="text-base font-semibold text-[color:var(--wf-text-strong)]">Rank-40 Forma &amp; Helminth Workload</h2>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <div className={`${CARD} space-y-1 p-3 text-sm text-[color:var(--wf-text)]`}>
                    <h3 className="font-medium text-[color:var(--wf-text-strong)]">Rank-40 weapons</h3>
                    <p>{adversary.mastered40Count}/{adversary.totalOverLevel} confirmed · {adversary.remainingOverLevelXp.toLocaleString()} possible bonus XP</p>
                    <p className="text-xs text-[color:var(--wf-text-muted)]">{adversary.rank30MayNeedFormaCount} at Rank 30 or higher may still need Forma.</p>
                </div>
                <div className={`${CARD} space-y-1 p-3 text-sm text-[color:var(--wf-text)]`}>
                    <h3 className="font-medium text-[color:var(--wf-text-strong)]">Helminth · Local manual checklist</h3>
                    <p>{helminth.counts.subsumed}/{helminth.totalBaseFrames} checked off · {helminth.counts["ready-to-subsume"]} ready</p>
                    <p className="text-xs text-[color:var(--wf-text-muted)]">{helminth.counts["master-first"]} owned frames to master to 30 first.</p>
                </div>
            </div>
            <a href="#/account-profile" className={ACTION}>Open workload on Account profile</a>
        </WorkspacePanel>
    );
}

export function VeteranProgressionOverlay({ variant }: { variant?: "mastery-summary" }) {
    const panelId = useId();
    const titleId = useId();
    const [mode, setMode] = useState<"idle" | "open" | "closed">("idle");
    if (variant === "mastery-summary") return <MasteryWorkloadCard />;
    const expanded = mode === "open";
    return (
        <WorkspacePanel aria-labelledby={titleId} className="min-w-0 px-4 sm:px-5">
            <h2 id={titleId}>
                <button
                    type="button" aria-expanded={expanded} aria-controls={panelId}
                    onClick={() => setMode(expanded ? "closed" : "open")}
                    className={`flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg py-2 text-left hover:bg-[color:var(--wf-hover)] ${FOCUS}`}
                >
                    <span className="font-semibold text-[color:var(--wf-text-strong)]">Veteran Progression &amp; Loadout Workload</span>
                    <span aria-hidden="true" className="text-sm text-[color:var(--wf-accent-text)]">{expanded ? "Collapse" : "Expand"}</span>
                </button>
            </h2>
            <div id={panelId} hidden={!expanded} className="min-w-0 pb-4">
                {mode !== "idle" && <OverlayEditor />}
            </div>
        </WorkspacePanel>
    );
}
