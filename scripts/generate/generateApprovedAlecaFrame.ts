import { fileURLToPath } from "node:url";
import path from "node:path";
import { readApprovedAlecaFrame, projectApprovedAlecaFrame } from "../lib/alecaFrameApproved";
import { writeFileAtomically } from "../lib/warframeItemsData";
import { prepareAlecaFrameRoutes } from "../lib/reconcileProductionAcquisition";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const data = await readApprovedAlecaFrame(root);
const projection = projectApprovedAlecaFrame(data, prepareAlecaFrameRoutes(data.acquisitionRoutes).filter((route) => route.sourceKind !== "unknown"));
for (const [name, value] of Object.entries(projection)) {
    // The final relic projection is generated from reconciled production routes.
    if (name === "relics") continue;
    await writeFileAtomically(path.join(root, "src/data/_generated", `farming-${name}.v1.auto.json`), JSON.stringify(value));
}
console.log(`Approved AlecaFrame projection: ${projection.items.length} items, ${projection.recipes.length} recipes, ${projection.relics.length} relic tables.`);
