import { defineConfig } from "tsup";

// Bundle the ESM-only SCED catalog for CommonJS compatibility. Inline version metadata. Exact dependency pins keep these values equal to
// the installed runtime versions, including on Node 20 before import attributes.
export default defineConfig({
  noExternal: [/^@nicelion\/sced-utils(?:\/|$)/, "@nicelion/oneroster/package.json", "@faker-js/faker/package.json"]
});
