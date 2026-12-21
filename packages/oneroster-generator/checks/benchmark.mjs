import assert from "node:assert/strict";
import { createOneRoster } from "@nicelion/oneroster";
import { generateBaseline } from "@nicelion/oneroster-generator";
import { workload } from "./workload.mjs";

const students = Number(process.argv[2]);
const level = process.argv[3] ?? "roster-only";
const config = workload(students, level);
const binding = createOneRoster({ version: "1.2" });

function measure(stage, run) {
  const start = performance.now();
  const result = run();
  console.log({ stage, ms: Math.round(performance.now() - start), peakKiB: process.resourceUsage().maxRSS });
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics.slice(0, 3)));
  return result.data;
}

console.log({ node: process.version, students, level });
const { roster } = measure("baseline", () => generateBaseline(config));
const schools = students / 500;
const roles = roster.files["roles.csv"].rows;
const seats = roster.files["enrollments.csv"].rows;
assert.equal(roles.length, students + 40 * schools);
assert.equal(roles.filter(r => r.role === "student").length, students);
assert.equal(seats.length, 2 * students + 40 * schools);
assert.equal(seats.filter(e => e.role === "student").length, 2 * students);
measure("validate", () => binding.validate(roster));
const zip = measure("package", () => binding.write(roster, "zip"));
assert.ok(zip.byteLength > 0);
console.log({ roles: roles.length, enrollments: seats.length, bytes: zip.byteLength });
