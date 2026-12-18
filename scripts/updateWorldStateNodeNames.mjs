import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const url = 'https://raw.githubusercontent.com/WFCD/warframe-worldstate-data/master/data/solNodes.json';
const directory = new URL('../external/warframestat-api/', import.meta.url);
const target = new URL('solNodes.json', directory);
const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
if (!response.ok) throw new Error(`World-state node download failed (${response.status})`);
const body = await response.text();
const nodes = JSON.parse(body);
const previous = JSON.parse(await readFile(target, 'utf8'));
if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes) ||
    Object.keys(nodes).length < Object.keys(previous).length ||
    Object.values(nodes).some((node) => !node || typeof node.value !== 'string')) {
    throw new Error('World-state node download failed validation');
}
const bytes = Buffer.from(body);
const blobSha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const temp = fileURLToPath(new URL('solNodes.json.tmp', directory));
await writeFile(temp, bytes);
await rename(temp, target);
await writeFile(new URL('source.json', directory), `${JSON.stringify({ url, blobSha }, null, 2)}\n`);
console.log(`Updated ${Object.keys(nodes).length} world-state nodes (${blobSha}).`);
