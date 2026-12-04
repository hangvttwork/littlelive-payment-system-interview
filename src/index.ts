export { createApp, type App } from "./app.js";

export { calculateInvoiceTotal, createInvoice } from "./invoices/invoice.calculator.js";
export { deriveInvoiceStatus } from "./invoices/invoice.state.js";
export { applyPaymentToInvoice } from "./payments/apply-payment.js";
export { processPayment, confirmPayment, failPayment } from "./payments/payment.js";
export { generateReceipt, allocatePayment } from "./receipts/receipt.generator.js";
export { generateReceipt as generationReceipt } from "./receipts/receipt.generator.js";

export * from "./shared/errors.js";
export { toMinor, toMajor, format, MAX_MONEY, type Money } from "./shared/money.js";
export { createContext, type DomainContext } from "./shared/context.js";

// Types
export { GST_RATE, type Invoice, type InvoiceItem, type InvoiceItemInput, type InvoiceStatus, type InvoiceTotals, type CreateInvoiceInput } from "./invoices/invoice.types.js";
export type { Payment, PaymentMethod, PaymentStatus, PaymentResult, ProcessPaymentOptions } from "./payments/payment.types.js";
export type { Receipt, ReceiptItem } from "./receipts/receipt.types.js";
