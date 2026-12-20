import type { Course } from "@nicelion/sced-utils";

const primary = ["KG", "01", "02", "03", "04", "05"];
const middle = ["06", "07", "08"];
const high = ["09", "10", "11", "12"];
const beforeHigh = [...primary, ...middle];

/** Normalize for matching only. CSV records retain the school's original grade strings. */
export function gradeKey(input: string) {
  const grade = input.trim().toUpperCase();
  if (["K", "KG", "KINDERGARTEN"].includes(grade)) return "KG";
  if (["PK", "PREK", "PRE-K", "PRE-KINDERGARTEN"].includes(grade)) return "PK";
  if (["EC", "EE", "EARLY CHILDHOOD EDUCATION"].includes(grade)) return "EC";
  if (grade === "0" || grade === "00") return "KG";
  return grade.padStart(2, "0");
}

// SCED course records contain codes and titles. These ranges are generator defaults.
// Match whole labels so "Teaching—Early Childhood Education" remains a high school course.
export function courseGrades({ code, title }: Course): string[] {
  const label = (title.match(/\(([^()]+)\)$/)?.[1] ?? title).toLowerCase();
  const grade = /^(?:grade (\d+)|(\d+)th grade)$/.exec(label);
  if (grade) return [gradeKey(grade[1] ?? grade[2]!)];
  switch (label) {
    case "early childhood education": return ["EC"];
    case "pre-kindergarten": return ["PK"];
    case "kindergarten": return ["KG"];
    case "freshmen and sophomores": return ["09", "10"];
    case "juniors and seniors": return ["11", "12"];
    case "prior-to-secondary education":
    case "prior-to-secondary":
      return code === "03010" || code === "03011" ? middle : beforeHigh;
  }
  if (title === "IB Primary Years Program") return primary;
  if (title.endsWith("Middle Years Program")) return [...middle, "09", "10"];
  if (/^(AP |IB )|calculus|^Algebra III$| IV$/i.test(title)) return ["11", "12"];
  if (/ II$| III$/i.test(title)) return ["10", "11", "12"];
  return high;
}
