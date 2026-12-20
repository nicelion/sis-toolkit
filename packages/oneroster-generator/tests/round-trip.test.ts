import { createOneRoster } from "@nicelion/oneroster";
import { describe, expect, it } from "vitest";
import { generateFileSet, type FileSetConfig } from "../src/index.js";

const binding = createOneRoster({ version: "1.2" });
const scenarios: { name: string; config: FileSetConfig }[] = [
  { name: "default roster", config: {} },
  { name: "alternate seed", config: { seed: 123 } },
  {
    name: "custom IDs and quoted organization names",
    config: {
      seed: 77,
      district: { name: "Lake District", sourcedId: "00123" },
      schools: [{ name: 'North, "Lakeside" Campus', sourcedId: "north-01" }],
      idPrefixes: { student: "pupil", teacher: "staff" }
    }
  },
  {
    name: "empty school",
    config: {
      schools: [{ counts: { students: 0, teachers: 0, admins: 0, courses: 0, classes: 0 } }]
    }
  },
  {
    name: "two districts with different school sizes",
    config: {
      districts: [
        { seed: 19, district: { name: "East District" }, schools: [{ name: "East School", counts: { students: 3 } }] },
        { seed: 20, district: { name: "West District" }, schools: [{ name: "West School", counts: { students: 5 } }] }
      ]
    }
  }
];

describe.each(["bulk", "delta"] as const)("%s roster", (mode) => {
  describe.each(["csv", "zip"] as const)("%s output", (format) => {
    it.each(scenarios)("round-trips $name", ({ config }) => {
      const generated = generateFileSet(config, { mode });
      if (!generated.valid) throw Error(JSON.stringify(generated.diagnostics));
      expect(generated.diagnostics).toEqual([]);
      const roster = generated.data;
      expect(binding.validate(roster)).toMatchObject({ valid: true, diagnostics: [] });

      const written = format === "zip" ? binding.write(roster, "zip") : binding.write(roster);
      if (!written.valid) throw new Error(JSON.stringify(written.diagnostics));
      expect(written.diagnostics).toEqual([]);

      const parsed = binding.parse(written.data);
      if (!parsed.valid) throw new Error(JSON.stringify(parsed.diagnostics));
      expect(parsed.diagnostics).toEqual([]);
      expect(parsed.data.files).toEqual(roster.files);
    });
  });
});
