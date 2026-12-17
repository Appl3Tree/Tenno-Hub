import { CurrencyRewardSchema, currencyRewardBucket, currencyRewardBucketPath, type CurrencyReward } from "../../domain/items/currencyRewardData";

const buckets = new Map<number, Promise<Record<string, CurrencyReward[]>>>();

async function loadBucket(bucket: number): Promise<Record<string, CurrencyReward[]>> {
    const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
    const response = await fetch(base + currencyRewardBucketPath(bucket));
    if (!response.ok || !response.body) throw new Error("Currency rewards could not be loaded.");
    const encoding = response.headers.get("content-encoding")?.toLowerCase();
    const json: unknown = encoding && encoding !== "identity"
        ? await response.json()
        : await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
    if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("Invalid currency reward data.");
    return Object.fromEntries(Object.entries(json).map(([id, values]) => [id, CurrencyRewardSchema.array().parse(values)]));
}

export async function getCurrencyRewardsForSource(sourceId: string): Promise<CurrencyReward[]> {
    const indexRisk = sourceId.match(/^data:node\/neptune\/the-index-endurance-(low|medium|high)-risk$/)?.[1];
    const canonicalSourceId = indexRisk ? "data:node/neptune/the-index-endurance" : sourceId;
    const bucket = currencyRewardBucket(canonicalSourceId);
    let pending = buckets.get(bucket);
    if (!pending) {
        if (buckets.size >= 8) buckets.delete(buckets.keys().next().value!);
        pending = loadBucket(bucket).catch(error => { buckets.delete(bucket); throw error; });
        buckets.set(bucket, pending);
    }
    const rewards = (await pending)[canonicalSourceId] ?? [];
    return indexRisk ? rewards.filter(reward => reward.indexWager?.risk.toLowerCase() === indexRisk) : rewards;
}
