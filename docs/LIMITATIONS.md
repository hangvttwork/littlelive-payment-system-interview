# Known limitations and assumptions

## Assumptions
- One currency per invoice (default `SGD`). No currency conversion.
- Money has 2 decimal places
- GST 7% by default and prices don't include tax.
- Tax is rounded per line, half away from zero.
- Quantities are whole numbers above 0.
- No negative prices or negative payments
- The invoice date is always "now". It can't be set to another date.
- The spec uses decimal amounts (500.00). The code uses cents: `toMinor(500.00)`.
  `generationReceipt` (the name in the spec) is exported as another name for `generateReceipt`.
- In the spec's 1000.00 example, payment 2 is a bank transfer, which is PENDING first.
  The `-50.00` shows up after the transfer is confirmed. Paying 750.00 by card gives
  `-50.00` right away. Both cases are tested.
- Card payments are not real. They always succeed.

## Limitations
| Area | Limitation                                                                                                                   | Alternative                                             |
|------|------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------|
| Storage | Everything is in memory and lost on restart. Counters and used invoice numbers too.                                          | Database repositories and database sequences.           |
| Random invoice numbers | Only unique while the app is running --> 900,000 possible numbers per run.                                         | use a database sequence. |
| Concurrency | Safe only because everything runs in one process, one call at a time. Saving the invoice and payment is not one transaction. | Use a transaction and lock the invoice row.             |
| Overpayment | Any overpayment is accepted, so a typo is not caught.                                                                        | Add a maximum overpayment setting.                      |
| Pending transfers | They don't hold back any of the balance, so a transfer and a cash payment together can overpay.                              | Count PENDING payments when checking.                   |
| Cancelling | `cancel` doesn't check for PENDING transfers. Confirming one later throws an error.                                          | Block cancel while payments are PENDING.                |
| Retries | Calling `process` twice without a reference makes two payments.                                                              | Support an idempotency key.                             |
| Receipt lookup | `findByPayment` goes through every receipt.                                                                                  | Add an index on `paymentId`.                            |
| API | Endpoints are public: no login, no rate limit. Request bodies are only checked lightly; the services do the real checks. | Add authentication and request schema validation (for example zod). |
