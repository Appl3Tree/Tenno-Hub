import { EXPORT_REGIONS, PLANET_ENTRY_NODE_IDS, type ExportRegionRecord } from "./exportRegions";
import { FORNAX_HUBS, FORNAX_ROUTE_LIST } from "./fornaxRotation";
import { PERITA_GARNET_PRECEDING_NODES } from "./peritaAccess";

export type StarChartNodeTopology = {
    pos: { x: number; y: number };
    edges: string[];
};

export type StarChartNodeLockState = Record<string, boolean>;

const SYSTEM_TO_PLANET: Record<string, string> = {
    Earth: "planet:earth", Venus: "planet:venus", Mercury: "planet:mercury",
    Mars: "planet:mars", Phobos: "planet:phobos", Ceres: "planet:ceres",
    Deimos: "planet:deimos", Jupiter: "planet:jupiter", Europa: "planet:europa",
    Saturn: "planet:saturn", Uranus: "planet:uranus", Neptune: "planet:neptune",
    Pluto: "planet:pluto", Eris: "planet:eris", Sedna: "planet:sedna",
    Lua: "region:lua", "Kuva Fortress": "region:kuva_fortress", Void: "region:void",
    Zariman: "region:zariman", Duviri: "region:duviri", Sanctuary: "region:sanctuary",
    "Höllvania": "region:hollvania", "Dark Refractory, Deimos": "region:dark_refractory_deimos",
    "Earth Proxima": "region:earth_proxima", "Venus Proxima": "region:venus_proxima",
    "Saturn Proxima": "region:saturn_proxima", "Neptune Proxima": "region:neptune_proxima",
    "Pluto Proxima": "region:pluto_proxima", "Veil Proxima": "region:veil_proxima",
    "Uranus Proxima": "region:uranus_proxima",
};

const SPECIAL_TAG_NODE_IDS: Record<string, string> = {
    EarthToVenusJunction: "node:junction_venus_earth", VenusToMercuryJunction: "node:junction_mercury_venus",
    EarthToMarsJunction: "node:junction_earth_mars", MarsToPhobosJunction: "node:junction_mars_phobos",
    MarsToCeresJunction: "node:junction_mars_ceres", CeresToJupiterJunction: "node:junction_ceres_jupiter",
    JupiterToEuropaJunction: "node:junction_jupiter_europa", JupiterToSaturnJunction: "node:junction_europa_saturn",
    SaturnToUranusJunction: "node:junction_saturn_uranus", UranusToNeptuneJunction: "node:junction_uranus_neptune",
    NeptuneToPlutoJunction: "node:junction_neptune_pluto", PlutoToErisJunction: "node:junction_pluto_sedna",
    ErisToSednaJunction: "node:junction_sedna_eris",
    CetusHub4: "node:hub/earth/cetus", EarthHUB: "node:hub/earth/strata-relay", IronwakeHUB3: "node:hub/earth/iron-wake",
    SolarisUnitedHub1: "node:hub/venus/fortuna", NokkoColony: "node:mr/venus/deepmines",
    MercuryHUB: "node:hub/mercury/larunda-relay", DeimosHub: "node:hub/deimos/necralisk",
    EntratiLabHub: "node:hub/deimos/sanctum-anatomica", TradeHUB1: "node:hub/mars/maroos-bazaar",
    SaturnHUB: "node:hub/saturn/kronia-relay", PlutoHUB: "node:hub/pluto/orcus-relay",
    ZarimanHub: "node:hub/zariman/chrysalith", SolNode234: "node:hub/zariman/dormizone",
    JadeShadows2HUB: "node:hub/uranus-proxima/pontis-tower", "1999Hub": "node:hub/hollvania/central-mall",
    EventNode763: "node:mr/neptune/the-index-endurance",
    SolNode236: "node:duviri/experience", SolNode237: "node:duviri/lone_story", SolNode238: "node:mr/duviri/the-circuit",
    SolNode701: "node:mr/eris/jordas-golem", SolNode705: "node:mr/eris/mutalist-alad-v",
    SolNode720: "node:mr/deimos/testudo", SolNode723: "node:mr/uranus/brutus",
    SolNode761: "node:mr/neptune/the-index-endurance-low-risk", SolNode762: "node:mr/neptune/the-index-endurance-medium-risk",
    SolNode763: "node:mr/neptune/the-index-endurance-high-risk", SolNode801: "node:mr/sanctuary/sanctuary-onslaught",
    SolNode802: "node:mr/sanctuary/elite-sanctuary-onslaught", CrewBattleNode556: "node:mr/earth/free-flight",
    CrewBattleNode560: "node:mr/uranus-proxima/the-kuva-wytch", CrewBattleNode561: "node:mr/uranus-proxima/scorias-angel",
    // Preserve acquisition and persistence IDs when display labels differ from the export or table name.
    SolNode850: "node:mr/hollvania/legacyte-harvest",
    SolNode851: "node:mr/hollvania/hell-scrub-scaldra",
    SolNode852: "node:mr/hollvania/hell-scrub-techrot",
    SolNode853: "node:mr/hollvania/exterminate-scaldra",
    SolNode854: "node:mr/hollvania/exterminate-techrot",
    SolNode855: "node:mr/hollvania/faceoff-squad-vs-squad",
    SolNode856: "node:mr/hollvania/assassinate-h-09-tank",
    SolNode857: "node:mr/hollvania/faceoff-single-squad",
    SolNode858: "node:mr/hollvania/solstice-square",
    SolNode250: "node:mr/dark-refractory-deimos/recall-hunhullus",
    SolNode251: "node:mr/dark-refractory-deimos/recall-dactolyst",
    SolNode252: "node:mr/dark-refractory-deimos/recall-vanguard",
    SolNode253: "node:mr/dark-refractory-deimos/descend",
    SolNode254: "node:mr/dark-refractory-deimos/descend-from-maries-sanctuary",
    SolNode255: "node:mr/dark-refractory-deimos/descend-from-lyons-sanctuary",
    SolNode256: "node:mr/dark-refractory-deimos/roathes-oblivion",
    SolNode257: "node:mr/dark-refractory-deimos/the-guilty",
};

const ADDITIONAL_LAYOUT_NODE_IDS: Readonly<Record<string, readonly string[]>> = {
    "planet:earth": ["node:hub/earth/yuvan-peak"],
    "region:duviri": ["node:duviri/isleweaver"],
    "region:dark_refractory_deimos": ["node:hub/dark-refractory-deimos/la-cathedrale"],
};

const PERITA_OASIS_ID = "node:hub/perita/world-seeder-oasis";
const PERITA_MISSION_IDS = [...PERITA_GARNET_PRECEDING_NODES, "node:mr/perita/garnet"] as const;
const PERITA_REQUIREMENTS_BY_NODE_ID = new Map<string, readonly string[]>([
    [PERITA_OASIS_ID, [PERITA_MISSION_IDS[0]]],
]);
for (let i = 1; i < PERITA_MISSION_IDS.length; i++) {
    PERITA_REQUIREMENTS_BY_NODE_ID.set(
        PERITA_MISSION_IDS[i]!,
        i === PERITA_MISSION_IDS.length - 1 ? PERITA_GARNET_PRECEDING_NODES : [PERITA_MISSION_IDS[i - 1]!],
    );
}

const QUEST_SCRIPT_EDGES: ReadonlyArray<readonly [string, string]> = [
    ["SolNode63", "SolNode26"], // Mantle -> Lith
    ["SolNode26", "SolNode59"], // Lith -> Eurasia
    ["SolNode107", "SolNode66"], // Venera -> Unda
    ["SolNode710", "CeresToJupiterJunction"], // Formido -> Jupiter Junction
    ["SolNode167", "ErisToSednaJunction"], // Oestrus -> Sedna Junction
];

const CACHE_TAGS = new Set([
    "SolNode28", "SolNode61", "SolNode75", "SolNode65", "SolNode710", "SolNode141", "SolNode135",
    "SolNode88", "SolNode121", "SolNode82", "SolNode98", "SolNode56", "SolNode184", "SolNode175",
    "SolNode300", "SolNode746",
]);

function slug(value: string): string {
    return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function nodeIdForTag(tag: string, record: ExportRegionRecord): string {
    const special = SPECIAL_TAG_NODE_IDS[tag];
    if (special) return special;
    const system = SYSTEM_TO_PLANET[record.systemName];
    if (!system) return `node:mr/${slug(record.systemName)}/${slug(record.name)}`;
    const region = system.replace(/^planet:/, "").replace(/^region:/, "");
    let prefix = region.replace(/_/g, "-");
    if (system === "region:veil_proxima") prefix = "veil";
    else if (system === "region:uranus_proxima") prefix = "uranus-proxima";
    else if (system.endsWith("_proxima")) prefix = region.replace(/_proxima$/, "");
    else if (system === "region:sanctuary") prefix = "sanctuary";
    const result = `node:mr/${prefix}/${slug(record.name)}`;
    return CACHE_TAGS.has(tag) ? `${result}-(caches)` : result;
}

const tagToNodeId = new Map<string, string>();
const nodeIdToTag: Record<string, string> = {};
for (const [tag, record] of Object.entries(EXPORT_REGIONS)) {
    const nodeId = nodeIdForTag(tag, record);
    tagToNodeId.set(tag, nodeId);
    nodeIdToTag[nodeId] = tag;
}

export const AUTHORITATIVE_TAG_BY_NODE_ID: Readonly<Record<string, string>> = nodeIdToTag;

type Pt = { x: number; y: number };
type GraphNode = { id: string; edges: string[] };

function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
    const cross = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const d1 = cross(c, d, a), d2 = cross(c, d, b);
    const d3 = cross(a, b, c), d4 = cross(a, b, d);
    return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6))
        && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

function countCrossings(nodes: GraphNode[], posMap: Map<string, Pt>): number {
    const edges: Array<[string, string]> = [];
    const seen = new Set<string>();
    for (const n of nodes) {
        for (const t of n.edges) {
            if (!posMap.has(t)) continue;
            const k = n.id < t ? `${n.id}|${t}` : `${t}|${n.id}`;
            if (seen.has(k)) continue;
            seen.add(k);
            edges.push([n.id, t]);
        }
    }
    let c = 0;
    for (let i = 0; i < edges.length; i++) {
        for (let j = i + 1; j < edges.length; j++) {
            const [a, b] = edges[i]!, [d, e] = edges[j]!;
            if (a === d || a === e || b === d || b === e) continue;
            if (segmentsIntersect(posMap.get(a)!, posMap.get(b)!, posMap.get(d)!, posMap.get(e)!)) c++;
        }
    }
    return c;
}

function computePlanarUnitLayout(planetId: string, nodes: GraphNode[]): Map<string, Pt> {
    const pos = new Map<string, Pt>();
    if (planetId === "region:zariman") {
        const chrysalith = nodes.find((n) => n.id === "node:hub/zariman/chrysalith");
        const dormizone = nodes.find((n) => n.id === "node:hub/zariman/dormizone");
        const missions = nodes.filter((n) => n.id !== chrysalith?.id && n.id !== dormizone?.id).sort((a, b) => a.id.localeCompare(b.id));
        if (chrysalith) pos.set(chrysalith.id, { x: 0, y: 0 });
        const ring = [...missions, ...(dormizone ? [dormizone] : [])];
        ring.forEach((n, i) => {
            const ang = -Math.PI / 2 + (i * Math.PI * 2) / ring.length;
            pos.set(n.id, { x: Number((Math.cos(ang) * 0.56).toFixed(3)), y: Number((Math.sin(ang) * 0.56).toFixed(3)) });
        });
        return pos;
    }
    if (planetId === "region:void") {
        const branches = [
            ["node:mr/void/teshub", "node:mr/void/hepit", "node:mr/void/taranis"],
            ["node:mr/void/tiwaz", "node:mr/void/stribog", "node:mr/void/ani"],
            ["node:mr/void/ukko", "node:mr/void/oxomoco", "node:mr/void/belenus"],
            ["node:mr/void/aten", "node:mr/void/marduk", "node:mr/void/mithra", "node:mr/void/mot"],
        ];
        const ys = [-0.54, -0.18, 0.18, 0.54];
        branches.forEach((row, r) => {
            const xs = row.length === 4 ? [-0.54, -0.18, 0.18, 0.54] : [-0.42, 0, 0.42];
            row.forEach((id, c) => pos.set(id, { x: xs[c]!, y: ys[r]! }));
        });
        return pos;
    }

    const idSet = new Set(nodes.map((n) => n.id));
    const adjOut = new Map(nodes.map((n) => [n.id, n.edges.filter((t) => idSet.has(t))]));
    const adjIn = new Map(nodes.map((n) => [n.id, [] as string[]]));
    for (const n of nodes) for (const t of adjOut.get(n.id)!) adjIn.get(t)!.push(n.id);
    const isIsolated = (id: string) => adjOut.get(id)!.length === 0 && adjIn.get(id)!.length === 0;
    const connected = nodes.filter((n) => !isIsolated(n.id));
    const isolated = nodes.filter((n) => isIsolated(n.id)).sort((a, b) => a.id.localeCompare(b.id));

    if (connected.length === 0) {
        const cols = Math.min(4, Math.ceil(Math.sqrt(isolated.length * 1.3)));
        const rows = Math.ceil(isolated.length / cols);
        isolated.forEach((n, i) => {
            const r = Math.floor(i / cols), c = i % cols;
            const rowCount = r === rows - 1 ? isolated.length - r * cols : cols;
            const dx = rowCount === 1 ? 0 : (c - (rowCount - 1) / 2) * 0.40;
            const dy = rows === 1 ? 0 : (r - (rows - 1) / 2) * 0.36;
            pos.set(n.id, { x: Number(dx.toFixed(3)), y: Number(dy.toFixed(3)) });
        });
        return pos;
    }

    const entrySet = PLANET_ENTRY_NODE_IDS[planetId];
    const seeds = connected.filter((n) => (entrySet ? entrySet.has(n.id) : adjIn.get(n.id)!.length === 0)).map((n) => n.id);
    for (const n of connected) if (adjIn.get(n.id)!.length === 0 && !seeds.includes(n.id)) seeds.push(n.id);
    if (seeds.length === 0) seeds.push(connected[0]!.id);

    const depth = new Map<string, number>();
    const q: string[] = [];
    for (const s of seeds) { depth.set(s, 0); q.push(s); }
    while (q.length > 0) {
        const cur = q.shift()!;
        const d = depth.get(cur)!;
        for (const nxt of adjOut.get(cur)!) {
            if (!depth.has(nxt)) { depth.set(nxt, d + 1); q.push(nxt); }
        }
    }
    for (const n of connected) if (!depth.has(n.id)) depth.set(n.id, 0);

    const layers = new Map<number, string[]>();
    let maxD = 0;
    for (const n of connected) {
        const d = depth.get(n.id)!;
        maxD = Math.max(maxD, d);
        const arr = layers.get(d) ?? [];
        arr.push(n.id);
        layers.set(d, arr);
    }

    if (maxD >= 6 && [...layers.values()].every((a) => a.length === 1) && isolated.length === 0) {
        const ordered: string[] = [];
        for (let d = 0; d <= maxD; d++) ordered.push(layers.get(d)![0]!);
        const topCount = Math.ceil(ordered.length / 2);
        const botCount = ordered.length - topCount;
        ordered.forEach((id, idx) => {
            if (idx < topCount) {
                const x = topCount === 1 ? 0 : -0.56 + (idx / (topCount - 1)) * 1.12;
                pos.set(id, { x: Number(x.toFixed(3)), y: -0.28 });
            } else {
                const bi = idx - topCount;
                const x = botCount === 1 ? 0 : 0.56 - (bi / (botCount - 1)) * 1.12;
                pos.set(id, { x: Number(x.toFixed(3)), y: 0.28 });
            }
        });
        return pos;
    }

    const order = new Map<string, number>();
    let tick = 0;
    const visited = new Set<string>();
    const dfs = (u: string) => {
        if (visited.has(u)) return;
        visited.add(u);
        order.set(u, tick++);
        for (const v of adjOut.get(u)!) dfs(v);
    };
    for (const s of seeds) dfs(s);
    for (const n of connected) dfs(n.id);
    for (const arr of layers.values()) arr.sort((a, b) => order.get(a)! - order.get(b)!);

    const placeAll = () => {
        const xSpan = maxD === 0 ? 0 : 1.32;
        for (let d = 0; d <= maxD; d++) {
            const arr = layers.get(d) ?? [];
            const x = maxD === 0 ? 0 : -0.66 + (d / maxD) * xSpan;
            const maxChord = Math.sqrt(Math.max(0.04, 0.74 * 0.74 - x * x));
            const n = arr.length;
            arr.forEach((id, i) => {
                const y = n === 1 ? 0 : ((i / (n - 1)) * 2 - 1) * Math.min(maxChord, Math.max(0.28, (n - 1) * 0.17));
                pos.set(id, { x, y });
            });
        }
    };
    placeAll();

    for (let pass = 0; pass < 10; pass++) {
        let improved = false;
        for (let d = 0; d <= maxD; d++) {
            const arr = layers.get(d) ?? [];
            for (let i = 0; i < arr.length; i++) {
                for (let j = i + 1; j < arr.length; j++) {
                    const before = countCrossings(connected, pos);
                    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
                    placeAll();
                    const after = countCrossings(connected, pos);
                    if (after < before) improved = true;
                    else {
                        [arr[i], arr[j]] = [arr[j]!, arr[i]!];
                        placeAll();
                    }
                }
            }
        }
        if (!improved) break;
    }

    for (let pass = 0; pass < 4; pass++) {
        let improved = false;
        const cIds = connected.map((n) => n.id);
        for (let i = 0; i < cIds.length; i++) {
            for (let j = i + 1; j < cIds.length; j++) {
                const a = cIds[i]!, b = cIds[j]!;
                if (Math.abs(depth.get(a)! - depth.get(b)!) > 1) continue;
                const before = countCrossings(connected, pos);
                if (before === 0) break;
                const pa = pos.get(a)!, pb = pos.get(b)!;
                pos.set(a, pb); pos.set(b, pa);
                const after = countCrossings(connected, pos);
                if (after < before) improved = true;
                else { pos.set(a, pa); pos.set(b, pb); }
            }
        }
        if (!improved) break;
    }

    isolated.forEach((n, i) => {
        const sign = i % 2 === 0 ? -1 : 1;
        const k = Math.floor(i / 2);
        const x = (k - (Math.ceil(isolated.length / 2) - 1) / 2) * 0.42;
        pos.set(n.id, { x, y: sign * 0.62 });
    });

    const allIds = [...pos.keys()];
    for (let iter = 0; iter < 200; iter++) {
        for (let i = 0; i < allIds.length; i++) {
            for (let j = i + 1; j < allIds.length; j++) {
                const p1 = pos.get(allIds[i]!)!, p2 = pos.get(allIds[j]!)!;
                let dx = p2.x - p1.x, dy = p2.y - p1.y;
                let dist = Math.hypot(dx, dy);
                if (dist < 1e-4) { dx = 0.01; dy = 0.01; dist = Math.hypot(dx, dy); }
                const target = 0.275;
                if (dist < target) {
                    const push = (target - dist) * 0.52;
                    const ux = dx / dist, uy = dy / dist;
                    p1.x -= ux * push; p1.y -= uy * push;
                    p2.x += ux * push; p2.y += uy * push;
                }
            }
        }
        for (const id of allIds) {
            const p = pos.get(id)!;
            const r = Math.hypot(p.x, p.y);
            if (r > 0.76) {
                p.x = (p.x / r) * 0.76;
                p.y = (p.y / r) * 0.76;
            }
        }
    }
    for (const [id, p] of pos) pos.set(id, { x: Number(p.x.toFixed(3)), y: Number(p.y.toFixed(3)) });
    return pos;
}

function placeTauNodes(out: Record<string, StarChartNodeTopology>) {
    // Fornax routes are directional *travel*, not completion prerequisites.
    Object.values(FORNAX_HUBS).forEach(({ id }, index) => {
        const pos = index === 2 ? { x: 0, y: 0.72 } : { x: index === 0 ? -0.72 : 0.72, y: -0.46 };
        out[id] = { pos, edges: [] };
    });
    FORNAX_ROUTE_LIST.forEach(({ id }, index) => {
        const pos = { x: (index % 4 - 1.5) * 0.32, y: Math.floor(index / 4) * 0.32 - 0.42 };
        out[id] = { pos, edges: [] };
    });
    out["node:hub/tau/natahgasa"] = { pos: { x: 0, y: 0 }, edges: [] };

    // Hotfix 45.0.2: Olivine unlocks both the hub and Ooid; a hub visit is not required.
    // https://forums.warframe.com/topic/1535935-tau-hotfix-4502/
    out[PERITA_OASIS_ID] = { pos: { x: 0, y: -0.2 }, edges: [] };
    PERITA_MISSION_IDS.forEach((id, index) => {
        const angle = Math.PI * index / (PERITA_MISSION_IDS.length - 1);
        const pos = { x: -0.66 * Math.cos(angle), y: 0.66 * Math.sin(angle) - 0.15 };
        const next = PERITA_MISSION_IDS[index + 1];
        out[id] = { pos, edges: index === 0 ? [PERITA_OASIS_ID, PERITA_MISSION_IDS[1]] : next ? [next] : [] };
    });
}

/** ExportRegions progression and curated realm layouts on stable catalog node IDs. */
export const STAR_CHART_NODE_TOPOLOGY: Record<string, StarChartNodeTopology> = (() => {
    const grouped = new Map<string, Array<[string, ExportRegionRecord]>>();
    for (const [tag, record] of Object.entries(EXPORT_REGIONS)) {
        const planetId = SYSTEM_TO_PLANET[record.systemName];
        // Onslaught is hidden on Origin's map but selectable in its own Sanctuary view.
        if (!planetId || (record.hidden === true && planetId !== "region:sanctuary")) continue;
        const list = grouped.get(planetId) ?? [];
        list.push([tag, record]);
        grouped.set(planetId, list);
    }

    const edgesById = new Map<string, string[]>();
    const idsByPlanet = new Map<string, string[]>();
    for (const [planetId, entries] of grouped.entries()) {
        entries.sort(([a], [b]) => a.localeCompare(b));
        const ids = new Set(entries.map(([tag]) => tagToNodeId.get(tag)!));
        idsByPlanet.set(planetId, [...ids]);
        for (const [tag, record] of entries) {
            const nodeId = tagToNodeId.get(tag)!;
            const edges = record.nextNodes
                .map((next) => tagToNodeId.get(next))
                .filter((next): next is string => typeof next === "string" && ids.has(next));
            edgesById.set(nodeId, [...new Set(edges)]);
        }
    }

    for (const [sourceTag, targetTag] of QUEST_SCRIPT_EDGES) {
        const sourceId = tagToNodeId.get(sourceTag);
        const targetId = tagToNodeId.get(targetTag);
        if (!sourceId || !targetId) continue;
        const edges = edgesById.get(sourceId);
        if (edges && !edges.includes(targetId)) edges.push(targetId);
    }

    for (const [planetId, ids] of Object.entries(ADDITIONAL_LAYOUT_NODE_IDS)) {
        const existing = idsByPlanet.get(planetId);
        if (existing) existing.push(...ids);
        else idsByPlanet.set(planetId, [...ids]);
    }

    const out: Record<string, StarChartNodeTopology> = {};
    for (const [planetId, ids] of idsByPlanet.entries()) {
        const graphNodes = ids.map((id) => ({ id, edges: edgesById.get(id) ?? [] }));
        const posMap = computePlanarUnitLayout(planetId, graphNodes);
        for (const gn of graphNodes) {
            out[gn.id] = { pos: posMap.get(gn.id)!, edges: gn.edges };
        }
    }
    placeTauNodes(out);
    return out;
})();

/** Derive locks using explicit authoritative entry sets; completed nodes always open. */
export function deriveStarChartNodeLockState(
    nodes: ReadonlyArray<{ id: string; edges?: ReadonlyArray<string> }>,
    completed: Readonly<Record<string, boolean | undefined>> = {},
    entryNodeIds?: ReadonlySet<string>,
): StarChartNodeLockState {
    const ids = new Set(nodes.map((node) => String(node.id)));
    if (ids.size === 0) return {};
    const neighbors = new Map<string, Set<string>>();
    let hasTopology = false;
    for (const node of nodes) {
        const id = String(node.id);
        const own = neighbors.get(id) ?? new Set<string>();
        for (const target of node.edges ?? []) {
            if (!ids.has(target)) continue;
            hasTopology = true;
            own.add(target);
            const targetSet = neighbors.get(target) ?? new Set<string>();
            targetSet.add(id);
            neighbors.set(target, targetSet);
        }
        neighbors.set(id, own);
    }
    let entries = entryNodeIds;
    if (!entries && hasTopology) {
        const roots = new Set(ids);
        for (const node of nodes) {
            for (const target of node.edges ?? []) roots.delete(target);
        }
        entries = roots;
    }
    return Object.fromEntries([...ids].map((id) => {
        if (completed[id] === true) return [id, false];
        const peritaRequirements = PERITA_REQUIREMENTS_BY_NODE_ID.get(id);
        if (peritaRequirements) return [id, !peritaRequirements.every((required) => completed[required] === true)];
        if (!hasTopology || entries?.has(id)) return [id, false];
        for (const neighbor of neighbors.get(id) ?? []) {
            if (completed[neighbor] === true) return [id, false];
        }
        return [id, true];
    }));
}

export function isStarChartNodeLocked(
    nodeId: string,
    nodes: ReadonlyArray<{ id: string; edges?: ReadonlyArray<string> }>,
    completed: Readonly<Record<string, boolean | undefined>> = {},
    entryNodeIds?: ReadonlySet<string>,
): boolean {
    return deriveStarChartNodeLockState(nodes, completed, entryNodeIds)[nodeId] === true;
}
