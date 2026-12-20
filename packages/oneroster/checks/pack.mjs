import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Disable lifecycle scripts so the dry run cannot re-enter this prepack hook.
const manifest = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts", "--offline"], {
  encoding: "utf8",
  env: { ...process.env, npm_config_cache: "node_modules/.cache/npm-pack" },
  shell: process.platform === "win32"
});
const [pkg] = JSON.parse(manifest);
const paths = pkg.files.map(file => file.path);
assert(paths.includes("dist/index.js"), "Missing library build. Run pnpm build before packing.");
const unexpected = paths.filter(path =>
  /(^|\/)(tests?|fixtures)(\/|$)|\.(zip|csv)$/i.test(path) ||
  !/^(dist\/|package\.json$|readme\b|licen[sc]e\b)/i.test(path)
);
assert.deepEqual(unexpected, [], "Unexpected files in the npm package");
