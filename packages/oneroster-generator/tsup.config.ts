import { defineConfig } from "tsup";

// Inline only version metadata. Exact dependency pins keep these values equal to
// the installed runtime versions, including on Node 20 before import attributes.
export default defineConfig({
  noExternal: ["@nicelion/oneroster/package.json", "@faker-js/faker/package.json"]
});
