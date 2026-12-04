import type { PaymentMethod } from "../payment.types.js";
import { bankTransferProcessor } from "./bank-transfer.processor.js";
import { cardProcessor } from "./card.processor.js";
import { cashProcessor } from "./cash.processor.js";
import type { PaymentProcessor } from "./payment-processor.js";

export const PAYMENT_PROCESSORS: Readonly<Record<PaymentMethod, PaymentProcessor>> = {
  cash: cashProcessor,
  bank_transfer: bankTransferProcessor,
  card: cardProcessor,
};

export function getProcessor(method: string): PaymentProcessor | undefined {
  return Object.prototype.hasOwnProperty.call(PAYMENT_PROCESSORS, method)
    ? PAYMENT_PROCESSORS[method as PaymentMethod]
    : undefined;
}
