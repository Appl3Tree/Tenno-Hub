export type EquippedObservation = {
    slot: "suit" | "primary" | "secondary" | "melee";
    itemType: string;
    xp?: number;
    polarized?: number;
    focusLens?: string;
    configurationIndex?: number;
    slotPolarities?: Array<{ slot: number; polarity: string }>;
};

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const lotusPath = (v: unknown): string | undefined => typeof v === "string" && /^\/Lotus\/[^\s]+$/.test(v) ? v : undefined;
const nonnegative = (v: unknown): number | undefined => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
const instanceId = (v: unknown): string | undefined => object(v) && typeof v.$oid === "string" && v.$oid ? v.$oid : undefined;

// Profile polarity names documented by the independent player-build importer.
// https://github.com/JAYST3AM/wfm-dashboard/blob/main/docs/player-build-import.md
const PROFILE_POLARITIES: Record<string, string> = {
    AP_ATTACK: "madurai", AP_DEFENSE: "vazarin", AP_TACTIC: "naramon",
    AP_POWER: "zenurik", AP_UNIVERSAL: "omni"
};

export function readSlotPolarities(value: unknown): EquippedObservation["slotPolarities"] {
    if (!Array.isArray(value) || value.length > 12) return undefined;
    const seen = new Set<number>();
    const result: NonNullable<EquippedObservation["slotPolarities"]> = [];
    for (const entry of value) {
        if (!object(entry)) return undefined;
        const slot = nonnegative(entry.Slot);
        const polarity = typeof entry.Value === "string" ? PROFILE_POLARITIES[entry.Value] : undefined;
        if (slot === undefined || slot > 11 || !polarity || seen.has(slot)) return undefined;
        seen.add(slot);
        result.push({ slot, polarity });
    }
    return result;
}

/** Join the reported preset to its inventory instances without retaining instance IDs. */
export function readEquippedObservations(preset: unknown, inventory: unknown): EquippedObservation[] | undefined {
    if (!object(preset) || !object(inventory)) return undefined;
    const slots = [["s", "Suits", "suit"], ["l", "LongGuns", "primary"],
        ["p", "Pistols", "secondary"], ["m", "Melee", "melee"]] as const;
    const rows: EquippedObservation[] = [];
    for (const [key, group, slot] of slots) {
        const selection = object(preset[key]) ? preset[key] : undefined;
        const reference = selection ? instanceId(selection.ItemId) : undefined;
        const entries = inventory[group];
        if (!reference || !Array.isArray(entries)) continue;
        const matches = entries.filter(entry => object(entry) && instanceId(entry.ItemId) === reference);
        if (matches.length !== 1 || !object(matches[0])) continue;
        const entry = matches[0];
        const itemType = lotusPath(entry.ItemType);
        if (!itemType) continue;
        const index = nonnegative(selection?.mod);
        rows.push({ slot, itemType, xp: nonnegative(entry.XP), polarized: nonnegative(entry.Polarized),
            slotPolarities: readSlotPolarities(entry.Polarity),
            focusLens: lotusPath(entry.FocusLens), ...(index !== undefined && index <= 2 ? { configurationIndex: index } : {}) });
    }
    return rows.length ? rows : undefined;
}
