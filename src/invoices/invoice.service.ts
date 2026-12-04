import type { DomainContext } from "../shared/context.js";
import { InvalidStateError } from "../shared/errors.js";
import type { Repository } from "../shared/repository.js";
import { createInvoice } from "./invoice.calculator.js";
import type { CreateInvoiceInput, Invoice } from "./invoice.types.js";

export class InvoiceService {
  constructor(
    private readonly invoices: Repository<Invoice>,
    private readonly ctx: DomainContext,
  ) {}

  create(input: CreateInvoiceInput): Invoice {
    const invoice = createInvoice(input, this.ctx);
    this.invoices.save(invoice);
    return this.invoices.getById(invoice.id);
  }

  get(id: string): Invoice {
    return this.invoices.getById(id);
  }

  list(): Invoice[] {
    return this.invoices.findAll();
  }

  // can only cancel when nothing has been paid
  cancel(id: string): Invoice {
    const invoice = this.invoices.getById(id);
    if (invoice.status === "CANCELLED") {
      throw new InvalidStateError(`Invoice ${invoice.invoiceNumber} is already CANCELLED`);
    }
    if (invoice.amountPaid > 0) {
      throw new InvalidStateError(`Invoice ${invoice.invoiceNumber} has payments and cannot be cancelled`);
    }
    this.invoices.save({ ...invoice, status: "CANCELLED" });
    return this.invoices.getById(id);
  }
}
