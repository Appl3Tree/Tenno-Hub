import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, "dist");
// Hard published-site ceiling: 450 MiB (< 44% of GitHub Pages' 1,024 MiB limit, reserving > 570 MiB headroom)
const MAX_DIST_BYTES = 450 * 1024 * 1024;

function walkBytes(dirPath) {
    let bytes = 0;
    let files = 0;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            const sub = walkBytes(full);
            bytes += sub.bytes;
            files += sub.files;
        } else if (entry.isFile()) {
            bytes += fs.statSync(full).size;
            files += 1;
        }
    }
    return { bytes, files };
}

if (!fs.existsSync(DIST_DIR)) {
    throw new Error("dist/ directory not found; run npm run build first.");
}

const total = walkBytes(DIST_DIR);
const mediaSub = fs.existsSync(path.join(DIST_DIR, "media/v1"))
    ? walkBytes(path.join(DIST_DIR, "media/v1"))
    : { bytes: 0, files: 0 };

const totalMB = (total.bytes / 1024 / 1024).toFixed(2);
const mediaMB = (mediaSub.bytes / 1024 / 1024).toFixed(2);
const headroomMB = ((1024 * 1024 * 1024 - total.bytes) / 1024 / 1024).toFixed(2);

if (total.bytes > MAX_DIST_BYTES) {
    console.error(
        `dist/ size budget EXCEEDED: ${totalMB} MiB > ${(MAX_DIST_BYTES / 1024 / 1024).toFixed(0)} MiB ceiling (${total.files} files).`,
    );
    process.exitCode = 1;
} else {
    console.log(
        `dist/ size budget PASSED: ${totalMB} MiB total across ${total.files} files (media/v1: ${mediaMB} MiB across ${mediaSub.files} files; GitHub Pages 1 GiB headroom: ${headroomMB} MiB).`,
    );
}
