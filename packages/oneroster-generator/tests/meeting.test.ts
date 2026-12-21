import { createOneRoster } from "@nicelion/oneroster";
import { expect, it } from "vitest";
import { generateBaseline, openDistrict, generateFileSet, resolveConfig, type DistrictConfig, type Result } from "../src/index.js";

function unwrap<T>(r: Result<T>) {
  if (!r.valid) throw Error(JSON.stringify(r.diagnostics));
  return r.data;
}

const calendar: DistrictConfig["calendar"] = {
  startDate: "2025-09-01", endDate: "2026-06-01",
  terms: [
    { title: "Year", startDate: "2025-09-01", endDate: "2026-06-01" },
    { title: "S1", type: "semester", parent: "Year", startDate: "2025-09-01", endDate: "2026-01-01" },
    { title: "S2", type: "semester", parent: "Year", startDate: "2026-01-01", endDate: "2026-06-01" },
    { title: "Q1", type: "gradingPeriod", parent: "S1", startDate: "2025-09-01", endDate: "2025-11-01" }
  ]
};
const counts = { students: 2, teachers: 1, admins: 0, parentsPerStudent: 0 };
const binding = createOneRoster({ version: "1.2" });
function zip(config: DistrictConfig) {
  const data = unwrap(generateFileSet(config));
  return unwrap(binding.parse(unwrap(binding.write(data, "zip")))).files;
}

it("keeps nested sessions and reuses a period at the exclusive semester boundary", () => {
  const courses = ["S1", "S2"].map(title => ({ title, sections: 1, terms: [title] }));
  const files = zip({ calendar, schools: [{ counts, periodsPerDay: 1, scheduleConflictPolicy: "error", courses }] });
  const [, year, first, second, quarter] = files["academicSessions.csv"]!.rows;
  expect(first).toMatchObject({ type: "semester", parentSourcedId: year!.sourcedId });
  expect(quarter).toMatchObject({ type: "gradingPeriod", parentSourcedId: first!.sourcedId });
  expect(files["classes.csv"]!.rows).toMatchObject([first, second].map(term =>
    ({ periods: ["1"], termSourcedIds: [term!.sourcedId] })));
});

it.each(["unknown", "Q1", "S2"])("rejects unknown, cyclic or out-of-range parent %s", parent => {
  const terms = calendar.terms!.map(t => t.title === "S1" ? { ...t, parent } : t);
  expect(resolveConfig({ calendar: { ...calendar, terms }, schools: [] })).toMatchObject({
    valid: false, diagnostics: expect.arrayContaining([expect.objectContaining({ path: "calendar.terms[1].parent" })])
  });
});

const bells = [
  { period: "Studio", start: "08:00", end: "09:00" },
  { break: "Recess", start: "09:00", end: "09:15" },
  { period: 2, start: "09:15", end: "10:00" }
];
const bellSchedule = {
  cycle: ["A", "B", "C", "D", "E", "F"], bells, closedDates: ["2025-09-02"],
  overrides: [{ cycleDay: "F", bells: [{ period: "Studio", start: "10:00", end: "11:00" }] }]
};
const art = { title: "Art", terms: ["Q1"], sections: 1, meeting: { cycleDays: ["F"] } };

it("plans six-day Art on instructional dates and exports the common period label", () => {
  const config = { calendar, defaults: { bellSchedule }, schools: [{ counts, courses: [art] }] };
  const plan = unwrap(resolveConfig(config));
  expect(plan.schools[0]!.courses[0]).toMatchObject({
    meetingDates: ["2025-09-09", "2025-09-17", "2025-09-25", "2025-10-03", "2025-10-13", "2025-10-21", "2025-10-29"],
    sectionPeriods: ["Studio"]
  });
  expect(zip(config)["classes.csv"]!.rows[0]!.periods).toEqual(["Studio"]);
});

it.each([
  { cycle: ["A", "A"] },
  { overrides: [{ cycleDay: "Z", bells }] },
  { overrides: [{ weekday: 3, bells: [{ period: "Unknown" }] }] },
  { bells: [bells[0], { break: "Lunch", start: "08:45", end: "09:30" }] },
  { bells: [{ period: 1 }, { period: "1" }] },
  { closedDates: ["2024-09-01"] }
])("rejects inconsistent bells %j", patch => {
  expect(resolveConfig({ calendar, defaults: { bellSchedule: { ...bellSchedule, ...patch } },
    schools: [{ counts, courses: [{ ...art, meeting: {} }] }] })).toMatchObject({
    valid: false, diagnostics: [expect.objectContaining({ code: "invalid_calendar" })]
  });
});

it("rejects a partially unknown rotation", () => {
  expect(resolveConfig({ calendar, defaults: { bellSchedule }, schools: [{ counts,
    courses: [{ ...art, meeting: { cycleDays: ["F", "X"] } }] }] })).toMatchObject({
    valid: false, diagnostics: [expect.objectContaining({ path: "schools[0].courses[0].meeting" })]
  });
});

it("reopens annual A/B courses sharing a numbered period and respects school-specific weekdays", () => {
  const courses = ["A", "B"].map(day => ({ title: day, sections: 1, terms: ["Year"],
    meeting: { period: 2, cycleDays: [day] } }));
  const schoolBells = { bells, weekdays: [1, 3, 5], cycle: ["A", "B"] };
  const baseline = unwrap(generateBaseline({ calendar, defaults: { bellSchedule }, schools: [
    { counts, courses, bellSchedule: schoolBells },
    { counts, courses: [{ ...art, meeting: { weekdays: [3], period: "Studio" } }] }
  ] }));
  const saved = unwrap(openDistrict(JSON.parse(JSON.stringify(baseline)))).current;
  expect(saved).toStrictEqual(baseline);
  const [first, second] = saved.settings.schools;
  expect(first!.courses.map(c => c.sectionPeriods)).toEqual([["2"], ["2"]]);
  expect(first!.courses.map(c => c.meetingDates!.slice(0, 2))).toEqual([
    ["2025-09-01", "2025-09-05"], ["2025-09-03", "2025-09-08"]
  ]);
  expect(second!.courses[0]!.meetingDates!.slice(0, 2)).toEqual(["2025-09-03", "2025-09-10"]);
});

it("reserves a fixed period before placing a daily class and rejects a true collision", () => {
  const fixed = { ...art, meeting: { period: "Studio" } };
  const daily = { title: "Math", sections: 1, terms: ["Year"] };
  const defaults = { bellSchedule: { bells } };
  const plan = unwrap(resolveConfig({ calendar, defaults, schools: [{ counts, courses: [daily, fixed] }] }));
  expect(plan.schools[0]!.courses.map(c => c.sectionPeriods)).toEqual([["2"], ["Studio"]]);
  expect(resolveConfig({ calendar, defaults, schools: [{ counts, courses: [fixed, fixed] }] }))
    .toMatchObject({ valid: false, diagnostics: [{ code: "schedule_conflict" }] });
});

it("shows actual clock times and breaks on the resolved instructional calendar", () => {
  const school = unwrap(resolveConfig({ calendar, defaults: { bellSchedule }, schools: [{ counts, courses: [art] }] })).schools[0]!;
  expect(school.instructionalDays?.[0]).toMatchObject({ date: "2025-09-01", cycleDay: "A", bells });
  expect(school.instructionalDays?.[5]).toMatchObject({
    date: "2025-09-09", cycleDay: "F", bells: [{ period: "Studio", start: "10:00", end: "11:00" }]
  });
});
