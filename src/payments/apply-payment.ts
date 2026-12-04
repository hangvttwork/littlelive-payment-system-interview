import { InvalidStateError, ValidationError } from "../shared/errors.js";
import { assertMoney, sum, type Money } from "../shared/money.js";
import { deriveInvoiceStatus } from "../invoices/invoice.state.js";
import type { Invoice } from "../invoices/invoice.types.js";

export interface AppliedPayment {
  invoice: Invoice;
  appliedAmount: Money;
  overpaidAmount: Money;
  outstandingBefore: Money;
  outstandingAfter: Money;
}

// adds a payment to an invoice and returns a new invoice (the old one is not changed)
export function applyPaymentToInvoice(invoice: Invoice, amount: Money): AppliedPayment {
  assertMoney(amount, "payment amount");
  if (amount <= 0) throw new ValidationError("Payment amount must be positive");
  if (invoice.status === "CANCELLED") {
    throw new InvalidStateError(`Invoice ${invoice.invoiceNumber} is CANCELLED`);
  }

  const outstandingBefore = invoice.outstandingAmount;
  const amountPaid = sum([invoice.amountPaid, amount], "amountPaid");
  const outstandingAfter = invoice.totalAmount - amountPaid;
  // if the invoice already has credit (outstanding < 0), nothing is applied
  const appliedAmount = Math.min(amount, Math.max(outstandingBefore, 0));

  return {
    invoice: {
      ...invoice,
      items: invoice.items.map((i) => ({ ...i })),
      amountPaid,
      outstandingAmount: outstandingAfter,
      status: deriveInvoiceStatus(invoice.totalAmount, amountPaid),
    },
    appliedAmount,
    overpaidAmount: amount - appliedAmount,
    outstandingBefore,
    outstandingAfter,
  };
}
