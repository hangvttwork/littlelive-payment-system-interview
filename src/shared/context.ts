import { randomInt } from "node:crypto";
import { systemClock, type Clock } from "./clock.js";
import { uuidGenerator, type IdGenerator } from "./ids.js";

export type SequenceGenerator = (series: string) => number;


export function inMemorySequences(): SequenceGenerator {
  const counters = new Map<string, number>();
  return (series) => {
    const next = (counters.get(series) ?? 0) + 1;
    counters.set(series, next);
    return next;
  };
}

// gives a random 6 digit number for each series
// remember the numbers already given sodon't give the same one twice
export function randomSequences(): SequenceGenerator {
  const usedNumbers = new Map<string, Set<number>>();
  return (series) => {
    let used = usedNumbers.get(series);
    if (!used) {
      used = new Set<number>();
      usedNumbers.set(series, used);
    }
    let number = randomInt(100000, 1000000);
    while (used.has(number)) {
      number = randomInt(100000, 1000000);
    }
    used.add(number);
    return number;
  };
}

// things that change between runs (ids, time, numbers)
// tests pass their own version so the results are always the same
export interface DomainContext {
  ids: IdGenerator;
  now: Clock;
  sequences: SequenceGenerator;
  randomSequences: SequenceGenerator;
}

export function createContext(overrides: Partial<DomainContext> = {}): DomainContext {
  return {
    ids: overrides.ids ?? uuidGenerator,
    now: overrides.now ?? systemClock,
    sequences: overrides.sequences ?? inMemorySequences(),
    randomSequences: overrides.randomSequences ?? randomSequences(),
  };
}

export const defaultContext: DomainContext = createContext();

export function documentNumber(prefix: string, date: Date, sequence: number): string {
  return `${prefix}-${date.getUTCFullYear()}-${String(sequence).padStart(5, "0")}`;
}
