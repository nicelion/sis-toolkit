export interface CellCodec {
  decode(raw: string): unknown;
  encode(value: unknown): string;
}

export const text: CellCodec = {
  decode: (raw) => raw || undefined,
  encode: (value) => String(value ?? "")
};

export const list: CellCodec = {
  decode: (raw) => (raw ? raw.split(",") : []),
  encode: (value) => (Array.isArray(value) ? value.join(",") : "")
};

export const boolean: CellCodec = {
  decode: (raw) => (raw === "true" ? true : raw === "false" ? false : raw || undefined),
  encode: (value) => String(value ?? "")
};
