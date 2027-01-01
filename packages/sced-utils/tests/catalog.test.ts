import { expect, test } from "vitest";
import { getSubjectArea, scedVersion, type Course } from "../src/index.js";
import * as english from "../src/courses/01.js";
import { course02052, getCourse as getMathematicsCourse } from "../src/courses/02.js";
import { getCourse, listCourses } from "../src/courses/all.js";

test("looks up official subject areas by subject code or course prefix", () => {
  expect(scedVersion).toBe("13.0");
  const area = { code: "01", name: "English Language and Literature" };
  expect(getSubjectArea("01")).toEqual(area);
  expect(getSubjectArea("01001")).toEqual(area);
  expect(getSubjectArea("01000")).toEqual(area);
  expect(getSubjectArea("25")).toEqual({ code: "25", name: "Integrative Learning" });
  expect(getSubjectArea("06")).toBeUndefined();
});

test("shares the same readonly course across each lookup", () => {
  const course: Course = english.course01001;
  expect(course).toEqual({ code: "01001", title: "English/Language Arts I (9th grade)" });
  expect(Object.isFrozen(course)).toBe(true);
  expect(english.getCourse("01001")).toBe(course);
  expect(getCourse("01001")).toBe(course);
  expect(getMathematicsCourse("02052")).toBe(course02052);
  expect(getCourse("02052")).toBe(course02052);
  expect(english.getCourse("02052")).toBeUndefined();
});

test.each(["", " 01", "1001", "01001\n", "01001G1.0011", "toString", "__proto__"])(
  "rejects malformed code %j",
  (code) => {
    expect(getSubjectArea(code)).toBeUndefined();
    expect(english.getCourse(code)).toBeUndefined();
    expect(getCourse(code)).toBeUndefined();
  }
);

test("returns undefined for codes outside the current catalog", () => {
  expect(getCourse("01000")).toBeUndefined();
  expect(getCourse("06001")).toBeUndefined();
  expect(getCourse("99000")).toBeUndefined();
});

test("lists each current course once in code order using the shared records", () => {
  const catalog = listCourses();
  const codes = catalog.map(course => course.code);
  expect(codes).toHaveLength(1791);
  expect(codes).toEqual([...new Set(codes)].sort());
  expect(catalog.every(course => getCourse(course.code) === course && getSubjectArea(course.code))).toBe(true);
});
