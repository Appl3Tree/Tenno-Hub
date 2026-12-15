import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { SOURCE_INDEX } from "../src/catalog/sources/sourceCatalog";
import { PR } from "../src/domain/ids/prereqIds";
import { getAcquisitionSourceAvailability } from "../src/domain/logic/acquisitionAvailability";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import type { NormalizedAcquisitionRouteDataset } from "../src/domain/items/normalizedFarmingData";
import { writeFileAtomically } from "./lib/warframeItemsData";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bytes = await readFile(path.join(root, "public/data/acquisition-routes.v2.auto.json.gz"));
const data = JSON.parse(gunzipSync(bytes).toString("utf8")) as NormalizedAcquisitionRouteDataset;
const tracked = new Set<string>(Object.values(PR));
const byAvailability: Record<string, number> = {};
const byPrerequisites: Record<string, number> = {};
const bySourceKind: Record<string, Record<string, number>> = {};
const unknownSources = new Map<string, number>();
const availabilityCache = new Map<string, ReturnType<typeof getAcquisitionSourceAvailability>>();
for (const route of data.acquisitionRoutes) {
    let global = availabilityCache.get(route.sourceId);
    if (!global) {
        global = getAcquisitionSourceAvailability(route.sourceId);
        availabilityCache.set(route.sourceId, global);
    }
    const scoped = classifyRouteAvailability(route);
    const availability = scoped === "retired" || scoped === "currently-inaccessible" || scoped === "event-limited"
        ? scoped : global === "unknown" ? scoped : global;
    byAvailability[availability] = (byAvailability[availability] ?? 0) + 1;
    const kind = bySourceKind[route.sourceKind] ??= {};
    kind[availability] = (kind[availability] ?? 0) + 1;
    const source = SOURCE_INDEX[route.sourceId as keyof typeof SOURCE_INDEX];
    const supported = route.prerequisites.filter((gate) => tracked.has(gate.id));
    const sourceGates = source?.prereqIds ?? [];
    const prerequisites = (route.prerequisitesDisposition === "known" || route.prerequisitesDisposition === "none")
        && supported.length === route.prerequisites.length && sourceGates.every((gate) => tracked.has(gate)) ? "known"
        : supported.length || sourceGates.some((gate) => tracked.has(gate)) ? "partially-known" : "unknown";
    byPrerequisites[prerequisites] = (byPrerequisites[prerequisites] ?? 0) + 1;
    if (availability === "unknown") unknownSources.set(route.sourceId, (unknownSources.get(route.sourceId) ?? 0) + 1);
}
const sorted = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
const report = {
    schemaVersion: 1,
    methodology: "Counts each production route. Uses explicit route restrictions, existing source and relic availability, then route evidence. Prerequisite counts include only tracked gates. Live World State is excluded.",
    routeCount: data.acquisitionRoutes.length, byAvailability: sorted(byAvailability), byPrerequisites: sorted(byPrerequisites),
    bySourceKind: sorted(Object.fromEntries(Object.entries(bySourceKind).map(([key, value]) => [key, sorted(value)]))),
    unknownSources: [...unknownSources].sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b)).slice(0, 50)
        .map(([sourceId, routes]) => ({ sourceId, routes })),
};
await writeFileAtomically(path.join(root, "src/data/_generated/farming-availability-audit.v1.auto.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ routeCount: report.routeCount, byAvailability: report.byAvailability, byPrerequisites: report.byPrerequisites }));
