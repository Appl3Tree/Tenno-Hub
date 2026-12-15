import { useSyncExternalStore } from "react";
import { getAlecaFrameRuntime, subscribeAlecaFrameRuntime } from "./alecaFrameLocalSupplement";

export function useAlecaFrameLocalSupplement() {
    return useSyncExternalStore(subscribeAlecaFrameRuntime, getAlecaFrameRuntime, getAlecaFrameRuntime);
}
