import type { DomainContext } from "../shared/context.js";
import type { Money } from "../shared/money.js";
import type { PaymentMethod, PaymentResult } from "../payments/payment.types.js";

export interface ReceiptItem {
  invoiceItemId: string;
  description: string;
  itemTotal: Money;
  previouslyPaid: Money;
  allocatedAmount: Money;
  remainingAmount: Money;
}

export interface Receipt {
  id: string;
  paymentId: string;
  receiptNumber: string;
  receiptDate: Date;
  invoiceId: string;
  invoiceNumber: string;
  currency: string;
  paymentMethod: PaymentMethod;
  paymentReference: string;
  totalPaid: Money;
  appliedAmount: Money;
  overpaidAmount: Money;
  remainingBalance: Money;
  items: ReceiptItem[];
}

export interface GenerateReceiptOptions {
  ctx?: DomainContext;
}

// what the payment module needs from the receipt module
export interface ReceiptIssuer {
  issueForPayment(result: PaymentResult): Receipt | undefined;
}
