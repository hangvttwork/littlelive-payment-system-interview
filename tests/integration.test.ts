// tests the whole flow with the real services (no fakes)
import { describe, expect, it } from "vitest";
import { calculateInvoiceTotal } from "../src/invoices/invoice.calculator.js";
import { NotFoundError } from "../src/shared/errors.js";
import { MAX_MONEY } from "../src/shared/money.js";
import { createTestApp, m } from "./helpers.js";

describe("spec example: invoice calculation", () => {
  it("Monthly Fee + 2 x Activity Fee at 7% GST -> 551.00 + 38.57 = 589.57", () => {
    const totals = calculateInvoiceTotal(
      [
        { description: "Monthly Fee", quantity: 1, unitPrice: m(500.0) },
        { description: "Activity Fee", quantity: 2, unitPrice: m(25.5) },
      ],
      0.07,
    );
    expect(totals).toMatchObject({ subtotal: m(551.0), totalTax: m(38.57), totalAmount: m(589.57) });
  });
});

describe("spec example: 1000.00 invoice, 300 cash then 750 bank transfer", () => {
  it("goes 1000 -> 700 -> -50 (overpayment) with receipts that reconcile", () => {
    const { invoices, payments, receipts } = createTestApp();
    // no tax, so the total is 1000.00 like in the spec
    const invoice = invoices.create({
      taxRate: 0,
      items: [
        { description: "Tuition", quantity: 1, unitPrice: m(600) },
        { description: "Materials", quantity: 1, unitPrice: m(400) },
      ],
    });
    expect(invoice).toMatchObject({ totalAmount: m(1000), outstandingAmount: m(1000), status: "ISSUED" });

    // payment1: cash is completed right away
    const p1 = payments.process(invoice.id, m(300), "cash");
    expect(p1.success).toBe(true);
    expect(invoices.get(invoice.id)).toMatchObject({ outstandingAmount: m(700), status: "PARTIALLY_PAID" });
    expect(p1.receipt).toMatchObject({ totalPaid: m(300), remainingBalance: m(700) });

    // payment2: bank transfer stays PENDING until we confirm it
    const p2 = payments.process(invoice.id, m(750), "bank_transfer", { referenceNumber: "DBS-TRX-889" });
    expect(p2.payment.status).toBe("PENDING");
    expect(p2.receipt).toBeUndefined();
    expect(invoices.get(invoice.id).outstandingAmount).toBe(m(700));

    const confirmed = payments.confirm(p2.payment.id);
    expect(invoices.get(invoice.id)).toMatchObject({ outstandingAmount: m(-50), status: "OVERPAID" });
    expect(confirmed.payment).toMatchObject({ appliedAmount: m(700), overpaidAmount: m(50) });
    expect(confirmed.receipt).toMatchObject({
      paymentReference: "DBS-TRX-889",
      totalPaid: m(750),
      appliedAmount: m(700),
      overpaidAmount: m(50),
      remainingBalance: m(-50),
    });

    // the money given to each item over all receipts should add up to the item total
    const all = receipts.listForInvoice(invoice.id);
    expect(all.map((r) => r.receiptNumber)).toEqual(["RCPT-2026-00001", "RCPT-2026-00002"]);
    const perItem = (id: string) =>
      all.reduce((acc, r) => acc + (r.items.find((i) => i.invoiceItemId === id)?.allocatedAmount ?? 0), 0);
    expect(perItem("item-1")).toBe(m(600));
    expect(perItem("item-2")).toBe(m(400));

    // nothing is owed anymore, so more payments are refused
    const p3 = payments.process(invoice.id, m(1), "card");
    expect(p3.success).toBe(false);
    expect(payments.listForInvoice(invoice.id).map((p) => p.status)).toEqual(["COMPLETED", "COMPLETED", "FAILED"]);
  });
});

describe("edge cases end to end", () => {
  it("zero-amount invoice is born PAID and refuses payments", () => {
    const { invoices, payments } = createTestApp();
    const invoice = invoices.create({ items: [{ description: "Free trial", quantity: 1, unitPrice: 0 }] });
    expect(invoice).toMatchObject({ totalAmount: 0, outstandingAmount: 0, status: "PAID" });
    expect(payments.process(invoice.id, m(10), "cash").success).toBe(false);
  });

  it("negative amounts are rejected at both invoice and payment level", () => {
    const { invoices, payments } = createTestApp();
    expect(() => invoices.create({ items: [{ description: "Refund", quantity: 1, unitPrice: m(-10) }] })).toThrow();
    const invoice = invoices.create({ items: [{ description: "Fee", quantity: 1, unitPrice: m(100) }] });
    const result = payments.process(invoice.id, m(-50), "cash");
    expect(result).toMatchObject({ success: false, payment: { status: "FAILED" } });
    expect(invoices.get(invoice.id).amountPaid).toBe(0);
  });

  it("very large amounts stay exact to the cent", () => {
    const { invoices, payments } = createTestApp();
    // 80 trillion dollars + 7% GST = 85.6 trillion, still under MAX_MONEY (about 90 trillion)
    const invoice = invoices.create({ items: [{ description: "Big", quantity: 1, unitPrice: 8_000_000_000_000_000 }] });
    expect(invoice.totalAmount).toBe(8_560_000_000_000_000);
    expect(invoice.totalAmount).toBeLessThan(MAX_MONEY);
    const result = payments.process(invoice.id, invoice.totalAmount - 1, "card");
    expect(result.receipt?.remainingBalance).toBe(1);
    expect(payments.process(invoice.id, 1, "cash").invoice.status).toBe("PAID");
  });

  it("many payments on one invoice: no drift, unique references, one receipt each", () => {
    const { invoices, payments, receipts } = createTestApp();
    const invoice = invoices.create({ items: [{ description: "Fee", quantity: 1, unitPrice: m(1000) }] }); // 1070.00
    const amounts = [m(333.33), m(333.33), m(333.33), m(70.01)];
    const outcomes = amounts.map((a) => payments.process(invoice.id, a, "cash"));
    expect(outcomes.every((o) => o.success)).toBe(true);
    expect(invoices.get(invoice.id)).toMatchObject({ outstandingAmount: 0, status: "PAID" });
    expect(new Set(outcomes.map((o) => o.payment.referenceNumber)).size).toBe(4);
    expect(receipts.listForInvoice(invoice.id)).toHaveLength(4);
  });

  it("a duplicate bank reference is rejected but tracked", () => {
    const { invoices, payments } = createTestApp();
    const invoice = invoices.create({ items: [{ description: "Fee", quantity: 1, unitPrice: m(100) }] });
    payments.process(invoice.id, m(50), "bank_transfer", { referenceNumber: "REF-1" });
    const dup = payments.process(invoice.id, m(50), "bank_transfer", { referenceNumber: "REF-1" });
    expect(dup.success).toBe(false);
    expect(payments.listForInvoice(invoice.id)).toHaveLength(2);
  });

  it("unknown invoice id throws NotFoundError (there is nothing to record against)", () => {
    const { payments } = createTestApp();
    expect(() => payments.process("inv_missing", m(1), "cash")).toThrow(NotFoundError);
  });
});
