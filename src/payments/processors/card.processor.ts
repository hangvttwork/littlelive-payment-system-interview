import type { PaymentProcessor } from "./payment-processor.js";

export const cardProcessor: PaymentProcessor = {
  method: "card",
  validate: () => undefined,
  settle: () => "COMPLETED",
};
