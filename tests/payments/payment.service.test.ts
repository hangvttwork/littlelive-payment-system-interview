import { beforeEach, describe, expect, it } from "vitest";
import { InvalidStateError, NotFoundError } from "../../src/shared/errors.js";
import { InMemoryRepository } from "../../src/shared/repository.js";
import { createTestContext, FIXED_NOW, m, makeInvoice } from "../helpers.js";
import type { Invoice } from "../../src/invoices/invoice.types.js";
import type { Receipt, ReceiptIssuer } from "../../src/receipts/receipt.types.js";
import { PaymentService } from "../../src/payments/payment.service.js";
import type { Payment, PaymentResult } from "../../src/payments/payment.types.js";

// fake receipt module: gives a small receipt for COMPLETED payments and remembers the calls
class FakeReceiptIssuer implements ReceiptIssuer {
  calls: { payment: Payment; invoice: Invoice }[] = [];
  issueForPayment(result: PaymentResult): Receipt | undefined {
    if (result.payment.status !== "COMPLETED") return undefined;
    const { payment, invoice } = result;
    this.calls.push({ payment, invoice });
    return {
      id: `rcpt_${this.calls.length}`,
      paymentId: payment.id,
      receiptNumber: `RCPT-TEST-${this.calls.length}`,
      receiptDate: FIXED_NOW,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      currency: invoice.currency,
      paymentMethod: payment.paymentMethod,
      paymentReference: payment.referenceNumber,
      totalPaid: payment.amount,
      appliedAmount: payment.appliedAmount,
      overpaidAmount: payment.overpaidAmount,
      remainingBalance: invoice.outstandingAmount,
      items: [],
    };
  }
}

let invoices: InMemoryRepository<Invoice>;
let payments: InMemoryRepository<Payment>;
let receipts: FakeReceiptIssuer;
let service: PaymentService;
let original: Invoice;

beforeEach(() => {
  invoices = new InMemoryRepository<Invoice>("Invoice");
  payments = new InMemoryRepository<Payment>("Payment");
  receipts = new FakeReceiptIssuer();
  service = new PaymentService(payments, invoices, receipts, createTestContext());
  original = makeInvoice({ total: m(1000), id: "inv_1" });
  invoices.save(original);
});

describe("PaymentService.process", () => {
  it("runs the spec example end to end with persistence and receipts", () => {
    const p1 = service.process("inv_1", m(300), "cash");
    expect(p1.receipt?.paymentId).toBe(p1.payment.id);
    expect(invoices.getById("inv_1").outstandingAmount).toBe(m(700));

    const p2 = service.process("inv_1", m(750), "bank_transfer", { referenceNumber: "BANK-1" });
    expect(p2.payment.status).toBe("PENDING");
    expect(p2.receipt).toBeUndefined();
    expect(invoices.getById("inv_1").outstandingAmount).toBe(m(700));
    expect(service.get(p2.payment.id).status).toBe("PENDING");

    const confirmed = service.confirm(p2.payment.id);
    expect(confirmed.receipt?.paymentId).toBe(p2.payment.id);
    expect(confirmed.receipt?.remainingBalance).toBe(m(-50));
    const stored = invoices.getById("inv_1");
    expect(stored.outstandingAmount).toBe(m(-50));
    expect(stored.status).toBe("OVERPAID");
    expect(service.get(p2.payment.id)).toMatchObject({
      status: "COMPLETED",
      appliedAmount: m(700),
      overpaidAmount: m(50),
    });
    expect(receipts.calls).toHaveLength(2);
  });

  it("passes the updated invoice to the receipt issuer", () => {
    service.process("inv_1", m(400), "card");
    expect(receipts.calls[0]?.invoice.outstandingAmount).toBe(m(600));
    expect(receipts.calls[0]?.payment.status).toBe("COMPLETED");
  });

  it("a sequence of partial payments, with unique sequential generated references", () => {
    const refs = [m(100), m(200), m(300), m(400)].map((amt) => service.process("inv_1", amt, "cash"));
    expect(refs.map((r) => r.payment.referenceNumber)).toEqual([
      "PAY-20260115-00001",
      "PAY-20260115-00002",
      "PAY-20260115-00003",
      "PAY-20260115-00004",
    ]);
    expect(refs.map((r) => r.invoice.status)).toEqual(["PARTIALLY_PAID", "PARTIALLY_PAID", "PARTIALLY_PAID", "PAID"]);
    expect(invoices.getById("inv_1").amountPaid).toBe(m(1000));
    expect(service.listForInvoice("inv_1")).toHaveLength(4);
    expect(receipts.calls).toHaveLength(4);
  });

  it("rejects a duplicate caller reference on the same invoice and persists the FAILED attempt", () => {
    const first = service.process("inv_1", m(100), "bank_transfer", { referenceNumber: "BANK-9" });
    const dup = service.process("inv_1", m(100), "cash", { referenceNumber: " BANK-9 " });
    expect(dup.success).toBe(false);
    expect(dup.payment.status).toBe("FAILED");
    expect(dup.payment.failureReason).toMatch(/Duplicate payment reference BANK-9/);
    expect(service.get(dup.payment.id).status).toBe("FAILED");
    expect(service.get(first.payment.id).status).toBe("PENDING");
    expect(invoices.getById("inv_1").amountPaid).toBe(0);
  });

  it("a reference from a FAILED payment can be reused, and other invoices are independent", () => {
    const p = service.process("inv_1", m(100), "bank_transfer", { referenceNumber: "BANK-5" });
    service.fail(p.payment.id, "bounced");
    expect(service.process("inv_1", m(100), "bank_transfer", { referenceNumber: "BANK-5" }).success).toBe(true);

    invoices.save(makeInvoice({ total: m(50), id: "inv_2" }));
    expect(service.process("inv_2", m(10), "bank_transfer", { referenceNumber: "BANK-5" }).success).toBe(true);
  });

  it("persists FAILED attempts and lists them; receipts only for COMPLETED", () => {
    service.process("inv_1", -5, "cash");
    service.process("inv_1", m(10.5) + 0.5, "card");
    service.process("inv_1", m(50), "bank_transfer"); // no reference
    service.process("inv_1", m(50), "bank_transfer", { referenceNumber: "OK-1" }); // PENDING
    service.process("inv_1", m(50), "cash"); // COMPLETED

    const list = service.listForInvoice("inv_1");
    expect(list.map((p) => p.status)).toEqual(["FAILED", "FAILED", "FAILED", "PENDING", "COMPLETED"]);
    expect(list.filter((p) => p.status === "FAILED").every((p) => p.failureReason)).toBe(true);
    expect(receipts.calls).toHaveLength(1);
    expect(invoices.getById("inv_1").amountPaid).toBe(m(50));
  });

  it("failed attempts on PAID / CANCELLED invoices are persisted but the invoice is unchanged", () => {
    service.process("inv_1", m(1000), "cash");
    const paid = invoices.getById("inv_1");
    const r = service.process("inv_1", m(1), "card");
    expect(r.success).toBe(false);
    expect(invoices.getById("inv_1")).toEqual(paid);

    invoices.save({ ...makeInvoice({ total: m(10), id: "inv_void" }), status: "CANCELLED" });
    expect(service.process("inv_void", m(1), "cash").payment.failureReason).toMatch(/CANCELLED/);
    expect(service.listForInvoice("inv_void")).toHaveLength(1);
    expect(receipts.calls).toHaveLength(1);
  });

  it("does not mutate invoice objects handed out earlier", () => {
    const loaded = invoices.getById("inv_1");
    const snapshot = structuredClone(loaded);
    const r = service.process("inv_1", m(100), "cash");
    expect(loaded).toEqual(snapshot);
    expect(original.amountPaid).toBe(0);
    r.invoice.amountPaid = 999; // caller mutating the result must not leak into storage
    expect(invoices.getById("inv_1").amountPaid).toBe(m(100));
  });

  it("unknown invoice -> NotFoundError, nothing persisted", () => {
    expect(() => service.process("missing", m(10), "cash")).toThrow(NotFoundError);
    expect(payments.findAll()).toHaveLength(0);
  });
});

describe("PaymentService.confirm / fail", () => {
  it("confirm after the invoice was fully paid by cash -> OVERPAID, receipt issued", () => {
    const transfer = service.process("inv_1", m(200), "bank_transfer", { referenceNumber: "T-1" });
    service.process("inv_1", m(1000), "cash");
    expect(invoices.getById("inv_1").status).toBe("PAID");

    const r = service.confirm(transfer.payment.id);
    expect(r.invoice.status).toBe("OVERPAID");
    expect(invoices.getById("inv_1").outstandingAmount).toBe(m(-200));
    expect(r.payment.overpaidAmount).toBe(m(200));
    expect(receipts.calls).toHaveLength(2);
  });

  it("fail: PENDING -> FAILED, persisted, invoice untouched, no receipt", () => {
    const transfer = service.process("inv_1", m(200), "bank_transfer", { referenceNumber: "T-2" });
    const failed = service.fail(transfer.payment.id, "Insufficient funds");
    expect(failed.status).toBe("FAILED");
    expect(service.get(transfer.payment.id).failureReason).toBe("Insufficient funds");
    expect(invoices.getById("inv_1").amountPaid).toBe(0);
    expect(receipts.calls).toHaveLength(0);
  });

  it("confirming twice or confirming a failed payment -> InvalidStateError, no extra receipt", () => {
    const t1 = service.process("inv_1", m(100), "bank_transfer", { referenceNumber: "A" });
    service.confirm(t1.payment.id);
    expect(() => service.confirm(t1.payment.id)).toThrow(InvalidStateError);
    expect(() => service.fail(t1.payment.id, "late bounce")).toThrow(InvalidStateError);

    const t2 = service.process("inv_1", m(100), "bank_transfer", { referenceNumber: "B" });
    service.fail(t2.payment.id, "bounced");
    expect(() => service.confirm(t2.payment.id)).toThrow(InvalidStateError);
    expect(receipts.calls).toHaveLength(1);
    expect(invoices.getById("inv_1").amountPaid).toBe(m(100));
  });

  it("unknown payment id -> NotFoundError", () => {
    expect(() => service.confirm("pay_missing")).toThrow(NotFoundError);
    expect(() => service.fail("pay_missing", "x")).toThrow(NotFoundError);
    expect(() => service.get("pay_missing")).toThrow(NotFoundError);
  });
});
