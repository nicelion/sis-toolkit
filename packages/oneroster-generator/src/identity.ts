import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex } from "@noble/hashes/utils";
import { z } from "zod";
import type { GeneratorDiagnostic } from "./config.js";

export const files = {
  district: "orgs.csv", school: "orgs.csv",
  schoolYear: "academicSessions.csv", term: "academicSessions.csv",
  student: "users.csv", teacher: "users.csv", admin: "users.csv", parent: "users.csv",
  course: "courses.csv", class: "classes.csv", enrollment: "enrollments.csv", role: "roles.csv"
} as const;

/** Entity kinds with independently configurable ID formats. */
export type IdKind = keyof typeof files;
type Space = typeof files[IdKind];
export const identitySpaces = [...new Set(Object.values(files))];
/** All issued and retired IDs by CSV file, including one shared user namespace. */
export type IdReservations = Partial<Record<Space, string[]>>;

const range = {
  start: z.int().nonnegative().optional(),
  end: z.int().nonnegative().optional(),
  padding: z.int().nonnegative().max(128).optional()
};
const format = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("uuid") }),
  z.strictObject({ kind: z.literal("sequence"), prefix: z.string().optional(), ...range }),
  z.strictObject({ kind: z.literal("template"), template: z.string()
    .includes("{sequence}")
    .refine(value => !/[{}]/.test(value.replace(/{(sequence|year|districtAbbreviation|schoolAbbreviation)}/g, ""))), ...range })
]).refine(rule => rule.kind === "uuid" || (rule.start ?? 1) <= (rule.end ?? Number.MAX_SAFE_INTEGER), { path: ["end"] });
export const idFormats = z.partialRecord(z.enum(Object.keys(files) as IdKind[]), format);
/** ID rules keyed by entity kind. Omitted kinds retain the familiar prefixed defaults. */
export type IdFormats = z.infer<typeof idFormats>;

export class IdError extends Error {
  constructor(readonly diagnostic: GeneratorDiagnostic) { super(diagnostic.message); }
}

interface Context {
  seed: number;
  year: string;
  districtAbbreviation?: string;
  schoolAbbreviation?: string;
  idFormats?: IdFormats;
  path?: string;
}

function uuid(seed: number, kind: IdKind, n: number) {
  const bytes = sha256(JSON.stringify(["oneroster-id-v1", seed, kind, n])).slice(0, 16);
  bytes[6] = (bytes[6]! & 15) | 0x80;
  bytes[8] = (bytes[8]! & 63) | 0x80;
  const hex = bytesToHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export class IdAllocator {
  private readonly used = new Map<Space, Set<string>>();
  private readonly next = new Map<string, number>();

  constructor(history: IdReservations = {}) {
    for (const file of identitySpaces) {
      if (history[file]) this.used.set(file, new Set(history[file]));
    }
  }

  snapshot(): IdReservations {
    return Object.fromEntries(Array.from(this.used, ([file, ids]) => [file, [...ids]]));
  }

  private space(file: Space) {
    const ids = this.used.get(file) ?? new Set<string>();
    this.used.set(file, ids);
    return ids;
  }

  reserve(kind: IdKind, id: string, path: string) {
    this.reserveInSpace(files[kind], id, path);
  }

  reserveInSpace(file: Space, id: string, path: string) {
    const ids = this.space(file);
    if (ids.has(id)) {
      throw new IdError({ severity: "error", code: "conflicting_input", path, message: "ID already reserved." });
    }
    ids.add(id);
  }

  allocate(kind: IdKind, fallback: string, context: Context) {
    const ids = this.space(files[kind]);
    const rule = context.idFormats?.[kind];
    if (rule?.kind === "uuid") {
      const key = JSON.stringify(["uuid", context.seed, kind]);
      let n = this.next.get(key) ?? 1;
      let id: string;
      do { id = uuid(context.seed, kind, n++); } while (ids.has(id));
      ids.add(id);
      this.next.set(key, n);
      return id;
    }
    if (!rule && !ids.has(fallback)) {
      ids.add(fallback);
      return fallback;
    }
    const ordinal = !rule && ["district", "school", "student", "teacher", "admin", "parent", "course", "class"].includes(kind)
      ? /^(.*-)([0-9]+)$/.exec(fallback) : undefined;
    const template = rule?.kind === "template" ? rule.template : undefined;
    const prefix = rule?.kind === "sequence" ? rule.prefix ?? "" : ordinal?.[1] ?? fallback + "-";
    const parts = template?.split("{sequence}").map(part => part.replace(
      /{(districtAbbreviation|schoolAbbreviation|year)}/g,
      (_, token: "districtAbbreviation" | "schoolAbbreviation" | "year") => {
        if (context[token]) return context[token];
        throw new IdError({
          severity: "error", code: "missing_id_variable",
          path: (context.path ?? "idFormats." + kind) + ".template",
          message: `ID template requires ${token}.`
        });
      }
    ));
    const padding = rule?.padding ?? 0;
    const start = rule?.start ?? (ordinal ? Number(ordinal[2]) : rule ? 1 : 2);
    const key = JSON.stringify([files[kind], parts ?? prefix, padding, rule ? start : "default"]);
    let n = Math.max(start, this.next.get(key) ?? start);
    while (n <= (rule?.end ?? Number.MAX_SAFE_INTEGER)) {
      const number = String(n).padStart(padding, "0");
      const id = parts ? parts.join(number) : prefix + number;
      n++;
      if (ids.has(id)) continue;
      ids.add(id);
      this.next.set(key, n);
      return id;
    }
    throw new IdError({
      severity: "error", code: "id_exhausted", path: context.path ?? "idFormats." + kind,
      message: "The configured ID range has no unused values."
    });
  }
}
