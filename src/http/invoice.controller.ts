import { Router } from "express";
import type { App } from "../app.js";
import { ValidationError } from "../shared/errors.js";
import type { CreateInvoiceInput, InvoiceItemInput } from "../invoices/invoice.types.js";


export function invoiceController({ invoices, payments, receipts }: App): Router {
  const router = Router();

  router.post("/", (req, res) => {
    const invoice = invoices.create(toCreateInvoiceInput(req.body));
    res.status(201).json(invoice);
  });

  router.get("/", (_req, res) => {
    res.json(invoices.list());
  });

  router.get("/:id", (req, res) => {
    res.json(invoices.get(req.params.id));
  });

  router.post("/:id/cancel", (req, res) => {
    res.json(invoices.cancel(req.params.id));
  });

  router.get("/:id/payments", (req, res) => {
    const invoice = invoices.get(req.params.id); // 404 if the invoice doesn't exist
    res.json(payments.listForInvoice(invoice.id));
  });

  router.get("/:id/receipts", (req, res) => {
    const invoice = invoices.get(req.params.id);
    res.json(receipts.listForInvoice(invoice.id));
  });

  return router;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toCreateInvoiceInput(body: any): CreateInvoiceInput {
  if (!body || !Array.isArray(body.items)) {
    throw new ValidationError("items must be an array");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items: InvoiceItemInput[] = body.items.map((item: any) => ({
    description: String(item?.description ?? ""),
    quantity: item?.quantity,
    unitPrice: item?.unitPrice,
    ...(item?.id !== undefined ? { id: item.id } : {}),
    ...(item?.taxRate !== undefined ? { taxRate: item.taxRate } : {}),
  }));

  return {
    items,
    ...(body.taxRate !== undefined ? { taxRate: body.taxRate } : {}),
    ...(body.currency !== undefined ? { currency: body.currency } : {}),
  };
}
