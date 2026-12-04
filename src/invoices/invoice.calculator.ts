import { defaultContext, documentNumber, type DomainContext } from "../shared/context.js";
import { ValidationError } from "../shared/errors.js";
import { applyRate, assertMoney, multiply, rateToPpm, sum } from "../shared/money.js";
import { deriveInvoiceStatus } from "./invoice.state.js";
import type { CreateInvoiceInput, Invoice, InvoiceItem, InvoiceItemInput, InvoiceTotals } from "./invoice.types.js";
import { DEFAULT_CURRENCY, GST_RATE } from "./invoice.types.js";

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function createInvoice(input: CreateInvoiceInput, ctx: DomainContext = defaultContext): Invoice {
  if (input.items.length === 0) throw new ValidationError("An invoice needs at least 1 item");

  const currency = input.currency ?? DEFAULT_CURRENCY;
  if (!CURRENCY_PATTERN.test(currency)) {
    throw new ValidationError(`currency must be a 3-letter code, but got ${currency}`);
  }

  const invoiceTotals = calculateInvoiceTotal(input.items, input.taxRate ?? GST_RATE);
  const invoiceDate = ctx.now();

  // get the number only after all checks passed, so a bad invoice doesn't use up a number
  const invoiceNumber = documentNumber("INVOICE", invoiceDate, ctx.randomSequences("invoice"));

  return {
    id: ctx.ids("invoice"),
    invoiceNumber,
    invoiceDate,
    currency,
    items: invoiceTotals.items,
    subtotal: invoiceTotals.subtotal,
    totalTax: invoiceTotals.totalTax,
    totalAmount: invoiceTotals.totalAmount,
    amountPaid: 0,
    outstandingAmount: invoiceTotals.totalAmount,
    status: deriveInvoiceStatus(invoiceTotals.totalAmount, 0),
  };
}

export function calculateInvoiceTotal(items: readonly InvoiceItemInput[], taxRate: number = GST_RATE): InvoiceTotals {
  rateToPpm(taxRate, "taxRate");

  const lines = items.map((item, index) => calculateLine(item, index, taxRate));

  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.id)) throw new ValidationError(`Duplicate invoice item id: ${line.id}`);
    seen.add(line.id);
  }

  // tax is rounded on each line first, then added up,
  // so the tax printed on the lines always adds up to the total tax.
  // sum() throws if the total is too big instead of losing cents.
  const subtotal = sum(
    lines.map((l) => l.lineTotal),
    "subtotal",
  );
  const totalTax = sum(
    lines.map((l) => l.taxAmount),
    "totalTax",
  );
  const totalAmount = sum([subtotal, totalTax], "totalAmount");

  return { items: lines, subtotal, totalTax, totalAmount };
}

function calculateLine(item: InvoiceItemInput, index: number, defaultRate: number): InvoiceItem {
  const itemNo = index + 1;
  if (item.id !== undefined && (typeof item.id !== "string" || item.id.trim() === "")) {
    throw new ValidationError(`id of item ${itemNo} must be a non-empty string when given`);
  }

  if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
    throw new ValidationError(`quantity of item ${itemNo} must be a positive integer`);
  }

  assertMoney(item.unitPrice, "unit price");
  if (item.unitPrice < 0) throw new ValidationError(`item ${itemNo} must have a non-negative price`);

  const taxRate = item.taxRate ?? defaultRate;
  rateToPpm(taxRate, "taxRate");

  const lineTotal = multiply(item.unitPrice, item.quantity, `lineTotal of item ${itemNo}`);
  const taxAmount = applyRate(lineTotal, taxRate);

  return {
    id: item.id ?? `item-${itemNo}`,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    lineTotal,
    taxRate,
    taxAmount,
  };
}
