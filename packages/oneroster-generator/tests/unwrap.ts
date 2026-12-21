import type { Result } from "../src/index.js";

export function unwrap<T>(result: Result<T>) {
  if (!result.valid) throw Error(JSON.stringify(result.diagnostics));
  return result.data;
}
