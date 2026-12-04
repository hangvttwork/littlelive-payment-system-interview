import type { DomainContext } from "../shared/context.js";
import type { Repository } from "../shared/repository.js";
import type { Invoice } from "../invoices/invoice.types.js";
import type { Receipt, ReceiptIssuer } from "../receipts/receipt.types.js";
import { confirmPayment, failPayment, normalizeReference, processPayment, rejectPayment } from "./payment.js";
import type { Payment, PaymentMethod, PaymentResult, ProcessPaymentOptions } from "./payment.types.js";

export type PaymentOutcome = PaymentResult & { receipt?: Receipt };

export class PaymentService {
  constructor(
    private readonly payments: Repository<Payment>,
    private readonly invoices: Repository<Invoice>,
    private readonly receipts: ReceiptIssuer,
    private readonly ctx: DomainContext,
  ) {}

  process(
    invoiceId: string,
    amount: number,
    method: PaymentMethod,
    options: Omit<ProcessPaymentOptions, "ctx"> = {},
  ): PaymentOutcome {
    const invoice = this.invoices.getById(invoiceId);
    const opts: ProcessPaymentOptions = { ...options, ctx: this.ctx };

    // the same reference can't be used twice on one invoice,
    // otherwise one bank transfer could be counted twice.
    // FAILED payments are ignored so the user can try again.
    const reference = normalizeReference(options.referenceNumber);
    const duplicate =
      reference !== undefined &&
      this.payments.findAll(
        (p) => p.invoiceId === invoiceId && p.status !== "FAILED" && p.referenceNumber === reference,
      ).length > 0;

    const result = duplicate
      ? rejectPayment(
          invoice,
          amount,
          method,
          `Duplicate payment reference ${reference} for invoice ${invoice.invoiceNumber}`,
          opts,
        )
      : processPayment(invoice, amount, method, opts);

    return this.saveAndIssueReceipt(result);
  }

  // completes a PENDING payment
  confirm(paymentId: string): PaymentOutcome {
    const payment = this.payments.getById(paymentId);
    const invoice = this.invoices.getById(payment.invoiceId);
    return this.saveAndIssueReceipt(confirmPayment(payment, invoice, this.ctx));
  }

  fail(paymentId: string, reason: string): Payment {
    const payment = failPayment(this.payments.getById(paymentId), reason);
    this.payments.save(payment);
    return payment;
  }

  get(id: string): Payment {
    return this.payments.getById(id);
  }

  listForInvoice(invoiceId: string): Payment[] {
    return this.payments.findAll((p) => p.invoiceId === invoiceId);
  }

  // we save every payment, FAILED ones too, so we have a history.
  // the invoice only changes when the payment is COMPLETED.
  // the receipt module decides if a receipt is needed.
  private saveAndIssueReceipt(result: PaymentResult): PaymentOutcome {
    if (result.payment.status === "COMPLETED") {
      this.invoices.save(result.invoice);
    }
    this.payments.save(result.payment);

    const receipt = this.receipts.issueForPayment(result);
    return receipt ? { ...result, receipt } : result;
  }
}
