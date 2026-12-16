import { acquisitionBucketForId, acquisitionBucketPath } from "../domain/items/acquisitionRouteBuckets";

const names = ["Braton Prime", "Lex Prime", "Gram Prime", "Rhino Prime", "Saryn Prime", "Nova Prime", "Hek", "Ignis Wraith", "Trumna", "Laetum", "Cedo", "Fulmin Prime", "Acceltra Prime", "Aklex Prime", "Dual Zoren Prime", "Nataruk", "Torid", "Burston Prime", "Ocucor", "Innodem", "Xoris", "Wisp Prime", "Titania Prime", "Inaros Prime", "Soma Prime"];
type Route = { id: string; rewardItemId: string };
type Memory = { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } };
const heap = () => (performance as Performance & Memory).memory?.usedJSHeapSize ?? null;
const ms = (n: number) => Math.round(n * 100) / 100;
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function readGzip(path: string, cache: RequestCache) {
    const start = performance.now();
    const url = import.meta.env.BASE_URL + path.replace(/^public\//, "");
    const response = await fetch(url, { cache }).catch((error: unknown) => {
        throw new Error("Could not fetch " + url + ": " + String(error));
    });
    if (!response.ok) throw new Error(`Failed to fetch ${path}: ${response.status}`);
    const bytes = await response.arrayBuffer();
    const fetched = performance.now();
    // Fetch decodes HTTP Content-Encoding automatically; opaque gzip
    // responses from other static hosts still need explicit decompression.
    const encoded = response.headers.get("content-encoding")?.trim().toLowerCase();
    const decoded = encoded && encoded !== "identity"
        ? new TextDecoder().decode(bytes)
        : await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    const inflated = performance.now();
    const value: unknown = JSON.parse(decoded);
    return { value, bytes: bytes.byteLength, decodedChars: decoded.length, fetchMs: ms(fetched - start), inflateMs: ms(inflated - fetched), parseMs: ms(performance.now() - inflated) };
}

async function run() {
    const longTasks: number[] = [];
    let observer: PerformanceObserver | null = null;
    if (PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
        observer = new PerformanceObserver((list) => longTasks.push(...list.getEntries().map((entry) => ms(entry.duration))));
        observer.observe({ type: "longtask" });
    }
    let last = performance.now(), maxTimerLag = 0;
    const timer = setInterval(() => { const now = performance.now(); maxTimerLag = Math.max(maxTimerLag, now - last - 16); last = now; }, 16);
    const before = heap();
    try {
        await frame();
        const moduleStart = performance.now();
        const [catalogModule, plannerModule] = await Promise.all([import("../domain/catalog/loadFullCatalog"), import("../domain/logic/requirementEngine")]);
        const moduleLoadMs = ms(performance.now() - moduleStart);
        const heapAfterModules = heap();
        const { FULL_CATALOG } = catalogModule;
        const ids = names.map((name) => FULL_CATALOG.nameIndex[name.toLowerCase()]?.find((id) => FULL_CATALOG.recordsById[id]?.displayName === name));
        if (ids.some((id) => !id)) throw new Error("A benchmark goal is missing from the catalog.");
        const goalIds = ids as string[];
        // Include the ingredients and blueprints actually requested by the planner.
        const firstPlanStart = performance.now();
        const requirement = plannerModule.buildRequirementsSnapshot({
            syndicates: [], goals: goalIds.map((catalogId, i) => ({ id: `bench-${i}`, type: "item", catalogId, qty: 1, isActive: true })),
            completedPrereqs: {}, inventory: { counts: {}, credits: 0, platinum: 0 },
            accessibilityMode: "prioritize-accessible", spoilerProtection: true,
        });
        const firstPlanMs = ms(performance.now() - firstPlanStart);
        const heapAfterFirstPlan = heap();
        const wanted = new Set([...goalIds, ...(requirement.sharedPlan?.itemNeeds.map((need) => need.itemId) ?? [])]);
        const buckets = [...new Set([...wanted].map(acquisitionBucketForId))].sort((a, b) => a - b);
        const samples = [];
        let reference: Set<string> | null = null;
        for (const cache of ["reload", "force-cache"] as const) {
            const mono = await readGzip("public/data/acquisition-routes.v2.auto.json.gz", cache);
            const monoRoutes = (mono.value as { acquisitionRoutes: Route[] }).acquisitionRoutes;
            const expected = new Set(monoRoutes.filter((r) => wanted.has(r.rewardItemId)).map((r) => r.id));
            const firstReward = monoRoutes.find((route) => wanted.has(route.rewardItemId))?.rewardItemId;
            const onDemand = firstReward ? await readGzip(`public/${acquisitionBucketPath(acquisitionBucketForId(firstReward))}`, cache) : null;
            if (onDemand && firstReward) {
                const expectedIds = new Set(monoRoutes.filter((route) => route.rewardItemId === firstReward).map((route) => route.id));
                const actualIds = new Set((onDemand.value as { routes: Route[] }).routes.filter((route) => route.rewardItemId === firstReward).map((route) => route.id));
                if (expectedIds.size !== actualIds.size || [...expectedIds].some((id) => !actualIds.has(id))) throw new Error("On-demand route parity failed.");
            }
            const shards = [];
            const bucketStart = performance.now();
            for (let i = 0; i < buckets.length; i += 6) {
                shards.push(...await Promise.all(buckets.slice(i, i + 6).map((bucket) => readGzip(`public/${acquisitionBucketPath(bucket)}`, cache))));
            }
            const actual = new Set(shards.flatMap((s) => (s.value as { routes: Route[] }).routes).filter((r) => wanted.has(r.rewardItemId)).map((r) => r.id));
            if (expected.size !== actual.size || [...expected].some((id) => !actual.has(id)) || (reference && reference.size !== actual.size)) throw new Error("Bucket and full snapshot routes differ.");
            reference = actual;
            const summarize = (v: typeof mono) => ({ bytes: v.bytes, decodedChars: v.decodedChars, fetchMs: v.fetchMs, inflateMs: v.inflateMs, parseMs: v.parseMs });
            samples.push({ cache, full: summarize(mono), onDemand: onDemand ? summarize(onDemand) : null, buckets: { count: shards.length, elapsedMs: ms(performance.now() - bucketStart), bytes: shards.reduce((n, s) => n + s.bytes, 0), decodedChars: shards.reduce((n, s) => n + s.decodedChars, 0), fetchMs: ms(shards.reduce((n, s) => n + s.fetchMs, 0)), inflateMs: ms(shards.reduce((n, s) => n + s.inflateMs, 0)), parseMs: ms(shards.reduce((n, s) => n + s.parseMs, 0)) }, requestedItems: wanted.size, matchedRoutes: actual.size });
            await frame();
        }
        const recompute = [];
        for (const count of [1, 5, 10, 25]) {
            const times = [];
            for (let repeat = 0; repeat < 3; repeat++) {
                const start = performance.now();
                const requirements = plannerModule.buildRequirementsSnapshot({ syndicates: [], goals: goalIds.slice(0, count).map((catalogId, i) => ({ id: `bench-${i}`, type: "item", catalogId, qty: 1, isActive: true, createdAtIso: "2026-01-01T00:00:00.000Z", updatedAtIso: "2026-01-01T00:00:00.000Z" })), completedPrereqs: {}, explicitCompletedPrereqs: {}, inventory: { counts: {}, credits: 0, platinum: 0 }, accessibilityMode: "prioritize-accessible", spoilerProtection: true });
                plannerModule.buildFarmingSnapshot({ requirements, completedPrereqs: {}, explicitCompletedPrereqs: {}, accessibilityMode: "prioritize-accessible", spoilerProtection: true });
                times.push(ms(performance.now() - start));
                await frame();
            }
            recompute.push({ goals: count, timesMs: times });
        }
        await frame();
        const scripts = performance.getEntriesByType("resource").filter((entry) => /\.js(?:\?|$)/.test(entry.name)) as PerformanceResourceTiming[];
        return { userAgent: navigator.userAgent, viewport: { width: innerWidth, height: innerHeight }, navigationMs: performance.getEntriesByType("navigation")[0]?.duration ?? null,
            productionLoad: { moduleLoadMs, firstPlanMs, scriptRequests: scripts.length,
                scriptEncodedBytes: scripts.reduce((n, entry) => n + entry.encodedBodySize, 0) },
            samples, recompute, heapBytes: { before, afterModules: heapAfterModules, afterFirstPlan: heapAfterFirstPlan, afterStress: heap() },
            responsiveness: { maxTimerLagMs: ms(maxTimerLag), longTasksMs: longTasks }, memoryNote: "Heap is browser specific. The stress measurement retains both route representations and is not a peak production estimate." };
    } finally { clearInterval(timer); observer?.disconnect(); }
}

const button = document.querySelector<HTMLButtonElement>("#run")!;
const output = document.querySelector<HTMLElement>("#results")!;
const workflowButton = document.querySelector<HTMLButtonElement>("#workflow")!;

async function measurePlanningWorkflow() {
    const longTasks: number[] = [];
    const observer = PerformanceObserver.supportedEntryTypes?.includes("longtask")
        ? new PerformanceObserver((list) => longTasks.push(...list.getEntries().map((entry) => ms(entry.duration)))) : null;
    observer?.observe({ type: "longtask" });
    let last = performance.now(), maxTimerLag = 0;
    const timer = setInterval(() => { const now = performance.now(); maxTimerLag = Math.max(maxTimerLag, now - last - 16); last = now; }, 16);
    const start = performance.now(), before = heap();
    const resourceStart = performance.getEntriesByType("resource").length;
    try {
        const [catalog, planner, acquisition] = await Promise.all([
            import("../domain/catalog/loadFullCatalog"), import("../domain/logic/requirementEngine"), import("../catalog/items/itemAcquisition"),
        ]);
        const moduleMs = ms(performance.now() - start);
        const ids = names.map((name) => catalog.FULL_CATALOG.nameIndex[name.toLowerCase()]
            ?.find((id) => catalog.FULL_CATALOG.recordsById[id]?.displayName === name));
        if (ids.some((id) => !id)) throw new Error("A benchmark goal is missing from the catalog.");
        const plan = (count: number) => {
            const requirements = planner.buildRequirementsSnapshot({ syndicates: [],
                goals: ids.slice(0, count).map((id, i) => ({ id: `bench-${i}`, type: "item", catalogId: id!, qty: 1, isActive: true })),
                completedPrereqs: {}, explicitCompletedPrereqs: {}, inventory: { counts: {}, credits: 0, platinum: 0 },
                accessibilityMode: "prioritize-accessible", spoilerProtection: true });
            planner.buildFarmingSnapshot({ requirements, completedPrereqs: {}, explicitCompletedPrereqs: {},
                accessibilityMode: "prioritize-accessible", spoilerProtection: true });
        };
        let t = performance.now(); plan(3); const firstPlanMs = ms(performance.now() - t);
        const afterFirstPlan = heap();
        const detailId = ids.find((id) => id && acquisition.getAcquisitionByCatalogId(id));
        if (!detailId) throw new Error("No acquisition detail for benchmark goals.");
        t = performance.now(); const detail = await acquisition.getAcquisitionRoutesByCatalogId(detailId); const coldDetailMs = ms(performance.now() - t);
        t = performance.now(); await acquisition.getAcquisitionRoutesByCatalogId(detailId); const warmDetailMs = ms(performance.now() - t);
        const recompute = [1, 3, 25].map((count) => { const at = performance.now(); plan(count); return { goals: count, ms: ms(performance.now() - at) }; });
        await frame();
        const resources = performance.getEntriesByType("resource").slice(resourceStart).map((entry) => entry.name);
        return { viewport: { width: innerWidth, height: innerHeight }, moduleMs, firstPlanMs, coldDetailMs, warmDetailMs,
            detailRoutes: detail.length, recompute, acquisitionBuckets: resources.filter((url) => url.includes("acquisition-buckets/")).length,
            fullDatasetRequests: resources.filter((url) => url.includes("acquisition-routes.v2.auto.json.gz")).length,
            heapBytes: { before, afterFirstPlan, afterChangingGoals: heap() }, maxTimerLagMs: ms(maxTimerLag), longTasksMs: longTasks,
            note: "Production planning and detail functions with synthetic goals. Heap is browser reported; garbage collection is not forced. No full parity stress is run." };
    } finally { clearInterval(timer); observer?.disconnect(); }
}

workflowButton.addEventListener("click", () => {
    workflowButton.disabled = true; output.textContent = "Running…";
    void measurePlanningWorkflow().then((result) => { output.textContent = JSON.stringify(result, null, 2); },
        (error: unknown) => { output.textContent = error instanceof Error ? error.message : String(error); })
        .finally(() => { workflowButton.disabled = false; });
});
button.addEventListener("click", () => {
    button.disabled = true; output.textContent = "Running…";
    void run().then((result) => { output.textContent = JSON.stringify(result, null, 2); }, (error: unknown) => { output.textContent = error instanceof Error ? error.message : String(error); }).finally(() => { button.disabled = false; });
});
