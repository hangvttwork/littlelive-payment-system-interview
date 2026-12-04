import { createContext, type DomainContext } from "./shared/context.js";
import { InMemoryRepository } from "./shared/repository.js";
import { InvoiceService } from "./invoices/invoice.service.js";
import type { Invoice } from "./invoices/invoice.types.js";
import { PaymentService } from "./payments/payment.service.js";
import type { Payment } from "./payments/payment.types.js";
import { ReceiptService } from "./receipts/receipt.service.js";
import type { Receipt } from "./receipts/receipt.types.js";

export function createApp(overrides: Partial<DomainContext> = {}) {
  const ctx = createContext(overrides);

  // Using In-memory store for now.
  // should swap for a DB-backed implementation in the real world
  const invoiceRepo = new InMemoryRepository<Invoice>("Invoice");
  const receiptRepo = new InMemoryRepository<Receipt>("Receipt");
  const paymentRepo = new InMemoryRepository<Payment>("Payment");


  const invoices = new InvoiceService(invoiceRepo, ctx);
  const receipts = new ReceiptService(receiptRepo, ctx);
  const payments = new PaymentService(paymentRepo, invoiceRepo, receipts, ctx);

  return { invoices, payments, receipts, ctx };
}

export type App = ReturnType<typeof createApp>;
