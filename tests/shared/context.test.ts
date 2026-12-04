import { describe, expect, it } from "vitest";
import { documentNumber, inMemorySequences, randomSequences } from "../../src/shared/context.js";

describe("randomSequences", () => {
  it("gives 6 digit numbers and never the same one twice", () => {
    const next = randomSequences();
    const numbers = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const n = next("invoice");
      expect(n).toBeGreaterThanOrEqual(100000);
      expect(n).toBeLessThan(1000000);
      numbers.add(n);
    }
    expect(numbers.size).toBe(2000);
  });
});

describe("inMemorySequences", () => {
  it("counts up from 1 for each series", () => {
    const next = inMemorySequences();
    expect([next("a"), next("a"), next("b")]).toEqual([1, 2, 1]);
  });
});

describe("documentNumber", () => {
  it("adds the prefix and year", () => {
    expect(documentNumber("INVOICE", new Date("2026-01-15T10:00:00Z"), 482913)).toBe("INVOICE-2026-482913");
    expect(documentNumber("RCPT", new Date("2026-01-15T10:00:00Z"), 7)).toBe("RCPT-2026-00007");
  });
});
