import { describe, expect, it } from "vitest";
import { InvalidStateError, ValidationError } from "../../src/shared/errors.js";
import { MAX_MONEY } from "../../src/shared/money.js";
import { createTestContext, FIXED_NOW, m, makeInvoice } from "../helpers.js";
import type { Invoice } from "../../src/invoices/invoice.types.js";
import { confirmPayment, failPayment, generatePaymentReference, processPayment } from "../../src/payments/payment.js";
import type { PaymentMethod, PaymentResult } from "../../src/payments/payment.types.js";
import { PAYMENT_METHODS } from "../../src/payments/payment.types.js";
import { PAYMENT_PROCESSORS } from "../../src/payments/processors/registry.js";

const ctx = () => createTestContext();

function expectFailed(result: PaymentResult, original: Invoice, snapshot: Invoice, message: RegExp) {
  expect(result.success).toBe(false);
  expect(result.payment.status).toBe("FAILED");
  expect(result.payment.failureReason).toMatch(message);
  if (!result.success) expect(result.error).toBe(result.payment.failureReason);
  expect(result.payment.appliedAmount).toBe(0);
  expect(result.payment.overpaidAmount).toBe(0);
  expect(result.payment.completedAt).toBeUndefined();
  expect(result.invoice).toBe(original);
  expect(original).toEqual(snapshot);
}

describe("spec example: 1000.00 invoice, 300 cash then 750", () => {
  it("bank transfer stays PENDING, then confirm makes it OVERPAID by 50.00", () => {
    const c = ctx();
    const invoice = makeInvoice({ total: m(1000) });
    expect(invoice.outstandingAmount).toBe(m(1000));

    const p1 = processPayment(invoice, m(300), "cash", { ctx: c });
    expect(p1.success).toBe(true);
    expect(p1.payment.status).toBe("COMPLETED");
    expect(p1.invoice.outstandingAmount).toBe(m(700));
    expect(p1.invoice.status).toBe("PARTIALLY_PAID");

    const p2 = processPayment(p1.invoice, m(750), "bank_transfer", { ctx: c, referenceNumber: "BANK-REF-1" });
    expect(p2.success).toBe(true);
    expect(p2.payment.status).toBe("PENDING");
    expect(p2.invoice.outstandingAmount).toBe(m(700));
    expect(p2.invoice.status).toBe("PARTIALLY_PAID");

    const confirmed = confirmPayment(p2.payment, p2.invoice, c);
    expect(confirmed.payment.status).toBe("COMPLETED");
    expect(confirmed.invoice.outstandingAmount).toBe(m(-50));
    expect(confirmed.invoice.status).toBe("OVERPAID");
    expect(confirmed.payment.appliedAmount).toBe(m(700));
    expect(confirmed.payment.overpaidAmount).toBe(m(50));
    expect(confirmed.payment.outstandingBefore).toBe(m(700));
    expect(confirmed.payment.outstandingAfter).toBe(m(-50));
    expect(confirmed.payment.completedAt).toEqual(FIXED_NOW);
  });

  it("the same 750 by card is OVERPAID immediately", () => {
    const c = ctx();
    const p1 = processPayment(makeInvoice({ total: m(1000) }), m(300), "cash", { ctx: c });
    const p2 = processPayment(p1.invoice, m(750), "card", { ctx: c });
    expect(p2.payment.status).toBe("COMPLETED");
    expect(p2.invoice.outstandingAmount).toBe(m(-50));
    expect(p2.invoice.status).toBe("OVERPAID");
    expect(p2.payment.appliedAmount).toBe(m(700));
    expect(p2.payment.overpaidAmount).toBe(m(50));
  });
});

describe("processPayment: happy paths", () => {
  it.each<[PaymentMethod, "COMPLETED" | "PENDING"]>([
    ["cash", "COMPLETED"],
    ["card", "COMPLETED"],
    ["bank_transfer", "PENDING"],
  ])("%s settles as %s", (method, status) => {
    const r = processPayment(makeInvoice({ total: m(100) }), m(40), method, { ctx: ctx(), referenceNumber: "R1" });
    expect(r.success).toBe(true);
    expect(r.payment.status).toBe(status);
    expect(r.payment.paymentMethod).toBe(method);
  });

  it("exact payment -> PAID, outstanding 0, no overpayment", () => {
    const r = processPayment(makeInvoice({ total: m(250.5) }), m(250.5), "cash", { ctx: ctx() });
    expect(r.invoice.status).toBe("PAID");
    expect(r.invoice.outstandingAmount).toBe(0);
    expect(r.invoice.amountPaid).toBe(m(250.5));
    expect(r.payment.appliedAmount).toBe(m(250.5));
    expect(r.payment.overpaidAmount).toBe(0);
  });

  it("partial payment -> PARTIALLY_PAID", () => {
    const r = processPayment(makeInvoice({ total: m(100) }), m(0.01), "card", { ctx: ctx() });
    expect(r.invoice.status).toBe("PARTIALLY_PAID");
    expect(r.invoice.outstandingAmount).toBe(m(99.99));
  });

  it("overpayment on a fresh invoice records the excess as credit", () => {
    const r = processPayment(makeInvoice({ total: m(100) }), m(120), "cash", { ctx: ctx() });
    expect(r.invoice.status).toBe("OVERPAID");
    expect(r.invoice.outstandingAmount).toBe(m(-20));
    expect(r.payment.appliedAmount).toBe(m(100));
    expect(r.payment.overpaidAmount).toBe(m(20));
  });

  it("builds the payment record (id, date, generated reference, invoice link)", () => {
    const r = processPayment(makeInvoice({ total: m(100), id: "inv_42" }), m(10), "cash", { ctx: ctx() });
    expect(r.payment).toMatchObject({
      id: "pay_0001",
      invoiceId: "inv_42",
      amount: m(10),
      paymentDate: FIXED_NOW,
      referenceNumber: "PAY-20260115-00001",
      outstandingBefore: m(100),
      outstandingAfter: m(90),
      completedAt: FIXED_NOW,
    });
  });

  it("uses a supplied paymentDate (UTC) for the generated reference and trims caller references", () => {
    const c = ctx();
    const inv = makeInvoice({ total: m(100) });
    const date = new Date("2025-12-31T23:30:00-02:00"); // 2026-01-01 in UTC
    const r1 = processPayment(inv, m(1), "cash", { ctx: c, paymentDate: date });
    expect(r1.payment.paymentDate).toBe(date);
    expect(r1.payment.referenceNumber).toBe("PAY-20260101-00001");

    const r2 = processPayment(inv, m(1), "cash", { ctx: c, referenceNumber: "  RCPT-77 " });
    expect(r2.payment.referenceNumber).toBe("RCPT-77");

    const r3 = processPayment(inv, m(1), "cash", { ctx: c, referenceNumber: "   " });
    expect(r3.payment.referenceNumber).toBe("PAY-20260115-00002");
  });

  it("does not mutate the input invoice", () => {
    const invoice = makeInvoice({ total: m(100) });
    const snapshot = structuredClone(invoice);
    const r = processPayment(invoice, m(30), "cash", { ctx: ctx() });
    expect(invoice).toEqual(snapshot);
    expect(r.invoice).not.toBe(invoice);
    expect(r.invoice.items).not.toBe(invoice.items);
  });

  it("PENDING leaves the invoice untouched", () => {
    const invoice = makeInvoice({ total: m(100) });
    const r = processPayment(invoice, m(30), "bank_transfer", { ctx: ctx(), referenceNumber: "B1" });
    expect(r.invoice).toEqual(invoice);
    expect(r.payment.appliedAmount).toBe(0);
    expect(r.payment.outstandingBefore).toBeUndefined();
  });

  it("many small payments sum to the total exactly (no drift)", () => {
    const c = ctx();
    let invoice = makeInvoice({ total: m(1000) });
    for (let i = 0; i < 3; i++) invoice = processPayment(invoice, m(333.33), "cash", { ctx: c }).invoice;
    expect(invoice.outstandingAmount).toBe(m(0.01));
    expect(invoice.status).toBe("PARTIALLY_PAID");
    invoice = processPayment(invoice, m(0.01), "card", { ctx: c }).invoice;
    expect(invoice.amountPaid).toBe(m(1000));
    expect(invoice.outstandingAmount).toBe(0);
    expect(invoice.status).toBe("PAID");
  });

  it("an invoice of MAX_MONEY can be paid exactly in one payment", () => {
    const r = processPayment(makeInvoice({ total: MAX_MONEY }), MAX_MONEY, "bank_transfer", {
      ctx: ctx(),
      referenceNumber: "BIG",
    });
    const confirmed = confirmPayment(r.payment, r.invoice);
    expect(confirmed.invoice.status).toBe("PAID");
    expect(confirmed.invoice.amountPaid).toBe(MAX_MONEY);
    expect(confirmed.invoice.outstandingAmount).toBe(0);
  });
});

describe("processPayment: rejected attempts are FAILED, never thrown", () => {
  const invalidAmounts: [string, number, RegExp][] = [
    ["negative", -100, /must be positive/],
    ["zero", 0, /must be positive/],
    ["NaN", NaN, /whole number of minor units/],
    ["Infinity", Infinity, /whole number of minor units/],
    ["-Infinity", -Infinity, /whole number of minor units/],
    ["fractional cents (10.5)", 10.5, /whole number of minor units/],
    ["beyond MAX_MONEY", MAX_MONEY + 2, /whole number of minor units/],
  ];
  it.each(invalidAmounts)("%s amount", (_label, amount, message) => {
    const invoice = makeInvoice({ total: m(100) });
    const snapshot = structuredClone(invoice);
    const r = processPayment(invoice, amount, "cash", { ctx: ctx() });
    expectFailed(r, invoice, snapshot, message);
    expect(r.payment.amount).toBe(amount); // attempted amount is kept for audit
  });

  it("zero-amount invoice: nothing is owed, so payment fails", () => {
    const invoice = makeInvoice({ total: 0 });
    expect(invoice.status).toBe("PAID");
    const snapshot = structuredClone(invoice);
    expectFailed(processPayment(invoice, m(1), "cash", { ctx: ctx() }), invoice, snapshot, /nothing is owed/);
  });

  it.each([
    ["PAID", makeInvoice({ total: m(100), amountPaid: m(100) }), /nothing is owed \(status PAID\)/],
    ["OVERPAID", makeInvoice({ total: m(100), amountPaid: m(150) }), /nothing is owed \(status OVERPAID\)/],
    ["CANCELLED", { ...makeInvoice({ total: m(100) }), status: "CANCELLED" as const }, /CANCELLED/],
  ])("%s invoice", (_label, invoice, message) => {
    const snapshot = structuredClone(invoice);
    expectFailed(processPayment(invoice, m(10), "card", { ctx: ctx() }), invoice, snapshot, message);
  });

  it("unsupported method (untyped caller)", () => {
    const invoice = makeInvoice({ total: m(100) });
    const snapshot = structuredClone(invoice);
    const r = processPayment(invoice, m(10), "crypto" as PaymentMethod, { ctx: ctx() });
    expectFailed(r, invoice, snapshot, /Unsupported payment method: crypto/);
    // prototype keys are not methods either
    expect(processPayment(invoice, m(10), "toString" as PaymentMethod, { ctx: ctx() }).success).toBe(false);
  });

  it.each([undefined, "", "   "])("bank_transfer without a reference (%j)", (referenceNumber) => {
    const invoice = makeInvoice({ total: m(100) });
    const snapshot = structuredClone(invoice);
    const r = processPayment(invoice, m(10), "bank_transfer", {
      ctx: ctx(),
      ...(referenceNumber !== undefined ? { referenceNumber } : {}),
    });
    expectFailed(r, invoice, snapshot, /requires a referenceNumber/);
  });

  it("validation order: method before amount before invoice state", () => {
    const cancelled = { ...makeInvoice({ total: m(100) }), status: "CANCELLED" as const };
    expect(processPayment(cancelled, NaN, "x" as PaymentMethod, { ctx: ctx() }).payment.failureReason).toMatch(
      /Unsupported/,
    );
    expect(processPayment(cancelled, -1, "cash", { ctx: ctx() }).payment.failureReason).toMatch(/positive/);
    expect(processPayment(cancelled, 1, "bank_transfer", { ctx: ctx() }).payment.failureReason).toMatch(/CANCELLED/);
  });

  it("a payment that would overflow amountPaid is FAILED, not thrown", () => {
    const invoice = makeInvoice({ total: MAX_MONEY, amountPaid: 1 });
    const snapshot = structuredClone(invoice);
    const r = processPayment(invoice, MAX_MONEY, "cash", { ctx: ctx() });
    expectFailed(r, invoice, snapshot, /exceeds the maximum/);
  });
});

describe("confirmPayment / failPayment status transitions", () => {
  function pending(invoice = makeInvoice({ total: m(100) }), amount = m(60)) {
    const r = processPayment(invoice, amount, "bank_transfer", { ctx: ctx(), referenceNumber: "T1" });
    expect(r.payment.status).toBe("PENDING");
    return r;
  }

  it("PENDING -> COMPLETED", () => {
    const { payment, invoice } = pending();
    const snapshot = structuredClone(payment);
    const r = confirmPayment(payment, invoice, ctx());
    expect(r.success).toBe(true);
    expect(r.payment.status).toBe("COMPLETED");
    expect(r.invoice.outstandingAmount).toBe(m(40));
    expect(payment).toEqual(snapshot);
  });

  it("PENDING -> FAILED", () => {
    const { payment } = pending();
    const failed = failPayment(payment, "Transfer bounced");
    expect(failed.status).toBe("FAILED");
    expect(failed.failureReason).toBe("Transfer bounced");
    expect(failed).not.toBe(payment);
    expect(payment.status).toBe("PENDING");
  });

  it("failPayment requires a reason", () => {
    expect(() => failPayment(pending().payment, "  ")).toThrow(ValidationError);
  });

  it("confirming twice -> InvalidStateError", () => {
    const { payment, invoice } = pending();
    const once = confirmPayment(payment, invoice);
    expect(() => confirmPayment(once.payment, once.invoice)).toThrow(InvalidStateError);
  });

  it("confirming or failing a FAILED payment -> InvalidStateError", () => {
    const { payment, invoice } = pending();
    const failed = failPayment(payment, "bounced");
    expect(() => confirmPayment(failed, invoice)).toThrow(InvalidStateError);
    expect(() => failPayment(failed, "again")).toThrow(InvalidStateError);
  });

  it("failing a COMPLETED payment -> InvalidStateError", () => {
    const r = processPayment(makeInvoice({ total: m(100) }), m(10), "cash", { ctx: ctx() });
    expect(() => failPayment(r.payment, "nope")).toThrow(InvalidStateError);
  });

  it("confirming against a different invoice -> ValidationError", () => {
    const { payment } = pending();
    expect(() => confirmPayment(payment, makeInvoice({ total: m(100), id: "other" }))).toThrow(ValidationError);
  });

  it("confirming against a CANCELLED invoice -> InvalidStateError", () => {
    const { payment, invoice } = pending();
    expect(() => confirmPayment(payment, { ...invoice, status: "CANCELLED" })).toThrow(InvalidStateError);
  });

  it("transfer clearing after the invoice was fully paid by cash -> OVERPAID credit", () => {
    const c = ctx();
    const invoice = makeInvoice({ total: m(100) });
    const transfer = processPayment(invoice, m(60), "bank_transfer", { ctx: c, referenceNumber: "T1" });
    const cash = processPayment(transfer.invoice, m(100), "cash", { ctx: c });
    expect(cash.invoice.status).toBe("PAID");

    const r = confirmPayment(transfer.payment, cash.invoice, c);
    expect(r.invoice.status).toBe("OVERPAID");
    expect(r.invoice.outstandingAmount).toBe(m(-60));
    expect(r.payment.appliedAmount).toBe(0);
    expect(r.payment.overpaidAmount).toBe(m(60));
    expect(r.payment.outstandingBefore).toBe(0);
  });
});

describe("processor registry", () => {
  it("has exactly one processor per PaymentMethod, keyed by its own method", () => {
    expect(Object.keys(PAYMENT_PROCESSORS).sort()).toEqual([...PAYMENT_METHODS].sort());
    for (const [method, processor] of Object.entries(PAYMENT_PROCESSORS)) expect(processor.method).toBe(method);
  });

  it("generatePaymentReference pads the sequence", () => {
    expect(generatePaymentReference(new Date("2026-03-04T00:00:00Z"), 12)).toBe("PAY-20260304-00012");
  });
});
