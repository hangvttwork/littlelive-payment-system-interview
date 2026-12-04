import type { PaymentProcessor } from "./payment-processor.js";

export const cashProcessor: PaymentProcessor = {
  method: "cash",
  validate: () => undefined,
  settle: () => "COMPLETED",
};
