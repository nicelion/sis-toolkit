import { z } from "zod";
import { resolveConfig } from "./config.js";
import { appendEntity, createSchool } from "./entities.js";
import type { OperationContext } from "./scenario.js";

/** Name of a single earlier creation in the same scenario. */
export interface TemporaryReference {
  /** Batch-local name, distinct from a literal sourcedId. */
  ref: string;
}

const name = z.string().trim().min(1);
export const reference = z.strictObject({ ref: name });
type Kind = "school" | "schoolYear" | "term";

export class References {
  private readonly bindings = new Map<string, { kind: Kind, id: string }>();

  bind(context: OperationContext, ref: string | undefined, kind: Kind, id: string, path = "ref") {
    if (ref === undefined) return;
    const label = name.safeParse(ref);
    if (!label.success) return context.fail("invalid_reference", "Supply a nonempty temporary name.", path);
    if (this.bindings.has(label.data)) return context.fail("duplicate_reference", "Name each creation only once.", path);
    this.bindings.set(label.data, { kind, id });
  }

  resolve(context: OperationContext, value: string | TemporaryReference, kind: Kind, path: string) {
    if (typeof value === "string") return value;
    const label = reference.safeParse(value);
    const target = label.success && this.bindings.get(label.data.ref);
    if (!target) {
      context.fail("unknown_reference", "Name an earlier creation in this scenario.", path);
      return;
    }
    if (target.kind !== kind) {
      context.fail("wrong_reference_kind", "Choose a creation of the required kind.", path);
      return;
    }
    return target.id;
  }
}

const school = z.strictObject({
  kind: z.literal("create-school"), ref: name.optional(), name: z.string().min(1),
  abbreviation: z.string().min(1).optional(), sourcedId: z.string().min(1).optional()
});

/** Add an empty school under the current district with inherited generation settings. */
export type SchoolCreation = z.infer<typeof school>;

export function addSchool(context: OperationContext, operation: SchoolCreation) {
  const { draft, ids, fail, references } = context;
  const parsed = school.safeParse(operation);
  if (!parsed.success) return fail("invalid_operation", "Supply a school name and valid optional identifiers.", parsed.error.issues[0]?.path.join("."));
  const { name, abbreviation, sourcedId, ref } = parsed.data;
  const result = appendEntity(draft, createSchool({
    name, sourcedId, parentSourcedId: draft.settings.district!.sourcedId
  }), ids, abbreviation);
  if (!result.valid) {
    for (const issue of result.diagnostics) fail(issue.code, issue.message, issue.path?.replace(/^fields\./, ""));
    return;
  }
  const id = result.data.roster.files["orgs.csv"]!.rows.at(-1)!.sourcedId;
  const config = { ...draft.config, schools: [...draft.config.schools!, { name, abbreviation, sourcedId: id }] };
  const settings = resolveConfig(config);
  if (!settings.valid) {
    for (const issue of settings.diagnostics) fail(issue.code, issue.message, issue.path);
    return;
  }
  draft.config = config;
  draft.settings = settings.data;
  draft.roster = result.data.roster;
  operation.sourcedId = id;
  references.bind(context, ref, "school", id);
}
