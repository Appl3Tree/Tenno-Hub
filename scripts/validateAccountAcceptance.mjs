import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";

const structural = readFileSync("docs/account-api-coverage.md", "utf8");
const functional = readFileSync("docs/account-api-functional-coverage.md", "utf8");
const paths = [...structural.matchAll(/^\| `([^`]+)` \| [^|\r\n]+ \| \w+ \| \w+ \|/gm)].map(m => m[1]);
const rows = [...functional.matchAll(/^\| `([^`]+)` \| (Integrated|Intentionally excluded|Metadata only|Structural) \|/gm)];
assert.equal(paths.length, 368);
assert.equal(new Set(paths).size, paths.length);
assert.equal(rows.length, paths.length);
assert.deepEqual(new Set(rows.map(m => m[1])), new Set(paths));
const counts = Object.fromEntries([...new Set(rows.map(m => m[2]))].map(status => [status, rows.filter(m => m[2] === status).length]));
assert.deepEqual(counts, { Integrated: 114, "Metadata only": 30, "Intentionally excluded": 119, Structural: 105 });
console.log("Account dispositions", counts);
