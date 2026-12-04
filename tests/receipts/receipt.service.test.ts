import { describe, expect, it } from "vitest";
import { applyPaymentToInvoice } from "../../src/payments/apply-payment.js";
import type { Invoice } from "../../src/invoices/invoice.types.js";
import type { Payment } from "../../src/payments/payment.types.js";
import { InvalidStateError } from "../../src/shared/errors.js";
import type { Money } from "../../src/shared/money.js";
import { InMemoryRepository } from "../../src/shared/repository.js";
import { createTestContext, FIXED_NOW, m, makeInvoice } from "../helpers.js";
import { ReceiptService } from "../../src/receipts/receipt.service.js";
import type { Receipt } from "../../src/receipts/receipt.types.js";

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

const setup = () => {
  const service = new ReceiptService(new InMemoryRepository<Receipt>("Receipt"), createTestContext());
  const invoice = makeInvoice({
    items: [
      { description: "Consulting", amount: m(600) },
      { description: "Hosting", amount: m(400) },
    ],
  });
  return { service, invoice };
};

describe("ReceiptService.issue", () => {
  it("is idempotent and does not consume a receipt number on repeat", () => {
    const { service, invoice } = setup();
    const p1 = pay(invoice, m(300));
    const first = service.issue(p1.payment, invoice);
    const again = service.issue(p1.payment, p1.invoice);
    expect(again).toEqual(first);
    expect(first.receiptNumber).toBe("RCPT-2026-00001");

    const p2 = pay(p1.invoice, m(100));
    expect(service.issue(p2.payment, p2.invoice).receiptNumber).toBe("RCPT-2026-00002");
    expect(service.listForInvoice(invoice.id)).toHaveLength(2);
  });

  it("propagates generator rejections and stores nothing", () => {
    const { service, invoice } = setup();
    const { payment } = pay(invoice, m(100), { status: "PENDING" });
    expect(() => service.issue(payment, invoice)).toThrow(InvalidStateError);
    expect(service.findByPayment(payment.id)).toBeUndefined();
  });
});

describe("ReceiptService lookups", () => {
  it("findByPayment and listForInvoice", () => {
    const { service, invoice } = setup();
    const p1 = pay(invoice, m(300));
    const p2 = pay(p1.invoice, m(200));
    const r1 = service.issue(p1.payment, p1.invoice);
    const r2 = service.issue(p2.payment, p2.invoice);

    const other = makeInvoice({ id: "inv_other", total: m(50) });
    service.issue(pay(other, m(50)).payment, other);

    expect(service.findByPayment(p1.payment.id)).toEqual(r1);
    expect(service.findByPayment("nope")).toBeUndefined();
    expect(service.listForInvoice(invoice.id).map((r) => r.id)).toEqual([r1.id, r2.id]);
    expect(service.listForInvoice("inv_other")).toHaveLength(1);
  });
});

describe("ReceiptService.render", () => {
  it("renders key lines with balance due and no credit line", () => {
    const { service, invoice } = setup();
    const { payment } = pay(invoice, m(300), { referenceNumber: "BANK-7" });
    const text = service.render(service.issue(payment, invoice));
    expect(text).toContain("RCPT-2026-00001");
    expect(text).toContain(FIXED_NOW.toISOString());
    expect(text).toContain(invoice.invoiceNumber);
    expect(text).toContain("cash");
    expect(text).toContain("BANK-7");
    expect(text).toMatch(/Consulting: allocated SGD\s?300\.00, remaining SGD\s?300\.00/);
    expect(text).toMatch(/Hosting: allocated SGD\s?0\.00, remaining SGD\s?400\.00/);
    expect(text).toMatch(/Paid: SGD\s?300\.00/);
    expect(text).toMatch(/Applied: SGD\s?300\.00/);
    expect(text).not.toMatch(/^Credit:/m);
    expect(text).not.toContain("Credit balance");
    expect(text.split("\n").at(-1)).toMatch(/^Balance due: SGD\s?700\.00$/);
  });

  it("renders credit line and credit balance when overpaid", () => {
    const { service, invoice } = setup();
    const p1 = pay(invoice, m(300));
    const p2 = pay(p1.invoice, m(750));
    const text = service.render(service.issue(p2.payment, p2.invoice));
    expect(text).toMatch(/^Credit: SGD\s?50\.00$/m);
    expect(text).not.toContain("Balance due");
    expect(text.split("\n").at(-1)).toMatch(/^Credit balance: SGD\s?50\.00$/);
  });
});
