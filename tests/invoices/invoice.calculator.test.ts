import { describe, expect, it } from "vitest";
import { ValidationError } from "../../src/shared/errors.js";
import { createTestContext, FIXED_NOW, m } from "../helpers.js";
import { calculateInvoiceTotal, createInvoice } from "../../src/invoices/invoice.calculator.js";
import type { CreateInvoiceInput, InvoiceItemInput } from "../../src/invoices/invoice.types.js";

const specItems: InvoiceItemInput[] = [
  { description: "Monthly Fee", quantity: 1, unitPrice: m(500.0) },
  { description: "Activity Fee", quantity: 2, unitPrice: m(25.5) },
];

describe("calculateInvoiceTotal", () => {
  it("computes the spec example: 551.00 + 38.57 tax = 589.57", () => {
    const totals = calculateInvoiceTotal(specItems, 0.07);
    expect(totals.subtotal).toBe(m(551.0));
    expect(totals.totalTax).toBe(m(38.57));
    expect(totals.totalAmount).toBe(m(589.57));
    expect(totals.items).toEqual([
      { id: "item-1", description: "Monthly Fee", quantity: 1, unitPrice: m(500), lineTotal: m(500), taxRate: 0.07, taxAmount: m(35) },
      { id: "item-2", description: "Activity Fee", quantity: 2, unitPrice: m(25.5), lineTotal: m(51), taxRate: 0.07, taxAmount: m(3.57) },
    ]);
  });

  it("defaults to GST 7% when no rate is given", () => {
    expect(calculateInvoiceTotal(specItems)).toEqual(calculateInvoiceTotal(specItems, 0.07));
  });

  it("rounds tax per line, not once at the end", () => {
    // 3 x 0.50 at 7%: per line 3.5c -> 4c each = 12c; rounding at the end would give 10.5c -> 11c.
    const items = [1, 2, 3].map((n) => ({ description: `Line ${n}`, quantity: 1, unitPrice: m(0.5) }));
    const totals = calculateInvoiceTotal(items, 0.07);
    expect(totals.items.map((i) => i.taxAmount)).toEqual([4, 4, 4]);
    expect(totals.totalTax).toBe(12);
    expect(totals.totalAmount).toBe(162);
  });

  it("rounds half away from zero (0.50 at 7% = 3.5c -> 4c; 0.49 at 7% = 3.43c -> 3c)", () => {
    expect(calculateInvoiceTotal([{ description: "a", quantity: 1, unitPrice: 50 }], 0.07).totalTax).toBe(4);
    expect(calculateInvoiceTotal([{ description: "a", quantity: 1, unitPrice: 49 }], 0.07).totalTax).toBe(3);
  });

  it("applies a per-item taxRate override (tax-exempt item)", () => {
    const totals = calculateInvoiceTotal(
      [
        { description: "Taxed", quantity: 1, unitPrice: m(100) },
        { description: "Exempt", quantity: 1, unitPrice: m(100), taxRate: 0 },
      ],
      0.07,
    );
    expect(totals.items.map((i) => [i.taxRate, i.taxAmount])).toEqual([
      [0.07, m(7)],
      [0, 0],
    ]);
    expect(totals.totalAmount).toBe(m(207));
  });

  it("uses explicit item ids and rejects duplicates", () => {
    expect(calculateInvoiceTotal([{ id: "fee", description: "a", quantity: 1, unitPrice: 1 }]).items[0]?.id).toBe("fee");
    expect(() =>
      calculateInvoiceTotal([
        { id: "fee", description: "a", quantity: 1, unitPrice: 1 },
        { id: "fee", description: "b", quantity: 1, unitPrice: 1 },
      ]),
    ).toThrow(ValidationError);
    // a generated id can also clash with an id given by the user
    expect(() =>
      calculateInvoiceTotal([
        { description: "a", quantity: 1, unitPrice: 1 },
        { id: "item-1", description: "b", quantity: 1, unitPrice: 1 },
      ]),
    ).toThrow(ValidationError);
  });

  it("returns zero totals for an empty list", () => {
    expect(calculateInvoiceTotal([])).toEqual({ items: [], subtotal: 0, totalTax: 0, totalAmount: 0 });
  });

  it("handles zero-priced items", () => {
    const totals = calculateInvoiceTotal([{ description: "Free trial", quantity: 3, unitPrice: 0 }]);
    expect(totals).toMatchObject({ subtotal: 0, totalTax: 0, totalAmount: 0 });
  });

  it("does not mutate its input and is idempotent on its own output", () => {
    const input = structuredClone(specItems);
    const first = calculateInvoiceTotal(input, 0.07);
    expect(input).toEqual(specItems);
    // the items have their own taxRate, so the default rate is not used
    const second = calculateInvoiceTotal(first.items, 0.2);
    expect(second).toEqual(first);
    expect(second.items).not.toBe(first.items);
  });

  describe("validation", () => {
    const item = (overrides: Partial<InvoiceItemInput>): InvoiceItemInput => ({
      description: "Item",
      quantity: 1,
      unitPrice: 100,
      ...overrides,
    });

    it.each([
      ["negative unitPrice", item({ unitPrice: -1 })],
      ["fractional cents", item({ unitPrice: 10.5 })],
      ["NaN unitPrice", item({ unitPrice: Number.NaN })],
      ["Infinity unitPrice", item({ unitPrice: Number.POSITIVE_INFINITY })],
      ["zero quantity", item({ quantity: 0 })],
      ["negative quantity", item({ quantity: -2 })],
      ["fractional quantity", item({ quantity: 1.5 })],
      ["NaN quantity", item({ quantity: Number.NaN })],
      ["empty id", item({ id: "" })],
      ["item taxRate < 0", item({ taxRate: -0.01 })],
      ["item taxRate > 1", item({ taxRate: 1.01 })],
      ["item taxRate NaN", item({ taxRate: Number.NaN })],
    ])("rejects %s", (_label, bad) => {
      expect(() => calculateInvoiceTotal([bad])).toThrow(ValidationError);
    });

    it.each([-0.07, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects invoice tax rate %s", (rate) => {
      expect(() => calculateInvoiceTotal([item({})], rate)).toThrow(ValidationError);
    });

    it("accepts the boundary rates 0 and 1", () => {
      expect(calculateInvoiceTotal([item({})], 0).totalTax).toBe(0);
      expect(calculateInvoiceTotal([item({})], 1).totalTax).toBe(100);
    });
  });

  describe("very large amounts", () => {
    it("computes tax exactly where naive float math would round wrongly", () => {
      // Exact: 1_000_000_000_000_007 x 0.07 = 70_000_000_000_000.49 -> 70_000_000_000_000.
      // Float: 1_000_000_000_000_007 * 0.07 === 70_000_000_000_000.5 -> Math.round gives ...001.
      const unitPrice = 1_000_000_000_000_007;
      expect(Math.round(unitPrice * 0.07)).toBe(70_000_000_000_001); // the bug we avoid
      const totals = calculateInvoiceTotal([{ description: "Huge", quantity: 1, unitPrice }], 0.07);
      expect(totals.totalTax).toBe(70_000_000_000_000);
      expect(totals.totalAmount).toBe(1_070_000_000_000_007);
    });

    it("computes tax on a 90-billion-dollar line exactly", () => {
      const totals = calculateInvoiceTotal([{ description: "Big", quantity: 1, unitPrice: 9_000_000_000_000 }], 0.07);
      expect(totals.totalTax).toBe(630_000_000_000);
      expect(totals.totalAmount).toBe(9_630_000_000_000);
    });

    it("rejects quantity x unitPrice overflow", () => {
      expect(() =>
        calculateInvoiceTotal([{ description: "x", quantity: 10, unitPrice: 1_000_000_000_000_000 }], 0),
      ).toThrow(ValidationError);
    });

    it("rejects a subtotal that overflows across lines", () => {
      const line = { description: "x", quantity: 1, unitPrice: 5_000_000_000_000_000 };
      expect(() => calculateInvoiceTotal([line, { ...line }], 0)).toThrow(ValidationError);
    });

    it("rejects a total that overflows only once tax is added", () => {
      expect(() =>
        calculateInvoiceTotal([{ description: "x", quantity: 1, unitPrice: 9_000_000_000_000_000 }], 0.07),
      ).toThrow(ValidationError);
    });
  });
});

describe("createInvoice", () => {
  const input: CreateInvoiceInput = { items: specItems, taxRate: 0.07 };

  it("builds an ISSUED invoice with deterministic id, number, date and defaults", () => {
    const invoice = createInvoice(input, createTestContext());
    expect(invoice).toMatchObject({
      id: "invoice_0001",
      invoiceNumber: "INVOICE-2026-00001",
      invoiceDate: FIXED_NOW,
      currency: "SGD",
      subtotal: m(551),
      totalTax: m(38.57),
      totalAmount: m(589.57),
      amountPaid: 0,
      outstandingAmount: m(589.57),
      status: "ISSUED",
    });
    expect(invoice.items).toHaveLength(2);
  });

  it("uses GST 7% by default, keeps the currency and uses now() as the invoice date", () => {
    const invoice = createInvoice({ items: specItems, currency: "USD" }, createTestContext());
    expect(invoice.totalAmount).toBe(m(589.57));
    expect(invoice.currency).toBe("USD");
    expect(invoice.invoiceDate).toEqual(FIXED_NOW);
    expect(invoice.invoiceNumber).toBe("INVOICE-2026-00001");
  });

  it("numbers invoices sequentially", () => {
    const ctx = createTestContext();
    expect(createInvoice(input, ctx).invoiceNumber).toBe("INVOICE-2026-00001");
    expect(createInvoice(input, ctx).invoiceNumber).toBe("INVOICE-2026-00002");
  });

  it("does not consume a number when an invoice is rejected", () => {
    const ctx = createTestContext();
    expect(createInvoice(input, ctx).invoiceNumber).toBe("INVOICE-2026-00001");
    expect(() => createInvoice({ items: [{ description: "Bad", quantity: 1, unitPrice: -1 }] }, ctx)).toThrow(ValidationError);
    expect(() => createInvoice({ ...input, currency: "usd" }, ctx)).toThrow(ValidationError);
    expect(createInvoice(input, ctx).invoiceNumber).toBe("INVOICE-2026-00002");
  });

  it("makes a zero-amount invoice born PAID with nothing outstanding", () => {
    const invoice = createInvoice(
      { items: [{ description: "Free", quantity: 1, unitPrice: 0 }, { description: "Also free", quantity: 5, unitPrice: 0 }] },
      createTestContext(),
    );
    expect(invoice).toMatchObject({ subtotal: 0, totalTax: 0, totalAmount: 0, outstandingAmount: 0, status: "PAID" });
  });

  it("rejects an invoice with no items", () => {
    expect(() => createInvoice({ items: [] }, createTestContext())).toThrow(ValidationError);
  });

  it.each(["usd", "US", "USDX", "", "12A"])("rejects currency %j", (currency) => {
    expect(() => createInvoice({ ...input, currency }, createTestContext())).toThrow(ValidationError);
  });

  it("does not mutate its input", () => {
    const original = structuredClone(input);
    createInvoice(input, createTestContext());
    expect(input).toEqual(original);
  });
});
