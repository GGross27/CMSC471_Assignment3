// Shared store with pub/sub. Views read with get(), write with set(), and never touch each other.
//
// createStore(initial) -> { get(), set(partial), on(key | '*', fn) -> unsubscribe }
//
// State shape (PLAN.md §4.6):
//   date        'YYYY-MM-DD'  month-end date shown on the map (a ZHVI column)
//   rate        number        30-yr mortgage rate in percent (7.25 = 7.25%)
//   downPct     number        down payment as a fraction of price (0.20 = 20%)
//   termYears   number        loan term; reserved, burden() currently always uses 30
//   threshold   number        affordability line as a share of income (0.30)
//   metric      'burden' | 'price' | 'income' | 'rent'
//   selected    string | null 5-digit county FIPS pinned across views
//   brushed     Set<string> | null  FIPS set highlighted by brushing; null = no brush
//   compareDate 'YYYY-MM-DD'  start date for the decomposition
//   income      null | number user-entered household income for "your income" mode
//
// Listener signatures:
//   on('rate', (value, state) => ...)          runs when that key changed
//   on('*',    (state, changedKeys) => ...)    runs once per set() that changed anything
// Per-key listeners run before '*' listeners. Values are compared with Object.is, so setting
// the same value is a no-op, and a new Set always counts as a change.
// get() returns a frozen snapshot: never mutate it, call set() instead.

/** Defaults for every key except `date` and `rate`, which main.js derives from the data. */
export const STATE_DEFAULTS = Object.freeze({
  downPct: 0.20,
  termYears: 30,
  threshold: 0.30,
  metric: 'burden',
  selected: null,
  brushed: null,
  compareDate: '2021-01-31',
  income: null,
});

export function createStore(initial) {
  let state = Object.freeze({ ...initial });
  const listeners = new Map(); // key -> Set<fn>

  const get = () => state;

  function set(partial) {
    const changed = Object.keys(partial).filter((k) => !Object.is(state[k], partial[k]));
    if (changed.length === 0) return;
    state = Object.freeze({ ...state, ...partial });
    for (const key of changed) {
      for (const fn of [...(listeners.get(key) ?? [])]) fn(state[key], state);
    }
    for (const fn of [...(listeners.get('*') ?? [])]) fn(state, changed);
  }

  function on(key, fn) {
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(fn);
    return () => listeners.get(key).delete(fn);
  }

  return { get, set, on };
}
