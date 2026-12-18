# api.warframestat.us

`solNodes.json` contains node labels from [WFCD worldstate data](https://github.com/WFCD/warframe-worldstate-data/blob/master/data/solNodes.json). `source.json` records the Git blob SHA.

Run `node scripts/updateWorldStateNodeNames.mjs` to refresh the snapshot, then `node scripts/generate/generateWorldStateNodeNames.mjs` to regenerate the app lookup. The generator also uses the current Warframe Items node catalog for identities missing from or reassigned in the world-state dictionary.
