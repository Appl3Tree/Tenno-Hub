import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { FORMA_ID } from "./reconcileFormaMarket";

export const FORMA_BLUEPRINT_ID = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
export const FORMA_TESHIN_SOURCE = "data:vendor/steel-path/teshin";
export const FORMA_HEX_SOURCE = "data:quest/the-hex";
export const FORMA_CALENDAR_SOURCE = "data:activity/1999-calendar";
export const FORMA_ACRITHIS_SOURCE = "data:vendor/duviri/acrithis";
export const FORMA_TRIBUTE_SOURCE = "data:system/daily-tribute";

const wiki = (page: string, field: string): SourceEvidence => ({
    source: "warframe-wiki", dataset: "Warframe Wiki: " + page,
    sourceUrl: "https://wiki.warframe.com/w/" + page, field, confidence: "verified",
});
const hexOfficial: SourceEvidence = { source: "official", dataset: "Warframe Update 38: The Hex",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-0-0", field: "Quest completion rewards and prerequisites", confidence: "verified" };

export function buildFormaProgressionRewards(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const ids = ["teshin", "hex", "calendar-built", "calendar-blueprint", "acrithis", "tribute-blueprint", "tribute-evergreen"];
    if (!catalog[FORMA_ID] || !catalog[FORMA_BLUEPRINT_ID] || ids.some(id => routes.some(r => r.id === "route:forma-progression/" + id)))
        throw new Error("Forma progression identities changed; review the reward sources.");
    const existing = new Set(routes.map(r => r.rewardItemId + "|" + r.sourceId));
    const expected = [[FORMA_ID, FORMA_TESHIN_SOURCE], [FORMA_ID, FORMA_HEX_SOURCE], [FORMA_ID, FORMA_CALENDAR_SOURCE],
        [FORMA_BLUEPRINT_ID, FORMA_CALENDAR_SOURCE], [FORMA_BLUEPRINT_ID, FORMA_ACRITHIS_SOURCE],
        [FORMA_BLUEPRINT_ID, FORMA_TRIBUTE_SOURCE], [FORMA_ID, FORMA_TRIBUTE_SOURCE]];
    if (expected.some(([item, source]) => existing.has(item + "|" + source)))
        throw new Error("A Forma progression source already exists; reconcile it before adding another.");
    const make = (id: string, rewardItemId: string, sourceId: string, sourceKind: AcquisitionRoute["sourceKind"],
        evidence: SourceEvidence, details: Partial<AcquisitionRoute>): AcquisitionRoute => AcquisitionRouteSchema.parse({
        id: "route:forma-progression/" + id, rewardItemId, sourceId, sourceKind, context: {},
        rewardAlias: { value: rewardItemId === FORMA_ID ? "Forma" : "Forma Blueprint", scope: "exact-source",
            sourceDataset: evidence.dataset, rationale: "The source identifies the built item or blueprint explicitly.", evidence },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence], ...details,
    });
    const teshin = wiki("Steel_Essence", "Weekly rotating offer of three Forma for 75 Steel Essence");
    const calendar = wiki("1999_Calendar", "Monthly prize choices include built Forma or a Forma Blueprint");
    const tribute = wiki("Daily_Tribute", "Non-milestone Forma Blueprint reward and daily scaling");
    const unknownCalendar = { kind: "unknown" as const, reason: "The chance of a Forma prize appearing is not published." };
    const calendarDetails = { context: { locationLabel: "Pom-2 PC", availabilityWindow: "Monthly prizes within the current season",
        variant: "Complete a To Do challenge and select the offered prize" }, prerequisitesDisposition: "known" as const,
        prerequisites: [{ kind: "quest" as const, id: "quest_the_hex" }], chance: unknownCalendar };
    const tributeDetails = { context: { locationLabel: "Daily Tribute", availabilityWindow: "Non-milestone login",
        variant: "Quantity scales as rounded (1 + login day / 400), capped at day 3000" },
        quantityMin: 1, quantityMax: 9, chance: { kind: "unknown" as const,
            reason: "The Wiki gives an approximate rate conditional on no coupon or milestone; the complete login distribution is unpublished." } };
    return [
        make("teshin", FORMA_ID, FORMA_TESHIN_SOURCE, "vendor", teshin, {
            quantityMin: 3, quantityMax: 3, context: { vendorId: FORMA_TESHIN_SOURCE, locationLabel: "Teshin, Relay",
                rotation: "Steel Path Honors", availabilityWindow: "Once during the Forma week of the 8-week rotation" },
            costsDisposition: "known", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 75 }],
            prerequisites: [{ kind: "steel-path", id: "activity_steel_path_honors" }],
        }),
        make("hex", FORMA_ID, FORMA_HEX_SOURCE, "quest", hexOfficial, {
            context: { locationLabel: "The Hex", availabilityWindow: "One-time quest completion", variant: "Quest completion inbox" },
            prerequisites: [{ kind: "quest", id: "quest_the_lotus_eaters" }, { kind: "quest", id: "quest_the_duviri_paradox" }],
        }),
        make("calendar-built", FORMA_ID, FORMA_CALENDAR_SOURCE, "other", calendar, calendarDetails),
        make("calendar-blueprint", FORMA_BLUEPRINT_ID, FORMA_CALENDAR_SOURCE, "other", calendar, calendarDetails),
        make("acrithis", FORMA_BLUEPRINT_ID, FORMA_ACRITHIS_SOURCE, "vendor", wiki("Acrithis", "Weekly rotating Forma Blueprint for 10 Pathos Clamps"), {
            context: { vendorId: FORMA_ACRITHIS_SOURCE, locationLabel: "Acrithis, Duviri", rotation: "Weekly Wares",
                availabilityWindow: "Weekly rotation, resets Monday 00:00 UTC" },
            costsDisposition: "known", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 10 }],
            prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }],
        }),
        make("tribute-blueprint", FORMA_BLUEPRINT_ID, FORMA_TRIBUTE_SOURCE, "other", tribute, tributeDetails),
        make("tribute-evergreen", FORMA_ID, FORMA_TRIBUTE_SOURCE, "other", wiki("Daily_Tribute", "Evergreen milestone A offers three Forma"), {
            quantityMin: 3, quantityMax: 3, context: { locationLabel: "Daily Tribute", rotation: "Evergreen choices A",
                availabilityWindow: "Evergreen milestone after day 1000", variant: "Choose three built Forma" },
        }),
    ];
}
