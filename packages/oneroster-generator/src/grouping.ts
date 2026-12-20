/** A generated student's position in the district, before assigning contacts. */
export interface StudentPosition {
  studentId: string;
  schoolIndex: number;
  grade: string;
}

export function groupStudents(students: StudentPosition[]): StudentPosition[][] {
  const groups: StudentPosition[][] = [];
  for (let i = 0; i < students.length; i += 3) groups.push(students.slice(i, i + 3));
  return groups;
}
