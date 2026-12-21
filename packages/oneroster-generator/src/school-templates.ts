import { sha256 } from "@noble/hashes/sha2";
import { utf8ToBytes } from "@noble/hashes/utils";
import { z } from "zod";
import { overrides, type Result, type SchoolConfig } from "./config.js";

const elementary = ["KG", "01", "02", "03", "04", "05"];
const middle = ["06", "07", "08"];
const high = ["09", "10", "11", "12"];
const presets = { elementary, middle, high, k8: [...elementary, ...middle],
  k12: [...elementary, ...middle, ...high], custom: [] };

/** Available presets with their editable grade spans. */
export function listSchoolTemplates(): {
  /** Preset key accepted by resolveSchoolTemplate. */
  template: keyof typeof presets;
  /** Default grades. Custom starts with an empty list. */
  grades: string[];
}[] {
  return (Object.keys(presets) as (keyof typeof presets)[]).map(template => ({ template, grades: [...presets[template]] }));
}

const text = z.string().trim().min(1);
const size = z.int().positive();
const rules = z.strictObject({
  arrangement: z.enum(["classroom", "departmental"]).optional(),
  classrooms: size.optional(), classSize: size.optional(),
  students: size.optional(), sectionSize: size.optional(),
  core: z.array(text).min(1).optional(), specials: z.array(text).optional()
});
const setup = z.strictObject({
  template: z.enum(["elementary", "middle", "high", "k8", "k12", "custom"]),
  settingsId: z.int().nonnegative(),
  grades: z.array(text).min(1).optional(),
  district: rules.optional(),
  school: rules.optional(),
  byGrade: z.record(text, rules).optional(),
  offerings: z.array(z.strictObject({
    grade: text, subject: text, sections: size.optional(), title: text.optional(), sectionSize: size.optional()
  })).optional(),
  /** Vary only preset population defaults, never explicit counts. */
  variation: z.strictObject({ seed: z.int().nonnegative(), percent: z.number().min(0).max(100) }).optional(),
  overrides: overrides.optional()
});

/** Omit a value to reset it to its inherited setting. */
export type SchoolTemplateInput = z.infer<typeof setup>;

type Source = "variation" | "template" | "district" | "school" | "grade" | "offering" | "derived";
type Value<T> = { value: T; source: Source };
type GradePlan = {
  grade: string;
  arrangement: Value<string>;
  classrooms?: Value<number>;
  classSize?: Value<number>;
  students: Value<number>;
  core: Value<string[]>;
  specials: Value<string[]>;
  offerings: {
    subject: string; title: Value<string>; recommendedSections: number;
    sections: Value<number>; sectionSize?: Value<number>;
  }[];
};

function stableId(...parts: (number | string)[]) {
  return new DataView(sha256(utf8ToBytes(JSON.stringify(parts))).buffer).getUint32(0);
}

/** Expand editable defaults into ordinary generator inputs. Individual overrides
 * stay separate from the reusable rules and are checked by resolveConfig. */
export function resolveSchoolTemplate(input: SchoolTemplateInput): Result<{
  /** Expanded configuration ready for resolveConfig or generateBaseline. */
  school: Pick<SchoolConfig, keyof SchoolConfig>;
  /** Effective settings and their sources by grade and offering. */
  resolved: GradePlan[];
}> {
  const parsed = setup.safeParse(input);
  if (!parsed.success) return { valid: false, diagnostics: parsed.error.issues.map(issue => ({
    severity: "error", code: "invalid_template", path: issue.path.join("."), message: issue.message
  })) };
  const config = parsed.data;
  const grades = config.grades ?? [...presets[config.template]];
  function fail(path: string, message: string): Result<never> {
    return { valid: false, diagnostics: [{ severity: "error", code: "invalid_template", path, message }] };
  }
  if (!grades.length || new Set(grades).size !== grades.length) return fail("grades", "Choose distinct grades.");
  if (Object.keys(config.byGrade ?? {}).some(g => !grades.includes(g))) return fail("byGrade", "Choose a school grade.");
  const school: SchoolConfig = {
    settingsId: config.settingsId, grades, staffing: "derived", courses: [], populationSources: [],
    ...(config.overrides && { overrides: config.overrides })
  };
  const resolved: GradePlan[] = [];
  const unused = new Set(config.offerings);
  for (const grade of grades) {
    function inherit<K extends keyof z.infer<typeof rules>>(key: K, fallback: NonNullable<z.infer<typeof rules>[K]>):
      Value<NonNullable<z.infer<typeof rules>[K]>> {
      for (const [source, layer] of [["grade", config.byGrade?.[grade]], ["school", config.school],
        ["district", config.district]] as const) {
        const value = layer?.[key];
        if (value !== undefined) return { value, source };
      }
      return { value: fallback, source: "template" };
    }
    function population(key: "classSize" | "students", fallback: number): Value<number> {
      const setting = inherit(key, fallback);
      if (!config.variation?.percent || setting.source !== "template") return setting;
      const { seed, percent } = config.variation;
      const draw = stableId(seed, config.settingsId, grade, key) / 2 ** 32;
      const spread = Math.floor(fallback * percent / 100);
      return { value: Math.max(1, fallback - spread + Math.floor(draw * (2 * spread + 1))), source: "variation" };
    }
    const arrangement = inherit("arrangement", elementary.includes(grade) ? "classroom" : "departmental");
    const classroom = arrangement.value === "classroom";
    const classrooms = inherit("classrooms", 3);
    const classSize = population("classSize", 24);
    const students: Value<number> = classroom
      ? { value: classrooms.value * classSize.value, source: "derived" }
      : population("students", high.includes(grade) ? 200 : 150);
    school.populationSources!.push({ grade, cohorts: classroom
      ? { count: classrooms.value, size: classSize.value }
      : { count: 1, size: students.value } });
    const core = inherit("core", ["Math", classroom ? "Reading" : "English", "Science", "History"]);
    const specials = inherit("specials", ["Art", "PE"]);
    const subjects = [...core.value, ...specials.value];
    if (new Set(subjects).size !== subjects.length) return fail("byGrade." + grade, "Choose distinct subjects.");
    const plan: GradePlan = { grade, arrangement, students, core, specials, offerings: [],
      ...(classroom && { classrooms, classSize }) };
    for (const subject of subjects) {
      const edit = config.offerings?.find(o => o.grade === grade && o.subject === subject);
      if (edit) unused.delete(edit);
      const sectionSize: Value<number> = edit?.sectionSize ? { value: edit.sectionSize, source: "offering" }
        : inherit("sectionSize", 25);
      const recommendedSections = classroom ? classrooms.value : Math.ceil(students.value / sectionSize.value);
      const sections: Value<number> = edit?.sections ? { value: edit.sections, source: "offering" }
        : { value: recommendedSections, source: "derived" };
      const title: Value<string> = edit?.title ? { value: edit.title, source: "offering" }
        : { value: subject + " " + grade, source: "derived" };
      plan.offerings.push({ subject, title, recommendedSections, sections, ...(!classroom && { sectionSize }) });
      school.courses!.push({ settingsId: stableId(grade, subject), grades: [grade], subjects: [subject],
        title: title.value, sections: sections.value, keepCohorts: classroom,
        instructionalCategory: specials.value.includes(subject) ? "related-arts"
          : classroom ? "classroom-core" : "departmental-core" });
    }
    resolved.push(plan);
  }
  if (unused.size) return fail("offerings", "Choose each grade and subject once from the school's offerings.");
  return { valid: true, diagnostics: [], data: { school, resolved } };
}
