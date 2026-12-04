import type { Money } from "../shared/money.js";

export const GST_RATE = 0.07;
export const DEFAULT_CURRENCY = "SGD";

// CANCELLED: only allowed when nothing has been paid yet
export type InvoiceStatus = "ISSUED" | "PARTIALLY_PAID" | "PAID" | "OVERPAID" | "CANCELLED";

export interface InvoiceItemInput {
  id?: string;
  description: string;
  quantity: number;
  unitPrice: Money;
  taxRate?: number;
}

export interface InvoiceItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: Money;
  lineTotal: Money;
  taxRate: number;
  taxAmount: Money;
}

export interface InvoiceTotals {
  items: InvoiceItem[];
  subtotal: Money;
  totalTax: Money;
  totalAmount: Money;
}


export interface Invoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: Date;
  currency: string;
  items: InvoiceItem[];
  subtotal: Money;
  totalAmount: Money;
  totalTax: Money;
  amountPaid: Money;
  outstandingAmount: Money;
  status: InvoiceStatus;
}

export interface CreateInvoiceInput {
  items: InvoiceItemInput[];
  taxRate?: number;
  currency?: string;
}
