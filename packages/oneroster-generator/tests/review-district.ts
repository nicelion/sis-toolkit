import { createOneRoster } from "@nicelion/oneroster";
import { expect } from "vitest";
import {
  generateBaseline, materializePlan, openDistrict, previewGeneration,
  type DistrictConfig, type GenerationPlan, type Result
} from "../src/index.js";

function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}

export function reviewDistrict(input: DistrictConfig, expected: Partial<GenerationPlan["counts"]> = {}) {
  const config = { seed: 42, calendar: { startDate: "2025-08-01", endDate: "2026-06-30" }, ...input };
  const plan = unwrap(previewGeneration(config));
  expect(plan.counts).toMatchObject(expected);
  const baseline = unwrap(materializePlan(plan));
  expect(unwrap(generateBaseline(config))).toEqual(baseline);
  expect(unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current).toEqual(baseline);
  const binding = createOneRoster({ version: "1.2" });
  expect(binding.validate(baseline.roster).valid).toBe(true);
  const parsed = unwrap(binding.parse(unwrap(binding.write(baseline.roster, "zip"))));
  expect(binding.validate(parsed).valid).toBe(true);
  expect(parsed.files).toEqual(baseline.roster.files);
  const { files } = parsed;
  const roles = files["roles.csv"]!.rows;
  const people = (role: string) => new Set(roles.filter(r => r.role === role).map(r => r.userSourcedId)).size;
  const seats = files["enrollments.csv"]!.rows;
  expect(plan.counts).toMatchObject({
    students: people("student"), teachers: people("teacher"), sections: files["classes.csv"]!.rows.length,
    studentEnrollments: seats.filter(e => e.role === "student").length,
    teacherEnrollments: seats.filter(e => e.role === "teacher").length
  });
  return { files, baseline };
}
