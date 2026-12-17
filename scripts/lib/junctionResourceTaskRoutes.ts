import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

// Update 39 assigns these resources to tasks, independently of Specter completion.
// Tasks can be completed early, but rewards require access to the Junction.
const tasks = [
    { source: "saturn/scan-enemies", item: "MiscItems/NeuralSensor", name: "Neural Sensors", quantity: 3,
        stage: "Fully scan one enemy type in the Codex", gate: PR.JUNCTION_JUPITER_EUROPA },
    { source: "saturn/dissolve-mods", item: "MiscItems/Rubedo", name: "Rubedo", quantity: 500,
        stage: "Dissolve 5 Mods", gate: PR.JUNCTION_JUPITER_EUROPA },
    { source: "uranus/survival-titan", item: "MiscItems/OrokinCell", name: "Orokin Cells", quantity: 10,
        stage: "Complete 20 minutes of Survival at Titan", gate: PR.JUNCTION_EUROPA_SATURN },
    { source: "neptune/melee-only", item: "MiscItems/Tellurium", name: "Tellurium", quantity: 3,
        stage: "Complete a Uranus mission with only a melee weapon equipped", gate: PR.JUNCTION_SATURN_URANUS },
    { source: "neptune/rescue-caliban", item: "Research/ChemComponent", name: "Detonite Injector", quantity: 5,
        stage: "Complete a Rescue mission at Caliban", gate: PR.JUNCTION_SATURN_URANUS },
    { source: "pluto/invasion", item: "Research/EnergyComponent", name: "Fieldron", quantity: 10,
        stage: "Complete the same Invasion three times for one faction", gate: PR.JUNCTION_URANUS_NEPTUNE },
    { source: "eris/war-within", item: null, path: "RailjackMiscItems/CarbidesRailjackItem", name: "Carbides", quantity: 15,
        stage: "Complete The War Within", gate: PR.JUNCTION_NEPTUNE_PLUTO },
    { source: "sedna/ambulas", item: "MiscItems/Cryotic", name: "Cryotic", quantity: 1500,
        stage: "Defeat Ambulas at Hades", gate: PR.JUNCTION_PLUTO_SEDNA },
];

export function buildJunctionResourceTaskRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const evidence = { source: "official" as const, dataset: "Update 39 Junction tasks",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
        field: "Junction task rewards and claim access", confidence: "verified" as const };
    return tasks.map(task => {
        const rewardItemId = "items:/Lotus/Types/Items/" + (task.item ?? task.path);
        if (!catalog[rewardItemId]) throw new Error("Junction reward identity changed: " + rewardItemId);
        const junction = task.source.split("/")[0]!;
        return AcquisitionRouteSchema.parse({
            id: "route:junction-task-resource/" + task.source, rewardItemId,
            sourceId: "data:junction/task/" + task.source, sourceKind: "other",
            rewardAlias: { value: task.name, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The official task grants this resource on completion.", evidence },
            context: { locationLabel: junction[0]!.toUpperCase() + junction.slice(1) + " Junction",
                stageLabel: task.stage, availabilityWindow: "One-time Junction task", isEvent: false },
            quantityMin: task.quantity, quantityMax: task.quantity,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: task.source === "saturn/dissolve-mods" ? "partially-known" : "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [sourcePrerequisiteGate(task.gate)],
            availability: "available", evidence: [evidence],
        });
    });
}