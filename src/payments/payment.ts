import { defaultContext, type DomainContext } from "../shared/context.js";
import { DomainError, InvalidStateError, ValidationError } from "../shared/errors.js";
import { isMoney, type Money } from "../shared/money.js";
import type { Invoice } from "../invoices/invoice.types.js";
import { applyPaymentToInvoice } from "./apply-payment.js";
import { getProcessor } from "./processors/registry.js";
import type { Payment, PaymentMethod, PaymentResult, ProcessPaymentOptions } from "./payment.types.js";

// makes a reference like PAY-20260115-00003
export function generatePaymentReference(date: Date, sequence: number): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const number = String(sequence).padStart(5, "0");
  return "PAY-" + year + month + day + "-" + number;
}

export function normalizeReference(reference: string | undefined): string | undefined {
  const trimmed = reference?.trim();
  return trimmed ? trimmed : undefined;
}

function buildBasePayment(
  invoice: Invoice,
  amount: Money,
  method: PaymentMethod,
  options: ProcessPaymentOptions,
  ctx: DomainContext,
): Payment {
  const paymentDate = options.paymentDate ?? ctx.now();
  const referenceNumber =
    normalizeReference(options.referenceNumber) ?? generatePaymentReference(paymentDate, ctx.sequences("payment"));
  return {
    id: ctx.ids("pay"),
    invoiceId: invoice.id,
    paymentMethod: method,
    amount,
    paymentDate,
    referenceNumber,
    status: "PENDING",
    appliedAmount: 0,
    overpaidAmount: 0,
  };
}

function failed(payment: Payment, invoice: Invoice, error: string): PaymentResult {
  return { success: false, payment: { ...payment, status: "FAILED", failureReason: error }, invoice, error };
}

// saves a FAILED payment without running the checks
// the service uses this for duplicate references
export function rejectPayment(
  invoice: Invoice,
  paymentAmount: Money,
  paymentMethod: PaymentMethod,
  reason: string,
  options: ProcessPaymentOptions = {},
): PaymentResult {
  const ctx = options.ctx ?? defaultContext;
  return failed(buildBasePayment(invoice, paymentAmount, paymentMethod, options, ctx), invoice, reason);
}

function complete(payment: Payment, invoice: Invoice, ctx: DomainContext): PaymentResult {
  const applied = applyPaymentToInvoice(invoice, payment.amount);
  return {
    success: true,
    payment: {
      ...payment,
      status: "COMPLETED",
      appliedAmount: applied.appliedAmount,
      overpaidAmount: applied.overpaidAmount,
      outstandingBefore: applied.outstandingBefore,
      outstandingAfter: applied.outstandingAfter,
      completedAt: ctx.now(),
    },
    invoice: applied.invoice,
  };
}



export function processPayment(
  invoice: Invoice,
  paymentAmount: Money,
  paymentMethod: PaymentMethod,
  options: ProcessPaymentOptions = {},
): PaymentResult {
  const ctx = options.ctx ?? defaultContext;
  const base = buildBasePayment(invoice, paymentAmount, paymentMethod, options, ctx);

  const processor = getProcessor(paymentMethod);
  if (!processor) return failed(base, invoice, `Unsupported payment method: ${String(paymentMethod)}`);

  if (!isMoney(paymentAmount)) {
    return failed(
      base,
      invoice,
      `Payment amount must be a whole number of minor units (cents) within the supported range, got ${paymentAmount}`,
    );
  }
  if (paymentAmount <= 0) return failed(base, invoice, `Payment amount must be positive, got ${paymentAmount}`);

  if (!(invoice.status === "ISSUED" || invoice.status === "PARTIALLY_PAID")) {
    const why = invoice.status === "CANCELLED" ? "it is CANCELLED" : `nothing is owed (status ${invoice.status})`;
    return failed(base, invoice, `Invoice ${invoice.invoiceNumber} cannot accept payments: ${why}`);
  }

  const processorError = processor.validate(paymentAmount, options);
  if (processorError !== undefined) return failed(base, invoice, processorError);

  if (processor.settle() === "PENDING") return { success: true, payment: base, invoice };

  try {
    return complete(base, invoice, ctx);
  } catch (err) {
    // for example the total paid gets bigger than MAX_MONEY
    if (err instanceof DomainError) return failed(base, invoice, err.message);
    throw err;
  }
}

// completes a PENDING bank transfer
// we still apply it even if the invoice was already paid in another way, because the money has arrived. it just becomes credit.
export function confirmPayment(payment: Payment, invoice: Invoice, ctx: DomainContext = defaultContext): PaymentResult {
  if (payment.status !== "PENDING") {
    throw new InvalidStateError(`Payment ${payment.id} is ${payment.status}; only PENDING payments can be confirmed`);
  }
  if (invoice.id !== payment.invoiceId) {
    throw new ValidationError(`Payment ${payment.id} belongs to invoice ${payment.invoiceId}, not ${invoice.id}`);
  }
  if (invoice.status === "CANCELLED") {
    throw new InvalidStateError(`Invoice ${invoice.invoiceNumber} is CANCELLED; cannot confirm payment ${payment.id}`);
  }
  return complete(payment, invoice, ctx);
}


export function failPayment(payment: Payment, reason: string): Payment {
  if (payment.status !== "PENDING") {
    throw new InvalidStateError(`Payment ${payment.id} is ${payment.status}; only PENDING payments can be failed`);
  }
  const failureReason = reason.trim();
  if (!failureReason) throw new ValidationError("A failure reason is required");
  return { ...payment, status: "FAILED", failureReason };
}
