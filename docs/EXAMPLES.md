# Examples

## 1. Invoice calculation (spec example)


| Item | Qty | Unit price | Line total | Tax |
|------|-----|------------|------------|-----|
| Monthly Fee | 1 | 500.00 | 500.00 | 35.00 |
| Activity Fee | 2 | 25.50 | 51.00 | 3.57 |
| **Total** | | | **551.00** | **38.57** |

```ts
import { calculateInvoiceTotal, toMinor } from "./src/index.js";

const totals = calculateInvoiceTotal(
  [
    { description: "Monthly Fee", quantity: 1, unitPrice: toMinor(500.0) },
    { description: "Activity Fee", quantity: 2, unitPrice: toMinor(25.5) },
  ],
  0.07, // optional, 7% is the default
);
// totals.subtotal    = 55100  (551.00)
// totals.totalTax    = 3857   (38.57)
// totals.totalAmount = 58957  (589.57)
```

## 2. Payment flow: 300 cash, then 750 bank transfer

### With the plain functions
```ts
import { processPayment, confirmPayment, generateReceipt } from "./src/index.js";

const r1 = processPayment(invoice, toMinor(300), "cash");
// r1.payment.status = "COMPLETED"
// r1.invoice.outstandingAmount = 70000 (700.00), status PARTIALLY_PAID

const r2 = processPayment(r1.invoice, toMinor(750), "bank_transfer", { referenceNumber: "DBS-TRX-889" });
// r2.payment.status = "PENDING", the invoice is not changed yet (700.00)

const r3 = confirmPayment(r2.payment, r2.invoice);
// r3.invoice.outstandingAmount = -5000 (-50.00), status OVERPAID
// r3.payment.appliedAmount = 70000, overpaidAmount = 5000

const receipt = generateReceipt(r3.payment, r3.invoice);
```

### With the services
```ts
const { invoices, payments, receipts } = createApp();

const invoice = invoices.create({
  taxRate: 0,
  items: [
    { description: "Tuition", quantity: 1, unitPrice: toMinor(600) },
    { description: "Materials", quantity: 1, unitPrice: toMinor(400) },
  ],
});
// invoice.invoiceNumber is something like "INVOICE-2026-482913"

const p1 = payments.process(invoice.id, toMinor(300), "cash");          // p1.receipt is made
const p2 = payments.process(invoice.id, toMinor(750), "bank_transfer", { referenceNumber: "DBS-TRX-889" });
// p2.receipt is undefined because the payment is PENDING
const done = payments.confirm(p2.payment.id);                         // done.receipt is made

console.log(receipts.render(done.receipt!));
```

### What happens

| Step | Payment status | Outstanding | Invoice status |
|------|----------------|-------------|----------------|
| invoice created | - | 1000.00 | ISSUED |
| 300.00 cash | COMPLETED | 700.00 | PARTIALLY_PAID |
| 750.00 bank transfer | PENDING | 700.00 | PARTIALLY_PAID |
| transfer confirmed | COMPLETED | -50.00 | OVERPAID |

### Receipts

Receipt 1 (300.00 cash):
```
Allocation:
  Tuition: allocated SGD 300.00, remaining SGD 300.00
  Materials: allocated SGD 0.00, remaining SGD 400.00

Paid: SGD 300.00
Applied: SGD 300.00
Balance due: SGD 700.00
```

Receipt 2 (750.00 bank transfer):
```
Allocation:
  Tuition: allocated SGD 300.00, remaining SGD 0.00
  Materials: allocated SGD 400.00, remaining SGD 0.00

Paid: SGD 750.00
Applied: SGD 700.00
Credit: SGD 50.00
Credit balance: SGD 50.00
```

Tuition gets 300 + 300 = 600 and Materials gets 0 + 400 = 400, which is the invoice
total. The extra 50 is credit and is not given to any item.

## 3. Edge cases

| Case | Result |
|------|--------|
| Zero-amount invoice (all prices 0) | Created as `PAID`. A payment on it fails: nothing is owed. |
| Negative unit price | `ValidationError` when creating the invoice. |
| Negative payment (-50.00) | `FAILED`: "Payment amount must be positive". The invoice doesn't change. |
| Zero payment | `FAILED`: "Payment amount must be positive". |
| Bank transfer without a reference | `FAILED`: bank transfer needs a reference. |
| Same bank reference twice on one invoice | The second one is `FAILED`: duplicate reference. |
| Bounced transfer | `payments.fail(id, "Insufficient funds")` changes PENDING to `FAILED`. |
| Very large invoice | Total 85.6 trillion, exact to the cent. Paying all but 0.01 leaves 0.01, then 0.01 makes it `PAID`. |
| Amount above MAX_MONEY | `ValidationError`: exceeds the maximum supported amount. |
| Many payments on one invoice | Ends at exactly 0.00, `PAID`, 4 receipts, 4 different references. |
| Payment on a CANCELLED invoice | `FAILED`: it is CANCELLED. |

Every failed attempt is saved, so `payments.listForInvoice(id)` shows the full history
with the reason for each failure.
