// Mortgage arithmetic. Pure functions: no DOM, no D3, no I/O, so they run under node.
//
// Every payment here is PRINCIPAL AND INTEREST ONLY on a fixed-rate loan. Property tax,
// insurance, PMI and HOA are not modeled. This is a derived quantity, not a Zillow or
// Census number, and the page says so.
//
// Formulas (copy into report/facts.md §Formulas):
//   loan      = price * (1 - downPct)
//   r         = ratePct / 100 / 12            (monthly rate)
//   n         = termYears * 12                (number of payments)
//   payment   = loan * r / (1 - (1 + r)^-n)   (standard amortization; loan / n when r = 0)
//   burden    = 12 * payment / income         (annual P&I as a share of annual income)
//
// Decomposition of a change from (priceA, rateA) to (priceB, rateB), downPct held fixed:
//   priceEffect = payment(priceB, rateA) - payment(priceA, rateA)
//   rateEffect  = payment(priceA, rateB) - payment(priceA, rateA)
//   total       = payment(priceB, rateB) - payment(priceA, rateA)
//   interaction = total - priceEffect - rateEffect
// The interaction term is the extra cost of a higher rate applying to a higher price. It is
// shown explicitly rather than folded into either effect.

/** Term used by burden() and decompose(), whose contract signatures carry no term argument. */
const DEFAULT_TERM_YEARS = 30;

/**
 * Monthly principal-and-interest payment.
 * @param {number} price       home price in dollars
 * @param {number} ratePct     annual rate in percent (7.25 means 7.25%)
 * @param {number} downPct     down payment as a fraction of price (0.20 means 20%)
 * @param {number} [termYears] loan term in years
 * @returns {number} dollars per month, or NaN if any input is missing or not finite
 */
export function monthlyPayment(price, ratePct, downPct, termYears = DEFAULT_TERM_YEARS) {
  if (![price, ratePct, downPct, termYears].every(Number.isFinite)) return NaN;
  const loan = price * (1 - downPct);
  const n = termYears * 12;
  const r = ratePct / 100 / 12;
  if (r === 0) return loan / n;
  return (loan * r) / (1 - Math.pow(1 + r, -n));
}

/**
 * Annual P&I as a share of annual income (0.30 means "30% of income").
 * @returns {number} NaN if price or income is missing or income is not positive
 */
export function burden(price, income, ratePct, downPct) {
  if (!Number.isFinite(income) || income <= 0) return NaN;
  return (12 * monthlyPayment(price, ratePct, downPct)) / income;
}

/**
 * Split a change in monthly payment into a price effect, a rate effect and their interaction.
 * @returns {{priceEffect:number, rateEffect:number, interaction:number, total:number}} dollars per month
 */
export function decompose(priceA, priceB, rateA, rateB, downPct) {
  const base = monthlyPayment(priceA, rateA, downPct);
  const priceEffect = monthlyPayment(priceB, rateA, downPct) - base;
  const rateEffect = monthlyPayment(priceA, rateB, downPct) - base;
  const total = monthlyPayment(priceB, rateB, downPct) - base;
  return { priceEffect, rateEffect, interaction: total - priceEffect - rateEffect, total };
}
