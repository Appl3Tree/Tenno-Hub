import questMap from "../data/_generated/quest-profile-map.auto.json";
import {
  AFFILIATION_TAG_TO_SYNDICATE_ID, SYNDICATE_MAX_RANK, SYNDICATE_MIN_RANK,
} from "./profileImport";

export interface ExplicitAlecaFrameProgression {
  completedQuestIds: string[];
  syndicateRanks: Array<{ id: string; rank: number }>;
}

/** Only explicit completion flags and ranks are evidence. Node introductions,
 * junction reward claims and owned items do not establish completion. */
export function parseExplicitAlecaFrameProgression(value: unknown): ExplicitAlecaFrameProgression {
  const result: ExplicitAlecaFrameProgression = { completedQuestIds: [], syndicateRanks: [] };
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const root = value as Record<string, unknown>;
  const paths = questMap as Record<string, string>;
  const quests = new Set<string>();
  for (const entry of Array.isArray(root.QuestKeys) ? root.QuestKeys : []) {
    if (!entry || typeof entry !== "object" || entry.Completed !== true || typeof entry.ItemType !== "string") continue;
    if (Object.hasOwn(paths, entry.ItemType)) quests.add(paths[entry.ItemType]!);
  }
  const ranks = new Map<string, number>();
  for (const entry of Array.isArray(root.Affiliations) ? root.Affiliations : []) {
    if (!entry || typeof entry !== "object" || typeof entry.Tag !== "string" ||
        !Object.hasOwn(AFFILIATION_TAG_TO_SYNDICATE_ID, entry.Tag) || !Number.isInteger(entry.Title) ||
        (entry.Initiated !== true && entry.Title === 0)) continue;
    const id = AFFILIATION_TAG_TO_SYNDICATE_ID[entry.Tag];
    if (!id || entry.Title < (SYNDICATE_MIN_RANK[id] ?? 0) || entry.Title > (SYNDICATE_MAX_RANK[id] ?? 5)) continue;
    // Multiple Nightwave seasons share an identity; retain the highest rank.
    ranks.set(id, Math.max(ranks.get(id) ?? -Infinity, entry.Title));
  }
  result.completedQuestIds = [...quests].sort();
  result.syndicateRanks = [...ranks].sort(([a], [b]) => a.localeCompare(b)).map(([id, rank]) => ({ id, rank }));
  return result;
}
