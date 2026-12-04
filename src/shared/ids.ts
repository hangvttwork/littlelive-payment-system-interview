import { randomUUID } from "node:crypto";

export type IdGenerator = (prefix: string) => string;

export const uuidGenerator: IdGenerator = (prefix) => `${prefix}_${randomUUID()}`;

export function sequentialGenerator(): IdGenerator {
  const counters = new Map<string, number>();
  return (prefix) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return `${prefix}_${String(next).padStart(4, "0")}`;
  };
}
