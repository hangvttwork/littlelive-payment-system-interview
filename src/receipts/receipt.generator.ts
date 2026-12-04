import { defaultContext, documentNumber } from "../shared/context.js";
import { InvalidStateError, ValidationError } from "../shared/errors.js";
import { sum, type Money } from "../shared/money.js";
import type { Invoice, InvoiceItem } from "../invoices/invoice.types.js";
import type { Payment } from "../payments/payment.types.js";
import type { GenerateReceiptOptions, Receipt, ReceiptItem } from "./receipt.types.js";

export function allocatePayment(
  items: readonly InvoiceItem[],
  paidBefore: Money,
  appliedAmount: Money,
): ReceiptItem[] {
  let paidBeforeLeft = paidBefore;
  let toAllocate = appliedAmount;
  return items.map((item) => {
    const itemTotal = sum([item.lineTotal, item.taxAmount], "itemTotal");
    const previouslyPaid = Math.min(itemTotal, Math.max(paidBeforeLeft, 0));
    paidBeforeLeft -= previouslyPaid;
    const allocatedAmount = Math.min(itemTotal - previouslyPaid, Math.max(toAllocate, 0));
    toAllocate -= allocatedAmount;
    return {
      invoiceItemId: item.id,
      description: item.description,
      itemTotal,
      previouslyPaid,
      allocatedAmount,
      remainingAmount: itemTotal - previouslyPaid - allocatedAmount,
    };
  });
}



export function generateReceipt(payment: Payment, invoice: Invoice, options: GenerateReceiptOptions = {}): Receipt {
  const ctx = options.ctx ?? defaultContext;

  if (payment.status !== "COMPLETED") {
    throw new InvalidStateError(`Cannot issue a receipt for ${payment.status} payment ${payment.id}`);
  }
  const { outstandingBefore, outstandingAfter } = payment;
  if (outstandingBefore === undefined || outstandingAfter === undefined) {
    throw new InvalidStateError(`Completed payment ${payment.id} is missing its outstanding-balance snapshot`);
  }
  if (payment.invoiceId !== invoice.id) {
    throw new ValidationError(`Payment ${payment.id} belongs to invoice ${payment.invoiceId}, not ${invoice.id}`);
  }

  const total = invoice.totalAmount;
  const paidBefore = Math.min(Math.max(total - outstandingBefore, 0), total);
  const items = allocatePayment(invoice.items, paidBefore, payment.appliedAmount);

  const remainingBalance = outstandingAfter;
  assertReconciles(items, payment.amount, payment.appliedAmount, payment.overpaidAmount, remainingBalance);

const receiptDate = ctx.now();
  return {
    id: ctx.ids("rcpt"),
    paymentId: payment.id,
    receiptNumber: documentNumber("RCPT", receiptDate, ctx.sequences("receipt")),
    receiptDate,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    currency: invoice.currency,
    paymentMethod: payment.paymentMethod,
    paymentReference: payment.referenceNumber,
    totalPaid: payment.amount,
    appliedAmount: payment.appliedAmount,
    overpaidAmount: payment.overpaidAmount,
    remainingBalance,
    items,
  };
}

function assertReconciles(
  items: readonly ReceiptItem[],
  totalPaid: Money,
  appliedAmount: Money,
  overpaidAmount: Money,
  remainingBalance: Money,
): void {
  const allocated = sum(items.map((i) => i.allocatedAmount));
  if (allocated !== appliedAmount) {
    throw new Error(`Receipt invariant violated: sum(allocatedAmount) ${allocated} !== appliedAmount ${appliedAmount}`);
  }
  if (appliedAmount + overpaidAmount !== totalPaid) {
    throw new Error(
      `Receipt invariant violated: appliedAmount ${appliedAmount} + overpaidAmount ${overpaidAmount} !== totalPaid ${totalPaid}`,
    );
  }
  const remaining = sum(items.map((i) => i.remainingAmount));
  const expected = Math.max(remainingBalance, 0);
  if (remaining !== expected) {
    throw new Error(
      `Receipt invariant violated: sum(remainingAmount) ${remaining} !== max(remainingBalance, 0) ${expected}`,
    );
  }
}
