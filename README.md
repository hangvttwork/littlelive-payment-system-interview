# Payment System

A TypeScript library for invoices, payments and receipts. It supports 7% GST; cash,
card and bank transfer payments; partial payments and overpayment; and receipts that
show how each payment is split over the invoice items.

```bash
npm install
npm test
npm run typecheck
npm run lint
npm run build
npm start             # API on http://localhost:3000 (set PORT to change it)
npm run dev           # same, restarts on file changes
```

## API

All amounts are in cents (589.57 is `58957`). Data is kept in memory.

| Method | Path | What it does |
|--------|------|--------------|
| POST | `/invoices` | Create an invoice. Body: `{ items: [{ description, quantity, unitPrice, taxRate? }], taxRate?, currency? }` |
| GET | `/invoices` | List invoices |
| GET | `/invoices/:id` | Get one invoice |
| POST | `/invoices/:id/cancel` | Cancel an invoice (only when nothing is paid) |
| GET | `/invoices/:id/payments` | Payments for an invoice, FAILED ones too |
| GET | `/invoices/:id/receipts` | Receipts for an invoice |
| POST | `/payments` | Pay an invoice. Body: `{ invoiceId, amount, method, referenceNumber? }`. `method` is `cash`, `card` or `bank_transfer` (needs `referenceNumber`) |
| GET | `/payments/:id` | Get one payment |
| GET | `/payments/:id/receipt` | Receipt of a COMPLETED payment |
| POST | `/payments/:id/confirm` | Confirm a PENDING bank transfer |
| POST | `/payments/:id/fail` | Mark a PENDING bank transfer as FAILED. Body: `{ reason }` |

`POST /payments` answers `201` with `{ success, payment, invoice, receipt? }`. If a check
fails, the FAILED payment is still saved and the answer is `409` with an `error` message.

Other errors: `400` bad input, `404` not found, `409` not allowed in the current status.

```bash
curl -X POST localhost:3000/invoices -H 'content-type: application/json' \
  -d '{"items":[{"description":"Monthly Fee","quantity":1,"unitPrice":50000}]}'

curl -X POST localhost:3000/payments -H 'content-type: application/json' \
  -d '{"invoiceId":"<id from above>","amount":30000,"method":"cash"}'
```

## Modules

| Module | Main functions | Folder |
|--------|----------------|--------|
| Invoice | `calculateInvoiceTotal(items, taxRate = 0.07)`, `createInvoice` | `src/invoices/` |
| Payment | `processPayment(invoice, amount, method, options?)`, `confirmPayment`, `failPayment`, `applyPaymentToInvoice` | `src/payments/` |
| Receipt | `generateReceipt(payment, invoice)` (also exported as `generationReceipt`) | `src/receipts/` |

Each module also has a service (`InvoiceService`, `PaymentService`, `ReceiptService`)
that saves data in memory. `createApp()` in `src/app.ts` connects them.
The HTTP controllers are in `src/http/` and only call the services.

All amounts are whole numbers of cents. Use `toMinor(500.00)` to convert and `format()`
to display.

Tests are in `tests/`, in the same folder structure as `src/`.

## Docs
- [docs/DESIGN.md](docs/DESIGN.md): design decisions and trade-offs
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md): known limitations and assumptions
- [docs/EXAMPLES.md](docs/EXAMPLES.md): payment flow and edge case examples
