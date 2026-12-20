import { z } from "zod";
import { date, extension, id, standardFields, stringList } from "./common.js";

const files = {
  "academicSessions.csv": z
    .object({
      ...standardFields("academicSessions"),
      title: z.string().min(1),
      type: z.union([z.enum(["gradingPeriod", "semester", "schoolYear", "term"]), extension]),
      startDate: date,
      endDate: date,
      parentSourcedId: id<"academicSessions">().optional(),
      schoolYear: z
        .string()
        .regex(/^\d{4}$/)
        .brand<"Year">()
    })
    .refine((row) => row.startDate < row.endDate, { path: ["endDate"] }),
  "courses.csv": z
    .object({
      ...standardFields("courses"),
      schoolYearSourcedId: id<"academicSessions">().optional(),
      title: z.string().min(1),
      courseCode: z.string().optional(),
      grades: stringList,
      orgSourcedId: id<"orgs">(),
      subjects: stringList,
      subjectCodes: stringList
    }),
  "classes.csv": z
    .object({
      ...standardFields("classes"),
      title: z.string().min(1),
      grades: stringList,
      courseSourcedId: id<"courses">(),
      classCode: z.string().optional(),
      classType: z.union([z.enum(["homeroom", "scheduled"]), extension]),
      location: z.string().optional(),
      schoolSourcedId: id<"orgs">(),
      termSourcedIds: z.array(id<"academicSessions">()).min(1),
      subjects: stringList,
      subjectCodes: stringList,
      periods: stringList
    })
};

function pairedSubjects(row: { subjects: string[]; subjectCodes: string[] }) {
  return row.subjects.length === row.subjectCodes.length;
}

export const academic = {
  ...files,
  "courses.csv": files["courses.csv"].refine(pairedSubjects, { path: ["subjectCodes"] }),
  "classes.csv": files["classes.csv"].refine(pairedSubjects, { path: ["subjectCodes"] })
};

// Keep the individual field schemas when one side of the pair is intentionally skipped.
export function withoutSubjectPairing(name: "classes.csv" | "courses.csv") {
  return files[name];
}

export function requiredTargetType(file: string, field: string) {
  if (field === "schoolSourcedId") return "school";
  if (file === "courses.csv" && field === "schoolYearSourcedId") return "schoolYear";
}
