import { reviewDistrict } from "./review-district.js";
import { expect, it } from "vitest";
import { generateBaseline, resolveConfig, type SchoolConfig } from "../src/index.js";

function read(school: SchoolConfig) {
  const { files } = reviewDistrict({ seed: 42, schools: [school] });
  const students = files["users.csv"]!.rows.filter(u => u.grades?.length);
  const classes = files["classes.csv"]!.rows;
  const placements = files["enrollments.csv"]!.rows.filter(e => e.role === "student");
  return (grade: string) => students.filter(u => u.grades!.includes(grade)).map(u =>
    placements.filter(e => e.userSourcedId === u.sourcedId).map(e => {
      const section = classes.find(c => c.sourcedId === e.classSourcedId)!;
      return files["courses.csv"]!.rows.find(c => c.sourcedId === section.courseSourcedId)!.title;
    }));
}

it("places each ninth grader in English I and a single math course, reserving 20 seats for older students", () => {
  const older = ["10", "11", "12"];
  const readGrade = read({
    grades: ["09", ...older],
    populationSources: [{ grade: "09", courseSettingsIds: [1, 2] }, ...older.map(grade => ({ grade, courseSettingsIds: [4] }))],
    courses: [
      { settingsId: 1, title: "Algebra", grades: ["09"], sections: 6, classSize: { exact: 25 } },
      { settingsId: 2, title: "Geometry", grades: ["09"], sections: 2, classSize: { exact: 25 } },
      { settingsId: 3, title: "English I", grades: ["09", ...older], sections: 10,
        classSize: { exact: 22 }, gradeAllocations: { "09": 200, "10": 10, "11": 6, "12": 4 } },
      { settingsId: 4, title: "History", grades: older, sections: 3, classSize: { exact: 25 },
        gradeAllocations: { "10": 25, "11": 25, "12": 25 } }
    ],
    enrollmentRequirements: [
      { grade: "09", kind: "choose-one", courseSettingsIds: [1, 2] },
      { grade: "09", kind: "required", courseSettingsIds: [3] },
      ...older.map(grade => ({ grade, kind: "optional" as const, courseSettingsIds: [3] }))
    ]
  });
  const ninth = readGrade("09");
  expect(ninth).toHaveLength(200);
  expect(ninth.every(row => row.length === 2 && row.includes("English I"))).toBe(true);
  expect(ninth.filter(row => row.includes("Algebra"))).toHaveLength(150);
  expect(ninth.filter(row => row.includes("Geometry"))).toHaveLength(50);
  expect(older.map(grade => readGrade(grade).filter(row => row.includes("History")).length)).toEqual([25,25,25]);
  expect(older.map(grade => readGrade(grade).filter(row => row.includes("English I")).length)).toEqual([10,6,4]);
});

it("keeps math grade-specific and assigns two distinct electives to every seventh grader", () => {
  const readGrade = read({
    counts: { students: 200 }, grades: ["07", "08"],
    courses: [
      { settingsId: 1, title: "Grade 7 Math", grades: ["07"], sections: 4, classSize: { exact: 25 } },
      ...["Art","Music","Dance"].map((title,i) => ({ settingsId: i+2, title, grades: ["07"], sections: 3 })),
      { settingsId: 5, title: "Grade 8 Math", grades: ["08"], sections: 4 }
    ],
    enrollmentRequirements: [
      { grade: "07", kind: "required", courseSettingsIds: [1] },
      { grade: "07", kind: "choose-several", count: 2, courseSettingsIds: [2,3,4] }
    ]
  });
  expect(readGrade("07").every(row => row.includes("Grade 7 Math") && new Set(row).size === 3)).toBe(true);
  expect(readGrade("08")).toEqual(Array(100).fill(["Grade 8 Math"]));
});

it("weights eligible grades for optional seats without admitting eighth graders", () => {
  const readGrade = read({
    counts: { students: 90 }, grades: ["07","08","09"],
    courses: [
      { title: "Studio", settingsId: 1, sections: 1, grades: ["07","09"], classSize: { exact: 20 },
        gradeWeights: { "07": 3, "09": 1, "08": 100 } },
      { title: "Core", sections: 5 }
    ],
    enrollmentRequirements: ["07","09"].map(grade => ({ grade, kind: "optional", courseSettingsIds: [1] }))
  });
  const studio = (grade: string) => readGrade(grade).filter(row => row.includes("Studio")).length;
  expect(["07","08","09"].map(studio)).toEqual([15,0,5]);
});

it("rejects incompatible grade rules, allocations and capacity at preview and generation", () => {
  const school: SchoolConfig = {
    counts: { students: 20 }, grades: ["07", "08"],
    courses: [{ title: "Studio", settingsId: 1, sections: 1, grades: ["07","08"],
      gradeAllocations: { "07": 8, "08": 2 }, classSize: { exact: 10 } }],
    enrollmentRequirements: [{ grade: "07", kind: "required", courseSettingsIds: [1] }]
  };
  for (const config of [
    school,
    { ...school, enrollmentRequirements: [{ grade: "07", kind: "choose-several" as const, count: 2, courseSettingsIds: [1] }] },
    { ...school, enrollmentRequirements: [], maxClassSize: 9 },
    { ...school, enrollmentRequirements: [], courses: [{ ...school.courses![0], gradeAllocations: { "07": 9, "08": 2 } }] }
  ]) {
    for (const result of [resolveConfig({ schools: [config] }), generateBaseline({ schools: [config] })]) {
      expect(result.valid).toBe(false);
    }
  }
});

it("respects pinned section seats and diagnoses an overbooked exact section", () => {
  const school: SchoolConfig = {
    grades: ["07"], counts: { students: 4 },
    courses: [{ title: "Math", settingsId: 1, sections: 2, classSize: { exact: 2 } }],
    enrollmentRequirements: [{ grade: "07", kind: "required", courseSettingsIds: [1] }],
    overrides: { students: [0,1,2].map(index => ({ index, enrollments: [{ courseIndex: 0, sectionIndex: 0 }] })) }
  };
  expect(resolveConfig({ schools: [school] }).valid).toBe(false);
  school.overrides!.students!.pop();
  expect(read(school)("07")).toEqual(Array(4).fill(["Math"]));
});
