// Closed-form queueing results. Rates are per ms, times in ms.

/** M/M/1 mean time in system. */
export function mm1W(lambda: number, mu: number): number {
  return 1 / (mu - lambda);
}

/** Erlang C: probability an arrival waits, with c servers and offered load a = λ/μ. */
export function erlangC(c: number, a: number): number {
  const rho = a / c;
  let term = 1; // a^k / k!
  let sum = 0;
  for (let k = 0; k < c; k++) {
    sum += term;
    term *= a / (k + 1);
  }
  // term is now a^c / c!
  const top = term / (1 - rho);
  return top / (sum + top);
}

/** M/M/c mean time in system: C/(cμ − λ) + 1/μ. */
export function mmcW(c: number, lambda: number, mu: number): number {
  return erlangC(c, lambda / mu) / (c * mu - lambda) + 1 / mu;
}

/** M/M/1/K blocking probability with system capacity N (1 in service + N−1 waiting). */
export function mm1kBlocking(rho: number, n: number): number {
  return ((1 - rho) * Math.pow(rho, n)) / (1 - Math.pow(rho, n + 1));
}

/** M/D/1 mean time in system with deterministic service D: D + ρD / (2(1 − ρ)). */
export function md1W(lambda: number, d: number): number {
  const rho = lambda * d;
  return d + (rho * d) / (2 * (1 - rho));
}
