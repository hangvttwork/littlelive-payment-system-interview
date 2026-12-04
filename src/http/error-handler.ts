import type { ErrorRequestHandler } from "express";
import { InvalidStateError, NotFoundError, ValidationError } from "../shared/errors.js";


export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);

  if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
  if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });
  if (err instanceof InvalidStateError) return res.status(409).json({ error: err.message });

  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });

  console.error(err);
  return res.status(500).json({ error: "Internal server error" });
};
