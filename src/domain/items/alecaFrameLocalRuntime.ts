import { installAlecaFrameCatalogOverlay } from "../catalog/loadFullCatalog";
import {
    loadAlecaFrameSupplementRuntime,
    getAlecaFrameRuntime,
    publishAlecaFrameRuntime,
    removeAlecaFrameSupplement,
    type AlecaFrameSupplementRuntime,
} from "./alecaFrameLocalSupplement";

const CHANNEL_NAME = "tenno-hub-alecaframe-updates";
let channel: BroadcastChannel | null = null;

function updateChannel(): BroadcastChannel | null {
    if (typeof BroadcastChannel === "undefined") return null;
    channel ??= new BroadcastChannel(CHANNEL_NAME);
    return channel;
}

export async function activateAlecaFrameSupplement(broadcast = false): Promise<AlecaFrameSupplementRuntime> {
    const previous = getAlecaFrameRuntime().revision;
    const runtime = await loadAlecaFrameSupplementRuntime();
    if (runtime.revision !== previous) {
        installAlecaFrameCatalogOverlay(runtime.items);
        publishAlecaFrameRuntime();
    }
    if (broadcast) updateChannel()?.postMessage("changed");
    return runtime;
}

export async function removeAlecaFrameSupplementAndDeactivate(broadcast = true): Promise<void> {
    await removeAlecaFrameSupplement();
    installAlecaFrameCatalogOverlay([]);
    publishAlecaFrameRuntime();
    if (broadcast) updateChannel()?.postMessage("changed");
}

export function listenForAlecaFrameUpdates(): () => void {
    const current = updateChannel();
    if (!current) return () => undefined;
    const onMessage = (event: MessageEvent<unknown>) => {
        if (event.data === "changed") void activateAlecaFrameSupplement().catch(() => undefined);
    };
    current.addEventListener("message", onMessage);
    return () => current.removeEventListener("message", onMessage);
}
