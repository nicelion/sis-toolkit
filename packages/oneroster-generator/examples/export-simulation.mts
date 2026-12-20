import { readFileSync, writeFileSync } from "node:fs";
import { generateDelta, runSimulation } from "@nicelion/oneroster-generator";
import { createOneRoster } from "@nicelion/oneroster-ts";

const simulation = JSON.parse(readFileSync("simulation.json", "utf8"));
const run = runSimulation(simulation);
if (!run.valid) throw new Error(JSON.stringify(run.diagnostics));
if (run.data.mismatches.length) throw new Error(JSON.stringify(run.data.mismatches));
const { start, final } = run.data;

const csv = createOneRoster({ version: "1.2" });
const baseline = csv.write(start.roster, "zip");
if (!baseline.valid) throw new Error(JSON.stringify(baseline.diagnostics));
const bulk = csv.write(final.roster, "zip");
if (!bulk.valid) throw new Error(JSON.stringify(bulk.diagnostics));

const changes = generateDelta(start, final);
if (!changes.valid) throw new Error(JSON.stringify(changes.diagnostics));
const receiver = createOneRoster({ version: "1.2", receiverSnapshot: start.roster });
const delta = receiver.write(changes.data, "zip");
if (!delta.valid) throw new Error(JSON.stringify(delta.diagnostics));

writeFileSync("baseline.zip", baseline.data);
writeFileSync("bulk.zip", bulk.data);
writeFileSync("delta.zip", delta.data);
