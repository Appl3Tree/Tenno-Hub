/**
 * Progression-oriented per-planet and Proxima node layouts in unit-disk space
 * ([-0.86, 0.86]) with mission-chain edges for all 19 Origin System bodies
 * and all 7 Railjack Proxima regions.
 *
 * Provenance & scope:
 * - DE's Public Export (`Node.json`) and drop tables (`missionRewards.json`)
 *   do not publish 2D screen-space coordinates or node adjacency lists.
 * - These coordinates and edges are curated progression-oriented layouts
 *   (entry → mission chain → boss/junction/Dark Sector/hub branches, including
 *   the 4 Void branches and Deimos Sanctum Anatomica cluster) rather than
 *   pixel-exact exports of DE's in-game 3D planet meshes.
 * - Integrity (valid node IDs, same-planet edges, bounds, coverage) is
 *   enforced by `starChartTopology.test.ts`.
 */

export type StarChartNodeTopology = {
    pos: { x: number; y: number };
    edges: string[];
};

export type StarChartNodeLockState = Record<string, boolean>;

/**
 * Derive node locks from the curated topology instead of treating every node
 * on an unlocked planet as immediately available. A node is available when it
 * is an entry node (no incoming topology edge), completed, or adjacent to a
 * completed node. If a catalog slice has no topology at all we fail open so a
 * missing layout can never make progression impossible.
 */
export function deriveStarChartNodeLockState(
    nodes: ReadonlyArray<{ id: string; edges?: ReadonlyArray<string> }>,
    completed: Readonly<Record<string, boolean | undefined>> = {},
): StarChartNodeLockState {
    const ids = new Set(nodes.map((node) => String(node.id)));
    if (ids.size === 0) return {};

    const incoming = new Set<string>();
    const neighbors = new Map<string, Set<string>>();
    let hasTopology = false;

    for (const node of nodes) {
        const id = String(node.id);
        const linked = new Set<string>();
        for (const edge of node.edges ?? []) {
            const target = String(edge);
            if (!ids.has(target)) continue;
            hasTopology = true;
            linked.add(target);
            incoming.add(target);
            const targetNeighbors = neighbors.get(target) ?? new Set<string>();
            targetNeighbors.add(id);
            neighbors.set(target, targetNeighbors);
        }
        const ownNeighbors = neighbors.get(id) ?? new Set<string>();
        for (const target of linked) ownNeighbors.add(target);
        neighbors.set(id, ownNeighbors);
    }

    if (!hasTopology) return Object.fromEntries([...ids].map((id) => [id, false]));

    const entries = new Set([...ids].filter((id) => !incoming.has(id)));
    return Object.fromEntries([...ids].map((id) => {
        const isCompleted = completed[id] === true;
        const adjacentToCompleted = [...(neighbors.get(id) ?? [])].some((neighbor) => completed[neighbor] === true);
        return [id, !(isCompleted || entries.has(id) || adjacentToCompleted)];
    }));
}

export function isStarChartNodeLocked(
    nodeId: string,
    nodes: ReadonlyArray<{ id: string; edges?: ReadonlyArray<string> }>,
    completed: Readonly<Record<string, boolean | undefined>> = {},
): boolean {
    return deriveStarChartNodeLockState(nodes, completed)[nodeId] === true;
}

export const STAR_CHART_NODE_TOPOLOGY: Record<string, StarChartNodeTopology> = {
    // ── Earth ──────────────────────────────────────────────────────────────────
    "node:mr/earth/e-prime": {
        pos: { x: -0.68, y: -0.20 },
        edges: ["node:mr/earth/mariana", "node:hub/earth/cetus"],
    },
    "node:mr/earth/mariana": {
        pos: { x: -0.50, y: -0.44 },
        edges: ["node:mr/earth/mantle"],
    },
    "node:mr/earth/mantle": {
        pos: { x: -0.18, y: -0.56 },
        edges: ["node:mr/earth/gaia"],
    },
    "node:mr/earth/gaia": {
        pos: { x: 0.16, y: -0.52 },
        edges: ["node:mr/earth/pacific"],
    },
    "node:mr/earth/pacific": {
        pos: { x: 0.44, y: -0.34 },
        edges: ["node:mr/earth/cambria", "node:junction_earth_mars"],
    },
    "node:mr/earth/cambria": {
        pos: { x: 0.68, y: -0.14 },
        edges: [],
    },
    "node:junction_earth_mars": {
        pos: { x: 0.62, y: -0.54 },
        edges: [],
    },
    "node:hub/earth/cetus": {
        pos: { x: -0.48, y: 0.18 },
        edges: ["node:mr/earth/plains-of-eidolon", "node:mr/earth/everest", "node:mr/earth/sayas-visions"],
    },
    "node:mr/earth/plains-of-eidolon": {
        pos: { x: -0.74, y: 0.34 },
        edges: ["node:hub/earth/cetus"],
    },
    "node:mr/earth/sayas-visions": {
        pos: { x: -0.46, y: 0.52 },
        edges: [],
    },
    "node:mr/earth/everest": {
        pos: { x: -0.12, y: 0.24 },
        edges: ["node:mr/earth/eurasia", "node:mr/earth/tikal", "node:mr/earth/oro"],
    },
    "node:mr/earth/tikal": {
        pos: { x: -0.14, y: 0.62 },
        edges: [],
    },
    "node:mr/earth/oro": {
        pos: { x: -0.06, y: -0.12 },
        edges: [],
    },
    "node:mr/earth/eurasia": {
        pos: { x: 0.22, y: 0.26 },
        edges: ["node:mr/earth/lith", "node:mr/earth/erpo"],
    },
    "node:mr/earth/erpo": {
        pos: { x: 0.28, y: -0.06 },
        edges: [],
    },
    "node:mr/earth/lith": {
        pos: { x: 0.48, y: 0.44 },
        edges: ["node:junction_venus_earth", "node:mr/earth/coba"],
    },
    "node:mr/earth/coba": {
        pos: { x: 0.26, y: 0.68 },
        edges: [],
    },
    "node:junction_venus_earth": {
        pos: { x: 0.68, y: 0.28 },
        edges: [],
    },
    "node:hub/earth/strata-relay": {
        pos: { x: -0.14, y: -0.78 },
        edges: [],
    },

    // ── Venus ──────────────────────────────────────────────────────────────────
    "node:mr/venus/e-gate": {
        pos: { x: -0.70, y: -0.12 },
        edges: ["node:hub/venus/fortuna", "node:mr/venus/kiliken", "node:mr/venus/linea"],
    },
    "node:hub/venus/fortuna": {
        pos: { x: -0.52, y: 0.34 },
        edges: ["node:mr/venus/orb-vallis"],
    },
    "node:mr/venus/orb-vallis": {
        pos: { x: -0.74, y: 0.54 },
        edges: ["node:hub/venus/fortuna"],
    },
    "node:mr/venus/kiliken": {
        pos: { x: -0.34, y: -0.38 },
        edges: ["node:mr/venus/aphrodite", "node:mr/venus/tessera"],
    },
    "node:mr/venus/aphrodite": {
        pos: { x: 0.02, y: -0.52 },
        edges: ["node:mr/venus/unda"],
    },
    "node:mr/venus/unda": {
        pos: { x: 0.38, y: -0.44 },
        edges: ["node:mr/venus/fossa"],
    },
    "node:mr/venus/fossa": {
        pos: { x: 0.62, y: -0.16 },
        edges: ["node:junction_mercury_venus"],
    },
    "node:junction_mercury_venus": {
        pos: { x: 0.74, y: 0.18 },
        edges: [],
    },
    "node:mr/venus/linea": {
        pos: { x: -0.22, y: 0.26 },
        edges: ["node:mr/venus/venera", "node:mr/venus/romula"],
    },
    "node:mr/venus/venera": {
        pos: { x: 0.14, y: 0.24 },
        edges: ["node:mr/venus/cytherean"],
    },
    "node:mr/venus/cytherean": {
        pos: { x: 0.46, y: 0.42 },
        edges: ["node:mr/venus/malva"],
    },
    "node:mr/venus/tessera": {
        pos: { x: -0.02, y: -0.08 },
        edges: ["node:mr/venus/v-prime", "node:mr/venus/montes"],
    },
    "node:mr/venus/v-prime": {
        pos: { x: 0.32, y: 0.04 },
        edges: [],
    },
    "node:mr/venus/montes": {
        pos: { x: 0.24, y: -0.26 },
        edges: [],
    },
    "node:mr/venus/romula": {
        pos: { x: -0.16, y: 0.62 },
        edges: [],
    },
    "node:mr/venus/malva": {
        pos: { x: 0.24, y: 0.68 },
        edges: [],
    },
    "node:hub/venus/vesper-relay": {
        pos: { x: -0.46, y: -0.66 },
        edges: [],
    },

    // ── Mercury ────────────────────────────────────────────────────────────────
    "node:mr/mercury/m-prime": {
        pos: { x: -0.68, y: 0.10 },
        edges: ["node:mr/mercury/lares", "node:mr/mercury/apollodorus"],
    },
    "node:mr/mercury/lares": {
        pos: { x: -0.38, y: -0.24 },
        edges: ["node:mr/mercury/caloris", "node:mr/mercury/odin"],
    },
    "node:mr/mercury/caloris": {
        pos: { x: -0.02, y: -0.38 },
        edges: ["node:mr/mercury/elion"],
    },
    "node:mr/mercury/elion": {
        pos: { x: 0.34, y: -0.32 },
        edges: ["node:mr/mercury/suisei", "node:mr/mercury/boethius"],
    },
    "node:mr/mercury/suisei": {
        pos: { x: 0.56, y: -0.02 },
        edges: ["node:mr/mercury/pantheon"],
    },
    "node:mr/mercury/pantheon": {
        pos: { x: 0.42, y: 0.34 },
        edges: ["node:mr/mercury/tolstoj"],
    },
    "node:mr/mercury/tolstoj": {
        pos: { x: 0.08, y: 0.54 },
        edges: [],
    },
    "node:mr/mercury/apollodorus": {
        pos: { x: -0.38, y: 0.46 },
        edges: [],
    },
    "node:mr/mercury/odin": {
        pos: { x: -0.44, y: -0.60 },
        edges: [],
    },
    "node:mr/mercury/boethius": {
        pos: { x: 0.20, y: 0.06 },
        edges: [],
    },
    "node:hub/mercury/larunda-relay": {
        pos: { x: -0.02, y: -0.74 },
        edges: [],
    },

    // ── Mars ───────────────────────────────────────────────────────────────────
    "node:mr/mars/hellas": {
        pos: { x: -0.70, y: 0.12 },
        edges: ["node:mr/mars/spear", "node:mr/mars/olympus"],
    },
    "node:mr/mars/spear": {
        pos: { x: -0.46, y: -0.22 },
        edges: ["node:mr/mars/martialis", "node:mr/mars/tyana-pass"],
    },
    "node:mr/mars/martialis": {
        pos: { x: -0.18, y: -0.42 },
        edges: ["node:mr/mars/ares"],
    },
    "node:mr/mars/ares": {
        pos: { x: 0.14, y: -0.42 },
        edges: ["node:mr/mars/tharsis", "node:mr/mars/alator"],
    },
    "node:mr/mars/alator": {
        pos: { x: 0.46, y: -0.56 },
        edges: ["node:junction_mars_phobos"],
    },
    "node:junction_mars_phobos": {
        pos: { x: 0.72, y: -0.38 },
        edges: [],
    },
    "node:mr/mars/tharsis": {
        pos: { x: 0.22, y: -0.08 },
        edges: ["node:mr/mars/ara", "node:mr/mars/syrtis"],
    },
    "node:mr/mars/ara": {
        pos: { x: 0.48, y: 0.12 },
        edges: ["node:mr/mars/war"],
    },
    "node:mr/mars/war": {
        pos: { x: 0.64, y: 0.42 },
        edges: ["node:junction_mars_ceres"],
    },
    "node:junction_mars_ceres": {
        pos: { x: 0.34, y: 0.68 },
        edges: [],
    },
    "node:mr/mars/olympus": {
        pos: { x: -0.44, y: 0.42 },
        edges: ["node:mr/mars/arval", "node:mr/mars/kadesh"],
    },
    "node:mr/mars/arval": {
        pos: { x: -0.10, y: 0.46 },
        edges: ["node:mr/mars/augustus"],
    },
    "node:mr/mars/augustus": {
        pos: { x: -0.10, y: 0.12 },
        edges: ["node:mr/mars/vallis"],
    },
    "node:mr/mars/vallis": {
        pos: { x: 0.20, y: 0.28 },
        edges: ["node:mr/mars/ultor"],
    },
    "node:mr/mars/ultor": {
        pos: { x: 0.06, y: 0.68 },
        edges: ["node:mr/mars/wahiba"],
    },
    "node:mr/mars/kadesh": {
        pos: { x: -0.46, y: 0.70 },
        edges: [],
    },
    "node:mr/mars/wahiba": {
        pos: { x: -0.18, y: 0.76 },
        edges: [],
    },
    "node:mr/mars/syrtis": {
        pos: { x: 0.56, y: -0.16 },
        edges: [],
    },
    "node:mr/mars/tyana-pass": {
        pos: { x: -0.58, y: -0.56 },
        edges: [],
    },
    "node:hub/mars/maroos-bazaar": {
        pos: { x: -0.18, y: -0.74 },
        edges: [],
    },

    // ── Deimos ─────────────────────────────────────────────────────────────────
    "node:mr/deimos/horend": {
        pos: { x: -0.68, y: -0.10 },
        edges: ["node:mr/deimos/phlegyas", "node:hub/deimos/necralisk"],
    },
    "node:hub/deimos/necralisk": {
        pos: { x: -0.56, y: 0.34 },
        edges: ["node:mr/deimos/cambion-drift", "node:mr/deimos/effervo"],
    },
    "node:mr/deimos/cambion-drift": {
        pos: { x: -0.78, y: 0.56 },
        edges: ["node:hub/deimos/necralisk"],
    },
    "node:mr/deimos/phlegyas": {
        pos: { x: -0.38, y: -0.42 },
        edges: ["node:mr/deimos/dirus"],
    },
    "node:mr/deimos/dirus": {
        pos: { x: -0.02, y: -0.52 },
        edges: ["node:mr/deimos/hyf", "node:mr/deimos/terrorem"],
    },
    "node:mr/deimos/hyf": {
        pos: { x: 0.34, y: -0.44 },
        edges: ["node:mr/deimos/magnacidium"],
    },
    "node:mr/deimos/terrorem": {
        pos: { x: 0.10, y: -0.18 },
        edges: ["node:mr/deimos/magnacidium"],
    },
    "node:mr/deimos/magnacidium": {
        pos: { x: 0.56, y: -0.14 },
        edges: ["node:mr/deimos/exequias"],
    },
    "node:mr/deimos/exequias": {
        pos: { x: 0.66, y: 0.22 },
        edges: ["node:junction_ceres_jupiter"],
    },
    "node:junction_ceres_jupiter": {
        pos: { x: 0.72, y: 0.54 },
        edges: [],
    },
    // Sanctum Anatomica chain
    "node:mr/deimos/effervo": {
        pos: { x: -0.24, y: 0.24 },
        edges: ["node:mr/deimos/cambire", "node:mr/deimos/persto"],
    },
    "node:mr/deimos/cambire": {
        pos: { x: 0.08, y: 0.16 },
        edges: ["node:mr/deimos/munio", "node:mr/deimos/armatus"],
    },
    "node:mr/deimos/persto": {
        pos: { x: -0.20, y: 0.58 },
        edges: ["node:mr/deimos/nex"],
    },
    "node:mr/deimos/munio": {
        pos: { x: 0.36, y: 0.28 },
        edges: ["node:mr/deimos/testudo"],
    },
    "node:mr/deimos/nex": {
        pos: { x: 0.12, y: 0.62 },
        edges: [],
    },
    "node:mr/deimos/armatus": {
        pos: { x: 0.40, y: 0.60 },
        edges: [],
    },
    "node:mr/deimos/testudo": {
        pos: { x: 0.38, y: -0.06 },
        edges: [],
    },

    // ── Phobos ─────────────────────────────────────────────────────────────────
    "node:mr/phobos/roche": {
        pos: { x: -0.68, y: 0.04 },
        edges: ["node:mr/phobos/skyresh", "node:mr/phobos/memphis"],
    },
    "node:mr/phobos/skyresh": {
        pos: { x: -0.44, y: -0.32 },
        edges: ["node:mr/phobos/stickney"],
    },
    "node:mr/phobos/stickney": {
        pos: { x: -0.10, y: -0.50 },
        edges: ["node:mr/phobos/shklovsky"],
    },
    "node:mr/phobos/shklovsky": {
        pos: { x: 0.28, y: -0.46 },
        edges: ["node:mr/phobos/sharpless"],
    },
    "node:mr/phobos/sharpless": {
        pos: { x: 0.56, y: -0.18 },
        edges: ["node:mr/phobos/gulliver", "node:mr/phobos/kepler"],
    },
    "node:mr/phobos/gulliver": {
        pos: { x: 0.48, y: 0.22 },
        edges: ["node:mr/phobos/monolith"],
    },
    "node:mr/phobos/monolith": {
        pos: { x: 0.16, y: 0.48 },
        edges: ["node:mr/phobos/iliad"],
    },
    "node:mr/phobos/iliad": {
        pos: { x: -0.22, y: 0.58 },
        edges: ["node:mr/phobos/zeugma"],
    },
    "node:mr/phobos/kepler": {
        pos: { x: 0.14, y: -0.06 },
        edges: [],
    },
    "node:mr/phobos/memphis": {
        pos: { x: -0.52, y: 0.44 },
        edges: [],
    },
    "node:mr/phobos/zeugma": {
        pos: { x: -0.48, y: 0.72 },
        edges: [],
    },

    // ── Ceres ──────────────────────────────────────────────────────────────────
    "node:mr/ceres/pallas": {
        pos: { x: -0.68, y: -0.10 },
        edges: ["node:mr/ceres/bode", "node:mr/ceres/casta"],
    },
    "node:mr/ceres/bode": {
        pos: { x: -0.40, y: -0.44 },
        edges: ["node:mr/ceres/lex"],
    },
    "node:mr/ceres/lex": {
        pos: { x: -0.02, y: -0.56 },
        edges: ["node:mr/ceres/kiste"],
    },
    "node:mr/ceres/kiste": {
        pos: { x: 0.36, y: -0.42 },
        edges: ["node:mr/ceres/nuovo"],
    },
    "node:mr/ceres/nuovo": {
        pos: { x: 0.62, y: -0.08 },
        edges: ["node:mr/ceres/ludi"],
    },
    "node:mr/ceres/ludi": {
        pos: { x: 0.50, y: 0.34 },
        edges: ["node:mr/ceres/exta"],
    },
    "node:mr/ceres/exta": {
        pos: { x: 0.16, y: 0.56 },
        edges: ["node:mr/ceres/seimeni"],
    },
    "node:mr/ceres/casta": {
        pos: { x: -0.46, y: 0.30 },
        edges: ["node:mr/ceres/cinxia", "node:mr/ceres/gabii"],
    },
    "node:mr/ceres/cinxia": {
        pos: { x: -0.10, y: 0.24 },
        edges: ["node:mr/ceres/draco"],
    },
    "node:mr/ceres/draco": {
        pos: { x: 0.20, y: 0.10 },
        edges: [],
    },
    "node:mr/ceres/gabii": {
        pos: { x: -0.44, y: 0.64 },
        edges: [],
    },
    "node:mr/ceres/seimeni": {
        pos: { x: -0.14, y: 0.68 },
        edges: [],
    },

    // ── Jupiter ────────────────────────────────────────────────────────────────
    "node:mr/jupiter/metis": {
        pos: { x: -0.70, y: -0.12 },
        edges: ["node:mr/jupiter/ananke", "node:mr/jupiter/callisto"],
    },
    "node:mr/jupiter/ananke": {
        pos: { x: -0.46, y: -0.44 },
        edges: ["node:mr/jupiter/thebe"],
    },
    "node:mr/jupiter/thebe": {
        pos: { x: -0.12, y: -0.56 },
        edges: ["node:mr/jupiter/carme", "node:mr/jupiter/galilea"],
    },
    "node:mr/jupiter/carme": {
        pos: { x: 0.24, y: -0.48 },
        edges: ["node:mr/jupiter/amalthea"],
    },
    "node:mr/jupiter/amalthea": {
        pos: { x: 0.54, y: -0.24 },
        edges: ["node:mr/jupiter/io"],
    },
    "node:mr/jupiter/io": {
        pos: { x: 0.62, y: 0.14 },
        edges: ["node:mr/jupiter/elara"],
    },
    "node:mr/jupiter/elara": {
        pos: { x: 0.42, y: 0.48 },
        edges: ["node:mr/jupiter/themisto"],
    },
    "node:mr/jupiter/themisto": {
        pos: { x: 0.08, y: 0.58 },
        edges: ["node:junction_jupiter_europa", "node:mr/jupiter/the-ropalolyst"],
    },
    "node:junction_jupiter_europa": {
        pos: { x: 0.72, y: 0.46 },
        edges: [],
    },
    "node:mr/jupiter/callisto": {
        pos: { x: -0.44, y: 0.28 },
        edges: ["node:mr/jupiter/ganymede", "node:mr/jupiter/sinai"],
    },
    "node:mr/jupiter/ganymede": {
        pos: { x: -0.10, y: 0.18 },
        edges: ["node:mr/jupiter/cameria"],
    },
    "node:mr/jupiter/the-ropalolyst": {
        pos: { x: 0.20, y: 0.04 },
        edges: [],
    },
    "node:mr/jupiter/galilea": {
        pos: { x: -0.12, y: -0.18 },
        edges: [],
    },
    "node:mr/jupiter/sinai": {
        pos: { x: -0.46, y: 0.62 },
        edges: [],
    },
    "node:mr/jupiter/cameria": {
        pos: { x: -0.18, y: 0.66 },
        edges: [],
    },

    // ── Europa ─────────────────────────────────────────────────────────────────
    "node:mr/europa/morax": {
        pos: { x: -0.70, y: -0.08 },
        edges: ["node:mr/europa/baal", "node:mr/europa/paimon"],
    },
    "node:mr/europa/baal": {
        pos: { x: -0.46, y: -0.42 },
        edges: ["node:mr/europa/valefor"],
    },
    "node:mr/europa/valefor": {
        pos: { x: -0.12, y: -0.56 },
        edges: ["node:mr/europa/abaddon"],
    },
    "node:mr/europa/abaddon": {
        pos: { x: 0.24, y: -0.48 },
        edges: ["node:mr/europa/armaros"],
    },
    "node:mr/europa/armaros": {
        pos: { x: 0.54, y: -0.22 },
        edges: ["node:mr/europa/kokabiel"],
    },
    "node:mr/europa/kokabiel": {
        pos: { x: 0.62, y: 0.16 },
        edges: ["node:mr/europa/valac"],
    },
    "node:mr/europa/valac": {
        pos: { x: 0.40, y: 0.48 },
        edges: ["node:mr/europa/naamah"],
    },
    "node:mr/europa/naamah": {
        pos: { x: 0.06, y: 0.56 },
        edges: ["node:junction_europa_saturn"],
    },
    "node:junction_europa_saturn": {
        pos: { x: 0.72, y: 0.48 },
        edges: [],
    },
    "node:mr/europa/paimon": {
        pos: { x: -0.44, y: 0.30 },
        edges: ["node:mr/europa/ose", "node:mr/europa/larzac"],
    },
    "node:mr/europa/ose": {
        pos: { x: -0.12, y: 0.18 },
        edges: ["node:mr/europa/sorath"],
    },
    "node:mr/europa/sorath": {
        pos: { x: 0.20, y: 0.04 },
        edges: ["node:mr/europa/orias"],
    },
    "node:mr/europa/orias": {
        pos: { x: 0.16, y: -0.20 },
        edges: [],
    },
    "node:mr/europa/larzac": {
        pos: { x: -0.48, y: 0.62 },
        edges: [],
    },
    "node:mr/europa/cholistan": {
        pos: { x: -0.22, y: 0.68 },
        edges: [],
    },
    "node:hub/europa/leonov-relay": {
        pos: { x: -0.16, y: -0.24 },
        edges: [],
    },

    // ── Saturn ─────────────────────────────────────────────────────────────────
    "node:mr/saturn/cassini": {
        pos: { x: -0.70, y: -0.10 },
        edges: ["node:mr/saturn/enceladus", "node:mr/saturn/anthe"],
    },
    "node:mr/saturn/enceladus": {
        pos: { x: -0.48, y: -0.42 },
        edges: ["node:mr/saturn/titan"],
    },
    "node:mr/saturn/titan": {
        pos: { x: -0.14, y: -0.56 },
        edges: ["node:mr/saturn/helene", "node:mr/saturn/pandora"],
    },
    "node:mr/saturn/helene": {
        pos: { x: 0.22, y: -0.48 },
        edges: ["node:mr/saturn/keeler"],
    },
    "node:mr/saturn/keeler": {
        pos: { x: 0.52, y: -0.26 },
        edges: ["node:mr/saturn/telesto"],
    },
    "node:mr/saturn/telesto": {
        pos: { x: 0.62, y: 0.10 },
        edges: ["node:mr/saturn/dione"],
    },
    "node:mr/saturn/dione": {
        pos: { x: 0.44, y: 0.44 },
        edges: ["node:mr/saturn/numa"],
    },
    "node:mr/saturn/numa": {
        pos: { x: 0.12, y: 0.58 },
        edges: ["node:mr/saturn/tethys"],
    },
    "node:mr/saturn/tethys": {
        pos: { x: -0.24, y: 0.56 },
        edges: ["node:junction_saturn_uranus"],
    },
    "node:junction_saturn_uranus": {
        pos: { x: 0.72, y: 0.48 },
        edges: [],
    },
    "node:mr/saturn/anthe": {
        pos: { x: -0.44, y: 0.28 },
        edges: ["node:mr/saturn/rhea", "node:mr/saturn/caracol"],
    },
    "node:mr/saturn/rhea": {
        pos: { x: -0.06, y: 0.22 },
        edges: ["node:mr/saturn/piscinas"],
    },
    "node:mr/saturn/pandora": {
        pos: { x: 0.04, y: -0.16 },
        edges: [],
    },
    "node:mr/saturn/caracol": {
        pos: { x: -0.54, y: 0.62 },
        edges: [],
    },
    "node:mr/saturn/piscinas": {
        pos: { x: 0.26, y: 0.16 },
        edges: [],
    },
    "node:hub/saturn/kronia-relay": {
        pos: { x: -0.24, y: -0.18 },
        edges: [],
    },

    // ── Uranus ─────────────────────────────────────────────────────────────────
    "node:mr/uranus/sycorax": {
        pos: { x: -0.70, y: -0.12 },
        edges: ["node:mr/uranus/puck", "node:mr/uranus/brutus"],
    },
    "node:mr/uranus/puck": {
        pos: { x: -0.48, y: -0.44 },
        edges: ["node:mr/uranus/umbriel"],
    },
    "node:mr/uranus/umbriel": {
        pos: { x: -0.14, y: -0.58 },
        edges: ["node:mr/uranus/ariel", "node:mr/uranus/caelus"],
    },
    "node:mr/uranus/ariel": {
        pos: { x: 0.22, y: -0.50 },
        edges: ["node:mr/uranus/caliban"],
    },
    "node:mr/uranus/caliban": {
        pos: { x: 0.52, y: -0.26 },
        edges: ["node:mr/uranus/cressida"],
    },
    "node:mr/uranus/cressida": {
        pos: { x: 0.62, y: 0.12 },
        edges: ["node:mr/uranus/rosalind"],
    },
    "node:mr/uranus/rosalind": {
        pos: { x: 0.44, y: 0.46 },
        edges: ["node:mr/uranus/stephano"],
    },
    "node:mr/uranus/stephano": {
        pos: { x: 0.10, y: 0.58 },
        edges: ["node:mr/uranus/ophelia"],
    },
    "node:mr/uranus/ophelia": {
        pos: { x: -0.24, y: 0.52 },
        edges: ["node:mr/uranus/titania", "node:mr/uranus/assur"],
    },
    "node:mr/uranus/titania": {
        pos: { x: 0.24, y: 0.22 },
        edges: ["node:junction_uranus_neptune"],
    },
    "node:junction_uranus_neptune": {
        pos: { x: 0.72, y: 0.48 },
        edges: [],
    },
    "node:mr/uranus/brutus": {
        pos: { x: -0.50, y: 0.26 },
        edges: ["node:mr/uranus/trinculo", "node:mr/uranus/ur"],
    },
    "node:mr/uranus/trinculo": {
        pos: { x: -0.12, y: 0.16 },
        edges: [],
    },
    "node:mr/uranus/caelus": {
        pos: { x: -0.02, y: -0.18 },
        edges: [],
    },
    "node:mr/uranus/assur": {
        pos: { x: -0.34, y: 0.72 },
        edges: [],
    },
    "node:mr/uranus/ur": {
        pos: { x: -0.60, y: 0.58 },
        edges: [],
    },

    // ── Neptune ────────────────────────────────────────────────────────────────
    "node:mr/neptune/galatea": {
        pos: { x: -0.70, y: -0.12 },
        edges: ["node:mr/neptune/laomedeia", "node:mr/neptune/the-index-endurance"],
    },
    "node:mr/neptune/laomedeia": {
        pos: { x: -0.48, y: -0.44 },
        edges: ["node:mr/neptune/neso"],
    },
    "node:mr/neptune/neso": {
        pos: { x: -0.14, y: -0.58 },
        edges: ["node:mr/neptune/despina", "node:mr/neptune/salacia"],
    },
    "node:mr/neptune/despina": {
        pos: { x: 0.22, y: -0.50 },
        edges: ["node:mr/neptune/proteus"],
    },
    "node:mr/neptune/proteus": {
        pos: { x: 0.52, y: -0.26 },
        edges: ["node:mr/neptune/larissa"],
    },
    "node:mr/neptune/larissa": {
        pos: { x: 0.62, y: 0.10 },
        edges: ["node:mr/neptune/nereid"],
    },
    "node:mr/neptune/nereid": {
        pos: { x: 0.44, y: 0.44 },
        edges: ["node:mr/neptune/sao"],
    },
    "node:mr/neptune/sao": {
        pos: { x: 0.12, y: 0.58 },
        edges: ["node:mr/neptune/triton"],
    },
    "node:mr/neptune/triton": {
        pos: { x: -0.24, y: 0.54 },
        edges: ["node:mr/neptune/psamathe", "node:mr/neptune/kelashin"],
    },
    "node:mr/neptune/psamathe": {
        pos: { x: 0.22, y: 0.20 },
        edges: ["node:junction_neptune_pluto"],
    },
    "node:junction_neptune_pluto": {
        pos: { x: 0.72, y: 0.48 },
        edges: [],
    },
    "node:mr/neptune/the-index-endurance": {
        pos: { x: -0.46, y: 0.28 },
        edges: ["node:mr/neptune/yursa"],
    },
    "node:mr/neptune/salacia": {
        pos: { x: -0.02, y: -0.16 },
        edges: [],
    },
    "node:mr/neptune/kelashin": {
        pos: { x: -0.34, y: 0.74 },
        edges: [],
    },
    "node:mr/neptune/yursa": {
        pos: { x: -0.60, y: 0.58 },
        edges: [],
    },

    // ── Pluto ──────────────────────────────────────────────────────────────────
    "node:mr/pluto/hydra": {
        pos: { x: -0.70, y: -0.10 },
        edges: ["node:mr/pluto/minthe", "node:mr/pluto/hieracon"],
    },
    "node:mr/pluto/minthe": {
        pos: { x: -0.48, y: -0.42 },
        edges: ["node:mr/pluto/acheron"],
    },
    "node:mr/pluto/acheron": {
        pos: { x: -0.14, y: -0.56 },
        edges: ["node:mr/pluto/narcissus"],
    },
    "node:mr/pluto/narcissus": {
        pos: { x: 0.22, y: -0.48 },
        edges: ["node:mr/pluto/oceanum"],
    },
    "node:mr/pluto/oceanum": {
        pos: { x: 0.52, y: -0.24 },
        edges: ["node:mr/pluto/regna"],
    },
    "node:mr/pluto/regna": {
        pos: { x: 0.62, y: 0.14 },
        edges: ["node:mr/pluto/outer-terminus"],
    },
    "node:mr/pluto/outer-terminus": {
        pos: { x: 0.42, y: 0.48 },
        edges: ["node:mr/pluto/palus"],
    },
    "node:mr/pluto/palus": {
        pos: { x: 0.08, y: 0.58 },
        edges: ["node:mr/pluto/cerberus"],
    },
    "node:mr/pluto/cerberus": {
        pos: { x: -0.24, y: 0.52 },
        edges: ["node:mr/pluto/hades", "node:mr/pluto/sechura"],
    },
    "node:mr/pluto/hades": {
        pos: { x: 0.20, y: 0.16 },
        edges: ["node:junction_pluto_sedna"],
    },
    "node:junction_pluto_sedna": {
        pos: { x: 0.72, y: 0.48 },
        edges: [],
    },
    "node:mr/pluto/hieracon": {
        pos: { x: -0.44, y: 0.24 },
        edges: [],
    },
    "node:mr/pluto/sechura": {
        pos: { x: -0.46, y: 0.64 },
        edges: [],
    },
    "node:hub/pluto/orcus-relay": {
        pos: { x: -0.12, y: -0.16 },
        edges: [],
    },

    // ── Eris ───────────────────────────────────────────────────────────────────
    "node:mr/eris/saxis": {
        pos: { x: -0.70, y: -0.10 },
        edges: ["node:mr/eris/isos", "node:mr/eris/sporid"],
    },
    "node:mr/eris/isos": {
        pos: { x: -0.44, y: -0.44 },
        edges: ["node:mr/eris/solium"],
    },
    "node:mr/eris/solium": {
        pos: { x: -0.06, y: -0.56 },
        edges: ["node:mr/eris/brugia"],
    },
    "node:mr/eris/brugia": {
        pos: { x: 0.32, y: -0.44 },
        edges: ["node:mr/eris/nimus"],
    },
    "node:mr/eris/nimus": {
        pos: { x: 0.58, y: -0.12 },
        edges: ["node:mr/eris/kala-azar"],
    },
    "node:mr/eris/kala-azar": {
        pos: { x: 0.52, y: 0.28 },
        edges: ["node:mr/eris/oestrus"],
    },
    "node:mr/eris/oestrus": {
        pos: { x: 0.20, y: 0.54 },
        edges: ["node:mr/eris/xini"],
    },
    "node:mr/eris/xini": {
        pos: { x: -0.18, y: 0.54 },
        edges: ["node:junction_sedna_eris", "node:mr/eris/akkad"],
    },
    "node:junction_sedna_eris": {
        pos: { x: 0.72, y: 0.48 },
        edges: [],
    },
    "node:mr/eris/sporid": {
        pos: { x: -0.44, y: 0.28 },
        edges: ["node:mr/eris/zabala"],
    },
    "node:mr/eris/akkad": {
        pos: { x: -0.34, y: 0.74 },
        edges: [],
    },
    "node:mr/eris/zabala": {
        pos: { x: -0.58, y: 0.58 },
        edges: [],
    },
    "node:hub/eris/kuiper-relay": {
        pos: { x: -0.08, y: -0.14 },
        edges: [],
    },

    // ── Sedna ──────────────────────────────────────────────────────────────────
    "node:mr/sedna/naga": {
        pos: { x: -0.70, y: -0.10 },
        edges: ["node:mr/sedna/berehynia", "node:mr/sedna/amarna"],
    },
    "node:mr/sedna/berehynia": {
        pos: { x: -0.48, y: -0.42 },
        edges: ["node:mr/sedna/adaro"],
    },
    "node:mr/sedna/adaro": {
        pos: { x: -0.14, y: -0.58 },
        edges: ["node:mr/sedna/charybdis"],
    },
    "node:mr/sedna/charybdis": {
        pos: { x: 0.22, y: -0.50 },
        edges: ["node:mr/sedna/marid"],
    },
    "node:mr/sedna/marid": {
        pos: { x: 0.54, y: -0.26 },
        edges: ["node:mr/sedna/kelpie"],
    },
    "node:mr/sedna/kelpie": {
        pos: { x: 0.64, y: 0.12 },
        edges: ["node:mr/sedna/kappa"],
    },
    "node:mr/sedna/kappa": {
        pos: { x: 0.46, y: 0.46 },
        edges: ["node:mr/sedna/hydron"],
    },
    "node:mr/sedna/hydron": {
        pos: { x: 0.12, y: 0.60 },
        edges: ["node:mr/sedna/selkie"],
    },
    "node:mr/sedna/selkie": {
        pos: { x: -0.24, y: 0.54 },
        edges: ["node:mr/sedna/nakki", "node:mr/sedna/sangeru"],
    },
    "node:mr/sedna/nakki": {
        pos: { x: -0.14, y: 0.14 },
        edges: ["node:mr/sedna/yam"],
    },
    "node:mr/sedna/yam": {
        pos: { x: 0.14, y: -0.08 },
        edges: ["node:mr/sedna/vodyanoi"],
    },
    "node:mr/sedna/vodyanoi": {
        pos: { x: 0.24, y: 0.20 },
        edges: ["node:mr/sedna/merrow"],
    },
    "node:mr/sedna/merrow": {
        pos: { x: -0.16, y: -0.20 },
        edges: [],
    },
    "node:mr/sedna/amarna": {
        pos: { x: -0.54, y: 0.28 },
        edges: [],
    },
    "node:mr/sedna/sangeru": {
        pos: { x: -0.44, y: 0.70 },
        edges: [],
    },

    // ── Lua ────────────────────────────────────────────────────────────────────
    "node:mr/lua/copernicus": {
        pos: { x: -0.68, y: 0.04 },
        edges: ["node:mr/lua/tycho"],
    },
    "node:mr/lua/tycho": {
        pos: { x: -0.44, y: -0.34 },
        edges: ["node:mr/lua/stofler"],
    },
    "node:mr/lua/stofler": {
        pos: { x: -0.06, y: -0.52 },
        edges: ["node:mr/lua/grimaldi"],
    },
    "node:mr/lua/grimaldi": {
        pos: { x: 0.34, y: -0.38 },
        edges: ["node:mr/lua/zeipel"],
    },
    "node:mr/lua/zeipel": {
        pos: { x: 0.56, y: -0.02 },
        edges: ["node:mr/lua/pavlov"],
    },
    "node:mr/lua/pavlov": {
        pos: { x: 0.42, y: 0.38 },
        edges: ["node:mr/lua/apollo"],
    },
    "node:mr/lua/apollo": {
        pos: { x: 0.04, y: 0.52 },
        edges: ["node:mr/lua/yuvarium"],
    },
    "node:mr/lua/yuvarium": {
        pos: { x: -0.36, y: 0.42 },
        edges: ["node:mr/lua/circulus"],
    },
    "node:mr/lua/circulus": {
        pos: { x: -0.12, y: 0.04 },
        edges: [],
    },

    // ── Kuva Fortress ──────────────────────────────────────────────────────────
    "node:mr/kuva-fortress/koro": {
        pos: { x: -0.66, y: -0.06 },
        edges: ["node:mr/kuva-fortress/nabuk"],
    },
    "node:mr/kuva-fortress/nabuk": {
        pos: { x: -0.38, y: -0.42 },
        edges: ["node:mr/kuva-fortress/rotuma"],
    },
    "node:mr/kuva-fortress/rotuma": {
        pos: { x: 0.08, y: -0.50 },
        edges: ["node:mr/kuva-fortress/garus"],
    },
    "node:mr/kuva-fortress/garus": {
        pos: { x: 0.48, y: -0.24 },
        edges: ["node:mr/kuva-fortress/pago"],
    },
    "node:mr/kuva-fortress/pago": {
        pos: { x: 0.48, y: 0.22 },
        edges: ["node:mr/kuva-fortress/taveuni"],
    },
    "node:mr/kuva-fortress/taveuni": {
        pos: { x: 0.08, y: 0.50 },
        edges: ["node:mr/kuva-fortress/tamu"],
    },
    "node:mr/kuva-fortress/tamu": {
        pos: { x: -0.38, y: 0.40 },
        edges: [],
    },

    // ── Void (4 iconic branches) ───────────────────────────────────────────────
    // Upper-left (Phobos branch)
    "node:mr/void/teshub": {
        pos: { x: -0.68, y: -0.26 },
        edges: ["node:mr/void/hepit"],
    },
    "node:mr/void/hepit": {
        pos: { x: -0.44, y: -0.46 },
        edges: ["node:mr/void/taranis"],
    },
    "node:mr/void/taranis": {
        pos: { x: -0.18, y: -0.58 },
        edges: [],
    },
    // Upper-right (Europa branch)
    "node:mr/void/tiwaz": {
        pos: { x: 0.16, y: -0.56 },
        edges: ["node:mr/void/stribog"],
    },
    "node:mr/void/stribog": {
        pos: { x: 0.44, y: -0.42 },
        edges: ["node:mr/void/ani"],
    },
    "node:mr/void/ani": {
        pos: { x: 0.62, y: -0.18 },
        edges: ["node:mr/void/belenus"],
    },
    "node:mr/void/belenus": {
        pos: { x: 0.34, y: -0.14 },
        edges: [],
    },
    // Lower-left (Neptune branch)
    "node:mr/void/ukko": {
        pos: { x: -0.56, y: 0.28 },
        edges: ["node:mr/void/oxomoco"],
    },
    "node:mr/void/oxomoco": {
        pos: { x: -0.30, y: 0.52 },
        edges: [],
    },
    // Lower-right (Sedna branch)
    "node:mr/void/aten": {
        pos: { x: 0.16, y: 0.22 },
        edges: ["node:mr/void/marduk"],
    },
    "node:mr/void/marduk": {
        pos: { x: 0.48, y: 0.22 },
        edges: ["node:mr/void/mithra"],
    },
    "node:mr/void/mithra": {
        pos: { x: 0.56, y: 0.52 },
        edges: ["node:mr/void/mot"],
    },
    "node:mr/void/mot": {
        pos: { x: 0.20, y: 0.60 },
        edges: [],
    },

    // ── Zariman ────────────────────────────────────────────────────────────────
    "node:hub/zariman/chrysalith": {
        pos: { x: -0.68, y: 0.04 },
        edges: ["node:mr/zariman/halako-perimeter"],
    },
    "node:mr/zariman/halako-perimeter": {
        pos: { x: -0.30, y: 0.04 },
        edges: ["node:mr/zariman/everview-arc", "node:mr/zariman/the-greenway"],
    },
    "node:mr/zariman/everview-arc": {
        pos: { x: 0.10, y: -0.34 },
        edges: ["node:mr/zariman/tuvul-commons"],
    },
    "node:mr/zariman/the-greenway": {
        pos: { x: 0.10, y: 0.38 },
        edges: ["node:mr/zariman/oro-works"],
    },
    "node:mr/zariman/tuvul-commons": {
        pos: { x: 0.54, y: -0.26 },
        edges: [],
    },
    "node:mr/zariman/oro-works": {
        pos: { x: 0.54, y: 0.30 },
        edges: [],
    },
    "node:hub/zariman/yuvan-peak": {
        pos: { x: -0.58, y: -0.44 },
        edges: [],
    },

    // ── Proxima Regions ────────────────────────────────────────────────────────
    // Earth Proxima
    "node:mr/earth/sover-strait": {
        pos: { x: -0.68, y: 0.0 },
        edges: ["node:mr/earth/korms-belt"],
    },
    "node:mr/earth/korms-belt": {
        pos: { x: -0.34, y: -0.24 },
        edges: ["node:mr/earth/bendar-cluster"],
    },
    "node:mr/earth/bendar-cluster": {
        pos: { x: 0.04, y: 0.18 },
        edges: ["node:mr/earth/ogal-cluster"],
    },
    "node:mr/earth/ogal-cluster": {
        pos: { x: 0.38, y: -0.18 },
        edges: ["node:mr/earth/iota-temple"],
    },
    "node:mr/earth/iota-temple": {
        pos: { x: 0.70, y: 0.08 },
        edges: [],
    },

    // Venus Proxima
    "node:mr/venus/bifrost-echo": {
        pos: { x: -0.70, y: 0.04 },
        edges: ["node:mr/venus/vesper-strait"],
    },
    "node:mr/venus/vesper-strait": {
        pos: { x: -0.42, y: -0.28 },
        edges: ["node:mr/venus/falling-glory"],
    },
    "node:mr/venus/falling-glory": {
        pos: { x: -0.10, y: 0.22 },
        edges: ["node:mr/venus/luckless-expanse"],
    },
    "node:mr/venus/luckless-expanse": {
        pos: { x: 0.22, y: -0.24 },
        edges: ["node:mr/venus/orvin-haarc"],
    },
    "node:mr/venus/orvin-haarc": {
        pos: { x: 0.48, y: 0.20 },
        edges: ["node:mr/venus/beacon-shield-ring"],
    },
    "node:mr/venus/beacon-shield-ring": {
        pos: { x: 0.72, y: -0.04 },
        edges: [],
    },

    // Saturn Proxima
    "node:mr/saturn/lupal-pass": {
        pos: { x: -0.68, y: 0.04 },
        edges: ["node:mr/saturn/mordo-cluster"],
    },
    "node:mr/saturn/mordo-cluster": {
        pos: { x: -0.34, y: -0.26 },
        edges: ["node:mr/saturn/kasios-rest"],
    },
    "node:mr/saturn/kasios-rest": {
        pos: { x: 0.02, y: 0.20 },
        edges: ["node:mr/saturn/nodo-gap"],
    },
    "node:mr/saturn/nodo-gap": {
        pos: { x: 0.36, y: -0.22 },
        edges: ["node:mr/saturn/vand-cluster"],
    },
    "node:mr/saturn/vand-cluster": {
        pos: { x: 0.70, y: 0.08 },
        edges: [],
    },

    // Neptune Proxima
    "node:mr/neptune/nu-gua-mines": {
        pos: { x: -0.70, y: 0.04 },
        edges: ["node:mr/neptune/sovereign-grasp"],
    },
    "node:mr/neptune/sovereign-grasp": {
        pos: { x: -0.42, y: -0.28 },
        edges: ["node:mr/neptune/arva-vector"],
    },
    "node:mr/neptune/arva-vector": {
        pos: { x: -0.10, y: 0.22 },
        edges: ["node:mr/neptune/brom-cluster"],
    },
    "node:mr/neptune/brom-cluster": {
        pos: { x: 0.22, y: -0.24 },
        edges: ["node:mr/neptune/enkidu-ice-drifts"],
    },
    "node:mr/neptune/enkidu-ice-drifts": {
        pos: { x: 0.48, y: 0.20 },
        edges: ["node:mr/neptune/mammons-prospect"],
    },
    "node:mr/neptune/mammons-prospect": {
        pos: { x: 0.72, y: -0.04 },
        edges: [],
    },

    // Pluto Proxima
    "node:mr/pluto/seven-sirens": {
        pos: { x: -0.70, y: 0.04 },
        edges: ["node:mr/pluto/obol-crossing"],
    },
    "node:mr/pluto/obol-crossing": {
        pos: { x: -0.42, y: -0.28 },
        edges: ["node:mr/pluto/profit-margin"],
    },
    "node:mr/pluto/profit-margin": {
        pos: { x: -0.10, y: 0.22 },
        edges: ["node:mr/pluto/peregrine-axis"],
    },
    "node:mr/pluto/peregrine-axis": {
        pos: { x: 0.22, y: -0.24 },
        edges: ["node:mr/pluto/fentons-field"],
    },
    "node:mr/pluto/fentons-field": {
        pos: { x: 0.48, y: 0.20 },
        edges: ["node:mr/pluto/khufu-envoy"],
    },
    "node:mr/pluto/khufu-envoy": {
        pos: { x: 0.72, y: -0.04 },
        edges: [],
    },

    // Veil Proxima
    "node:mr/veil/rya": {
        pos: { x: -0.74, y: 0.0 },
        edges: ["node:mr/veil/flexa"],
    },
    "node:mr/veil/flexa": {
        pos: { x: -0.52, y: -0.32 },
        edges: ["node:mr/veil/nsu-grid"],
    },
    "node:mr/veil/nsu-grid": {
        pos: { x: -0.26, y: 0.24 },
        edges: ["node:mr/veil/h-2-cloud", "node:mr/veil/calabash"],
    },
    "node:mr/veil/h-2-cloud": {
        pos: { x: -0.02, y: -0.30 },
        edges: ["node:mr/veil/r-9-cloud"],
    },
    "node:mr/veil/calabash": {
        pos: { x: 0.06, y: 0.46 },
        edges: ["node:mr/veil/numina"],
    },
    "node:mr/veil/r-9-cloud": {
        pos: { x: 0.26, y: -0.14 },
        edges: ["node:mr/veil/gian-point", "node:mr/veil/lu-yan"],
    },
    "node:mr/veil/numina": {
        pos: { x: 0.34, y: 0.36 },
        edges: ["node:mr/veil/erato"],
    },
    "node:mr/veil/gian-point": {
        pos: { x: 0.52, y: -0.44 },
        edges: ["node:mr/veil/ruse-war-field"],
    },
    "node:mr/veil/lu-yan": {
        pos: { x: 0.54, y: 0.02 },
        edges: ["node:mr/veil/arc-silver"],
    },
    "node:mr/veil/erato": {
        pos: { x: 0.62, y: 0.36 },
        edges: [],
    },
    "node:mr/veil/ruse-war-field": {
        pos: { x: 0.74, y: -0.18 },
        edges: [],
    },
    "node:mr/veil/arc-silver": {
        pos: { x: 0.76, y: 0.14 },
        edges: [],
    },

    // Uranus Proxima
    "node:mr/uranus-proxima/the-kuva-wytch": {
        pos: { x: -0.58, y: -0.10 },
        edges: ["node:mr/uranus-proxima/scorias-angel"],
    },
    "node:mr/uranus-proxima/scorias-angel": {
        pos: { x: 0.02, y: 0.18 },
        edges: ["node:hub/uranus-proxima/pontis-tower"],
    },
    "node:hub/uranus-proxima/pontis-tower": {
        pos: { x: 0.58, y: -0.12 },
        edges: [],
    },
};
