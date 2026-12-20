import { readFileSync, writeFileSync } from "node:fs";
import { generateFileSet, resolveConfig } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster-ts";

const config = JSON.parse(readFileSync("district.json", "utf8"));
const plan = resolveConfig(config);
if (!plan.valid) throw new Error(JSON.stringify(plan.diagnostics));
for (const school of plan.data.schools) {
  console.log(school.name, school.counts.students);
}

const roster = generateFileSet(config);
if (!roster.valid) throw new Error(JSON.stringify(roster.diagnostics));

const csv = createOneRoster({ version: "1.2" });
const zip = csv.write(roster.data, "zip");
if (!zip.valid) throw new Error(JSON.stringify(zip.diagnostics));
writeFileSync("cedar.zip", zip.data);

const saved = csv.parse(readFileSync("cedar.zip"));
if (!saved.valid) throw new Error(JSON.stringify(saved.diagnostics));
console.log("Users:", saved.data.files["users.csv"]?.rows.length);
console.log("Enrollments:", saved.data.files["enrollments.csv"]?.rows.length);
