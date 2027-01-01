import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import type { NamedCsv } from "../src/index.js";

const fixture = new URL("./fixtures/1edtech/OneRosterv1p2CSV_Conformance_TestSet_20231112v1.zip", import.meta.url);
const sha256 = "700cdef00b053ca1b3753e29c4621c28e44235b410a550c7891eaa7842202450";
const root = "OneRosterv1p2CSV_Conformance_TestSet_20220707v1/";

async function archive() {
  const bytes = await readFile(fixture);
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) {
    throw new Error(`Unexpected 1EdTech archive checksum. Restore ${fixture.pathname} from Git.`);
  }
  return bytes;
}

export interface ReferenceCase {
  id: string;
  area: string;
  valid: boolean;
  zip: Uint8Array;
  csv: NamedCsv[];
}

// Only unpack the distribution. The nested ZIPs and their sibling loose CSVs
// must reach the public parser independently, including misspelled filenames.
export async function referenceCases(): Promise<ReferenceCase[]> {
  const files = unzipSync(await archive());
  const folders = new Map<string, NamedCsv[]>();
  for (const [path, content] of Object.entries(files)) {
    if (!path.endsWith(".csv")) continue;
    const folder = path.slice(0, path.lastIndexOf("/"));
    const entries = folders.get(folder) ?? [];
    entries.push({ name: path.slice(folder.length + 1), content });
    folders.set(folder, entries);
  }
  const cases: ReferenceCase[] = [];
  for (const [path, zip] of Object.entries(files)) {
    if (!path.endsWith(".zip")) continue;
    const folder = path.slice(0, -4);
    const csv = folders.get(folder);
    const [group, area, id] = folder.slice(root.length).split("/");
    if (!path.startsWith(root) || !csv || !area || !id || (group !== "ValidFileSet" && group !== "InvalidFileSet")) {
      throw new Error(`Unpaired or unexpected 1EdTech fixture: ${path}`);
    }
    cases.push({ id, area, valid: group === "ValidFileSet", zip, csv });
    folders.delete(folder);
  }
  if (folders.size) throw new Error(`Loose CSVs without a ZIP: ${[...folders.keys()].join(", ")}`);
  return cases;
}
