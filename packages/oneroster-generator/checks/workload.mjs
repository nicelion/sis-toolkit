import assert from "node:assert/strict";

export function workload(students, level) {
  assert.ok([500, 3000, 5000, 25000, 100000, 500000].includes(students));
  assert.ok(["roster-only", "periods", "master"].includes(level));
  return {
    seed: 42,
    calendar: { startDate: "2025-08-01", endDate: "2026-06-30" },
    scheduling: { level },
    families: { mode: "none" },
    schools: Array.from({ length: students / 500 }, (_, settingsId) => ({
      settingsId, grades: ["07"], counts: { students: 500, teachers: 40, admins: 0 },
      bellSchedule: { bells: [{ period: 1 }, { period: 2 }] },
      courses: ["Math", "Science"].map((title, index) => ({
        title, sections: 20, classSize: { exact: 25 }, meeting: { period: index + 1 }
      }))
    }))
  };
}
