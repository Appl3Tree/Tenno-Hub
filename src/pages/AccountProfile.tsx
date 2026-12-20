import { useEffect, useMemo, useRef, useState } from "react";
import { useTrackerStore } from "../store/store";
import type { StatisticRow } from "../domain/account/profileObservations";
import { FOCUS_SCHOOLS } from "../domain/account/profileObservations";
import { resolveStatisticIdentity } from "../domain/account/statisticIdentities";
import { getCodexScanProgress, getCodexScanRequirement } from "../domain/account/codexRequirements";
import { WorkspaceHero } from "../components/workspace/WorkspaceChrome";
import { PR } from "../domain/ids/prereqIds";
import { SY, getSyndicateDisplayName } from "../domain/ids/syndicateIds";
import { getNightwaveProgress } from "../domain/account/nightwaveProgress";
import { fetchWorldState } from "../lib/worldStateCache";
import { useWorldStateData } from "../lib/useWorldStateData";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import { computeProfileImportDiff, formatSyncAge, type ProfileImportDiff } from "../utils/profileImportDiff";

type Section = "totals" | "equipment" | "enemies" | "scans" | "abilities" | "missions" | "pvp" | "races" | "progress";
const sections: Section[] = ["totals", "equipment", "enemies", "scans", "abilities", "missions", "pvp", "races", "progress"];
const panel = "rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4";
const label = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2");
const DAILY_ALLOWANCE_NAMES: Record<string, string> = {
    DailyFocus: "Daily Focus Cap",
    DailyAffiliation: "Syndicate Standing",
    DailyAffiliationCetus: "Ostron Standing",
    DailyAffiliationSolaris: "Solaris United Standing",
    DailyAffiliationEntrati: "Entrati Standing",
    DailyAffiliationZariman: "Holdfasts Standing",
    DailyAffiliationCavia: "Cavia Standing",
    DailyAffiliationHex: "Hex Standing",
    DailyAffiliationPvp: "Conclave Standing",
    DailyAffiliationKahl: "Kahl Stock Allowance",
    DailyAffiliationLibrary: "Simaris Standing",
};
function formatDuration(value: number): string {
    const seconds = Math.max(0, Math.floor(value));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}
function formatAllowanceValue(key: string, value: number): string {
    return /seconds?|duration/i.test(key) ? formatDuration(value) : value.toLocaleString();
}
function statisticName(type: string, section: Section): string {
    if (section === "enemies" || section === "scans" || section === "abilities") {
        const name = resolveStatisticIdentity(type, section);
        if (name) return name;
    }
    if (section === "equipment") {
        const record = FULL_CATALOG.recordsById[("items:" + type) as CatalogId] ??
            FULL_CATALOG.recordsById[("mods:" + type) as CatalogId];
        if (record) return record.displayName;
    }
    return label(type);
}

export default function AccountProfile() {
    const snapshot = useTrackerStore(s => s.state.accountObservations);
    const accountState = useTrackerStore(s => s.state);
    const rank = useTrackerStore(s => s.state.player.masteryRank);
    const clanName = useTrackerStore(s => s.state.player.clanName);
    const clanTier = useTrackerStore(s => s.state.player.clanTier);
    const clanClass = useTrackerStore(s => s.state.player.clanClass);
    const clanXp = useTrackerStore(s => s.state.player.clanXp);
    const tauUnlocked = useTrackerStore(s => s.state.prereqs.completed[PR.TAU_QUEST] === true);
    const world = useWorldStateData();
    useEffect(() => { void fetchWorldState().catch(() => {}); }, []);
    const nightwave = getNightwaveProgress(snapshot?.affiliations, world?.nightwave);
    const [section, setSection] = useState<Section>("progress");
    const [query, setQuery] = useState("");
    const [sort, setSort] = useState("");
    const [limit, setLimit] = useState(50);
    const previousStateRef = useRef(accountState);
    const [importDiff, setImportDiff] = useState<ProfileImportDiff | null>(null);
    useEffect(() => {
        const previous = previousStateRef.current;
        if (previous !== accountState && previous.meta.updatedAtIso !== accountState.meta.updatedAtIso) {
            setImportDiff(computeProfileImportDiff(previous, accountState));
        }
        previousStateRef.current = accountState;
    }, [accountState]);
    const rows = useMemo((): StatisticRow[] => {
        if (!snapshot?.statistics || section === "progress") return [];
        if (section === "totals") return Object.entries(snapshot.statistics.totals)
            .map(([type, value]) => ({ type, values: { value } }));
        return snapshot.statistics[section];
    }, [snapshot, section]);
    const fields = useMemo(() => [...new Set(rows.flatMap(r => Object.keys(r.values)))].sort(), [rows]);
    const filtered = useMemo(() => rows.filter(r =>
        (r.type + " " + statisticName(r.type, section)).toLowerCase().includes(query.trim().toLowerCase()))
        .sort((a, b) => sort ? (b.values[sort] ?? -Infinity) - (a.values[sort] ?? -Infinity)
            : statisticName(a.type, section).localeCompare(statisticName(b.type, section))),
    [rows, query, sort, section]);
    return <div className="flex flex-col gap-4">
        <WorkspaceHero eyebrow="Progression" title="Account profile"
            description="Review imported activity, progression, and daily allowances." />
        {snapshot?.importedAt ? <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-dim)]"><span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1">{formatSyncAge(snapshot.importedAt)}</span></div> : null}
        {importDiff ? <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm text-[color:var(--wf-accent-text)]"><span>+{importDiff.newlyMasteredCount} mastered · +{importDiff.newModsCount} mods · +{importDiff.newOwnedItemsCount} items{importDiff.newArcanesCount ? ` · +${importDiff.newArcanesCount} arcanes` : ""}</span><button type="button" className="text-xs underline underline-offset-2" onClick={() => setImportDiff(null)}>Dismiss</button></div> : null}
        {!snapshot ? <div className={panel}>Import a Warframe profile in Import / Export to see account data.</div> : <>
            <div className={panel}>
                <div>Last imported {new Date(snapshot.importedAt).toLocaleString()} · {snapshot.source}</div>
                {snapshot.metadata?.createdAt && <div className="text-sm opacity-75">
                    Account created {new Date(snapshot.metadata.createdAt).toLocaleDateString()}
                </div>}
                {clanName && <div className="text-sm opacity-75">Clan · {clanName}</div>}
                {(clanTier !== undefined || clanClass !== undefined || clanXp !== undefined) &&
                    <div className="text-sm opacity-75">
                        Clan details
                        {clanTier !== undefined && ` · Tier ${clanTier}`}
                        {clanClass !== undefined && ` · Class ${clanClass}`}
                        {clanXp !== undefined && ` · XP ${clanXp.toLocaleString()}`}
                    </div>}
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm opacity-85">
                    {snapshot.metadata?.unlockedOperator !== undefined && (
                        <div>Operator / Drifter · {snapshot.metadata.unlockedOperator ? "Unlocked" : "Locked"}</div>
                    )}
                    {(snapshot.metadata?.unlockedAlignment || snapshot.metadata?.alignmentValue !== undefined || snapshot.metadata?.wisdom !== undefined) && (
                        <div>
                            Alignment ·{" "}
                            {snapshot.metadata.alignmentValue !== undefined
                                ? (Math.abs(snapshot.metadata.alignmentValue) < 0.05 ? "Neutral" : snapshot.metadata.alignmentValue > 0 ? "Sun" : "Moon")
                                : (snapshot.metadata.unlockedAlignment ? "Unlocked" : "Unknown")}
                            {snapshot.metadata.wisdom !== undefined && ` (Wisdom ${snapshot.metadata.wisdom.toLocaleString()})`}
                        </div>
                    )}
                    {(snapshot.metadata?.deathMarks || snapshot.metadata?.deathSquadable !== undefined) && (
                        <div>
                            Assassin Marks · {snapshot.metadata.deathMarks?.length ? snapshot.metadata.deathMarks.join(", ") : "None"}
                            {snapshot.metadata.deathSquadable !== undefined && ` · Death Squad ${snapshot.metadata.deathSquadable ? "Eligible" : "Inactive"}`}
                        </div>
                    )}
                </div>
                <details className="mt-3 rounded-lg border border-[color:var(--wf-border-subtle)] px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-medium">Snapshot Troubleshooting Details</summary>
                    <div className="mt-2 space-y-1 text-xs opacity-75">
                        {snapshot.metadata?.allianceId !== undefined && <div title={snapshot.provenance?.["metadata.allianceId"]?.source ?? "Source unknown"}>Alliance ID: {snapshot.metadata.allianceId || "none"}</div>}
                        {snapshot.metadata?.guildId && !clanName && <div>Guild ID present</div>}
                        {snapshot.metadata?.platformNames && <div>Platform names: {snapshot.metadata.platformNames.join(", ") || "None"}</div>}
                        {snapshot.metadata?.titleType && <div>Title type: {snapshot.metadata.titleType}</div>}
                        {snapshot.metadata?.deathMarks && <div>Assassin Marks: {snapshot.metadata.deathMarks.join(", ") || "None"}</div>}
                        {snapshot.metadata?.deathSquadable !== undefined && <div>Death squad eligible: {snapshot.metadata.deathSquadable ? "Yes" : "No"}</div>}
                        {snapshot.metadata?.harvestable !== undefined && <div>Harvestable: {snapshot.metadata.harvestable ? "Yes" : "No"}</div>}
                        {snapshot.metadata?.statisticsGuildName && !clanName && <div>Clan: {snapshot.metadata.statisticsGuildName}</div>}
                        {snapshot.provenance ? <div>Imported source metadata available for troubleshooting.</div> : null}
                    </div>
                </details>
            </div>
            <div className="flex flex-wrap gap-2">{sections.map(s => <button key={s}
                className={`rounded-lg border px-3 py-2 text-sm ${s === section ? "border-cyan-400" : "border-slate-600"}`}
                onClick={() => { setSection(s); setSort(""); setQuery(""); setLimit(50); }}>{label(s)}</button>)}</div>
            {section === "progress" ? <div className={panel}>
                <h2 className="font-semibold">Progression</h2>
                <p className="text-sm opacity-75">{nightwave.active
                    ? `Active Nightwave · ${nightwave.active.tag} · Rank ${nightwave.active.rank ?? "unknown"}`
                    : "Active Nightwave season is unknown until a matching current World State tag is available."}</p>
                {nightwave.active?.rank !== undefined && <p className="text-xs opacity-75">
                    {nightwave.active.rank > 30 ? `Prestige rank ${nightwave.active.rank - 30}` : "Standard rank"}
                    {" · Standing coordinate "}{nightwave.active.rawStanding ?? "unknown"}
                </p>}
                <div className="mt-3 space-y-1">{snapshot.affiliations?.filter(a => tauUnlocked ||
                    (a.syndicateId !== SY.FORNAX_ALLIANCE && a.syndicateId !== SY.CLEAVING_GLAIVE)).map((a, i) =>
                    <div key={i} className="flex justify-between gap-2 text-sm">
                        <span>{a.syndicateId ? getSyndicateDisplayName(a.syndicateId) : a.tag}</span>
                        <span>{a.kind === "unknown" ? "Unresolved" : a.kind} · {a.rank === undefined ? "Rank unknown" : `Rank ${a.rank}`}</span>
                    </div>)}</div>
                <h3 className="mt-4 font-semibold">Daily caps & standing</h3>
                <p className="text-xs opacity-75">Values imported from your profile snapshot.</p>
                {Object.entries(snapshot.dailyAllowances ?? {}).filter(([key]) => tauUnlocked ||
                    !["DailyAffiliationGlaive", "DailyAffiliationTaufornax"].includes(key)).map(([key, value]) =>
                    <div key={key} className="flex justify-between gap-2 text-sm">
                        <span>{DAILY_ALLOWANCE_NAMES[key] ?? label(key)}</span><span>{formatAllowanceValue(key, value)}{key === "DailyFocus" && rank !== null ? ` / ${(250_000 + 5_000 * rank).toLocaleString()}` : ""}</span>
                    </div>)}
                <h3 className="mt-4 font-semibold">Intrinsic point pools</h3>
                {Object.entries(snapshot.intrinsicPools ?? {}).map(([key, value]) =>
                    <div key={key} className="flex justify-between text-sm"><span>{key === "LPP_SPACE" ? "Railjack" : "Drifter"}</span><span>{value.toLocaleString()}</span></div>)}
                {snapshot.focusSchool && <div className="mt-4 text-sm">
                    Focus school · {FOCUS_SCHOOLS[snapshot.focusSchool] ?? snapshot.focusSchool}
                </div>}
                {snapshot.equipped && <>
                    <h3 className="mt-4 font-semibold">Preset equipment</h3>
                    <p className="text-xs opacity-75">Matched to the imported preset by item instance. These records do not change owned quantities.</p>
                    {snapshot.equipped.map(row => {
                        const name = FULL_CATALOG.recordsById[("items:" + row.itemType) as CatalogId]?.displayName ?? row.itemType;
                        return <div key={row.slot} className="mt-1 text-sm">
                            <span className="capitalize">{row.slot}</span> · {name}
                            {row.xp !== undefined && ` · XP ${row.xp.toLocaleString()}`}
                            {row.polarized !== undefined && ` · Polarizations ${row.polarized}`}
                            {row.configurationIndex !== undefined && ` · Config ${["A", "B", "C"][row.configurationIndex]}`}
                            {row.focusLens && ` · Lens ${FULL_CATALOG.recordsById[("items:" + row.focusLens) as CatalogId]?.displayName ?? row.focusLens}`}
                        </div>;
                    })}
                </>}
            </div> : <div className={panel}>
                {!snapshot.statistics ? <p>Statistics were unavailable in this import.</p> : <>
                    <div className="mb-3 flex flex-wrap gap-2">
                        <input aria-label="Search statistics" placeholder="Search records" value={query}
                            onChange={e => { setQuery(e.target.value); setLimit(50); }} className="rounded border border-slate-600 px-3 py-2" />
                        <select aria-label="Sort statistics" value={sort} onChange={e => setSort(e.target.value)}
                            className="rounded border border-slate-600 px-3 py-2">
                            <option value="">Name</option>{fields.map(f => <option key={f} value={f}>{label(f)}</option>)}
                        </select>
                    </div>
                    <p className="mb-2 text-xs opacity-70">{filtered.length.toLocaleString()} records</p>
                    <div className="divide-y divide-slate-700">{filtered.slice(0, limit).map((row, i) =>
                        <div key={row.type + i} className="py-2 text-sm">
                            <div className="break-all font-medium">{statisticName(row.type, section)}</div>
                            <div className="flex flex-wrap gap-x-4 opacity-75">{Object.entries(row.values).map(([k, v]) =>
                                <span key={k}>{label(k)} {v.toLocaleString()}</span>)}</div>
                            {section === "scans" && (() => {
                                const requirement = getCodexScanRequirement(row.type);
                                const progress = getCodexScanProgress(row.type, row.values.scans);
                                return requirement ? <a className="text-xs text-cyan-400 underline"
                                    href={requirement.sourceUrl} target="_blank" rel="noreferrer">
                                    {requirement.scans} scans
                                    {requirement.match === "verified-alias" ? " · linked avatar" : ""} 
                                    {progress !== "unknown" ? ` · Recorded scans ${progress === "complete" ? "meet requirement" : "below requirement"}` : ""}
                                </a> : <span className="text-xs opacity-60">Scan requirement unavailable</span>;
                            })()}
                        </div>)}</div>
                    {limit < filtered.length && <button className="mt-3 rounded border border-slate-600 px-3 py-2"
                        onClick={() => setLimit(n => n + 50)}>Show more</button>}
                </>}
            </div>}
        </>}
    </div>;
}
