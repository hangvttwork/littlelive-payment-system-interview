import { describe, expect, it } from "vitest";
import { applyPaymentToInvoice } from "../../src/payments/apply-payment.js";
import type { Invoice } from "../../src/invoices/invoice.types.js";
import type { Payment } from "../../src/payments/payment.types.js";
import { InvalidStateError, ValidationError } from "../../src/shared/errors.js";
import { MAX_MONEY, type Money } from "../../src/shared/money.js";
import { createTestContext, FIXED_NOW, m, makeInvoice } from "../helpers.js";
import { allocatePayment, generateReceipt } from "../../src/receipts/receipt.generator.js";

let paymentSeq = 0;

// makes a COMPLETED payment by hand and returns it with the invoice after the payment
function pay(invoice: Invoice, amount: Money, overrides: Partial<Payment> = {}): { payment: Payment; invoice: Invoice } {
  const applied = applyPaymentToInvoice(invoice, amount);
  paymentSeq += 1;
  const payment: Payment = {
    id: `pay_${paymentSeq}`,
    invoiceId: invoice.id,
    paymentMethod: "cash",
    amount,
    paymentDate: FIXED_NOW,
    referenceNumber: `REF-${paymentSeq}`,
    status: "COMPLETED",
    appliedAmount: applied.appliedAmount,
    overpaidAmount: applied.overpaidAmount,
    outstandingBefore: applied.outstandingBefore,
    outstandingAfter: applied.outstandingAfter,
    completedAt: FIXED_NOW,
    ...overrides,
  };
  return { payment, invoice: applied.invoice };
}

const twoItems = () =>
  makeInvoice({
    items: [
      { description: "Consulting", amount: m(600) },
      { description: "Hosting", amount: m(400) },
    ],
  });

const alloc = (r: { items: { allocatedAmount: Money }[] }) => r.items.map((i) => i.allocatedAmount);
const remaining = (r: { items: { remainingAmount: Money }[] }) => r.items.map((i) => i.remainingAmount);

describe("generateReceipt - spec scenario", () => {
  it("partial payment then overpayment", () => {
    const ctx = createTestContext();
    const inv0 = twoItems();

    const p1 = pay(inv0, m(300));
    const r1 = generateReceipt(p1.payment, inv0, { ctx });
    expect(r1.totalPaid).toBe(m(300));
    expect(r1.appliedAmount).toBe(m(300));
    expect(r1.overpaidAmount).toBe(0);
    expect(r1.remainingBalance).toBe(m(700));
    expect(r1.items[0]).toMatchObject({ itemTotal: m(600), previouslyPaid: 0, allocatedAmount: m(300), remainingAmount: m(300) });
    expect(r1.items[1]).toMatchObject({ itemTotal: m(400), previouslyPaid: 0, allocatedAmount: 0, remainingAmount: m(400) });

    const p2 = pay(p1.invoice, m(750));
    const r2 = generateReceipt(p2.payment, p2.invoice, { ctx });
    expect(r2.totalPaid).toBe(m(750));
    expect(r2.appliedAmount).toBe(m(700));
    expect(r2.overpaidAmount).toBe(m(50));
    expect(r2.remainingBalance).toBe(m(-50));
    expect(r2.items[0]).toMatchObject({ previouslyPaid: m(300), allocatedAmount: m(300), remainingAmount: 0 });
    expect(r2.items[1]).toMatchObject({ previouslyPaid: 0, allocatedAmount: m(400), remainingAmount: 0 });
  });

  it("copies identity fields and numbers receipts sequentially", () => {
    const ctx = createTestContext();
    const inv0 = twoItems();
    const p1 = pay(inv0, m(100), { referenceNumber: "BANK-REF-42", paymentMethod: "bank_transfer" });
    const p2 = pay(p1.invoice, m(100));
    const r1 = generateReceipt(p1.payment, inv0, { ctx });
    const r2 = generateReceipt(p2.payment, p2.invoice, { ctx });

    expect(r1).toMatchObject({
      id: "rcpt_0001",
      paymentId: p1.payment.id,
      receiptNumber: "RCPT-2026-00001",
      receiptDate: FIXED_NOW,
      invoiceId: inv0.id,
      invoiceNumber: inv0.invoiceNumber,
      currency: "SGD",
      paymentMethod: "bank_transfer",
      paymentReference: "BANK-REF-42",
    });
    expect(r1.paymentReference).toBe(p1.payment.referenceNumber);
    expect(r2.receiptNumber).toBe("RCPT-2026-00002");
    expect(r2.paymentReference).toBe(p2.payment.referenceNumber);
  });
});

describe("generateReceipt - allocation", () => {
  it("full payment settles every item", () => {
    const inv = twoItems();
    const r = generateReceipt(pay(inv, m(1000)).payment, inv, { ctx: createTestContext() });
    expect(alloc(r)).toEqual([m(600), m(400)]);
    expect(remaining(r)).toEqual([0, 0]);
    expect(r.remainingBalance).toBe(0);
  });

  it("partial payment within the first item", () => {
    const inv = twoItems();
    const r = generateReceipt(pay(inv, m(0.01)).payment, inv, { ctx: createTestContext() });
    expect(alloc(r)).toEqual([1, 0]);
    expect(remaining(r)).toEqual([m(600) - 1, m(400)]);
  });

  it("partial payment spanning items", () => {
    const inv = makeInvoice({
      items: [
        { description: "A", amount: m(100) },
        { description: "B", amount: m(200) },
        { description: "C", amount: m(300) },
      ],
    });
    const p1 = pay(inv, m(50));
    const p2 = pay(p1.invoice, m(200)); // finishes A (50), then 150 of B
    const r2 = generateReceipt(p2.payment, p2.invoice, { ctx: createTestContext() });
    expect(r2.items.map((i) => i.previouslyPaid)).toEqual([m(50), 0, 0]);
    expect(alloc(r2)).toEqual([m(50), m(150), 0]);
    expect(remaining(r2)).toEqual([0, m(50), m(300)]);
    expect(r2.remainingBalance).toBe(m(350));
  });

  it("uses lineTotal + taxAmount as the item total", () => {
    const base = twoItems();
    const inv: Invoice = {
      ...base,
      items: base.items.map((i) => ({ ...i, taxRate: 0.07, taxAmount: Math.round(i.lineTotal * 0.07) })),
      totalTax: m(70),
      totalAmount: m(1070),
      outstandingAmount: m(1070),
    };
    const r = generateReceipt(pay(inv, m(700)).payment, inv, { ctx: createTestContext() });
    expect(r.items.map((i) => i.itemTotal)).toEqual([m(642), m(428)]);
    expect(alloc(r)).toEqual([m(642), m(58)]);
  });

  it("reconciles exactly across many odd-sized payments", () => {
    const inv0 = makeInvoice({
      items: [
        { description: "A", amount: 33_333 },
        { description: "B", amount: 1 },
        { description: "C", amount: 0 },
        { description: "D", amount: 66_667 },
        { description: "E", amount: 12_345 },
      ],
    });
    const ctx = createTestContext();
    const totals = new Array<number>(inv0.items.length).fill(0);
    let invoice = inv0;
    let i = 0;
    while (invoice.outstandingAmount > 0) {
      const amount = Math.min(997 + ((i * 7919) % 4_321), invoice.outstandingAmount);
      const step = pay(invoice, amount);
      const r = generateReceipt(step.payment, step.invoice, { ctx });
      r.items.forEach((it, idx) => {
        expect(it.allocatedAmount).toBeGreaterThanOrEqual(0);
        expect(it.previouslyPaid).toBe(totals[idx]);
        totals[idx] = (totals[idx] ?? 0) + it.allocatedAmount;
      });
      invoice = step.invoice;
      i += 1;
    }
    expect(i).toBeGreaterThan(20);
    expect(totals).toEqual(inv0.items.map((it) => it.lineTotal + it.taxAmount));
  });

  it("payment on an invoice already in credit is all credit", () => {
    const inv0 = twoItems();
    const p1 = pay(inv0, m(1050));
    const p2 = pay(p1.invoice, m(10));
    const r = generateReceipt(p2.payment, p2.invoice, { ctx: createTestContext() });
    expect(r.appliedAmount).toBe(0);
    expect(r.overpaidAmount).toBe(m(10));
    expect(r.remainingBalance).toBe(m(-60));
    expect(alloc(r)).toEqual([0, 0]);
    expect(r.items.map((it) => it.previouslyPaid)).toEqual([m(600), m(400)]);
    expect(remaining(r)).toEqual([0, 0]);
  });

  it("zero-amount items appear with all zeros", () => {
    const inv = makeInvoice({
      items: [
        { description: "Free setup", amount: 0 },
        { description: "Service", amount: m(100) },
      ],
    });
    const r = generateReceipt(pay(inv, m(40)).payment, inv, { ctx: createTestContext() });
    expect(r.items[0]).toMatchObject({ itemTotal: 0, previouslyPaid: 0, allocatedAmount: 0, remainingAmount: 0 });
    expect(r.items[1]).toMatchObject({ allocatedAmount: m(40), remainingAmount: m(60) });
  });

  it("zero-total invoice: a payment becomes pure credit", () => {
    const inv = makeInvoice({ items: [{ description: "Free", amount: 0 }] });
    const r = generateReceipt(pay(inv, m(5)).payment, inv, { ctx: createTestContext() });
    expect(r.appliedAmount).toBe(0);
    expect(r.overpaidAmount).toBe(m(5));
    expect(r.remainingBalance).toBe(m(-5));
    expect(r.items).toEqual([
      expect.objectContaining({ itemTotal: 0, previouslyPaid: 0, allocatedAmount: 0, remainingAmount: 0 }),
    ]);
  });

  it("allocates very large amounts exactly", () => {
    const half = Math.floor(MAX_MONEY / 2); // 4503599627370495
    const inv0 = makeInvoice({
      items: [
        { description: "Big A", amount: half },
        { description: "Big B", amount: half },
      ],
    });
    const p1 = pay(inv0, half + 1);
    const r1 = generateReceipt(p1.payment, inv0, { ctx: createTestContext() });
    expect(alloc(r1)).toEqual([half, 1]);
    expect(remaining(r1)).toEqual([0, half - 1]);

    const p2 = pay(p1.invoice, half - 1);
    const r2 = generateReceipt(p2.payment, p2.invoice, { ctx: createTestContext() });
    expect(r2.items.map((i) => i.previouslyPaid)).toEqual([half, 1]);
    expect(alloc(r2)).toEqual([0, half - 1]);
    expect(r2.remainingBalance).toBe(0);
  });
});

describe("generateReceipt - reproducibility", () => {
  it("regenerating receipt #1 from the invoice after payment #2 yields the same allocation", () => {
    const inv0 = twoItems();
    const p1 = pay(inv0, m(300));
    const p2 = pay(p1.invoice, m(500));
    const original = generateReceipt(p1.payment, inv0, { ctx: createTestContext() });
    const later = generateReceipt(p1.payment, p2.invoice, { ctx: createTestContext() });
    expect(later.items).toEqual(original.items);
    expect(later.remainingBalance).toBe(original.remainingBalance);
    expect(later.appliedAmount).toBe(original.appliedAmount);
  });
});

describe("generateReceipt - rejections", () => {
  const inv = twoItems();

  it.each(["PENDING", "FAILED"] as const)("rejects a %s payment", (status) => {
    const { payment } = pay(inv, m(100), { status });
    expect(() => generateReceipt(payment, inv, { ctx: createTestContext() })).toThrow(InvalidStateError);
  });

  it("rejects a COMPLETED payment without snapshots", () => {
    const { payment } = pay(inv, m(100));
    const { outstandingBefore: _b, ...noBefore } = payment;
    const { outstandingAfter: _a, ...noAfter } = payment;
    void [_b, _a];
    expect(() => generateReceipt(noBefore, inv, { ctx: createTestContext() })).toThrow(InvalidStateError);
    expect(() => generateReceipt(noAfter, inv, { ctx: createTestContext() })).toThrow(InvalidStateError);
  });

  it("rejects a payment for a different invoice", () => {
    const { payment } = pay(inv, m(100));
    const other = makeInvoice({ id: "inv_other", total: m(1000) });
    expect(() => generateReceipt(payment, other, { ctx: createTestContext() })).toThrow(ValidationError);
  });

  it("does not consume a receipt number when rejected", () => {
    const ctx = createTestContext();
    const { payment } = pay(inv, m(100));
    expect(() => generateReceipt({ ...payment, status: "PENDING" }, inv, { ctx })).toThrow();
    expect(generateReceipt(payment, inv, { ctx }).receiptNumber).toBe("RCPT-2026-00001");
  });

  it("throws a reconciliation error on inconsistent snapshots", () => {
    const { payment } = pay(inv, m(100));
    expect(() => generateReceipt({ ...payment, overpaidAmount: 1 }, inv, { ctx: createTestContext() })).toThrow(
      /invariant/,
    );
  });
});

describe("allocatePayment", () => {
  it("is a pure waterfall over item totals", () => {
    const { items } = twoItems();
    expect(allocatePayment(items, m(550), m(100)).map((i) => [i.previouslyPaid, i.allocatedAmount])).toEqual([
      [m(550), m(50)],
      [0, m(50)],
    ]);
  });
});
