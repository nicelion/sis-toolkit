import { createOneRoster, type RecordId } from "@nicelion/oneroster";

createOneRoster({ version: "1.2", allowUnorderedHeaders: true });
createOneRoster({ version: "1.2", ignoreUnknownHeaders: true });
createOneRoster({ version: "1.2", allowMissingOptionalHeaders: true });

const result = createOneRoster({ version: "1.2" }).parse(new Uint8Array());
if (result.valid) {
  const id: RecordId<"users"> = result.data.files["roles.csv"]!.rows[0]!.userSourcedId;
  // @ts-expect-error A user reference cannot identify a course.
  const course: RecordId<"courses"> = id;
}

if (result.valid) {
  const resource = result.data.files["resources.csv"]!.rows[0]!;
  // @ts-expect-error An authored string is not a parsed vendor resource ID.
  const resourceId: typeof resource.vendorResourceId = "book";
  // @ts-expect-error The vendor and its application have distinct identifiers.
  const vendor: typeof resource.vendorId = resource.applicationId;
}

const filtered = createOneRoster({
  version: "1.2",
  validationRules: { "users.csv": {
    requiredHeaders: { email: true, phone: false },
    parseHeaders: { phone: false, grades: false, userIds: true }
  } }
}).parse(new Uint8Array());
if (filtered.valid) {
  const user = filtered.data.files["users.csv"]!.rows[0]!;
  user.userIds.map(id => id.type);
  // @ts-expect-error Skipped list fields are omitted even when the schema supplies defaults.
  user.grades;
  // @ts-expect-error Explicitly skipped scalars are omitted.
  user.phone;
}
// @ts-expect-error Mandatory values cannot be disabled.
createOneRoster({ version: "1.2", validationRules: { "orgs.csv": { parseHeaders: { name: false } } } });
// @ts-expect-error Even bulk exchanges need both mode headers.
createOneRoster({ version: "1.2", validationRules: { "users.csv": { requiredHeaders: { status: false } } } });
// @ts-expect-error Field names belong to their file.
createOneRoster({ version: "1.2", validationRules: { "orgs.csv": { parseHeaders: { phone: false } } } });
