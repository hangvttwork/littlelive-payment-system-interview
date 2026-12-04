import { describe, expect, it } from "vitest";
import { InvalidStateError, NotFoundError } from "../../src/shared/errors.js";
import { InMemoryRepository } from "../../src/shared/repository.js";
import { createTestContext, m } from "../helpers.js";
import { InvoiceService } from "../../src/invoices/invoice.service.js";
import { applyPaymentToInvoice } from "../../src/payments/apply-payment.js";
import type { CreateInvoiceInput, Invoice } from "../../src/invoices/invoice.types.js";

const input: CreateInvoiceInput = {
  items: [
    { description: "Monthly Fee", quantity: 1, unitPrice: m(500) },
    { description: "Activity Fee", quantity: 2, unitPrice: m(25.5) },
  ],
};

function setup() {
  const repo = new InMemoryRepository<Invoice>("Invoice");
  return { repo, service: new InvoiceService(repo, createTestContext()) };
}

describe("InvoiceService", () => {
  it("persists created invoices and returns them from get/list", () => {
    const { service } = setup();
    const created = service.create(input);
    expect(created).toMatchObject({ id: "invoice_0001", invoiceNumber: "INVOICE-2026-00001", totalAmount: m(589.57), status: "ISSUED" });
    expect(service.get(created.id)).toEqual(created);

    const second = service.create(input);
    expect(second.invoiceNumber).toBe("INVOICE-2026-00002");
    expect(service.list().map((i) => i.id)).toEqual([created.id, second.id]);
  });

  it("returns copies, so changing a returned object does not affect storage", () => {
    const { service } = setup();
    const created = service.create(input);
    created.totalAmount = 1;
    created.items[0]!.description = "tampered";
    const loaded = service.get(created.id);
    expect(loaded.totalAmount).toBe(m(589.57));
    expect(loaded.items[0]?.description).toBe("Monthly Fee");
    expect(service.get(created.id)).not.toBe(loaded);
  });

  it("throws NotFoundError for an unknown id", () => {
    const { service } = setup();
    expect(() => service.get("nope")).toThrow(NotFoundError);
    expect(() => service.cancel("nope")).toThrow(NotFoundError);
  });

  it("voids an unpaid invoice and persists the change", () => {
    const { service } = setup();
    const created = service.create(input);
    expect(service.cancel(created.id).status).toBe("CANCELLED");
    expect(service.get(created.id).status).toBe("CANCELLED");
  });

  it("rejects voiding twice", () => {
    const { service } = setup();
    const created = service.create(input);
    service.cancel(created.id);
    expect(() => service.cancel(created.id)).toThrow(InvalidStateError);
  });

  it("rejects canceling an invoice with payments", () => {
    const { repo, service } = setup();
    const created = service.create(input);
    repo.save(applyPaymentToInvoice(created, m(100)).invoice);
    expect(() => service.cancel(created.id)).toThrow(InvalidStateError);
    expect(service.get(created.id).status).toBe("PARTIALLY_PAID");
  });
});
