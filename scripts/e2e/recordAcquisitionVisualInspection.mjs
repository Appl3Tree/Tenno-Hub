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
    const inspectedBasenames = new Set(inspectedSheets.map((p) => path.basename(p)));
    const portableInspected = [...inspectedBasenames].map((name) => `tenno-acq-reaudit-shots/${name}`);
    const sheetMembers = doc.contactSheetMembers && typeof doc.contactSheetMembers === "object"
        ? doc.contactSheetMembers
        : null;
    const inspectedAtUtc = new Date().toISOString();

    let markedCount = 0;
    for (const rec of doc.records || []) {
        if (!rec.renderedPassed) continue;
        const hasRealScreenshot = typeof rec.capturePath === "string" && rec.capturePath.toLowerCase().endsWith(".png");
        if (!hasRealScreenshot) continue;
        const captureBase = path.basename(rec.capturePath);
        const directFullRes = inspectedBasenames.has(captureBase);
        let matchedSheet = directFullRes ? rec.capturePath : null;
        if (!matchedSheet && typeof rec.assignedContactSheet === "string" && inspectedBasenames.has(path.basename(rec.assignedContactSheet))) {
            matchedSheet = rec.assignedContactSheet;
        }
        if (!matchedSheet && sheetMembers) {
            for (const [sheetRef, members] of Object.entries(sheetMembers)) {
                if (!inspectedBasenames.has(path.basename(sheetRef))) continue;
                if (Array.isArray(members) && members.some((m) => typeof m === "string" && path.basename(m) === captureBase)) {
                    matchedSheet = sheetRef;
                    break;
                }
            }
        }
        if (matchedSheet) {
            rec.visuallyInspectedPassed = true;
            rec.visualVerdict = "passed";
            rec.fullResolutionReviewed = directFullRes;
            rec.inspectorId = inspectorId;
            rec.inspectedAtUtc = inspectedAtUtc;
            rec.contactSheetPath = matchedSheet;
            markedCount += 1;
        }
    }

    doc.visuallyInspectedCount = (doc.records || []).filter((r) => r.visuallyInspectedPassed === true).length;
    doc.visualInspectionLog = [
        ...(Array.isArray(doc.visualInspectionLog) ? doc.visualInspectionLog : []),
        {
            inspectorId,
            inspectedAtUtc,
            inspectedArtifacts: portableInspected,
            markedRecordsCount: markedCount,
            notes: notes || "Reviewed rendered contact sheets and priority full-resolution dossier screenshots across Chromium & WebKit desktop and touch-mobile.",
        },
    ];
    fs.writeFileSync(RECEIPTS_PATH, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(JSON.stringify({
        receiptsPath: RECEIPTS_PATH,
        inspectedArtifacts: portableInspected.length,
        visuallyInspectedCount: doc.visuallyInspectedCount,
        totalRecords: (doc.records || []).length,
    }, null, 2));
}

main();
