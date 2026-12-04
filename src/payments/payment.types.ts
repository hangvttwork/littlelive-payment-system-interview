import type { DomainContext } from "../shared/context.js";
import type { Money } from "../shared/money.js";
import type { Invoice } from "../invoices/invoice.types.js";

export type PaymentMethod = "cash" | "bank_transfer" | "card";
export const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "bank_transfer", "card"];


export type PaymentStatus = "PENDING" | "COMPLETED" | "FAILED";

export interface Payment {
  id: string;
  invoiceId: string;
  paymentMethod: PaymentMethod;
  amount: Money;
  paymentDate: Date;
  referenceNumber: string;
  status: PaymentStatus;
  appliedAmount: Money;
  overpaidAmount: Money;
  outstandingBefore?: Money;
  outstandingAfter?: Money;
  completedAt?: Date;
  failureReason?: string;
}

export interface ProcessPaymentOptions {
  referenceNumber?: string;
  paymentDate?: Date;
  ctx?: DomainContext;
}



export type PaymentResult =
  | { success: true; payment: Payment; invoice: Invoice }
  | { success: false; payment: Payment; invoice: Invoice; error: string };
