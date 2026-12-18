/** Published Void Surplus table. The generator checks every row against the
 * pinned official table. Timed rewards use applied-effect identities and route durations. */
export const VOID_SURPLUS_SOURCE = "data:vendor/baro-ki-teer/void-surplus";
export const VOID_SURPLUS_REWARDS = [
    ["2X Forma", "Built Forma", 2, .10],
    ["10X Aya", "Aya", 10, .10],
    ["Orokin Catalyst Blueprint", "Orokin Catalyst Blueprint", 1, .08],
    ["Orokin Reactor Blueprint", "Orokin Reactor Blueprint", 1, .08],
    ["Exilus Warframe Adapter", "Exilus Warframe Adapter", 1, .08],
    ["Exilus Weapon Adapter", "Exilus Weapon Adapter", 1, .08],
    ["Credit Booster", "24-hour Credit Booster", 1, .07],
    ["Resource Booster", "24-hour Resource Booster", 1, .07],
    ["Resource Drop Chance Booster", "24-hour Resource Drop Chance Booster", 1, .07],
    ["Affinity Booster", "24-hour Affinity Booster", 1, .07],
    ["Mod Drop Chance Booster", "24-hour Mod Drop Chance Booster", 1, .07],
    ["10X Universal Medallions", "Universal Medallion", 10, .04],
    ["Omni Forma", "Built Omni Forma", 1, .025],
    ["1000X Ducats", "Orokin Ducats", 1000, .02],
    ["15000 Endo", "Endo", 15000, .02],
    ["35000X Kuva", "Kuva", 35000, .02],
    ["Legendary Core", "Legendary Core", 1, .005],
] as const;
