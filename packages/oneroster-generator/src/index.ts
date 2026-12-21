export { resolveFamilyRole } from "./families.js";
export type { Family, ExplicitFamily, FamilySettings, FamilyRelationship } from "./families.js";
export { restoreRevision, type SavedTransition } from "./restore.js";
export { compareRosters } from "./changes.js";
export type { GeneratedDataFile } from "./engine.js";
export {
  identifySettings, type SettingsIdentityResult, resolveConfig, type DistrictConfig, type SchoolConfig, type ResolvedDistrictConfig,
  type GenerationSettings, type Result, type GeneratorDiagnostic
} from "./config.js";
export type { SettingsChange } from "./settings.js";
export { generateFileSet, type GenerationOptions, type FileSetConfig } from "./generate.js";
export * from "./invalid-export.js";
export { previewEmail, previewUsername, type AddressInput } from "./addresses.js";
export type { IdKind, IdFormats, IdReservations } from "./identity.js";
export {
  enrollmentRoles, createRecords, generateStudents, generateParents, generateStaff, type CreationContext, type CreatedRecords,
  type PersonOverride, type StudentOverride, type ArrivalInput, type StudentInput, type ParentInput, type StaffInput, type CreationOperation, type StudentArrival, type ParentArrival, type StaffArrival
} from "./creation.js";
export { listScedCourses } from "./courses.js";
export type { TeachingAssignment } from "./responsibilities.js";
export type { Population } from "./population.js";
export type { ResolvedCourse } from "./courses.js";
export { importBaseline } from "./import.js";
export { generateBaseline, type Snapshot } from "./snapshot.js";
export { createDistrict, openDistrict, type District } from "./district.js";
export {
  createOrganization, createSchool, createSchoolYear, createTerm, createCourse, createClass, createRole, createEnrollment,
  type EntityKind, type EntityOperation, type EntityFields
} from "./entities.js";

export { applyScenario, type Scenario, type Preview, type Operation, type AccessChange, type GroupAccessChange } from "./scenario.js";
export type { ChangeCounts, RecordChange, RosterRow } from "./changes.js";
export { selectUsers, type UserCriteria, type UserSelection, type ResolvedSelection } from "./selection.js";
export type { SchoolTransfer, ClassPlacement, ClassEnrollmentChange } from "./placements.js";
export type { RecordDeletion, DeletionFact } from "./deletion.js";
export type { SchoolCreation, TemporaryReference } from "./references.js";
export type { CopyClassSchedule, CreateSchoolYear, TermMapping } from "./schedule.js";
export { generateDelta } from "./delta.js";
export type { GradeAdvancement, Graduation, DistrictDeparture } from "./progression.js";
export type { StaffRoleChange } from "./staff-role.js";
export type { EmailChange, UsernameChange, UserIdReplacement } from "./user-identity.js";
export * from "./simulation.js";
export { generateBulkOmission, type BulkOmissionExport } from "./omission.js";
export { activeOn, activeEnrollment, classTerms, classTermEndOn } from "./assignments.js";
export { nextGrades } from "./progression.js";
export { familyReport, type FamilyReport } from "./family-report.js";
export { generateFileSetWithFamilyReports } from "./generate.js";
export type { FamilyChange } from "./family-changes.js";
export * from "./school-templates.js";
export { generateExchange, type ExchangeProfile, type ExchangeTrace, type Exchange } from "./exchange.js";
export { previewGeneration, rerollPlan, type RerollOptions, type GenerationPlan } from "./plan.js";
export { materializePlan } from "./snapshot.js";
export type { SchoolSchedule } from "./timetable.js";
export type { EnrollmentPlan } from "./enrollments.js";
export type { TeachingPlan } from "./teaching.js";
export { generateBaselineAsync, type BaselineProgress, type BaselineBatch, type BaselineMetadata, type BaselineOptions, type BatchOptions } from "./background.js";
export { createGenerationRecipe, replayGenerationRecipe, type GenerationRecipe } from "./recipe.js";
