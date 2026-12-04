import type { DomainContext } from "../shared/context.js";
import { format } from "../shared/money.js";
import type { Repository } from "../shared/repository.js";
import type { Invoice } from "../invoices/invoice.types.js";
import type { Payment, PaymentResult } from "../payments/payment.types.js";
import { generateReceipt } from "./receipt.generator.js";
import type { Receipt, ReceiptIssuer } from "./receipt.types.js";

export class ReceiptService implements ReceiptIssuer {
  constructor(
    private readonly receipts: Repository<Receipt>,
    private readonly ctx: DomainContext,
  ) {}

  // the payment module calls this after it saves a payment.
  // only COMPLETED payments get a receipt.
  issueForPayment(result: PaymentResult): Receipt | undefined {
    if (result.payment.status !== "COMPLETED") return undefined;
    return this.issue(result.payment, result.invoice);
  }


  issue(payment: Payment, invoice: Invoice): Receipt {
    const existing = this.findByPayment(payment.id);
    if (existing) return existing;
    const receipt = generateReceipt(payment, invoice, { ctx: this.ctx });
    this.receipts.save(receipt);
    return receipt;
  }

  findByPayment(paymentId: string): Receipt | undefined {
    return this.receipts.findAll((r) => r.paymentId === paymentId)[0];
  }

  listForInvoice(invoiceId: string): Receipt[] {
    return this.receipts.findAll((r) => r.invoiceId === invoiceId);
  }

  render(receipt: Receipt): string {
    const fmt = (amount: number) => format(amount, receipt.currency);
    const lines = [
      `Receipt ${receipt.receiptNumber}`,
      `Date: ${receipt.receiptDate.toISOString()}`,
      `Invoice: ${receipt.invoiceNumber}`,
      `Method: ${receipt.paymentMethod}`,
      `Reference: ${receipt.paymentReference}`,
      "",
      "Allocation:",
      ...receipt.items.map(
        (i) => `  ${i.description}: allocated ${fmt(i.allocatedAmount)}, remaining ${fmt(i.remainingAmount)}`,
      ),
      "",
      `Paid: ${fmt(receipt.totalPaid)}`,
      `Applied: ${fmt(receipt.appliedAmount)}`,
    ];
    if (receipt.overpaidAmount > 0) lines.push(`Credit: ${fmt(receipt.overpaidAmount)}`);
    lines.push(
      receipt.remainingBalance < 0
        ? `Credit balance: ${fmt(-receipt.remainingBalance)}`
        : `Balance due: ${fmt(receipt.remainingBalance)}`,
    );
    return lines.join("\n");
  }
}
