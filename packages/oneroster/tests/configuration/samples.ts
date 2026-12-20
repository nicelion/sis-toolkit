import { strToU8, unzipSync, zipSync } from "fflate";
import type { DataFilename, ParsedFileSet } from "../../src/index.js";

// Independent expectations for mandatory headers beyond the three common ones.
// Each ID names an unmodified, valid 1EdTech package containing the given file.
export const samples = {
  "academicSessions.csv": ["VRd106", "title", "type", "startDate", "endDate", "schoolYear"],
  "categories.csv": ["VOd002", "title"],
  "classes.csv": ["VRb006", "title", "courseSourcedId", "classType", "schoolSourcedId", "termSourcedIds"],
  "classResources.csv": ["VCd003", "classSourcedId", "resourceSourcedId"],
  "courses.csv": ["VRb005", "title", "orgSourcedId"],
  "courseResources.csv": ["VCd002", "courseSourcedId", "resourceSourcedId"],
  "demographics.csv": ["VRd124"],
  "enrollments.csv": ["VRd136", "classSourcedId", "schoolSourcedId", "userSourcedId", "role"],
  "lineItemLearningObjectiveIds.csv": ["VOd009", "lineItemSourcedId", "source", "learningObjectiveId"],
  "lineItems.csv": ["VOd103", "title", "assignDate", "dueDate", "classSourcedId", "categorySourcedId",
    "academicSessionSourcedId", "schoolSourcedId"],
  "lineItemScoreScales.csv": ["VOd119", "lineItemSourcedId", "scoreScaleSourcedId"],
  "orgs.csv": ["VCd106", "name", "type"],
  "resources.csv": ["VCd108", "vendorResourceId"],
  "resultLearningObjectiveIds.csv": ["VOd122", "resultSourcedId", "source", "learningObjectiveId"],
  "results.csv": ["VOd104", "lineItemSourcedId", "studentSourcedId", "scoreStatus", "scoreDate"],
  "resultScoreScales.csv": ["VOd118", "resultSourcedId", "scoreScaleSourcedId"],
  "roles.csv": ["VRd170", "userSourcedId", "roleType", "role", "orgSourcedId"],
  "scoreScales.csv": ["VOd005", "title", "type", "orgSourcedId", "courseSourcedId", "classSourcedId", "scoreScaleValue"],
  "userProfiles.csv": ["VRd183", "userSourcedId", "profileType", "vendorId", "credentialType", "username"],
  "userResources.csv": ["VCd102", "userSourcedId", "resourceSourcedId"],
  "users.csv": ["VRd138", "enabledUser", "username", "givenName", "familyName"]
} satisfies Record<DataFilename, [string, ...string[]]>;

export const filenames = Object.keys(samples) as DataFilename[];
type Preview = NonNullable<ParsedFileSet["csv"]>[number];

// Supplemental cases only. Re-encode the edited CSV in memory, preserving all
// other entries. Quote every cell so commas and newlines stay in their fields.
export function variant(zip: Uint8Array, file: Preview, edit: (cells: string[], index: number) => string[]) {
  const files = unzipSync(zip);
  const lines = [file.headers, ...file.rows].map((cells, i) =>
    edit([...cells], i).map(value => '"' + value.replaceAll('"', '""') + '"').join(",")
  );
  files[file.name] = strToU8(lines.join("\r\n") + "\r\n");
  return zipSync(files, { level: 0 });
}
