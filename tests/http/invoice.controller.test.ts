import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startApi, type Api } from "./api-client.js";

let api: Api;
beforeEach(async () => {
  api = await startApi();
});
afterEach(async () => {
  await api.close();
});

const specInvoice = {
  items: [
    { description: "Monthly Fee", quantity: 1, unitPrice: 50000 },
    { description: "Activity Fee", quantity: 2, unitPrice: 2550 },
  ],
};

describe("POST /invoices", () => {
  it("creates an invoice with 7% GST (spec example)", async () => {
    const res = await api.post("/invoices", specInvoice);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      id: "invoice_0001",
      invoiceNumber: "INVOICE-2026-00001",
      invoiceDate: "2026-01-15T10:00:00.000Z",
      subtotal: 55100,
      totalTax: 3857,
      totalAmount: 58957,
      outstandingAmount: 58957,
      status: "ISSUED",
    });
  });

  it("uses the taxRate and currency from the body", async () => {
    const res = await api.post("/invoices", { ...specInvoice, taxRate: 0, currency: "USD" });
    expect(res.body).toMatchObject({ totalTax: 0, totalAmount: 55100, currency: "USD" });
  });

  it("returns 400 for bad input", async () => {
    expect((await api.post("/invoices", {})).status).toBe(400);
    expect((await api.post("/invoices", { items: [] })).status).toBe(400);
    const negative = await api.post("/invoices", { items: [{ description: "x", quantity: 1, unitPrice: -100 }] });
    expect(negative.status).toBe(400);
    expect(negative.body.error).toMatch(/non-negative/);
    expect((await api.post("/invoices", "{not json")).status).toBe(400);
  });
});

describe("GET /invoices", () => {
  it("lists invoices and gets one by id", async () => {
    const created = (await api.post("/invoices", specInvoice)).body;
    await api.post("/invoices", specInvoice);

    expect((await api.get("/invoices")).body).toHaveLength(2);
    const one = await api.get(`/invoices/${created.id}`);
    expect(one.status).toBe(200);
    expect(one.body.invoiceNumber).toBe(created.invoiceNumber);
  });

  it("returns 404 for an unknown invoice", async () => {
    const res = await api.get("/invoices/nope");
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found/);
  });
});

describe("POST /invoices/:id/cancel", () => {
  it("cancels an unpaid invoice", async () => {
    const created = (await api.post("/invoices", specInvoice)).body;
    const res = await api.post(`/invoices/${created.id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("CANCELLED");
  });

  it("returns 409 when the invoice has payments", async () => {
    const created = (await api.post("/invoices", specInvoice)).body;
    await api.post("/payments", { invoiceId: created.id, amount: 1000, method: "cash" });
    expect((await api.post(`/invoices/${created.id}/cancel`)).status).toBe(409);
  });
});

describe("GET /invoices/:id/payments and /receipts", () => {
  it("shows every payment attempt and the receipts of completed ones", async () => {
    const created = (await api.post("/invoices", specInvoice)).body;
    await api.post("/payments", { invoiceId: created.id, amount: 1000, method: "cash" });
    await api.post("/payments", { invoiceId: created.id, amount: -5, method: "cash" });

    const payments = await api.get(`/invoices/${created.id}/payments`);
    expect(payments.body.map((p: { status: string }) => p.status)).toEqual(["COMPLETED", "FAILED"]);

    const receipts = await api.get(`/invoices/${created.id}/receipts`);
    expect(receipts.body).toHaveLength(1);
  });

  it("returns 404 for an unknown invoice", async () => {
    expect((await api.get("/invoices/nope/payments")).status).toBe(404);
  });
});

describe("unknown routes", () => {
  it("returns 404", async () => {
    expect((await api.get("/nothing-here")).status).toBe(404);
  });
});
