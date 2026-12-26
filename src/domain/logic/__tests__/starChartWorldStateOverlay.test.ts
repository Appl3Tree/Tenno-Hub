import { describe, expect, it } from "vitest";
import {
    alertCompletionKey,
    archonHuntCompletionKey,
    arbitrationCompletionKey,
    descendiaCompletionKey,
    eventCompletionKey,
    getDescendiaRotationToken,
    sortieCompletionKey,
    type Fissure,
    type Invasion,
    type WorldStateAlert,
    type WorldStateData,
    type WsEvent,
} from "../../../lib/worldStateCache";
import { normalizeDescendia } from "../../worldState/descendiaData";
import {
    buildStarChartWorldStateOverlay,
    filterStarChartLiveActivities,
    type StarChartLiveLocationLookup,
} from "../starChartWorldStateOverlay";

const ACTIVATION = "2026-12-25T11:00:00.000Z";
const EXPIRY = "2026-12-25T13:00:00.000Z";
const NOW = Date.parse("2026-12-25T12:00:00.000Z");
const WEEK_END = "2026-12-28T00:00:00.000Z";

function snapshot(overrides: Partial<WorldStateData> = {}): WorldStateData {
    return {
        apiTimestamp: ACTIVATION, alertsApiTimestamp: ACTIVATION, buildLabel: "",
        alerts: [], fissures: [], invasions: [], events: [],
        cetusCycle: null, vallisCycle: null, cambionCycle: null, zarimanCycle: null, earthCycle: null, duviriCycle: null,
        sortie: null, archonHunt: null, nightwave: null, voidTrader: null, voidTraders: [], vaultTrader: null,
        steelPath: null, constructionProgress: null, dailyDeals: [], syndicateMissions: [], sentientOutposts: null,
        archimedeas: [], calendar: null, simaris: null, globalUpgrades: [], news: [], arbitration: null, kuva: [],
        persistentEnemies: [], darkSectors: [], flashSales: [], conclaveChallenges: [], descendia: null, descendiaRotation: null,
        clanWeeklyInitiative: null, faceoffBonus: null, kinepage: null,
        ...overrides,
    };
}

function fissure(overrides: Partial<Fissure> = {}): Fissure {
    return {
        id: "same-fe", node: "Hepit (Void)", nodeKey: "", missionType: "Capture", missionTypeKey: "MT_CAPTURE",
        tier: "Lith", tierNum: 1, activation: ACTIVATION, expiry: EXPIRY, eta: "2h", isStorm: false,
        isHard: false, enemy: "Corrupted", enemyKey: "FC_CORRUPTED", expired: false,
        ...overrides,
    };
}

function alert(overrides: Partial<WorldStateAlert> = {}): WorldStateAlert {
    return {
        id: "alert-1", description: "Gift From The Lotus", activation: ACTIVATION, expiry: EXPIRY,
        node: "Hepit (Void)", missionType: "Capture", faction: "Corrupted", reward: "Forma Blueprint",
        credits: 0, items: [],
        ...overrides,
    };
}

const HEPIT = { nodeId: "node:hepit", planetId: "region:void" };
const OLIVINE = { nodeId: "node:olivine", planetId: "region:tau_perita" };
const DESCEND = { nodeId: "node:descend", planetId: "region:dark_refractory_deimos" };
const NSU_GRID = { nodeId: "node:nsu", planetId: "region:veil_proxima" };
const PLAINS = { nodeId: "node:plains", planetId: "planet:earth" };
const CETUS = { nodeId: "node:cetus", planetId: "planet:earth" };
const MALL = { nodeId: "node:mall", planetId: "region:hollvania" };
const CHART: Partial<Record<string, { nodeId?: string; planetId: string }>> = {
    TauNode151: OLIVINE, TauNode151_HM: OLIVINE, "olivine (perita)": OLIVINE,
    SolNode253: DESCEND, "descend (dark refractory, deimos)": DESCEND,
    "hepit (void)": HEPIT, "nsu grid (veil)": NSU_GRID,
    SolNode228: PLAINS, CetusHub4: CETUS, "1999Hub": MALL,
    SolNode129: { nodeId: "node:vallis", planetId: "planet:venus" },
    SolNode229: { nodeId: "node:cambion", planetId: "planet:deimos" },
    SolNode238: { nodeId: "node:circuit", planetId: "region:duviri" },
    "strata relay (earth)": { nodeId: "node:strata", planetId: "planet:earth" },
    earth: { planetId: "planet:earth" },
    zariman: { planetId: "region:zariman" },
    duviri: { planetId: "region:duviri" },
    "höllvania": { planetId: "region:hollvania" },
};

const lookup: StarChartLiveLocationLookup = (value) => CHART[value] ?? CHART[value.toLowerCase()];

describe("Star Chart World State overlay", () => {
    it("joins exact tags before labels, keeps Perita separate from Dark Refractory, and leaves unknown locations unplaced", () => {
        const data = snapshot({
            fissures: [
                fissure({ id: "tau", nodeKey: "TauNode151_HM", node: "Descend (Dark Refractory, Deimos)", isHard: true, tier: "Omnia" }),
                fissure({ id: "label", node: " OLIVINE (Perita) " }),
                fissure({ id: "wrapped", node: "Unknown node (TauNode151)" }),
                fissure({ id: "unknown", node: "Olivine (Dark Refractory, Deimos)" }),
                fissure({ id: "wrong-case", nodeKey: "TauNode151_hm", node: "Olivine (unreported system)" }),
                fissure({ id: "storm", node: "Nsu Grid (Veil)", isStorm: true }),
            ],
        });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        const get = (id: string) => rows.find((row) => row.sourceId === id);
        expect(get("tau")).toMatchObject({ ...OLIVINE, kind: "fissure", tier: "Omnia", steelPath: true });
        expect(get("label")).toMatchObject(OLIVINE);
        expect(get("wrapped")).toMatchObject(OLIVINE);
        expect(get("storm")).toMatchObject({ ...NSU_GRID, kind: "void-storm" });
        for (const id of ["unknown", "wrong-case"]) {
            expect(get(id)).toMatchObject({ kind: "fissure", location: expect.stringContaining("Olivine") });
            expect(get(id)).not.toHaveProperty("nodeId");
            expect(get(id)).not.toHaveProperty("planetId");
        }
        expect(filterStarChartLiveActivities(rows, { planetId: DESCEND.planetId })).toEqual([]);
    });

    it("uses the actual active interval, excludes invalid or expired feed rows, and clears stale data passed as null", () => {
        const active = alert();
        const data = snapshot({
            alerts: [active, alert({ id: "malformed", expiry: "unknown" })],
            fissures: [fissure({ expired: true })],
        });
        expect(buildStarChartWorldStateOverlay(data, Date.parse(ACTIVATION) - 1, lookup)).toEqual([]);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(ACTIVATION), lookup)).toMatchObject([
            { kind: "alert", id: alertCompletionKey(active), completionKey: alertCompletionKey(active), completionScope: "activity", expiry: EXPIRY },
        ]);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(EXPIRY) - 1, lookup).map((row) => row.sourceId)).toEqual([active.id]);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(EXPIRY), lookup)).toEqual([]);
        expect(buildStarChartWorldStateOverlay(null, NOW, lookup)).toEqual([]);
    });

    it("keeps Normal and Steel Path fissures separate at one node even when the upstream ID is shared", () => {
        const data = snapshot({ fissures: [fissure(), fissure({ isHard: true })], alerts: [alert()] });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        const normal = filterStarChartLiveActivities(rows, { kind: "fissure", nodeId: HEPIT.nodeId, steelPath: false });
        const hard = filterStarChartLiveActivities(rows, { kind: "fissure", nodeId: HEPIT.nodeId, steelPath: true });
        expect(normal).toMatchObject([{ ...HEPIT, steelPath: false }]);
        expect(hard).toMatchObject([{ ...HEPIT, steelPath: true }]);
        expect(normal[0]!.id).not.toBe(hard[0]!.id);
        expect(buildStarChartWorldStateOverlay(data, NOW + 1000, lookup).map((row) => row.id)).toEqual(rows.map((row) => row.id));
        expect(filterStarChartLiveActivities(rows, { kind: "alert", steelPath: true })).toMatchObject([{ ...HEPIT, kind: "alert" }]);
    });

    it("uses World State and Reset Tracker completion keys for whole operations, not individual Sortie or Hunt stages", () => {
        const sortie = {
            boss: "Hyena Pack", faction: "Corpus", factionKey: "FC_CORPUS", rewardPool: "Sortie Rewards",
            activation: ACTIVATION, expiry: EXPIRY, expired: false,
            variants: [
                { node: "Hepit (Void)", missionType: "Capture", modifier: "Energy Reduction", modifierDescription: "Less energy" },
                { node: "New mission (Unknown region)", missionType: "Defense", modifier: "", modifierDescription: "" },
            ],
        };
        // The current upstream Hunt has timestamps but no active field; the cache normalizes this to false.
        const archonHunt = { boss: "Amar", faction: "Narmer", expiry: WEEK_END, active: false, missions: [{ node: "Hepit (Void)", type: "Assassination" }] };
        const arbitration = { node: "Hepit (Void)", type: "Survival", enemy: "Grineer", expiry: EXPIRY, isSteel: true, expired: false };
        const rotation = normalizeDescendia({ id: "weekly-rotation", activation: ACTIVATION, expiry: WEEK_END, challenges: [{ index: 1, typeKey: "DT_DEFENSE" }] })!;
        const data = snapshot({ sortie, archonHunt, arbitration, descendiaRotation: rotation });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        const sortieKey = sortieCompletionKey(sortie);
        const huntKey = archonHuntCompletionKey(archonHunt);
        const arbitrationKey = arbitrationCompletionKey(arbitration);
        const token = getDescendiaRotationToken(rotation);
        expect(rows).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: sortieKey, completionKey: sortieKey, completionScope: "activity" }),
            expect.objectContaining({ id: huntKey, completionKey: huntKey, completionScope: "activity" }),
            expect.objectContaining({ id: arbitrationKey, completionKey: arbitrationKey, completionScope: "activity", steelPath: true }),
            expect.objectContaining({ ...DESCEND, id: descendiaCompletionKey(token, "normal", "full"), completionKey: descendiaCompletionKey(token, "normal", "full"), steelPath: false }),
            expect.objectContaining({ ...DESCEND, id: descendiaCompletionKey(token, "sp", "full"), completionKey: descendiaCompletionKey(token, "sp", "full"), steelPath: true }),
        ]));
        const stages = rows.filter((row) => row.parentId !== undefined);
        expect(stages).toMatchObject([
            { ...HEPIT, parentId: sortieKey, stage: 1, missionType: "Capture", details: expect.stringContaining("Energy Reduction") },
            { parentId: sortieKey, stage: 2, missionType: "Defense", location: "New mission (Unknown region)" },
            { ...HEPIT, parentId: huntKey, stage: 1, missionType: "Assassination" },
        ]);
        expect(stages[1]).not.toHaveProperty("nodeId");
        expect(stages.every((row) => row.completionKey === undefined)).toBe(true);
        const huntData = snapshot({ archonHunt });
        const huntStart = Date.parse("2026-12-21T00:00:00.000Z");
        expect(buildStarChartWorldStateOverlay(huntData, huntStart - 1, lookup)).toEqual([]);
        expect(buildStarChartWorldStateOverlay(huntData, huntStart, lookup)[0]?.completionKey).toBe(huntKey);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(WEEK_END), lookup)).toEqual([]);
    });

    it("retains independent occurrences of the same event at the same chart location", () => {
        const first: WsEvent = {
            id: "repeatable", description: "Thermia Fractures", tooltip: "Seal fractures", active: true,
            activation: "2026-12-24T11:00:00.000Z", expiry: EXPIRY, node: "SolNode129", rewards: [], interimSteps: [],
        };
        const next = { ...first, activation: ACTIVATION };
        const rows = buildStarChartWorldStateOverlay(snapshot({ events: [first, next] }), NOW, lookup);
        const earlierKey = eventCompletionKey(first);
        const laterKey = eventCompletionKey(next);
        expect(rows).toMatchObject([
            { id: earlierKey, completionKey: earlierKey, completionScope: "event", nodeId: "node:vallis" },
            { id: laterKey, completionKey: laterKey, completionScope: "event", nodeId: "node:vallis" },
        ]);
        expect(rows[1]!.id).not.toBe(rows[0]!.id);
    });

    it("does not turn arbitrary alert names or the Steel Path shop rotation into Incursion or Nightmare missions", () => {
        const data = snapshot({
            alerts: [
                alert({ id: "murmur", description: "Murmur Incursion" }),
                alert({ id: "nightmare-fuel", description: "Nightmare Fuel" }),
                alert({ id: "incursion", description: "Steel Path Incursion: Capture" }),
                alert({ id: "nightmare", description: "Nightmare Mission" }),
            ],
            steelPath: { currentReward: { name: "Riven Cipher", cost: 20 }, expiry: EXPIRY, evergreens: [], rotation: [] },
        });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        expect(rows).toMatchObject([
            { sourceId: "murmur", kind: "alert" },
            { sourceId: "nightmare-fuel", kind: "alert" },
            { sourceId: "incursion", kind: "incursion", steelPath: true },
            { sourceId: "nightmare", kind: "nightmare", steelPath: false },
        ]);
    });

    it("maps reported Syndicate missions and known bounty boards without merging duplicate job IDs or extending job windows", () => {
        const earlyEnd = "2026-12-25T12:15:00.000Z";
        const job = { id: "upstream-tie", expiry: earlyEnd, type: "Capture the Grineer Commander", enemyLevels: [5, 15], standingStages: [500], minMR: 0, rewardPool: [] };
        const data = snapshot({
            syndicateMissions: [{
                id: "ostron-board", activation: ACTIVATION, expiry: EXPIRY, syndicate: "Ostrons", syndicateKey: "Ostrons", nodes: ["Hepit (Void)"],
                jobs: [job, { ...job, type: "Clear the Camp", expiry: WEEK_END }, { ...job, id: "expired", expiry: ACTIVATION }],
            }],
        });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        expect(rows).toMatchObject([
            { ...HEPIT, kind: "syndicate", expiry: EXPIRY },
            { ...CETUS, label: "Capture the Grineer Commander", expiry: earlyEnd },
            { ...CETUS, label: "Clear the Camp", expiry: EXPIRY },
        ]);
        expect(rows[1]!.id).not.toBe(rows[2]!.id);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(earlyEnd), lookup).map((row) => row.id)).toEqual([rows[0]!.id, rows[2]!.id]);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(EXPIRY), lookup)).toEqual([]);
    });

    it("tracks each environmental cycle and retains Calendar and Circuit only within their snapshot's weekly rotation", () => {
        const cycle = { state: "day", expiry: EXPIRY, timeLeft: "never use as timestamp" };
        const data = snapshot({
            cetusCycle: { ...cycle, state: "night" },
            vallisCycle: { ...cycle, state: "warm" },
            cambionCycle: { ...cycle, state: "fass" },
            zarimanCycle: { ...cycle, state: "corpus" },
            earthCycle: cycle,
            duviriCycle: { state: "joy", expiry: EXPIRY, choices: [
                { category: "normal", categoryKey: "EXC_NORMAL", choices: ["Nidus"] },
                { category: "hard", categoryKey: "EXC_HARD", choices: ["Lex"] },
            ] },
            calendar: { days: [], season: "Winter", yearIteration: 22 },
        });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        const cycles = filterStarChartLiveActivities(rows, { kind: "cycle" });
        expect(cycles).toMatchObject([
            { ...PLAINS, label: "Cetus · Night" },
            { nodeId: "node:vallis", label: "Orb Vallis · Warm" },
            { nodeId: "node:cambion", label: "Cambion Drift · Fass" },
            { planetId: "region:zariman", label: "Zariman · Corpus" },
            { planetId: "planet:earth", label: "Earth · Day" },
            { planetId: "region:duviri", label: "Duviri · Joy" },
        ]);
        expect(cycles.slice(3).map((row) => row.nodeId)).toEqual([undefined, undefined, undefined]);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(EXPIRY), lookup)).toMatchObject([
            { kind: "calendar", planetId: "region:hollvania", expiry: WEEK_END, details: "Winter · Year 22" },
            { kind: "circuit", nodeId: "node:circuit", expiry: WEEK_END, steelPath: false, details: "Nidus" },
            { kind: "circuit", nodeId: "node:circuit", expiry: WEEK_END, steelPath: true, details: "Lex" },
        ]);
        expect(buildStarChartWorldStateOverlay(data, Date.parse(WEEK_END), lookup)).toEqual([]);
    });

    it("projects live trader, outpost, Kuva, and Archimedea entries without inventing stage locations or completion keys", () => {
        const baro = { active: false, character: "Baro Ki'Teer", location: "Strata Relay (Earth)", inventory: [], activation: ACTIVATION, expiry: EXPIRY, completed: false, schedule: [] };
        const data = snapshot({
            voidTrader: baro,
            voidTraders: [baro, { ...baro, location: "Unlisted Relay" }, { ...baro, activation: EXPIRY, expiry: WEEK_END }],
            sentientOutposts: { active: true, activation: ACTIVATION, expiry: EXPIRY, mission: { node: "Nsu Grid (Veil)", faction: "Grineer", type: "Skirmish" } },
            kuva: [
                { node: "Hepit (Void)", type: "Capture", expiry: EXPIRY, isFlood: false },
                { node: "Hepit (Void)", type: "Capture", expiry: EXPIRY, isFlood: true },
            ],
            archimedeas: [{
                id: "temporal", tag: "CT_HEX", endDate: EXPIRY, expired: false, personalModifiers: [],
                variants: [{ node: "", type: "Defense", faction: "Scaldra", risks: [{ tag: "Stormy" }] }],
            }],
        });
        const rows = buildStarChartWorldStateOverlay(data, NOW, lookup);
        const traders = filterStarChartLiveActivities(rows, { kind: "baro" });
        expect(traders).toMatchObject([
            { nodeId: "node:strata", location: "Strata Relay (Earth)" },
            { location: "Unlisted Relay" },
        ]);
        expect(traders[1]).not.toHaveProperty("nodeId");
        expect(rows).toEqual(expect.arrayContaining([
            expect.objectContaining({ ...NSU_GRID, kind: "sentient-outpost", missionType: "Skirmish" }),
            expect.objectContaining({ ...HEPIT, kind: "kuva-siphon" }),
            expect.objectContaining({ ...HEPIT, kind: "kuva-flood" }),
            expect.objectContaining({ ...MALL, kind: "archimedea", label: "Temporal Archimedea" }),
        ]));
        const stage = rows.find((row) => row.kind === "archimedea" && row.stage === 1);
        expect(stage).toMatchObject({ missionType: "Defense", details: "Scaldra · Stormy" });
        expect(stage).not.toHaveProperty("nodeId");
        expect(rows.every((row) => row.completionKey === undefined)).toBe(true);
    });

    it("uses invasion IDs for personal completions and does not treat ETA text as a reliable expiry", () => {
        const invasion: Invasion = {
            id: "invasion-1", node: "Hepit (Void)", nodeKey: "", desc: "Corpus Offensive",
            attackingFaction: "Corpus", defendingFaction: "Grineer", completion: 30, count: -3, requiredRuns: 10,
            completed: false, eta: "1h", vsInfestation: false, isAttackerWinning: false, rewardTypes: [],
            attackerReward: { asString: "Fieldron" }, defenderReward: null,
        };
        const rows = buildStarChartWorldStateOverlay(snapshot({
            invasions: [invasion, { ...invasion, id: "ended", node: "Different Node", completed: true }],
        }), NOW, lookup);
        expect(rows).toMatchObject([{
            ...HEPIT, kind: "invasion", completionKey: invasion.id, completionScope: "invasion",
            details: expect.stringContaining("30% complete"),
        }]);
        expect(rows[0]).not.toHaveProperty("expiry");
    });
});
