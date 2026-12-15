import sevenZipWasmUrl from "7z-wasm/7zz.wasm?url";
import { decodeAlecaFrameArchive } from "../domain/items/alecaFrameArchiveDecoder";
import { loadAlecaFrameSupplementForValidation, persistAlecaFrameSupplement } from "../domain/items/alecaFrameLocalSupplement";
import { FARMING_DATA_SCHEMA_VERSION, auditNormalizedFarmingData } from "../domain/items/normalizedFarmingData";

type WorkerRequest =
    | { type: "import"; bytes: ArrayBuffer; archiveLastModifiedMs: number | null }
    | { type: "validate" };

type WorkerScope = {
    onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
    postMessage(message: unknown): void;
};
const scope = globalThis as unknown as WorkerScope;

function report(stage: string, counts: Record<string, number> = {}): void {
    scope.postMessage({ type: "progress", stage, counts });
}

function safeError(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.length > 500 ? `${message.slice(0, 500)}…` : message;
}

async function processArchive(request: Extract<WorkerRequest, { type: "import" }>): Promise<void> {
    const decoded = await decodeAlecaFrameArchive(request.bytes, sevenZipWasmUrl, report);
    const manifest = await persistAlecaFrameSupplement({
        ...decoded,
        archiveBytes: request.bytes.byteLength,
        archiveLastModifiedMs: request.archiveLastModifiedMs,
    });
    report("persisted", { itemCount: manifest.itemCount, recipeCount: manifest.recipeCount, routeCount: manifest.routeCount });
    scope.postMessage({ type: "complete", manifest });
}

async function validateStoredDataset(): Promise<void> {
    const stored = await loadAlecaFrameSupplementForValidation();
    if (!stored.manifest) throw new Error("There is no local AlecaFrame supplement to validate.");
    report("validation-start", { items: stored.items.length, recipes: stored.recipes.length, routes: stored.routes.length });
    const issues = auditNormalizedFarmingData({
        schemaVersion: FARMING_DATA_SCHEMA_VERSION,
        sources: stored.manifest.sourceDatasets.map((source) => ({
            source: "alecaframe" as const,
            dataset: source.dataset,
            sha256: stored.manifest!.sourceSha256,
            licenseDisposition: "local-only" as const,
            ...(source.observedDate ? { observedDate: source.observedDate } : {}),
            ...(source.sourceUrl ? { sourceUrl: source.sourceUrl } : {}),
        })),
        items: stored.items,
        recipes: stored.recipes,
        acquisitionRoutes: stored.routes,
    });
    const countMismatch = stored.items.length !== stored.manifest.itemCount
        || stored.recipes.length !== stored.manifest.recipeCount
        || stored.routes.length !== stored.manifest.routeCount;
    const errors = issues.filter((issue) => issue.severity === "error");
    scope.postMessage({
        type: "validated",
        itemCount: stored.items.length,
        recipeCount: stored.recipes.length,
        routeCount: stored.routes.length,
        issueCount: issues.length + Number(countMismatch),
        errorCount: errors.length + Number(countMismatch),
        issueSummary: issues.reduce<Record<string, number>>((summary, issue) => {
            summary[issue.code] = (summary[issue.code] ?? 0) + 1;
            return summary;
        }, {}),
    });
}

scope.onmessage = (event) => {
    if (event.data?.type === "import") {
        void processArchive(event.data).catch((error: unknown) => scope.postMessage({ type: "error", message: safeError(error) }));
    } else if (event.data?.type === "validate") {
        void validateStoredDataset().catch((error: unknown) => scope.postMessage({ type: "error", message: safeError(error) }));
    }
};
