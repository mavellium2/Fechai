import { createHash } from "node:crypto";
import type { Json } from "./types";

/** JSON com chaves ordenadas: o mesmo estado gera sempre o mesmo texto. */
export function canonicalJson(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function stateHash(value: Json): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}
