import { readProgressExtra, writeProgressExtra } from "../../store/progressExtras";
import { getCurrentPrimaryDailyResetKey } from "../../store/storeUtils";
import type { AccountObservations } from "../../domain/account/profileObservations";
import type { SyndicateId } from "../../domain/ids/syndicateIds";
import type { SyndicateState } from "../../domain/types";
import { getCurrentOrNextVoidTrader, type WorldStateData } from "../../lib/worldStateCache";
import {
    ALL_TASKS,
    BARO_ANCHOR_MS,
    BARO_PERIOD_MS,
    BARO_WINDOW_MS,
    BUCKET_LABEL,
    COMPLETED_KEY,
    LS_KEY,
    NETRACELLS_TASK_ID,
    RELAY_FACTION_IDS,
    RESET_KEY,
    TASK_DAILY_ALLOWANCE_KEY,
    TEMPORAL_ARCHIMEDEA_TASK_ID,
    WINDOW_MS,
    type Bucket,
    type CalendarScale,
    type RCState,
    type TaskDef,
    type TaskRenderState,
    type TimeMode,
} from "./resetTrackerData";

// ─── Time helpers ───────────────────────────────────────────────────────────────

export function utcKey(d: Date) {
    return d.toISOString().slice(0, 10);
}

export function eightHourResetStart(now: Date): Date {
    const hour = now.getUTCHours();
    const startHour = Math.floor(hour / 8) * 8;
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), startHour));
}

export function eightHourResetKey(now: Date): string {
    return eightHourResetStart(now).toISOString();
}

export function startResetTrackerClock(onTick: (now: Date) => void, onWorldStateReset: () => void): () => void {
    // Daily, Sortie and Monday boundaries already fall on the eight-hour UTC grid.
    let lastWindow = Math.floor(Date.now() / WINDOW_MS.eight_hour);
    const tick = () => {
        const now = new Date();
        const window = Math.floor(now.getTime() / WINDOW_MS.eight_hour);
        onTick(now);
        if (window > lastWindow) {
            lastWindow = window;
            onWorldStateReset();
        }
    };
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
}

// Four-day vendor rotation anchors.
// Ergo Glast: March 21, 2025 00:00 UTC. Verified: Dec 3 2015 + 849×4 days = March 21 2025.
// Eleanor Nightingale: resets 24 hours AFTER Ergo Glast (wiki: same 4-day cadence, +1 day offset).
// So Eleanor anchor = March 22, 2025 00:00 UTC.
const FOUR_DAY_ANCHOR_MS = Date.UTC(2025, 2, 21, 0, 0, 0, 0);   // Ergo Glast
const ELEANOR_ANCHOR_MS  = Date.UTC(2025, 2, 22, 0, 0, 0, 0);   // Eleanor = Ergo + 1 day
const FOUR_DAY_WINDOW_MS = 4 * 86_400_000;

export function fourDayResetStart(now: Date): Date {
    const utcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const diff = utcMidnight - FOUR_DAY_ANCHOR_MS;
    const windows = Math.floor(diff / FOUR_DAY_WINDOW_MS);
    return new Date(FOUR_DAY_ANCHOR_MS + windows * FOUR_DAY_WINDOW_MS);
}

export function fourDayResetKey(now: Date): string {
    return fourDayResetStart(now).toISOString();
}

export function eleanorResetStart(now: Date): Date {
    const utcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const diff = utcMidnight - ELEANOR_ANCHOR_MS;
    const windows = Math.floor(diff / FOUR_DAY_WINDOW_MS);
    return new Date(ELEANOR_ANCHOR_MS + windows * FOUR_DAY_WINDOW_MS);
}

export function eleanorResetKey(now: Date): string {
    return eleanorResetStart(now).toISOString();
}

export function getSyndicateMissionBoard(data: WorldStateData | null, syndicateKey: string): WorldStateData["syndicateMissions"][number] | null {
    return data?.syndicateMissions.find((board) => board.syndicateKey === syndicateKey || board.syndicate === syndicateKey) ?? null;
}

export function dynamicTaskInstanceKey(taskId: string, data: WorldStateData | null): string | null {
    // Eleanor uses its own 4-day anchor (offset +1 day from Ergo Glast) — no world state needed.
    if (taskId === "eleanor_coda_rotation") return eleanorResetKey(new Date());

    if (!data) return null;

    const bountyBoardMap: Record<string, string> = {
        ostrons_bounties: "Ostrons",
        solaris_bounties: "Solaris United",
        entrati_bounties: "Entrati",
        holdfasts_bounties: "The Holdfasts",
        cavia_bounties: "Cavia",
        hex_bounties: "The Hex",
    };
    const bountyBoardKey = bountyBoardMap[taskId];
    if (bountyBoardKey) {
        const board = getSyndicateMissionBoard(data, bountyBoardKey);
        if (!board?.expiry) return null;
        return `${board.syndicateKey}|${board.expiry}|${board.jobs.map((job) => `${job.id}|${job.expiry}`).join("||")}`;
    }

    if (taskId === "arbitration") {
        const a = data.arbitration;
        return a?.expiry ? `${a.node}|${a.type}|${a.expiry}` : null;
    }

    if (taskId === "kuva_flood") {
        const flood = data.kuva.find((k) => k.isFlood && k.expiry);
        return flood ? `${flood.node}|${flood.type}|${flood.expiry}` : null;
    }

    if (taskId === "kuva_siphons") {
        const siphons = data.kuva.filter((k) => !k.isFlood && k.expiry);
        if (siphons.length === 0) return null;
        return siphons
            .map((k) => `${k.node}|${k.type}|${k.expiry}`)
            .sort()
            .join("||");
    }

    if (taskId === "baro_visit") {
        const trader = data.voidTrader;
        if (!trader?.activation || !trader?.expiry) return null;
        return `${trader.activation}|${trader.expiry}|${trader.location}|${trader.active ? "active" : "inactive"}`;
    }

    if (taskId === "varzia_rotation") {
        const trader = data.vaultTrader;
        if (!trader?.activation && !trader?.expiry) return null;
        return `${trader.activation ?? ""}|${trader.expiry ?? ""}|${trader.location}|${trader.active ? "active" : "inactive"}`;
    }

    if (taskId === "sentient_outpost") {
        const outpost = data.sentientOutposts;
        return outpost?.expiry ? `${outpost.mission?.node ?? ""}|${outpost.missionType ?? ""}|${outpost.expiry}` : null;
    }

    return null;
}

export function dynamicTaskNextReset(taskId: string, data: WorldStateData | null, now: Date): Date | null {
    // Eleanor uses its own 4-day anchor — no world state needed.
    if (taskId === "eleanor_coda_rotation") {
        const next = new Date(eleanorResetStart(now));
        next.setUTCDate(next.getUTCDate() + 4);
        return next;
    }

    if (!data) return null;

    const bountyBoardMap: Record<string, string> = {
        ostrons_bounties: "Ostrons",
        solaris_bounties: "Solaris United",
        entrati_bounties: "Entrati",
        holdfasts_bounties: "The Holdfasts",
        cavia_bounties: "Cavia",
        hex_bounties: "The Hex",
    };
    const bountyBoardKey = bountyBoardMap[taskId];
    if (bountyBoardKey) {
        const board = getSyndicateMissionBoard(data, bountyBoardKey);
        return board?.expiry ? new Date(board.expiry) : null;
    }

    if (taskId === "arbitration") {
        return data.arbitration?.expiry ? new Date(data.arbitration.expiry) : null;
    }

    if (taskId === "kuva_flood") {
        const flood = data.kuva.find((k) => k.isFlood && k.expiry);
        return flood?.expiry ? new Date(flood.expiry) : null;
    }

    if (taskId === "kuva_siphons") {
        const expiries = data.kuva
            .filter((k) => !k.isFlood && k.expiry)
            .map((k) => new Date(k.expiry))
            .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() > now.getTime())
            .sort((a, b) => a.getTime() - b.getTime());
        return expiries[0] ?? null;
    }

    if (taskId === "baro_visit") {
        const trader = data.voidTrader;
        if (!trader) return null;
        const target = trader.active ? trader.expiry : trader.activation;
        return target ? new Date(target) : null;
    }

    if (taskId === "varzia_rotation") {
        const trader = data.vaultTrader;
        if (!trader) return null;
        const target = trader.active ? trader.expiry : trader.activation;
        return target ? new Date(target) : null;
    }

    if (taskId === "sentient_outpost") {
        return data.sentientOutposts?.expiry ? new Date(data.sentientOutposts.expiry) : null;
    }

    return null;
}

export function getRotationNextReset(data: WorldStateData | null, tasks: TaskDef[], now: Date): Date {
    const candidates = tasks
        .map((task) => dynamicTaskNextReset(task.id, data, now))
        .filter((date): date is Date => !!date && !Number.isNaN(date.getTime()) && date.getTime() > now.getTime())
        .sort((a, b) => a.getTime() - b.getTime());

    return candidates[0] ?? new Date(now.getTime() + WINDOW_MS.rotation);
}

// Key for conclave daily — date string for the 16:00 UTC window currently active
export function conclaveDailyKey(now: Date): string {
    const threshold = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16));
    if (now >= threshold) return utcKey(threshold);
    const prev = new Date(threshold);
    prev.setUTCDate(prev.getUTCDate() - 1);
    return utcKey(prev);
}

// Key for conclave weekly — most recent Friday 00:00 UTC
export function conclaveWeeklyKey(now: Date): string {
    const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    base.setUTCDate(base.getUTCDate() - (base.getUTCDay() + 2) % 7);
    return utcKey(base);
}

export function getCurrentKeys(now: Date): Record<Exclude<Bucket, "conclave" | "rotation">, string> & { conclave_daily: string; conclave_weekly: string } {
    const st = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16));
    const mb = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    mb.setUTCDate(mb.getUTCDate() - (mb.getUTCDay() + 6) % 7);
    const secKey = now >= st ? utcKey(st) : (() => {
        const p = new Date(st);
        p.setUTCDate(p.getUTCDate() - 1);
        return utcKey(p);
    })();

    return {
        primary_daily: utcKey(now),
        eight_hour: eightHourResetKey(now),
        secondary_daily: secKey,
        weekly_monday: utcKey(mb),
        four_day: fourDayResetKey(now),
        conclave_daily: conclaveDailyKey(now),
        conclave_weekly: conclaveWeeklyKey(now),
    };
}

// Next reset times for all sub-windows
export function getNextResets(now: Date): Record<Exclude<Bucket, "rotation">, Date> & { conclave_daily: Date; conclave_weekly: Date } {
    const st = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16));
    const nm = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    nm.setUTCDate(nm.getUTCDate() - (nm.getUTCDay() + 6) % 7 + 7);
    const nf = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    nf.setUTCDate(nf.getUTCDate() - (nf.getUTCDay() + 2) % 7 + 7);
    const nextEightHour = new Date(eightHourResetStart(now));
    nextEightHour.setUTCHours(nextEightHour.getUTCHours() + 8);
    const nextFourDay = new Date(fourDayResetStart(now));
    nextFourDay.setUTCDate(nextFourDay.getUTCDate() + 4);

    const nextConcDaily = now < st ? st : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 16));

    return {
        primary_daily: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)),
        eight_hour: nextEightHour,
        secondary_daily: now < st ? st : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 16)),
        weekly_monday: nm,
        four_day: nextFourDay,
        conclave: nextConcDaily,
        conclave_daily: nextConcDaily,
        conclave_weekly: nf,
    };
}

export function fmtMs(ms: number): string {
    const t = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(t / 86400);
    const h = Math.floor((t % 86400) / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

const TZ_KEY = "wft_timezone_v1";
export function getDisplayTimezone(): string {
    return localStorage.getItem(TZ_KEY) || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function fmtAbs(date: Date, mode: TimeMode): string {
    if (mode === "utc") {
        const wd = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
        const t = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
        return `${wd} ${t} UTC`;
    }
    const tz = getDisplayTimezone();
    const wd = date.toLocaleDateString("en-US", { weekday: "short", timeZone: tz });
    const t = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz });
    return `${wd} ${t}`;
}

/** Format a fixed UTC hour:minute as either "HH:MM UTC" or its equivalent in the user's timezone */
export function fmtFixedUTC(utcHour: number, utcMinute: number, mode: TimeMode): string {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), utcHour, utcMinute));
    if (mode === "utc") {
        const hh = String(utcHour).padStart(2, "0");
        const mm = String(utcMinute).padStart(2, "0");
        return `${hh}:${mm} UTC`;
    }
    const tz = getDisplayTimezone();
    return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz });
}

export function getBucketSub(mode: TimeMode): Record<Bucket, string> {
    return {
        primary_daily: fmtFixedUTC(0, 0, mode),
        eight_hour: `${fmtFixedUTC(0, 0, mode)} · ${fmtFixedUTC(8, 0, mode)} · ${fmtFixedUTC(16, 0, mode)}`,
        secondary_daily: fmtFixedUTC(16, 0, mode),
        weekly_monday: `Mon ${fmtFixedUTC(0, 0, mode)}`,
        four_day: `Every 4 days · ${fmtFixedUTC(0, 0, mode)}`,
        rotation: "Live world-state timers",
        conclave: `Daily ${fmtFixedUTC(16, 0, mode)} · Weekly Fri`,
    };
}

export function urgTier(ms: number, bucket: Bucket): "safe" | "warn" | "crit" {
    const r = ms / WINDOW_MS[bucket];
    return r <= 0.10 ? "crit" : r <= 0.35 ? "warn" : "safe";
}

// ─── Shared weekly Search Pulse helpers ────────────────────────────────────────

export function isTemporalArchimedeaAutoBlocked(netracellRuns: number, completedIds: string[]): boolean {
    return netracellRuns >= 4 && !completedIds.includes(TEMPORAL_ARCHIMEDEA_TASK_ID);
}

export function getTaskRenderState(task: TaskDef, completedIds: string[], netracellRuns: number): TaskRenderState {
    if (task.id === NETRACELLS_TASK_ID) {
        return netracellRuns >= 5 ? "completed" : "pending";
    }

    if (task.id === TEMPORAL_ARCHIMEDEA_TASK_ID) {
        if (completedIds.includes(TEMPORAL_ARCHIMEDEA_TASK_ID)) return "completed";
        if (isTemporalArchimedeaAutoBlocked(netracellRuns, completedIds)) return "auto_blocked";
        return "pending";
    }

    return completedIds.includes(task.id) ? "completed" : "pending";
}

export function getTaskDescription(task: TaskDef, completedIds: string[], netracellRuns: number): string {
    if (task.id === NETRACELLS_TASK_ID) {
        if (completedIds.includes(TEMPORAL_ARCHIMEDEA_TASK_ID)) {
            return "Use this week's Netracell reward runs. Temporal Archimedea already consumed 2 Search Pulses from the shared 5-run pool with Netracells and Deep Archimedea.";
        }
        return "Use this week's Netracell reward runs. Shares the 5-run Search Pulse pool with Deep Archimedea and Temporal Archimedea.";
    }

    if (task.id === TEMPORAL_ARCHIMEDEA_TASK_ID) {
        if (completedIds.includes(TEMPORAL_ARCHIMEDEA_TASK_ID)) {
            return "Completed. This consumed 2 Search Pulses from the shared 5-run pool with Netracells and Deep Archimedea.";
        }
        if (isTemporalArchimedeaAutoBlocked(netracellRuns, completedIds)) {
            return "Crossed out because 4 or more of the 5 shared Search Pulses are already spent on Netracells. Temporal Archimedea needs 2 remaining surges from that pool, so it can no longer be completed this week.";
        }
        return "Complete this week's Temporal Archimedea. Marking this complete consumes 2 Search Pulses from the shared 5-run pool with Netracells and Deep Archimedea.";
    }

    return task.description;
}

export function getTaskDeadlineLine(task: TaskDef, worldState: WorldStateData | null, timeMode: TimeMode, now: Date): string | null {
    if (task.bucket === "four_day") {
        const nextReset = new Date(fourDayResetStart(now));
        nextReset.setUTCDate(nextReset.getUTCDate() + 4);
        return `Rotates ${fmtAbs(nextReset, timeMode)}`;
    }

    if (!task.usesDynamicInstance) return null;
    const nextReset = dynamicTaskNextReset(task.id, worldState, now);
    if (!nextReset || Number.isNaN(nextReset.getTime()) || nextReset.getTime() <= now.getTime()) return null;

    if (task.id === "baro_visit") {
        return `${worldState?.voidTrader?.active ? "Leaves" : "Arrives"} ${fmtAbs(nextReset, timeMode)}`;
    }

    if (task.id === "varzia_rotation") {
        return `${worldState?.vaultTrader?.active ? "Ends" : "Returns"} ${fmtAbs(nextReset, timeMode)}`;
    }

    if (task.id === "sentient_outpost") {
        return `Ends ${fmtAbs(nextReset, timeMode)}`;
    }

    return `Rotates ${fmtAbs(nextReset, timeMode)}`;
}

export function getCalendarTaskState(
    task: TaskDef,
    completedIds: Record<Exclude<Bucket, "conclave">, string[]> & { conclave_daily: string[]; conclave_weekly: string[] },
    rotationCompletedIds: string[],
    netracellRuns: number,
): TaskRenderState {
    if (task.bucket === "rotation") return getTaskRenderState(task, rotationCompletedIds, netracellRuns);
    if (task.bucket === "conclave") {
        return getTaskRenderState(
            task,
            task.conclaveSub === "conclave_daily" ? completedIds.conclave_daily : completedIds.conclave_weekly,
            netracellRuns,
        );
    }
    return getTaskRenderState(task, completedIds[task.bucket], netracellRuns);
}

export function getCompletedTaskCount(tasks: TaskDef[], completedIds: string[], netracellRuns: number): number {
    return tasks.filter((task) => getTaskRenderState(task, completedIds, netracellRuns) !== "pending").length;
}

// ─── Baro Ki'Teer live computation ─────────────────────────────────────────────

export function getBaroStatus(now: Date, worldState: WorldStateData | null = null): {
    present: boolean;
    label: string;
    detail: string;
    timeLeftMs: number | null;
    timeUntilMs: number;
    location: string;
    source: "api" | "prediction";
} {
    const ms = now.getTime();
    const traders = worldState?.voidTraders.length
        ? worldState.voidTraders
        : worldState?.voidTrader ? [worldState.voidTrader] : [];
    const liveWindow = getCurrentOrNextVoidTrader(traders, ms);
    if (liveWindow) {
        if (liveWindow.active) {
            const remaining = liveWindow.timeLeftMs;
            return {
                present: true,
                label: "Baro Ki'Teer — HERE NOW",
                detail: remaining == null ? "The World State API reports an active visit." : `Leaves in ${fmtMs(remaining)} · live World State schedule`,
                timeLeftMs: remaining,
                timeUntilMs: 0,
                location: liveWindow.trader.location,
                source: "api",
            };
        }
        return {
            present: false,
            label: "Baro Ki'Teer",
            detail: `Arrives in ${fmtMs(liveWindow.timeUntilMs ?? 0)} · live World State schedule`,
            timeLeftMs: 0,
            timeUntilMs: liveWindow.timeUntilMs ?? 0,
            location: liveWindow.trader.location,
            source: "api",
        };
    }

    const offset = ((ms - BARO_ANCHOR_MS) % BARO_PERIOD_MS + BARO_PERIOD_MS) % BARO_PERIOD_MS;
    const cycleStart = ms - offset;
    const leaveMs = cycleStart + BARO_WINDOW_MS;
    const nextArrivalMs = cycleStart + BARO_PERIOD_MS;

    if (ms < leaveMs) {
        const remaining = leaveMs - ms;
        return {
            present: true,
            label: "Baro Ki'Teer — HERE NOW",
            detail: "Predicted window · estimated from the 14-day schedule; live API timing is unavailable.",
            timeLeftMs: remaining,
            timeUntilMs: 0,
            location: "",
            source: "prediction",
        };
    }

    const until = nextArrivalMs - ms;
    return {
        present: false,
        label: "Baro Ki'Teer",
        detail: `Next predicted window in ${fmtMs(until)} · live API timing is unavailable.`,
        timeLeftMs: 0,
        timeUntilMs: until,
        location: "",
        source: "prediction",
    };
}

// ─── LocalStorage ───────────────────────────────────────────────────────────────

export function makeDefault(now: Date): RCState {
    const keys = getCurrentKeys(now);
    return {
        timeMode: "utc",
        primaryDailyResetKey: keys.primary_daily,
        completedPrimaryDailyTaskIds: [],
        eightHourResetKey: keys.eight_hour,
        completedEightHourTaskIds: [],
        secondaryDailyResetKey: keys.secondary_daily,
        completedSecondaryDailyTaskIds: [],
        weeklyMondayResetKey: keys.weekly_monday,
        completedWeeklyMondayTaskIds: [],
        fourDayResetKey: keys.four_day,
        completedFourDayTaskIds: [],
        completedRotationTaskInstanceKeys: {},
        conclaveWeeklyResetKey: keys.conclave_weekly,
        completedConclaveWeeklyTaskIds: [],
        conclaveDailyResetKey: keys.conclave_daily,
        completedConclaveDailyTaskIds: [],
        hiddenTaskIds: [],
        netracellRuns: 0,
        dismissedAutoDailyResetKey: keys.primary_daily,
        dismissedAutoDailyTaskIds: [],
    };
}

export function loadState(): RCState {
    try {
        const raw = readProgressExtra(LS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as RCState;
            if (!Array.isArray(parsed.hiddenTaskIds)) parsed.hiddenTaskIds = [];
            if (!Array.isArray(parsed.completedEightHourTaskIds)) parsed.completedEightHourTaskIds = [];
            if (!Array.isArray(parsed.completedFourDayTaskIds)) parsed.completedFourDayTaskIds = [];
            if (!parsed.completedRotationTaskInstanceKeys || typeof parsed.completedRotationTaskInstanceKeys !== "object") {
                parsed.completedRotationTaskInstanceKeys = {};
            }
            if (!Array.isArray(parsed.completedConclaveWeeklyTaskIds)) parsed.completedConclaveWeeklyTaskIds = [];
            if (!Array.isArray(parsed.completedConclaveDailyTaskIds)) parsed.completedConclaveDailyTaskIds = [];
            if (!parsed.eightHourResetKey) parsed.eightHourResetKey = eightHourResetKey(new Date());
            if (!parsed.fourDayResetKey) parsed.fourDayResetKey = fourDayResetKey(new Date());
            if (!parsed.conclaveWeeklyResetKey) parsed.conclaveWeeklyResetKey = conclaveWeeklyKey(new Date());
            if (!parsed.conclaveDailyResetKey) parsed.conclaveDailyResetKey = conclaveDailyKey(new Date());
            if (typeof parsed.netracellRuns !== "number") parsed.netracellRuns = 0;
            if (!Array.isArray(parsed.dismissedAutoDailyTaskIds)) parsed.dismissedAutoDailyTaskIds = [];
            if (!parsed.dismissedAutoDailyResetKey) parsed.dismissedAutoDailyResetKey = getCurrentPrimaryDailyResetKey(new Date());
            return parsed;
        }
    } catch {
        // ignore malformed local state
    }
    return makeDefault(new Date());
}

export function saveState(s: RCState): void {
    try {
        writeProgressExtra(LS_KEY, JSON.stringify(s));
    } catch {
        // ignore storage write errors
    }
}

export function syncResets(s: RCState, now: Date): RCState {
    const keys = getCurrentKeys(now);
    let next = s;

    // Standard buckets — also clear netracellRuns when weekly monday resets
    (["primary_daily", "eight_hour", "secondary_daily", "weekly_monday", "four_day"] as const).forEach((b) => {
        const rk = RESET_KEY[b]!;
        const ck = COMPLETED_KEY[b]!;
        if (next[rk] !== keys[b]) {
            next = { ...next, [rk]: keys[b], [ck]: [] };
            if (b === "primary_daily") {
                next = { ...next, dismissedAutoDailyResetKey: keys.primary_daily, dismissedAutoDailyTaskIds: [] };
            }
            if (b === "weekly_monday") next = { ...next, netracellRuns: 0 };
        }
    });

    if (next.dismissedAutoDailyResetKey !== keys.primary_daily) {
        next = { ...next, dismissedAutoDailyResetKey: keys.primary_daily, dismissedAutoDailyTaskIds: [] };
    }

    // Conclave sub-windows
    if (next.conclaveDailyResetKey !== keys.conclave_daily) next = { ...next, conclaveDailyResetKey: keys.conclave_daily, completedConclaveDailyTaskIds: [] };
    if (next.conclaveWeeklyResetKey !== keys.conclave_weekly) next = { ...next, conclaveWeeklyResetKey: keys.conclave_weekly, completedConclaveWeeklyTaskIds: [] };

    return next;
}

// ─── Visibility helpers ─────────────────────────────────────────────────────────

export function getEligibleTasks(
    completedPrereqs: Record<string, boolean>,
    syndicates: SyndicateState[],
    worldState: WorldStateData | null,
): TaskDef[] {
    const pledgedIds = new Set(
        syndicates.filter((s) => s.pledged && RELAY_FACTION_IDS.has(s.id as SyndicateId)).map((s) => s.id)
    );
    const anyPledged = pledgedIds.size > 0;

    return ALL_TASKS.filter((t) => {
        if (t.isFactionStanding && t.factionSyndicateId) {
            if (anyPledged && !pledgedIds.has(t.factionSyndicateId)) return false;
        }
        if (!(t.prereqIds ?? []).every((id) => completedPrereqs[id] === true)) return false;
        if (t.usesDynamicInstance && worldState && !dynamicTaskInstanceKey(t.id, worldState)) return false;
        if (t.isVisible) return t.isVisible({ completedPrereqs, syndicates });
        return true;
    });
}

export type CalendarTaskEvent = {
    id: string;
    startAt: Date;
    endAt: Date;
    task: TaskDef;
    bucketLabel: string;
};

export function isCalendarTaskEventCurrent(event: CalendarTaskEvent, now: Date): boolean {
    const time = now.getTime();
    return event.startAt.getTime() <= time && time < event.endAt.getTime();
}

export function startOfUtcDay(date: Date): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function addUtcDays(date: Date, days: number): Date {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + days);
    return next;
}

function secondaryDailyResetStart(now: Date): Date {
    const slot = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16));
    if (now.getTime() >= slot.getTime()) return slot;
    slot.setUTCDate(slot.getUTCDate() - 1);
    return slot;
}

function conclaveWeeklyResetStart(now: Date): Date {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 2) % 7));
    return day;
}

function overlapsRange(startAt: Date, endAt: Date, rangeStart: Date, rangeEnd: Date): boolean {
    return startAt.getTime() < rangeEnd.getTime() && endAt.getTime() > rangeStart.getTime();
}

function getDynamicTaskWindow(taskId: string, data: WorldStateData | null, now: Date): { startAt: Date; endAt: Date } | null {
    if (!data) return null;

    const fallbackWindowMs: Record<string, number> = {
        arbitration: 60 * 60 * 1000,
        kuva_flood: 2 * 60 * 60 * 1000,
        kuva_siphons: 2 * 60 * 60 * 1000,
        sentient_outpost: 30 * 60 * 1000,
        ostrons_bounties: 150 * 60 * 1000,
        solaris_bounties: 150 * 60 * 1000,
        entrati_bounties: 150 * 60 * 1000,
        holdfasts_bounties: 150 * 60 * 1000,
        cavia_bounties: 150 * 60 * 1000,
        hex_bounties: 150 * 60 * 1000,
    };

    if (taskId === "baro_visit") {
        const trader = data.voidTrader;
        if (!trader) return null;
        if (trader.activation && trader.expiry) {
            return { startAt: new Date(trader.activation), endAt: new Date(trader.expiry) };
        }
        return null;
    }

    if (taskId === "varzia_rotation") {
        const trader = data.vaultTrader;
        if (!trader) return null;
        if (trader.active && trader.activation && trader.expiry) {
            return { startAt: new Date(trader.activation), endAt: new Date(trader.expiry) };
        }
        if (!trader.active && trader.activation) {
            const arrival = new Date(trader.activation);
            return { startAt: new Date(now), endAt: arrival };
        }
        return null;
    }

    const nextReset = dynamicTaskNextReset(taskId, data, now);
    if (!nextReset) return null;
    const fallback = fallbackWindowMs[taskId] ?? WINDOW_MS.rotation;
    return {
        startAt: new Date(nextReset.getTime() - fallback),
        endAt: nextReset,
    };
}

export function buildCalendarTaskEvents(tasks: TaskDef[], rangeStart: Date, rangeEnd: Date, worldState: WorldStateData | null, now: Date): CalendarTaskEvent[] {
    const events: CalendarTaskEvent[] = [];

    tasks.forEach((task) => {
        if (task.usesDynamicInstance) {
            const window = getDynamicTaskWindow(task.id, worldState, now);
            if (window && overlapsRange(window.startAt, window.endAt, rangeStart, rangeEnd)) {
                events.push({
                    id: `${task.id}:${window.endAt.toISOString()}`,
                    startAt: window.startAt,
                    endAt: window.endAt,
                    task,
                    bucketLabel: BUCKET_LABEL[task.bucket],
                });
            }
            return;
        }

        if (task.bucket === "primary_daily") {
            for (let cursor = addUtcDays(startOfUtcDay(rangeStart), -1); cursor < rangeEnd; cursor = addUtcDays(cursor, 1)) {
                const endAt = addUtcDays(cursor, 1);
                if (overlapsRange(cursor, endAt, rangeStart, rangeEnd)) {
                    events.push({ id: `${task.id}:${cursor.toISOString()}`, startAt: new Date(cursor), endAt, task, bucketLabel: BUCKET_LABEL[task.bucket] });
                }
            }
            return;
        }

        if (task.bucket === "eight_hour") {
            const cursor = new Date(eightHourResetStart(rangeStart));
            while (cursor.getTime() + WINDOW_MS.eight_hour <= rangeStart.getTime()) cursor.setUTCHours(cursor.getUTCHours() + 8);
            for (; cursor < rangeEnd; cursor.setUTCHours(cursor.getUTCHours() + 8)) {
                const startAt = new Date(cursor);
                const endAt = new Date(cursor.getTime() + WINDOW_MS.eight_hour);
                if (overlapsRange(startAt, endAt, rangeStart, rangeEnd)) {
                    events.push({ id: `${task.id}:${startAt.toISOString()}`, startAt, endAt, task, bucketLabel: BUCKET_LABEL[task.bucket] });
                }
            }
            return;
        }

        if (task.bucket === "secondary_daily" || (task.bucket === "conclave" && task.conclaveSub === "conclave_daily")) {
            const cursor = new Date(secondaryDailyResetStart(rangeStart));
            while (cursor.getTime() + WINDOW_MS.secondary_daily <= rangeStart.getTime()) cursor.setUTCDate(cursor.getUTCDate() + 1);
            for (; cursor < rangeEnd; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
                const startAt = new Date(cursor);
                const endAt = new Date(cursor.getTime() + WINDOW_MS.secondary_daily);
                if (overlapsRange(startAt, endAt, rangeStart, rangeEnd)) {
                    events.push({ id: `${task.id}:${startAt.toISOString()}`, startAt, endAt, task, bucketLabel: BUCKET_LABEL[task.bucket] });
                }
            }
            return;
        }

        if (task.bucket === "weekly_monday") {
            const cursor = new Date(startOfUtcDay(rangeStart));
            cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
            if (cursor.getTime() >= rangeStart.getTime()) cursor.setUTCDate(cursor.getUTCDate() - 7);
            for (; cursor < rangeEnd; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
                const startAt = new Date(cursor);
                const endAt = new Date(cursor.getTime() + WINDOW_MS.weekly_monday);
                if (overlapsRange(startAt, endAt, rangeStart, rangeEnd)) {
                    events.push({ id: `${task.id}:${startAt.toISOString()}`, startAt, endAt, task, bucketLabel: BUCKET_LABEL[task.bucket] });
                }
            }
            return;
        }

        if (task.bucket === "four_day") {
            const cursor = new Date(fourDayResetStart(rangeStart));
            while (cursor.getTime() + WINDOW_MS.four_day <= rangeStart.getTime()) cursor.setUTCDate(cursor.getUTCDate() + 4);
            for (; cursor < rangeEnd; cursor.setUTCDate(cursor.getUTCDate() + 4)) {
                const startAt = new Date(cursor);
                const endAt = new Date(cursor.getTime() + WINDOW_MS.four_day);
                if (overlapsRange(startAt, endAt, rangeStart, rangeEnd)) {
                    events.push({ id: `${task.id}:${startAt.toISOString()}`, startAt, endAt, task, bucketLabel: BUCKET_LABEL[task.bucket] });
                }
            }
            return;
        }

        if (task.bucket === "conclave" && task.conclaveSub === "conclave_weekly") {
            const cursor = new Date(conclaveWeeklyResetStart(rangeStart));
            if (cursor.getTime() >= rangeStart.getTime()) cursor.setUTCDate(cursor.getUTCDate() - 7);
            for (; cursor < rangeEnd; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
                const startAt = new Date(cursor);
                const endAt = new Date(cursor.getTime() + WINDOW_MS.weekly_monday);
                if (overlapsRange(startAt, endAt, rangeStart, rangeEnd)) {
                    events.push({ id: `${task.id}:${startAt.toISOString()}`, startAt, endAt, task, bucketLabel: BUCKET_LABEL[task.bucket] });
                }
            }
        }
    });

    return events.sort((a, b) => a.startAt.getTime() - b.startAt.getTime() || a.task.label.localeCompare(b.task.label));
}

export function calendarRange(anchor: Date, scale: CalendarScale): { start: Date; end: Date; label: string } {
    if (scale === "day") {
        const start = startOfUtcDay(anchor);
        const end = addUtcDays(start, 1);
        const label = start.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
        return { start, end, label };
    }

    if (scale === "week") {
        const start = startOfUtcDay(anchor);
        start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
        const end = addUtcDays(start, 7);
        const label = `${start.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} - ${addUtcDays(end, -1).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`;
        return { start, end, label };
    }

    const start = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    const end = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 1));
    const label = start.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    return { start, end, label };
}

export type DailyAllowanceTaskStatus = {
    remaining: number;
    importedAt: string;
    label: string;
};

export function getDailyAllowanceStatusByTask(
    accountObservations: AccountObservations | undefined,
    now: Date,
): Record<string, DailyAllowanceTaskStatus> {
    const allowances = accountObservations?.dailyAllowances;
    if (!allowances) return {};
    const currentKey = getCurrentPrimaryDailyResetKey(now);
    const status: Record<string, DailyAllowanceTaskStatus> = {};
    for (const [taskId, allowanceKey] of Object.entries(TASK_DAILY_ALLOWANCE_KEY)) {
        const remaining = allowances[allowanceKey];
        const importedAt = accountObservations.dailyAllowancesImportedAt?.[allowanceKey] ?? accountObservations.importedAt;
        const imported = new Date(importedAt);
        if (!Number.isSafeInteger(remaining) || remaining < 0 || !Number.isFinite(imported.getTime())) continue;
        if (getCurrentPrimaryDailyResetKey(imported) !== currentKey) continue;
        status[taskId] = {
            remaining,
            importedAt,
            label: remaining === 0 ? "Cap reached" : `${remaining.toLocaleString()} left`,
        };
    }
    return status;
}

export function applyDailyAllowanceAutoChecks(
    rc: RCState,
    allowanceStatusByTask: Record<string, DailyAllowanceTaskStatus>,
    now: Date,
): RCState {
    const currentKey = getCurrentPrimaryDailyResetKey(now);
    const dismissed = rc.dismissedAutoDailyResetKey === currentKey ? (rc.dismissedAutoDailyTaskIds ?? []) : [];
    const autoIds = Object.entries(allowanceStatusByTask)
        .filter(([taskId, status]) => status.remaining === 0 && !dismissed.includes(taskId))
        .map(([taskId]) => taskId);
    if (autoIds.length === 0) return rc;
    const baseCompleted = rc.primaryDailyResetKey === currentKey ? rc.completedPrimaryDailyTaskIds : [];
    const existing = new Set(baseCompleted);
    const nextIds = autoIds.filter((id) => !existing.has(id));
    if (nextIds.length === 0) return rc;
    return {
        ...rc,
        primaryDailyResetKey: currentKey,
        completedPrimaryDailyTaskIds: [...existing, ...nextIds],
    };
}

export function togglePrimaryDailyTaskWithAllowance(
    rc: RCState,
    taskId: string,
    allowanceStatusByTask: Record<string, DailyAllowanceTaskStatus>,
    now: Date,
): RCState {
    const currentKey = getCurrentPrimaryDailyResetKey(now);
    const completed = rc.primaryDailyResetKey === currentKey ? rc.completedPrimaryDailyTaskIds : [];
    const dismissed = rc.dismissedAutoDailyResetKey === currentKey ? (rc.dismissedAutoDailyTaskIds ?? []) : [];
    const currentlyCompleted = completed.includes(taskId);
    const allowance = allowanceStatusByTask[taskId];

    if (currentlyCompleted) {
        return {
            ...rc,
            primaryDailyResetKey: currentKey,
            completedPrimaryDailyTaskIds: completed.filter((id) => id !== taskId),
            dismissedAutoDailyResetKey: currentKey,
            dismissedAutoDailyTaskIds: allowance?.remaining === 0
                ? [...new Set([...dismissed, taskId])]
                : dismissed,
        };
    }

    return {
        ...rc,
        primaryDailyResetKey: currentKey,
        completedPrimaryDailyTaskIds: [...completed, taskId],
        dismissedAutoDailyResetKey: currentKey,
        dismissedAutoDailyTaskIds: dismissed.filter((id) => id !== taskId),
    };
}
