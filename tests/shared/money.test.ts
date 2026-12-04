import { describe, expect, it } from "vitest";
import { ValidationError } from "../../src/shared/errors.js";
import { applyRate, assertMoney, format, MAX_MONEY, multiply, rateToPpm, sum, toMajor, toMinor } from "../../src/shared/money.js";

describe("toMinor / toMajor", () => {
  it("converts decimal major units to integer cents without float drift", () => {
    expect(toMinor(500)).toBe(50_000);
    expect(toMinor(25.5)).toBe(2_550);
    expect(toMinor(0.29)).toBe(29); // 0.29 * 100 = 28.999999999999996 in IEEE-754
    expect(toMinor(1.005 + 0.005)).toBe(101); // binary noise within tolerance
    expect(toMinor(-50)).toBe(-5_000);
    expect(Object.is(toMinor(-0), 0)).toBe(true);
    expect(toMajor(58_957)).toBe(589.57);
  });

  it("rejects sub-cent precision and non-finite input instead of rounding money", () => {
    expect(() => toMinor(10.001)).toThrow(ValidationError);
    expect(() => toMinor(Number.NaN)).toThrow(ValidationError);
    expect(() => toMinor(Number.POSITIVE_INFINITY)).toThrow(ValidationError);
    expect(() => toMinor(1e17)).toThrow(ValidationError); // beyond MAX_MONEY
  });
});

describe("assertMoney", () => {
  it("accepts safe integers only", () => {
    expect(() => assertMoney(0)).not.toThrow();
    expect(() => assertMoney(MAX_MONEY)).not.toThrow();
    expect(() => assertMoney(10.5)).toThrow(ValidationError);
    expect(() => assertMoney(MAX_MONEY + 1)).toThrow(ValidationError);
  });
});

describe("applyRate", () => {
  it("rounds half away from zero", () => {
    expect(applyRate(50, 0.07)).toBe(4); // 3.5 -> 4
    expect(applyRate(-50, 0.07)).toBe(-4); // -3.5 -> -4
    expect(applyRate(49, 0.07)).toBe(3); // 3.43 -> 3
    expect(applyRate(5_100, 0.07)).toBe(357);
  });

  it("is exact for very large amounts where float math loses cents", () => {
    const amount = 9_007_199_254_740_000; // just under MAX_MONEY
    // amount * 0.07 is exactly 630_503_947_831_800
    expect(applyRate(amount, 0.07)).toBe(630_503_947_831_800);
    expect(applyRate(MAX_MONEY, 1)).toBe(MAX_MONEY);
  });

  it("validates the rate", () => {
    expect(() => applyRate(100, -0.01)).toThrow(ValidationError);
    expect(() => applyRate(100, 1.01)).toThrow(ValidationError);
    expect(() => applyRate(100, Number.NaN)).toThrow(ValidationError);
    expect(() => rateToPpm(0.0000001)).toThrow(ValidationError);
    expect(rateToPpm(0.07)).toBe(70_000);
  });
});

describe("multiply / sum overflow guards", () => {
  it("throws instead of silently losing precision", () => {
    expect(multiply(2_550, 2)).toBe(5_100);
    expect(() => multiply(MAX_MONEY, 2)).toThrow(ValidationError);
    expect(sum([1, 2, 3])).toBe(6);
    expect(sum([])).toBe(0);
    expect(() => sum([MAX_MONEY, 1])).toThrow(ValidationError);
  });
});

describe("format", () => {
  it("renders minor units as currency", () => {
    // Intl puts a special space after the currency code
    expect(format(58_957, "SGD").replace(/\s/g, " ")).toBe("SGD 589.57");
    expect(format(-5_000, "USD")).toBe("-$50.00");
  });
});
