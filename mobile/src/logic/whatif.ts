/** A typed percentage stays between -100% and +1000%. */
export const clampPct = (p: number) => Math.max(-100, Math.min(1000, p));
/** A typed dollar amount is taken as it is (only negatives become zero), however far from `base`. */
export const pctForAmount = (amount: number, base: number) => (base > 0 ? Math.max(-100, (amount / base - 1) * 100) : null);
