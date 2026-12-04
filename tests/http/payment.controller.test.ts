import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startApi, type Api } from "./api-client.js";

let api: Api;
let invoiceId: string;

beforeEach(async () => {
  api = await startApi();
  // 1000.00 with no tax, like the spec
  const invoice = await api.post("/invoices", {
    taxRate: 0,
    items: [
      { description: "Tuition", quantity: 1, unitPrice: 60000 },
      { description: "Materials", quantity: 1, unitPrice: 40000 },
    ],
  });
  invoiceId = invoice.body.id;
});
afterEach(async () => {
  await api.close();
});

describe("spec flow: 300 cash, then 750 bank transfer", () => {
  it("goes 1000 -> 700 -> -50", async () => {
    const p1 = await api.post("/payments", { invoiceId, amount: 30000, method: "cash" });
    expect(p1.status).toBe(201);
    expect(p1.body.payment.status).toBe("COMPLETED");
    expect(p1.body.invoice.outstandingAmount).toBe(70000);
    expect(p1.body.receipt.remainingBalance).toBe(70000);

    const p2 = await api.post("/payments", {
      invoiceId,
      amount: 75000,
      method: "bank_transfer",
      referenceNumber: "DBS-TRX-889",
    });
    expect(p2.status).toBe(201);
    expect(p2.body.payment.status).toBe("PENDING");
    expect(p2.body.receipt).toBeUndefined();

    const confirmed = await api.post(`/payments/${p2.body.payment.id}/confirm`);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.invoice).toMatchObject({ outstandingAmount: -5000, status: "OVERPAID" });
    expect(confirmed.body.receipt).toMatchObject({ appliedAmount: 70000, overpaidAmount: 5000 });

    const receipt = await api.get(`/payments/${p2.body.payment.id}/receipt`);
    expect(receipt.body.paymentReference).toBe("DBS-TRX-889");
  });
});

describe("POST /payments", () => {
  it("returns 409 with the FAILED payment when a check fails", async () => {
    const res = await api.post("/payments", { invoiceId, amount: -5000, method: "cash" });
    expect(res.status).toBe(409);
    expect(res.body.payment.status).toBe("FAILED");
    expect(res.body.error).toMatch(/positive/);
  });

  it("returns 409 for an unsupported method or a transfer without reference", async () => {
    expect((await api.post("/payments", { invoiceId, amount: 100, method: "bitcoin" })).status).toBe(409);
    expect((await api.post("/payments", { invoiceId, amount: 100, method: "bank_transfer" })).status).toBe(409);
  });

  it("returns 400 without invoiceId and 404 for an unknown invoice", async () => {
    expect((await api.post("/payments", { amount: 100, method: "cash" })).status).toBe(400);
    expect((await api.post("/payments", { invoiceId: "nope", amount: 100, method: "cash" })).status).toBe(404);
  });

  it("refuses the same bank reference twice", async () => {
    const body = { invoiceId, amount: 100, method: "bank_transfer", referenceNumber: "REF-1" };
    expect((await api.post("/payments", body)).status).toBe(201);
    const second = await api.post("/payments", body);
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/Duplicate/);
  });
});

describe("GET /payments/:id", () => {
  it("gets a payment, and 404 for unknown ids", async () => {
    const created = await api.post("/payments", { invoiceId, amount: 100, method: "card" });
    expect((await api.get(`/payments/${created.body.payment.id}`)).body.status).toBe("COMPLETED");
    expect((await api.get("/payments/nope")).status).toBe(404);
  });

  it("returns 404 for the receipt of a PENDING payment", async () => {
    const pending = await api.post("/payments", { invoiceId, amount: 100, method: "bank_transfer", referenceNumber: "R" });
    expect((await api.get(`/payments/${pending.body.payment.id}/receipt`)).status).toBe(404);
  });
});

describe("POST /payments/:id/confirm and /fail", () => {
  it("fails a pending transfer, then refuses to confirm it (409)", async () => {
    const pending = await api.post("/payments", { invoiceId, amount: 100, method: "bank_transfer", referenceNumber: "R" });
    const id = pending.body.payment.id;

    expect((await api.post(`/payments/${id}/fail`, {})).status).toBe(400);
    const failed = await api.post(`/payments/${id}/fail`, { reason: "Insufficient funds" });
    expect(failed.body).toMatchObject({ status: "FAILED", failureReason: "Insufficient funds" });

    expect((await api.post(`/payments/${id}/confirm`)).status).toBe(409);
  });
});
