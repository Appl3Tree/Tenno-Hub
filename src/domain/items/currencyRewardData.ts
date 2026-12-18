import { z } from "zod";
import { AcquisitionChanceSchema, AcquisitionContextSchema, CurrencyCostSchema, SourceEvidenceSchema } from "./normalizedFarmingData";

export const RewardCurrencyIdSchema = z.enum(["currency:credits", "currency:endo"]);
export const CurrencyRewardSchema = z.object({
    id: z.string().min(1),
    currencyId: RewardCurrencyIdSchema,
    sourceId: z.string().min(1),
    sourceKind: z.enum(["mission", "enemy", "other", "vendor"]),
    context: AcquisitionContextSchema,
    unitsPerBundle: z.number().int().positive(),
    bundleCount: z.number().int().positive(),
    matchingSlot: z.number().int().positive().optional(),
    publishedSlotChances: z.array(z.number().min(0).max(1)).min(2).optional(),
    indexWager: z.object({
        risk: z.enum(["Low", "Medium", "High"]),
        entryCredits: z.number().int().positive(),
        payment: z.literal("once-per-match"),
        pointTarget: z.number().int().positive(),
    }).strict().optional(),
    sourceLabel: z.string().min(1),
    chance: AcquisitionChanceSchema,
    availability: z.enum(["unknown", "rotational"]),
    costs: z.array(CurrencyCostSchema).optional(),
    evidence: z.array(SourceEvidenceSchema).min(1),
}).strict();
export type CurrencyReward = z.infer<typeof CurrencyRewardSchema>;

export const CURRENCY_REWARD_BUCKET_COUNT = 32;
export function currencyRewardBucket(sourceId: string): number {
    let hash = 2166136261;
    for (let i = 0; i < sourceId.length; i++) hash = Math.imul(hash ^ sourceId.charCodeAt(i), 16777619);
    return (hash >>> 0) % CURRENCY_REWARD_BUCKET_COUNT;
}
export function currencyRewardBucketPath(bucket: number): string {
    if (!Number.isInteger(bucket) || bucket < 0 || bucket >= CURRENCY_REWARD_BUCKET_COUNT) throw new Error("Invalid currency reward bucket.");
    return `data/currency-rewards/v1/${String(bucket).padStart(2, "0")}.json.gz`;
}
/** Star Chart node IDs preserve the mission path used by the official table. */
export function currencySourceForStarChartNode(nodeId: string | null): string | null {
    if (!nodeId?.startsWith("node:mr/")) return null;
    const path = nodeId.slice("node:mr/".length);
    const cache = path.endsWith("-(caches)");
    let [region, node] = (cache ? path.slice(0, -"-(caches)".length) : path).split("/");
    if (!region || !node) return null;
    if (region === "eris") region = "eris-mortem";
    if (region === "veil") region = "veil-proxima";
    if (cache && region === "veil-proxima") {
        const aliases: Record<string, string> = { "h-2-cloud": "h2-cloud", "lu-yan": "luyan", "r-9-cloud": "r9-cloud" };
        node = aliases[node] ?? node;
    }
    if (cache && region === "venus" && node === "orvin-haarc") node = "orvinhaarc";
    if (cache && region === "neptune" && node === "nu-gua-mines") node = "nugua-mines";
    return "data:node/" + region + "/" + node + (cache ? "-caches" : "");
}

/** Preserve the local name for Credits in Tau while keeping one currency balance. */
export function currencyRewardDisplayName(reward: Pick<CurrencyReward, "currencyId" | "sourceLabel">): string {
    if (reward.currencyId === "currency:endo") return "Endo";
    if (/\bBits Cache$/i.test(reward.sourceLabel)) return "Bits";
    if (/\bHöllars Cache$/i.test(reward.sourceLabel)) return "Höllars";
    return "Credits";
}