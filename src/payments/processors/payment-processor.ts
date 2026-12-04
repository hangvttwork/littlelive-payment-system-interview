import type { Money } from "../../shared/money.js";
import type { PaymentMethod, PaymentStatus, ProcessPaymentOptions } from "../payment.types.js";

export type SettlementStatus = Extract<PaymentStatus, "COMPLETED" | "PENDING">;

export interface PaymentProcessor {
  readonly method: PaymentMethod;
  validate(amount: Money, options: ProcessPaymentOptions): string | undefined;
  settle(): SettlementStatus;
}
