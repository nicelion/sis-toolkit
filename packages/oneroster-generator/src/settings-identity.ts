import type { DistrictConfig, GeneratorDiagnostic } from "./config.js";

type Item = { settingsId?: number };

// Work on the parsed copy only. Bind legacy indexes before sorting, then
// translate persistent references back into the indexes used by the planners.
export function orderSettings(config: DistrictConfig, migrate: boolean, diagnostics: GeneratorDiagnostic[]) {
  function fail(path: string, message: string) {
    diagnostics.push({ severity: "error", code: "conflicting_input", path, message });
  }
  function order(items: Item[] = [], path: string) {
    const ids = new Set<number>();
    items.forEach(({ settingsId }, i) => {
      if (settingsId === undefined) return;
      if (ids.has(settingsId)) fail(path + "[" + i + "].settingsId", "Choose a unique settings ID.");
      ids.add(settingsId);
    });
    if (migrate || ids.size) {
      let next = 0;
      for (const item of items) {
        if (item.settingsId !== undefined) continue;
        while (ids.has(next)) next++;
        item.settingsId = next++;
      }
    }
    const original = items.map(item => item.settingsId);
    if (original[0] !== undefined) items.sort((a, b) => a.settingsId! - b.settingsId!);
    const indexes = new Map(items.map((item, i) => [item.settingsId, i]));
    return (index: number, id: number | undefined, field: string) => {
      const target = id ?? original[index];
      if (target === undefined) return;
      const position = indexes.get(target);
      if (position === undefined) {
        fail(field, "The assignment refers to missing settings.");
        return;
      }
      return { target, position };
    };
  }
  const defaults = order(config.defaults?.courses, "defaults.courses");
  config.schools?.forEach((school, i) => {
    const path = "schools[" + i + "]";
    const course = school.courses ? order(school.courses, path + ".courses") : defaults;
    function bind(requests: { courseIndex: number; courseSettingsId?: number }[] | undefined, field: string) {
      requests?.forEach((request, j) => {
        const ref = course(request.courseIndex, request.courseSettingsId, path + "." + field + "[" + j + "].courseSettingsId");
        if (ref) {
          request.courseSettingsId = ref.target;
          request.courseIndex = ref.position;
        }
      });
    }
    school.placementLocks?.forEach((s, j) => bind(s.enrollments, "placementLocks[" + j + "].enrollments"));
    school.overrides?.students?.forEach((s, j) => bind(s.enrollments, "overrides.students[" + j + "].enrollments"));
    school.overrides?.teachers?.forEach((t, j) => bind(t.assignments, "overrides.teachers[" + j + "].assignments"));
  });
  const school = order(config.schools, "schools");
  config.families?.explicit?.forEach((family, i) => family.students.forEach((student, j) => {
    const ref = school(student.schoolIndex, student.schoolSettingsId, `families.explicit[${i}].students[${j}].schoolSettingsId`);
    if (ref) {
      student.schoolSettingsId = ref.target;
      student.schoolIndex = ref.position;
    }
  }));
}
