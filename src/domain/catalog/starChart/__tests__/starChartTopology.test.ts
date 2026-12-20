import { describe, expect, it } from "vitest";
import { STAR_CHART_NODES } from "../nodes";
import { STAR_CHART_NODE_TOPOLOGY } from "../starChartTopology";

const ORIGIN_AND_PROXIMA_BODIES = [
    "planet:earth",
    "planet:venus",
    "planet:mercury",
    "planet:mars",
    "planet:deimos",
    "planet:phobos",
    "planet:ceres",
    "planet:jupiter",
    "planet:europa",
    "planet:saturn",
    "planet:uranus",
    "planet:neptune",
    "planet:pluto",
    "planet:eris",
    "planet:sedna",
    "region:lua",
    "region:kuva_fortress",
    "region:void",
    "region:zariman",
    "region:earth_proxima",
    "region:venus_proxima",
    "region:saturn_proxima",
    "region:neptune_proxima",
    "region:pluto_proxima",
    "region:veil_proxima",
] as const;

describe("STAR_CHART_NODE_TOPOLOGY integrity", () => {
    const nodeById = new Map(STAR_CHART_NODES.map((node) => [node.id, node]));

    it("references only valid STAR_CHART_NODES with in-bounds coordinates and valid same-planet edges", () => {
        const entries = Object.entries(STAR_CHART_NODE_TOPOLOGY);
        expect(entries.length).toBeGreaterThanOrEqual(250);

        for (const [nodeId, topo] of entries) {
            const node = nodeById.get(nodeId);
            expect(node, `Topology key ${nodeId} must exist in STAR_CHART_NODES`).toBeDefined();
            expect(Number.isFinite(topo.pos.x)).toBe(true);
            expect(Number.isFinite(topo.pos.y)).toBe(true);
            expect(Math.abs(topo.pos.x)).toBeLessThanOrEqual(1);
            expect(Math.abs(topo.pos.y)).toBeLessThanOrEqual(1);

            for (const targetId of topo.edges) {
                expect(targetId, `Self-loop on ${nodeId}`).not.toBe(nodeId);
                const target = nodeById.get(targetId);
                expect(target, `Edge target ${targetId} from ${nodeId} must exist`).toBeDefined();
                expect(
                    target?.planetId,
                    `Edge ${nodeId} (${node?.planetId}) -> ${targetId} (${target?.planetId}) must stay on same planet`,
                ).toBe(node?.planetId);
            }
        }
    });

    it("provides connected progression-oriented layouts for all 19 Origin System bodies and 6 Proxima regions", () => {
        for (const planetId of ORIGIN_AND_PROXIMA_BODIES) {
            const planetNodes = STAR_CHART_NODES.filter((n) => n.planetId === planetId);
            const positioned = planetNodes.filter((n) => Boolean(n.pos));
            const connected = planetNodes.filter((n) => Array.isArray(n.edges) && n.edges.length > 0);
            expect(positioned.length, `${planetId} should have positioned nodes`).toBeGreaterThanOrEqual(5);
            expect(connected.length, `${planetId} should have connected mission-chain edges`).toBeGreaterThanOrEqual(4);
        }
    });

    it("retains Tau positioned nodes and Duviri + Hollvania region catalogs", () => {
        const fornax = STAR_CHART_NODES.filter((n) => n.planetId === "region:tau_fornax" && Boolean(n.pos));
        const perita = STAR_CHART_NODES.filter((n) => n.planetId === "region:tau_perita" && Boolean(n.pos));
        const duviri = STAR_CHART_NODES.filter((n) => n.planetId === "region:duviri");
        const hollvania = STAR_CHART_NODES.filter((n) => n.planetId === "region:hollvania");

        expect(fornax.length).toBeGreaterThanOrEqual(6);
        expect(perita.length).toBeGreaterThanOrEqual(6);
        expect(duviri.length).toBeGreaterThanOrEqual(3);
        expect(hollvania.length).toBeGreaterThanOrEqual(8);
    });
});
