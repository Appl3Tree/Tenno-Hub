export type EquippedObservation = {
    slot: "suit" | "primary" | "secondary" | "melee";
    itemType: string;
    xp?: number;
    polarized?: number;
    focusLens?: string;
    configurationIndex?: number;
    slotPolarities?: Array<{ slot: number; polarity: string }>;
    features?: number;
    infestationDate?: string;
    skillTree?: string;
};

export type EquippedHeavyObservation = Omit<EquippedObservation, "slot" | "infestationDate"> & {
    slot: "heavy";
};

export type DecodedEquipmentFeatures = {
    hasCatalystOrReactor: boolean;
    hasExilusAdapter: boolean;
    hasArcaneAdapter: boolean;
};

export function decodeEquipmentFeatures(features: number | undefined): DecodedEquipmentFeatures {
    const mask = typeof features === "number" && Number.isSafeInteger(features) && features >= 0 ? features : 0;
    return {
        hasCatalystOrReactor: (mask & 1) !== 0,
        hasExilusAdapter: (mask & 2) !== 0,
        hasArcaneAdapter: (mask & 32) !== 0,
    };
}

const MAX_EQUIPPED_ARRAY_ITEMS = 100_000;
const MAX_EQUIPPED_STRING_LENGTH = 512;

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const lotusPath = (v: unknown): string | undefined =>
    typeof v === "string" && v.length <= MAX_EQUIPPED_STRING_LENGTH && /^\/Lotus\/[^\s]+$/.test(v) ? v : undefined;
const nonnegative = (v: unknown): number | undefined => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
const instanceId = (v: unknown): string | undefined =>
    object(v) && typeof v.$oid === "string" && v.$oid.length > 0 && v.$oid.length <= MAX_EQUIPPED_STRING_LENGTH ? v.$oid : undefined;
const trimmedString = (v: unknown): string | undefined =>
    typeof v === "string" && v.trim() && v.length <= 512 ? v.trim() : undefined;

function extendedIsoDate(value: unknown): string | undefined {
    const date = object(value) && "$date" in value ? value.$date : value;
    const raw = object(date) && typeof date.$numberLong === "string" && /^-?\d+$/.test(date.$numberLong)
        ? Number(date.$numberLong)
        : date;
    if (typeof raw !== "string" && (typeof raw !== "number" || !Number.isSafeInteger(raw))) return undefined;
    const parsed = new Date(raw);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined;
}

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
        const polarity =
            typeof entry.Value === "string" && Object.hasOwn(PROFILE_POLARITIES, entry.Value)
                ? PROFILE_POLARITIES[entry.Value]
                : undefined;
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
        const matches = entries.slice(0, MAX_EQUIPPED_ARRAY_ITEMS).filter(entry => object(entry) && instanceId(entry.ItemId) === reference);
        if (matches.length !== 1 || !object(matches[0])) continue;
        const entry = matches[0];
        const itemType = lotusPath(entry.ItemType);
        if (!itemType) continue;
        const index = nonnegative(selection?.mod);
        const features = nonnegative(entry.Features);
        const infestationDate = slot === "suit" ? extendedIsoDate(entry.InfestationDate) : undefined;
        const skillTree = trimmedString(entry.SkillTree);
        rows.push({
            slot,
            itemType,
            xp: nonnegative(entry.XP),
            polarized: nonnegative(entry.Polarized),
            slotPolarities: readSlotPolarities(entry.Polarity),
            focusLens: lotusPath(entry.FocusLens),
            ...(index !== undefined && index <= 2 ? { configurationIndex: index } : {}),
            ...(features !== undefined ? { features } : {}),
            ...(infestationDate !== undefined ? { infestationDate } : {}),
            ...(skillTree !== undefined ? { skillTree } : {}),
        });
    }
    return rows.length ? rows : undefined;
}

export function readEquippedHeavyObservation(preset: unknown, inventory: unknown): EquippedHeavyObservation | undefined {
    if (!object(preset) || !object(inventory)) return undefined;
    const selection = object(preset.h) ? preset.h : undefined;
    const reference = selection ? instanceId(selection.ItemId) : undefined;
    const entries = inventory.SpaceGuns;
    if (!reference || !Array.isArray(entries)) return undefined;
    const matches = entries.slice(0, MAX_EQUIPPED_ARRAY_ITEMS).filter((entry) => object(entry) && instanceId(entry.ItemId) === reference);
    if (matches.length !== 1 || !object(matches[0])) return undefined;
    const entry = matches[0];
    const itemType = lotusPath(entry.ItemType);
    if (!itemType) return undefined;
    const index = nonnegative(selection?.mod);
    const features = nonnegative(entry.Features);
    const skillTree = trimmedString(entry.SkillTree);
    return {
        slot: "heavy",
        itemType,
        xp: nonnegative(entry.XP),
        polarized: nonnegative(entry.Polarized),
        slotPolarities: readSlotPolarities(entry.Polarity),
        focusLens: lotusPath(entry.FocusLens),
        ...(index !== undefined && index <= 2 ? { configurationIndex: index } : {}),
        ...(features !== undefined ? { features } : {}),
        ...(skillTree !== undefined ? { skillTree } : {}),
    };
}
