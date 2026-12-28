export interface CatalogMediaManifestDoc {
    schemaVersion: number;
    assets: string[];
    spoilerPrereqs: string[];
    relicEraAssets: Record<string, [number, number, number, number]>;
    entries: Record<string, [number, number, string?, number?]>;
    aliases: Record<string, string>;
    uniqueNames: Record<string, string>;
}

export type CatalogMediaManifestPayload =
    | { type: "decode"; bytes: ArrayBuffer; rawGzip: boolean }
    | { type: "next" };

export type CatalogMediaManifestMessage =
    | { type: "header"; header: Omit<CatalogMediaManifestDoc, "entries" | "uniqueNames"> }
    | { type: "entries"; rows: CatalogMediaManifestDoc["entries"] }
    | { type: "uniqueNames"; rows: CatalogMediaManifestDoc["uniqueNames"] }
    | { type: "complete" }
    | { type: "unavailable" };

export async function decodeCatalogMediaManifest(source: Response | ArrayBuffer, rawGzip: boolean): Promise<CatalogMediaManifestDoc | null> {
    const response = source instanceof Response ? source : new Response(new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) {
            controller.enqueue(new Uint8Array(source));
            controller.close();
        },
    }));
    const decoded = rawGzip && response.body && typeof DecompressionStream !== "undefined"
        ? new Response(response.body.pipeThrough(new DecompressionStream("gzip"))) : response;
    const doc = await decoded.json() as CatalogMediaManifestDoc | null;
    return doc && typeof doc === "object" && Array.isArray(doc.assets) && doc.entries ? doc : null;
}
