import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const [rootArg, portArg, label] = process.argv.slice(2);
if (!rootArg || !/^\d+$/.test(portArg ?? "") || !["baseline", "candidate"].includes(label))
    throw new Error("Usage: node scripts/benchmarkAcquisitionBrowser.mjs <dist> <port> <baseline|candidate>");
const root = resolve(rootArg);
const instrumentation = await readFile(new URL("./benchmarkAcquisitionBrowserClient.js", import.meta.url), "utf8");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
    ".gz": "application/gzip", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
    ".jpg": "image/jpeg", ".woff2": "font/woff2", ".ico": "image/x-icon" };

createServer(async (req, res) => {
    try {
        const url = new URL(req.url, "http://127.0.0.1");
        if (url.pathname === "/__acquisition-benchmark.js") {
            res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
            res.end(instrumentation);
            return;
        }
        if (url.pathname === "/__acquisition-benchmark-result" && req.method === "POST") {
            let body = "";
            for await (const chunk of req) {
                body += chunk;
                if (body.length > 16000) throw new Error("Sample too large");
            }
            const sample = JSON.parse(body);
            if (!["load", "search", "details", "planner", "recompute", "source"].includes(sample.scenario))
                throw new Error("Invalid scenario");
            console.log(JSON.stringify({ label, ...sample }));
            res.writeHead(204); res.end(); return;
        }
        const prefix = "/Tenno-Hub/";
        if (!url.pathname.startsWith(prefix)) { res.writeHead(404); res.end(); return; }
        const relative = decodeURIComponent(url.pathname.slice(prefix.length)) || "index.html";
        let path = resolve(root, relative);
        if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
        try { if (!(await stat(path)).isFile()) path = resolve(root, "index.html"); }
        catch { res.writeHead(404); res.end(); return; }
        let body = await readFile(path);
        if (extname(path) === ".html" && url.searchParams.get("acquisitionBenchmark") === "1") {
            body = Buffer.from(body.toString("utf8").replace("</body>",
                '<script src="/__acquisition-benchmark.js"></script></body>'));
        }
        res.writeHead(200, { "Content-Type": mime[extname(path)] ?? "application/octet-stream",
            "Cache-Control": extname(path) === ".html" ? "no-cache" : "public, max-age=600" });
        res.end(body);
    } catch (error) {
        res.writeHead(400); res.end(String(error));
    }
}).listen(Number(portArg), "127.0.0.1", () => console.log(label + " http://127.0.0.1:" + portArg + "/Tenno-Hub/?acquisitionBenchmark=1"));
