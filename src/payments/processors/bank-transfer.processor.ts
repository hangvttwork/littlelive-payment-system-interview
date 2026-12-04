import type { PaymentProcessor } from "./payment-processor.js";

export const bankTransferProcessor: PaymentProcessor = {
  method: "bank_transfer",
  validate: (_amount, options) =>
    options.referenceNumber === undefined || options.referenceNumber.trim() === ""
      ? "Bank transfer requires a referenceNumber (the bank reference)"
      : undefined,
  settle: () => "PENDING",
};
