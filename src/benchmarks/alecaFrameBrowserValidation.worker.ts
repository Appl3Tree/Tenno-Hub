import SevenZip from "7z-wasm";
import wasmUrl from "7z-wasm/7zz.wasm?url";
import { ALECA_FRAME_ALL_CATEGORY_DATASETS } from "../../scripts/lib/alecaFrameCatalog";
import { decodeAlecaFrameArchive } from "../domain/items/alecaFrameArchiveDecoder";

// Build a synthetic archive entirely in memory to exercise the browser decoder.
// No user files or persistent browser storage are involved.
async function validate() {
    const zip = await SevenZip({ locateFile: (path) => path.endsWith(".wasm") ? wasmUrl : path, print: () => undefined, printErr: () => undefined });
    zip.FS.mkdir("/fixture");
    zip.FS.mkdir("/fixture/custom");
    zip.FS.mkdir("/fixture/json");
    const item = "/Lotus/Types/Items/Resources/SyntheticBenchmark";
    const output = "/Lotus/Weapons/Example/SyntheticBenchmark";
    zip.FS.writeFile("/fixture/custom/basic.json", JSON.stringify({ items: { [item]: { name: "Synthetic Resource", categories: ["resource"] }, [output]: { name: "Synthetic Output", categories: ["weapon"] } } }));
    zip.FS.writeFile("/fixture/custom/crafting.json", JSON.stringify({ craftsByUUID: { [output]: { uniqueName: output, name: "Synthetic Output", num: 1, credits: 10, time: 60, components: [{ uniqueName: item, name: "Synthetic Resource", neededCount: 2, componentType: 2 }] } } }));
    for (const dataset of ALECA_FRAME_ALL_CATEGORY_DATASETS) zip.FS.writeFile(`/fixture/json/${dataset}.json`, "[]");
    zip.callMain(["a", "-t7z", "/fixture.7z", "/fixture/*"]);
    const bytes = Uint8Array.from(zip.FS.readFile("/fixture.7z")).buffer;
    const decoded = await decodeAlecaFrameArchive(bytes, wasmUrl);
    if (decoded.data.items.length !== 2 || decoded.data.recipes.length !== 1) throw new Error("Synthetic identities or recipe did not round trip.");
    return { items: decoded.data.items.length, recipes: decoded.data.recipes.length, blockingIssues: decoded.issues.filter((issue) => issue.severity === "error").length };
}

void validate().then((result) => self.postMessage({ result }), (error: unknown) => self.postMessage({ error: error instanceof Error ? error.message : String(error) }));
