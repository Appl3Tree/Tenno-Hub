import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const DIST_DIR = path.resolve(process.cwd(), "dist");

const FORBIDDEN_PATTERNS = [
    { label: "DevProductDashboard symbol", regex: /DevProductDashboard/g },
    { label: "DevDashboardTrigger symbol", regex: /DevDashboardTrigger/g },
    { label: "AcquisitionVerificationPanel symbol", regex: /AcquisitionVerificationPanel/g },
    { label: "acquisitionVerificationModel symbol", regex: /getAcquisitionDashboardBadgeCount/g },
    { label: "acquisitionVerificationSummary.dev marker", regex: /acquisitionVerificationSummary\.dev/g },
    { label: "dev-acquisition-verification-panel id", regex: /dev-acquisition-verification-panel/g },
    { label: "dev-product-dashboard-title id", regex: /dev-product-dashboard-title/g },
    { label: "loadProductTracker symbol", regex: /loadProductTracker/g },
    { label: "ProductTrackerSnapshot marker", regex: /EXPECTED_TRACKER_SHARDS/g },
    { label: "Tracker defect ID WS-DESC-DETAIL", regex: /WS-DESC-DETAIL-10TH-INFERNUM-4MOD/g },
    { label: "Tracker feature ID FEAT-DEV-TRACKER", regex: /FEAT-DEV-TRACKER/g },
];

function collectFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...collectFiles(full));
        } else if (/\.(?:js|mjs|cjs|css|html|json|map)$/i.test(entry.name)) {
            out.push(full);
        }
    }
    return out;
}

if (!fs.existsSync(DIST_DIR)) {
    console.error(`Production dist directory not found at ${DIST_DIR}. Run npm run build first.`);
    process.exit(1);
}

const files = collectFiles(DIST_DIR);
const violations = [];

for (const file of files) {
    const rel = path.relative(DIST_DIR, file);
    if (
        rel.startsWith("dev/") ||
        rel.includes("tracker/shards") ||
        rel.includes("AcquisitionVerificationPanel") ||
        rel.includes("acquisitionVerificationModel") ||
        rel.includes("acquisitionVerificationSummary.dev") ||
        rel.includes("acquisition-verification/")
    ) {
        violations.push(`${rel}: forbidden dev/tracker file emitted into dist/`);
        continue;
    }
    const text = fs.readFileSync(file, "utf8");
    for (const { label, regex } of FORBIDDEN_PATTERNS) {
        regex.lastIndex = 0;
        if (regex.test(text)) {
            violations.push(`${rel}: matched forbidden dev-only marker (${label})`);
        }
    }
}

if (violations.length > 0) {
    console.error("FAIL: Development dashboard / QA tracker leaked into production build:");
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
}

console.log(`PASS: Verified ${files.length} production build files in dist/ — zero dev dashboard or QA tracker artifacts present.`);
