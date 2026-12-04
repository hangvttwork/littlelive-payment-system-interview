import { describe, expect, it } from "vitest";
import { m } from "../helpers.js";
import { deriveInvoiceStatus } from "../../src/invoices/invoice.state.js";

describe("deriveInvoiceStatus", () => {
  it.each([
    [m(1000), 0, "ISSUED"],
    [m(1000), m(300), "PARTIALLY_PAID"],
    [m(1000), m(1000), "PAID"],
    [m(1000), m(1050), "OVERPAID"],
    [0, 0, "PAID"], // zero-amount invoice, nothing to pay
  ] as const)("total %i, paid %i gives %s", (total, paid, status) => {
    expect(deriveInvoiceStatus(total, paid)).toBe(status);
  });
});
