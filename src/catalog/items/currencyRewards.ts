import {
    fetchAcquisitionAssetJson,
    getActiveAcquisitionManifest,
    type ReadableAcquisitionManifest,
} from "../../domain/items/acquisitionAssetManifest";
import { CurrencyRewardSchema, currencyRewardBucket, type CurrencyReward } from "../../domain/items/currencyRewardData";

const MAX_CACHED_BUCKETS = 8;
const buckets = new Map<string, Promise<Record<string, CurrencyReward[]>>>();

function loadBucket(bucket: number, manifest: ReadableAcquisitionManifest): Promise<Record<string, CurrencyReward[]>> {
    const key = `${manifest.manifestVersion}::${bucket}`;
    const cached = buckets.get(key);
    if (cached) {
        buckets.delete(key);
        buckets.set(key, cached);
        return cached;
    }
    const pending = fetchAcquisitionAssetJson("currencyReward", bucket, manifest).then((json) => {
        if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("Invalid currency reward data.");
        const parsed: Record<string, CurrencyReward[]> = {};
        for (const [id, values] of Object.entries(json)) {
            if (currencyRewardBucket(id) !== bucket) throw new Error("Currency reward is in the wrong bucket.");
            parsed[id] = CurrencyRewardSchema.array().parse(values);
        }
        return parsed;
    }).catch((error: unknown) => {
        if (buckets.get(key) === pending) buckets.delete(key);
        throw error;
    });
    buckets.set(key, pending);
    if (buckets.size > MAX_CACHED_BUCKETS) buckets.delete(buckets.keys().next().value!);
    return pending;
}

export async function getCurrencyRewardsForSource(
    sourceId: string,
    manifest = getActiveAcquisitionManifest(),
): Promise<CurrencyReward[]> {
    const indexRisk = sourceId.match(/^data:node\/neptune\/the-index-endurance-(low|medium|high)-risk$/)?.[1];
    const canonicalSourceId = indexRisk ? "data:node/neptune/the-index-endurance" : sourceId;
    const rewards = (await loadBucket(currencyRewardBucket(canonicalSourceId), manifest))[canonicalSourceId] ?? [];
    return indexRisk ? rewards.filter(reward => reward.indexWager?.risk.toLowerCase() === indexRisk) : rewards;
}
