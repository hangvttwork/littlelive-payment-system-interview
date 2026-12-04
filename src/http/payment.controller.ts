import { Router } from "express";
import type { App } from "../app.js";
import { NotFoundError, ValidationError } from "../shared/errors.js";


export function paymentController({ payments, receipts }: App): Router {
  const router = Router();

  router.post("/", (req, res) => {
    const { invoiceId, amount, method, referenceNumber } = req.body ?? {};
    if (typeof invoiceId !== "string") {
      throw new ValidationError("invoiceId is required");
    }

    const outcome = payments.process(
      invoiceId,
      amount,
      method,
      referenceNumber !== undefined ? { referenceNumber: String(referenceNumber) } : {},
    );
    res.status(outcome.success ? 201 : 409).json(outcome);
  });

  router.get("/:id", (req, res) => {
    res.json(payments.get(req.params.id));
  });

  router.get("/:id/receipt", (req, res) => {
    const payment = payments.get(req.params.id);
    const receipt = receipts.findByPayment(payment.id);
    if (!receipt) throw new NotFoundError(`Payment ${payment.id} has no receipt (status ${payment.status})`);
    res.json(receipt);
  });

  router.post("/:id/confirm", (req, res) => {
    res.json(payments.confirm(req.params.id));
  });

  router.post("/:id/fail", (req, res) => {
    const reason = req.body?.reason;
    if (typeof reason !== "string") {
      throw new ValidationError("reason is required");
    }
    res.json(payments.fail(req.params.id, reason));
  });

  return router;
}
