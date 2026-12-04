import { ValidationError } from "./errors.js";

export type Money = number;

// Largest amount that can be represented exactly
export const MAX_MONEY: Money = Number.MAX_SAFE_INTEGER;

// Rates are stored with up to 6 decimal places
// 0.07 -> 70 000 ppm (part per million)
const RATE_SCALE = 1_000_000;

export function isMoney(amount: unknown): amount is Money {
  return typeof amount === "number" && Number.isSafeInteger(amount);
}

// Rejects NaN, Infinity, fractions of a cent and values >= MAX_MONEY
export function assertMoney(amount: Money, label = "amount"): void {
  if (!isMoney(amount)) {
    throw new ValidationError(`${label} must be an integer in minor units within ±${MAX_MONEY}, got ${amount}`);
  }
}

// Validates a rate expressed as a fraction (0.07 = 7%) and returns it in ppm
export function rateToPpm(rate: number, label = "taxRate"): number {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new ValidationError(`${label} must be in between 0-1, got ${rate}`);
  }
  const ppm = Math.round(rate * RATE_SCALE);
  if (Math.abs(rate * RATE_SCALE - ppm) > 1e-6) {
    throw new ValidationError(`${label} supports at most 6 decimal places, got ${rate}`);
  }
  return ppm;
}

// I used AI for helping to handle tax-thing
// works out amount * rate with BigInt so big amounts don't lose cents,
// then rounds half away from zero (3.5 -> 4, -3.5 -> -4)
export function applyRate(amount: Money, rate: number): Money {
  assertMoney(amount);
  const ppm = BigInt(rateToPpm(rate));
  const scale = BigInt(RATE_SCALE);
  const raw = BigInt(amount) * ppm;
  let quotient = raw / scale; // BigInt division truncates toward zero
  const remainder = raw % scale;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  if (absRemainder * 2n >= scale) quotient += raw < 0n ? -1n : 1n; // half away from zero
  const result = Number(quotient);
  assertMoney(result, "rate result");
  return result;
}

// check unit pricexquantity
export function multiply(amount: Money, factor: number, label = "amount"): Money {
  assertMoney(amount, label);
  if (!Number.isSafeInteger(factor)) throw new ValidationError(`${label} factor must be an integer, got ${factor}`);
  const result = amount * factor;
  if (!Number.isSafeInteger(result)) throw new ValidationError(`${label} exceeds the maximum supported amount`);
  return result;
}

export function sum(amounts: readonly Money[], label = "total"): Money {
  let total = 0;
  for (const amount of amounts) {
    assertMoney(amount, label);
    total += amount;
    if (!Number.isSafeInteger(total)) throw new ValidationError(`${label} exceeds the maximum supported amount`);
  }
  return total;
}

export function toMinor(major: number, label = "amount"): Money {
  if (!Number.isFinite(major)) throw new ValidationError(`${label} must be a finite number, got ${major}`);
  const scaled = major * 100;
  const minor = Math.round(scaled);

  if (Math.abs(scaled - minor) > 1e-6 * Math.max(1, Math.abs(scaled))) {
    throw new ValidationError(`${label} has more than 2 decimal places: ${major}`);
  }
  assertMoney(minor, label);
  return minor === 0 ? 0 : minor; // normalise -0
}

export function toMajor(minor: Money): number {
  return minor / 100;
}

export function format(amount: Money, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(toMajor(amount));
}
