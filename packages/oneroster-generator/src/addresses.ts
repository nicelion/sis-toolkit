import type { GeneratorDiagnostic, Result } from "./config.js";

/** Sample data for expanding a username or email template. */
export interface AddressInput {
  /** Template with brace-delimited variable names. */
  template: string;
  /** Existing emails or usernames in allocation order. */
  existing?: readonly string[];
  /** Exact caller-supplied value. A collision never changes an override. */
  override?: string;
  /** Default to suffixing generated duplicates starting at 2. */
  collisionPolicy?: "suffix" | "reject" | "allow";
  /** Given name. */
  firstName?: string;
  /** Family name. */
  lastName?: string;
  /** Primary assignment, with siteAdministrator mapped to admin. */
  role?: string;
  /** User identifier. */
  sourcedId?: string;
  /** District abbreviation. */
  districtAbbreviation?: string;
  /** School abbreviation. */
  schoolAbbreviation?: string;
  /** School email domain. */
  domain?: string;
}

export function addressRole(role: string) {
  return role === "siteAdministrator" ? "admin" : role;
}

function normalize(value: string) {
  return value.trim().toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._'-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.|\.$/g, "");
}

/** Render an email with the same normalization and primary role as generation. */
export function previewEmail(input: AddressInput): Result<string> {
  return new AddressRegistry("email", input.existing).allocate(input);
}

/** Render a username with the same settings and reservations as generation. */
export function previewUsername(input: AddressInput): Result<string> {
  return new AddressRegistry("username", input.existing).allocate(input);
}

function render(input: AddressInput): Result<string> {
  const values: Record<string, string | undefined> = {
    firstName: input.firstName, lastName: input.lastName, sourcedId: input.sourcedId,
    schoolAbbreviation: input.schoolAbbreviation, districtAbbreviation: input.districtAbbreviation,
    role: input.role && addressRole(input.role), domain: input.domain
  };
  const diagnostics: GeneratorDiagnostic[] = [];
  const seen = new Set<string>();
  const data = input.template.trim().replace(/\{([^{}]*)\}/g, (token: string, key: string) => {
    const known = Object.hasOwn(values, key);
    const value = known && normalize(values[key] ?? "");
    if (value) return value;
    if (!seen.has(key)) {
      seen.add(key);
      diagnostics.push({
        severity: "error", path: "template",
        code: known ? "missing_template_variable" : "unknown_template_variable",
        message: known ? `Enter values for ${token}.` : `Unknown variable ${token}.`
      });
    }
    return "";
  });
  return diagnostics.length ? { valid: false, diagnostics } : { valid: true, data, diagnostics };
}

export class AddressRegistry {
  private readonly used: Set<string>;
  private readonly explicit = new Set<string>();
  private readonly next = new Map<string, number>();

  constructor(private kind: "username" | "email", existing: readonly string[] = []) {
    this.used = new Set(existing.map(value => value.toLowerCase()));
  }

  reserveOverride(value: string) {
    this.explicit.add(value.toLowerCase());
  }

  allocate(input: AddressInput): Result<string> {
    const rendered = input.override === undefined ? render(input) : { valid: true, data: input.override } as const;
    if (!rendered.valid) return rendered;
    let data = rendered.data;
    const key = data.toLowerCase();
    const at = this.kind === "email" ? data.lastIndexOf("@") : data.length;
    if (!data.trim() || at <= 0 || (this.kind === "email" && at === data.length - 1)) {
      return { valid: false, diagnostics: [{
        severity: "error", code: "invalid_value", message: `Invalid ${this.kind}.`
      }] };
    }
    const taken = (value: string) => this.used.has(value) ||
      (input.override === undefined && this.explicit.has(value));
    if (input.collisionPolicy !== "allow" && taken(key)) {
      if (input.override !== undefined || input.collisionPolicy === "reject") {
        return { valid: false, diagnostics: [{
          severity: "error", code: this.kind + "_collision", message: `Duplicate ${this.kind}.`
        }] };
      }
      let suffix = this.next.get(key) ?? 2;
      do {
        data = data.slice(0, at) + suffix++ + rendered.data.slice(at);
      } while (taken(data.toLowerCase()));
      this.next.set(key, suffix);
    }
    this.used.add(data.toLowerCase());
    return { valid: true, data, diagnostics: [] };
  }
}
