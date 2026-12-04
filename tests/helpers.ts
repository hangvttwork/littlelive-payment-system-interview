import { createApp } from "../src/app.js";
import { createContext, inMemorySequences, type DomainContext } from "../src/shared/context.js";
import { sequentialGenerator } from "../src/shared/ids.js";
import { toMinor, type Money } from "../src/shared/money.js";
import { deriveInvoiceStatus } from "../src/invoices/invoice.state.js";
import type { Invoice } from "../src/invoices/invoice.types.js";

export const FIXED_NOW = new Date("2026-01-15T10:00:00Z");

// same ids, time and numbers on every run.
// invoice numbers are random in the real app, here they count up (1, 2, 3...) so we can check them.
export function createTestContext(): DomainContext {
  return createContext({
    ids: sequentialGenerator(),
    now: () => FIXED_NOW,
    sequences: inMemorySequences(),
    randomSequences: inMemorySequences(),
  });
}

export function createTestApp() {
  return createApp(createTestContext());
}

// write amounts like in the spec: m(589.57) gives 58957
export const m = (major: number): Money => toMinor(major);

// makes an invoice without the calculator, so payment and receipt tests
// don't depend on the invoice module.
// if only total is given, it makes one item with no tax.
export function makeInvoice(
  opts: { total?: Money; amountPaid?: Money; items?: { description: string; amount: Money }[]; id?: string } = {},
): Invoice {
  const items = (opts.items ?? [{ description: "Item", amount: opts.total ?? 100_000 }]).map((it, idx) => ({
    id: `item-${idx + 1}`,
    description: it.description,
    quantity: 1,
    unitPrice: it.amount,
    lineTotal: it.amount,
    taxRate: 0,
    taxAmount: 0,
  }));
  const totalAmount = items.reduce((a, i) => a + i.lineTotal, 0);
  const amountPaid = opts.amountPaid ?? 0;
  return {
    id: opts.id ?? "inv_test",
    invoiceNumber: "INVOICE-2026-00001",
    invoiceDate: FIXED_NOW,
    currency: "SGD",
    items,
    subtotal: totalAmount,
    totalTax: 0,
    totalAmount,
    amountPaid,
    outstandingAmount: totalAmount - amountPaid,
    status: deriveInvoiceStatus(totalAmount, amountPaid),
  };
}
