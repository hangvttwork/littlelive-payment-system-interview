import express from "express";
import { createApp, type App } from "../app.js";
import { errorHandler } from "./error-handler.js";
import { invoiceController } from "./invoice.controller.js";
import { paymentController } from "./payment.controller.js";

export function createServer(app: App = createApp()) {
  const server = express();
  server.use(express.json());

  server.use("/invoices", invoiceController(app));
  server.use("/payments", paymentController(app));

  server.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  server.use(errorHandler);

  return server;
}
