import type { Issue } from "./diagnostics.js";

export const invalidText = /[\r\ud800-\udfff]/u;
export const metadataKey = /^metadata\.[^\r\n]+$/;
export interface CsvRow {
  record: number;
  values: Record<string, string>;
}

interface Column {
  key: string;
  index: number;
}

interface CsvReadOptions {
  metadata: boolean;
  allowUnorderedHeaders: boolean;
  ignoreUnknownHeaders: boolean;
  skipped?: ReadonlySet<string>;
  canOmit?: (key: string) => boolean;
  preview?: { headers: string[]; rows: string[][] };
}

function selectColumns(header: string[], expected: string[], issue: Issue, options: CsvReadOptions) {
  function invalid() {
    issue("invalid_header", "Expected unique, ordered OneRoster columns.", 1);
    return undefined;
  }
  const supplied = new Set(header);
  if (supplied.size !== header.length) return invalid();

  const missing = expected.filter(key => !supplied.has(key));
  if (missing.some(key => !options.canOmit?.(key))) return invalid();
  const present = expected.filter(key => supplied.has(key));

  const standard = new Set(expected);
  const columns: Column[] = [];
  const ignored: string[] = [];
  let standardCount = 0;
  let reordered = false;
  for (const [index, key] of header.entries()) {
    if (standard.has(key)) {
      if (key !== present[standardCount]) reordered = true;
      standardCount++;
      if (options.skipped?.has(key)) continue;
    } else if (key.startsWith("metadata.")) {
      if (!options.metadata || !metadataKey.test(key) || standardCount !== present.length) return invalid();
    } else {
      if (!options.ignoreUnknownHeaders || !key.trim()) return invalid();
      ignored.push(key);
      continue;
    }
    columns.push({ key, index });
  }
  if (reordered && !options.allowUnorderedHeaders) return invalid();

  for (const key of missing) {
    issue("missing_optional_header", "Missing optional column treated as blank.", 1, key, "warning");
  }

  for (const key of present) {
    if (options.skipped?.has(key)) {
      issue("header_skipped", "Column excluded by parseHeaders.", 1, key, "warning");
    }
  }
  for (const key of ignored) {
    issue("unknown_header_ignored", "Unrecognized CSV column was ignored.", 1, key, "warning");
  }
  if (reordered) {
    issue(
      "unordered_headers",
      "Columns are out of OneRoster order. Values were matched by header name.",
      1,
      undefined,
      "warning"
    );
  }
  return columns;
}

export function readCsv(content: string | Uint8Array, expected: string[], issue: Issue, options: CsvReadOptions) {
  let text: string;
  try {
    text =
      typeof content === "string"
        ? content.replace(/^\ufeff/, "")
        : new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    issue("invalid_utf8", "Expected UTF-8 encoded CSV.");
    return [];
  }
  if (/[\ud800-\udfff]/u.test(text)) {
    issue("invalid_utf8", "Expected well-formed Unicode text.");
    return [];
  }
  const rows: CsvRow[] = [];
  let width = 0;
  let columns: Column[] = [];
  let cells: string[] = [];
  let cell = "";
  let record = 1;
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) {
        issue("invalid_quote", "Missing closing quote.", record);
        return rows;
      }
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else {
        if (char === "\r") issue("invalid_character", "Carriage return inside a field.", record);
        cell += char;
      }
    } else if (char === "," || char === "\n" || char === "\r" || char === undefined) {
      if (char === undefined && record > 1 && !cells.length && !cell && !closed) break;
      cells.push(cell);
      cell = "";
      closed = false;
      if (char === ",") continue;
      if (char === "\r" && text[i + 1] === "\n") i++;
      if (record === 1) {
        const selected = selectColumns(cells, expected, issue, options);
        if (!selected) return [];
        columns = selected;
        width = cells.length;
        if (options.preview) options.preview.headers = cells;
      } else if (cells.length !== width) {
        issue("invalid_width", "Record width differs from header.", record);
      } else {
        options.preview?.rows.push(cells);
        rows.push({ record, values: Object.fromEntries(columns.map(({ key, index }) => [key, cells[index]!])) });
      }
      record++;
      cells = [];
    } else if (closed || (char === '"' && cell)) {
      issue("invalid_quote", "Unexpected quote or text after closing quote.", record);
      return rows;
    } else if (char === '"') {
      quoted = true;
    } else {
      cell += char;
    }
  }
  if (record === 2) issue("empty_file", "A supplied CSV requires at least one data row.");
  return rows;
}

export function stringifyCsv(headers: string[], rows: readonly Record<string, unknown>[]): string {
  const lines = [headers.map(escapeCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => escapeCell(row[header] ?? "")).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

function escapeCell(value: unknown): string {
  const stringValue = Array.isArray(value) ? value.join(",") : String(value ?? "");
  if (/[",\r\n]/.test(stringValue)) {
    return `"${stringValue.replaceAll('"', '""')}"`;
  }
  return stringValue;
}
