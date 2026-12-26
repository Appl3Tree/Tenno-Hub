import { PR } from "../ids/prereqIds";

/** Main blueprints granted once by these quests. */
export const QUEST_BLUEPRINT_REWARDS = new Map<string, { sourceId: string; questId: string }>([
    ["items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoBlueprint", { sourceId: "data:quest/tau", questId: PR.TAU_QUEST }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/BrawlerBlueprint", { sourceId: "data:quest/the-jordas-precept", questId: PR.JORDAS_PRECEPT }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBlueprint", { sourceId: "data:quest/the-new-strange", questId: PR.NEW_STRANGE }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/GlassBlueprint", { sourceId: "data:quest/sayas-vigil", questId: PR.SAYA_VIGIL }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/GarudaBlueprint", { sourceId: "data:quest/vox-solaris", questId: PR.VOX_SOLARIS }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/PriestBlueprint", { sourceId: "data:quest/chains-of-harrow", questId: PR.CHAINS_HARROW }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/MummyBlueprint", { sourceId: "data:quest/sands-of-inaros", questId: PR.SANDS_INAROS }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/NidusBlueprint", { sourceId: "data:quest/the-glast-gambit", questId: PR.GLAST_GAMBIT }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/OctaviaBlueprint", { sourceId: "data:quest/octavias-anthem", questId: PR.OCTAVIA_ANTHEM }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/ProteaBlueprint", { sourceId: "data:quest/the-deadlock-protocol", questId: PR.DEADLOCK_PROTOCOL }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/RevenantBlueprint", { sourceId: "data:quest/mask-of-the-revenant", questId: PR.MASK_REVENANT }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/WraithBlueprint", { sourceId: "data:quest/call-of-the-tempestarii", questId: PR.CALL_TEMPESTARII }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/FairyBlueprint", { sourceId: "data:quest/the-silver-grove", questId: PR.SILVER_GROVE }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/BrokenFrameBlueprint", { sourceId: "data:quest/heart-of-deimos", questId: PR.HEART_OF_DEIMOS }],
    ["items:/Lotus/Types/Recipes/WarframeRecipes/YareliBlueprint", { sourceId: "data:quest/the-waverider", questId: PR.WAVERIDER }],
]);
