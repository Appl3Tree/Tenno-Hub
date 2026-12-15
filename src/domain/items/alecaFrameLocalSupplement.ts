import {
    auditNormalizedFarmingData,
    type AcquisitionRoute,
    type CanonicalFarmingItem,
    type NormalizedFarmingData,
    type NormalizedRecipe,
} from "./normalizedFarmingData";
import { buildLocalRelicIndex, type LocalRelicEntry } from "./alecaFrameRelicIndex";

const DATABASE_NAME = "tenno-hub-alecaframe-local";
const DATABASE_VERSION = 2;
const STORE_NAMES = ["manifest", "items", "recipes", "routes", "routeIndex", "relicIndex"] as const;

export type AlecaFrameRouteSummaryOption = {
    sourceId: string;
    label: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    evidenceDatasets: string[];
};

export type AlecaFrameRouteSummary = {
    catalogId: string;
    routeCount: number;
    sourceOptions: AlecaFrameRouteSummaryOption[];
};

export type AlecaFrameSupplementManifest = {
    id: "active";
    schemaVersion: 1;
    sourceSha256: string;
    archiveBytes: number;
    archiveLastModifiedIso: string | null;
    importedAtIso: string;
    itemCount: number;
    namedItemCount: number;
    recipeCount: number;
    routeCount: number;
    rewardItemCount: number;
    sourceKindCounts: Record<string, number>;
    coverageByCategory: Record<string, { itemCount: number; routedItemCount: number }>;
    coverageByKind: Record<string, { itemCount: number; routedItemCount: number }>;
    issueCount: number;
    warningCount: number;
    warningSummary: Record<string, number>;
    sourceDatasets: Array<{ dataset: string; observedDate?: string; sourceUrl?: string }>;
};

export type AlecaFrameSupplementRuntime = {
    manifest: AlecaFrameSupplementManifest | null;
    items: CanonicalFarmingItem[];
    recipes: NormalizedRecipe[];
    recipesByOutput: Map<string, NormalizedRecipe[]>;
    recipesByBlueprint: Map<string, NormalizedRecipe[]>;
    reverseDependencies: Map<string, Array<{ recipeId: string; outputItemId: string; countPerAction: number }>>;
    relics: LocalRelicEntry[];
    sourceOptionsById: Map<string, AlecaFrameRouteSummaryOption>;
    routesByCatalogId: Map<string, AlecaFrameRouteSummary>;
    revision: number;
};

let databasePromise: Promise<IDBDatabase> | null = null;
let runtime: AlecaFrameSupplementRuntime = {
    manifest: null,
    items: [],
    recipes: [],
    recipesByOutput: new Map(),
    recipesByBlueprint: new Map(),
    reverseDependencies: new Map(),
    relics: [],
    sourceOptionsById: new Map(),
    routesByCatalogId: new Map(),
    revision: 0,
};
const listeners = new Set<() => void>();

function openDatabase(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") return Promise.reject(new Error("This browser does not provide IndexedDB storage."));
    if (!databasePromise) {
        databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains("manifest")) database.createObjectStore("manifest", { keyPath: "id" });
                if (!database.objectStoreNames.contains("items")) database.createObjectStore("items", { keyPath: "catalogId" });
                if (!database.objectStoreNames.contains("recipes")) {
                    const store = database.createObjectStore("recipes", { keyPath: "id" });
                    store.createIndex("outputItemId", "outputItemId", { unique: false });
                }
                if (!database.objectStoreNames.contains("routes")) {
                    const store = database.createObjectStore("routes", { keyPath: "id" });
                    store.createIndex("rewardItemId", "rewardItemId", { unique: false });
                }
                if (!database.objectStoreNames.contains("routeIndex")) database.createObjectStore("routeIndex", { keyPath: "catalogId" });
                if (!database.objectStoreNames.contains("relicIndex")) database.createObjectStore("relicIndex", { keyPath: "key" });
            };
            request.onsuccess = () => {
                const database = request.result;
                database.onversionchange = () => database.close();
                resolve(database);
            };
            request.onerror = () => reject(request.error ?? new Error("Could not open local AlecaFrame storage."));
            request.onblocked = () => reject(new Error("Local AlecaFrame storage is busy in another Tenno-Hub tab. Close that tab and retry."));
        }).catch((error: unknown) => {
            databasePromise = null;
            throw error;
        });
    }
    return databasePromise!;
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error("The local AlecaFrame update was rolled back."));
        transaction.onerror = () => reject(transaction.error ?? new Error("The local AlecaFrame update failed."));
    });
}

function sourceLabel(route: AcquisitionRoute): string {
    return route.context.locationLabel
        ?? route.context.vendorId
        ?? route.context.variant
        ?? route.sourceKind.replace(/-/g, " ");
}

export function canonicalAlecaFrameSourceId(sourceId: string): string {
    if (sourceId.startsWith("data:alecaframe-")) return sourceId;
    const tail = sourceId.replace(/^alecaframe:/i, "").toLowerCase().replace(/[^a-z0-9._/-]+/g, "-");
    return `data:alecaframe-${tail || "unknown"}`;
}

export function canonicalAlecaFrameRouteSourceId(route: AcquisitionRoute): string {
    if (route.sourceKind === "mission" && route.context.nodeId === route.sourceId && route.sourceId.startsWith("data:node/")) return route.sourceId;
    const relic = route.sourceKind === "relic" && route.context.baseRelicId
        ? route.context.variant?.match(/^(Lith|Meso|Neo|Axi)\s+([A-Za-z0-9]+)\b/i) : null;
    return relic ? `data:relic/${relic[1]!.toLowerCase()}/${relic[2]!.toLowerCase()}` : canonicalAlecaFrameSourceId(route.sourceId);
}

function buildRouteSummaries(routes: AcquisitionRoute[]): AlecaFrameRouteSummary[] {
    const byCatalogId = new Map<string, AlecaFrameRouteSummary>();
    const optionsByCatalogId = new Map<string, Map<string, AlecaFrameRouteSummaryOption>>();
    for (const route of routes) {
        const summary = byCatalogId.get(route.rewardItemId) ?? { catalogId: route.rewardItemId, routeCount: 0, sourceOptions: [] };
        summary.routeCount += 1;
        byCatalogId.set(route.rewardItemId, summary);
        const options = optionsByCatalogId.get(route.rewardItemId) ?? new Map<string, AlecaFrameRouteSummaryOption>();
        const sourceId = canonicalAlecaFrameRouteSourceId(route);
        const key = `${sourceId}\0${sourceLabel(route)}\0${route.sourceKind}`;
        const option = options.get(key) ?? {
            sourceId,
            label: sourceLabel(route),
            sourceKind: route.sourceKind,
            evidenceDatasets: [],
        };
        for (const evidence of route.evidence) {
            if (!option.evidenceDatasets.includes(evidence.dataset)) option.evidenceDatasets.push(evidence.dataset);
        }
        option.evidenceDatasets.sort((a, b) => a.localeCompare(b));
        options.set(key, option);
        optionsByCatalogId.set(route.rewardItemId, options);
    }
    for (const [catalogId, summary] of byCatalogId) {
        summary.sourceOptions = [...(optionsByCatalogId.get(catalogId)?.values() ?? [])]
            .sort((a, b) => a.label.localeCompare(b.label) || a.sourceId.localeCompare(b.sourceId));
    }
    return [...byCatalogId.values()].sort((a, b) => a.catalogId.localeCompare(b.catalogId));
}

export async function persistAlecaFrameSupplement(input: {
    data: NormalizedFarmingData;
    sourceSha256: string;
    archiveBytes: number;
    archiveLastModifiedMs: number | null;
    issues: Array<{ severity: "error" | "warning"; code: string }>;
}): Promise<AlecaFrameSupplementManifest> {
    const integrityIssues = auditNormalizedFarmingData(input.data);
    const errors = integrityIssues.filter((issue) => issue.severity === "error");
    if (errors.length > 0) throw new Error(`Normalized local dataset has ${errors.length} blocking integrity issues.`);

    const sourceKinds: Record<string, number> = {};
    for (const route of input.data.acquisitionRoutes) sourceKinds[route.sourceKind] = (sourceKinds[route.sourceKind] ?? 0) + 1;
    const routedItemIds = new Set(input.data.acquisitionRoutes.map((route) => route.rewardItemId));
    const coverageByKind: Record<string, { itemCount: number; routedItemCount: number }> = {};
    const coverageByCategory: Record<string, { itemCount: number; routedItemCount: number }> = {};
    for (const item of input.data.items) {
        if (!item.displayName) continue;
        const kindCoverage = coverageByKind[item.kind] ?? { itemCount: 0, routedItemCount: 0 };
        kindCoverage.itemCount += 1;
        if (routedItemIds.has(item.catalogId)) kindCoverage.routedItemCount += 1;
        coverageByKind[item.kind] = kindCoverage;
        for (const category of item.categories) {
            const categoryCoverage = coverageByCategory[category] ?? { itemCount: 0, routedItemCount: 0 };
            categoryCoverage.itemCount += 1;
            if (routedItemIds.has(item.catalogId)) categoryCoverage.routedItemCount += 1;
            coverageByCategory[category] = categoryCoverage;
        }
    }
    const issueSummary: Record<string, number> = {};
    for (const issue of [...input.issues, ...integrityIssues]) {
        if (issue.severity !== "warning") continue;
        issueSummary[issue.code] = (issueSummary[issue.code] ?? 0) + 1;
    }
    const manifest: AlecaFrameSupplementManifest = {
        id: "active",
        schemaVersion: 1,
        sourceSha256: input.sourceSha256,
        archiveBytes: input.archiveBytes,
        archiveLastModifiedIso: input.archiveLastModifiedMs !== null && Number.isFinite(input.archiveLastModifiedMs)
            ? new Date(input.archiveLastModifiedMs).toISOString()
            : null,
        importedAtIso: new Date().toISOString(),
        itemCount: input.data.items.length,
        namedItemCount: input.data.items.filter((item) => Boolean(item.displayName)).length,
        recipeCount: input.data.recipes.length,
        routeCount: input.data.acquisitionRoutes.length,
        rewardItemCount: new Set(input.data.acquisitionRoutes.map((route) => route.rewardItemId)).size,
        sourceKindCounts: sourceKinds,
        coverageByCategory,
        coverageByKind,
        issueCount: input.issues.length + integrityIssues.length,
        warningCount: Object.values(issueSummary).reduce((sum, count) => sum + count, 0),
        warningSummary: issueSummary,
        sourceDatasets: input.data.sources
            .filter((source) => source.source === "alecaframe")
            .map((source) => ({ dataset: source.dataset, ...(source.observedDate ? { observedDate: source.observedDate } : {}), ...(source.sourceUrl ? { sourceUrl: source.sourceUrl } : {}) }))
            .sort((a, b) => a.dataset.localeCompare(b.dataset)),
    };
    const routeSummaries = buildRouteSummaries(input.data.acquisitionRoutes);
    const relics = buildLocalRelicIndex(input.data.items, input.data.acquisitionRoutes);
    const database = await openDatabase();
    const transaction = database.transaction([...STORE_NAMES], "readwrite");
    const completion = transactionDone(transaction);
    const stores = Object.fromEntries(STORE_NAMES.map((name) => [name, transaction.objectStore(name)])) as Record<typeof STORE_NAMES[number], IDBObjectStore>;
    for (const name of STORE_NAMES) stores[name].clear();
    for (const item of input.data.items) stores.items.put(item);
    for (const recipe of input.data.recipes) stores.recipes.put(recipe);
    for (const route of input.data.acquisitionRoutes) stores.routes.put(route);
    for (const summary of routeSummaries) stores.routeIndex.put(summary);
    for (const relic of relics) stores.relicIndex.put(relic);
    stores.manifest.put(manifest);
    await completion;
    return manifest;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("Local AlecaFrame lookup failed."));
    });
}

export async function getAlecaFrameSupplementManifest(): Promise<AlecaFrameSupplementManifest | null> {
    const database = await openDatabase();
    const transaction = database.transaction("manifest", "readonly");
    return (await requestResult(transaction.objectStore("manifest").get("active"))) as AlecaFrameSupplementManifest | undefined ?? null;
}

export async function loadAlecaFrameSupplementForValidation(): Promise<{
    manifest: AlecaFrameSupplementManifest | null;
    items: CanonicalFarmingItem[];
    recipes: NormalizedRecipe[];
    routes: AcquisitionRoute[];
}> {
    const database = await openDatabase();
    const transaction = database.transaction(["manifest", "items", "recipes", "routes"], "readonly");
    const [manifest, items, recipes, routes] = await Promise.all([
        requestResult(transaction.objectStore("manifest").get("active")) as Promise<AlecaFrameSupplementManifest | undefined>,
        requestResult(transaction.objectStore("items").getAll()) as Promise<CanonicalFarmingItem[]>,
        requestResult(transaction.objectStore("recipes").getAll()) as Promise<NormalizedRecipe[]>,
        requestResult(transaction.objectStore("routes").getAll()) as Promise<AcquisitionRoute[]>,
    ]);
    return { manifest: manifest ?? null, items, recipes, routes };
}

export async function loadAlecaFrameSupplementRuntime(): Promise<AlecaFrameSupplementRuntime> {
    const database = await openDatabase();
    const transaction = database.transaction(["manifest", "items", "recipes", "routeIndex", "relicIndex"], "readonly");
    const [manifest, items, recipes, routeRows, relics] = await Promise.all([
        requestResult(transaction.objectStore("manifest").get("active")) as Promise<AlecaFrameSupplementManifest | undefined>,
        requestResult(transaction.objectStore("items").getAll()) as Promise<CanonicalFarmingItem[]>,
        requestResult(transaction.objectStore("recipes").getAll()) as Promise<NormalizedRecipe[]>,
        requestResult(transaction.objectStore("routeIndex").getAll()) as Promise<AlecaFrameRouteSummary[]>,
        requestResult(transaction.objectStore("relicIndex").getAll()) as Promise<LocalRelicEntry[]>,
    ]);
    if (!manifest && !runtime.manifest) return runtime;
    const routesByCatalogId = new Map(routeRows.map((row) => [row.catalogId, row]));
    const sourceOptionsById = new Map<string, AlecaFrameRouteSummaryOption>();
    for (const row of routeRows) for (const option of row.sourceOptions) sourceOptionsById.set(option.sourceId, option);
    const recipesByOutput = new Map<string, NormalizedRecipe[]>();
    const recipesByBlueprint = new Map<string, NormalizedRecipe[]>();
    const reverseDependencies = new Map<string, Array<{ recipeId: string; outputItemId: string; countPerAction: number }>>();
    for (const recipe of recipes) {
        const outputs = recipesByOutput.get(recipe.outputItemId) ?? [];
        outputs.push(recipe);
        recipesByOutput.set(recipe.outputItemId, outputs);
        for (const blueprint of recipe.blueprintRequirements) {
            const uses = recipesByBlueprint.get(blueprint.itemId) ?? [];
            uses.push(recipe);
            recipesByBlueprint.set(blueprint.itemId, uses);
        }
        const counts = new Map<string, number>();
        for (const ingredient of recipe.ingredients) counts.set(ingredient.itemId, (counts.get(ingredient.itemId) ?? 0) + ingredient.count);
        for (const [itemId, countPerAction] of counts) {
            const uses = reverseDependencies.get(itemId) ?? [];
            uses.push({ recipeId: recipe.id, outputItemId: recipe.outputItemId, countPerAction });
            reverseDependencies.set(itemId, uses);
        }
    }
    runtime = {
        manifest: manifest ?? null,
        items,
        recipes,
        recipesByOutput,
        recipesByBlueprint,
        reverseDependencies,
        relics,
        sourceOptionsById,
        routesByCatalogId,
        revision: runtime.revision + 1,
    };
    return runtime;
}

export async function removeAlecaFrameSupplement(): Promise<void> {
    const database = await openDatabase();
    const transaction = database.transaction([...STORE_NAMES], "readwrite");
    const completion = transactionDone(transaction);
    for (const name of STORE_NAMES) transaction.objectStore(name).clear();
    await completion;
    runtime = {
        manifest: null, items: [], recipes: [],
        recipesByOutput: new Map(), recipesByBlueprint: new Map(), reverseDependencies: new Map(), relics: [], sourceOptionsById: new Map(),
        routesByCatalogId: new Map(), revision: runtime.revision + 1,
    };
}

export async function getAlecaFrameRoutesByCatalogId(catalogId: string): Promise<AcquisitionRoute[]> {
    if (!runtime.manifest) return [];
    const database = await openDatabase();
    const transaction = database.transaction("routes", "readonly");
    const index = transaction.objectStore("routes").index("rewardItemId");
    return await requestResult(index.getAll(catalogId)) as AcquisitionRoute[];
}

export function getAlecaFrameRouteSummary(catalogId: string): AlecaFrameRouteSummary | null {
    return runtime.routesByCatalogId.get(catalogId) ?? null;
}

export function getAlecaFrameRuntime(): AlecaFrameSupplementRuntime {
    return runtime;
}

export function subscribeAlecaFrameRuntime(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function publishAlecaFrameRuntime(): void {
    for (const listener of listeners) listener();
}
