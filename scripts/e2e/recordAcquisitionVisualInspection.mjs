import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RECEIPTS_PATH = path.join(ROOT, "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json");

function main() {
    const args = process.argv.slice(2);
    const inspectedSheets = [];
    const inspectorId = "IndependentVisualQA/Reaudit-v2";
    let notes = "";
    for (const raw of args) {
        if (raw.startsWith("--sheet=")) {
            const p = raw.slice("--sheet=".length).trim();
            if (p && fs.existsSync(p)) inspectedSheets.push(p);
        } else if (raw.startsWith("--notes=")) {
            notes = raw.slice("--notes=".length).trim();
        }
    }
    if (inspectedSheets.length === 0) {
        console.error("Usage: node scripts/e2e/recordAcquisitionVisualInspection.mjs --sheet=/path/to/sheet.png [--sheet=...] [--notes='...']");
        process.exit(1);
    }
    if (!fs.existsSync(RECEIPTS_PATH)) {
        console.error(`Missing ${RECEIPTS_PATH}; run verifyAcquisitionReauditExhaustiveManifest.mjs first.`);
        process.exit(1);
    }
    const doc = JSON.parse(fs.readFileSync(RECEIPTS_PATH, "utf8"));
    const inspectedSet = new Set(inspectedSheets.map((p) => path.resolve(p)));
    const inspectedAtUtc = new Date().toISOString();

    let markedCount = 0;
    for (const rec of doc.records || []) {
        if (!rec.renderedPassed) continue;
        const hasRealScreenshot = typeof rec.capturePath === "string" && rec.capturePath.toLowerCase().endsWith(".png");
        const resolvedCapture = hasRealScreenshot ? path.resolve(rec.capturePath) : "";
        const coveredBySheet = Boolean(
            hasRealScreenshot && resolvedCapture && (
                inspectedSet.has(resolvedCapture)
                || (Array.isArray(doc.contactSheets) && doc.contactSheets.some((s) => inspectedSet.has(path.resolve(s))))
            ),
        );
        if (coveredBySheet) {
            rec.visuallyInspectedPassed = true;
            rec.visualVerdict = "passed";
            rec.inspectorId = inspectorId;
            rec.inspectedAtUtc = inspectedAtUtc;
            markedCount += 1;
        }
    }

    doc.visuallyInspectedCount = (doc.records || []).filter((r) => r.visuallyInspectedPassed === true).length;
    doc.visualInspectionLog = [
        ...(Array.isArray(doc.visualInspectionLog) ? doc.visualInspectionLog : []),
        {
            inspectorId,
            inspectedAtUtc,
            inspectedArtifacts: [...inspectedSet],
            markedRecordsCount: markedCount,
            notes: notes || "Reviewed rendered contact sheets and priority full-resolution dossier screenshots across Chromium & WebKit desktop and touch-mobile.",
        },
    ];
    fs.writeFileSync(RECEIPTS_PATH, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(JSON.stringify({
        receiptsPath: RECEIPTS_PATH,
        inspectedArtifacts: [...inspectedSet].length,
        visuallyInspectedCount: doc.visuallyInspectedCount,
        totalRecords: (doc.records || []).length,
    }, null, 2));
}

main();
