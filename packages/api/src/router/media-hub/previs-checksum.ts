import { createHash } from "node:crypto";

export function stablePrevisJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stablePrevisJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stablePrevisJson(record[key])}`)
    .join(",")}}`;
}

export function previsChecksum(value: unknown): string {
  return `sha256:${createHash("sha256").update(stablePrevisJson(value)).digest("hex")}`;
}
