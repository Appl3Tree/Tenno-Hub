import { z } from "zod";

const MAX_LABEL_LENGTH = 512;
const sourceRecord = z.record(z.string(), z.unknown());

function readNumber(value: unknown): number | undefined {
    if (typeof value === "string" && value.trim()) value = Number(value);
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Keep only the weekly initiative values shown to players, including supported legacy aliases. */
export function projectWeeklyInitiativeRecord(input: unknown): Record<string, unknown> | undefined {
    const parsed = sourceRecord.safeParse(input);
    if (!parsed.success) return undefined;
    const value = parsed.data;
    const entry: Record<string, unknown> = {};
    const week = readNumber(value.WeekCount ?? value.weekCount ?? value.week);
    const progress = readNumber(value.Progress ?? value.progress);
    const region = value.BonusRegion ?? value.bonusRegion;
    if (week !== undefined) entry.WeekCount = week;
    if (progress !== undefined) entry.Progress = progress;
    if (typeof region === "string" && region.length <= MAX_LABEL_LENGTH) entry.BonusRegion = region;
    const rewards = value.Rewards ?? value.rewards ?? value.rewwards;
    if (Array.isArray(rewards)) {
        const projected = [];
        for (const raw of rewards) {
            const parsedReward = sourceRecord.safeParse(raw);
            if (!parsedReward.success) continue;
            const reward = parsedReward.data;
            const threshold = readNumber(reward.PointThreshold ?? reward.pointThreshold);
            if (threshold === undefined || threshold <= 0) continue;
            const name = reward.Reward ?? reward.reward;
            const count = readNumber(reward.ItemCount ?? reward.itemCount);
            projected.push({
                PointThreshold: threshold,
                ...(typeof name === "string" && name.length <= MAX_LABEL_LENGTH ? { Reward: name } : {}),
                ...(count === undefined ? {} : { ItemCount: count }),
                ...(typeof reward.RewardClaimed === "boolean" ? { RewardClaimed: reward.RewardClaimed } : {}),
            });
            if (projected.length === 64) break;
        }
        if (projected.length) entry.Rewards = projected;
    }
    return entry;
}
