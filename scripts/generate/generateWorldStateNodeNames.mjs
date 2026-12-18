import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const chartNodes = readJson('../../external/warframe-items/raw/Node.json');
const worldStateNodes = readJson('../../external/warframestat-api/solNodes.json');
const output = new URL('../../src/data/_generated/', import.meta.url);
const names = new Map();
const restrictedRegions = new Map();
const unresolved = [];

function recordRegion(id, label) {
    const system = label.match(/\((Fornax|Perita|Duviri)\)\s*$/i)?.[1].toLowerCase();
    if (system) restrictedRegions.set(id, system);
    else restrictedRegions.delete(id);
}

for (const [id, node] of Object.entries(worldStateNodes)) {
    if (typeof node.value !== 'string' || !node.value || node.value === id) {
        unresolved.push(id);
        continue;
    }
    names.set(id, node.value);
    recordRegion(id, node.value);
}

// The current item catalog supplies identities absent from the World State
// dictionary and takes precedence when DE reassigns an ID.
for (const node of chartNodes) {
    if (!node.uniqueName || !node.name || !node.systemName) {
        throw new Error('Node.json contains an incomplete node identity');
    }
    const system = node.systemName === 'FORNAX' ? 'Fornax' : node.systemName;
    const label = `${node.name} (${system})`;
    names.set(node.uniqueName, label);
    recordRegion(node.uniqueName, label);
}

// SolNode0 has no display name in either upstream source. New unresolved
// entries should fail generation so a source regression cannot go unnoticed.
const unexpected = unresolved.filter((id) => !names.has(id) && id !== 'SolNode0');
if (unexpected.length) throw new Error(`Unresolved world-state node names: ${unexpected.join(', ')}`);
if (names.size < 450) throw new Error(`World-state node coverage unexpectedly fell to ${names.size}`);

for (const [filename, entries] of [
    ['world-state-node-names.auto.json', names],
    ['world-state-node-regions.auto.json', restrictedRegions],
]) {
    const data = Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(fileURLToPath(new URL(filename, output)), `${JSON.stringify(data, null, 2)}\n`);
}
console.log(`Generated ${names.size} world-state node names from both upstream catalogs.`);
