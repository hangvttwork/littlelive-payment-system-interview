import { NotFoundError } from "./errors.js";

export interface Repository<T extends { id: string }> {
  save(entity: T): T;
  findById(id: string): T | undefined;
  getById(id: string): T;
  findAll(predicate?: (entity: T) => boolean): T[];
}

export class InMemoryRepository<T extends { id: string }> implements Repository<T> {
  private readonly items = new Map<string, T>();

  constructor(private readonly entityName: string) {}

  save(entity: T): T {
    this.items.set(entity.id, structuredClone(entity));
    return entity;
  }

  findById(id: string): T | undefined {
    const found = this.items.get(id);
    return found ? structuredClone(found) : undefined;
  }

  getById(id: string): T {
    const found = this.findById(id);
    if (!found) throw new NotFoundError(`${this.entityName} ${id} not found`);
    return found;
  }

  findAll(predicate: (entity: T) => boolean = () => true): T[] {
    return [...this.items.values()].filter(predicate).map((e) => structuredClone(e));
  }
}
