import { describe, expect, it } from "vitest";
import { InvalidStateError, ValidationError } from "../../src/shared/errors.js";
import { MAX_MONEY } from "../../src/shared/money.js";
import { m, makeInvoice } from "../helpers.js";
import { applyPaymentToInvoice } from "../../src/payments/apply-payment.js";

describe("applyPaymentToInvoice", () => {
  it("splits a payment into applied and overpaid parts (spec example)", () => {
    const invoice = makeInvoice({ total: m(1000) });

    const first = applyPaymentToInvoice(invoice, m(300));
    expect(first).toMatchObject({ appliedAmount: m(300), overpaidAmount: 0, outstandingAfter: m(700) });
    expect(first.invoice.status).toBe("PARTIALLY_PAID");

    const second = applyPaymentToInvoice(first.invoice, m(750));
    expect(second).toMatchObject({
      appliedAmount: m(700),
      overpaidAmount: m(50),
      outstandingBefore: m(700),
      outstandingAfter: m(-50),
    });
    expect(second.invoice).toMatchObject({ amountPaid: m(1050), outstandingAmount: m(-50), status: "OVERPAID" });
  });

  it("money paid on an invoice that already has credit is all credit", () => {
    const invoice = makeInvoice({ total: m(100), amountPaid: m(150) });
    expect(applyPaymentToInvoice(invoice, m(10))).toMatchObject({ appliedAmount: 0, overpaidAmount: m(10) });
  });

  it("does not change the invoice passed in", () => {
    const invoice = makeInvoice({ total: m(100) });
    const copy = structuredClone(invoice);
    applyPaymentToInvoice(invoice, m(40));
    expect(invoice).toEqual(copy);
  });

  it("rejects zero, negative, fractional and too big amounts, and CANCELLED invoices", () => {
    const invoice = makeInvoice({ total: m(100) });
    expect(() => applyPaymentToInvoice(invoice, 0)).toThrow(ValidationError);
    expect(() => applyPaymentToInvoice(invoice, -1)).toThrow(ValidationError);
    expect(() => applyPaymentToInvoice(invoice, 1.5)).toThrow(ValidationError);
    expect(() => applyPaymentToInvoice(makeInvoice({ total: MAX_MONEY, amountPaid: MAX_MONEY }), 1)).toThrow(
      ValidationError,
    );
    expect(() => applyPaymentToInvoice({ ...invoice, status: "CANCELLED" }, 1)).toThrow(InvalidStateError);
  });
});
