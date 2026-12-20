import type { Family } from "./families.js";
import type { StudentPosition } from "./grouping.js";

export function composeFamily(id: string, students: StudentPosition[], allocateAdult: (schoolIndex: number) => string): Family {
  const adultId = allocateAdult(students[0]!.schoolIndex);
  const studentIds = students.map(student => student.studentId);
  return {
    id, composition: "singleParent", studentIds, adultIds: [adultId],
    relationships: studentIds.map(studentId => ({
      studentId, adultId, relationship: "parent", guardian: true, role: "parent"
    }))
  };
}
