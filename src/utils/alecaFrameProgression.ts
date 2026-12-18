import questMap from "../data/_generated/quest-profile-map.auto.json";
import { parseProfileImportText, type ProfileImportResult } from "./profileImport";
import { unwrapAlecaFrameInventory } from "./alecaFrameImport";

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Only adapt sections with the same documented record shapes as profile viewing data.
 * The caller reviews and opts in to progression separately from inventory.
 */
export function readAlecaFrameProgression(input: unknown): { accountId?: string; parsed?: ProfileImportResult; completedQuestIds?: string[]; sections: string[] } {
    const root = unwrapAlecaFrameInventory(input);
    if (!object(root)) return { sections: [] };
    const accountId = object(root.AccountId) ? root.AccountId.$oid : root.AccountId ?? root.accountId;
    const id = typeof accountId === "string" && accountId.trim() ? accountId : undefined;
    const adapted: Record<string, unknown> = id ? { AccountId: { $oid: id } } : {};
    const sections: string[] = [];
    for (const [key, required] of [["Affiliations", "Tag"], ["Missions", "Tag"], ["ChallengeProgress", "Name"]] as const) {
        if (Array.isArray(root[key]) && root[key].some(entry => object(entry) && typeof entry[required] === "string")) {
            adapted[key] = root[key];
            sections.push(key);
        }
    }
    if (object(root.PlayerSkills) && Object.entries(root.PlayerSkills).some(([key, value]) =>
        /^LP[PS]_/.test(key) && typeof value === "number" && Number.isSafeInteger(value))) {
        adapted.PlayerSkills = root.PlayerSkills;
        sections.push("PlayerSkills");
    }
    if (Array.isArray(root.XPInfo) && root.XPInfo.some(entry => object(entry) &&
        typeof entry.ItemType === "string" && typeof entry.XP === "number")) {
        adapted.LoadOutInventory = { XPInfo: root.XPInfo };
        sections.push("XPInfo");
    }
    const questPaths = questMap as Record<string, string>;
    const completedQuestIds = [...new Set((Array.isArray(root.QuestKeys) ? root.QuestKeys : []).flatMap(entry =>
        object(entry) && entry.Completed === true && typeof entry.ItemType === "string" && Object.hasOwn(questPaths, entry.ItemType)
            ? [questPaths[entry.ItemType]!] : []))].sort();
    if (completedQuestIds.length) sections.push("QuestKeys");
    if (!sections.length) return { accountId: id, sections };
    const parsed = parseProfileImportText(JSON.stringify(adapted));
    if (parsed.accountObservations) {
        parsed.accountObservations.source = "alecaframe";
        // Matching field names do not establish the same standing coordinate semantics.
        // The optional AlecaFrame adapter has no documented standing-coordinate contract.
        // Keep its raw values and rank until its source format establishes that contract.
        parsed.syndicates = parsed.syndicates.map(row => ({
            ...row, standing: undefined, standingKnown: false, standingSource: undefined
        }));
    }
    return { accountId: id, parsed, completedQuestIds, sections };
}
