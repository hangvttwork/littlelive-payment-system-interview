import type { Money } from "../shared/money.js";
import type { InvoiceStatus } from "./invoice.types.js";

export function deriveInvoiceStatus(totalAmount: Money, amountPaid: Money): InvoiceStatus {
  if (amountPaid > totalAmount) return "OVERPAID";
  if (amountPaid === totalAmount) return "PAID"; // includes zero-amount invoices
  if (amountPaid === 0) return "ISSUED";
  return "PARTIALLY_PAID";
}
